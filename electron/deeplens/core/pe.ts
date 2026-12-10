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
 * Windows program reader (PE: .exe, .dll, .sys, .efi, .ocx, .scr …). Reads headers, sections,
 * imported functions, version information, debug (PDB) path, signature location, appended data,
 * and recomputes the header checksum. Only reads the bytes it is given.
 */
import { entropy } from './structure';

export type PeSection = { name: string; vaddr: number; vsize: number; raw: number; rawSize: number; flags: string; entropy: number };
export type PeInfo = {
  machine: string; bits: 32 | 64; kind: 'program' | 'library' | 'driver' | 'UEFI program';
  subsystem: string; built?: string; builtRaw: number; dotnet: boolean;
  sections: PeSection[]; imports: { dll: string; functions: string[] }[]; exportName?: string; exportCount: number;
  version: Record<string, string>; pdb?: string;
  cert?: { offset: number; size: number }; overlay?: { offset: number; size: number };
  checksum: { stored: number; computed: number };
  /** The headers say the file is longer than it is (cut short: copy interrupted, damaged). */
  truncated?: { expected: number; actual: number };
  entry: number; entrySection?: string;
};

const MACHINES: Record<number, string> = { 0x14c: 'x86 (32-bit)', 0x8664: 'x64', 0xaa64: 'ARM64', 0x1c0: 'ARM', 0x1c4: 'ARM Thumb-2', 0x200: 'Itanium', 0xebc: 'EFI byte code' };
const SUBSYSTEMS: Record<number, string> = { 1: 'driver (native)', 2: 'windowed program', 3: 'console program', 9: 'Windows CE', 10: 'UEFI application', 11: 'UEFI boot driver', 12: 'UEFI runtime driver', 13: 'UEFI ROM', 14: 'Xbox', 16: 'boot application' };

export function isPe(b: Buffer): boolean {
  if (b.length < 64 || b[0] !== 0x4d || b[1] !== 0x5a) return false;
  const pe = b.readUInt32LE(60);
  return pe > 0 && pe + 24 <= b.length && b.readUInt32BE(pe) === 0x50450000;
}

const cstr = (b: Buffer, o: number, max = 512) => { if (o < 0 || o >= b.length) return ''; const e = b.indexOf(0, o); return b.subarray(o, e < 0 ? Math.min(b.length, o + max) : Math.min(e, o + max)).toString('latin1'); };

