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
/** PNG pictures read by File Lens itself (all colour types, 1–16 bits, plain or interlaced), as RGBA. */
import { inflateWithin } from './inflate';

export interface Picture { width: number; height: number; rgba: Uint8Array }

export function decodePng(bytes: Uint8Array): Picture {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 33 || sig.some((v, i) => bytes[i] !== v)) throw new Error('Not a PNG picture.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let w = 0, h = 0, depth = 0, type = 0, compression = 0, filter = 0, interlace = 0; let palette: Uint8Array | undefined; let trns: Uint8Array | undefined; const idat: Uint8Array[] = [];
  for (let o = 8; o + 8 <= bytes.length;) {
    const len = dv.getUint32(o), name = String.fromCharCode(...bytes.subarray(o + 4, o + 8)), body = bytes.subarray(o + 8, o + 8 + len);
    if (name === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); depth = body[8]; type = body[9]; compression = body[10]; filter = body[11]; interlace = body[12]; }
    else if (name === 'PLTE') palette = body; else if (name === 'tRNS') trns = body; else if (name === 'IDAT') idat.push(body); else if (name === 'IEND') break;
    o += 12 + len;
  }
  if (!w || !h) throw new Error('PNG without a header.');
  if (w * h > 120_000_000) throw new Error(`Picture too large (${w}×${h}).`);
  const all = new Uint8Array(idat.reduce((n, b) => n + b.length, 0)); let p = 0; for (const b of idat) { all.set(b, p); p += b.length; }
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type]; if (!ch) throw new Error(`Unknown PNG colour type ${type}.`);
  // What the allowance below is worked out from has to be what a picture can really have.
  const depths = ({ 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] } as Record<number, number[]>)[type];
  if (!depths.includes(depth) || compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1)) throw new Error('PNG with a header that can not be: damaged.');
  // Each row has one byte more than its picture points take. In seven passes the rows are shorter and there are more of them.
  const raw = inflateWithin(all, (Math.ceil((w * ch * depth) / 8) + 1) * h * (interlace ? 2 : 1) + 64);
  const bpp = Math.max(1, (ch * depth) >> 3), out = new Uint8Array(w * h * 4);
  const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  let at = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy); if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * ch * depth) / 8); let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[at++], line = raw.slice(at, at + stride); at += stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        line[i] = (line[i] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? paeth(a, b, c) : 0)) & 255;
      }
      prev = line;
      for (let x = 0; x < pw; x++) {
        const s = (k: number) => { // sample k of this pixel, scaled to 8 bits
          if (depth === 8) return line[x * ch + k]; if (depth === 16) return line[(x * ch + k) * 2];
          const bit = (x * ch + k) * depth, v = (line[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
          return type === 3 ? v : Math.round((v * 255) / ((1 << depth) - 1));
        };
        const rawv = (k: number) => { if (depth === 16) return (line[(x * ch + k) * 2] << 8) | line[(x * ch + k) * 2 + 1]; if (depth === 8) return line[x * ch + k]; const bit = (x * ch + k) * depth; return (line[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1); };
        const q = ((y0 + y * dy) * w + x0 + x * dx) * 4; let r: number, g: number, bl: number, al = 255;
        if (type === 3) { const i = s(0); r = palette?.[i * 3] ?? 0; g = palette?.[i * 3 + 1] ?? 0; bl = palette?.[i * 3 + 2] ?? 0; al = trns && i < trns.length ? trns[i] : 255; }
        else if (type === 0 || type === 4) { r = g = bl = s(0); if (type === 4) al = s(1); else if (trns && trns.length >= 2 && rawv(0) === ((trns[0] << 8) | trns[1])) al = 0; }
        else { r = s(0); g = s(1); bl = s(2); if (type === 6) al = s(3); else if (trns && trns.length >= 6 && rawv(0) === ((trns[0] << 8) | trns[1]) && rawv(1) === ((trns[2] << 8) | trns[3]) && rawv(2) === ((trns[4] << 8) | trns[5])) al = 0; }
        out[q] = r; out[q + 1] = g; out[q + 2] = bl; out[q + 3] = al;
      }
    }
  }
  return { width: w, height: h, rgba: out };
}
function paeth(a: number, b: number, c: number) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
