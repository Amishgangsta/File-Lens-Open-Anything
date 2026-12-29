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
 * Linux kernel images and build configurations:
 *  - x86 bzImage (boot protocol header, version string, payload compression), ARM64 Image (header, size, flags),
 *    ARM zImage, plain vmlinux (ELF), and compressed images (Image.gz etc.).
 *  - The kernel inside is unpacked (through a caller-supplied unpacker) to read the "Linux version" banner: version,
 *    who built it on which machine, compiler and linker, build number and date.
 *  - The embedded .config (CONFIG_IKCONFIG: "IKCFG_ST" + gzip + "IKCFG_ED"), from the image or from configs.ko, and
 *    plain .config files: every option, plus a summary of the security-relevant ones.
 * Pure apart from the unpacker.
 */
import { lz4Block } from './gpu';

export type Compression = 'gzip' | 'xz' | 'zstd' | 'lz4' | 'lzma' | 'bzip2' | 'lzo';
/** Unpacks one compressed stream; returns undefined when that method is not available. */
export type Unpack = (method: Compression, data: Uint8Array) => Promise<Uint8Array | undefined>;

export interface KernelBanner { text: string; version: string; builder?: string; compiler?: string; linker?: string; build?: string; date?: string }
export interface KernelConfig { source: string; header?: string; options: [string, string][]; counts: { y: number; m: number; value: number; off: number }; security: { option: string; label: string; value: string; good?: boolean }[] }
export interface KernelImage {
  format: string;
  arch?: string;
  facts: [string, string][];
  compression?: Compression;
  payloadOffset?: number; payloadSize?: number; unpackedSize?: number;
  banner?: KernelBanner;
  config?: KernelConfig;
  notes: string[];
}

const COMP_MAGIC: [Compression, number[]][] = [
  ['gzip', [0x1f, 0x8b, 0x08]], ['xz', [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]], ['zstd', [0x28, 0xb5, 0x2f, 0xfd]],
  ['lz4', [0x02, 0x21, 0x4c, 0x18]], ['bzip2', [0x42, 0x5a, 0x68]], ['lzo', [0x89, 0x4c, 0x5a, 0x4f, 0x00]], ['lzma', [0x5d, 0x00, 0x00]],
];
const at = (b: Uint8Array, o: number, m: number[]) => m.every((x, k) => b[o + k] === x);
export const compressionAt = (b: Uint8Array, o = 0): Compression | undefined => COMP_MAGIC.find(([, m]) => at(b, o, m))?.[0];

/** What one block of it has at most. */
const LZ4_BLOCK = 8 << 20;
/** LZ4 legacy frames (the Linux kernel's lz4 format): magic, then blocks of u32 size + LZ4 block (up to 8 MiB out). `most`: as with the other methods (agent/unpack.ts). */
export function lz4Legacy(b: Uint8Array, most = 1024 * 1024 * 1024): Uint8Array {
  // Every block goes right into its place. Each has room for 8 MB, but only what is really in it counts.
  let all = new Uint8Array(2 * LZ4_BLOCK), total = 0;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let o = 4; o + 4 <= b.length;) {
    const n = dv.getUint32(o, true);
    if (n === 0x184c2102) { o += 4; continue; }
    if (n === 0 || o + 4 + n > b.length) break;
    // Twice as much room each time, but never more than the most there can be and one block.
    if (total + LZ4_BLOCK > all.length) { const wider = new Uint8Array(Math.min(2 * all.length, most + LZ4_BLOCK)); wider.set(all.subarray(0, total)); all = wider; }
    total += lz4Block(b.subarray(o + 4, o + 4 + n), LZ4_BLOCK, all.subarray(total, total + LZ4_BLOCK)).length; o += 4 + n;
    if (total > most) throw new Error('LZ4 data is damaged: it has more in it than any kernel');
  }
  return all.slice(0, total);
}

const latin = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
function indexOf(b: Uint8Array, needle: string, from = 0): number {
  const n = [...needle].map((c) => c.charCodeAt(0));
  outer: for (let i = b.indexOf(n[0], from); i >= 0 && i <= b.length - n.length; i = b.indexOf(n[0], i + 1)) { for (let k = 1; k < n.length; k++) if (b[i + k] !== n[k]) continue outer; return i; }
  return -1;
}

