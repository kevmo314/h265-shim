package main

import (
	"context"
	_ "embed"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/pion/interceptor"
	"github.com/pion/webrtc/v4"
)

//go:embed demo.html
var demoHTML []byte

var (
	addr      = flag.String("addr", ":8080", "HTTP listen address")
	videoFile = flag.String("video", "", "H.265 video file to stream")
	staticDir = flag.String("static", "", "Static files directory for JS/WASM")
)

type Session struct {
	ID             string
	PC             *webrtc.PeerConnection
	Track          *webrtc.TrackLocalStaticRTP
	Cancel         context.CancelFunc
	SEIWrappedPT   uint8
	UseSEIWrapping bool
}

// findSEIWrappedCodec parses SDP to find H.265 codec with h264-sei-wrapped=1
func findSEIWrappedCodec(sdp string) (payloadType uint8, found bool) {
	rtpmapRegex := regexp.MustCompile(`a=rtpmap:(\d+)\s+H265/`)
	matches := rtpmapRegex.FindAllStringSubmatch(sdp, -1)

	for _, match := range matches {
		pt, err := strconv.Atoi(match[1])
		if err != nil {
			continue
		}

		fmtpRegex := regexp.MustCompile(fmt.Sprintf(`a=fmtp:%d\s+.*h264-sei-wrapped=1`, pt))
		if fmtpRegex.MatchString(sdp) {
			return uint8(pt), true
		}
	}

	return 0, false
}

var (
	sessions   = make(map[string]*Session)
	sessionsMu sync.RWMutex
)

func main() {
	flag.Parse()

	if *videoFile == "" {
		testFiles := []string{"./test-data/test-yuv420.h265", "../test-data/test-yuv420.h265"}
		for _, f := range testFiles {
			if _, err := os.Stat(f); err == nil {
				*videoFile = f
				break
			}
		}
		if *videoFile == "" {
			log.Fatal("No video file specified. Use -video flag.")
		}
	}

	log.Printf("Video file: %s", *videoFile)

	http.HandleFunc("/whep", handleWHEP)
	http.HandleFunc("/whep/", handleWHEPResource)

	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			w.Header().Set("Content-Type", "text/html")
			w.Write(demoHTML)
			return
		}
		if *staticDir != "" {
			path := filepath.Join(*staticDir, r.URL.Path)
			switch filepath.Ext(path) {
			case ".js":
				w.Header().Set("Content-Type", "application/javascript")
			case ".wasm":
				w.Header().Set("Content-Type", "application/wasm")
			case ".html":
				w.Header().Set("Content-Type", "text/html")
			case ".css":
				w.Header().Set("Content-Type", "text/css")
			}
			http.ServeFile(w, r, path)
		} else {
			http.NotFound(w, r)
		}
	})

	log.Printf("Server: http://localhost%s", *addr)
	log.Fatal(http.ListenAndServe(*addr, nil))
}

