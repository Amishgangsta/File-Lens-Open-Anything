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
/** Native libraries inside an app (lib/<abi>/*.so): CPU type, size, build id, whether symbols were stripped. */
import { readZip, readZipEntry } from './zip-entries';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

const MACHINE: Record<number, string> = { 3: 'x86', 40: 'ARM 32-bit', 62: 'x86-64', 183: 'ARM 64-bit', 243: 'RISC-V' };

export function elfFacts(b: Buffer): { machine: string; buildId?: string; stripped: boolean } {
  if (b.readUInt32BE(0) !== 0x7f454c46) throw new Error('not ELF');
  const is64 = b[4] === 2, le = b[5] === 1;
  const u16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const uN = (o: number) => (is64 ? Number(le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o)) : u32(o));
  const machine = MACHINE[u16(18)] ?? `machine ${u16(18)}`;
  const shoff = uN(is64 ? 0x28 : 0x20), shentsize = u16(is64 ? 0x3a : 0x2e), shnum = u16(is64 ? 0x3c : 0x30);
  let stripped = true, buildId: string | undefined;
  for (let i = 0; i < shnum && shoff + (i + 1) * shentsize <= b.length; i++) {
    const s = shoff + i * shentsize, type = u32(s + 4);
    if (type === 2) stripped = false;                       // SHT_SYMTAB present
    if (type === 7) {                                       // SHT_NOTE
      const off = uN(s + (is64 ? 0x18 : 0x10)), size = uN(s + (is64 ? 0x20 : 0x14));
      for (let p = off; p + 12 <= off + size && p + 12 <= b.length;) {
        const nsz = u32(p), dsz = u32(p + 4), nt = u32(p + 8), d = p + 12 + ((nsz + 3) & ~3);
        if (nt === 3 && b.toString('latin1', p + 12, p + 15) === 'GNU') buildId = b.subarray(d, d + dsz).toString('hex');
        p = d + ((dsz + 3) & ~3);
      }
    }
  }
  return { machine, buildId, stripped };
}

export const nativeLibs: Plugin = {
  id: 'native-libs',
  name: 'Native libraries',
  version: '0.1.0',
  describes: 'Compiled native code shipped inside the app (lib/…/*.so): which phones it runs on, its build id, and whether its symbol names were removed.',
  auto: true,
  handles: (t) => t.head.length >= 4 && t.head.readUInt32LE(0) === 0x04034b50,
  async run(t) {
    const libs = readZip(t.casePath).entries.filter((e) => /^lib\/[^/]+\/[^/]+\.so$/.test(e.name));
    if (!libs.length) return { evidence: [], summary: 'no native libraries', skipped: 'no lib/*.so entries' };
    const ev: Evidence[] = [];
    for (const e of libs) {
      try {
        const f = elfFacts(readZipEntry(t.casePath, e));
        ev.push(makeEvidence(t.ref, 'native-libs', { operation: 'native-library', observation: `${e.name}: ${f.machine}, ${e.size} bytes, ${f.stripped ? 'symbols stripped' : 'symbol table present'}${f.buildId ? `, build id ${f.buildId}` : ''}`, source: `entry at offset ${e.offset}` }));
      } catch (err) {
        ev.push(makeEvidence(t.ref, 'native-libs', { operation: 'native-library', observation: `${e.name}: could not read (${(err as Error).message})`, source: `entry at offset ${e.offset}` }));
      }
    }
    return { evidence: ev, summary: `${libs.length} native libraries` };
  },
};