/** Windows' own PE checksum: 16-bit sum with carry over the file (checksum field left out) + file length. */
export function peChecksum(b: Buffer, checksumOffset: number): number {
  let sum = 0;
  const n = b.length & ~1;
  for (let i = 0; i < n; i += 2) {
    if (i === checksumOffset || i === checksumOffset + 2) continue;
    sum += b.readUInt16LE(i);
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  if (b.length & 1) { sum += b[b.length - 1]; sum = (sum & 0xffff) + (sum >>> 16); }
  sum = (sum & 0xffff) + (sum >>> 16);
  return (sum + b.length) >>> 0;
}

export function readPe(b: Buffer): PeInfo {
  const pe = b.readUInt32LE(60);
  const coff = pe + 4;
  const machine = b.readUInt16LE(coff), nsec = b.readUInt16LE(coff + 2), stamp = b.readUInt32LE(coff + 4);
  const optSize = b.readUInt16LE(coff + 16), chars = b.readUInt16LE(coff + 18);
  const opt = coff + 20;
  const magic = b.readUInt16LE(opt);
  const bits = magic === 0x20b ? 64 : 32;
  const entry = b.readUInt32LE(opt + 16);
  const subsystemN = b.readUInt16LE(opt + 68);
  const checksumOffset = opt + 64;
  const ddBase = opt + (bits === 64 ? 112 : 96);
  const ndd = Math.min(16, b.readUInt32LE(ddBase - 4));
  const dd = (i: number) => (i < ndd && ddBase + i * 8 + 8 <= b.length ? { rva: b.readUInt32LE(ddBase + i * 8), size: b.readUInt32LE(ddBase + i * 8 + 4) } : { rva: 0, size: 0 });

  const sections: PeSection[] = [];
  const st = opt + optSize;
  for (let i = 0; i < nsec && st + i * 40 + 40 <= b.length; i++) {
    const o = st + i * 40;
    const raw = b.readUInt32LE(o + 20), rawSize = b.readUInt32LE(o + 16), c = b.readUInt32LE(o + 36);
    const flags = `${c & 0x20000000 ? 'run' : ''}${c & 0x40000000 ? (c & 0x20000000 ? '+' : '') + 'read' : ''}${c & 0x80000000 ? '+write' : ''}`.replace(/^\+/, '');
    sections.push({ name: cstr(b, o, 8).slice(0, 8), vsize: b.readUInt32LE(o + 8), vaddr: b.readUInt32LE(o + 12), raw, rawSize, flags, entropy: rawSize ? entropy(b.subarray(raw, Math.min(b.length, raw + rawSize))) : 0 });
  }
  const off = (rva: number) => {
    for (const s of sections) if (rva >= s.vaddr && rva < s.vaddr + Math.max(s.vsize, s.rawSize)) return rva - s.vaddr + s.raw;
    return rva < (sections[0]?.raw ?? b.length) ? rva : -1;
  };

  // imports
  const imports: PeInfo['imports'] = [];
  const imp = dd(1);
  if (imp.rva) {
    let d = off(imp.rva);
    for (let k = 0; d >= 0 && d + 20 <= b.length && k < 400; k++, d += 20) {
      const oft = b.readUInt32LE(d), name = b.readUInt32LE(d + 12), ft = b.readUInt32LE(d + 16);
      if (!name && !ft) break;
      const dll = cstr(b, off(name), 256);
      const functions: string[] = [];
      let t = off(oft || ft);
      for (let j = 0; t >= 0 && t + bits / 8 <= b.length && j < 2000; j++, t += bits / 8) {
        const v = bits === 64 ? b.readBigUInt64LE(t) : BigInt(b.readUInt32LE(t));
        if (v === 0n) break;
        const ordinal = bits === 64 ? (v >> 63n) === 1n : (v >> 31n) === 1n;
        functions.push(ordinal ? `#${Number(v & 0xffffn)}` : cstr(b, off(Number(v & 0x7fffffffn)) + 2, 256));
      }
      if (dll) imports.push({ dll, functions });
    }
  }
  // exports
  let exportName: string | undefined, exportCount = 0;
  const exp = dd(0);
  if (exp.rva && off(exp.rva) >= 0 && off(exp.rva) + 40 <= b.length) { const e = off(exp.rva); exportName = cstr(b, off(b.readUInt32LE(e + 12)), 256) || undefined; exportCount = b.readUInt32LE(e + 24); }

  // version information (RT_VERSION = 16)
  const version: Record<string, string> = {};
  const res = dd(2);
  if (res.rva) {
    const base = off(res.rva);
    const dir = (o: number) => { const n = b.readUInt16LE(o + 12) + b.readUInt16LE(o + 14); const out: { id: number; data: number; sub: boolean }[] = []; for (let i = 0; i < n && o + 16 + i * 8 + 8 <= b.length && i < 4096; i++) { const id = b.readUInt32LE(o + 16 + i * 8), v = b.readUInt32LE(o + 20 + i * 8); out.push({ id, data: v & 0x7fffffff, sub: (v & 0x80000000) !== 0 }); } return out; };
    try {
      const t = base >= 0 ? dir(base).find((e) => e.id === 16 && e.sub) : undefined;
      const n = t && dir(base + t.data)[0];
      const l = n && n.sub && dir(base + n.data)[0];
      if (l && !l.sub) {
        const de = base + l.data;
        const vo = off(b.readUInt32LE(de)), vs = b.readUInt32LE(de + 4);
        if (vo >= 0) Object.assign(version, versionStrings(b.subarray(vo, Math.min(b.length, vo + vs))));
      }
    } catch { /* damaged resources: leave version empty */ }
  }
  // debug: CodeView PDB path
  let pdb: string | undefined;
  const dbg = dd(6);
  if (dbg.rva) {
    const d = off(dbg.rva);
    for (let i = 0; d >= 0 && i < dbg.size / 28 && d + i * 28 + 28 <= b.length; i++) {
      const e = d + i * 28;
      if (b.readUInt32LE(e + 12) === 2) { const p = b.readUInt32LE(e + 24); if (p + 24 < b.length && b.toString('latin1', p, p + 4) === 'RSDS') pdb = cstr(b, p + 24, 400); }
    }
  }
  const sec = dd(4);
  const cert = sec.rva && sec.size ? { offset: sec.rva, size: sec.size } : undefined;     // security dir uses a file offset, not an RVA
  let sectionsEnd = Math.max(0, ...sections.map((s) => s.raw + s.rawSize));
  const symPtr = b.readUInt32LE(coff + 8), symN = b.readUInt32LE(coff + 12);              // COFF symbol table + string table (debug names), outside sections
  if (symPtr && symPtr >= sectionsEnd && symPtr + symN * 18 + 4 <= b.length) sectionsEnd = Math.max(sectionsEnd, symPtr + symN * 18 + b.readUInt32LE(symPtr + symN * 18));
  let overlay: PeInfo['overlay'];
  const after = cert ? (cert.offset >= sectionsEnd ? cert.offset : b.length) : b.length;
  if (after > sectionsEnd && sectionsEnd > 0) overlay = { offset: sectionsEnd, size: after - sectionsEnd };
  else if (cert && cert.offset + cert.size < b.length - 8) overlay = { offset: cert.offset + cert.size, size: b.length - cert.offset - cert.size };

  const kind = subsystemN >= 10 && subsystemN <= 13 ? 'UEFI program' : subsystemN === 1 ? 'driver' : chars & 0x2000 ? 'library' : 'program';
  return {
    machine: MACHINES[machine] ?? `machine 0x${machine.toString(16)}`, bits, kind, subsystem: SUBSYSTEMS[subsystemN] ?? `subsystem ${subsystemN}`,
    builtRaw: stamp, built: stamp > 0x2c000000 && stamp < 0x80000000 ? new Date(stamp * 1000).toISOString() : undefined,
    dotnet: dd(14).rva !== 0, sections, imports, exportName, exportCount, version, pdb, cert, overlay,
    checksum: { stored: b.readUInt32LE(checksumOffset), computed: peChecksum(b, checksumOffset) },
    truncated: Math.max(sectionsEnd, cert ? cert.offset + cert.size : 0) > b.length ? { expected: Math.max(sectionsEnd, cert ? cert.offset + cert.size : 0), actual: b.length } : undefined,
    entry, entrySection: sections.find((s) => entry >= s.vaddr && entry < s.vaddr + Math.max(s.vsize, s.rawSize))?.name,
  };
}

const VERSION_KEYS = ['CompanyName', 'ProductName', 'FileDescription', 'FileVersion', 'ProductVersion', 'OriginalFilename', 'InternalName', 'LegalCopyright', 'Comments'];
function versionStrings(v: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of VERSION_KEYS) {
    const key = Buffer.from(k + '\0', 'utf16le');
    const i = v.indexOf(key);
    if (i < 0) continue;
    let p = i + key.length;
    while (p % 4) p++;
    let e = p;
    while (e + 1 < v.length && (v[e] || v[e + 1])) e += 2;
    const val = v.subarray(p, e).toString('utf16le').trim();
    if (val) out[k] = val.slice(0, 200);
  }
  const f = v.indexOf(Buffer.from([0xbd, 0x04, 0xef, 0xfe]));
  if (f >= 0 && f + 24 <= v.length) {
    const ms = v.readUInt32LE(f + 8), ls = v.readUInt32LE(f + 12);
    out.FileVersionNumber = `${ms >>> 16}.${ms & 0xffff}.${ls >>> 16}.${ls & 0xffff}`;
  }
  return out;
}

