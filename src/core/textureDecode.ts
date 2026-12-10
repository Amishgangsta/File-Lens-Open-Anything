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
 * Unity texture pixel formats to RGBA (top row first). Written from the formats' public descriptions
 * (DirectX block compression, Unity's TextureFormat numbers).
 */

export const UNITY_TEXTURE_FORMAT: Record<number, string> = {
  1: 'Alpha8', 2: 'ARGB4444', 3: 'RGB24', 4: 'RGBA32', 5: 'ARGB32', 7: 'RGB565', 9: 'R16', 10: 'DXT1', 11: 'DXT3', 12: 'DXT5', 13: 'RGBA4444',
  14: 'BGRA32', 15: 'RHalf', 16: 'RGHalf', 17: 'RGBAHalf', 18: 'RFloat', 19: 'RGFloat', 20: 'RGBAFloat', 22: 'RGB9e5Float', 24: 'BC6H', 25: 'BC7',
  26: 'BC4', 27: 'BC5', 28: 'DXT1 (crunched)', 29: 'DXT5 (crunched)', 30: 'PVRTC_RGB2', 31: 'PVRTC_RGBA2', 32: 'PVRTC_RGB4', 33: 'PVRTC_RGBA4',
  34: 'ETC_RGB4', 41: 'EAC_R', 42: 'EAC_R_SIGNED', 43: 'EAC_RG', 44: 'EAC_RG_SIGNED', 45: 'ETC2_RGB', 46: 'ETC2_RGBA1', 47: 'ETC2_RGBA8',
  48: 'ASTC_RGB_4x4', 49: 'ASTC_RGB_5x5', 50: 'ASTC_RGB_6x6', 51: 'ASTC_RGB_8x8', 52: 'ASTC_RGB_10x10', 53: 'ASTC_RGB_12x12',
  54: 'ASTC_RGBA_4x4', 55: 'ASTC_RGBA_5x5', 56: 'ASTC_RGBA_6x6', 57: 'ASTC_RGBA_8x8', 58: 'ASTC_RGBA_10x10', 59: 'ASTC_RGBA_12x12',
  62: 'RG16', 63: 'R8', 64: 'ETC_RGB4 (crunched)', 65: 'ETC2_RGBA8 (crunched)',
};
export const textureFormatName = (f: number) => UNITY_TEXTURE_FORMAT[f] ?? `format ${f}`;

/** Bytes of the first (largest) picture for a format, or undefined when the format is not decoded here. */
export function firstLevelSize(format: number, w: number, h: number): number | undefined {
  const blocks = Math.ceil(w / 4) * Math.ceil(h / 4);
  const px = w * h;
  switch (format) {
    case 1: case 63: return px;
    case 2: case 13: case 7: case 9: case 62: case 15: return px * 2;
    case 3: return px * 3;
    case 4: case 5: case 14: case 16: case 18: return px * 4;
    case 17: case 19: return px * 8;
    case 20: return px * 16;
    case 10: case 26: case 34: case 45: return blocks * 8;
    case 11: case 12: case 27: case 47: return blocks * 16;
    default: return undefined;
  }
}

function half(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}
const clamp8 = (x: number) => (x <= 0 || Number.isNaN(x) ? 0 : x >= 1 ? 255 : Math.round(x * 255));

/** 565 color to [r,g,b] 0-255. */
const c565 = (c: number): [number, number, number] => { const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31; return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)]; };

/** Writes one 4x4 block of RGBA into the picture (clipped at the edges). */
function put(out: Uint8Array, w: number, h: number, bx: number, by: number, block: Uint8Array) {
  for (let y = 0; y < 4; y++) {
    const py = by * 4 + y; if (py >= h) break;
    for (let x = 0; x < 4; x++) {
      const px = bx * 4 + x; if (px >= w) break;
      const s = (y * 4 + x) * 4, o = (py * w + px) * 4;
      out[o] = block[s]; out[o + 1] = block[s + 1]; out[o + 2] = block[s + 2]; out[o + 3] = block[s + 3];
    }
  }
}

