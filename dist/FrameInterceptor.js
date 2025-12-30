/**
 * WebRTC Frame Interceptor for H.265 Decoding
 *
 * This interceptor is used for SEI-wrapped H.265 streams where the browser
 * cannot decode natively. For native H.265 support, the browser handles
 * decoding and no interception is needed.
 */
import { SEIDepacketizer } from "./SEIDepacketizer.js";
export class FrameInterceptor {
    constructor(options = {}) {
        this.depacketizer = new SEIDepacketizer();
        this.isActive = false;
        this.stats = {
            packetsReceived: 0,
            framesDecoded: 0,
            errors: 0,
        };
        this.decoder = options.decoder;
        this.onFrame = options.onFrame ?? (() => { });
        this.onError = options.onError ?? console.error;
        this.h265PayloadType = options.payloadType ?? 126;
        this.forceInsertableStreams = options.forceInsertableStreams ?? false;
    }
    static isSupported() {
        if (typeof RTCRtpScriptTransform !== "undefined") {
            return { method: "RTCRtpScriptTransform", supported: true };
        }
        if (typeof RTCRtpReceiver !== "undefined" &&
            "createEncodedStreams" in RTCRtpReceiver.prototype) {
            return { method: "InsertableStreams", supported: true };
        }
        return { method: null, supported: false };
    }
    async attach(receiver) {
        const support = FrameInterceptor.isSupported();
        if (!support.supported) {
            throw new Error("Frame interception not supported in this browser");
        }
        if (support.method !== "RTCRtpScriptTransform" || this.forceInsertableStreams) {
            return this.attachInsertableStreams(receiver);
        }
        else {
            return this.attachScriptTransform(receiver);
        }
    }
    async attachScriptTransform(receiver) {
        // Load pre-bundled worker that includes SEIDepacketizer
        // Resolve worker URL relative to current script or document
        let workerUrl;
        try {
            workerUrl = new URL("./rtp-transform.worker.js", import.meta.url);
        }
        catch {
            // Fallback for IIFE bundle: worker is in same directory
            const scripts = document.getElementsByTagName("script");
            const currentScript = scripts[scripts.length - 1];
            const scriptSrc = currentScript?.src || "";
            const baseUrl = scriptSrc.substring(0, scriptSrc.lastIndexOf("/") + 1);
            workerUrl = baseUrl + "rtp-transform.worker.js";
        }
        const worker = new Worker(workerUrl, { type: "module" });
        worker.onmessage = (e) => {
            if (e.data.type === "decode") {
                this.stats.packetsReceived++;
                const nalData = new Uint8Array(e.data.data);
                this.processNAL(nalData);
            }
        };
        receiver.transform = new RTCRtpScriptTransform(worker, {});
        this.isActive = true;
        return this;
    }
    async attachInsertableStreams(receiver) {
        const receiverWithStreams = receiver;
        if (!receiverWithStreams.createEncodedStreams) {
            throw new Error("createEncodedStreams not available");
        }
        const { readable, writable } = receiverWithStreams.createEncodedStreams();
        this.isActive = true;
        const transformer = new TransformStream({
            transform: (frame, _controller) => {
                this.processEncodedFrame(frame);
            },
        });
        readable
            .pipeThrough(transformer)
            .pipeTo(writable)
            .catch((err) => {
            if (this.isActive) {
                this.onError(err);
            }
        });
        return this;
    }
    processEncodedFrame(encodedFrame) {
        try {
            this.stats.packetsReceived++;
            const data = new Uint8Array(encodedFrame.data);
            // SEI unwrapping with fragment reassembly by timestamp
            const h265Data = this.depacketizer.process(data, encodedFrame.timestamp);
            if (h265Data) {
                this.processNAL(h265Data);
            }
        }
        catch (err) {
            this.stats.errors++;
            this.onError(err);
        }
    }
    processNAL(nalUnit) {
        if (!this.decoder)
            return;
        const pushResult = this.decoder.pushData(nalUnit);
        if (pushResult !== 0) {
            console.warn("Decoder push error:", pushResult);
            return;
        }
        const decodeResult = this.decoder.decode();
        if (decodeResult === 0) {
            const frame = this.decoder.getNextPicture();
            if (frame) {
                this.stats.framesDecoded++;
                this.onFrame(frame);
            }
        }
    }
    processRTPPacket(rtpPacket) {
        if (rtpPacket.length < 12)
            return;
        const payloadType = rtpPacket[1] & 0x7f;
        if (payloadType !== this.h265PayloadType)
            return;
        // Extract timestamp from RTP header (bytes 4-7)
        const timestamp = (rtpPacket[4] << 24) |
            (rtpPacket[5] << 16) |
            (rtpPacket[6] << 8) |
            rtpPacket[7];
        let headerLen = 12;
        const hasExtension = (rtpPacket[0] >> 4) & 1;
        const csrcCount = rtpPacket[0] & 0x0f;
        headerLen += csrcCount * 4;
        if (hasExtension && rtpPacket.length >= headerLen + 4) {
            const extLen = (rtpPacket[headerLen + 2] << 8) | rtpPacket[headerLen + 3];
            headerLen += 4 + extLen * 4;
        }
        const payload = rtpPacket.slice(headerLen);
        const h265Data = this.depacketizer.process(payload, timestamp);
        if (h265Data) {
            this.processNAL(h265Data);
        }
    }
    processBitstream(data) {
        if (!this.decoder)
            return;
        this.decoder.pushData(data);
        this.decoder.pushEndOfFrame();
        while (true) {
            const result = this.decoder.decode();
            if (result === 0) {
                const frame = this.decoder.getNextPicture();
                if (frame) {
                    this.stats.framesDecoded++;
                    this.onFrame(frame);
                }
            }
            else {
                break;
            }
        }
    }
    getStats() {
        return { ...this.stats };
    }
}
export default FrameInterceptor;
//# sourceMappingURL=FrameInterceptor.js.map