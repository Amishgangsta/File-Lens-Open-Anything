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
import { identifyRom } from './roms';
import { fromOutside, identifyFile } from './triage';

const put = (b: Uint8Array, o: number, bytes: number[] | string) => { const a = typeof bytes === 'string' ? [...bytes].map((c) => c.charCodeAt(0)) : bytes; b.set(a, o); };

describe('game cartridges are recognised by their bytes', () => {
  it('Atari 5200: start address inside the cartridge at the end (QIX-sized, 16 KB)', () => {
    const b = new Uint8Array(16384).fill(0xff);
    put(b, 0, [0xa9, 0x00, 0x8d, 0x00, 0xd4]);
    // As on the real QIX cartridge: title "QIX" and year "82" in the console's character codes, start 0x7000.
    put(b, 0x3fe8, [0x31, 0x29, 0x38, ...new Array(17).fill(0x40)]); put(b, 0x3ffc, [0x58, 0x52, 0x00, 0x70]);
    const r = identifyRom('QIX (1982) (Atari).a52', b.length, b)!;
    expect(r).toMatchObject({ console: 'Atari 5200', arch: '6502', base: 0x4000, entry: 0x7000, title: 'QIX' });
    expect(r.facts).toEqual(expect.arrayContaining([{ label: 'Copyright year', value: '1982' }]));
    expect(identifyFile({ name: 'QIX (1982) (Atari).a52', size: b.length, head: b })).toMatchObject({ kind: 'game-rom', label: 'Atari 5200 cartridge' });
    // A start address outside the cartridge area is not a 5200 cartridge.
    put(b, 0x3ffe, [0x00, 0x20]);
    expect(identifyRom('x.a52', b.length, b)).toBeNull();
  });

  it('Atari 5200: a 16 KB two-chip cartridge (like QIX) loads at 0x6000, not 0x4000', () => {
    // Two chips: file 0x0000–0x1FFF at 0x6000, 0x2000–0x3FFF at 0x8000, so 0x7000 is file offset 0x1000.
    const b = new Uint8Array(16384).fill(0x02); // 0x02 is not a 6502 instruction
    put(b, 0x1000, [0xa9, 0x00, 0x8d, 0x00, 0xd4, 0x4c, 0x00, 0x70]); // lda #0; sta $D400; jmp $7000
    put(b, 0x3fe8, [0x31, 0x29, 0x38, ...new Array(17).fill(0x40)]); put(b, 0x3ffc, [0x58, 0x52, 0x00, 0x70]);
    const r = identifyRom('two-chip.a52', b.length, b)!;
    expect(r).toMatchObject({ console: 'Atari 5200', base: 0x6000, entry: 0x7000 });
    expect(r.facts.find((f) => f.label === 'Loads at')?.value).toMatch(/^0x6000–0x9FFF; two chips/);
  });

  it('NES (iNES): banks, mapper and the reset vector', () => {
    const b = new Uint8Array(16 + 32768 + 8192);
    put(b, 0, 'NES'); b[3] = 0x1a; b[4] = 2; b[5] = 1; b[6] = 0x01;
    put(b, 16 + 32768 - 4, [0x00, 0x80]);
    const r = identifyRom('game.nes', b.length, b)!;
    expect(r).toMatchObject({ console: 'Nintendo Entertainment System', arch: '6502', base: 0x8000, entry: 0x8000 });
    expect(r.facts).toEqual(expect.arrayContaining([{ label: 'Program (PRG)', value: '32 KB' }, { label: 'Mirroring', value: 'vertical' }]));
  });

  it('Super Nintendo: internal header with a consistent checksum pair (LoROM)', () => {
    const b = new Uint8Array(0x80000);
    put(b, 0x7fc0, 'TOP GEAR             ');
    b[0x7fd7] = 9; put(b, 0x7fdc, [0x34, 0x12]); put(b, 0x7fde, [0xcb, 0xed]); put(b, 0x7ffc, [0x00, 0x80]);
    const r = identifyRom('Top Gear (USA).sfc', b.length, b)!;
    expect(r).toMatchObject({ console: 'Super Nintendo', arch: 'snes', title: 'TOP GEAR', entry: 0x8000 });
    expect(r.format).toContain('LoROM');
  });

  it('Sega Genesis: "SEGA" at 0x100, titles and the reset vector', () => {
    const b = new Uint8Array(0x100000);
    put(b, 4, [0x00, 0x00, 0x02, 0x00]); put(b, 0x100, 'SEGA GENESIS    '); put(b, 0x150, 'TOP GEAR 2'); put(b, 0x1f0, 'U  ');
    const r = identifyRom('Top Gear 2 (USA).md', b.length, b)!;
    expect(r).toMatchObject({ console: 'Sega Genesis / Mega Drive', arch: 'm68k', title: 'TOP GEAR 2', entry: 0x200 });
  });

  it('Game Boy: the Nintendo logo at 0x104 and the header checksum', () => {
    const b = new Uint8Array(0x8000);
    put(b, 0x104, [0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d]);
    put(b, 0x134, 'TETRIS');
    let s = 0; for (let i = 0x134; i <= 0x14c; i++) s = (s - b[i] - 1) & 0xff; b[0x14d] = s;
    const r = identifyRom('t.gb', b.length, b)!;
    expect(r).toMatchObject({ console: 'Game Boy', arch: 'gb', title: 'TETRIS' });
    expect(r.facts).toEqual(expect.arrayContaining([{ label: 'Header checksum', value: 'correct' }]));
  });

  it('Game Boy Advance: fixed byte and header checksum', () => {
    const b = new Uint8Array(0x200);
    put(b, 0xa0, 'METROID4'); put(b, 0xac, 'AMTE'); put(b, 0xb0, '01'); b[0xb2] = 0x96;
    let s = 0; for (let i = 0xa0; i <= 0xbc; i++) s = (s - b[i]) & 0xff; b[0xbd] = (s - 0x19) & 0xff;
    expect(identifyRom('m.gba', b.length, b)).toMatchObject({ console: 'Game Boy Advance', arch: 'arm', base: 0x08000000, title: 'METROID4' });
  });

  it('Nintendo 64 in all three byte orders', () => {
    const z = new Uint8Array(0x101000); put(z, 0, [0x80, 0x37, 0x12, 0x40]); put(z, 0x20, 'SUPER MARIO 64');
    expect(identifyRom('m.z64', z.length, z)).toMatchObject({ console: 'Nintendo 64', arch: 'mips', title: 'SUPER MARIO 64' });
    const v = new Uint8Array(0x101000); put(v, 0, [0x37, 0x80, 0x40, 0x12]);
    expect(identifyRom('m.v64', v.length, v)?.format).toContain('byte-swapped');
  });

  it('real text is still text; cartridge filler is not', () => {
    const enc = new TextEncoder();
    expect(identifyFile({ name: 'notes.txt', size: 40, head: enc.encode('Café, naïve — Grüße. Plain notes.\nLine 2') }).kind).toBe('text');
    expect(identifyFile({ name: 'readme.md', size: 20, head: enc.encode('# Title\n\nSome words') }).kind).toBe('text');
    const filler = new Uint8Array(4096).fill(0xff); put(filler, 0, 'HELLO');
    expect(identifyFile({ name: 'x.bin', size: filler.length, head: filler }).kind).not.toBe('text');
  });
});