func handleWHEP(w http.ResponseWriter, r *http.Request) {
	if r.Method == "OPTIONS" {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if r.Method != "POST" {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	body, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	// Detect h264-sei-wrapped=1 in the offer SDP
	seiWrappedPT, useSEIWrapping := findSEIWrappedCodec(string(body))
	if useSEIWrapping {
		log.Printf("Detected SEI-wrapped H.265 request, PT=%d", seiWrappedPT)
	} else {
		seiWrappedPT = 96
	}

	offer := webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: string(body)}

	// Create MediaEngine with only H.265
	m := &webrtc.MediaEngine{}
	if err := m.RegisterCodec(webrtc.RTPCodecParameters{
		RTPCodecCapability: webrtc.RTPCodecCapability{
			MimeType:    webrtc.MimeTypeH265,
			ClockRate:   90000,
			SDPFmtpLine: "profile-id=1;tier-flag=0;level-id=120",
		},
		PayloadType: 126,
	}, webrtc.RTPCodecTypeVideo); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	// Create InterceptorRegistry with defaults
	i := &interceptor.Registry{}
	if err := webrtc.RegisterDefaultInterceptors(m, i); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	// Create API
	api := webrtc.NewAPI(webrtc.WithMediaEngine(m), webrtc.WithInterceptorRegistry(i))

	peerConnection, err := api.NewPeerConnection(webrtc.Configuration{
		ICEServers: []webrtc.ICEServer{
			{URLs: []string{"stun:stun.l.google.com:19302"}},
		},
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	iceConnectedCtx, iceConnectedCtxCancel := context.WithCancel(context.Background())

	videoTrack, err := webrtc.NewTrackLocalStaticRTP(
		webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeH265},
		"video",
		"pion",
	)
	if err != nil {
		peerConnection.Close()
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	rtpSender, err := peerConnection.AddTrack(videoTrack)
	if err != nil {
		peerConnection.Close()
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	go func() {
		rtcpBuf := make([]byte, 1500)
		for {
			if _, _, rtcpErr := rtpSender.Read(rtcpBuf); rtcpErr != nil {
				return
			}
		}
	}()

	go func() {
		data, err := os.ReadFile(*videoFile)
		if err != nil {
			log.Printf("Error reading video: %v", err)
			return
		}

		nals := parseNALUnits(data)
		log.Printf("Parsed %d NAL units from %s", len(nals), *videoFile)

		var vps, sps, pps []byte
		var frameNALs [][]byte
		for _, nal := range nals {
			if len(nal) < 2 {
				continue
			}
			nalType := (nal[0] >> 1) & 0x3f
			switch nalType {
			case 32:
				vps = nal
				log.Printf("Found VPS: %d bytes", len(nal))
			case 33:
				sps = nal
				log.Printf("Found SPS: %d bytes", len(nal))
			case 34:
				pps = nal
				log.Printf("Found PPS: %d bytes", len(nal))
			default:
				if nalType >= 0 && nalType <= 31 {
					frameNALs = append(frameNALs, nal)
				}
			}
		}

		log.Printf("Found %d video frames", len(frameNALs))

		if vps == nil || sps == nil || pps == nil {
			log.Printf("Warning: Missing parameter sets VPS=%v SPS=%v PPS=%v", vps != nil, sps != nil, pps != nil)
		}

		<-iceConnectedCtx.Done()
		log.Printf("ICE connected, waiting 500ms for client to be ready...")
		time.Sleep(500 * time.Millisecond)

		if useSEIWrapping {
			log.Printf("Starting video stream (SEI-wrapped mode, PT=%d)", seiWrappedPT)
		} else {
			log.Printf("Starting video stream (native H.265 mode, PT=%d)", seiWrappedPT)
		}

		ticker := time.NewTicker(time.Millisecond * 33)
		defer ticker.Stop()

		var seq uint16
		var ts uint32
		idx := 0
		const maxPayload = 1200

		for ; true; <-ticker.C {
			if idx >= len(frameNALs) {
				idx = 0
				ts = 0
			}

			nal := frameNALs[idx]
			nalType := (nal[0] >> 1) & 0x3f
			isKeyFrame := nalType >= 16 && nalType <= 21

			if useSEIWrapping {
				var rawData []byte
				if isKeyFrame {
					if vps != nil {
						rawData = append(rawData, 0, 0, 0, 1)
						rawData = append(rawData, vps...)
					}
					if sps != nil {
						rawData = append(rawData, 0, 0, 0, 1)
						rawData = append(rawData, sps...)
					}
					if pps != nil {
						rawData = append(rawData, 0, 0, 0, 1)
						rawData = append(rawData, pps...)
					}
				}
				rawData = append(rawData, 0, 0, 0, 1)
				rawData = append(rawData, nal...)

				seq = sendH265WithSEIWrapping(videoTrack, rawData, seq, ts, maxPayload, seiWrappedPT)
			} else {
				if isKeyFrame {
					if vps != nil {
						seq = sendH265Native(videoTrack, vps, seq, ts, maxPayload, seiWrappedPT)
					}
					if sps != nil {
						seq = sendH265Native(videoTrack, sps, seq, ts, maxPayload, seiWrappedPT)
					}
					if pps != nil {
						seq = sendH265Native(videoTrack, pps, seq, ts, maxPayload, seiWrappedPT)
					}
				}
				seq = sendH265Native(videoTrack, nal, seq, ts, maxPayload, seiWrappedPT)
			}

			if idx < 5 {
				log.Printf("Sent frame #%d: NAL type=%d, size=%d, keyframe=%v", idx, nalType, len(nal), isKeyFrame)
			}

			ts += 3000
			idx++
		}
	}()

	peerConnection.OnICEConnectionStateChange(func(connectionState webrtc.ICEConnectionState) {
		log.Printf("ICE Connection State: %s", connectionState.String())
		if connectionState == webrtc.ICEConnectionStateConnected {
			iceConnectedCtxCancel()
		}
	})

	peerConnection.OnConnectionStateChange(func(s webrtc.PeerConnectionState) {
		log.Printf("Peer Connection State: %s", s.String())
	})

	if err = peerConnection.SetRemoteDescription(offer); err != nil {
		log.Printf("SetRemoteDescription error: %v", err)
		peerConnection.Close()
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	answer, err := peerConnection.CreateAnswer(nil)
	if err != nil {
		log.Printf("CreateAnswer error: %v", err)
		peerConnection.Close()
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	gatherComplete := webrtc.GatheringCompletePromise(peerConnection)

	if err = peerConnection.SetLocalDescription(answer); err != nil {
		peerConnection.Close()
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	<-gatherComplete

	session := &Session{
		ID:             uuid.New().String(),
		PC:             peerConnection,
		Track:          videoTrack,
		Cancel:         iceConnectedCtxCancel,
		SEIWrappedPT:   seiWrappedPT,
		UseSEIWrapping: useSEIWrapping,
	}
	sessionsMu.Lock()
	sessions[session.ID] = session
	sessionsMu.Unlock()

	w.Header().Set("Content-Type", "application/sdp")
	w.Header().Set("Location", fmt.Sprintf("/whep/%s", session.ID))
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Expose-Headers", "Location")
	w.WriteHeader(http.StatusCreated)
	w.Write([]byte(peerConnection.LocalDescription().SDP))

	log.Printf("Session %s created", session.ID)
}

func handleWHEPResource(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "DELETE, OPTIONS")

	if r.Method == "OPTIONS" {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if r.Method != "DELETE" {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	sessionID := filepath.Base(r.URL.Path)

	sessionsMu.Lock()
	session, ok := sessions[sessionID]
	if ok {
		session.PC.Close()
		delete(sessions, sessionID)
	}
	sessionsMu.Unlock()

	if !ok {
		http.Error(w, "Session not found", http.StatusNotFound)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
