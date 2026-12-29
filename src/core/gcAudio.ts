// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
/**
 * GameCube sound to WAV: Nintendo DSP-ADPCM, in the standard Nintendo .dsp header (one channel) and in
 * Retro Studios' RS03 stream files (Metroid Prime 2: one or two channels, interleaved in blocks).
 */

const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const s16 = (b: Uint8Array, o: number) => { const v = (b[o] << 8) | b[o + 1]; return v & 0x8000 ? v - 0x10000 : v; };

/** Decodes `samples` samples of one channel of DSP-ADPCM (8-byte frames of 14 samples). */
export function decodeDspAdpcm(data: Uint8Array, coefs: number[], samples: number, hist1 = 0, hist2 = 0): Int16Array {
  const out = new Int16Array(samples);
  let h1 = hist1, h2 = hist2, n = 0;
  for (let f = 0; n < samples && f + 8 <= data.length; f += 8) {
    const ps = data[f];
    const scale = 1 << (ps & 0x0f);
    const pred = (ps >> 4) & 0x07;
    const c1 = coefs[pred * 2] ?? 0, c2 = coefs[pred * 2 + 1] ?? 0;
    for (let i = 0; i < 14 && n < samples; i++) {
      const byte = data[f + 1 + (i >> 1)];
      let nib = i & 1 ? byte & 0x0f : byte >> 4;
      if (nib >= 8) nib -= 16;
      let s = ((nib * scale) << 11) + 1024 + c1 * h1 + c2 * h2;
      s >>= 11;
      if (s > 32767) s = 32767; else if (s < -32768) s = -32768;
      out[n++] = s;
      h2 = h1; h1 = s;
    }
  }
  return out;
}

export type DecodedSound = { format: string; sampleRate: number; channels: Int16Array[]; loop?: { start: number; end: number } };

/** Retro Studios RS03 stream (.dsp in Metroid Prime 2). */
export function decodeRs03(b: Uint8Array): DecodedSound | null {
  if (b.length < 0x60 || b[0] !== 0x52 || b[1] !== 0x53 || b[2] !== 0x00 || b[3] !== 0x03) return null;
  const ch = u32(b, 0x04), samples = u32(b, 0x08), rate = u32(b, 0x0c), perChannel = u32(b, 0x10);
  if (ch < 1 || ch > 2 || !rate || rate > 96000 || !samples) return null;
  const loopFlag = (u32(b, 0x14) >>> 16) !== 0;
  const start = 0x60, block = 0x8f00;
  const channels: Int16Array[] = [];
  for (let c = 0; c < ch; c++) {
    // Gather this channel's blocks (interleaved: block 0 of each channel, then block 1 of each, ...).
    const bytes = new Uint8Array(perChannel);
    for (let got = 0, k = 0; got < perChannel; k++) {
      const len = Math.min(block, perChannel - got);
      const at = start + k * block * ch + c * len;
      if (at >= b.length) break;
      bytes.set(b.subarray(at, Math.min(b.length, at + len)), got);
      got += len;
    }
    const coefs = Array.from({ length: 16 }, (_, i) => s16(b, 0x20 + c * 0x20 + i * 2));
    channels.push(decodeDspAdpcm(bytes, coefs, samples));
  }
  return { format: 'Retro Studios RS03 (DSP-ADPCM)', sampleRate: rate, channels, ...(loopFlag ? { loop: { start: Math.floor(u32(b, 0x18) / 8) * 14, end: Math.floor(u32(b, 0x1c) / 8) * 14 } } : {}) };
}

/** Standard Nintendo DSP header (one channel; 0x60 bytes then data). */
export function decodeNintendoDsp(b: Uint8Array): DecodedSound | null {
  if (b.length < 0x60) return null;
  const samples = u32(b, 0x00), nibbles = u32(b, 0x04), rate = u32(b, 0x08), format = (b[0x0e] << 8) | b[0x0f];
  if (format !== 0 || !rate || rate > 96000 || !samples || nibbles < samples || Math.ceil(nibbles / 2) > b.length) return null;
  const coefs = Array.from({ length: 16 }, (_, i) => s16(b, 0x1c + i * 2));
  return { format: 'Nintendo DSP-ADPCM', sampleRate: rate, channels: [decodeDspAdpcm(b.subarray(0x60), coefs, samples, s16(b, 0x40), s16(b, 0x42))] };
}

export function decodeGcSound(b: Uint8Array): DecodedSound | null {
  return decodeRs03(b) ?? decodeNintendoDsp(b);
}

/** 16-bit PCM WAV file from decoded channels. */
export function toWav(s: DecodedSound): Uint8Array {
  const ch = s.channels.length, n = Math.min(...s.channels.map((c) => c.length));
  const data = n * ch * 2;
  const out = new Uint8Array(44 + data);
  const v = new DataView(out.buffer);
  const tag = (o: number, t: string) => { for (let i = 0; i < 4; i++) out[o + i] = t.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + data, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, s.sampleRate, true);
  v.setUint32(28, s.sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, data, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { v.setInt16(o, s.channels[c][i], true); o += 2; }
  return out;
}
