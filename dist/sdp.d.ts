/**
 * SDP Manipulation for H.265/HEVC WebRTC Support
 */
import type { CodecInfo } from "./types.js";
export interface MediaSection {
    mLine: string;
    lines: string[];
    h265PayloadType?: number;
}
export interface SDPSections {
    global: string[];
    media: MediaSection[];
}
export declare function parseSDP(sdp: string): SDPSections;
export declare function serializeSDP(sections: SDPSections): string;
export declare function findAvailablePayloadType(mediaSection: MediaSection, preferred?: number): number;
export declare function hasH265(sdp: string): boolean;
export declare function findH264Codecs(media: MediaSection): CodecInfo[];
export declare function cloneCodecWithNewPT(codec: CodecInfo, newPT: number): string[];
export declare function convertToH265SEIWrapped(codec: CodecInfo, newPT: number): string[];
export declare function findSEIWrappedH265(sdp: string): {
    found: boolean;
    payloadType: number;
};
export declare function convertSEIWrappedToH264(sdp: string, payloadType: number): string;
//# sourceMappingURL=sdp.d.ts.map