/** Parses "Linux version 6.14.0-37-generic (buildd@host) (gcc ..., GNU ld ...) #37~24.04.1-Ubuntu SMP ... Thu Nov 20 ... 2025". */
export function parseBanner(text: string): KernelBanner {
  const t = text.replace(/\n.*$/s, '').trim();
  const version = /^Linux version (\S+)/.exec(t)?.[1] ?? /^(\S+)/.exec(t)?.[1] ?? '';
  let rest = t.replace(/^Linux version \S+\s*/, '').replace(/^\S+\s*/, (m) => (t.startsWith('Linux version') ? m : ''));
  if (!t.startsWith('Linux version')) rest = t.slice(version.length).trim();
  const groups: string[] = [];
  while (rest.startsWith('(')) { let d = 0, k = 0; for (; k < rest.length; k++) { if (rest[k] === '(') d++; else if (rest[k] === ')' && --d === 0) break; } groups.push(rest.slice(1, k)); rest = rest.slice(k + 1).trim(); }
  const builder = groups.find((g) => /^[^\s()]+@[^\s()]+$/.test(g));
  const tool = groups.find((g) => g !== builder);
  let compiler: string | undefined, linker: string | undefined;
  if (tool) { const parts = tool.split(/,\s*(?=(?:GNU ld|LLD|ld\.|GNU gold))/); compiler = parts[0]; linker = parts[1]; }
  const build = /^(#\S+)/.exec(rest)?.[1];
  const date = /((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} +\d+ [\d:]+ \w+ \d{4})/.exec(rest)?.[1];
  return { text: t, version, builder, compiler, linker, build, date };
}

const SECURITY: [string, string, (v: string) => boolean | undefined][] = [
  ['CONFIG_RANDOMIZE_BASE', 'Kernel address randomisation (KASLR)', (v) => v === 'y'],
  ['CONFIG_STACKPROTECTOR_STRONG', 'Stack protector (strong)', (v) => v === 'y'],
  ['CONFIG_STRICT_KERNEL_RWX', 'Kernel code read-only, data not executable', (v) => v === 'y'],
  ['CONFIG_STRICT_MODULE_RWX', 'Module code read-only, data not executable', (v) => v === 'y'],
  ['CONFIG_MODULE_SIG', 'Module signatures checked', (v) => v === 'y'],
  ['CONFIG_MODULE_SIG_FORCE', 'Unsigned modules refused', (v) => v === 'y'],
  ['CONFIG_MODULE_SIG_HASH', 'Module signature hash', () => undefined],
  ['CONFIG_SECURITY_LOCKDOWN_LSM', 'Lockdown available', (v) => v === 'y'],
  ['CONFIG_LOCK_DOWN_KERNEL_FORCE_INTEGRITY', 'Lockdown forced (integrity)', (v) => v === 'y'],
  ['CONFIG_SECURITY_SELINUX', 'SELinux', (v) => v === 'y'],
  ['CONFIG_SECURITY_APPARMOR', 'AppArmor', (v) => v === 'y'],
  ['CONFIG_LSM', 'Security modules order', () => undefined],
  ['CONFIG_INIT_ON_ALLOC_DEFAULT_ON', 'Memory zeroed on allocation', (v) => v === 'y'],
  ['CONFIG_HARDENED_USERCOPY', 'Hardened user copy', (v) => v === 'y'],
  ['CONFIG_FORTIFY_SOURCE', 'FORTIFY_SOURCE', (v) => v === 'y'],
  ['CONFIG_CFI_CLANG', 'Control-flow integrity (Clang CFI)', (v) => v === 'y'],
  ['CONFIG_X86_KERNEL_IBT', 'Indirect branch tracking (IBT)', (v) => v === 'y'],
  ['CONFIG_ARM64_BTI_KERNEL', 'Branch target identification (BTI)', (v) => v === 'y'],
  ['CONFIG_ARM64_PTR_AUTH_KERNEL', 'Pointer authentication (PAC)', (v) => v === 'y'],
  ['CONFIG_DEVMEM', '/dev/mem available', (v) => v !== 'y'],
  ['CONFIG_STRICT_DEVMEM', '/dev/mem restricted', (v) => v === 'y'],
  ['CONFIG_KEXEC_SIG', 'kexec images must be signed', (v) => v === 'y'],
  ['CONFIG_EFI_STUB', 'Bootable directly by UEFI (EFI stub)', () => undefined],
  ['CONFIG_IKCONFIG', 'Config embedded in kernel', () => undefined],
  ['CONFIG_CMDLINE', 'Built-in command line', () => undefined],
];

/** Parses a .config text (from /boot, from the image, or from /proc/config.gz). */
export function parseKernelConfig(text: string, source: string): KernelConfig {
  const options: [string, string][] = []; const counts = { y: 0, m: 0, value: 0, off: 0 };
  let header: string | undefined;
  for (const line of text.split('\n')) {
    let m = /^(CONFIG_\w+)=(.*)$/.exec(line);
    if (m) { const v = m[2].replace(/^"(.*)"$/, '$1'); options.push([m[1], v]); if (v === 'y') counts.y++; else if (v === 'm') counts.m++; else counts.value++; continue; }
    m = /^# (CONFIG_\w+) is not set/.exec(line);
    if (m) { options.push([m[1], 'n']); counts.off++; continue; }
    m = /^# (Linux\/\S+ .* Kernel Configuration)/.exec(line);
    if (m && !header) header = m[1];
  }
  const map = new Map(options);
  const security = SECURITY.filter(([k]) => map.has(k)).map(([k, label, good]) => ({ option: k, label, value: map.get(k)!, good: good(map.get(k)!) }));
  return { source, header, options, counts, security };
}

/** True when the text looks like a kernel .config. */
export const isKernelConfigText = (head: string) => /# Automatically generated file; DO NOT EDIT\.\n# Linux\/\S+ .* Kernel Configuration/.test(head) || (/^CONFIG_\w+=/m.test(head) && /^# CONFIG_\w+ is not set$/m.test(head));

/** Finds the IKCONFIG block ("IKCFG_ST" + gzip + "IKCFG_ED") and returns the gzip bytes. */
export function findIkconfig(b: Uint8Array): Uint8Array | undefined {
  const s = indexOf(b, 'IKCFG_ST');
  if (s < 0) return undefined;
  const e = indexOf(b, 'IKCFG_ED', s + 8);
  if (e < 0) return undefined;
  const g = b.subarray(s + 8, e);
  return g[0] === 0x1f && g[1] === 0x8b ? g : undefined;
}

/** Finds the "Linux version …" banner (the one followed by a newline, as printed at boot). */
export function findBanner(b: Uint8Array): KernelBanner | undefined {
  let first: KernelBanner | undefined;
  for (let i = indexOf(b, 'Linux version '); i >= 0; i = indexOf(b, 'Linux version ', i + 1)) {
    let e = i; while (e < b.length && e - i < 512 && b[e] !== 0 && b[e] !== 10) e++;
    const t = latin(b.subarray(i, e));
    if (/^Linux version \d+\.\d+\S* \(/.test(t)) { const p = parseBanner(t); if (p.date) return p; first ??= p; }
  }
  return first;
}

function arm64Facts(b: Uint8Array): [string, string][] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const textOffset = Number(dv.getBigUint64(8, true)), size = Number(dv.getBigUint64(16, true)), flags = Number(dv.getBigUint64(24, true));
  const f: [string, string][] = [['Text offset', '0x' + textOffset.toString(16)], ['Image size', `${size.toLocaleString()} bytes`], ['Byte order', flags & 1 ? 'big-endian' : 'little-endian'], ['Page size', ['unspecified', '4 KiB', '16 KiB', '64 KiB'][(flags >> 1) & 3]], ['Placement', (flags >> 3) & 1 ? 'anywhere in memory' : 'near the start of RAM']];
  if (b[0] === 0x4d && b[1] === 0x5a) f.push(['UEFI', 'EFI stub: firmware can start it directly']);
  return f;
}

const ELF_MACHINES: Record<number, string> = { 3: 'x86', 62: 'x86-64', 40: 'ARM', 183: 'ARM64', 243: 'RISC-V', 8: 'MIPS', 20: 'PowerPC', 21: 'PowerPC 64', 22: 's390', 258: 'LoongArch' };

/** True when the bytes look like a kernel image this reader understands (cheap header checks only). */
export function isKernelImage(b: Uint8Array): boolean {
  if (b.length > 0x210 && latin(b.subarray(0x202, 0x206)) === 'HdrS') return true;
  if (b.length > 64 && at(b, 0x38, [0x41, 0x52, 0x4d, 0x64])) return true;
  if (b.length > 0x30 && at(b, 0x24, [0x18, 0x28, 0x6f, 0x01])) return true;
  return false;
}

async function unpackAll(b: Uint8Array, method: Compression, unpack: Unpack): Promise<Uint8Array | undefined> {
  if (method === 'lz4') return lz4Legacy(b);
  return unpack(method, b);
}

export async function readKernelImage(b: Uint8Array, unpack: Unpack): Promise<KernelImage> {
  const notes: string[] = [];
  const facts: [string, string][] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let r: KernelImage;
  let inner: Uint8Array | undefined;
  let payload: Uint8Array | undefined;
  let compression: Compression | undefined;
  let payloadOffset: number | undefined;

  if (b.length > 0x260 && latin(b.subarray(0x202, 0x206)) === 'HdrS') {
    const proto = dv.getUint16(0x206, true), setupSects = b[0x1f1] || 4;
    const verPtr = dv.getUint16(0x20e, true);
    let verText = '';
    if (verPtr) { const o = 0x200 + verPtr; let e = o; while (e < b.length && b[e] && e - o < 300) e++; verText = latin(b.subarray(o, e)); }
    const pm = (setupSects + 1) * 512;
    facts.push(['Boot protocol', `${proto >> 8}.${String(proto & 0xff).padStart(2, '0')}`], ['Setup code', `${setupSects} sectors`], ['Version string (header)', verText]);
    const loadflags = b[0x211], xload = proto >= 0x20c ? dv.getUint16(0x236, true) : 0;
    facts.push(['Loads high', loadflags & 1 ? 'yes' : 'no']);
    if (proto >= 0x205) facts.push(['Relocatable', b[0x234] ? 'yes' : 'no'], ['Kernel alignment', '0x' + dv.getUint32(0x230, true).toString(16)]);
    if (proto >= 0x206) facts.push(['Command line max', `${dv.getUint32(0x238, true)} bytes`]);
    if (xload) facts.push(['Extra flags', [xload & 1 && '64-bit entry', xload & 2 && 'can load above 4 GB', xload & 4 && 'EFI handover (32-bit)', xload & 8 && 'EFI handover (64-bit)', xload & 0x10 && 'EFI kexec'].filter(Boolean).join(', ') || 'none']);
    if (b[0] === 0x4d && b[1] === 0x5a) facts.push(['UEFI', 'EFI stub: firmware can start it directly (PE header present)']);
    if (proto >= 0x208) {
      const po = dv.getUint32(0x248, true), pl = dv.getUint32(0x24c, true);
      payloadOffset = pm + po; payload = b.subarray(payloadOffset, payloadOffset + pl);
      compression = compressionAt(payload);
      facts.push(['Kernel size when loaded', `${(dv.getUint32(0x260, true) / 1048576).toFixed(1)} MiB (init_size)`]);
    }
    r = { format: 'x86 bzImage', arch: 'x86', facts, notes };
  } else if (b.length > 64 && at(b, 0x38, [0x41, 0x52, 0x4d, 0x64])) {
    facts.push(...arm64Facts(b));
    r = { format: 'ARM64 Image', arch: 'ARM64', facts, notes };
    inner = b;
  } else if (b.length > 0x30 && at(b, 0x24, [0x18, 0x28, 0x6f, 0x01])) {
    const start = dv.getUint32(0x28, true), end = dv.getUint32(0x2c, true);
    facts.push(['zImage size', `${(end - start).toLocaleString()} bytes`]);
    r = { format: 'ARM zImage', arch: 'ARM (32-bit)', facts, notes };
    for (const [m, magic] of COMP_MAGIC) { const i = b.findIndex((_, k) => k > 0x30 && at(b, k, magic)); if (i > 0) { compression = m; payloadOffset = i; payload = b.subarray(i); break; } }
  } else if (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) {
    const le = b[5] !== 2; const mach = new DataView(b.buffer, b.byteOffset).getUint16(18, le);
    const isKo = new DataView(b.buffer, b.byteOffset).getUint16(16, le) === 1;
    r = { format: isKo ? 'kernel module (ELF relocatable; configs.ko holds the build config)' : 'vmlinux (ELF)', arch: ELF_MACHINES[mach] ?? `ELF machine ${mach}`, facts, notes };
    inner = b;
  } else if (isKernelConfigText(new TextDecoder().decode(b.subarray(0, 4096)))) {
    return { format: 'kernel build config (.config)', facts, notes, config: parseKernelConfig(new TextDecoder().decode(b), '.config text file') };
  } else if (compressionAt(b)) {
    compression = compressionAt(b); payloadOffset = 0; payload = b;
    r = { format: `compressed kernel (${compression})`, facts, notes };
  } else {
    r = { format: 'unknown', facts, notes };
    inner = b;
  }

  if (payload && compression && !inner) {
    try {
      inner = await unpackAll(payload, compression, unpack);
      if (!inner) notes.push(`The kernel is ${compression}-compressed, and ${compression} unpacking is not available here.`);
    } catch (e) { notes.push(`Unpacking the ${compression} kernel failed: ${e instanceof Error ? e.message : String(e)}`); }
    if (inner) {
      if (inner[0] === 0x7f && inner[1] === 0x45) { const le = inner[5] !== 2; const mach = new DataView(inner.buffer, inner.byteOffset).getUint16(18, le); r.arch = ELF_MACHINES[mach] ?? r.arch; facts.push(['Inside', `vmlinux ELF for ${ELF_MACHINES[mach] ?? mach}`]); }
      else if (at(inner, 0x38, [0x41, 0x52, 0x4d, 0x64])) { r.arch = 'ARM64'; if (r.format.startsWith('compressed')) r.format = `ARM64 Image (${compression}-compressed)`; facts.push(['Inside', 'ARM64 Image'], ...arm64Facts(inner)); }
      else if (isKernelConfigText(new TextDecoder().decode(inner.subarray(0, 4096)))) {
        r.format = `kernel build config (${compression}-compressed, like /proc/config.gz)`;
        r.config = parseKernelConfig(new TextDecoder().decode(inner), `${compression}-compressed config file`);
        r.compression = compression; r.unpackedSize = inner.length;
        return r;
      }
    }
  }
  r.compression = compression; r.payloadOffset = payloadOffset; r.payloadSize = payload?.length; r.unpackedSize = inner && inner !== b ? inner.length : undefined;

  const scan = inner ?? b;
  r.banner = findBanner(scan);
  if (!r.banner && inner) notes.push('No "Linux version" banner found inside.');
  if (r.banner && !r.banner.date) { const hv = facts.find(([k]) => k === 'Version string (header)')?.[1]; const d = hv && /((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} +\d+ [\d:]+ \w+(?: \d{4})?)/.exec(hv)?.[1]; if (d) r.banner.date = d + ' (from the boot header)'; }
  const sig = r.banner && /\((Ubuntu|Debian) [^)]* (\d+\.\d+\.\d+)\)\s*$/.exec(r.banner.text);
  if (sig) facts.push(['Upstream kernel', `${sig[2]} (${sig[1]} version signature)`]);
  const ik = findIkconfig(scan) ?? (scan !== b ? findIkconfig(b) : undefined);
  if (ik) {
    try { const t = await unpack('gzip', ik); if (t) r.config = parseKernelConfig(new TextDecoder().decode(t), 'embedded in the kernel (CONFIG_IKCONFIG)'); }
    catch (e) { notes.push(`The embedded config could not be unpacked: ${e instanceof Error ? e.message : String(e)}`); }
  } else if (inner) notes.push('The build configuration is not embedded (CONFIG_IKCONFIG off). Distributions ship it beside the kernel as /boot/config-<version>.');
  return r;
}