describe('Sega Dreamcast discs', () => {
  it('the .gdi track list and the boot header in a raw data track', async () => {
    const { parseGdi, readDreamcastHeader } = await import('./dreamcast');
    const gdi = '3\n1 0 4 2352 "Game (Track 01).bin" 0\n2 606 0 2352 "Game (Track 02).bin" 0\n3 45000 4 2352 "Game (Track 03).bin" 0\n';
    expect(parseGdi(gdi)?.map((t) => t.type)).toEqual(['data', 'audio', 'data']);
    expect(identifyFile({ name: 'Game.gdi', size: gdi.length, head: new TextEncoder().encode(gdi) })).toMatchObject({ kind: 'dc-gdi' });
    expect(parseGdi('hello\nworld')).toBeNull();
    const raw = new Uint8Array(4096); raw[0] = 0; raw.fill(0xff, 1, 11); raw[11] = 0;
    const ip = (o: number, s: string) => put(raw, 0x10 + o, s);
    ip(0, 'SEGA SEGAKATANA '); ip(0x10, 'SEGA ENTERPRISES'); ip(0x20, '2F0A GD-ROM1/1  '); ip(0x30, ' U      '); ip(0x40, 'T-9701N   '); ip(0x4a, 'V1.006'); ip(0x50, '19990909'); ip(0x60, '1ST_READ.BIN    '); ip(0x70, 'MIDWAY          '); ip(0x80, 'MORTAL KOMBAT GOLD');
    expect(readDreamcastHeader(raw)).toMatchObject({ title: 'MORTAL KOMBAT GOLD', maker: 'MIDWAY', product: 'T-9701N', version: 'V1.006', releaseDate: '1999-09-09', regions: 'USA', bootFile: '1ST_READ.BIN', sectorSize: 2352 });
    expect(identifyFile({ name: 'Game (Track 03).bin', size: raw.length, head: raw })).toMatchObject({ kind: 'dc-track' });
    for (const f of [{ name: 'Game.gdi', size: gdi.length, head: new TextEncoder().encode(gdi) }, { name: 'Game (Track 03).bin', size: raw.length, head: raw }]) { const t = identifyFile(f); expect(t.plainEnglish).toMatch(/tracks, each|boot header/); expect(fromOutside(t, 'file').plainEnglish).not.toMatch(/\d|boot|program/); }
  });
});
