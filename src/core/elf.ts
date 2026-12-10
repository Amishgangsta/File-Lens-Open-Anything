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
/**
 * Linux (and Android/embedded) program and library inspection: ELF headers, segments,
 * sections and entropy, dynamic linking, imported and exported symbols, hardening, build
 * id, toolchain, strings, and capability findings. Pure: works on the file's bytes.
 */
import { readElfHeader } from './triage';
import { entropy, extractIndicators, type PeStrings } from './pe';
import { scanSecrets } from './secrets';

export type ElfSection = { name: string; type: string; size: number; offset: number; write: boolean; execute: boolean; entropy: number };
export type ElfSegment = { type: string; offset: number; fileSize: number; memSize: number; read: boolean; write: boolean; execute: boolean };

export type ElfReport = {
  bits: 32 | 64;
  littleEndian: boolean;
  machine: string;
  type: string;
  osAbi: string;
  entryPoint: string;
  interpreter?: string;
  staticallyLinked: boolean;
  soname?: string;
  needed: string[];
  rpath?: string;
  runpath?: string;
  segments: ElfSegment[];
  sections: ElfSection[];
  imports: string[];
  exports: string[];
  exportTable: { name: string; address: number; size: number; kind: 'function' | 'data' | 'ifunc'; weak: boolean }[];
  stripped: boolean;
  buildId?: string;
  compiler: string[];
  builtWith: string[];
  hardening: { pie: boolean; nx: boolean; relro: 'full' | 'partial' | 'none'; canary: boolean; fortify: boolean; bindNow: boolean };
  strings: PeStrings;
  secrets: Array<{ label: string; severity: 'high' | 'medium'; match: string }>;
  warnings: string[];
};

const SEG_TYPES: Record<number, string> = { 0: 'NULL', 1: 'LOAD', 2: 'DYNAMIC', 3: 'INTERP', 4: 'NOTE', 5: 'SHLIB', 6: 'PHDR', 7: 'TLS', 0x6474e550: 'GNU_EH_FRAME', 0x6474e551: 'GNU_STACK', 0x6474e552: 'GNU_RELRO', 0x6474e553: 'GNU_PROPERTY' };
const SEC_TYPES: Record<number, string> = { 0: 'NULL', 1: 'PROGBITS', 2: 'SYMTAB', 3: 'STRTAB', 4: 'RELA', 5: 'HASH', 6: 'DYNAMIC', 7: 'NOTE', 8: 'NOBITS', 9: 'REL', 11: 'DYNSYM', 14: 'INIT_ARRAY', 15: 'FINI_ARRAY', 0x6ffffff6: 'GNU_HASH', 0x6fffffff: 'VERSYM', 0x6ffffffe: 'VERNEED' };
const OS_ABI: Record<number, string> = { 0: 'System V', 3: 'Linux (GNU)', 6: 'Solaris', 9: 'FreeBSD', 12: 'OpenBSD' };

