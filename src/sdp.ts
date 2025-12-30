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

export function parseSDP(sdp: string): SDPSections {
  const lines = sdp.split("\r\n").filter((l) => l.length > 0);
  const sections: SDPSections = { global: [], media: [] };
  let currentMedia: MediaSection | null = null;

  for (const line of lines) {
    if (line.startsWith("m=")) {
      if (currentMedia) sections.media.push(currentMedia);
      currentMedia = { mLine: line, lines: [] };
    } else if (currentMedia) {
      currentMedia.lines.push(line);
    } else {
      sections.global.push(line);
    }
  }
  if (currentMedia) sections.media.push(currentMedia);

  return sections;
}

export function serializeSDP(sections: SDPSections): string {
  const lines = [...sections.global];
  for (const media of sections.media) {
    lines.push(media.mLine);
    lines.push(...media.lines);
  }
  return lines.join("\r\n") + "\r\n";
}

export function findAvailablePayloadType(
  mediaSection: MediaSection,
  preferred = 126,
): number {
  const mLine = mediaSection.mLine;
  const usedPTs = new Set<number>();

  const match = mLine.match(/^m=video\s+\d+\s+\S+\s+(.+)$/);
  if (match) {
    match[1].split(" ").forEach((pt) => usedPTs.add(parseInt(pt, 10)));
  }

  for (const line of mediaSection.lines) {
    const rtpmapMatch = line.match(/^a=rtpmap:(\d+)/);
    if (rtpmapMatch) {
      usedPTs.add(parseInt(rtpmapMatch[1], 10));
    }
  }

  if (!usedPTs.has(preferred)) return preferred;
  for (let pt = 96; pt <= 127; pt++) {
    if (!usedPTs.has(pt)) return pt;
  }

  throw new Error("No available dynamic payload types");
}

export function hasH265(sdp: string): boolean {
  return /a=rtpmap:\d+\s+H265\//i.test(sdp);
}

export function findH264Codecs(media: MediaSection): CodecInfo[] {
  const codecs: CodecInfo[] = [];

  for (const line of media.lines) {
    const rtpmapMatch = line.match(/^a=rtpmap:(\d+)\s+(H264)\/(\d+)/i);
    if (rtpmapMatch) {
      const pt = parseInt(rtpmapMatch[1], 10);
      const codecName = rtpmapMatch[2];
      const clockRate = parseInt(rtpmapMatch[3], 10);

      // Find fmtp line for this PT
      let fmtpParams: string | undefined;
      const fmtpLine = media.lines.find((l) =>
        l.match(new RegExp(`^a=fmtp:${pt}\\s+`)),
      );
      if (fmtpLine) {
        fmtpParams = fmtpLine.replace(new RegExp(`^a=fmtp:${pt}\\s+`), "");
      }

      // Find rtcp-fb lines for this PT
      const rtcpFbLines = media.lines.filter((l) =>
        l.match(new RegExp(`^a=rtcp-fb:${pt}\\s+`)),
      );

      codecs.push({
        payloadType: pt,
        codecName,
        clockRate,
        fmtpParams,
        rtcpFbLines,
      });
    }
  }

  return codecs;
}

export function cloneCodecWithNewPT(codec: CodecInfo, newPT: number): string[] {
  const lines: string[] = [];

  lines.push(`a=rtpmap:${newPT} ${codec.codecName}/${codec.clockRate}`);

  if (codec.fmtpParams) {
    lines.push(`a=fmtp:${newPT} ${codec.fmtpParams}`);
  }

  for (const fbLine of codec.rtcpFbLines) {
    const fbParams = fbLine.replace(/^a=rtcp-fb:\d+\s+/, "");
    lines.push(`a=rtcp-fb:${newPT} ${fbParams}`);
  }

  return lines;
}

export function convertToH265SEIWrapped(
  codec: CodecInfo,
  newPT: number,
): string[] {
  const lines: string[] = [];

  lines.push(`a=rtpmap:${newPT} H265/90000`);
  lines.push(
    `a=fmtp:${newPT} h264-sei-wrapped=1;profile-space=0;profile-id=1;tier-flag=0;level-id=120`,
  );

  for (const fbLine of codec.rtcpFbLines) {
    const fbParams = fbLine.replace(/^a=rtcp-fb:\d+\s+/, "");
    lines.push(`a=rtcp-fb:${newPT} ${fbParams}`);
  }

  return lines;
}

export function findSEIWrappedH265(sdp: string): {
  found: boolean;
  payloadType: number;
} {
  const sections = parseSDP(sdp);

  for (const media of sections.media) {
    if (!media.mLine.startsWith("m=video")) continue;

    for (const line of media.lines) {
      const rtpmapMatch = line.match(/^a=rtpmap:(\d+)\s+H265\//i);
      if (rtpmapMatch) {
        const pt = parseInt(rtpmapMatch[1], 10);
        // Check if fmtp has h264-sei-wrapped=1
        const fmtpLine = media.lines.find(
          (l) =>
            l.match(new RegExp(`^a=fmtp:${pt}\\s+`)) &&
            l.includes("h264-sei-wrapped=1"),
        );
        if (fmtpLine) {
          return { found: true, payloadType: pt };
        }
      }
    }
  }

  return { found: false, payloadType: 0 };
}

export function convertSEIWrappedToH264(
  sdp: string,
  payloadType: number,
): string {
  const sections = parseSDP(sdp);

  for (const media of sections.media) {
    if (!media.mLine.startsWith("m=video")) continue;

    media.lines = media.lines.map((line) => {
      // Convert H265 rtpmap to H264
      const rtpmapMatch = line.match(
        new RegExp(`^a=rtpmap:${payloadType}\\s+H265/(\\d+)`),
      );
      if (rtpmapMatch) {
        return `a=rtpmap:${payloadType} H264/${rtpmapMatch[1]}`;
      }

      // Convert fmtp: remove h264-sei-wrapped=1, add H.264 profile
      const fmtpMatch = line.match(new RegExp(`^a=fmtp:${payloadType}\\s+`));
      if (fmtpMatch) {
        return `a=fmtp:${payloadType} level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f`;
      }

      return line;
    });
  }

  return serializeSDP(sections);
}
