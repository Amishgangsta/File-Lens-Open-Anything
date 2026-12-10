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
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflate } from 'pako';
import { afterAll, describe, expect, it } from 'vitest';
import { pngFromPixels } from './godotTexture';
import { comparePictures } from './pictureCompare';
import { decodePng, type Picture } from './png';

const dir = mkdtempSync(join(tmpdir(), 'fl-png-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const pillow = spawnSync('python3', ['-I', '-c', 'import PIL'], { encoding: 'utf8' }).status === 0;

/** A test picture: gradients, a pattern and some transparency. */
function sample(w = 37, h = 23): Picture {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y * w + x) * 4; rgba[q] = (x * 7) & 255; rgba[q + 1] = (y * 11) & 255; rgba[q + 2] = ((x ^ y) * 13) & 255; rgba[q + 3] = x < 3 ? 128 : 255; }
  return { width: w, height: h, rgba };
}
/** Adam7-interlaced 8-bit RGBA PNG (Pillow does not write interlaced pictures). */
function interlaced(P: Picture): Uint8Array {
  const plain = pngFromPixels(P.rgba, P.width, P.height, 4); // reuse its chunks; replace IHDR interlace flag and IDAT
  const parts: number[] = [];
  for (const [x0, y0, dx, dy] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]) {
    for (let y = y0; y < P.height; y += dy) { if (x0 >= P.width) break; parts.push(0); for (let x = x0; x < P.width; x += dx) for (let k = 0; k < 4; k++) parts.push(P.rgba[(y * P.width + x) * 4 + k]); }
  }
  const idat = deflate(new Uint8Array(parts)); const crc = (b: Uint8Array) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (name: string, body: Uint8Array) => { const o = new Uint8Array(12 + body.length), dv = new DataView(o.buffer); dv.setUint32(0, body.length); o.set(Buffer.from(name), 4); o.set(body, 8); dv.setUint32(8 + body.length, crc(o.subarray(4, 8 + body.length))); return o; };
  const ihdr = plain.slice(16, 29); ihdr[12] = 1;
  return Buffer.concat([plain.subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))]);
}

describe('PNG reader', () => {
  it('reads File Lens\'s own PNGs and interlaced ones, exactly', () => {
    const P = sample();
    expect(decodePng(pngFromPixels(P.rgba, P.width, P.height, 4))).toEqual(P);
    expect(decodePng(interlaced(P))).toEqual(P);
    expect(() => decodePng(new Uint8Array(40))).toThrow(/Not a PNG/);
  });
  it.skipIf(!pillow)('reads every kind Pillow writes the same as Pillow does (palette, grey, 1-bit, 16-bit, RGB, RGBA, with filters)', () => {
    const P = sample(); writeFileSync(join(dir, 'src.rgba'), P.rgba);
    const script = `
import sys; from PIL import Image
d=sys.argv[1]; im=Image.frombytes('RGBA',(${P.width},${P.height}),open(d+'/src.rgba','rb').read())
kinds={'rgba':im,'rgb':im.convert('RGB'),'grey':im.convert('L'),'greya':im.convert('LA'),'pal':im.convert('RGB').quantize(50),'pal-t':im.quantize(30),'bit1':im.convert('1'),'pal4':im.convert('RGB').quantize(16)}
kinds['g16']=im.convert('I').point(lambda v: v*257).convert('I;16')
for k,v in kinds.items():
  v.save(d+'/'+k+'.png', optimize=False, bits=4 if k=='pal4' else None) if k=='pal4' else v.save(d+'/'+k+'.png')
  open(d+'/'+k+'.want','wb').write(Image.open(d+'/'+k+'.png').convert('RGBA').tobytes() if k!='g16' else Image.open(d+'/'+k+'.png').point(lambda v: v/257).convert('L').convert('RGBA').tobytes())
  print(k, Image.open(d+'/'+k+'.png').mode)`;
    const r = spawnSync('python3', ['-I', '-c', script, dir], { encoding: 'utf8' }); expect(r.stderr).toBe('');
    for (const k of ['rgba', 'rgb', 'grey', 'greya', 'pal', 'pal-t', 'bit1', 'pal4', 'g16']) {
      const got = decodePng(readFileSync(join(dir, `${k}.png`))), want = new Uint8Array(readFileSync(join(dir, `${k}.want`)));
      expect([k, got.width, got.height]).toEqual([k, P.width, P.height]);
      const bad = got.rgba.findIndex((v, i) => Math.abs(v - want[i]) > (k === 'g16' ? 1 : 0)); expect([k, bad]).toEqual([k, -1]);
    }
  });
});

describe('comparing two pictures', () => {
  const page = (w: number, h: number, draw: (x: number, y: number) => number[]) => { const rgba = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set([...draw(x, y), 255], (y * w + x) * 4); return { width: w, height: h, rgba }; };
  const content = (x: number, y: number) => [(x * 3 + y) & 255, (y * 5) & 255, (x * y) & 255];
  it('counts exactly the changed pixels, their boxes and the colour change', () => {
    const A = page(100, 80, content);
    const B = page(100, 80, (x, y) => (x >= 10 && x < 20 && y >= 5 && y < 9 ? [0, 0, 0] : x >= 70 && x < 75 && y >= 60 && y < 70 ? [255, 255, 255] : content(x, y)));
    const { report: r, diff } = comparePictures(A, B);
    expect([r.identical, r.sameSize, r.changed, r.extra]).toEqual([false, true, 10 * 4 + 5 * 10 - [...Array(40)].filter((_, i) => content(10 + (i % 10), 5 + ((i / 10) | 0)).every((v) => v === 0)).length, 0]);
    expect(r.changedBox).toMatchObject({ x: 10, y: 5, width: 65, height: 65 });
    expect(r.regions).toHaveLength(2); expect(r.regions.map((g) => [g.x, g.y])).toEqual([[64, 56], [8, 0]]);
    expect(r.maxDelta.r).toBeGreaterThan(0); expect([diff.width, diff.height]).toEqual([100, 80]);
    expect([...diff.rgba.subarray((6 * 100 + 12) * 4, (6 * 100 + 12) * 4 + 3)]).toEqual([255, 0, 0]);
    expect(comparePictures(A, A).report).toMatchObject({ identical: true, changed: 0, regions: [] });
  });
  it('tolerance leaves out small colour differences; different sizes count the extra area', () => {
    const A = page(50, 40, content), B = page(50, 40, (x, y) => content(x, y).map((v) => Math.min(255, v + 2)));
    expect(comparePictures(A, B).report.changed).toBeGreaterThan(1900); expect(comparePictures(A, B, { tolerance: 2 }).report.changed).toBe(0);
    const C = page(50, 60, content); const r = comparePictures(A, C).report;
    expect([r.sameSize, r.changed, r.extra, r.changedRatioAll]).toEqual([false, 0, 50 * 20, (50 * 20) / (50 * 60)]);
  });
  it('sees that the lower part only moved down (a banner added above)', () => {
    const A = page(60, 200, content), B = page(60, 230, (x, y) => (y < 50 ? content(x, y) : y < 80 ? [200, 30, 30] : content(x, y - 30)));
    expect(comparePictures(A, B).report.shift).toEqual({ fromY: 50, dy: 30, rowsMatched: 150 });
    expect(comparePictures(A, A).report.shift).toBeUndefined();
  });
});