const PAL = new Uint8Array(16);
function colorBlock(d: Uint8Array, at: number, block: Uint8Array, dxt1: boolean) {
  const c0 = d[at] | (d[at + 1] << 8), c1 = d[at + 2] | (d[at + 3] << 8);
  const P = PAL;
  let r = (c0 >> 11) & 31, g = (c0 >> 5) & 63, b = c0 & 31;
  P[0] = (r << 3) | (r >> 2); P[1] = (g << 2) | (g >> 4); P[2] = (b << 3) | (b >> 2); P[3] = 255;
  r = (c1 >> 11) & 31; g = (c1 >> 5) & 63; b = c1 & 31;
  P[4] = (r << 3) | (r >> 2); P[5] = (g << 2) | (g >> 4); P[6] = (b << 3) | (b >> 2); P[7] = 255;
  if (c0 > c1 || !dxt1) {
    for (let k = 0; k < 3; k++) { P[8 + k] = ((2 * P[k] + P[4 + k]) / 3) | 0; P[12 + k] = ((P[k] + 2 * P[4 + k]) / 3) | 0; }
    P[11] = 255; P[15] = 255;
  } else {
    for (let k = 0; k < 3; k++) { P[8 + k] = ((P[k] + P[4 + k]) / 2) | 0; P[12 + k] = 0; }
    P[11] = 255; P[15] = 0;
  }
  const bits = (d[at + 4] | (d[at + 5] << 8) | (d[at + 6] << 16) | (d[at + 7] << 24)) >>> 0;
  for (let i = 0; i < 16; i++) { const q = ((bits >>> (2 * i)) & 3) * 4, o = i * 4; block[o] = P[q]; block[o + 1] = P[q + 1]; block[o + 2] = P[q + 2]; block[o + 3] = P[q + 3]; }
}

/** BC4-style 8-byte single-channel block: 16 values into dst[i*stride+ofs]. */
function channelBlock(d: Uint8Array, at: number, dst: Uint8Array, ofs: number) {
  const a0 = d[at], a1 = d[at + 1];
  const pal = [a0, a1];
  if (a0 > a1) for (let i = 1; i <= 6; i++) pal.push((((7 - i) * a0 + i * a1) / 7) | 0);
  else { for (let i = 1; i <= 4; i++) pal.push((((5 - i) * a0 + i * a1) / 5) | 0); pal.push(0, 255); }
  let bits = 0n; for (let i = 0; i < 6; i++) bits |= BigInt(d[at + 2 + i]) << BigInt(8 * i);
  for (let i = 0; i < 16; i++) dst[i * 4 + ofs] = pal[Number((bits >> BigInt(3 * i)) & 7n)];
}


// ---- ETC1 / ETC2 / EAC (Android) ------------------------------------------------------------------------------------
const ETC_MOD = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
const ETC_DIST = [3, 6, 11, 16, 23, 32, 41, 64];
const EAC_MOD = [[-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12], [-2, -5, -8, -13, 1, 4, 7, 12], [-2, -4, -6, -13, 1, 3, 5, 12],
  [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10], [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10],
  [-2, -6, -8, -10, 1, 5, 7, 9], [-2, -5, -8, -10, 1, 4, 7, 9], [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9],
  [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9], [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8]];
const c255 = (x: number) => (x < 0 ? 0 : x > 255 ? 255 : x);
const x4 = (v: number) => v * 17, x5 = (v: number) => (v << 3) | (v >> 2);

