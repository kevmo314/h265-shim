/**
 * SEI Depacketizer for H.265 wrapped in H.264 SEI NAL units
 *
 * Handles the custom SEI wrapping format:
 * - NAL type 0x06 (H.264 SEI)
 * - Fragment index byte
 * - Fragment total byte
 * - Payload with escaped start codes (00 00 00 02 instead of 00 00 00 01)
 */

interface PendingFragment {
  total: number;
  frags: Map<number, Uint8Array>;
}

export class SEIDepacketizer {
  private pendingFragments = new Map<number, PendingFragment>();

  /**
   * Process a single RTP frame, returns H.265 Annex B data when complete
   * @param data - The RTP payload data
   * @param timestamp - The RTP timestamp (90kHz clock)
   * @returns H.265 Annex B data if frame is complete, null otherwise
   */
  process(data: Uint8Array, timestamp: number): Uint8Array | null {
    // Skip browser-added start code prefix
    let offset = 0;
    if (
      data.length >= 4 &&
      data[0] === 0 &&
      data[1] === 0 &&
      data[2] === 0 &&
      data[3] === 1
    ) {
      offset = 4;
    } else if (
      data.length >= 3 &&
      data[0] === 0 &&
      data[1] === 0 &&
      data[2] === 1
    ) {
      offset = 3;
    }

    // Expect SEI NAL type 0x06 followed by fragment header
    if (data.length < offset + 3 || data[offset] !== 0x06) {
      return null;
    }

    const fragIndex = data[offset + 1];
    const fragTotal = data[offset + 2];
    const payload = data.slice(offset + 3);

    // Single fragment case - return immediately
    if (fragTotal === 1) {
      return this.unwrap(payload);
    }

    // Multi-fragment reassembly
    if (!this.pendingFragments.has(timestamp)) {
      this.pendingFragments.set(timestamp, {
        total: fragTotal,
        frags: new Map(),
      });
    }
    const pending = this.pendingFragments.get(timestamp)!;
    pending.frags.set(fragIndex, payload);

    // Check if complete
    if (pending.frags.size === pending.total) {
      const parts: number[] = [];
      for (let i = 0; i < pending.total; i++) {
        const frag = pending.frags.get(i);
        if (frag) {
          parts.push(...frag);
        }
      }
      this.pendingFragments.delete(timestamp);
      return this.unwrap(new Uint8Array(parts));
    }

    // Cleanup stale fragments (> 1 second old at 90kHz clock)
    for (const [ts] of this.pendingFragments) {
      if (Math.abs(timestamp - ts) > 90000) {
        this.pendingFragments.delete(ts);
      }
    }

    return null; // Incomplete, waiting for more fragments
  }

  /**
   * Convert escaped start codes back to real start codes
   * 00 00 00 02 -> 00 00 00 01
   */
  private unwrap(data: Uint8Array): Uint8Array {
    const result: number[] = [];
    for (let i = 0; i < data.length; i++) {
      if (
        i + 3 < data.length &&
        data[i] === 0 &&
        data[i + 1] === 0 &&
        data[i + 2] === 0 &&
        data[i + 3] === 2
      ) {
        result.push(0, 0, 0, 1);
        i += 3;
      } else {
        result.push(data[i]);
      }
    }
    return new Uint8Array(result);
  }

  /**
   * Reset the depacketizer state
   */
  reset(): void {
    this.pendingFragments.clear();
  }
}

export default SEIDepacketizer;