export function inspectElf(file: Uint8Array): ElfReport {
  const h = readElfHeader(file);
  if (!h) throw new Error('Not an ELF file.');
  const warnings: string[] = [];
  const is64 = h.bits === 64;
  const little = file[5] !== 2;
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const r16 = (o: number) => (o + 2 <= file.length ? dv.getUint16(o, little) : 0);
  const r32 = (o: number) => (o + 4 <= file.length ? dv.getUint32(o, little) : 0);
  const r64 = (o: number) => (o + 8 <= file.length ? Number(dv.getBigUint64(o, little)) : 0);
  const rAddr = (o: number) => (is64 ? r64(o) : r32(o));
  const cstr = (o: number, max = 1024) => { let e = o; while (e < file.length && e - o < max && file[e] !== 0) e++; return new TextDecoder('latin1').decode(file.subarray(o, e)); };

  const entry = is64 ? dv.getBigUint64(24, little) : BigInt(r32(24));
  const phoff = rAddr(is64 ? 32 : 28);
  const shoff = rAddr(is64 ? 40 : 32);
  const phentsize = r16(is64 ? 54 : 42), phnum = r16(is64 ? 56 : 44);
  const shentsize = r16(is64 ? 58 : 46), shnum = r16(is64 ? 60 : 48), shstrndx = r16(is64 ? 62 : 50);

  // Segments
  const segments: ElfSegment[] = [];
  for (let i = 0; i < phnum && i < 256; i++) {
    const p = phoff + i * phentsize;
    if (p + phentsize > file.length) break;
    const type = r32(p);
    const flags = is64 ? r32(p + 4) : r32(p + 24);
    segments.push({
      type: SEG_TYPES[type] ?? `0x${type.toString(16)}`,
      offset: rAddr(is64 ? p + 8 : p + 4), fileSize: rAddr(is64 ? p + 32 : p + 16), memSize: rAddr(is64 ? p + 40 : p + 20),
      read: !!(flags & 4), write: !!(flags & 2), execute: !!(flags & 1),
    });
  }

  // Sections
  type RawSec = { name: string; type: number; flags: number; addr: number; offset: number; size: number; link: number; entsize: number };
  const raw: RawSec[] = [];
  if (shoff && shnum && shoff + shnum * shentsize <= file.length) {
    for (let i = 0; i < shnum && i < 1024; i++) {
      const s = shoff + i * shentsize;
      raw.push({
        name: '', type: r32(s + 4), flags: is64 ? r64(s + 8) : r32(s + 8), addr: rAddr(is64 ? s + 16 : s + 12),
        offset: rAddr(is64 ? s + 24 : s + 16), size: rAddr(is64 ? s + 32 : s + 20), link: r32(is64 ? s + 40 : s + 24), entsize: rAddr(is64 ? s + 56 : s + 36),
      });
      const nameOff = r32(s);
      raw[i].name = String(nameOff);
    }
    const strtab = raw[shstrndx];
    if (strtab) for (const s of raw) s.name = cstr(strtab.offset + Number(s.name), 256);
  } else if (shnum) warnings.push('The section table is missing or points outside the file.');
  const sections: ElfSection[] = raw.filter((s) => s.type !== 0).map((s) => ({
    name: s.name, type: SEC_TYPES[s.type] ?? `0x${s.type.toString(16)}`, size: s.size, offset: s.offset,
    write: !!(s.flags & 1), execute: !!(s.flags & 4),
    entropy: s.type === 8 ? 0 : entropy(file.subarray(s.offset, Math.min(file.length, s.offset + s.size))),
  }));
  const sec = (name: string) => raw.find((s) => s.name === name);

  // Dynamic section
  const needed: string[] = [];
  let soname: string | undefined, rpath: string | undefined, runpath: string | undefined, bindNow = false, flags1Pie = false;
  const dynSec = raw.find((s) => s.type === 6);
  const dynSeg = segments.find((s) => s.type === 'DYNAMIC');
  const dynOff = dynSec?.offset ?? dynSeg?.offset;
  const dynSize = dynSec?.size ?? dynSeg?.fileSize ?? 0;
  const dynstr = dynSec ? raw[dynSec.link] : sec('.dynstr');
  if (dynOff !== undefined && dynstr) {
    const ent = is64 ? 16 : 8;
    for (let p = dynOff; p + ent <= dynOff + dynSize && p + ent <= file.length; p += ent) {
      const tag = is64 ? r64(p) : r32(p);
      const val = is64 ? r64(p + 8) : r32(p + 4);
      if (tag === 0) break;
      const str = () => cstr(dynstr.offset + val);
      if (tag === 1) needed.push(str());
      else if (tag === 14) soname = str();
      else if (tag === 15) rpath = str();
      else if (tag === 29) runpath = str();
      else if (tag === 24) bindNow = true;
      else if (tag === 30 && val & 8) bindNow = true; // DF_BIND_NOW
      else if (tag === 0x6ffffffb) { if (val & 1) bindNow = true; if (val & 0x08000000) flags1Pie = true; }
    }
  }

  // Symbols: undefined functions are imports, defined global/weak ones are exports
  const readSyms = (table: RawSec | undefined) => {
    const imports: string[] = [], exports: string[] = [], detail: { name: string; address: number; size: number; kind: 'function' | 'data' | 'ifunc'; weak: boolean }[] = [];
    if (!table || !table.entsize) return { imports, exports, detail };
    const strs = raw[table.link];
    const count = Math.min(Math.floor(table.size / table.entsize), 200000);
    for (let i = 1; i < count; i++) {
      const s = table.offset + i * table.entsize;
      if (s + table.entsize > file.length) break;
      const nameOff = r32(s);
      const info = is64 ? file[s + 4] : file[s + 12];
      const shndx = is64 ? r16(s + 6) : r16(s + 14);
      const bind = info >> 4, type = info & 0xf;
      if (!nameOff || !strs) continue;
      const name = cstr(strs.offset + nameOff, 512);
      if (shndx === 0) { if (type === 2 || type === 0 || type === 10) imports.push(name); }
      else if ((bind === 1 || bind === 2) && (type === 2 || type === 1 || type === 10)) {
        exports.push(name);
        const value = is64 ? Number(file.subarray(s + 8, s + 16).reduce((a, b, k) => a + BigInt(b) * (1n << BigInt(8 * k)), 0n)) : r32(s + 4);
        const size = is64 ? Number(file.subarray(s + 16, s + 24).reduce((a, b, k) => a + BigInt(b) * (1n << BigInt(8 * k)), 0n)) : r32(s + 8);
        detail.push({ name, address: value, size, kind: type === 2 ? 'function' : type === 10 ? 'ifunc' : 'data', weak: bind === 2 });
      }
    }
    return { imports, exports, detail };
  };
  const dyn = readSyms(raw.find((s) => s.type === 11));
  const symtab = raw.find((s) => s.type === 2);
  const stripped = !symtab;
  const imports = [...new Set(dyn.imports)].sort();
  const exports = [...new Set(dyn.exports.length ? dyn.exports : readSyms(symtab).exports)].sort();
  /** Exported symbols with address, size and kind (dynamic table; the full table when there is none). */
  const exportTable = (dyn.detail.length ? dyn.detail : readSyms(symtab).detail).sort((a, b) => a.address - b.address).slice(0, 100_000);

  // Build id and compiler
  let buildId: string | undefined;
  for (const n of raw.filter((s) => s.type === 7)) {
    let p = n.offset;
    while (p + 12 <= n.offset + n.size) {
      const namesz = r32(p), descsz = r32(p + 4), type = r32(p + 8);
      const nameStart = p + 12;
      const descStart = nameStart + Math.ceil(namesz / 4) * 4;
      if (type === 3 && cstr(nameStart, 8) === 'GNU') buildId = [...file.subarray(descStart, descStart + descsz)].map((b) => b.toString(16).padStart(2, '0')).join('');
      p = descStart + Math.ceil(descsz / 4) * 4;
      if (namesz === 0 && descsz === 0) break;
    }
  }
  const comment = sec('.comment');
  const compiler = comment ? [...new Set(new TextDecoder('latin1').decode(file.subarray(comment.offset, comment.offset + comment.size)).split('\0').map((x) => x.trim()).filter(Boolean))].slice(0, 6) : [];

  const ascii = new TextDecoder('latin1').decode(file.subarray(0, Math.min(file.length, 64 * 1024 * 1024)));
  const builtWith: string[] = [];
  const add = (c: boolean, n: string) => { if (c && !builtWith.includes(n)) builtWith.push(n); };
  add(!!sec(".gopclntab") || !!sec(".go.buildinfo") || !!sec(".note.go.buildid") || ascii.includes("Go build ID: \""), "Go");
  add(/\/rustc\/[0-9a-f]{40}|rust_panic|rust_begin_unwind/.test(ascii), 'Rust');
  add(compiler.some((c) => /GCC/.test(c)), 'GCC');
  add(compiler.some((c) => /clang/i.test(c)), 'Clang');
  // UPX writes its "UPX!" marker in the first few KiB and again at the very end; the word elsewhere (e.g. in a
  // tool that detects packers) is not packing. PyInstaller appends an archive ending in the MEI cookie.
  const head = ascii.slice(0, 4096), tail = new TextDecoder('latin1').decode(file.subarray(Math.max(0, file.length - 4096)));
  add(sections.some((s) => /^UPX/.test(s.name)) || (head.includes('UPX!') && tail.includes('UPX!')), 'UPX packer');
  add(needed.some((n) => /libpython\d/.test(n)) || !!sec('pydata') || tail.includes('MEI\x0c\x0b\x0a\x0b\x0e'), 'Python (PyInstaller or embedded)');
  add(needed.some((n) => /libQt\dCore/.test(n)), 'Qt');
  add(needed.some((n) => /libgtk-\d|libgtk-x11/.test(n)), 'GTK');
  add(needed.some((n) => /libelectron|libnode\.so/.test(n)) || /electron\.asar/.test(ascii), 'Electron/Node.js');
  add(needed.some((n) => /libflutter\.so/.test(n)), 'Flutter');

  const staticallyLinked = !h.interpreter && needed.length === 0 && h.type === 'executable';
  const stack = segments.find((s) => s.type === 'GNU_STACK');
  const relroSeg = segments.some((s) => s.type === 'GNU_RELRO');
  const strings = extractIndicators(file);
  return {
    bits: h.bits, littleEndian: little, machine: h.machine, type: h.pie || flags1Pie ? 'position-independent program' : h.type,
    osAbi: OS_ABI[file[7]] ?? `ABI ${file[7]}`, entryPoint: `0x${entry.toString(16)}`, interpreter: h.interpreter,
    staticallyLinked, soname, needed, rpath, runpath, segments, sections, imports, exports, exportTable, stripped, buildId, compiler, builtWith,
    hardening: {
      pie: h.pie || flags1Pie, nx: stack ? !stack.execute : false,
      relro: relroSeg ? (bindNow ? 'full' : 'partial') : 'none',
      canary: imports.some((i) => i === '__stack_chk_fail' || i === '__stack_chk_guard'),
      fortify: imports.some((i) => /^__\w+_chk$/.test(i) && i !== '__stack_chk_fail'),
      bindNow,
    },
    strings: strings.indicators,
    secrets: scanSecrets(strings.sample, 30).filter((s) => s.patternId !== 'generic-cred').map((s) => ({ label: s.label, severity: s.severity, match: s.match })),
    warnings,
  };
}

