/**
 * H265Shim - Unified H.265/HEVC WebRTC Shim
 */
import type { H265ShimOptions, Capabilities, ReceiverAttachment, MungeOfferResult, MungeAnswerResult } from "./types.js";
export declare class H265Shim {
    private options;
    private decoder;
    private decoderType;
    private constructor();
    static init(options?: H265ShimOptions): Promise<H265Shim>;
    private initWASMDecoder;
    static isShimNeeded(): Promise<boolean>;
    isEnabled(): boolean;
    getDecoderType(): string | null;
    static getCapabilities(): Promise<Capabilities>;
    attachToReceiver(receiver: RTCRtpReceiver, canvas: HTMLCanvasElement, options?: {
        payloadType?: number;
        onError?: (error: unknown) => void;
    }): Promise<ReceiverAttachment>;
    private createWASMDecoderWrapper;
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
    mungeOffer(localOffer: RTCSessionDescriptionInit): MungeOfferResult;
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
    mungeAnswer(remoteAnswer: RTCSessionDescriptionInit): MungeAnswerResult;
}
export { WebCodecsDecoder, isWebCodecsH265Supported, } from "./WebCodecsDecoder.js";
export { WebGLRenderer } from "./WebGLRenderer.js";
export { FrameInterceptor } from "./FrameInterceptor.js";
export { SEIDepacketizer } from "./SEIDepacketizer.js";
export * from "./sdp.js";
export * from "./types.js";
export default H265Shim;
//# sourceMappingURL=H265Shim.d.ts.map