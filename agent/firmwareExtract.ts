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
 * Firmware unpacking: takes every region the firmware map finds out of the image into a new folder, decompresses
 * packed parts (gzip, xz, LZMA, Zstandard, bzip2, LZ4) and scans the result again, so nested parts come out too
 * (e.g. router image → LZMA kernel → initramfs cpio). FIT images give one file per image. SquashFS is unpacked with
 * unsquashfs when it is installed; cpio archives and FAT partitions with File Lens's own readers. Nothing outside the chosen folder is
 * ever written, links are listed instead of created, and nothing from the image is run.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { readFat } from '../src/core/fat';
import { fitImages, scanFirmware, type FwRegion } from '../src/core/firmware';
import { compressionAt, type Compression } from '../src/core/kernelImage';
import { nodeUnpack } from './unpack';

export interface ExtractedPart { path: string; offset: number; size: number; what: string; unpacked?: string; files?: number; note?: string }
export interface FirmwareExtraction { outDir: string; parts: ExtractedPart[]; bytesWritten: number; notes: string[] }

const STREAMS = new Set(['gzip', 'xz', 'lzma', 'zstd', 'bzip2', 'lz4']);
const EXT: Record<string, string> = { gzip: 'gz', xz: 'xz', lzma: 'lzma', zstd: 'zst', bzip2: 'bz2', lz4: 'lz4', squashfs: 'squashfs', cramfs: 'cramfs', jffs2: 'jffs2', ubi: 'ubi', ext: 'ext4', fat: 'fat', iso9660: 'iso', cpio: 'cpio', tar: 'tar', zip: 'zip', elf: 'elf', pe: 'exe', dtb: 'dtb', fit: 'itb', uimage: 'uimage', linux: 'kernel', pem: 'pem', 'uboot-env': 'env', mbr: 'mbr', gpt: 'gpt' };
const LIMIT = 4 * 1024 ** 3;

/** The default folder for an image's parts, next to it: "<name> (parts)", or "(parts 2)" etc. if that exists. */
export function defaultPartsFolder(path: string): string {
  const base = join(dirname(path), `${basename(path)} (parts)`);
  if (!existsSync(base)) return base;
  for (let n = 2; n < 1000; n++) { const p = join(dirname(path), `${basename(path)} (parts ${n})`); if (!existsSync(p)) return p; }
  return base;
}

/** cpio (newc) archive → files under `root`; returns counts. Links are listed in a text file, not created. */
function extractCpio(b: Uint8Array, root: string): { files: number; links: string[] } {
  let p = 0, files = 0; const links: string[] = []; const dec = new TextDecoder('latin1');
  const hex = (q: number) => parseInt(dec.decode(b.subarray(q, q + 8)), 16);
  while (p + 110 <= b.length && /^07070[12]$/.test(dec.decode(b.subarray(p, p + 6)))) {
    const mode = hex(p + 14), fsize = hex(p + 54), nsize = hex(p + 94);
    const name = dec.decode(b.subarray(p + 110, p + 110 + nsize - 1));
    const dataAt = (p + 110 + nsize + 3) & ~3; const data = b.subarray(dataAt, dataAt + fsize); p = (dataAt + fsize + 3) & ~3;
    if (name === 'TRAILER!!!') break;
    const out = safeJoin(root, name); if (!out) continue;
    const type = mode & 0o170000;
    if (type === 0o040000) mkdirSync(out, { recursive: true });
    else if (type === 0o100000) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, data); files++; }
    else if (type === 0o120000) links.push(`${name} -> ${dec.decode(data)}`);
    else links.push(`${name} (${type === 0o020000 ? 'character device' : type === 0o060000 ? 'block device' : type === 0o010000 ? 'pipe' : 'special file'}, not created)`);
  }
  return { files, links };
}
function safeJoin(root: string, rel: string): string | undefined {
  const parts = rel.split('/').filter((x) => x && x !== '.' && x !== '..');
  if (!parts.length) return undefined;
  const o = resolve(root, ...parts); return o.startsWith(resolve(root) + '/') ? o : undefined;
}
function countFiles(dir: string): number {
  try { return Number(execFileSync('find', [dir, '-type', 'f'], { maxBuffer: 1 << 28 }).toString().split('\n').filter(Boolean).length); } catch { return 0; }
}

