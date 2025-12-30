/**
 * WebRTC Frame Interceptor for H.265 Decoding
 *
 * This interceptor is used for SEI-wrapped H.265 streams where the browser
 * cannot decode natively. For native H.265 support, the browser handles
 * decoding and no interception is needed.
 */
import type { FrameInterceptorOptions, InterceptorStats } from "./types.js";
export declare class FrameInterceptor {
    private decoder;
    private onFrame;
    private onError;
    private h265PayloadType;
    private forceInsertableStreams;
    private depacketizer;
    private isActive;
    private stats;
    constructor(options?: FrameInterceptorOptions);
    static isSupported(): {
        method: string | null;
        supported: boolean;
    };
    attach(receiver: RTCRtpReceiver): Promise<this>;
    private attachScriptTransform;
    private attachInsertableStreams;
    private processEncodedFrame;
    private processNAL;
    processRTPPacket(rtpPacket: Uint8Array): void;
    processBitstream(data: Uint8Array): void;
    getStats(): InterceptorStats;
}
export default FrameInterceptor;
//# sourceMappingURL=FrameInterceptor.d.ts.map