/**
 * WebCodecs H.265 Decoder
 */
import type { WebCodecsSupport } from "./types.js";
export declare function isWebCodecsH265Supported(): Promise<WebCodecsSupport>;
interface WebCodecsDecoderOptions {
    onFrame?: (frame: VideoFrame) => void;
    onError?: (error: DOMException) => void;
    width?: number;
    height?: number;
}
export declare class WebCodecsDecoder {
    private decoder;
    private initialized;
    private onFrame;
    private onError;
    private frameCount;
    private codec;
    private pendingData;
    init(options?: WebCodecsDecoderOptions): Promise<boolean>;
    pushData(data: Uint8Array): number;
    pushEndOfFrame(): void;
    decode(): number;
    getNextPicture(): null;
    flush(): Promise<void>;
    reset(): Promise<void>;
    getState(): {
        initialized: boolean;
        state: string;
        frameCount: number;
        codec: string | null;
    };
    destroy(): void;
}
export declare function renderVideoFrame(canvas: HTMLCanvasElement, videoFrame: VideoFrame): boolean;
export default WebCodecsDecoder;
//# sourceMappingURL=WebCodecsDecoder.d.ts.map