export async function extractFirmware(path: string, outDir?: string, maxDepth = 3): Promise<FirmwareExtraction> {
  const out = resolve(outDir ?? defaultPartsFolder(path));
  if (existsSync(out)) throw new Error(`The folder already exists: ${out}. Choose a new folder, so nothing is overwritten.`);
  if (!statSync(path).isFile()) throw new Error('Choose a firmware file.');
  mkdirSync(out, { recursive: true });
  const parts: ExtractedPart[] = []; const notes: string[] = []; let bytes = 0;
  const hasUnsquashfs = !spawnSync('unsquashfs', ['-version'], { stdio: 'ignore' }).error;
  if (!hasUnsquashfs) notes.push('unsquashfs is not installed, so SquashFS file systems are saved whole but not opened up.');
  const write = (file: string, data: Uint8Array) => {
    if (bytes + data.length > LIMIT) { notes.push(`Stopped writing: more than ${LIMIT / 1024 ** 3} GiB.`); return false; }
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); bytes += data.length; return true;
  };

  const walk = async (b: Uint8Array, dir: string, depth: number, label: string) => {
    let c = compressionAt(b);
    if (c === 'lzma') c = undefined; // a bare LZMA start is too weak a sign for a whole file
    if (c && depth === 0) { const u = await nodeUnpack(c, b); if (u) { notes.push(`The file is ${c}-compressed; its unpacked image was mapped.`); b = u; } }
    const m = scanFirmware(b, { maxRegions: 3000 });
    const blocks: [number, string[]][] = []; let lines: string[] = [];
    const block = (o: number) => { lines = []; blocks.push([o, lines]); };
    const top = (r: FwRegion) => r.depth ?? 0;
    const endOf = (r: FwRegion, i: number) => {
      if (r.size) return Math.min(b.length, r.offset + r.size);
      const next = m.regions.slice(i + 1).find((x) => top(x) <= top(r) && x.offset > r.offset);
      const parent = r.parent !== undefined ? m.regions[r.parent] : undefined;
      return Math.min(next?.offset ?? b.length, parent?.size ? parent.offset + parent.size : b.length);
    };
    const fitFiles = new Map<number, string>(); // FIT image start → its file (so regions there are not written twice)
    for (const [i, r] of m.regions.entries()) {
      if (top(r) === 0) block(r.offset);
      const end = endOf(r, i); const data = b.subarray(r.offset, end);
      const name = `${r.offset.toString(16).padStart(8, '0')}-${r.kind}`;
      const same = fitFiles.get(r.offset);
      if (same) {
        lines.push(`${'  '.repeat(top(r))}0x${r.offset.toString(16).padStart(8, '0')}  ${String(data.length).padStart(10)}  ${r.label}  =  ${basename(dirname(same))}/${basename(same)}`);
        if (!STREAMS.has(r.kind) && r.kind !== 'squashfs' && r.kind !== 'cpio') continue;
      }
      const file = same ?? join(dir, `${name}.${EXT[r.kind] ?? 'bin'}`);
      let part: ExtractedPart;
      if (same) part = parts.find((x) => x.path === same) ?? { path: same, offset: r.offset, size: data.length, what: r.label };
      else {
        lines.push(`${'  '.repeat(top(r))}0x${r.offset.toString(16).padStart(8, '0')}  ${String(data.length).padStart(10)}  ${r.label}  →  ${basename(file)}`);
        if (!write(file, data)) break;
        part = { path: file, offset: r.offset, size: data.length, what: r.label };
        parts.push(part);
      }
      if (r.kind === 'uimage' && data.length > 64) write(join(dir, `${name}.data`), data.subarray(64));
      if (r.kind === 'fit') {
        try {
          const fdir = join(dir, `${name}.images`);
          for (const im of fitImages(b, r.offset)) {
            const f = join(fdir, `${im.name}.${im.type === 'flat_dt' ? 'dtb' : im.type === 'filesystem' ? 'squashfs' : 'bin'}${im.compression ? '.' + (EXT[im.compression] ?? im.compression) : ''}`);
            const d = b.subarray(im.start, im.start + im.size); write(f, d); fitFiles.set(im.start, f);
            parts.push({ path: f, offset: im.start, size: im.size, what: `FIT ${im.type} "${im.name}"${im.arch ? ` (${im.arch})` : ''}` });
            lines.push(`${'  '.repeat(top(r) + 1)}FIT image ${im.name}: ${im.type}, ${im.size.toLocaleString()} bytes  →  ${basename(fdir)}/${basename(f)}`);
          }
        } catch (e) { notes.push(`FIT at ${r.offset}: ${e instanceof Error ? e.message : String(e)}`); }
      }
      if (STREAMS.has(r.kind) && depth < maxDepth) {
        const u = await nodeUnpack(r.kind as Compression, data);
        if (u && u.length) {
          const uf = join(dir, `${name}.unpacked`); write(uf, u);
          part.unpacked = uf;
          const inner = scanFirmware(u, { maxRegions: 50 });
          if (inner.regions.length) { const sub = join(dir, `${name}.extracted`); mkdirSync(sub, { recursive: true }); await walk(u, sub, depth + 1, `${basename(uf)}`); }
        } else part.note = 'could not be unpacked (damaged, or not really this kind of data)';
      }
      if (r.kind === 'cpio') {
        const root = join(dir, `${name}.root`); mkdirSync(root, { recursive: true });
        const { files, links } = extractCpio(data, root); part.files = files;
        if (links.length) write(join(dir, `${name}.links.txt`), new TextEncoder().encode(links.join('\n') + '\n'));
      }
      if (r.kind === 'fat') {
        try {
          const v = readFat(data); const root = join(dir, `${name}.root`); let n = 0;
          for (const e of v.entries) { const o = safeJoin(root, e.path); if (!o) continue; if (e.dir) mkdirSync(o, { recursive: true }); else if (write(o, v.read(e))) n++; }
          part.files = n;
        } catch (e) { part.note = `FAT could not be read: ${e instanceof Error ? e.message : String(e)}`; }
      }
      if (r.kind === 'squashfs' && hasUnsquashfs) {
        const root = join(dir, `${name}.root`);
        try { execFileSync('unsquashfs', ['-no-progress', '-no-xattrs', '-no-exit-code', '-d', root, file], { stdio: 'ignore', timeout: 600000 }); part.files = countFiles(root); }
        catch (e) { part.note = `unsquashfs failed: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`; }
      }
    }
    // stretches no region covers (padding of one repeated byte is only noted)
    let at = 0; const gaps: [number, number][] = [];
    for (const [i, r] of m.regions.entries()) { if (top(r) !== 0) continue; if (r.offset > at) gaps.push([at, r.offset]); at = Math.max(at, endOf(r, i)); }
    if (at < b.length) gaps.push([at, b.length]);
    for (const [s0, e0] of gaps) {
      const d = b.subarray(s0, e0); if (d.length < 16) continue;
      const fill = d.every((x) => x === d[0]);
      const gf = `${s0.toString(16).padStart(8, '0')}-unknown.bin`;
      block(s0);
      if (fill) { lines.push(`0x${s0.toString(16).padStart(8, '0')}  ${String(d.length).padStart(10)}  (padding: every byte is 0x${d[0].toString(16).padStart(2, '0')})`); continue; }
      lines.push(`0x${s0.toString(16).padStart(8, '0')}  ${String(d.length).padStart(10)}  (not recognised)  →  ${gf}`);
      if (write(join(dir, gf), d)) parts.push({ path: join(dir, gf), offset: s0, size: d.length, what: 'Not recognised' });
    }
    const text = [`Map of ${label} (${b.length.toLocaleString()} bytes)`, '', ...blocks.sort((x, y) => x[0] - y[0]).flatMap(([, l]) => l)];
    writeFileSync(join(dir, 'MAP.txt'), text.join('\n') + '\n');
  };
  await walk(new Uint8Array(readFileSync(path)), out, 0, basename(path));
  return { outDir: out, parts, bytesWritten: bytes, notes };
}
