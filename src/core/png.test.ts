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
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng } from './png';

const chunk = (name: string, b: Uint8Array) => { const out = new Uint8Array(12 + b.length); new DataView(out.buffer).setUint32(0, b.length); out.set(new TextEncoder().encode(name), 4); out.set(b, 8); return out; };
/** A small black picture with the header as asked for; `data`: how many bytes are packed in it. */
function png({ w = 8, h = 8, depth = 8, type = 0, compression = 0, filter = 0, interlace = 0, data = 1024 } = {}) {
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head.set([depth, type, compression, filter, interlace], 8);
  return Buffer.concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(new Uint8Array(data))), chunk('IEND', new Uint8Array(0))]);
}
const legal: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
describe('the header of a PNG picture', () => {
  it('is accepted in every legal combination', () => {
    // 8 x 8: at most 8 bytes a point, one more for each row; in seven passes there are 15 rows.
    for (const [type, depths] of Object.entries(legal)) for (const depth of depths) for (const interlace of [0, 1]) {
      const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[+type], data = (Math.ceil((8 * ch * depth) / 8) + 1) * 8;
      expect(decodePng(png({ type: +type, depth, interlace, data })), `type ${type}, depth ${depth}, interlace ${interlace}`).toMatchObject({ width: 8, height: 8 });
    }
  });
  it('is refused with a depth that does not belong to the colour type', () => {
    for (const [type, depths] of Object.entries(legal)) for (const depth of [0, 1, 2, 3, 4, 8, 16, 32, 255]) if (!depths.includes(depth)) expect(() => decodePng(png({ type: +type, depth })), `type ${type}, depth ${depth}`).toThrow('PNG with a header that can not be');
  });
  it('is refused with an unknown way of packing, filtering or interlacing, or no size', () => {
    for (const bad of [{ interlace: 2 }, { interlace: 7 }, { interlace: 255 }, { compression: 1 }, { filter: 1 }]) expect(() => decodePng(png(bad)), JSON.stringify(bad)).toThrow('PNG with a header that can not be');
    for (const bad of [{ w: 0 }, { h: 0 }]) expect(() => decodePng(png(bad)), JSON.stringify(bad)).toThrow('PNG without a header.');
  });
  it('does not let a made-up header raise how far it unpacks', () => {
    expect(() => decodePng(png({ w: 1000, h: 1000, type: 6, depth: 255, interlace: 7, data: 100 << 20 }))).toThrow('PNG with a header that can not be');
  });
});
