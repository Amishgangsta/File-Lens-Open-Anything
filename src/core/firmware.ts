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
 * Firmware map: a signature scan of a firmware image or flash/disk dump with File Lens's own engine. Every hit is
 * validated (header checksums, sane sizes and fields) before it is reported, and regions are nested by containment.
 * Covers boot containers (uImage, FIT, Android boot/sparse, TRX, TP-Link), file systems (SquashFS, CramFS, JFFS2, UBI,
 * UBIFS, ext2/3/4, FAT, ISO 9660, romfs), partition tables (MBR, GPT), archives (cpio, tar, zip), compression (gzip,
 * xz, zstd, LZMA, bzip2, LZ4), programs (ELF, PE), Linux kernels, device trees, UEFI volumes, Intel flash
 * descriptors, U-Boot environments, PEM certificates/keys and version strings (U-Boot, Linux, BusyBox).
 * Also: entropy per block, and a CPU guess from instruction patterns.
 * Pure: works on the file's bytes.
 */
import { findDtbs, readDeviceTree, type DtNode } from './devicetree';

export type Confidence = 'high' | 'medium' | 'low';
export interface FwRegion {
  offset: number; size?: number; kind: string; label: string; details: [string, string][]; confidence: Confidence;
  arch?: string; parent?: number; depth?: number;
  /** For compressed streams and payloads: the method, for unpacking. */
  compression?: string;
}
export interface ArchGuess { arch: string; score: number; hits: number; evidence: string }
export interface FirmwareMap { size: number; regions: FwRegion[]; entropy: { blockSize: number; values: number[] }; arch: ArchGuess[]; strings: { offset: number; text: string; kind: string }[]; notes: string[] }

// ── helpers ───────────────────────────────────────────────────────────────

let CRC_TABLE: Uint32Array | undefined;
export function crc32(b: Uint8Array, start = 0, end = b.length, seed = 0): number {
  if (!CRC_TABLE) { CRC_TABLE = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; } }
  let c = ~seed >>> 0;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