/** Imported functions grouped into plain-language abilities (an ability is not proof of use). */
export const ABILITIES: [string, RegExp][] = [
  ['writes into or starts code in other programs', /^(WriteProcessMemory|CreateRemoteThread(Ex)?|VirtualAllocEx|NtWriteVirtualMemory|QueueUserAPC|SetThreadContext|NtUnmapViewOfSection)$/],
  ['watches keyboard or mouse', /^(SetWindowsHookEx[AW]|GetAsyncKeyState|GetKeyboardState|RegisterRawInputDevices)$/],
  ['downloads from the internet', /^(URLDownloadToFile[AW]|InternetOpenUrl[AW]|InternetReadFile|HttpSendRequest[AW]|WinHttpOpen|WinHttpSendRequest|WinHttpReadData)$/],
  ['uses network connections', /^(WSAStartup|socket|connect|send|recv|getaddrinfo|gethostbyname|InternetConnect[AW])$/],
  ['checks for debuggers (often used to resist inspection)', /^(IsDebuggerPresent|CheckRemoteDebuggerPresent|NtQueryInformationProcess|OutputDebugString[AW])$/],
  ['changes system services or drivers', /^(CreateService[AW]|OpenSCManager[AW]|ChangeServiceConfig[AW]|StartService[AW])$/],
  ['changes the registry', /^(RegSetValueEx[AW]|RegCreateKeyEx[AW]|RegDeleteKey[AW]|RegDeleteValue[AW])$/],
  ['encrypts or decrypts data', /^(CryptEncrypt|CryptDecrypt|BCryptEncrypt|BCryptDecrypt|CryptAcquireContext[AW])$/],
  ['loads code at run time', /^(LoadLibrary(Ex)?[AW]|GetProcAddress|LdrLoadDll)$/],
  ['starts other programs', /^(CreateProcess[AW]|ShellExecute(Ex)?[AW]|WinExec)$/],
  ['changes memory protection (can unpack hidden code)', /^(VirtualProtect(Ex)?|NtProtectVirtualMemory)$/],
];

