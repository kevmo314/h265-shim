# github.com/kevmo314/h265-shim

Make clients support H265 decoding over WebRTC whether they want to or not!

## Installation

```bash
npm install h265-shim
```

Or via CDN:

```html
<script src="https://cdn.jsdelivr.net/npm/h265-shim/dist/h265-shim.min.js"></script>
<script>
  (async () => {
    const shim = await H265Shim.default.init();
    // ...
  })();
</script>
```

Or include as ES module:

```html
<script type="module">
  import H265Shim from "./H265Shim.js";
  const shim = await H265Shim.init();
  // ...
</script>
```

## Usage

### Client

To use the shim, you'll have to

1. Munge the offer before sending it.
2. Munge the answer before receiving it.
3. Bind the transceiver to a canvas element.

Something like this:

```javascript
import H265Shim from "h265-shim";

const shim = await H265Shim.init();
const pc = new RTCPeerConnection();

// Attach decoder before signaling
const transceiver = pc.addTransceiver("video", { direction: "recvonly" });
const canvas = document.getElementById("video-canvas");
await shim.attachToReceiver(transceiver.receiver, canvas);

// Munge SDP for H.265 SEI-wrapping
const offer = await pc.createOffer();
const { localOffer, remoteOffer } = shim.mungeOffer(offer);
await pc.setLocalDescription(localOffer);

// Send remoteOffer.sdp to server, get answer back
const { localAnswer } = shim.mungeAnswer(answerFromServer);
await pc.setRemoteDescription(localAnswer);
```

Note: this library doesn't have an encoder, so it's assumed that the client
will always make the offer and the server will always answer.

### Server

On the server, you will need to detect `fmtp:h264-sei-wrapped=1` in the H265
negotiation. If that is present, then you will need to perform the following
transformation on the NALUs before packetization:

1. Escape `00 00 00 01` start codes to `00 00 00 02`.
2. Prefix the binary data with a SEI header.
3. Send the binary data in the RTP packet as a single NALU.

## How it works

The short answer is this library installs a small H265 decoder compiled from
[libde265](https://github.com/strukturag/libde265) via wasm.

That's not quite enough though because this library does not establish any
data channels and instead uses the browser's rtp transceiver. This means that
the underlying stream benefits from congestion control and other niceties. This
is accomplished by using RTCRtpTransformStream and Insertable Streams (depending
on capabilities) to receive the underlying datastream and then process it,
hijacking the entire process.

Unfortunately, libwebrtc is quite aggressive at filtering out data before it
gets to the relevant hook. Specifically, we can't truly negotiate H265, so
we negotiate H265 as H265 masquerading as H264 by telling the server we want
H265 but telling our local client that that payload type is H264. This tricks
libwebrtc into actually processing the stream at least.

Unfortunately #2, H264 has different data formats than H265 so when libwebrtc sees
invalid H264 data, it discards them. We take advantage of a specific NALU in H264
called an SEI NALU, which is flexible enough because it is intended to wrap
arbitrary data. We conveniently declare that arbitrary data to be H265, which
is enough to trick the libwebrtc depacketizer into sending the data out to us.

Unfortunately #3, H265 and H264 data is just similar enough that is messes with
depacketization. In particular, both have start codes (delimiters) of `00 00 00 01`,
which means if we wrap the H265 data in SEI, it will still get split because it
has the same delimiters. We fix this by escaping the H265 start codes and
unescaping them on the client when they're unwrapped.

Once you've done all this, then crazily enough we have managed to trick libwebrtc
into receiving H265, which we then send to the software decoder and render with
WebGL. Hooray!
