/**
 * H.265/HEVC Decoder - TypeScript wrapper for WASM decoder
 */
export class H265Decoder {
    constructor() {
        this.module = null;
        this.initialized = false;
        this.inputBuffer = null;
        this.inputBufferSize = 0;
    }
    async init() {
        if (this.initialized)
            return;
        const createDecoder = (await import("./h265-decoder.js"))
            .default;
        this.module = await createDecoder();
        const result = this.module._decoder_init();
        if (result !== 0) {
            throw new Error(`Failed to initialize decoder: ${result}`);
        }
        this.initialized = true;
        console.log(`H265Decoder initialized, libde265 version: ${this.getVersion()}`);
    }
    getVersion() {
        if (!this.initialized || !this.module)
            return "not initialized";
        const ptr = this.module._decoder_get_version();
        return this.module.UTF8ToString(ptr);
    }
    pushData(data) {
        if (!this.initialized || !this.module) {
            throw new Error("Decoder not initialized");
        }
        if (this.inputBufferSize < data.length) {
            if (this.inputBuffer) {
                this.module._decoder_free_input(this.inputBuffer);
            }
            this.inputBufferSize = Math.max(data.length, 1024 * 1024);
            this.inputBuffer = this.module._decoder_alloc_input(this.inputBufferSize);
        }
        this.module.HEAPU8.set(data, this.inputBuffer);
        return this.module._decoder_push_data(this.inputBuffer, data.length);
    }
    pushEndOfFrame() {
        if (!this.initialized || !this.module)
            return;
        this.module._decoder_push_end_of_frame();
    }
    decode() {
        if (!this.initialized || !this.module) {
            throw new Error("Decoder not initialized");
        }
        return this.module._decoder_decode();
    }
    getNextPicture() {
        if (!this.initialized || !this.module)
            return null;
        const result = this.module._decoder_get_next_picture();
        if (result !== 0)
            return null;
        const module = this.module;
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
    }
    decodeFrame(data) {
        this.pushData(data);
        this.pushEndOfFrame();
        const result = this.decode();
        if (result === 0) {
            return this.getNextPicture();
        }
        return null;
    }
    flush() {
        if (!this.initialized || !this.module)
            return;
        this.module._decoder_flush();
    }
    reset() {
        if (!this.initialized || !this.module)
            return;
        this.module._decoder_reset();
    }
    destroy() {
        if (!this.initialized || !this.module)
            return;
        if (this.inputBuffer) {
            this.module._decoder_free_input(this.inputBuffer);
            this.inputBuffer = null;
        }
        this.module._decoder_free();
        this.initialized = false;
    }
}
export default H265Decoder;
//# sourceMappingURL=H265Decoder.js.map