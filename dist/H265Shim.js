/**
 * H265Shim - Unified H.265/HEVC WebRTC Shim
 */
import { isWebCodecsH265Supported, WebCodecsDecoder, renderVideoFrame, } from "./WebCodecsDecoder.js";
import { WebGLRenderer } from "./WebGLRenderer.js";
import { FrameInterceptor } from "./FrameInterceptor.js";
import { hasH265, parseSDP, serializeSDP, findAvailablePayloadType, findH264Codecs, cloneCodecWithNewPT, convertToH265SEIWrapped, findSEIWrappedH265, convertSEIWrappedToH264, } from "./sdp.js";
const DEFAULT_H265_PAYLOAD_TYPE = 126;
export class H265Shim {
    constructor(options = {}) {
        this.decoder = null;
        this.decoderType = null;
        this.options = {
            preferWebCodecs: true,
            preferHardware: true,
            enableSIMD: true,
            enableThreads: false,
            wasmPath: "./h265-decoder",
            forceInsertableStreams: false,
            ...options,
        };
    }
    static async init(options = {}) {
        const shim = new H265Shim(options);
        if (shim.options.preferWebCodecs) {
            const support = await isWebCodecsH265Supported();
            if (support.supported) {
                console.log("[H265Shim] Using WebCodecs decoder:", support.codec);
                shim.decoderType = "webcodecs";
                return shim;
            }
            console.log("[H265Shim] WebCodecs H.265 not supported:", support.reason);
        }
        console.log("[H265Shim] Using WASM decoder");
        await shim.initWASMDecoder();
        shim.decoderType = "wasm";
        return shim;
    }
    async initWASMDecoder() {
        const wasmPath = this.options.enableThreads
            ? `${this.options.wasmPath}-mt.js`
            : `${this.options.wasmPath}.js`;
        try {
            if (typeof window !== "undefined") {
                const script = document.createElement("script");
                script.src = wasmPath;
                await new Promise((resolve, reject) => {
                    script.onload = () => resolve();
                    script.onerror = reject;
                    document.head.appendChild(script);
                });
                const createDecoder = window.createDecoder;
                if (!createDecoder) {
                    throw new Error("WASM module failed to load");
                }
                this.decoder = await createDecoder();
            }
            else {
                throw new Error("Node.js environment not supported in TypeScript build");
            }
            const result = this.decoder._decoder_init();
            if (result !== 0) {
                throw new Error(`Decoder init failed: ${result}`);
            }
            console.log("[H265Shim] WASM decoder initialized");
        }
        catch (err) {
            console.error("[H265Shim] Failed to load WASM decoder:", err);
            throw err;
        }
    }
    static async isShimNeeded() {
        const support = await isWebCodecsH265Supported();
        return !support.supported;
    }
    isEnabled() {
        return this.decoderType === "wasm";
    }
    getDecoderType() {
        return this.decoderType;
    }
    static async getCapabilities() {
        const webCodecs = await isWebCodecsH265Supported();
        const frameInterception = FrameInterceptor.isSupported();
        return {
            webCodecsH265: webCodecs,
            frameInterception,
            wasmSIMD: typeof WebAssembly.validate === "function",
            sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
        };
    }
    async attachToReceiver(receiver, canvas, options = {}) {
        const renderer = new WebGLRenderer(canvas);
        let decoder;
        if (this.decoderType === "webcodecs") {
            const webCodecsDecoder = new WebCodecsDecoder();
            await webCodecsDecoder.init({
                onFrame: (videoFrame) => {
                    renderVideoFrame(canvas, videoFrame);
                    videoFrame.close();
                },
                onError: options.onError,
            });
            decoder = webCodecsDecoder;
        }
        else {
            decoder = this.createWASMDecoderWrapper();
        }
        const interceptor = new FrameInterceptor({
            decoder,
            payloadType: options.payloadType ?? DEFAULT_H265_PAYLOAD_TYPE,
            forceInsertableStreams: this.options.forceInsertableStreams,
            onFrame: (frame) => {
                if (this.decoderType === "wasm") {
                    renderer.render(frame);
                }
            },
            onError: options.onError ?? console.error,
        });
        await interceptor.attach(receiver);
        return {
            getStats: () => interceptor.getStats(),
        };
    }
    createWASMDecoderWrapper() {
        const module = this.decoder;
        let inputBuffer = null;
        let inputBufferSize = 0;
        return {
            pushData: (data) => {
                if (inputBufferSize < data.length) {
                    if (inputBuffer)
                        module._decoder_free_input(inputBuffer);
                    inputBufferSize = Math.max(data.length, 1024 * 1024);
                    inputBuffer = module._decoder_alloc_input(inputBufferSize);
                }
                module.HEAPU8.set(data, inputBuffer);
                return module._decoder_push_data(inputBuffer, data.length);
            },
            pushEndOfFrame: () => module._decoder_push_end_of_frame(),
            decode: () => module._decoder_decode(),
            getNextPicture: () => {
                if (module._decoder_get_next_picture() !== 0)
                    return null;
                const width = module._decoder_get_width();
                const height = module._decoder_get_height();
                const chromaWidth = module._decoder_get_chroma_width();
                const chromaHeight = module._decoder_get_chroma_height();
                // Use _decoder_get_plane_8bit which handles stride removal and 10-bit to 8-bit conversion
                const yPtr = module._decoder_get_plane_8bit(0);
                const y = new Uint8Array(module.HEAPU8.buffer, yPtr, width * height).slice();
                module._decoder_free_input(yPtr);
                const uPtr = module._decoder_get_plane_8bit(1);
                const u = new Uint8Array(module.HEAPU8.buffer, uPtr, chromaWidth * chromaHeight).slice();
                module._decoder_free_input(uPtr);
                const vPtr = module._decoder_get_plane_8bit(2);
                const v = new Uint8Array(module.HEAPU8.buffer, vPtr, chromaWidth * chromaHeight).slice();
                module._decoder_free_input(vPtr);
                return {
                    width,
                    height,
                    chromaWidth,
                    chromaHeight,
                    strideY: width,
                    strideU: chromaWidth,
                    strideV: chromaWidth,
                    getY: () => y,
                    getU: () => u,
                    getV: () => v,
                };
            },
            flush: () => module._decoder_flush(),
            reset: () => module._decoder_reset(),
        };
    }
    /**
     * Munge a local offer SDP for H.265 compatibility.
     *
     * If the SDP already contains native H.265, returns unchanged.
     * Otherwise:
     * - localOffer: Contains TWO H.264 entries (original + cloned with different PT)
     * - remoteOffer: The cloned entry becomes H.265 with h264-sei-wrapped=1
     *
     * @param localOffer - The RTCSessionDescriptionInit from createOffer()
     * @returns MungeOfferResult with localOffer and remoteOffer
     */
    mungeOffer(localOffer) {
        if (!localOffer.sdp) {
            throw new Error("SDP is required in offer");
        }
        // If native H.265 is already present, no munging needed
        if (hasH265(localOffer.sdp)) {
            return {
                localOffer: { ...localOffer },
                remoteOffer: { ...localOffer },
            };
        }
        const localSections = parseSDP(localOffer.sdp);
        const remoteSections = JSON.parse(JSON.stringify(localSections));
        for (let i = 0; i < localSections.media.length; i++) {
            const media = localSections.media[i];
            if (!media.mLine.startsWith("m=video"))
                continue;
            // Find H.264 codecs
            const h264Codecs = findH264Codecs(media);
            if (h264Codecs.length === 0)
                continue;
            // Use first H.264 codec as template
            const templateCodec = h264Codecs[0];
            // Find available payload type for the clone
            const clonedPT = findAvailablePayloadType(media);
            // LOCAL OFFER: Add cloned H.264 entry
            const localMedia = localSections.media[i];
            const localMLineParts = localMedia.mLine.split(" ");
            localMLineParts.push(clonedPT.toString());
            localMedia.mLine = localMLineParts.join(" ");
            const clonedH264Lines = cloneCodecWithNewPT(templateCodec, clonedPT);
            localMedia.lines.push(...clonedH264Lines);
            // REMOTE OFFER: Add H.265 with h264-sei-wrapped=1
            const remoteMedia = remoteSections.media[i];
            const remoteMLineParts = remoteMedia.mLine.split(" ");
            remoteMLineParts.push(clonedPT.toString());
            remoteMedia.mLine = remoteMLineParts.join(" ");
            const h265Lines = convertToH265SEIWrapped(templateCodec, clonedPT);
            remoteMedia.lines.push(...h265Lines);
        }
        return {
            localOffer: { type: localOffer.type, sdp: serializeSDP(localSections) },
            remoteOffer: { type: localOffer.type, sdp: serializeSDP(remoteSections) },
        };
    }
    /**
     * Munge a remote answer SDP and return an attach function.
     *
     * Finds any H.265 codec with h264-sei-wrapped=1 in fmtp:
     * - localAnswer: Convert that H.265 back to H.264 (keep same PT)
     * - attach: Function to attach insertable streams on the matched PT
     *
     * @param remoteAnswer - The RTCSessionDescriptionInit from the server
     * @returns MungeAnswerResult with localAnswer and attach function
     */
    mungeAnswer(remoteAnswer) {
        if (!remoteAnswer.sdp) {
            throw new Error("SDP is required in answer");
        }
        // Find H.265 with h264-sei-wrapped=1
        const seiWrapped = findSEIWrappedH265(remoteAnswer.sdp);
        if (!seiWrapped.found) {
            // No SEI-wrapped H.265 found, return no-op attach
            return {
                localAnswer: { ...remoteAnswer },
                attach: async () => ({
                    getStats: () => ({ packetsReceived: 0, framesDecoded: 0, errors: 0 }),
                }),
            };
        }
        const matchedPT = seiWrapped.payloadType;
        // Convert H.265 back to H.264 for local answer
        const localSDP = convertSEIWrappedToH264(remoteAnswer.sdp, matchedPT);
        // Create attach function that uses attachToReceiver with the matched PT
        const attachFn = async (receiver, canvas) => {
            return this.attachToReceiver(receiver, canvas, {
                payloadType: matchedPT,
            });
        };
        return {
            localAnswer: { type: remoteAnswer.type, sdp: localSDP },
            attach: attachFn,
        };
    }
}
export { WebCodecsDecoder, isWebCodecsH265Supported, } from "./WebCodecsDecoder.js";
export { WebGLRenderer } from "./WebGLRenderer.js";
export { FrameInterceptor } from "./FrameInterceptor.js";
export { SEIDepacketizer } from "./SEIDepacketizer.js";
export * from "./sdp.js";
export * from "./types.js";
export default H265Shim;
//# sourceMappingURL=H265Shim.js.map