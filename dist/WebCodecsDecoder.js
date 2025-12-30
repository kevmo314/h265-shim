/**
 * WebCodecs H.265 Decoder
 */
export async function isWebCodecsH265Supported() {
    if (typeof VideoDecoder === "undefined") {
        return { supported: false, reason: "VideoDecoder not available" };
    }
    try {
        const configs = [
            { codec: "hev1.1.6.L93.B0" },
            { codec: "hev1.1.6.L120.B0" },
            { codec: "hev1.1.6.L150.B0" },
            { codec: "hvc1.1.6.L93.B0" },
        ];
        for (const config of configs) {
            const result = await VideoDecoder.isConfigSupported({
                codec: config.codec,
                codedWidth: 1920,
                codedHeight: 1080,
            });
            if (result.supported) {
                return { supported: true, codec: config.codec };
            }
        }
        return { supported: false, reason: "No supported H.265 configuration" };
    }
    catch (err) {
        return { supported: false, reason: err.message };
    }
}
export class WebCodecsDecoder {
    constructor() {
        this.decoder = null;
        this.initialized = false;
        this.onFrame = null;
        this.onError = null;
        this.frameCount = 0;
        this.codec = null;
        this.pendingData = null;
    }
    async init(options = {}) {
        if (this.initialized)
            return true;
        this.onFrame = options.onFrame ?? ((frame) => frame.close());
        this.onError = options.onError ?? console.error;
        const support = await isWebCodecsH265Supported();
        if (!support.supported) {
            throw new Error(`WebCodecs H.265 not supported: ${support.reason}`);
        }
        this.codec = support.codec;
        this.decoder = new VideoDecoder({
            output: (frame) => {
                this.frameCount++;
                if (this.onFrame) {
                    this.onFrame(frame);
                }
                else {
                    frame.close();
                }
            },
            error: (err) => {
                if (this.onError) {
                    this.onError(err);
                }
            },
        });
        await this.decoder.configure({
            codec: this.codec,
            codedWidth: options.width ?? 1920,
            codedHeight: options.height ?? 1080,
            hardwareAcceleration: "prefer-hardware",
        });
        this.initialized = true;
        return true;
    }
    // Decoder interface methods for compatibility with FrameInterceptor
    pushData(data) {
        this.pendingData = data;
        return 0;
    }
    pushEndOfFrame() {
        // No-op for WebCodecs
    }
    decode() {
        if (!this.initialized || !this.decoder || !this.pendingData) {
            return -1;
        }
        // Detect keyframe by checking NAL unit type
        // H.265 NAL header: first byte after start code, type = (byte >> 1) & 0x3f
        let isKeyFrame = false;
        const data = this.pendingData;
        for (let i = 0; i < Math.min(data.length - 4, 100); i++) {
            if (data[i] === 0 &&
                data[i + 1] === 0 &&
                data[i + 2] === 0 &&
                data[i + 3] === 1) {
                const nalType = (data[i + 4] >> 1) & 0x3f;
                // IDR types: 16-21 (BLA, IDR, CRA)
                if (nalType >= 16 && nalType <= 21) {
                    isKeyFrame = true;
                }
                break;
            }
        }
        const chunk = new EncodedVideoChunk({
            type: isKeyFrame ? "key" : "delta",
            timestamp: performance.now() * 1000,
            data: this.pendingData,
        });
        this.decoder.decode(chunk);
        this.pendingData = null;
        return 0;
    }
    getNextPicture() {
        // WebCodecs uses callback-based output, so this always returns null
        // Frames are delivered via onFrame callback
        return null;
    }
    async flush() {
        if (this.decoder && this.decoder.state !== "closed") {
            await this.decoder.flush();
        }
    }
    async reset() {
        if (this.decoder && this.decoder.state !== "closed" && this.codec) {
            await this.decoder.reset();
            await this.decoder.configure({
                codec: this.codec,
                codedWidth: 1920,
                codedHeight: 1080,
                hardwareAcceleration: "prefer-hardware",
            });
        }
    }
    getState() {
        return {
            initialized: this.initialized,
            state: this.decoder?.state ?? "unconfigured",
            frameCount: this.frameCount,
            codec: this.codec,
        };
    }
    destroy() {
        if (this.decoder && this.decoder.state !== "closed") {
            this.decoder.close();
        }
        this.decoder = null;
        this.initialized = false;
        this.onFrame = null;
        this.onError = null;
    }
}
export function renderVideoFrame(canvas, videoFrame) {
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return false;
    if (canvas.width !== videoFrame.displayWidth ||
        canvas.height !== videoFrame.displayHeight) {
        canvas.width = videoFrame.displayWidth;
        canvas.height = videoFrame.displayHeight;
    }
    ctx.drawImage(videoFrame, 0, 0);
    return true;
}
export default WebCodecsDecoder;
//# sourceMappingURL=WebCodecsDecoder.js.map