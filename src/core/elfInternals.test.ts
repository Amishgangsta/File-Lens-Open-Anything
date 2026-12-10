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
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { readElfInternals } from './elfInternals';

/** Builds a minimal big-endian ELF64 with one SHT_NOTE section holding a build id and an ABI tag. */
function bigEndianElf(): Uint8Array {
  const notes: number[] = [];
  const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const note = (name: string, type: number, desc: number[]) => {
    const n = [...new TextEncoder().encode(name), 0]; while (n.length % 4) n.push(0);
    const d = [...desc]; while (d.length % 4) d.push(0);
    notes.push(...be32(name.length + 1), ...be32(desc.length), ...be32(type), ...n, ...d);
  };
  note('GNU', 3, [0xde, 0xad, 0xbe, 0xef, 1, 2, 3, 4]);
  note('GNU', 1, [...be32(0), ...be32(5), ...be32(4), ...be32(0)]);
  const shstr = [0, ...new TextEncoder().encode('.note.test'), 0, ...new TextEncoder().encode('.shstrtab'), 0];
  const notesOff = 64, strOff = notesOff + notes.length, shOff = (strOff + shstr.length + 7) & ~7;
  const b = new Uint8Array(shOff + 3 * 64); const dv = new DataView(b.buffer);
  b.set([0x7f, 0x45, 0x4c, 0x46, 2, 2, 1]);
  dv.setUint16(16, 2); dv.setUint16(18, 21); dv.setBigUint64(40, BigInt(shOff)); dv.setUint16(58, 64); dv.setUint16(60, 3); dv.setUint16(62, 2);
  b.set(notes, notesOff); b.set(shstr, strOff);
  const sh = (k: number, name: number, type: number, off: number, size: number) => { const o = shOff + k * 64; dv.setUint32(o, name); dv.setUint32(o + 4, type); dv.setBigUint64(o + 24, BigInt(off)); dv.setBigUint64(o + 32, BigInt(size)); };
  sh(1, 1, 7, notesOff, notes.length); sh(2, 12, 3, strOff, shstr.length);
  return b;
}

describe('ELF notes and unwind ranges', () => {
  it('reads notes in a big-endian file', () => {
    const r = readElfInternals(bigEndianElf());
    expect(r.notes.map((n) => [n.owner, n.typeName, n.text])).toEqual([['GNU', 'build id', 'deadbeef01020304'], ['GNU', 'ABI tag', 'Linux 5.4.0 or newer']]);
    expect(r.unwind).toBeUndefined();
  });

  const lib = '/usr/lib/x86_64-linux-gnu/libstdc++.so.6';
  it.skipIf(!existsSync(lib))('libstdc++: package note, probes, every FDE in the search table', () => {
    const r = readElfInternals(new Uint8Array(readFileSync(lib)));
    expect(r.notes.find((n) => n.typeName === 'package metadata')?.fields?.find(([k]) => k === 'name')?.[1]).toMatch(/^gcc/);
    expect(r.notes.filter((n) => n.typeName === 'SystemTap probe').map((n) => n.fields?.[1][1])).toEqual(expect.arrayContaining(['throw', 'catch', 'rethrow']));
    const u = r.unwind!;
    expect(u.hdr?.entries).toBe(u.fdes.length);
    expect(u.hdr?.matches).toBe(u.fdes.length);
    expect(u.hdr?.sorted).toBe(true);
    expect(u.covered.withUnwind).toBe(u.covered.functions);
    expect(u.fdes.filter((f) => f.lsda).length).toBeGreaterThan(1000);
    expect(u.fdes.some((f) => f.name === '_ZNKSt9bad_alloc4whatEv')).toBe(true);
  });

  const core = homedir() + '/test-programs/elf/sleep.core';
  it.skipIf(!existsSync(core))('core dump: process, signal and mapped files', () => {
    const r = readElfInternals(new Uint8Array(readFileSync(core)));
    expect(r.notes.find((n) => n.typeName === 'process info')?.text).toBe('sleep: /usr/bin/sleep 5');
    expect(r.notes.find((n) => n.typeName === 'signal info')?.text).toBe('signal 5 (SIGTRAP)');
    const m = r.notes.find((n) => n.typeName === 'mapped files')!;
    expect(m.text).toMatch(/^17 mappings/);
    expect(m.fields?.[0][1]).toMatch(/\/usr\/bin\/sleep$/);
    expect(r.notes.find((n) => n.typeName === 'GDB target description')?.text).toMatch(/^i386:x86-64/);
  });

  it.skipIf(!existsSync('/usr/bin/bash'))('system programs: ranges found', () => {
    for (const f of ['/usr/bin/ls', '/usr/bin/bash']) expect(readElfInternals(new Uint8Array(readFileSync(f))).unwind?.fdes.length).toBeGreaterThan(100);
  });
});
