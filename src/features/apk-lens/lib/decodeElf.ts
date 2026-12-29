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
import type { ElfFileSummary } from '../types/apkTypes';

/** A library that was not read: why, and nothing else but what is known of it. */
export const unreadElf = (path: string, why: string, status: ElfFileSummary['status'] = 'failed', bits: ElfFileSummary['bits'] = null): ElfFileSummary =>
  ({ path, status, arch: why, bits, importedSymbols: [], exportedSymbols: [], rodataStrings: [], dangerousImports: [] });

const EM_ARCH: Record<number, string> = {
  3: 'x86', 40: 'ARM', 62: 'x86-64', 183: 'AArch64',
};

const DANGEROUS = new Set([
  'execve','execl','execle','execlp','execvp','execvpe',
  'system','popen','fork','ptrace','dlopen',
  'chmod','chown','chroot','mount','setuid','setgid','setreuid','setregid',
]);

function readCStr(bytes: Uint8Array, offset: number, max = 256): string {
  let s = '';
  for (let i = offset; i < Math.min(offset + max, bytes.length); i++) {
    if (bytes[i] === 0) break;
    s += String.fromCharCode(bytes[i]);
  }
  return s;
}

function readU16le(view: DataView, off: number) { return view.getUint16(off, true); }
function readU32le(view: DataView, off: number) { return view.getUint32(off, true); }

export function decodeElf(buffer: ArrayBuffer, path: string): ElfFileSummary {
  let bits: ElfFileSummary['bits'] = null;
  const fail = (msg: string, status?: ElfFileSummary['status']) => unreadElf(path, msg, status, bits);

  try {
    if (buffer.byteLength < 64) return fail('Too small', 'failed');
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    if (bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c || bytes[3] !== 0x46)
      return fail('Not ELF', 'unsupported');

    bits = bytes[4] === 1 ? 32 : bytes[4] === 2 ? 64 : null;
    if (!bits || bytes[5] !== 1) return fail('Unsupported ELF', 'unsupported'); // only LE

    const machine = readU16le(view, 18);
    const arch = EM_ARCH[machine] ?? `0x${machine.toString(16)}`;

    // Section header info (handle 64-bit offsets conservatively — Android .so < 4 GB)
    let shoff: number, shentsize: number, shnum: number, shstrndx: number;
    if (bits === 64) {
      shoff = readU32le(view, 40);          // low 32 of e_shoff
      shentsize = readU16le(view, 58);
      shnum = readU16le(view, 60);
      shstrndx = readU16le(view, 62);
    } else {
      shoff = readU32le(view, 32);
      shentsize = readU16le(view, 46);
      shnum = readU16le(view, 48);
      shstrndx = readU16le(view, 50);
    }

    if (!shoff || !shnum || shoff + shnum * shentsize > buffer.byteLength)
      return fail('Bad section headers', 'failed');

    function sh(idx: number) {
      const b = shoff + idx * shentsize;
      if (b + shentsize > buffer.byteLength) return null;
      if (bits === 64) return {
        name: readU32le(view, b),
        type: readU32le(view, b + 4),
        offset: readU32le(view, b + 24),
        size: readU32le(view, b + 32),
        link: readU32le(view, b + 40),
        entsize: readU32le(view, b + 56),
      };
      return {
        name: readU32le(view, b),
        type: readU32le(view, b + 4),
        offset: readU32le(view, b + 16),
        size: readU32le(view, b + 20),
        link: readU32le(view, b + 24),
        entsize: readU32le(view, b + 36),
      };
    }

    const shstr = sh(shstrndx);
    if (!shstr) return fail('No shstrtab', 'failed');

    const sections = new Map<string, NonNullable<ReturnType<typeof sh>>>();
    for (let i = 0; i < shnum; i++) {
      const s = sh(i);
      if (!s) continue;
      sections.set(readCStr(bytes, shstr.offset + s.name), s);
    }

    const importedSymbols: string[] = [];
    const exportedSymbols: string[] = [];
    const dynsym = sections.get('.dynsym');
    const dynstr = sections.get('.dynstr');

    if (dynsym && dynstr) {
      const entSz = bits === 64 ? 24 : 16;
      const count = Math.floor(dynsym.size / entSz);
      for (let i = 1; i < count; i++) {
        const b = dynsym.offset + i * entSz;
        if (b + entSz > buffer.byteLength) break;
        const nameIdx = readU32le(view, b);
        const info = bits === 64 ? bytes[b + 4] : bytes[b + 12];
        const shndx = bits === 64 ? readU16le(view, b + 6) : readU16le(view, b + 14);
        const name = readCStr(bytes, dynstr.offset + nameIdx);
        if (!name) continue;
        const binding = info >> 4;
        const isGlobal = binding === 1 || binding === 2;
        if (!isGlobal) continue;
        if (shndx === 0) importedSymbols.push(name);
        else exportedSymbols.push(name);
      }
    }

    const rodataStrings: string[] = [];
    const rodata = sections.get('.rodata');
    if (rodata && rodata.size > 0) {
      let cur = '';
      const end = Math.min(rodata.offset + rodata.size, buffer.byteLength);
      for (let i = rodata.offset; i < end && rodataStrings.length < 500; i++) {
        const b = bytes[i];
        if (b >= 0x20 && b <= 0x7e) { cur += String.fromCharCode(b); }
        else { if (cur.length >= 6) rodataStrings.push(cur); cur = ''; }
      }
      if (cur.length >= 6 && rodataStrings.length < 500) rodataStrings.push(cur);
    }

    const dangerousImports = importedSymbols.filter(s => DANGEROUS.has(s));

    return { path, status: 'decoded', arch, bits, importedSymbols, exportedSymbols, rodataStrings, dangerousImports };
  } catch {
    return fail('Parse error', 'failed');
  }
}
