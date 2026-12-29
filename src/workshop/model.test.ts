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
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LAYER_SPAN, layerStart, groupEntries, mixOf, runsOf, STUFF, studyFile, sizeText, type Reader } from './model';

const reader = (b: Uint8Array): Reader => async (s, n) => b.slice(s, s + n);

it('measures how mixed bytes are', () => {
  expect(mixOf(new Uint8Array(4096))).toBe(0);
  expect(mixOf(Uint8Array.from({ length: 4096 }, (_, i) => i & 255))).toBeCloseTo(1, 5);
});

it('reads the real sections of a Linux program', async () => {
  const b = new Uint8Array(readFileSync('/bin/true'));
  const r = (await studyFile(b.length, reader(b)))!;
  expect(r.parts.some((p) => /^\+\d+$/.test(p.name))).toBe(false);
  expect(r.parts.some((p) => p.name === '.text' && p.stuff === 'code')).toBe(true);
  expect(r.parts.reduce((a, p) => a + p.size, 0)).toBeLessThanOrEqual(b.length);
  expect(r.xray.cells.every((c, i, a) => i === 0 || c.offset > a[i - 1].offset)).toBe(true);
  expect(r.xray.sampled).toBe(false);
});

it('reads the sections of a Windows program', async () => {
  const b = new Uint8Array(0x600); const d = new DataView(b.buffer);
  b[0] = 0x4d; b[1] = 0x5a; d.setUint32(0x3c, 0x80, true); d.setUint32(0x80, 0x4550, true); d.setUint16(0x86, 2, true); d.setUint16(0x94, 0, true);
  const sec = (i: number, name: string, off: number, size: number, flags: number) => { const at = 0x98 + i * 40; [...name].forEach((c, k) => { b[at + k] = c.charCodeAt(0); }); d.setUint32(at + 16, size, true); d.setUint32(at + 20, off, true); d.setUint32(at + 36, flags, true); };
  sec(0, '.text', 0x200, 0x200, 0x60000020); sec(1, '.rdata', 0x400, 0x200, 0x40000040);
  b.fill(65, 0x400, 0x500);
  const r = (await studyFile(b.length, reader(b)))!;
  expect(r.parts.map((p) => [p.name, p.offset, p.size])).toEqual([['Header', 0, 0x200], ['.text', 0x200, 0x200], ['.rdata', 0x400, 0x200]]);
});

it('stays correct with broken headers and odd sizes', async () => {
  const bad = new Uint8Array(200).fill(255); bad.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  expect((await studyFile(bad.length, reader(bad)))!.parts.length).toBeGreaterThan(0);
  expect((await studyFile(1, reader(Uint8Array.of(7))))!.xray.cells).toHaveLength(1);
  expect(await studyFile(0, reader(new Uint8Array()))).toBeNull();
  expect(await studyFile(10, async () => null)).toBeNull();
});

it('samples a big file evenly and says so', async () => {
  const size = 5e9; const asked: number[] = [];
  const r = (await studyFile(size, async (s, n) => { asked.push(s + n); return new Uint8Array(Math.min(n, 4096)); }, { cells: 100 }))!;
  expect(r.xray.sampled).toBe(true); expect(Math.max(...asked)).toBeLessThanOrEqual(size); expect(r.parts[0].size).toBe(size);
});

it('groups archives and folders', () => {
  const p = groupEntries([{ name: 'res/a.png', size: 5 }, { name: 'res/b.png', size: 5 }, { name: 'classes.dex', size: 30 }], 'bytes');
  expect(p.map((x) => [x.name, x.size, x.stuff])).toEqual([['classes.dex', 30, 'code'], ['res/', 10, 'packed']]);
  expect(groupEntries(Array.from({ length: 40 }, (_, i) => ({ name: `d${i}/x`, size: 1 })), 'items').reduce((a, x) => a + x.size, 0)).toBe(40);
});

it('joins slices without losing any bytes', () => {
  const kinds = Object.keys(STUFF) as (keyof typeof STUFF)[];
  const cells = Array.from({ length: 60 }, (_, i) => ({ offset: i * 10, stuff: kinds[(i * 7) % 6] }));
  const r = runsOf(cells, 600); expect(r.length).toBeLessThanOrEqual(8); expect(r.reduce((a, x) => a + x.size, 0)).toBe(600);
});

it('uses no purple or lavender, in any colour of the workshop', () => {
  for (const f of ['src/workshop/model.ts', 'src/workshop/scene.ts', 'src/workshop/Workshop.tsx', 'src/workshop/workshop.css', 'src/styles/globals.css', 'src/styles/workbench.css', 'src/features/start/FirmwareInspection.tsx']) {
    for (const [hex] of readFileSync(f, 'utf8').matchAll(/#[0-9a-fA-F]{6}/g)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const purple = Math.min(r, b) > g + 12 && Math.max(r, b) > 40;
      expect(purple, `${hex} in ${f}`).toBe(false);
    }
  }
  expect(sizeText(1900000)).toEqual(['1.9', 'MB']);
});

it('retains every folder and loose file, including small layers with the same extension', () => {
  const entries = Array.from({length: 120}, (_, i) => ({name: i % 2 ? 'folder'+i+'/a' : 'classes'+i+'.dex', size: i+1}));
  const parts = groupEntries(entries, 'bytes');
  expect(parts).toHaveLength(entries.length);
  expect(new Set(parts.map(p => p.id)).size).toBe(entries.length);
  expect(parts.at(-1)?.name).toBe('classes0.dex');
  for (let index = 0; index < parts.length; index++) {
    const start = layerStart(parts.length, index);
    expect(parts.slice(start, start+LAYER_SPAN)).toContain(parts[index]);
  }
  expect(layerStart(3,2)).toBe(0);
  expect(layerStart(60000,59999)).toBe(60000-LAYER_SPAN);
});