/** One ETC1/ETC2 RGB block (8 bytes at d[at]) into block (RGBA, row-major 4x4); alpha left as is. */
function etc2Block(d: Uint8Array, at: number, block: Uint8Array) {
  const b0 = d[at], b1 = d[at + 1], b2 = d[at + 2], b3 = d[at + 3];
  const lo = ((d[at + 4] << 24) | (d[at + 5] << 16) | (d[at + 6] << 8) | d[at + 7]) >>> 0;
  const idx = (x: number, y: number) => { const k = x * 4 + y; return (((lo >>> (k + 16)) & 1) << 1) | ((lo >>> k) & 1); };
  const set = (x: number, y: number, r: number, g: number, b: number) => { const o = (y * 4 + x) * 4; block[o] = c255(r); block[o + 1] = c255(g); block[o + 2] = c255(b); };
  const diff = (b3 & 2) !== 0, flip = (b3 & 1) !== 0;
  let c1: number[], c2: number[];
  if (!diff) { c1 = [x4(b0 >> 4), x4(b1 >> 4), x4(b2 >> 4)]; c2 = [x4(b0 & 15), x4(b1 & 15), x4(b2 & 15)]; }
  else {
    const sx = (v: number) => ((v & 4) ? v - 8 : v);
    const r = b0 >> 3, g = b1 >> 3, b = b2 >> 3;
    const r2 = r + sx(b0 & 7), g2 = g + sx(b1 & 7), bb2 = b + sx(b2 & 7);
    if (r2 < 0 || r2 > 31) {                                   // T mode
      const p1 = [x4((((b0 >> 3) & 3) << 2) | (b0 & 3)), x4(b1 >> 4), x4(b1 & 15)], q = [x4(b2 >> 4), x4(b2 & 15), x4(b3 >> 4)];
      const dd = ETC_DIST[(((b3 >> 2) & 3) << 1) | (b3 & 1)];
      const paint = [p1, q.map((v) => v + dd), q, q.map((v) => v - dd)];
      for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { const c = paint[idx(x, y)]; set(x, y, c[0], c[1], c[2]); }
      return;
    }
    if (g2 < 0 || g2 > 31) {                                   // H mode
      const r1 = (b0 >> 3) & 15, g1 = ((b0 & 7) << 1) | ((b1 >> 4) & 1), bl1 = (b1 & 8) | ((b1 & 3) << 1) | (b2 >> 7);
      const rr2 = (b2 >> 3) & 15, gg2 = ((b2 & 7) << 1) | (b3 >> 7), bl2 = (b3 >> 3) & 15;
      const ord = ((r1 << 8) | (g1 << 4) | bl1) >= ((rr2 << 8) | (gg2 << 4) | bl2) ? 1 : 0;
      const dd = ETC_DIST[(b3 & 4) | ((b3 & 1) << 1) | ord];
      const a = [x4(r1), x4(g1), x4(bl1)], c = [x4(rr2), x4(gg2), x4(bl2)];
      const paint = [a.map((v) => v + dd), a.map((v) => v - dd), c.map((v) => v + dd), c.map((v) => v - dd)];
      for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { const p = paint[idx(x, y)]; set(x, y, p[0], p[1], p[2]); }
      return;
    }
    if (bb2 < 0 || bb2 > 31) {                                 // planar mode
      const b4 = d[at + 4], b5 = d[at + 5], b6 = d[at + 6], b7 = d[at + 7];
      const e6 = (v: number) => (v << 2) | (v >> 4), e7 = (v: number) => (v << 1) | (v >> 6);
      const O = [e6((b0 >> 1) & 63), e7(((b0 & 1) << 6) | ((b1 >> 1) & 63)), e6(((b1 & 1) << 5) | (b2 & 0x18) | ((b2 & 3) << 1) | (b3 >> 7))];
      const H = [e6((((b3 >> 2) & 31) << 1) | (b3 & 1)), e7(b4 >> 1), e6(((b4 & 1) << 5) | (b5 >> 3))];
      const V = [e6(((b5 & 7) << 3) | (b6 >> 5)), e7(((b6 & 31) << 2) | (b7 >> 6)), e6(b7 & 63)];
      for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
        const ch = (k: number) => (x * (H[k] - O[k]) + y * (V[k] - O[k]) + 4 * O[k] + 2) >> 2;
        set(x, y, ch(0), ch(1), ch(2));
      }
      return;
    }
    c1 = [x5(r), x5(g), x5(b)]; c2 = [x5(r2), x5(g2), x5(bb2)];
  }
  const t1 = ETC_MOD[(b3 >> 5) & 7], t2 = ETC_MOD[(b3 >> 2) & 7];
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
    const second = flip ? y >= 2 : x >= 2;
    const c = second ? c2 : c1, t = second ? t2 : t1;
    const i = idx(x, y), m = i === 0 ? t[0] : i === 1 ? t[1] : i === 2 ? -t[0] : -t[1];
    set(x, y, c[0] + m, c[1] + m, c[2] + m);
  }
}

/** EAC 8-bit alpha block (8 bytes) into channel 3. */
function eacAlpha(d: Uint8Array, at: number, block: Uint8Array) {
  const base = d[at], mul = d[at + 1] >> 4, tab = EAC_MOD[d[at + 1] & 15];
  let bits = 0n; for (let i = 2; i < 8; i++) bits = (bits << 8n) | BigInt(d[at + i]);
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
    const k = x * 4 + y, i = Number((bits >> BigInt(45 - 3 * k)) & 7n);
    block[(y * 4 + x) * 4 + 3] = c255(base + tab[i] * mul);
  }
}

/**
 * Decodes the first picture of a texture to RGBA, top row first (Unity keeps the bottom row first).
 * Throws for formats not decoded yet (crunched, BC6H/BC7, ETC2 punch-through, EAC R/RG, ASTC, PVRTC).
 */
