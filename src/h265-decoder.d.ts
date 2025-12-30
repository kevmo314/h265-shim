import type { DecoderModule } from "./types.js";

declare const createDecoder: () => Promise<DecoderModule>;
export default createDecoder;