/** Section names left by known packers and protectors. */
export const PACKERS: [RegExp, string][] = [
  [/^UPX\d?$/i, 'UPX packer'], [/^\.aspack$|^\.adata$/i, 'ASPack'], [/^\.themida$|^\.winlice$/i, 'Themida/WinLicense'],
  [/^\.vmp\d$/i, 'VMProtect'], [/^\.enigma\d$/i, 'Enigma Protector'], [/^\.petite$/i, 'Petite'], [/^\.MPRESS\d$/i, 'MPRESS'],
  [/^\.nsp\d$/i, 'NsPack'], [/^PEC2|^PECompact/i, 'PECompact'], [/^\.ndata$/i, 'NSIS installer'], [/^\.boom$/i, 'Boomerang'],
];

/** Readable ASCII and UTF-16 strings that are addresses, network names or paths worth noting. */
export function notableStrings(b: Buffer, max = 60): { kind: string; text: string }[] {
  const found = new Map<string, string>();
  const scan = (text: string) => {
    for (const m of text.matchAll(/\bhttps?:\/\/[\w.-]+(?::\d+)?(?:\/[\w./%?=&#~+-]*)?/gi)) found.set(m[0].slice(0, 200), 'web address');
    for (const m of text.matchAll(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g)) if (!/^1\.3\.6\.|^2\.5\.|^1\.2\.840/.test(m[0]) && !/^(?:0\.|\d+\.0\.0\.0$|1\.0\.0\.\d$|2\.\d\.\d\.\d$)/.test(m[0])) found.set(m[0], 'IP address (or a version number)');
    for (const m of text.matchAll(/drivers\\etc\\hosts/gi)) found.set(m[0], 'Windows hosts file (can block or redirect web addresses)');
    for (const m of text.matchAll(/\b(?:HKEY_[A-Z_]+|HKLM|HKCU)\\[\w\\ .-]{4,120}/g)) found.set(m[0], 'registry key');
  };
  const ascii = b.toString('latin1').match(/[\x20-\x7e]{6,}/g) ?? [];
  scan(ascii.join('\n'));
  const u16: string[] = [];
  // eslint-disable-next-line no-control-regex
  for (const m of b.toString('latin1').matchAll(/(?:[\x20-\x7e]\x00){6,}/g)) u16.push(m[0].replace(/\x00/g, ''));
  scan(u16.join('\n'));
  return [...found].slice(0, max).map(([text, kind]) => ({ kind, text }));
}
