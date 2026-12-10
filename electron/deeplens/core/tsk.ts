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
 * The Sleuth Kit helpers (mmls, fsstat, fls): partitions, file-system facts and the full file list
 * with times (bodyfile). Everything here only reads the image.
 */
import { openSync, readSync, closeSync } from 'node:fs';
import { which, runTool } from './tools';

export type Part = { slot: string; start: number; length: number; desc: string; kind: 'partition' | 'unallocated' | 'meta' };
export type Volumes = { scheme: string; sectorSize: number; parts: Part[] } | null;

export function tskMissing(): string | undefined {
  return ['mmls', 'fsstat', 'fls'].find((t) => !which(t));
}

export async function volumes(image: string): Promise<Volumes> {
  const r = await runTool('mmls', ['-B', image], { timeoutMs: 120000 });
  if (r.code !== 0) return null;
  const scheme = r.stdout.split('\n')[0].trim();
  const sectorSize = Number(/Units are in (\d+)-byte sectors/.exec(r.stdout)?.[1] ?? 512);
  const parts: Part[] = [];
  for (const line of r.stdout.split('\n')) {
    const m = /^\d+:\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\S+\s+(.*)$/.exec(line.trim());
    if (!m) continue;
    const kind = m[1] === 'Meta' ? 'meta' : m[1].startsWith('---') ? 'unallocated' : 'partition';
    parts.push({ slot: m[1], start: Number(m[2]), length: Number(m[4]), desc: m[5].trim(), kind });
  }
  return { scheme, sectorSize, parts };
}

export type FsInfo = { ok: boolean; type?: string; label?: string; facts: Record<string, string>; note?: string };

export function peek(image: string, offset: number, len: number): Buffer {
  const fd = openSync(image, 'r');
  try { const b = Buffer.alloc(len); const n = readSync(fd, b, 0, len, offset); return b.subarray(0, n); } finally { closeSync(fd); }
}

export async function fsInfo(image: string, sectorOffset: number, sectorSize = 512): Promise<FsInfo> {
  const boot = peek(image, sectorOffset * sectorSize, 16);
  if (boot.subarray(3, 11).toString('latin1') === '-FVE-FS-') return { ok: false, type: 'BitLocker (encrypted)', facts: {}, note: 'BitLocker-encrypted: contents cannot be read without the recovery key' };
  const r = await runTool('fsstat', ['-o', String(sectorOffset), image], { timeoutMs: 300000 });
  if (r.code !== 0) return { ok: false, facts: {}, note: 'no file system The Sleuth Kit can read here (empty, damaged, encrypted or unsupported)' };
  const facts: Record<string, string> = {};
  for (const line of r.stdout.split('\n').slice(0, 40)) {
    const m = /^([A-Za-z][A-Za-z ()]+?):\s+(.+)$/.exec(line.trim());
    if (m && !(m[1] in facts)) facts[m[1]] = m[2].trim();
  }
  const label = facts['Volume Label (Boot Sector)'] ?? facts['Volume Name'] ?? facts['Volume Label (Root Directory)'];
  return { ok: true, type: facts['File System Type'], label: label?.trim() || undefined, facts };
}

export type BodyEntry = { path: string; inode: string; mode: string; size: number; atime: number; mtime: number; ctime: number; crtime: number; deleted: boolean; system: boolean; dir: boolean };

/** fls -r -m: every name in the file system, including deleted names, with their four times (Unix seconds, 0 = unknown). */
export async function bodyfile(image: string, sectorOffset: number): Promise<{ raw: string; entries: BodyEntry[] }> {
  const r = await runTool('fls', ['-r', '-m', '/', '-o', String(sectorOffset), image], { timeoutMs: 60 * 60000 });
  if (r.code !== 0 && !r.stdout) throw new Error(`fls failed: ${r.stderr.trim().slice(0, 300)}`);
  const seen = new Set<string>();
  const entries: BodyEntry[] = [];
  for (const line of r.stdout.split('\n')) {
    const f = line.split('|');
    if (f.length < 11) continue;
    let path = f[1];
    const deleted = / \(deleted(-realloc)?\)$/.test(path);
    path = path.replace(/ \(deleted(-realloc)?\)$/, '');
    if (/ \(\$FILE_NAME\)$/.test(path)) continue;                    // NTFS second copy of the name's times (read with istat instead)
    const key = deleted ? `del|${f[2]}` : `live|${f[2]}|${path}`;   // FAT lists a deleted file under its long and short name
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      path, inode: f[2], mode: f[3], size: Number(f[6]) || 0,
      atime: Number(f[7]) || 0, mtime: Number(f[8]) || 0, ctime: Number(f[9]) || 0, crtime: Number(f[10]) || 0,
      deleted, system: /^\/\$|\(Volume Label Entry\)/.test(path), dir: f[3].startsWith('d/'),
    });
  }
  return { raw: r.stdout, entries };
}

/** First bytes look like a disk or a file system (MBR/boot sector, GPT, ext, NTFS, exFAT, ISO, HFS+/APFS)? */
export function looksLikeDisk(head: Buffer, name: string): boolean {
  if (/\.(dd|img|raw|bin|001|iso|vhd|dmg)$/i.test(name)) return true;
  if (head.length < 1100) return false;
  const s = (o: number, n: number) => head.subarray(o, o + n).toString('latin1');
  if (s(0, 2) === 'PK' || s(0, 2) === 'MZ' || s(0, 4) === '\x7fELF') return false;
  if (s(512, 8) === 'EFI PART') return true;
  if (head.readUInt16LE(1080) === 0xef53) return true;               // ext2/3/4
  if (['NTFS    ', 'EXFAT   ', '-FVE-FS-'].includes(s(3, 8))) return true;
  if (head[510] === 0x55 && head[511] === 0xaa && (s(54, 3) === 'FAT' || s(82, 3) === 'FAT' || head[446 + 4] !== 0)) return true;
  return false;
}

export const iso = (unix: number) => (unix > 0 ? new Date(unix * 1000).toISOString() : undefined);
export const mib = (sectors: number, size: number) => `${((sectors * size) / 1048576).toFixed(sectors * size < 10 * 1048576 ? 1 : 0)} MiB`;

export type FsSpot = { name: string; offset: number; type?: string; label?: string; readable: boolean; note?: string };

/** Every place in the image that may hold a file system: each partition, or the whole image if it has no partition table. */
export async function fileSystems(image: string): Promise<{ scheme?: string; sectorSize: number; spots: FsSpot[]; unallocated: { start: number; length: number }[] }> {
  const v = await volumes(image);
  const sectorSize = v?.sectorSize ?? 512;
  const parts = v ? v.parts.filter((p) => p.kind === 'partition') : [];
  const targets = parts.length ? parts.map((p, i) => ({ name: `partition ${i + 1}${p.desc ? ` (${p.desc})` : ''}`, offset: p.start })) : [{ name: 'whole image', offset: 0 }];
  const spots: FsSpot[] = [];
  for (const t of targets) {
    const f = await fsInfo(image, t.offset, sectorSize);
    spots.push({ ...t, type: f.type, label: f.label, readable: f.ok, note: f.note });
  }
  const unallocated = v ? v.parts.filter((p) => p.kind === 'unallocated' && p.length * sectorSize >= 1048576).map((p) => ({ start: p.start, length: p.length })) : [];
  return { scheme: v?.scheme, sectorSize, spots, unallocated };
}
