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
import { deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { inflateWithin, MB, room, streamWithin, TooMuch } from './inflate';
import { makeBody } from './netrec';
import { decodePng } from './png';

const zeros = (n: number) => new Uint8Array(n), text = new TextEncoder().encode('hello '.repeat(1000));
describe('unpacking with a limit', () => {
  it('gives what is in it, however it is packed', async () => {
    expect(inflateWithin(gzipSync(text), MB)).toEqual(text); expect(inflateWithin(deflateSync(text), text.length)).toEqual(text); expect(inflateWithin(deflateRawSync(text), MB, { raw: true })).toEqual(text);
    expect(new Uint8Array(await streamWithin(gzipSync(text), 'gzip', MB))).toEqual(text); expect(new Uint8Array(await streamWithin(deflateSync(text), 'deflate', text.length))).toEqual(text); expect(inflateWithin(gzipSync(zeros(0)), 10)).toHaveLength(0);
    expect(() => inflateWithin(text, MB)).toThrow(); await expect(streamWithin(text, 'gzip', MB)).rejects.toThrow();
  });
  it('stops at the limit, long before all of it is there', async () => {
    const bomb = gzipSync(zeros(64 * MB)), at = room(MB); expect(bomb.length).toBeLessThan(100_000);
    expect(() => inflateWithin(bomb, at)).toThrow(TooMuch); expect(at.left).toBeGreaterThan(-MB); // what came out until then
    expect(() => inflateWithin(gzipSync(zeros(MB + 1)), MB)).toThrow('It unpacks to more than 1 MB: damaged, or made to fill the memory.'); expect(() => inflateWithin(gzipSync(text), 5999)).toThrow('more than 5999 bytes');
    await expect(streamWithin(bomb, 'gzip', MB)).rejects.toThrow(TooMuch);
  });
  it('counts all parts of a file together, also those that went wrong', async () => {
    const all = room(3 * MB), part = deflateSync(zeros(MB)); for (let i = 0; i < 3; i++) expect(inflateWithin(part, all, { most: MB })).toHaveLength(MB);
    expect(all.left).toBe(0); expect(() => inflateWithin(part, all, { most: MB })).toThrow(TooMuch);
    const other = room(3 * MB); for (let i = 0; i < 3; i++) await expect(streamWithin(deflateSync(zeros(20 * MB)), 'deflate', other, { most: MB })).rejects.toThrow(TooMuch); expect(other.left).toBeLessThanOrEqual(0); await expect(streamWithin(part, 'deflate', other)).rejects.toThrow(TooMuch);
  });
  it('holds several streams at the same time to the one room they share', async () => {
    const all = room(3 * MB), part = deflateSync(zeros(2 * MB));
    const done = await Promise.allSettled([0, 1, 2].map(() => streamWithin(part, 'deflate', all)));
    const out = done.reduce((n, d) => n + (d.status === 'fulfilled' ? d.value.length : 0), 0);
    expect(out).toBeLessThanOrEqual(3 * MB); expect(done.filter((d) => d.status === 'rejected').length).toBeGreaterThanOrEqual(2); expect(all.left).toBeLessThan(0);
    for (const d of done) if (d.status === 'rejected') expect(d.reason).toBeInstanceOf(TooMuch);
    await expect(streamWithin(deflateSync(text), 'deflate', all)).rejects.toThrow(TooMuch); expect(() => inflateWithin(deflateSync(text), all)).toThrow(TooMuch);
  });
});
describe('where it is used', () => {
  it('shows an answer that would fill the memory as it is stored, and says why', () => {
    const packed = gzipSync(zeros(2 * MB)), body = makeBody(packed, [['content-encoding', 'gzip']], undefined, 'text/plain', room(MB)); expect(body.note).toBe('gzip: it unpacks to more than 1 MB: damaged, or made to fill the memory; shown as stored'); expect(body.size).toBe(packed.length);
    expect(makeBody(gzipSync(text), [['content-encoding', 'gzip']], undefined, 'text/plain').text).toContain('hello hello'); expect(makeBody(deflateRawSync(text), [['content-encoding', 'deflate']], undefined, 'text/plain').text).toContain('hello hello');
    const asked: number[] = []; makeBody(text, [['content-encoding', 'br']], (_e, b, most) => { asked.push(most); return b; }, 'text/plain', room(5 * MB)); expect(asked).toEqual([5 * MB]);
  });
  it('reads a picture only as far as its size says', () => {
    const chunk = (name: string, b: Uint8Array) => { const out = new Uint8Array(12 + b.length); new DataView(out.buffer).setUint32(0, b.length); out.set(new TextEncoder().encode(name), 4); out.set(b, 8); return out; };
    const png = (rows: number) => { const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, 2); v.setUint32(4, 2); head[8] = 8; head[9] = 6; return Buffer.concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(zeros(9 * rows))), chunk('IEND', zeros(0))]); };
    expect(decodePng(png(2))).toMatchObject({ width: 2, height: 2 }); expect(() => decodePng(png(1_000_000))).toThrow(TooMuch);
  });
});