export function decodeTexture(format: number, w: number, h: number, d: Uint8Array, bottomUp = true): Uint8Array {
  const need = firstLevelSize(format, w, h);
  if (need === undefined) throw new Error(`Pictures in ${textureFormatName(format)} are not decoded yet.`);
  if (d.length < need) throw new Error(`The picture data is short: ${d.length} of ${need} bytes.`);
  const out = new Uint8Array(w * h * 4);
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const px = (i: number, r: number, g: number, b: number, a: number) => { out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = a; };
  const n = w * h;
  switch (format) {
    case 1: for (let i = 0; i < n; i++) px(i, 255, 255, 255, d[i]); break;
    case 63: for (let i = 0; i < n; i++) px(i, d[i], 0, 0, 255); break;
    case 62: for (let i = 0; i < n; i++) px(i, d[2 * i], d[2 * i + 1], 0, 255); break;
    case 9: for (let i = 0; i < n; i++) px(i, d[2 * i + 1], 0, 0, 255); break;
    case 2: for (let i = 0; i < n; i++) { const v = dv.getUint16(2 * i, true); px(i, ((v >> 8) & 15) * 17, ((v >> 4) & 15) * 17, (v & 15) * 17, (v >> 12) * 17); } break;
    case 13: for (let i = 0; i < n; i++) { const v = dv.getUint16(2 * i, true); px(i, (v >> 12) * 17, ((v >> 8) & 15) * 17, ((v >> 4) & 15) * 17, (v & 15) * 17); } break;
    case 7: for (let i = 0; i < n; i++) { const [r, g, b] = c565(dv.getUint16(2 * i, true)); px(i, r, g, b, 255); } break;
    case 3: for (let i = 0; i < n; i++) px(i, d[3 * i], d[3 * i + 1], d[3 * i + 2], 255); break;
    case 4: out.set(d.subarray(0, n * 4)); break;
    case 5: for (let i = 0; i < n; i++) px(i, d[4 * i + 1], d[4 * i + 2], d[4 * i + 3], d[4 * i]); break;
    case 14: for (let i = 0; i < n; i++) px(i, d[4 * i + 2], d[4 * i + 1], d[4 * i], d[4 * i + 3]); break;
    case 15: for (let i = 0; i < n; i++) px(i, clamp8(half(dv.getUint16(2 * i, true))), 0, 0, 255); break;
    case 16: for (let i = 0; i < n; i++) px(i, clamp8(half(dv.getUint16(4 * i, true))), clamp8(half(dv.getUint16(4 * i + 2, true))), 0, 255); break;
    case 17: for (let i = 0; i < n; i++) px(i, ...([0, 1, 2, 3].map((k) => clamp8(half(dv.getUint16(8 * i + 2 * k, true)))) as [number, number, number, number])); break;
    case 18: for (let i = 0; i < n; i++) px(i, clamp8(dv.getFloat32(4 * i, true)), 0, 0, 255); break;
    case 19: for (let i = 0; i < n; i++) px(i, clamp8(dv.getFloat32(8 * i, true)), clamp8(dv.getFloat32(8 * i + 4, true)), 0, 255); break;
    case 20: for (let i = 0; i < n; i++) px(i, ...([0, 1, 2, 3].map((k) => clamp8(dv.getFloat32(16 * i + 4 * k, true))) as [number, number, number, number])); break;
    default: {
      const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4);
      const block = new Uint8Array(64);
      let at = 0;
      for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
        if (format === 10) { colorBlock(d, at, block, true); at += 8; }
        else if (format === 11) { colorBlock(d, at + 8, block, false); for (let i = 0; i < 16; i++) block[i * 4 + 3] = ((d[at + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17; at += 16; }
        else if (format === 12) { colorBlock(d, at + 8, block, false); channelBlock(d, at, block, 3); at += 16; }
        else if (format === 26) { channelBlock(d, at, block, 0); for (let i = 0; i < 16; i++) { block[i * 4 + 1] = block[i * 4 + 2] = block[i * 4]; block[i * 4 + 3] = 255; } at += 8; }
        else if (format === 27) { channelBlock(d, at, block, 0); channelBlock(d, at + 8, block, 1); for (let i = 0; i < 16; i++) { block[i * 4 + 2] = 0; block[i * 4 + 3] = 255; } at += 16; }
        else if (format === 34 || format === 45) { etc2Block(d, at, block); for (let i = 0; i < 16; i++) block[i * 4 + 3] = 255; at += 8; }
        else if (format === 47) { etc2Block(d, at + 8, block); eacAlpha(d, at, block); at += 16; }
        else throw new Error(`Pictures in ${textureFormatName(format)} are not decoded yet.`);
        put(out, w, h, bx, by, block);
      }
    }
  }
  // Unity stores the bottom row first.
  if (!bottomUp) return out;
  const flipped = new Uint8Array(out.length), row = w * 4;
  for (let y = 0; y < h; y++) flipped.set(out.subarray(y * row, y * row + row), (h - 1 - y) * row);
  return flipped;
}
