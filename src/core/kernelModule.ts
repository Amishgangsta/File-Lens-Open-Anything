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
 * Linux kernel modules (.ko, uncompressed ELF ET_REL; .ko.zst/.ko.gz are decompressed by the caller):
 * .modinfo (license, author, description, vermagic, depends, aliases, parameters with types, firmware, imported
 * namespaces), the module name from .gnu.linkonce.this_module, exported symbols (__ksymtab / __ksymtab_gpl with CRCs
 * from __kcrctab and namespaces from the relocations), imported symbols with CRCs (__version_ext_* or __versions),
 * init/exit functions, and the appended signature (PKCS#7: signer, key id, hash, signature bytes).
 * Pure: works on the file's bytes.
 */
import { bigHex, children, oid, readDer, readName, content } from './der';

export interface ModuleParam { name: string; type?: string; description?: string }
export interface ModuleExport { name: string; gpl: boolean; crc?: string; namespace?: string }
export interface ModuleSignature { idType: string; signer?: string; keyId?: string; hash?: string; signature?: string; length: number }
export interface KernelModule {
  name?: string;
  info: [string, string][];
  vermagic?: string; license?: string; description?: string; authors: string[]; depends: string[]; aliases: string[]; firmware: string[]; importNs: string[];
  params: ModuleParam[];
  exports: ModuleExport[];
  imports: { name: string; crc: string }[];
  init?: string; exit?: string;
  signature?: ModuleSignature;
  machine: number; bits: 32 | 64;
  notes: string[];
}

const SIG_MAGIC = '~Module signature appended~\n';
const HASH_OIDS: Record<string, string> = { '2.16.840.1.101.3.4.2.1': 'sha256', '2.16.840.1.101.3.4.2.2': 'sha384', '2.16.840.1.101.3.4.2.3': 'sha512', '2.16.840.1.101.3.4.2.4': 'sha224', '1.3.14.3.2.26': 'sha1', '2.16.840.1.101.3.4.2.8': 'sha3-256', '2.16.840.1.101.3.4.2.9': 'sha3-384', '2.16.840.1.101.3.4.2.10': 'sha3-512' };
const colonHex = (h: string) => h.toUpperCase().match(/../g)?.join(':') ?? '';

/** True for an uncompressed kernel module (ELF relocatable with a .modinfo or .gnu.linkonce.this_module section). */
export function isKernelModule(b: Uint8Array): boolean {
  if (b.length < 64 || b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46) return false;
  const le = b[5] !== 2; const type = le ? b[16] | (b[17] << 8) : (b[16] << 8) | b[17];
  if (type !== 1) return false;
  try { const m = readSections(b); return m.secs.some((s) => s.name === '.gnu.linkonce.this_module' || s.name === '.modinfo'); } catch { return false; }
}

function readSections(b: Uint8Array) {
  const is64 = b[4] === 2, le = b[5] !== 2;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (o: number) => (o + 2 <= b.length ? dv.getUint16(o, le) : 0);
  const u32 = (o: number) => (o + 4 <= b.length ? dv.getUint32(o, le) : 0);
  const i32 = (o: number) => (o + 4 <= b.length ? dv.getInt32(o, le) : 0);
  const u64 = (o: number) => (o + 8 <= b.length ? Number(dv.getBigUint64(o, le)) : 0);
  const i64 = (o: number) => (o + 8 <= b.length ? Number(dv.getBigInt64(o, le)) : 0);
  const word = (o: number) => (is64 ? u64(o) : u32(o));
  const shoff = word(is64 ? 40 : 32), shentsize = u16(is64 ? 58 : 46), shnum = u16(is64 ? 60 : 48), shstrndx = u16(is64 ? 62 : 50);
  const cstr = (o: number, max = 4096) => { let e = o; while (e < b.length && e - o < max && b[e]) e++; return new TextDecoder().decode(b.subarray(o, e)); };
  const raw = [];
  for (let k = 0; k < shnum && shoff + (k + 1) * shentsize <= b.length; k++) {
    const o = shoff + k * shentsize;
    raw.push(is64
      ? { nameOff: u32(o), type: u32(o + 4), offset: u64(o + 24), size: u64(o + 32), link: u32(o + 40), info: u32(o + 44), entsize: u64(o + 56) }
      : { nameOff: u32(o), type: u32(o + 4), offset: u32(o + 16), size: u32(o + 20), link: u32(o + 24), info: u32(o + 28), entsize: u32(o + 36) });
  }
  const strOff = raw[shstrndx]?.offset ?? 0;
  const secs = raw.map((s) => ({ ...s, name: cstr(strOff + s.nameOff, 256) }));
  return { is64, le, u16, u32, i32, u64, i64, word, cstr, secs, machine: u16(18) };
}

export function readKernelModule(b: Uint8Array): KernelModule {
  if (b.length < 64 || b[0] !== 0x7f || b[1] !== 0x45) throw new Error('Not an ELF file (compressed modules must be decompressed first)');
  const p = readSections(b);
  const notes: string[] = [];
  const sec = (n: string) => p.secs.find((s) => s.name === n && s.type !== 8);
  const bytesOf = (s: { offset: number; size: number }) => b.subarray(s.offset, Math.min(s.offset + s.size, b.length));

  // .modinfo
  const info: [string, string][] = [];
  const mi = sec('.modinfo');
  if (mi) for (const part of new TextDecoder().decode(bytesOf(mi)).split('\0')) { const eq = part.indexOf('='); if (eq > 0) info.push([part.slice(0, eq), part.slice(eq + 1)]); }
  const all = (k: string) => info.filter(([x]) => x === k).map(([, v]) => v);
  const one = (k: string) => all(k)[0];
  const params = new Map<string, ModuleParam>();
  for (const v of all('parm')) { const c = v.indexOf(':'); const n = c > 0 ? v.slice(0, c) : v; params.set(n, { ...(params.get(n) ?? { name: n }), description: c > 0 ? v.slice(c + 1) : '' }); }
  for (const v of all('parmtype')) { const c = v.indexOf(':'); const n = c > 0 ? v.slice(0, c) : v; params.set(n, { ...(params.get(n) ?? { name: n }), type: c > 0 ? v.slice(c + 1) : '' }); }

  // module name from struct module (name follows state + list_head)
  let name = one('name');
  const tm = sec('.gnu.linkonce.this_module');
  if (tm && !name) { const off = tm.offset + (p.is64 ? 24 : 12); const n = p.cstr(off, 64); if (/^[\w-]+$/.test(n)) name = n; }

  // symbols
  const symtab = p.secs.find((s) => s.type === 2);
  const syms: { name: string; value: number; size: number; shndx: number; type: number; bind: number }[] = [];
  if (symtab) {
    const strs = p.secs[symtab.link]; const es = p.is64 ? 24 : 16;
    for (let o = symtab.offset; o + es <= symtab.offset + symtab.size; o += es) {
      const nm = strs ? p.cstr(strs.offset + p.u32(o), 512) : '';
      if (p.is64) syms.push({ name: nm, value: p.u64(o + 8), size: p.u64(o + 16), shndx: p.u16(o + 6), type: b[o + 4] & 15, bind: b[o + 4] >> 4 });
      else syms.push({ name: nm, value: p.u32(o + 4), size: p.u32(o + 8), shndx: p.u16(o + 14), type: b[o + 12] & 15, bind: b[o + 12] >> 4 });
    }
  }

  // exports: __ksymtab_<name> symbols in __ksymtab / __ksymtab_gpl; CRCs at the same index in __kcrctab(_gpl)
  const exports: ModuleExport[] = [];
  for (const [ks, kc, gpl] of [['__ksymtab', '__kcrctab', false], ['__ksymtab_gpl', '__kcrctab_gpl', true]] as const) {
    const si = p.secs.findIndex((s) => s.name === ks);
    if (si < 0) continue;
    const list = syms.filter((s) => s.shndx === si && s.name.startsWith('__ksymtab_')).sort((x, y) => x.value - y.value);
    if (!list.length) continue;
    const entry = Math.round(p.secs[si].size / list.length);
    const crcSec = sec(kc);
    // namespace pointer: last field of struct kernel_symbol; find relocations aimed at it
    const nsField = entry === 12 ? 8 : p.is64 ? 16 : 8;
    const rela = p.secs.find((s) => (s.type === 4 || s.type === 9) && s.info === si);
    const nsAt = new Map<number, string>();
    if (rela && rela.type === 4) {
      const re = p.is64 ? 24 : 12;
      for (let o = rela.offset; o + re <= rela.offset + rela.size; o += re) {
        const off = p.word(o), inf = p.word(o + (p.is64 ? 8 : 4)), add = p.is64 ? p.i64(o + 16) : p.i32(o + 8);
        if (off % entry !== nsField) continue;
        const sym = syms[p.is64 ? Math.floor(inf / 2 ** 32) : inf >>> 8];
        const target = sym && p.secs[sym.shndx];
        if (target) { const ns = p.cstr(target.offset + sym.value + add, 128); if (ns) nsAt.set(off - nsField, ns); }
      }
    }
    for (const s of list) {
      const k = Math.round(s.value / entry);
      const crc = crcSec && crcSec.size >= (k + 1) * 4 ? '0x' + p.u32(crcSec.offset + k * 4).toString(16).padStart(8, '0') : undefined;
      exports.push({ name: s.name.slice('__ksymtab_'.length), gpl, crc, namespace: nsAt.get(s.value) });
    }
  }

  // imports with CRCs
  const imports: { name: string; crc: string }[] = [];
  const en = sec('__version_ext_names'), ec = sec('__version_ext_crcs');
  if (en && ec) {
    const names = new TextDecoder().decode(bytesOf(en)).split('\0');
    for (let k = 0; k * 4 < ec.size && k < names.length; k++) imports.push({ name: names[k], crc: '0x' + p.u32(ec.offset + k * 4).toString(16).padStart(8, '0') });
  } else {
    const v = sec('__versions');
    if (v) { const es = 64, nOff = p.is64 ? 8 : 4; for (let o = v.offset; o + es <= v.offset + v.size; o += es) imports.push({ name: p.cstr(o + nOff, es - nOff), crc: '0x' + p.u32(o).toString(16).padStart(8, '0') }); }
  }

  // init / exit: the real functions sharing the address of the init_module / cleanup_module aliases
  const alias = (n: string) => { const a = syms.find((s) => s.name === n); if (!a) return undefined; return syms.find((s) => s.type === 2 && s.shndx === a.shndx && s.value === a.value && s.name !== n)?.name ?? n; };

  // appended signature
  let signature: ModuleSignature | undefined;
  const tail = new TextDecoder('latin1').decode(b.subarray(Math.max(0, b.length - SIG_MAGIC.length)));
  if (tail === SIG_MAGIC) {
    const ms = b.length - SIG_MAGIC.length - 12;
    const idType = b[ms + 2], sigLen = new DataView(b.buffer, b.byteOffset + ms + 8, 4).getUint32(0, false);
    signature = { idType: idType === 2 ? 'PKCS#7' : idType === 1 ? 'X.509' : idType === 0 ? 'PGP' : `type ${idType}`, length: sigLen };
    if (idType === 2 && sigLen <= ms) {
      try {
        const ci = readDer(b, ms - sigLen);
        const sd = children(children(ci)[1])[0]; // [0] EXPLICIT SignedData
        const sdk = children(sd);
        const signerInfos = sdk[sdk.length - 1];
        const si = children(signerInfos)[0];
        const sik = children(si);
        const ias = sik[1];
        const [issuer, serial] = children(ias);
        signature.signer = readName(issuer).parts.CN ?? readName(issuer).text;
        signature.keyId = colonHex(bigHex(serial).padStart(2, '0'));
        signature.hash = HASH_OIDS[oid(children(sik[2])[0])] ?? oid(children(sik[2])[0]);
        const enc = sik.find((x, k) => k > 3 && x.tag === 0x04);
        if (enc) signature.signature = colonHex([...content(enc)].map((x) => x.toString(16).padStart(2, '0')).join(''));
      } catch (e) { notes.push(`Signature could not be read: ${e instanceof Error ? e.message : String(e)}`); }
    }
  }
  if (!mi) notes.push('No .modinfo section: this may not be a kernel module.');

  return {
    name, info, vermagic: one('vermagic'), license: one('license'), description: one('description'), authors: all('author'),
    depends: (one('depends') ?? '').split(',').filter(Boolean), aliases: all('alias'), firmware: all('firmware'), importNs: all('import_ns'),
    params: [...params.values()], exports, imports, init: alias('init_module'), exit: alias('cleanup_module'), signature,
    machine: p.machine, bits: p.is64 ? 64 : 32, notes,
  };
}

/** Turns a module alias (the device ids it binds to) into words, e.g. "PCI vendor 8086 device 10D3". */
export function describeAlias(a: string): string {
  const hexOf = (re: RegExp) => { const m = re.exec(a); return m && !/^\*?$/.test(m[1]) ? m[1].replace(/^0+(?=.{4})/, '') : undefined; };
  if (a.startsWith('pci:')) {
    const v = hexOf(/^pci:v([0-9A-Fa-f]{8})/), d = hexOf(/d([0-9A-Fa-f]{8})sv/), bc = hexOf(/bc([0-9A-Fa-f]{2})sc/);
    return `PCI${v ? ` vendor ${v}` : ''}${d ? ` device ${d}` : ''}${!v && !d && bc ? ` class ${bc}` : ''}${!v && !d && !bc ? ' (any)' : ''}`;
  }
  if (a.startsWith('usb:')) { const v = hexOf(/^usb:v([0-9A-Fa-f]{4})/), p = hexOf(/p([0-9A-Fa-f]{4})d/), ic = hexOf(/ic([0-9A-Fa-f]{2})isc/); return `USB${v ? ` vendor ${v}` : ''}${p ? ` product ${p}` : ''}${!v && ic ? ` interface class ${ic}` : ''}${!v && !ic ? ' (any)' : ''}`; }
  if (a.startsWith('of:')) { const c = /C(.*?)(C\*)?$/.exec(a.slice(3)); return `Device tree compatible "${(c?.[1] ?? a.slice(3)).replace(/\*$/, '')}"`; }
  if (a.startsWith('acpi')) return `ACPI id ${a.split(':')[1] ?? a}`;
  if (a.startsWith('platform:')) return `Platform device "${a.slice(9)}"`;
  if (a.startsWith('i2c:')) return `I2C device "${a.slice(4)}"`;
  if (a.startsWith('spi:')) return `SPI device "${a.slice(4)}"`;
  if (a.startsWith('hid:')) { const v = /v0*([0-9A-F]{4,})p/.exec(a)?.[1], p = /p0*([0-9A-F]{4,})$/.exec(a)?.[1]; return `HID${v ? ` vendor ${v}` : ''}${p ? ` product ${p}` : ''}`; }
  if (a.startsWith('fs-')) return `File system "${a.slice(3)}"`;
  if (a.startsWith('net-pf-')) return `Network protocol family ${a.slice(7)}`;
  if (a.startsWith('crypto-')) return `Crypto algorithm "${a.slice(7)}"`;
  if (a.startsWith('cpu:')) return `CPU feature ${a.slice(4)}`;
  if (a.startsWith('dmi:')) return `Computer model (DMI) ${a.slice(4, 80)}`;
  if (a.startsWith('virtio:')) return `Virtio device ${a.slice(7)}`;
  return a;
}
