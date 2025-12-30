package main

import (
	"github.com/pion/rtp"
	"github.com/pion/webrtc/v4"
)

// parseNALUnits extracts H.265 NAL units from an Annex B bitstream.
func parseNALUnits(data []byte) [][]byte {
	var nals [][]byte
	start := 0

	for i := 0; i < len(data)-3; i++ {
		if data[i] == 0 && data[i+1] == 0 {
			if data[i+2] == 1 {
				if start < i && start > 0 {
					nals = append(nals, data[start:i])
				}
				start = i + 3
			} else if i+3 < len(data) && data[i+2] == 0 && data[i+3] == 1 {
				if start < i && start > 0 {
					nals = append(nals, data[start:i])
				}
				start = i + 4
				i++
			}
		}
	}

	if start < len(data) {
		nals = append(nals, data[start:])
	}

	return nals
}

// sendH265WithSEIWrapping sends H.265 data disguised as H.264 SEI messages.
func sendH265WithSEIWrapping(track *webrtc.TrackLocalStaticRTP, h265Data []byte, seq uint16, ts uint32, maxPayload int, payloadType uint8) uint16 {
	// Escape start codes: 0x00000001 -> 0x00000002
	escaped := make([]byte, 0, len(h265Data))
	for i := 0; i < len(h265Data); i++ {
		if i+3 < len(h265Data) && h265Data[i] == 0 && h265Data[i+1] == 0 && h265Data[i+2] == 0 && h265Data[i+3] == 1 {
			escaped = append(escaped, 0, 0, 0, 2)
			i += 3
		} else {
			escaped = append(escaped, h265Data[i])
		}
	}

	fragPayloadSize := maxPayload - 3
	numFrags := (len(escaped) + fragPayloadSize - 1) / fragPayloadSize
	if numFrags > 255 {
		numFrags = 255
	}

	for i := 0; i < numFrags; i++ {
		start := i * fragPayloadSize
		end := start + fragPayloadSize
		if end > len(escaped) {
			end = len(escaped)
		}

		pkt := make([]byte, 3+end-start)
		pkt[0] = 0x06 // H.264 SEI NAL type
		pkt[1] = byte(i)
		pkt[2] = byte(numFrags)
		copy(pkt[3:], escaped[start:end])

		rtpPkt := &rtp.Packet{
			Header: rtp.Header{
				Version:        2,
				PayloadType:    payloadType,
				SequenceNumber: seq,
				Timestamp:      ts,
				SSRC:           0x12345678,
				Marker:         true, // Each SEI is a complete NAL
			},
			Payload: pkt,
		}
		track.WriteRTP(rtpPkt)
		seq++
	}
	return seq
}

// sendH265Native sends H.265 data using standard RTP packetization (RFC 7798).
func sendH265Native(track *webrtc.TrackLocalStaticRTP, nalUnit []byte, seq uint16, ts uint32, maxPayload int, payloadType uint8) uint16 {
	if len(nalUnit) == 0 {
		return seq
	}

	nalHeader := nalUnit[0:2]
	nalType := (nalHeader[0] >> 1) & 0x3f

	if len(nalUnit) <= maxPayload {
		rtpPkt := &rtp.Packet{
			Header: rtp.Header{
				Version:        2,
				PayloadType:    payloadType,
				SequenceNumber: seq,
				Timestamp:      ts,
				SSRC:           0x12345678,
				Marker:         true,
			},
			Payload: nalUnit,
		}
		track.WriteRTP(rtpPkt)
		return seq + 1
	}

	// Fragmentation Unit (FU) for large NALs
	maxFUPayload := maxPayload - 3
	nalPayload := nalUnit[2:]

	numFrags := (len(nalPayload) + maxFUPayload - 1) / maxFUPayload

	for i := 0; i < numFrags; i++ {
		start := i * maxFUPayload
		end := start + maxFUPayload
		if end > len(nalPayload) {
			end = len(nalPayload)
		}

		fuPayloadHdr := []byte{
			(nalHeader[0] & 0x81) | (49 << 1),
			nalHeader[1],
		}

		fuHeader := nalType
		if i == 0 {
			fuHeader |= 0x80
		}
		if i == numFrags-1 {
			fuHeader |= 0x40
		}

		pkt := make([]byte, 3+end-start)
		pkt[0] = fuPayloadHdr[0]
		pkt[1] = fuPayloadHdr[1]
		pkt[2] = fuHeader
		copy(pkt[3:], nalPayload[start:end])

		rtpPkt := &rtp.Packet{
			Header: rtp.Header{
				Version:        2,
				PayloadType:    payloadType,
				SequenceNumber: seq,
				Timestamp:      ts,
				SSRC:           0x12345678,
				Marker:         i == numFrags-1,
			},
			Payload: pkt,
		}
		track.WriteRTP(rtpPkt)
		seq++
	}

	return seq
}
