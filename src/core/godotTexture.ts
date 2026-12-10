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
 * Godot 4 textures (.ctex, "GST2") back to pictures.
 * The picture inside is usually a whole PNG or WebP file, kept as it is; raw pixels are turned into a PNG.
 * Textures compressed for graphics cards (S3TC, ETC, ASTC, Basis) are named but not decoded.
 * Layout from Godot's scene/resources/compressed_texture.cpp (MIT).
 */
import { deflate } from 'pako';

export type GodotPicture =
  | { ok: true; width: number; height: number; type: 'png' | 'webp'; bytes: Uint8Array; how: string }
  | { ok: false; width: number; height: number; reason: string };

/** Godot Image::Format names, in order. */
const IMAGE_FORMATS = ['L8', 'LA8', 'R8', 'RG8', 'RGB8', 'RGBA8', 'RGBA4444', 'RGB565', 'RF', 'RGF', 'RGBF', 'RGBAF', 'RH', 'RGH', 'RGBH', 'RGBAH',
  'RGBE9995', 'DXT1', 'DXT3', 'DXT5', 'RGTC_R', 'RGTC_RG', 'BPTC_RGBA', 'BPTC_RGBF', 'BPTC_RGBFU', 'ETC', 'ETC2_R11', 'ETC2_R11S', 'ETC2_RG11',
  'ETC2_RG11S', 'ETC2_RGB8', 'ETC2_RGBA8', 'ETC2_RGB8A1', 'ETC2_RA_AS_RG', 'DXT5_RA_AS_RG', 'ASTC_4x4', 'ASTC_4x4_HDR', 'ASTC_8x8', 'ASTC_8x8_HDR'];
const DATA = ['raw pixels', 'PNG', 'WebP', 'Basis Universal'];

export function ctexToPicture(b: Uint8Array): GodotPicture {
  if (b.length < 56 || String.fromCharCode(...b.subarray(0, 4)) !== 'GST2') throw new Error('Not a Godot 4 texture (no GST2 header).');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const width = v.getUint32(8, true), height = v.getUint32(12, true);
  const dataFormat = v.getUint32(36, true);
  const w = v.getUint16(40, true), h = v.getUint16(42, true);
  const format = v.getUint32(48, true);
  const fmt = IMAGE_FORMATS[format] ?? `format ${format}`;
  if (dataFormat === 1 || dataFormat === 2) {
    const size = v.getUint32(52, true);
    return { ok: true, width, height, type: dataFormat === 1 ? 'png' : 'webp', bytes: b.subarray(56, 56 + size), how: `${DATA[dataFormat]} stored inside the texture (${fmt})` };
  }
  if (dataFormat === 0) {
    const channels = { L8: 1, LA8: 2, R8: 1, RG8: 2, RGB8: 3, RGBA8: 4 }[fmt];
    if (!channels) return { ok: false, width, height, reason: `Pixels are in ${fmt}, a graphics-card format File Lens does not turn into a picture yet.` };
    const px = b.subarray(52, 52 + w * h * channels);
    return { ok: true, width: w, height: h, type: 'png', bytes: pngFromPixels(px, w, h, channels, fmt), how: `raw ${fmt} pixels, written as PNG` };
  }
  return { ok: false, width, height, reason: `Stored as ${DATA[dataFormat] ?? `data format ${dataFormat}`}, which File Lens does not turn into a picture yet.` };
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(parts: Uint8Array[]): number { let c = 0xffffffff; for (const p of parts) for (const x of p) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** A plain PNG from 8-bit pixels (1 to 4 channels; R8/RG8 become grey/grey+alpha). */
/** `compress` lets callers with a faster zlib (Node's) use it; the default works everywhere. */
export function pngFromPixels(px: Uint8Array, w: number, h: number, channels: number, fmt = '', compress: (b: Uint8Array) => Uint8Array = deflate): Uint8Array {
  // PNG colour types: 0 grey, 4 grey+alpha, 2 RGB, 6 RGBA. RG8 is shown as red/green in RGB.
  let ch = channels, data = px;
  if (fmt === 'RG8') { ch = 3; data = new Uint8Array(w * h * 3); for (let i = 0; i < w * h; i++) { data[i * 3] = px[i * 2]; data[i * 3 + 1] = px[i * 2 + 1]; } }
  const type = { 1: 0, 2: 4, 3: 2, 4: 6 }[ch]!;
  const raw = new Uint8Array((w * ch + 1) * h);
  for (let y = 0; y < h; y++) raw.set(data.subarray(y * w * ch, (y + 1) * w * ch), y * (w * ch + 1) + 1);
  const chunk = (name: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length), dv = new DataView(out.buffer);
    const tag = new TextEncoder().encode(name);
    dv.setUint32(0, body.length); out.set(tag, 4); out.set(body, 8); dv.setUint32(8 + body.length, crc32([tag, body]));
    return out;
  };
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = type;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', compress(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
