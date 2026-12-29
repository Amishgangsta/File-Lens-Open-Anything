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
import { existsSync, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseWaveHeader, readPspDisc } from './psp';

const ISO = '/media/r1/Brain R/Downloads/Need for Speed - Most Wanted - 5-1-0 (USA).iso';

describe('PSP discs', () => {
  it('reads an ATRAC3plus WAVE header', () => {
    const h = new Uint8Array(Buffer.from('5249464630a4190057415645666d742034000000feff020044ac0000a01f0000780100002200000803000000bfaa23e958cb7144a119fffa01e4ce620100282e00000000000000006661637408000000209a8b000008000064617461d8a31900', 'hex'));
    const w = parseWaveHeader(h, 1680440)!;
    expect(w.codec).toBe('ATRAC3plus'); expect(w.channels).toBe(2); expect(w.sampleRate).toBe(44100); expect(w.kbps).toBe(64);
  });
  it.skipIf(!existsSync(ISO))('reads Need for Speed Most Wanted 5-1-0: settings, files and music', () => {
    const fd = openSync(ISO, 'r'); const size = fstatSync(fd).size;
    const read = (o: number, n: number) => { const b = Buffer.alloc(n); const got = readSync(fd, b, 0, n, o); return new Uint8Array(b.buffer, b.byteOffset, got); };
    try {
      const d = readPspDisc(read, size);
      expect(d.discId).toBe('ULUS10036'); expect(d.files.length).toBe(870); expect(d.boot.encrypted).toBe(true); expect(d.boot.plain).toBeTruthy();
      const songs = d.audio.filter((a) => a.path.toLowerCase().includes('eatrax/'));
      expect(songs.length).toBe(26);
      const fired = songs.find((a) => a.path.toLowerCase().endsWith('hfiredup.aud'))!;
      expect(fired.codec).toBe('ATRAC3plus'); expect(Math.abs(fired.seconds - 207.46)).toBeLessThan(1); expect(fired.roomSeconds).toBeGreaterThanOrEqual(fired.seconds);
    } finally { closeSync(fd); }
  });
});
