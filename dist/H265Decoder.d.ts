/**
 * H.265/HEVC Decoder - TypeScript wrapper for WASM decoder
 */
import type { DecodedFrame } from "./types.js";
export declare class H265Decoder {
    private module;
    private initialized;
    private inputBuffer;
    private inputBufferSize;
    init(): Promise<void>;
    getVersion(): string;
    pushData(data: Uint8Array): number;
    pushEndOfFrame(): void;
    decode(): number;
    getNextPicture(): DecodedFrame | null;
    decodeFrame(data: Uint8Array): DecodedFrame | null;
    flush(): void;
    reset(): void;
    destroy(): void;
}
export default H265Decoder;
//# sourceMappingURL=H265Decoder.d.ts.map