// ── Findings ────────────────────────────────────────────────────────────────

export type ElfFinding = { id: string; severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string; locations: string[] };

const CAPS: Array<{ id: string; title: string; severity: ElfFinding['severity']; detail: string; any: RegExp }> = [
  { id: 'cap-ptrace', title: 'Can attach to and control other processes (ptrace)', severity: 'medium', detail: 'Debuggers and tracers use ptrace; so does malware that injects into other programs or blocks debugging.', any: /^ptrace$/ },
  { id: 'cap-setuid', title: 'Changes its user or group identity', severity: 'low', detail: 'It calls setuid/setgid-type functions, which privileged programs use to drop (or gain) rights.', any: /^(setuid|setgid|seteuid|setegid|setresuid|setresgid|setreuid)$/ },
  { id: 'cap-exec', title: 'Can start other programs', severity: 'info', detail: 'It calls exec, system or popen.', any: /^(execve|execv|execvp|execl|execlp|execle|system|popen|posix_spawn|posix_spawnp)$/ },
  { id: 'cap-network', title: 'Uses the network', severity: 'info', detail: 'It opens network sockets or resolves host names.', any: /^(socket|connect|getaddrinfo|gethostbyname|bind|listen|accept4?)$/ },
  { id: 'cap-dlopen', title: 'Loads code at run time', severity: 'info', detail: 'It loads libraries while running, so its imports do not show everything it may call.', any: /^(dlopen|dlsym)$/ },
  { id: 'cap-crypto', title: 'Uses encryption (OpenSSL / libcrypto)', severity: 'info', detail: 'It calls OpenSSL cryptography functions.', any: /^(EVP_|AES_|RSA_|SSL_CTX_new|SSL_connect)/ },
  { id: 'cap-memexec', title: 'Can make memory executable or run code from memory', severity: 'low', detail: 'mprotect with execute permission or memfd_create are used by JIT compilers and also by in-memory loaders.', any: /^(mprotect|memfd_create|fexecve)$/ },
  { id: 'cap-kernel-module', title: 'Can load kernel modules', severity: 'high', detail: 'It calls init_module or finit_module, which loads code into the kernel.', any: /^(init_module|finit_module|delete_module)$/ },
];

