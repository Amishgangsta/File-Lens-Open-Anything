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
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { dwarfUnits, elfDebugLink, elfDependencies, peOverlay, peUnwindRanges, yaraMatches } from './programExtras';

const dir = mkdtempSync(join(tmpdir(), 'fl-progx-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const has = (c: string) => spawnSync('sh', ['-c', `command -v ${c}`]).status === 0;

/** A tiny x64 Windows program: one section with an unwind entry, then a ZIP, a signature table and 8 stray bytes. */
function tinyPe64(): Buffer {
  const b = Buffer.alloc(0x400);
  b.write('MZ', 0, 'latin1'); b.writeUInt32LE(64, 60); b.write('PE\0\0', 64, 'latin1');
  const coff = 68; b.writeUInt16LE(0x8664, coff); b.writeUInt16LE(1, coff + 2); b.writeUInt16LE(240, coff + 16);
  const opt = coff + 20; b.writeUInt16LE(0x20b, opt); b.writeBigUInt64LE(0x140000000n, opt + 24); b.writeUInt32LE(16, opt + 108);
  const dirs = opt + 112; b.writeUInt32LE(0x1100, dirs + 3 * 8); b.writeUInt32LE(12, dirs + 3 * 8 + 4);
  const sec = opt + 240; b.write('.text', sec, 'latin1'); b.writeUInt32LE(0x200, sec + 8); b.writeUInt32LE(0x1000, sec + 12); b.writeUInt32LE(0x200, sec + 16); b.writeUInt32LE(0x200, sec + 20);
  b.writeUInt32LE(0x1000, 0x300); b.writeUInt32LE(0x1010, 0x304); b.writeUInt32LE(0x1180, 0x308); // RUNTIME_FUNCTION at RVA 0x1100
  b[0x380] = 1 | (1 << 3); b[0x381] = 4; b[0x382] = 0; b[0x383] = 0x05; b.writeUInt32LE(0x1050, 0x384); // UNWIND_INFO: handler, frame rbp
  const zip = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(60)]);
  const cert = Buffer.alloc(16); cert.writeUInt32LE(16, 0); cert.writeUInt16LE(0x200, 4); cert.writeUInt16LE(2, 6);
  const out = Buffer.concat([b, zip, cert, Buffer.from('trailing')]);
  out.writeUInt32LE(0x400 + zip.length, dirs + 4 * 8); out.writeUInt32LE(16, dirs + 4 * 8 + 4);
  return out;
}

describe('program details (REA 7.0 additions)', () => {
  const pe = join(dir, 'tiny.exe'); writeFileSync(pe, tinyPe64());
  it('splits a Windows program\'s appended data around its signature', () => {
    const r = peOverlay(pe);
    expect(r.signed).toBe(true); expect(r.regions.map((g) => [g.kind, g.size, g.looksLike])).toEqual([['appended data before the signature', 64, 'ZIP archive'], ['signature (certificate table)', 16, null], ['appended data after the signature', 8, null]]);
    expect((r.regions[1] as { entries?: unknown }).entries).toEqual([{ length: 16, revision: '0x200', type: 'PKCS#7 (Authenticode)' }]);
    expect(r.notes.join(' ')).toMatch(/not cover them/);
  });
  it('reads x64 unwind ranges with their handler and frame register', () => {
    const r = peUnwindRanges(pe);
    expect(r.total).toBe(1); expect(r.ranges[0]).toMatchObject({ start: '0x140001000', end: '0x140001010', size: 16, unwind: { version: 1, flags: ['exception handler'], prologBytes: 4, frameRegister: 'rbp', handler: '0x140001050' } });
  });
  it.skipIf(!has('gcc') || !has('objcopy') || !has('readelf'))('reads a Linux program\'s needed versions, debug link and DWARF units', () => {
    const c = join(dir, 'p.c'), exe = join(dir, 'p'); writeFileSync(c, '#include <stdio.h>\nint main(void){ puts("hello"); return 0; }\n');
    execFileSync('gcc', ['-g', '-O0', '-o', exe, c]);
    const u = dwarfUnits(exe); expect(u.units).toBeGreaterThanOrEqual(1); expect(u.list.find((x) => x.name?.endsWith('p.c'))?.language).toMatch(/^C/);
    const d = elfDependencies(exe); expect(d.needed).toContain('libc.so.6'); expect(d.newestGlibc).toMatch(/^GLIBC_2\./);
    expect(Object.keys(d.symbolsByVersion).join(' ')).toMatch(/libc\.so\.6/);
    execFileSync('objcopy', ['--only-keep-debug', exe, `${exe}.debug`]); execFileSync('objcopy', ['--strip-debug', `--add-gnu-debuglink=${exe}.debug`, exe]);
    const l = elfDebugLink(exe); expect(l.debugLink?.file).toBe('p.debug'); expect(l.hasOwnDebugInfo).toBe(false);
    expect(l.found).toContainEqual({ path: `${exe}.debug`, crcMatches: true });
  });
  it.skipIf(!has('yara'))('matches your own YARA rules with metadata and strings', () => {
    const rules = join(dir, 'r.yar'); writeFileSync(rules, 'rule HasZip { meta: note = "zip inside" strings: $z = "PK\\x03\\x04" condition: $z }\nrule Never { condition: false }\n');
    const r = yaraMatches(pe, [rules]); expect(r.matched).toBe(1); expect(r.matches[0]).toMatchObject({ rule: 'HasZip', meta: { note: 'zip inside' }, strings: [{ offset: '0x400', id: '$z' }] });
    writeFileSync(rules, 'rule Broken {'); expect(() => yaraMatches(pe, [rules])).toThrow(/could not use the rules/);
  });
});
