import { SEIDepacketizer } from "./SEIDepacketizer.js";

// RTCRtpScriptTransform types (not in standard lib.dom.d.ts yet)
interface RTCTransformEvent extends Event {
  transformer: {
    readable: ReadableStream;
    writable: WritableStream;
  };
}

interface RTCEncodedVideoFrame {
  data: ArrayBuffer;
  timestamp: number;
  type: "key" | "delta" | "empty";
}

// Worker global scope with RTCRtpScriptTransform support
declare let onrtctransform: ((event: RTCTransformEvent) => void) | null;

const depacketizer = new SEIDepacketizer();

onrtctransform = (event: RTCTransformEvent) => {
  const { readable, writable } = event.transformer;

  readable
    .pipeThrough(
      new TransformStream<RTCEncodedVideoFrame, RTCEncodedVideoFrame>({
        transform: (frame: RTCEncodedVideoFrame) => {
          const data = new Uint8Array(frame.data);
          const h265Data = depacketizer.process(data, frame.timestamp);

          if (h265Data) {
            self.postMessage({ type: "decode", data: h265Data.buffer }, [
              h265Data.buffer,
            ]);
          }
        },
      }),
    )
    .pipeTo(writable)
    .catch(() => {});
};