function findAll(b: Uint8Array, m: number[], step = 1, max = 100000): number[] {
  const out: number[] = [];
  outer: for (let i = b.indexOf(m[0]); i >= 0 && i <= b.length - m.length && out.length < max; i = b.indexOf(m[0], i + 1)) {
    if (step > 1 && i % step) continue;
    for (let k = 1; k < m.length; k++) if (b[i + k] !== m[k]) continue outer;
    out.push(i);
  }
  return out;
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const cstr = (b: Uint8Array, o: number, max: number) => { let e = o; while (e < b.length && e - o < max && b[e]) e++; return new TextDecoder('latin1').decode(b.subarray(o, e)); };
const human = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MiB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} bytes`);
const date = (t: number) => (t > 0 ? new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : 'none');

function entropyOf(b: Uint8Array, s: number, e: number): number {
  const c = new Uint32Array(256); for (let i = s; i < e; i++) c[b[i]]++;
  let h = 0; const n = e - s; for (const x of c) if (x) { const p = x / n; h -= p * Math.log2(p); }
  return h / 8;
}

const UIMAGE_OS: Record<number, string> = { 1: 'OpenBSD', 2: 'NetBSD', 3: 'FreeBSD', 5: 'Linux', 14: 'QNX', 17: 'U-Boot', 20: 'ARM Trusted Firmware', 22: 'OP-TEE', 23: 'OpenRTOS', 26: 'EFI' };
const UIMAGE_ARCH: Record<number, string> = { 1: 'Alpha', 2: 'ARM', 3: 'x86', 4: 'IA-64', 5: 'MIPS', 6: 'MIPS64', 7: 'PowerPC', 8: 's390', 9: 'SuperH', 10: 'SPARC', 11: 'SPARC64', 12: 'M68K', 15: 'MicroBlaze', 16: 'Nios-II', 17: 'Blackfin', 18: 'AVR32', 19: 'ST200', 20: 'Sandbox', 21: 'NDS32', 22: 'OpenRISC', 23: 'ARM64', 24: 'ARC', 25: 'x86-64', 26: 'Xtensa', 27: 'RISC-V' };
const UIMAGE_TYPE: Record<number, string> = { 1: 'standalone program', 2: 'OS kernel', 3: 'RAM disk', 4: 'multi-file image', 5: 'firmware', 6: 'script', 7: 'filesystem', 8: 'flat device tree', 9: 'Kirkwood boot', 10: 'U-Boot environment', 17: 'kernel (no load address)' };
const UIMAGE_COMP = ['none', 'gzip', 'bzip2', 'lzma', 'lzo', 'lz4', 'zstd'];
const SQUASH_COMP = ['?', 'gzip', 'lzma', 'lzo', 'xz', 'lz4', 'zstd'];

// ── signatures ────────────────────────────────────────────────────────────

type Hit = Omit<FwRegion, 'parent' | 'depth'>;
type Sig = (b: Uint8Array, dv: DataView) => Hit[];

const sigs: Sig[] = [];

// uImage (legacy U-Boot image): header CRC must match
sigs.push((b, dv) => findAll(b, [0x27, 0x05, 0x19, 0x56]).flatMap((o) => {
  if (o + 64 > b.length) return [];
  const h = b.slice(o, o + 64); const hcrc = dv.getUint32(o + 4); h[4] = h[5] = h[6] = h[7] = 0;
  if (crc32(h) !== hcrc) return [];
  const size = dv.getUint32(o + 12), os = b[o + 28], arch = b[o + 29], type = b[o + 30], comp = b[o + 31];
  const dcrc = dv.getUint32(o + 24);
  const dataOk = o + 64 + size <= b.length ? crc32(b, o + 64, o + 64 + size) === dcrc : undefined;
  return [{ offset: o, size: 64 + size, kind: 'uimage', label: `U-Boot image: ${cstr(b, o + 32, 32) || '(no name)'}`, confidence: 'high', arch: UIMAGE_ARCH[arch], compression: UIMAGE_COMP[comp],
    details: [['Type', UIMAGE_TYPE[type] ?? String(type)], ['OS', UIMAGE_OS[os] ?? String(os)], ['CPU', UIMAGE_ARCH[arch] ?? String(arch)], ['Compression', UIMAGE_COMP[comp] ?? String(comp)], ['Data size', human(size)], ['Load address', '0x' + dv.getUint32(o + 16).toString(16)], ['Entry point', '0x' + dv.getUint32(o + 20).toString(16)], ['Created', date(dv.getUint32(o + 8))], ['Data CRC', dataOk === undefined ? 'data runs past the end of the file' : dataOk ? 'matches' : 'DOES NOT MATCH']] }];
}));

// Device trees and FIT images (a DTB with /images)
sigs.push((b) => findDtbs(b, 2000).map(({ offset, size }) => {
  try {
    const t = readDeviceTree(b.subarray(offset, offset + size));
    const images = t.root.children.find((c) => c.name === 'images');
    const prop = (n: DtNode, k: string) => n.props.find((p) => p.name === k);
    const text = (n: DtNode, k: string) => { const p = prop(n, k); return p ? new TextDecoder().decode(p.value).replace(/\0+$/, '').replace(/\0/g, ', ') : undefined; };
    const u32p = (n: DtNode, k: string) => { const p = prop(n, k); return p && p.value.length >= 4 ? new DataView(p.value.buffer, p.value.byteOffset).getUint32(0) : undefined; };
    if (!images) {
      const model = text(t.root, 'model');
      return { offset, size, kind: 'dtb', label: `Device tree${model ? `: ${model}` : t.overlay ? ' overlay' : ''}`, confidence: 'high' as Confidence, details: [['Nodes', String(t.nodeCount)], ['Compatible', text(t.root, 'compatible') ?? '']] as [string, string][] };
    }
    let end = size; const details: [string, string][] = [['Description', text(t.root, 'description') ?? ''], ['Images', String(images.children.length)]];
    const ext = (size + 3) & ~3;
    for (const im of images.children) {
      const data = prop(im, 'data');
      const pos = u32p(im, 'data-position'), off = u32p(im, 'data-offset'), len = u32p(im, 'data-size');
      const where = data ? `inside the tree, ${human(data.value.length)}` : pos !== undefined ? `at byte ${offset + pos}, ${human(len ?? 0)}` : off !== undefined ? `at byte ${offset + ext + off}, ${human(len ?? 0)}` : 'no data';
      if (pos !== undefined && len) end = Math.max(end, pos + len); else if (off !== undefined && len) end = Math.max(end, ext + off + len);
      details.push([im.name, `${text(im, 'type') ?? '?'}${text(im, 'arch') ? ` (${text(im, 'arch')})` : ''}${text(im, 'compression') && text(im, 'compression') !== 'none' ? `, ${text(im, 'compression')}` : ''}; ${where}`]);
    }
    const conf = t.root.children.find((c) => c.name === 'configurations');
    if (conf) details.push(['Configurations', conf.children.map((c) => c.name).join(', ') + (text(conf, 'default') ? ` (default ${text(conf, 'default')})` : '')]);
    const FIT_ARCH: Record<string, string> = { arm64: 'ARM64', aarch64: 'ARM64', arm: 'ARM', mips: 'MIPS', mips64: 'MIPS64', x86: 'x86', x86_64: 'x86-64', riscv: 'RISC-V', powerpc: 'PowerPC', ppc: 'PowerPC' };
    const kArch = images.children.map((im) => text(im, 'type') === 'kernel' ? text(im, 'arch') : undefined).find(Boolean);
    return { offset, size: end, kind: 'fit', label: 'FIT image (U-Boot Flattened Image Tree)', confidence: 'high' as Confidence, arch: kArch ? FIT_ARCH[kArch] ?? kArch : undefined, details };
  } catch { return { offset, size, kind: 'dtb', label: 'Device tree (could not be read fully)', confidence: 'medium' as Confidence, details: [] }; }
}));

/** The images inside a FIT (U-Boot Flattened Image Tree) at `offset`: where each one's data is, in file offsets. */
export interface FitImage { name: string; type: string; arch?: string; compression?: string; start: number; size: number }
export function fitImages(b: Uint8Array, offset: number): FitImage[] {
  const total = new DataView(b.buffer, b.byteOffset + offset).getUint32(4);
  const t = readDeviceTree(b.subarray(offset, offset + total));
  const images = t.root.children.find((c) => c.name === 'images'); if (!images) return [];
  const prop = (n: DtNode, k: string) => n.props.find((p) => p.name === k);
  const text = (n: DtNode, k: string) => { const p = prop(n, k); return p ? new TextDecoder().decode(p.value).replace(/\0+$/, '') : undefined; };
  const u32p = (n: DtNode, k: string) => { const p = prop(n, k); return p && p.value.length >= 4 ? new DataView(p.value.buffer, p.value.byteOffset).getUint32(0) : undefined; };
  const ext = (total + 3) & ~3;
  const out: FitImage[] = [];
  for (const im of images.children) {
    const data = prop(im, 'data'); const pos = u32p(im, 'data-position'), off = u32p(im, 'data-offset'), len = u32p(im, 'data-size');
    let start: number | undefined, size = 0;
    if (data) { start = offset + (data.value.byteOffset - b.subarray(offset).byteOffset); size = data.value.length; }
    else if (pos !== undefined && len !== undefined) { start = offset + pos; size = len; }
    else if (off !== undefined && len !== undefined) { start = offset + ext + off; size = len; }
    if (start === undefined || start + size > b.length) continue;
    const c = text(im, 'compression');
    out.push({ name: im.name, type: text(im, 'type') ?? '?', arch: text(im, 'arch'), compression: c && c !== 'none' ? c : undefined, start, size });
  }
  return out;
}

// SquashFS 4.x (and 3.x)
sigs.push((b, dv) => [...findAll(b, ascii('hsqs')).map((o) => [o, true] as const), ...findAll(b, ascii('sqsh')).map((o) => [o, false] as const)].flatMap(([o, le]): Hit[] => {
  if (o + 96 > b.length) return [];
  const major = dv.getUint16(o + 28, le), minor = dv.getUint16(o + 30, le);
  const inodes = dv.getUint32(o + 4, le), time = dv.getUint32(o + 8, le);
  if (major === 4) {
    const bs = dv.getUint32(o + 12, le), comp = dv.getUint16(o + 20, le), blog = dv.getUint16(o + 22, le), used = Number(dv.getBigUint64(o + 40, le));
    if (bs !== 2 ** blog || comp < 1 || comp > 6 || used < 96 || o + used > b.length + 4096 * 16) return [];
    return [{ offset: o, size: used, kind: 'squashfs', label: `SquashFS ${major}.${minor} file system`, confidence: 'high', compression: SQUASH_COMP[comp], details: [['Byte order', le ? 'little-endian' : 'big-endian'], ['Compression', SQUASH_COMP[comp]], ['Files and folders (inodes)', inodes.toLocaleString()], ['Block size', human(bs)], ['Size', human(used)], ['Created', date(time)]] }];
  }
  if (major === 3 && minor <= 1) return [{ offset: o, kind: 'squashfs', label: `SquashFS ${major}.${minor} file system`, confidence: 'medium', details: [['Byte order', le ? 'little-endian' : 'big-endian'], ['Inodes', String(inodes)]] }];
  return [];
}));

// CramFS
sigs.push((b, dv) => findAll(b, [0x45, 0x3d, 0xcd, 0x28]).flatMap((o) => { if (o + 64 > b.length || cstr(b, o + 16, 16) !== 'Compressed ROMFS') return []; const size = dv.getUint32(o + 4, true); return [{ offset: o, size, kind: 'cramfs', label: 'CramFS file system', confidence: 'high', details: [['Name', cstr(b, o + 48, 16)], ['Size', human(size)], ['Files', String(dv.getUint32(o + 40, true))]] }]; }));

// romfs
sigs.push((b, dv) => findAll(b, ascii('-rom1fs-')).map((o) => ({ offset: o, size: dv.getUint32(o + 8), kind: 'romfs', label: 'romfs file system', confidence: 'high' as Confidence, details: [['Name', cstr(b, o + 16, 64)], ['Size', human(dv.getUint32(o + 8))]] as [string, string][] })));

// JFFS2: walk nodes from the first valid one (header CRC checked)
sigs.push((b, dv) => {
  const out: Hit[] = []; let claimedTo = -1;
  for (const [m, le] of [[[0x85, 0x19], true], [[0x19, 0x85], false]] as const) for (const o of findAll(b, [...m], 4, 2000)) {
    if (o < claimedTo) continue;
    const node = (p: number) => { if (p + 12 > b.length) return 0; const mg = dv.getUint16(p, le), ty = dv.getUint16(p + 2, le), len = dv.getUint32(p + 4, le); if (mg !== 0x1985 || ![0xe001, 0xe002, 0x2003, 0x2004, 0x2006, 0xe008, 0xe009, 0x2005].includes(ty) || len < 12) return 0; return crc32(b, p, p + 8) === (dv.getUint32(p + 8, le) ^ 0) || jffsCrc(b, p, p + 8) === dv.getUint32(p + 8, le) ? len : 0; };
    let p = o, nodes = 0, files = 0;
    while (p < b.length) { const l = node(p); if (!l) { const nx = b.subarray(p, Math.min(b.length, p + 0x20000)).findIndex((x, i) => i % 4 === 0 && x === m[0] && b[p + i + 1] === m[1]); if (nx <= 0 || nodes === 0) break; p += nx; continue; } nodes++; if (dv.getUint16(p + 2, le) === 0xe001) files++; p += (l + 3) & ~3; }
    if (nodes >= 2) { out.push({ offset: o, size: p - o, kind: 'jffs2', label: 'JFFS2 file system', confidence: 'high', details: [['Byte order', le ? 'little-endian' : 'big-endian'], ['Nodes', String(nodes)], ['Directory entries', String(files)], ['Size', human(p - o)]] }); claimedTo = p; }
  }
  return out;
});
/** JFFS2 uses crc32 without the final xor and with seed 0 (the kernel's crc32 with ~0 not applied). */
function jffsCrc(b: Uint8Array, s: number, e: number) { return (~crc32(b, s, e, 0xffffffff)) >>> 0; }

// UBI erase-counter headers (counted) and UBIFS superblocks
sigs.push((b, dv) => {
  const ec = findAll(b, ascii('UBI#'), 1, 100000).filter((o) => o + 64 <= b.length && b[o + 4] === 1 && crc32(b, o, o + 60) === dv.getUint32(o + 60));
  if (!ec.length) return [];
  const peb = ec.length > 1 ? ec[1] - ec[0] : 0;
  return [{ offset: ec[0], size: peb ? ec.length * peb : undefined, kind: 'ubi', label: 'UBI flash volume set', confidence: 'high', details: [['Erase blocks', String(ec.length)], ['Erase block size', peb ? human(peb) : '?'], ['VID header at', String(dv.getUint32(ec[0] + 16))], ['Data at', String(dv.getUint32(ec[0] + 20))], ['Image sequence', String(dv.getUint32(ec[0] + 24))]] }];
});
sigs.push((b, dv) => findAll(b, [0x31, 0x18, 0x10, 0x06], 8, 50).filter((o) => o + 24 <= b.length && b[o + 20] === 6).slice(0, 1).map((o) => ({ offset: o, kind: 'ubifs', label: 'UBIFS file system', confidence: 'medium' as Confidence, details: [['First node', 'superblock'], ['Size', human(dv.getUint32(o + 16, true))]] as [string, string][] })));

// ext2/3/4 (superblock at +1024, magic at +1080)
sigs.push((b, dv) => findAll(b, [0x53, 0xef], 1, 50000).flatMap((m) => {
  const o = m - 0x438; if (o < 0 || o % 512 || o + 2048 > b.length) return [];
  const logBs = dv.getUint32(o + 1024 + 24, true), blocks = dv.getUint32(o + 1024 + 4, true), inodes = dv.getUint32(o + 1024 + 0, true);
  const state = dv.getUint16(o + 1024 + 58, true), rev = dv.getUint32(o + 1024 + 76, true);
  if (logBs > 6 || !blocks || !inodes || state > 7 || rev > 1) return [];
  const bs = 1024 << logBs; const compat = dv.getUint32(o + 1024 + 92, true), incompat = dv.getUint32(o + 1024 + 96, true);
  const ver = incompat & 0x40 ? 'ext4' : compat & 4 ? 'ext3' : 'ext2';
  return [{ offset: o, size: blocks * bs, kind: 'ext', label: `${ver} file system`, confidence: 'high', details: [['Volume name', cstr(b, o + 1024 + 120, 16) || '(none)'], ['Size', human(blocks * bs)], ['Block size', human(bs)], ['Inodes', inodes.toLocaleString()], ['Last mounted at', cstr(b, o + 1024 + 136, 64) || '(never)'], ['Last written', date(dv.getUint32(o + 1024 + 48, true))]] }];
}));

// FAT boot sectors, MBR and GPT
sigs.push((b, dv) => {
  const out: Hit[] = [];
  for (let o = 0; o + 512 <= b.length; o += 512) {
    if (b[o + 510] !== 0x55 || b[o + 511] !== 0xaa) continue;
    const fat = cstr(b, o + 0x36, 8).startsWith('FAT') ? cstr(b, o + 0x36, 8) : cstr(b, o + 0x52, 8).startsWith('FAT32') ? 'FAT32' : '';
    const bps = dv.getUint16(o + 11, true);
    if (fat && [512, 1024, 2048, 4096].includes(bps)) {
      const sectors = dv.getUint16(o + 19, true) || dv.getUint32(o + 32, true);
      out.push({ offset: o, size: sectors * bps, kind: 'fat', label: `${fat.trim()} file system`, confidence: 'high', details: [['Label', cstr(b, o + (fat === 'FAT32' ? 0x47 : 0x2b), 11).trim()], ['Size', human(sectors * bps)], ['Made by', cstr(b, o + 3, 8)]] });
      continue;
    }
    if (o !== 0 && o % 0x100000) continue; // partition tables only at the start or on MiB boundaries
    const parts: [string, string][] = [];
    let ok = true;
    for (let k = 0; k < 4; k++) {
      const e = o + 446 + k * 16, st = b[e], ty = b[e + 4], lba = dv.getUint32(e + 8, true), n = dv.getUint32(e + 12, true);
      if (st !== 0 && st !== 0x80) { ok = false; break; }
      if (!ty) continue;
      if (!n || lba === 0) { ok = false; break; }
      parts.push([`Partition ${k + 1}`, `type 0x${ty.toString(16)}${ty === 0xee ? ' (GPT protective)' : ty === 0x0c || ty === 0x0b ? ' (FAT32)' : ty === 0x83 ? ' (Linux)' : ''}, starts at byte ${o + lba * 512}, ${human(n * 512)}${st === 0x80 ? ', bootable' : ''}`]);
    }
    if (ok && parts.length) out.push({ offset: o, size: 512, kind: 'mbr', label: 'MBR partition table', confidence: 'medium', details: parts });
  }
  for (const o of findAll(b, ascii('EFI PART'), 512, 4)) if (crc32(b.slice(o, o + 92).fill(0, 16, 20)) === dv.getUint32(o + 16, true)) out.push({ offset: o - 512 >= 0 ? o : o, size: 92, kind: 'gpt', label: 'GPT partition table', confidence: 'high', details: [['Partition entries', String(dv.getUint32(o + 80, true))], ['Entries at byte', String(Number(dv.getBigUint64(o + 72, true)) * 512)]] });
  return out;
});

// ISO 9660
sigs.push((b, dv) => findAll(b, ascii('CD001'), 1, 20).flatMap((m) => { const o = m - 0x8001; if (o < 0 || b[m - 1] !== 1) return []; const blocks = dv.getUint32(m - 1 + 80, true); return [{ offset: o, size: blocks * 2048, kind: 'iso9660', label: 'ISO 9660 (CD/DVD) file system', confidence: 'high' as Confidence, details: [['Volume', cstr(b, m - 1 + 40, 32).trim()], ['Size', human(blocks * 2048)]] as [string, string][] }]; }));

// cpio (newc) archives: walk to TRAILER!!!
sigs.push((b) => {
  const out: Hit[] = []; let claimed = -1;
  for (const o of [...findAll(b, ascii('070701'), 1, 200000), ...findAll(b, ascii('070702'), 1, 200000)].sort((x, y) => x - y)) {
    if (o < claimed) continue;
    let p = o, n = 0; const hex = (q: number) => parseInt(new TextDecoder().decode(b.subarray(q, q + 8)), 16);
    while (p + 110 <= b.length && (cstr(b, p, 6) === '070701' || cstr(b, p, 6) === '070702')) {
      const fsize = hex(p + 54), nsize = hex(p + 94); if (Number.isNaN(fsize) || Number.isNaN(nsize)) break;
      const name = cstr(b, p + 110, nsize); p = (p + 110 + nsize + 3) & ~3; p = (p + fsize + 3) & ~3; n++;
      if (name === 'TRAILER!!!') { out.push({ offset: o, size: p - o, kind: 'cpio', label: 'cpio archive (initramfs style)', confidence: 'high', details: [['Entries', String(n - 1)], ['Size', human(p - o)]] }); claimed = p; break; }
    }
  }
  return out;
});

// tar (ustar)
sigs.push((b) => findAll(b, ascii('ustar'), 1, 5000).flatMap((m) => {
  const o = m - 257; if (o < 0 || o % 512) return [];
  let p = o, n = 0;
  while (p + 512 <= b.length && cstr(b, p + 257, 5) === 'ustar') { const size = parseInt(cstr(b, p + 124, 12).trim() || '0', 8); p += 512 + Math.ceil(size / 512) * 512; n++; }
  return [{ offset: o, size: p - o + 1024, kind: 'tar', label: 'tar archive', confidence: 'high' as Confidence, details: [['Entries', String(n)]] as [string, string][] }];
}).filter((h, i, all) => !all.slice(0, i).some((x) => h.offset > x.offset && h.offset < x.offset + (x.size ?? 0))));

// zip (local header ... end of central directory)
sigs.push((b, dv) => {
  const out: Hit[] = [];
  for (const e of findAll(b, [0x50, 0x4b, 0x05, 0x06], 1, 200)) {
    if (e + 22 > b.length) continue;
    const cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true), entries = dv.getUint16(e + 10, true);
    const start = e - cdSize - cdOff; if (start < 0 || dv.getUint32(start, true) !== 0x04034b50) continue;
    out.push({ offset: start, size: e + 22 + dv.getUint16(e + 20, true) - start, kind: 'zip', label: 'ZIP archive', confidence: 'high', details: [['Entries', String(entries)]] });
  }
  return out;
});

// compression streams
sigs.push((b) => findAll(b, [0x1f, 0x8b, 0x08], 1, 20000).filter((o) => b[o + 3] < 0x20 && (b[o + 9] <= 13 || b[o + 9] === 255) && (b[o + 8] === 0 || b[o + 8] === 2 || b[o + 8] === 4)).map((o) => {
  const name = b[o + 3] & 8 ? cstr(b, o + 10, 256) : '';
  return { offset: o, kind: 'gzip', label: `gzip data${name ? ` (${name})` : ''}`, confidence: 'medium' as Confidence, compression: 'gzip', details: [['Original name', name || '(none)']] as [string, string][] };
}));
sigs.push((b) => findAll(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00], 1, 20000).filter((o) => o + 12 <= b.length && b[o + 6] === 0 && crc32(b, o + 6, o + 8) === new DataView(b.buffer, b.byteOffset + o + 8, 4).getUint32(0, true)).map((o) => ({ offset: o, kind: 'xz', label: 'xz data', confidence: 'high' as Confidence, compression: 'xz', details: [['Check', ['none', 'CRC32', '?', '?', 'CRC64', '?', '?', '?', '?', '?', 'SHA-256'][b[o + 7]] ?? '?']] as [string, string][] })));
sigs.push((b) => findAll(b, [0x28, 0xb5, 0x2f, 0xfd], 1, 20000).filter((o) => (b[o + 4] & 0x08) === 0).map((o) => ({ offset: o, kind: 'zstd', label: 'Zstandard data', confidence: 'medium' as Confidence, compression: 'zstd', details: [] })));
sigs.push((b) => findAll(b, ascii('BZh'), 1, 20000).filter((o) => b[o + 3] >= 0x31 && b[o + 3] <= 0x39 && b[o + 4] === 0x31 && b[o + 5] === 0x41 && b[o + 6] === 0x59 && b[o + 7] === 0x26 && b[o + 8] === 0x53 && b[o + 9] === 0x59).map((o) => ({ offset: o, kind: 'bzip2', label: 'bzip2 data', confidence: 'high' as Confidence, compression: 'bzip2', details: [['Block size', `${b[o + 3] - 0x30}00 KB`]] as [string, string][] })));
sigs.push((b) => [...findAll(b, [0x04, 0x22, 0x4d, 0x18], 1, 5000), ...findAll(b, [0x02, 0x21, 0x4c, 0x18], 1, 5000)].map((o) => ({ offset: o, kind: 'lz4', label: b[o] === 4 ? 'LZ4 frame' : 'LZ4 (legacy, Linux kernel style)', confidence: 'medium' as Confidence, compression: 'lz4', details: [] })));
// LZMA "alone": properties byte, power-of-two dictionary, plausible size
sigs.push((b, dv) => {
  const out: Hit[] = [];
  for (const props of [0x5d, 0x6d]) for (const o of findAll(b, [props, 0x00], 1, 100000)) {
    if (o + 13 > b.length) continue;
    const dict = dv.getUint32(o + 1, true); if (dict < 0x10000 || dict > 0x10000000 || (dict & (dict - 1))) continue;
    const lo = dv.getUint32(o + 5, true), hi = dv.getUint32(o + 9, true);
    const unknown = lo === 0xffffffff && hi === 0xffffffff;
    if (!unknown && (hi !== 0 || lo < 64 || lo > 0x20000000)) continue;
    out.push({ offset: o, kind: 'lzma', label: 'LZMA data', confidence: unknown ? 'low' : 'medium', compression: 'lzma', details: [['Dictionary', human(dict)], ['Unpacked size', unknown ? 'not stored' : human(lo)]] });
  }
  return out;
});

// programs
const ELF_MACH: Record<number, string> = { 2: 'SPARC', 3: 'x86', 8: 'MIPS', 20: 'PowerPC', 21: 'PowerPC 64', 22: 's390', 40: 'ARM', 42: 'SuperH', 62: 'x86-64', 94: 'Xtensa', 183: 'ARM64', 243: 'RISC-V', 258: 'LoongArch', 83: 'AVR', 105: 'MSP430', 164: 'Hexagon' };
sigs.push((b, dv) => findAll(b, [0x7f, 0x45, 0x4c, 0x46], 1, 5000).flatMap((o) => {
  const cls = b[o + 4], data = b[o + 5]; if ((cls !== 1 && cls !== 2) || (data !== 1 && data !== 2) || b[o + 6] !== 1) return [];
  const le = data === 1, is64 = cls === 2;
  const type = dv.getUint16(o + 16, le), mach = dv.getUint16(o + 18, le); if (type < 1 || type > 4) return [];
  const shoff = is64 ? Number(dv.getBigUint64(o + 40, le)) : dv.getUint32(o + 32, le);
  const shentsize = dv.getUint16(o + (is64 ? 58 : 46), le), shnum = dv.getUint16(o + (is64 ? 60 : 48), le);
  let size = shoff && shnum ? shoff + shentsize * shnum : undefined;
  if (size && o + size > b.length) size = undefined;
  const arch = ELF_MACH[mach] ?? `machine ${mach}`;
  return [{ offset: o, size, kind: 'elf', label: `ELF ${['', 'object', 'program', 'shared library', 'core dump'][type]} (${arch}, ${is64 ? 64 : 32}-bit, ${le ? 'LE' : 'BE'})`, confidence: 'high' as Confidence, arch, details: [['CPU', arch], ['Bits', is64 ? '64' : '32'], ['Byte order', le ? 'little' : 'big']] as [string, string][] }];
}));
sigs.push((b, dv) => findAll(b, [0x4d, 0x5a], 2, 20000).flatMap((o) => {
  if (o + 64 > b.length) return []; const pe = dv.getUint32(o + 60, true); if (pe < 64 || pe > 4096 || o + pe + 24 > b.length || dv.getUint32(o + pe) !== 0x50450000) return [];
  const mach = dv.getUint16(o + pe + 4, true), ns = dv.getUint16(o + pe + 6, true), opt = dv.getUint16(o + pe + 20, true);
  let end = 0; for (let k = 0; k < ns; k++) { const s = o + pe + 24 + opt + k * 40; if (s + 40 > b.length) break; end = Math.max(end, dv.getUint32(s + 20, true) + dv.getUint32(s + 16, true)); }
  const arch = { 0x14c: 'x86', 0x8664: 'x86-64', 0x1c0: 'ARM', 0x1c4: 'ARM Thumb-2', 0xaa64: 'ARM64', 0x5064: 'RISC-V 64', 0xebc: 'EFI byte code' }[mach] ?? `machine 0x${mach.toString(16)}`;
  const sub = dv.getUint16(o + pe + 24 + 68, true);
  const kind = sub >= 10 && sub <= 13 ? 'UEFI program' : 'Windows program';
  return [{ offset: o, size: end || undefined, kind: 'pe', label: `${kind} (PE, ${arch})`, confidence: 'high' as Confidence, arch, details: [['CPU', arch], ['Sections', String(ns)]] as [string, string][] }];
}));

// Linux kernels
sigs.push((b, dv) => [
  ...findAll(b, ascii('HdrS'), 1, 50).filter((m) => m >= 0x202).map((m) => ({ offset: m - 0x202, kind: 'linux', label: 'Linux kernel (x86 bzImage)', confidence: 'high' as Confidence, arch: 'x86', details: [['Boot protocol', `${b[m + 5]}.${String(b[m + 4]).padStart(2, '0')}`]] as [string, string][] })),
  ...findAll(b, [0x41, 0x52, 0x4d, 0x64], 1, 50).filter((m) => m >= 0x38).map((m) => { const o = m - 0x38; const size = Number(dv.getBigUint64(o + 16, true)); return { offset: o, kind: 'linux', label: 'Linux kernel (ARM64 Image)', confidence: 'high' as Confidence, arch: 'ARM64', details: [['Size in memory', human(size)]] as [string, string][] }; }),
  ...findAll(b, [0x18, 0x28, 0x6f, 0x01], 1, 50).filter((m) => m >= 0x24).map((m) => { const o = m - 0x24; const size = dv.getUint32(o + 0x2c, true) - dv.getUint32(o + 0x28, true); return { offset: o, size: size > 0 && o + size <= b.length ? size : undefined, kind: 'linux', label: 'Linux kernel (ARM zImage)', confidence: 'high' as Confidence, arch: 'ARM', details: [['zImage size', human(size)]] as [string, string][] }; }),
]);

// Android boot and sparse images
sigs.push((b, dv) => findAll(b, ascii('ANDROID!'), 1, 10).map((o) => {
  const ver = dv.getUint32(o + 40, true); const page = ver >= 3 ? 4096 : dv.getUint32(o + 36, true);
  const ks = dv.getUint32(o + 8, true), rs = ver >= 3 ? dv.getUint32(o + 12, true) : dv.getUint32(o + 16, true);
  const cmd = cstr(b, o + (ver >= 3 ? 44 : 64), 512);
  return { offset: o, kind: 'android-boot', label: `Android boot image (header v${ver})`, confidence: 'high' as Confidence, details: [['Kernel', human(ks)], ['Ramdisk', human(rs)], ['Page size', String(page)], ['Command line', cmd || '(none)']] as [string, string][] };
}));
sigs.push((b, dv) => findAll(b, [0x3a, 0xff, 0x26, 0xed], 1, 10).filter((o) => dv.getUint16(o + 4, true) === 1).map((o) => ({ offset: o, kind: 'android-sparse', label: 'Android sparse image', confidence: 'high' as Confidence, details: [['Unpacked size', human(dv.getUint32(o + 12, true) * dv.getUint32(o + 16, true))], ['Chunks', String(dv.getUint32(o + 20, true))]] as [string, string][] })));

// TRX (Broadcom routers) and TP-Link firmware headers
sigs.push((b, dv) => findAll(b, ascii('HDR0'), 4, 20).flatMap((o) => { const len = dv.getUint32(o + 4, true); if (len < 28 || o + len > b.length || crc32(b, o + 12, o + len) !== dv.getUint32(o + 8, true)) return []; return [{ offset: o, size: len, kind: 'trx', label: 'TRX firmware (Broadcom)', confidence: 'high' as Confidence, details: [['Size', human(len)], ['Parts at', [0, 1, 2].map((k) => dv.getUint32(o + 16 + k * 4, true)).filter(Boolean).map((x) => String(o + x)).join(', ')]] as [string, string][] }]; }));
sigs.push((b, dv) => findAll(b, ascii('TP-LINK Technologies'), 1, 5).flatMap((m) => {
  const o = m - 4; if (o < 0) return [];
  const ver = dv.getUint32(o); if (ver !== 1 && ver !== 2) return [];
  const kOff = dv.getUint32(o + 0x7c), kLen = dv.getUint32(o + 0x80), rOff = dv.getUint32(o + 0x84), rLen = dv.getUint32(o + 0x88);
  return [{ offset: o, size: 0x200, kind: 'tplink', label: 'TP-Link firmware header', confidence: 'medium' as Confidence, details: [['Vendor', cstr(b, m, 24)], ['Firmware version', cstr(b, o + 0x1c, 36)], ['Hardware id', '0x' + dv.getUint32(o + 0x40).toString(16)], ['Kernel', `at byte ${o + kOff}, ${human(kLen)}`], ['Root file system', `at byte ${o + rOff}, ${human(rLen)}`]] as [string, string][] }];
}));

// TP-Link "safeloader" images: size + MD5, then a text table "fwup-ptn <name> base 0x.. size 0x.." (offsets from 0x1014)
sigs.push((b, dv) => findAll(b, ascii('fwup-ptn '), 1, 4).slice(0, 1).flatMap((m) => {
  const start = m - 0x1014; if (start < 0) return [];
  const table = cstr(b, m, 0x800);
  const parts = [...table.matchAll(/fwup-ptn (\S+) base 0x([0-9a-f]+) size 0x([0-9a-f]+)/g)].map((x) => [x[1], parseInt(x[2], 16), parseInt(x[3], 16)] as const);
  if (!parts.length) return [];
  const details: [string, string][] = [['Size field', `${dv.getUint32(start).toLocaleString()} bytes${dv.getUint32(start) === b.length - start ? ' (matches the file)' : ''}`]];
  for (const [name, base, size] of parts) {
    const at = m + base;
    let extra = '';
    if (name === 'soft-version' && size >= 12) { const txt = cstr(b, at + 8, size - 8); extra = /^soft_ver:/.test(txt) ? ` (version ${txt.slice(9).trim()})` : ` (version ${b[at + 9]}.${b[at + 10]}.${b[at + 11]})`; }
    if (name === 'support-list') extra = `: ${cstr(b, at + 8, Math.min(size, 400)).replace(/\r?\n/g, ' ').replace(/[{}]/g, '').trim().slice(0, 200)}`;
    details.push([name, `at byte ${at}, ${human(size)}${extra}`]);
  }
  const flash = [...cstr(b, findAll(b, ascii('partition '), 1, 1)[0] ?? m, 0x1000).matchAll(/partition (\S+) base 0x([0-9a-f]+) size 0x([0-9a-f]+)/g)].map((x) => `${x[1]} @0x${x[2]} (${human(parseInt(x[3], 16))})`);
  if (flash.length) details.push(['Flash layout', flash.join(', ')]);
  return [{ offset: start, size: m + Math.min(...parts.map(([, base]) => base)) - start, kind: 'tplink', label: 'TP-Link firmware (safeloader)', confidence: 'high' as Confidence, details }];
}));

// UEFI firmware volumes and Intel flash descriptors
sigs.push((b, dv) => findAll(b, ascii('_FVH'), 8, 500).flatMap((m) => { const o = m - 40; if (o < 0) return []; const len = Number(dv.getBigUint64(o + 32, true)); if (!len || o + len > b.length + 1) return []; return [{ offset: o, size: len, kind: 'uefi-fv', label: 'UEFI firmware volume', confidence: 'high' as Confidence, details: [['Size', human(len)]] as [string, string][] }]; }));
sigs.push((b) => findAll(b, [0x5a, 0xa5, 0xf0, 0x0f], 16, 5).filter((o) => o === 16).map(() => ({ offset: 0, size: 4096, kind: 'ifd', label: 'Intel flash descriptor (SPI flash dump)', confidence: 'high' as Confidence, details: [] })));

// PEM blocks
sigs.push((b) => findAll(b, ascii('-----BEGIN '), 1, 500).map((o) => { const kind = cstr(b, o + 11, 40).replace(/-.*$/, ''); const e = findAll(b.subarray(o, o + 65536), ascii('-----END '), 1, 1)[0]; return { offset: o, size: e !== undefined ? e + 14 + kind.length : undefined, kind: 'pem', label: `PEM ${kind.toLowerCase()}`, confidence: 'high' as Confidence, details: [['Kind', kind]] as [string, string][] }; }));

// U-Boot environment (NUL-separated key=value with bootcmd/bootargs), CRC checked when possible
sigs.push((b, dv) => {
  const out: Hit[] = [];
  for (const m of findAll(b, ascii('bootcmd='), 1, 50)) {
    let s = m; while (s > 0 && s > m - 65536 && !(b[s - 1] === 0 && b[s - 2] === 0) && (b[s - 1] === 0 || (b[s - 1] >= 0x20 && b[s - 1] < 0x7f))) s--;
    let e = m; while (e < b.length - 1 && !(b[e] === 0 && b[e + 1] === 0)) e++;
    const vars = new TextDecoder('latin1').decode(b.subarray(s, e)).split('\0').filter((x) => /^[\w.-]+=/.test(x));
    if (vars.length < 3) continue;
    let crcOk = false; for (const hdr of [4, 5]) if (s - hdr >= 0) for (const size of [0x1000, 0x2000, 0x4000, 0x8000, 0x10000, 0x20000]) { const st = s - hdr; if (st + size <= b.length && crc32(b, s, st + size) === dv.getUint32(st, true)) { crcOk = true; out.push({ offset: st, size, kind: 'uboot-env', label: 'U-Boot environment', confidence: 'high', details: [['CRC', 'matches'], ...vars.slice(0, 40).map((v) => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)] as [string, string])] }); break; } if (crcOk) break; }
    if (!crcOk) out.push({ offset: s, size: e - s, kind: 'uboot-env', label: 'U-Boot environment (default, built into U-Boot)', confidence: 'medium', details: vars.slice(0, 40).map((v) => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)] as [string, string]) });
  }
  return out;
});

// ── version strings ───────────────────────────────────────────────────────

function versionStrings(b: Uint8Array): FirmwareMap['strings'] {
  const out: FirmwareMap['strings'] = [];
  const pats: [string, RegExp, string][] = [['U-Boot ', /^U-Boot (SPL )?\d{4}\.\d{2}[^\0\n]{0,80}/, 'U-Boot'], ['Linux version ', /^Linux version \d[^\0\n]{0,200}/, 'Linux'], ['BusyBox v', /^BusyBox v\d[^\0\n]{0,60}/, 'BusyBox'], ['OpenWrt ', /^OpenWrt \d+\.\d+[^\0\n]{0,60}/, 'OpenWrt'], ['Barebox ', /^barebox \d[^\0\n]{0,60}/, 'barebox'], ['CFE version', /^CFE version [^\0\n]{0,60}/, 'Broadcom CFE'], ['OpenSSL ', /^OpenSSL \d\.\d[^\0\n]{0,40}/, 'OpenSSL'], ['dropbear_', /^dropbear_\d{4}\.\d+/, 'Dropbear SSH']];
  for (const [start, re, kind] of pats) for (const o of findAll(b, ascii(start), 1, 20)) { const m = re.exec(cstr(b, o, 300)); if (m && !out.some((x) => x.text === m[0])) out.push({ offset: o, text: m[0].trim(), kind }); }
  return out.sort((x, y) => x.offset - y.offset);
}

// ── CPU guess from instruction patterns ───────────────────────────────────

const ARCH_PATTERNS: [string, number[][], string][] = [
  ['ARM (32-bit, LE)', [[0x1e, 0xff, 0x2f, 0xe1], [0x04, 0xe0, 0x2d, 0xe5], [0x00, 0x48, 0x2d, 0xe9], [0x00, 0x88, 0xbd, 0xe8], [0x10, 0x40, 0x2d, 0xe9]], 'bx lr / push {fp,lr} / pop {fp,pc}'],
  ['ARM Thumb (LE)', [[0x70, 0x47], [0x80, 0xb5], [0x10, 0xb5], [0x10, 0xbd]], 'bx lr / push {r7,lr}'],
  ['ARM64 (LE)', [[0xc0, 0x03, 0x5f, 0xd6], [0xfd, 0x7b, 0xbf, 0xa9], [0xfd, 0x03, 0x00, 0x91], [0x1f, 0x20, 0x03, 0xd5]], 'ret / stp x29,x30 / mov x29,sp / nop'],
  ['MIPS (BE)', [[0x03, 0xe0, 0x00, 0x08], [0x27, 0xbd, 0xff], [0x8f, 0xbf, 0x00], [0xaf, 0xbf, 0x00]], 'jr ra / addiu sp,sp,-n / lw ra / sw ra'],
  ['MIPS (LE)', [[0x08, 0x00, 0xe0, 0x03], [0xff, 0xbd, 0x27], [0x00, 0xbf, 0x8f], [0x00, 0xbf, 0xaf]], 'jr ra / addiu sp,sp,-n / lw ra / sw ra'],
  ['PowerPC (BE)', [[0x4e, 0x80, 0x00, 0x20], [0x7c, 0x08, 0x02, 0xa6], [0x94, 0x21, 0xff], [0x7c, 0x08, 0x03, 0xa6]], 'blr / mflr r0 / stwu r1 / mtlr r0'],
  ['x86 / x86-64', [[0x55, 0x89, 0xe5], [0x55, 0x48, 0x89, 0xe5], [0xc3, 0xcc], [0xf3, 0x0f, 0x1e, 0xfa], [0xc9, 0xc3]], 'push ebp; mov ebp,esp / endbr64 / leave; ret'],
  ['RISC-V (LE)', [[0x67, 0x80, 0x00, 0x00], [0x82, 0x80], [0x13, 0x01, 0x01], [0x23, 0x34, 0x11, 0x00]], 'ret / c.ret / addi sp / sd ra'],
  ['SuperH (LE)', [[0x0b, 0x00, 0x09, 0x00], [0x22, 0x4f], [0x26, 0x4f]], 'rts; nop / sts.l pr'],
  ['Xtensa (LE)', [[0x36, 0x41, 0x00], [0x1d, 0xf0], [0x0d, 0xf0]], 'entry a1 / retw.n / ret.n'],
];
export function guessArch(b: Uint8Array, regions: FwRegion[]): ArchGuess[] {
  // Count only raw code: skip compressed streams and file systems, and blocks that are empty or look compressed.
  const ends = (r: FwRegion) => r.size ? r.offset + r.size : (regions.find((x) => x.offset > r.offset && x.depth === r.depth)?.offset ?? b.length);
  const skip = regions.filter((r) => ['squashfs', 'cramfs', 'jffs2', 'ubi', 'ext', 'fat', 'zip', 'xz', 'zstd', 'bzip2', 'gzip', 'lzma', 'lz4', 'uimage', 'fit'].includes(r.kind) && !(r.kind === 'uimage' && r.compression === 'none')).map((r) => [r.offset, ends(r)] as const);
  // a kernel or program inside a skipped region (e.g. a kernel file inside a FAT partition) is raw code again
  const keep = regions.filter((r) => ['linux', 'elf', 'pe'].includes(r.kind)).map((r) => [r.offset, ends(r)] as const);
  const inRange = (o: number, rs: readonly (readonly [number, number])[]) => rs.some(([s, e]) => o >= s && o < e);
  const BLOCK = 4096, budget = 16 << 20;
  const blocks: number[] = [];
  for (let o = 0; o + BLOCK <= b.length; o += BLOCK) if (!inRange(o, skip) || inRange(o, keep)) blocks.push(o);
  const stride = Math.max(1, Math.ceil((blocks.length * BLOCK) / budget));
  // pattern tables: 4-byte patterns at 4-aligned offsets, 3-byte patterns at any offset
  const p4 = new Map<number, number[]>(), p3 = new Map<number, number[]>();
  ARCH_PATTERNS.forEach(([, pats], ai) => { for (const p of pats) { if (p.length === 4) { const k = ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0; (p4.get(k) ?? p4.set(k, []).get(k)!).push(ai); } else if (p.length === 3) { const k = (p[0] << 16) | (p[1] << 8) | p[2]; (p3.get(k) ?? p3.set(k, []).get(k)!).push(ai); } } });
  const hits = new Array(ARCH_PATTERNS.length).fill(0); let scanned = 0;
  for (let k = 0; k < blocks.length; k += stride) {
    const o = blocks[k];
    let zeros = 0; for (let i = o; i < o + BLOCK; i += 64) if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 0 && b[i + 3] === 0) zeros++;
    if (zeros > 48) continue; // mostly empty
    if (entropyOf(b, o, o + BLOCK) > 0.94) continue; // compressed or encrypted
    scanned += BLOCK;
    for (let i = o; i < o + BLOCK - 3; i++) {
      const w3 = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
      const a3 = p3.get(w3); if (a3) for (const ai of a3) hits[ai]++;
      if ((i & 3) === 0) { const a4 = p4.get(((w3 << 8) | b[i + 3]) >>> 0); if (a4) for (const ai of a4) hits[ai]++; }
    }
  }
  const res: ArchGuess[] = [];
  ARCH_PATTERNS.forEach(([arch, pats, ev], ai) => {
    let expected = 0; for (const p of pats) if (p.length === 4) expected += scanned / 4 / 2 ** 32; else if (p.length === 3) expected += scanned / 2 ** 24;
    if (hits[ai] >= 20 && hits[ai] > 8 * expected) res.push({ arch, hits: hits[ai], score: 0, evidence: ev });
  });
  const total = res.reduce((n, r) => n + r.hits, 0) || 1;
  for (const r of res) r.score = Math.round((r.hits / total) * 100);
  const out = res.sort((x, y) => y.hits - x.hits).filter((r, i, all) => i === 0 || r.hits * 10 >= all[0].hits).slice(0, 3);
  const fromHeaders = new Map<string, number>(); for (const r of regions) if (r.arch) fromHeaders.set(r.arch, (fromHeaders.get(r.arch) ?? 0) + 1);
  for (const [arch, n] of fromHeaders) out.unshift({ arch, hits: n, score: 100, evidence: `stated in ${n} header(s) (ELF, uImage, FIT, PE or kernel)` });
  return out;
}

// ── the scan ──────────────────────────────────────────────────────────────

const OPAQUE = new Set(['squashfs', 'cramfs', 'jffs2', 'ubi', 'xz', 'zstd', 'bzip2', 'gzip', 'lzma', 'lz4', 'zip', 'ext', 'fat', 'iso9660', 'romfs']);

export function scanFirmware(b: Uint8Array, opts: { maxRegions?: number; timing?: [number, number][] } = {}): FirmwareMap {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const notes: string[] = [];
  let hits: Hit[] = [];
  for (const [si, s] of sigs.entries()) { const t0 = Date.now(); try { hits.push(...s(b, dv)); } catch (e) { notes.push(`A signature check failed: ${e instanceof Error ? e.message : String(e)}`); } finally { opts.timing?.push([si, Date.now() - t0]); } }
  hits.sort((x, y) => x.offset - y.offset || (y.size ?? 0) - (x.size ?? 0));
  // drop weak hits inside opaque data (compressed streams and file systems): there they are coincidences
  const known = hits.filter((h) => h.size && OPAQUE.has(h.kind));
  const nextStrong = (o: number) => hits.find((h) => h.offset > o && h.confidence === 'high')?.offset ?? b.length;
  const unknownStreams = hits.filter((h) => !h.size && OPAQUE.has(h.kind) && h.confidence !== 'low').map((h) => [h.offset, nextStrong(h.offset)] as const);
  hits = hits.filter((h) => {
    const inKnown = known.some((k) => k !== h && h.offset > k.offset && h.offset < k.offset + (k.size ?? 0));
    if (inKnown && (h.confidence !== 'high' || OPAQUE.has(h.kind) || h.kind === 'elf' || h.kind === 'pe' || h.kind === 'pem')) return false;
    if (h.confidence !== 'high' && unknownStreams.some(([s, e]) => h.offset > s && h.offset < e)) return false;
    return true;
  });
  // same offset reported twice (e.g. DTB and FIT): keep the first (larger) one
  hits = hits.filter((h, i) => !hits.slice(0, i).some((x) => x.offset === h.offset && x.kind === h.kind));
  if (opts.maxRegions && hits.length > opts.maxRegions) { notes.push(`${hits.length} regions found; the first ${opts.maxRegions} are shown.`); hits = hits.slice(0, opts.maxRegions); }
  // nesting by containment
  const regions: FwRegion[] = hits.map((h) => ({ ...h }));
  regions.forEach((r, i) => {
    for (let j = i - 1; j >= 0; j--) { const p = regions[j]; if (p.size && r.offset >= p.offset && r.offset < p.offset + p.size && (!r.size || r.offset + r.size <= p.offset + p.size + 4096)) { r.parent = j; r.depth = (p.depth ?? 0) + 1; break; } }
    r.depth ??= 0;
  });
  // entropy
  const blockSize = Math.max(1024, 2 ** Math.ceil(Math.log2(Math.max(1, b.length / 400))));
  const values: number[] = []; for (let o = 0; o < b.length; o += blockSize) values.push(+entropyOf(b, o, Math.min(b.length, o + blockSize)).toFixed(3));
  return { size: b.length, regions, entropy: { blockSize, values }, arch: guessArch(b, regions), strings: versionStrings(b), notes };
}
