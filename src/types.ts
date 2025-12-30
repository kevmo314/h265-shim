// WASM Module interface
export interface DecoderModule {
  _decoder_init(): number;
  _decoder_free(): void;
  _decoder_push_data(ptr: number, length: number): number;
  _decoder_push_end_of_frame(): void;
  _decoder_decode(): number;
  _decoder_get_next_picture(): number;
  _decoder_get_width(): number;
  _decoder_get_height(): number;
  _decoder_get_chroma_width(): number;
  _decoder_get_chroma_height(): number;
  _decoder_get_bits_per_pixel(): number;
  _decoder_get_chroma_format(): number;
  _decoder_get_full_range_flag(): number;
  _decoder_get_y_plane(stridePtr: number): number;
  _decoder_get_u_plane(stridePtr: number): number;
  _decoder_get_v_plane(stridePtr: number): number;
  _decoder_get_y_stride(): number;
  _decoder_get_u_stride(): number;
  _decoder_get_v_stride(): number;
  _decoder_get_plane_8bit(channel: number): number;
  _decoder_flush(): void;
  _decoder_reset(): void;
  _decoder_get_version(): number;
  _decoder_alloc_input(size: number): number;
  _decoder_free_input(ptr: number): void;
  _malloc(size: number): number;
  _free(ptr: number): void;
  HEAPU8: Uint8Array;
  getValue(ptr: number, type: string): number;
  UTF8ToString(ptr: number): string;
}

// Decoded frame from WASM decoder
export interface DecodedFrame {
  width: number;
  height: number;
  chromaWidth?: number;
  chromaHeight?: number;
  strideY: number;
  strideU: number;
  strideV: number;
  getY(): Uint8Array;
  getU(): Uint8Array;
  getV(): Uint8Array;
}

// Decoder interface (abstraction for WASM and WebCodecs)
export interface Decoder {
  pushData(data: Uint8Array): number;
  pushEndOfFrame(): void;
  decode(): number;
  getNextPicture(): DecodedFrame | null;
  flush(): void;
  reset(): void;
}

// WebCodecs support check result
export interface WebCodecsSupport {
  supported: boolean;
  codec?: string;
  reason?: string;
}

// Frame interceptor options
export interface FrameInterceptorOptions {
  decoder?: Decoder;
  onFrame?: (frame: DecodedFrame) => void;
  onError?: (error: unknown) => void;
  payloadType?: number;
  forceInsertableStreams?: boolean;
}

// Interceptor stats
export interface InterceptorStats {
  packetsReceived: number;
  framesDecoded: number;
  errors: number;
}

// H265Shim options
export interface H265ShimOptions {
  preferWebCodecs?: boolean;
  preferHardware?: boolean;
  enableSIMD?: boolean;
  enableThreads?: boolean;
  wasmPath?: string;
  forceInsertableStreams?: boolean;
}

// Capability check result
export interface Capabilities {
  webCodecsH265: WebCodecsSupport;
  frameInterception: { method: string | null; supported: boolean };
  wasmSIMD: boolean;
  sharedArrayBuffer: boolean;
}

// Receiver attachment result
export interface ReceiverAttachment {
  getStats(): InterceptorStats;
}

// Result of mungeOffer
export interface MungeOfferResult {
  localOffer: RTCSessionDescriptionInit;
  remoteOffer: RTCSessionDescriptionInit;
}

// Result of mungeAnswer
export interface MungeAnswerResult {
  localAnswer: RTCSessionDescriptionInit;
  attach: (
    receiver: RTCRtpReceiver,
    canvas: HTMLCanvasElement,
  ) => Promise<ReceiverAttachment>;
}

// Codec info extracted from SDP
export interface CodecInfo {
  payloadType: number;
  codecName: string;
  clockRate: number;
  fmtpParams?: string;
  rtcpFbLines: string[];
}