export function elfFindings(r: ElfReport): ElfFinding[] {
  const out: ElfFinding[] = [];
  const isProgram = !r.soname && r.type !== 'shared' && r.type !== 'relocatable';
  const missing: string[] = [];
  if (isProgram && !r.hardening.pie && !r.staticallyLinked) missing.push('PIE (random load address)');
  if (!r.hardening.nx) missing.push('NX (non-executable stack)');
  if (r.hardening.relro === 'none') missing.push('RELRO');
  else if (r.hardening.relro === 'partial' && isProgram) missing.push('full RELRO (BIND_NOW)');
  if (!r.hardening.canary && !r.builtWith.includes('Go') && !r.builtWith.includes('Rust') && r.imports.length) missing.push('stack canary');
  if (missing.length) out.push({ id: 'hardening', severity: missing.some((m) => m.startsWith('NX') || m.startsWith('PIE')) ? 'low' : 'info', title: `Missing exploit protections (${missing.length})`, detail: 'These Linux protections make memory bugs harder to exploit. Go and Rust programs are memory-safe by default, so canaries matter less there.', locations: missing });
  if (r.rpath || r.runpath) out.push({ id: 'rpath', severity: /(^|:)(\.|\$ORIGIN\/\.\.|\/tmp)/.test(`${r.rpath ?? ''}:${r.runpath ?? ''}`) ? 'medium' : 'info', title: 'Sets its own library search path', detail: 'RPATH/RUNPATH make the loader look in these folders first. A writable folder here lets someone plant a library the program will load.', locations: [r.rpath && `RPATH ${r.rpath}`, r.runpath && `RUNPATH ${r.runpath}`].filter(Boolean) as string[] });
  if (r.builtWith.includes('UPX packer')) out.push({ id: 'packed', severity: 'medium', title: 'Packed with UPX', detail: 'The real code is compressed and unpacked when it runs, which hides it from inspection.', locations: [] });
  const wx = r.segments.filter((s) => s.type === 'LOAD' && s.write && s.execute);
  if (wx.length) out.push({ id: 'wx', severity: 'medium', title: 'Memory that is both writable and executable', detail: 'A loadable segment allows writing and running code at once; normal compilers do not produce this.', locations: wx.map((s) => `LOAD at offset 0x${s.offset.toString(16)}`) });
  if (r.staticallyLinked) out.push({ id: 'static', severity: 'info', title: 'Statically linked', detail: 'It carries its own copies of libraries instead of using the system ones, so system security updates do not reach them.', locations: [] });
  if (r.stripped) out.push({ id: 'stripped', severity: 'info', title: 'Stripped (no full symbol table)', detail: 'Internal function names were removed; only the names needed for linking remain.', locations: [] });
  for (const c of CAPS) {
    const hits = r.imports.filter((i) => c.any.test(i));
    if (hits.length) out.push({ id: c.id, severity: c.severity, title: c.title, detail: c.detail, locations: hits.slice(0, 15) });
  }
  for (const s of r.secrets) out.push({ id: `secret-${s.label}-${s.match}`, severity: s.severity, title: `Embedded secret: ${s.label}`, detail: 'This value is inside the file, so anyone with the file can read it.', locations: [s.match] });
  if (r.strings.urls.length) out.push({ id: 'urls', severity: 'info', title: `Web addresses inside (${r.strings.urls.length})`, detail: 'Addresses found in the program\'s text.', locations: r.strings.urls.slice(0, 15) });
  const order = { high: 0, medium: 1, low: 2, info: 3 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
