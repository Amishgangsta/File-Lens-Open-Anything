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
import { afterEach, expect, it, vi } from 'vitest';
import { inTurn, readStudy, shownFor } from './holo';

afterEach(() => vi.unstubAllGlobals());
const big = 64 << 20; // big enough to be read as many samples

it('stops reading a file as soon as it is no longer wanted, and keeps nothing', async () => {
  let reads = 0; let wanted = true;
  const targetReadRange = async (_p: string, _a: number, n: number) => { reads++; if (reads === 10) wanted = false; return { size: big, bytes: new Uint8Array(Math.min(n, 4096)).fill(65) }; };
  vi.stubGlobal('window', { electron: { targetReadRange } });
  await expect(readStudy({ key: 'a', path: '/a' }, () => wanted)).rejects.toThrow('No longer wanted.');
  expect(reads).toBeLessThan(60); // the group of reads already on its way, none after it
});

it('gives nothing when it was switched off during the last read', async () => {
  let wanted = true;
  vi.stubGlobal('window', { electron: { targetReadRange: async (_p: string, a: number, n: number) => { if (n > 1) wanted = false; return { size: 100, bytes: new Uint8Array(n).fill(a) }; } } });
  expect(await readStudy({ key: 'b', path: '/b' }, () => wanted)).toBeNull();
});

it('reads the whole layout while it is wanted', async () => {
  vi.stubGlobal('window', { electron: undefined });
  const study = await readStudy({ key: 'c', file: new File(['hello world '.repeat(400)], 'c.txt') }, () => true);
  expect(study?.size).toBe(4800); expect(study?.parts[0].stuff).toBe('text');
});

/** A path whose file is replaced after some reads. As in the desktop app, a read with the first file's stamp then gets nothing. */
function replacedAfter(reads: number) {
  const s = { reads, seen: [] as number[] }; let n = 0;
  vi.stubGlobal('window', { electron: { targetReadRange: async (_p: string, _a: number, len: number, stamp?: string) => { const file = n++ < s.reads ? 1 : 2; if (stamp !== undefined && stamp !== `file ${file}`) return null; s.seen.push(file); return { size: big, stamp: `file ${file}`, bytes: new Uint8Array(Math.min(len, 4096)).fill(file) }; } } });
  return s;
}
it('gives no layout when another file took the place before or while it was read', async () => {
  for (const reads of [0, 1, 700]) { const s = replacedAfter(reads); expect(await readStudy({ key: `r${reads}`, path: '/a', stamp: 'file 1' }, () => true)).toBeNull(); expect(s.seen).not.toContain(2); }
  replacedAfter(700); expect(await readStudy({ key: 'phone', path: '/a' }, () => true)).toBeNull(); // opened without a stamp
});
it('gives no bytes of another file that took the place later', async () => {
  for (const stamp of ['file 1', undefined]) {
    const s = replacedAfter(Infinity); const study = await readStudy({ key: 'd', path: '/a', stamp }, () => true); expect((await study!.read(0, 48))?.[0]).toBe(1);
    s.reads = 0; expect(await study!.read(0, 48)).toBeNull(); expect(s.seen).not.toContain(2);
  }
});
it('shows bytes only for the file and the place they came from', () => {
  const one = async () => null; const two = async () => null; const shown = { read: one, at: 0, text: 'aa bb' };
  expect(shownFor(shown, one, 0)).toBe('aa bb'); expect(shownFor(shown, two, 0)).toBe(''); expect(shownFor(shown, one, 16)).toBe('');
});

it('reads one place at a time and always the one the lens rests on', async () => {
  const done: number[] = []; let together = 0, most = 0;
  const ask = inTurn(async (at: number) => { most = Math.max(most, ++together); await new Promise((r) => setTimeout(r, 5)); done.push(at); together--; });
  const first = ask(1); void ask(2); void ask(3); await first;
  expect(done).toEqual([1, 3]); await ask(4); expect(done).toEqual([1, 3, 4]); expect(most).toBe(1);
});
