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
import { describe, expect, it } from 'vitest';
import { parseBanner, parseDol, parseFst, parseRetroPak, readDisc, readDiscHeader } from './gamecube';
import { identifyFile } from './triage';

const w32 = (b: Uint8Array, o: number, v: number) => { b[o] = v >>> 24; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
const str = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };

/** A tiny GameCube disc: header, a file table with a folder, a program, a banner and one Retro package. */
function fakeDisc(): Uint8Array {
  const d = new Uint8Array(0x10000);
  str(d, 0, 'GTSE01'); w32(d, 0x1c, 0xc2339f3d); str(d, 0x20, 'Test Game');
  // Program header at 0x2000: one code section, one data section.
  const dol = 0x2000; w32(d, 0x420, dol);
  w32(d, dol + 0x00, 0x100); w32(d, dol + 0x48, 0x80003100); w32(d, dol + 0x90, 0x200);
  w32(d, dol + 0x1c, 0x300); w32(d, dol + 0x64, 0x80400000); w32(d, dol + 0xac, 0x40);
  w32(d, dol + 0xe0, 0x80003100);
  // File table at 0x3000: root, opening.bnr, folder "Audio" with "a.dsp", then "Metroid1.pak".
  const fst = 0x3000; w32(d, 0x424, fst);
  const names = ['opening.bnr', 'Audio', 'a.dsp', 'Metroid1.pak'];
  const count = 5, strOff = fst + count * 12;
  let so = 0; const nameAt: number[] = [];
  for (const n of names) { nameAt.push(so); str(d, strOff + so, n); so += n.length + 1; }
  w32(d, 0x428, count * 12 + so);
  w32(d, fst + 8, count); d[fst] = 1;
  const entry = (i: number, dir: boolean, name: number, a: number, b: number) => { const e = fst + i * 12; d[e] = dir ? 1 : 0; d[e + 1] = (name >> 16) & 255; d[e + 2] = (name >> 8) & 255; d[e + 3] = name & 255; w32(d, e + 4, a); w32(d, e + 8, b); };
  entry(1, false, nameAt[0], 0x4000, 0x1960);
  entry(2, true, nameAt[1], 0, 4);
  entry(3, false, nameAt[2], 0x6000, 0x100);
  entry(4, false, nameAt[3], 0x7000, 0x100);
  // Banner.
  str(d, 0x4000, 'BNR1'); str(d, 0x4000 + 0x1820, 'Test Game'); str(d, 0x4000 + 0x1840, 'NINTENDO'); str(d, 0x4000 + 0x1860, 'Test Game: Full Name'); str(d, 0x4000 + 0x18e0, 'A short\ndescription.');
  // Retro package: version 3.5, one named resource, two resources.
  const p = 0x7000; w32(d, p, 0x00030005); w32(d, p + 8, 1);
  str(d, p + 12, 'MLVL'); w32(d, p + 16, 0x1234); w32(d, p + 20, 5); str(d, p + 24, 'World');
  w32(d, p + 29, 2);
  const r = p + 33;
  w32(d, r, 1); str(d, r + 4, 'TXTR'); w32(d, r + 8, 1); w32(d, r + 12, 64); w32(d, r + 16, 0);
  w32(d, r + 20, 0); str(d, r + 24, 'MREA'); w32(d, r + 28, 2); w32(d, r + 32, 128); w32(d, r + 36, 0);
  return d;
}

describe('X-ray: GameCube discs', () => {
  const disc = fakeDisc();
  const read = (o: number, n: number) => disc.subarray(o, Math.min(disc.length, o + n));

  it('reads the header, file table with folders, program, banner and package', () => {
    const r = readDisc(read, disc.length)!;
    expect(r.header).toMatchObject({ console: 'GameCube', gameId: 'GTSE01', gameCode: 'GTSE', region: 'USA / North America', maker: 'Nintendo', title: 'Test Game', nkit: false });
    expect(r.files.map((f) => f.path)).toEqual(['opening.bnr', 'Audio/a.dsp', 'Metroid1.pak']);
    expect(r.program).toMatchObject({ entry: 0x80003100, fileSize: 0x340, offset: 0x2000 });
    expect(r.program!.sections.map((s) => s.kind)).toEqual(['text', 'data']);
    expect(r.banner).toMatchObject({ gameName: 'Test Game', company: 'NINTENDO', fullName: 'Test Game: Full Name', description: 'A short\ndescription.' });
    expect(r.paks?.[0].contents).toMatchObject({ resources: 2, named: [{ type: 'MLVL', name: 'World' }] });
    expect(r.paks?.[0].contents.byType.map((t) => `${t.type}:${t.count}:${t.compressed}`).sort()).toEqual(['MREA:1:0', 'TXTR:1:1']);
    expect(r.kinds.map((k) => k.ext).sort()).toEqual(['bnr', 'dsp', 'pak']);
  });

  it('rejects what is not a disc, program, banner or package', () => {
    expect(readDiscHeader(new Uint8Array(0x440))).toBeNull();
    expect(parseDol(new Uint8Array(0x100))).toBeNull();
    expect(parseBanner(new Uint8Array(0x2000))).toBeNull();
    expect(parseRetroPak(new Uint8Array(64))).toBeNull();
    expect(parseFst(new Uint8Array(4))).toEqual([]);
  });

  it('a Wii disc is recognised from its header and its data left encrypted', () => {
    const wii = new Uint8Array(0x440); str(wii, 0, 'RTST01'); w32(wii, 0x18, 0x5d1c9ea3); str(wii, 0x20, 'Wii Test');
    const r = readDisc((o, n) => wii.subarray(o, o + n), wii.length)!;
    expect(r.header.console).toBe('Wii');
    expect(r.files).toEqual([]);
    expect(r.notes.join(' ')).toMatch(/encrypted/);
  });

  it('opening a disc or a program file is recognised for X-ray', () => {
    expect(identifyFile({ name: 'game.iso', size: disc.length, head: disc.subarray(0, 0x10000) })).toMatchObject({ kind: 'gc-disc', label: 'GameCube disc image' });
    expect(identifyFile({ name: 'main.dol', size: 0x340, head: disc.subarray(0x2000, 0x2340) })).toMatchObject({ kind: 'gc-dol' });
  });
});
