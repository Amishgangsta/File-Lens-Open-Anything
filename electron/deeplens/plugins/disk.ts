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
 * Phase 2/3 plug-ins for drive images: layout, file systems (with deleted names and the timeline),
 * recovery of deleted files, and carving of files from raw space. All of them only read the image.
 */
import { mkdirSync, writeFileSync, existsSync, rmSync, readFileSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { bodyfile, looksLikeDisk, tskMissing, iso, mib, fileSystems, type BodyEntry } from '../core/tsk';
export { fileSystems };
export type { FsSpot } from '../core/tsk';
import { which, runTool } from '../core/tools';
import { listFilesRec } from '../core/tools';
import { makeEvidence, type Evidence, type TargetRef } from '../core/evidence';
import type { Plugin, PluginTarget } from '../core/plugins';

const isDisk = (t: PluginTarget) => !tskMissing() && looksLikeDisk(t.head, t.ref.name);
const mk = (ref: TargetRef, plugin: string) => (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(ref, plugin, e);
const sha256File = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
const human = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MiB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} bytes`);

export const diskLayout: Plugin = {
  id: 'disk-layout',
  name: 'Drive layout',
  version: '0.1.0',
  describes: 'How the drive is divided: its partition table, each partition with its file system and name, encrypted parts, and unused space between partitions.',
  auto: true,
  handles: isDisk,
  async run(t) {
    const m = mk(t.ref, 'disk-layout');
    const fs = await fileSystems(t.casePath);
    const ev: Evidence[] = [];
    ev.push(m({ operation: 'partition-table', observation: fs.scheme ? `Partition table: ${fs.scheme}, ${fs.spots.length} partition(s), ${fs.sectorSize}-byte sectors` : 'No partition table: the image holds a single file system (or none)', source: 'start of image' }));
    for (const s of fs.spots) {
      ev.push(m({
        operation: s.readable ? 'file-system' : 'unreadable-area',
        observation: `${s.name} at sector ${s.offset}: ${s.readable ? `${s.type ?? 'file system'}${s.label ? `, named "${s.label}"` : ''}` : s.note}`,
        source: `sector ${s.offset}`,
      }));
    }
    for (const u of fs.unallocated) ev.push(m({ operation: 'unallocated', observation: `Unused space outside partitions: ${mib(u.length, fs.sectorSize)} at sector ${u.start} (may still hold old data; carving searches it)`, source: `sectors ${u.start}..${u.start + u.length - 1}` }));
    return { evidence: ev, summary: `${fs.spots.length} area(s): ${fs.spots.map((s) => s.type ?? 'unreadable').join(', ')}` };
  },
};

export const fileSystem: Plugin = {
  id: 'file-system',
  name: 'Files on the drive',
  version: '0.1.0',
  describes: 'Every file and folder the file systems still know about, including deleted ones whose names remain, with their times. Deleted files are listed one by one; the most recent changes go on the timeline; the full list is saved in the case.',
  auto: true,
  handles: isDisk,
  async run(t, ctx) {
    const m = mk(t.ref, 'file-system');
    const maxDeleted = Number(ctx.settings.maxDeleted ?? 500), recent = Number(ctx.settings.recent ?? 40);
    const fs = await fileSystems(t.casePath);
    const ev: Evidence[] = [];
    let total = 0, deletedTotal = 0;
    for (const [i, s] of fs.spots.entries()) {
      if (!s.readable) continue;
      const { raw, entries } = await bodyfile(t.casePath, s.offset);
      writeFileSync(join(ctx.workDir, `bodyfile-${i + 1}.txt`), raw);
      const real = entries.filter((e) => !e.system);
      const files = real.filter((e) => !e.dir && !e.deleted), dirs = real.filter((e) => e.dir && !e.deleted), del = real.filter((e) => e.deleted);
      total += real.length; deletedTotal += del.length;
      const csv = ['time_utc,kind,path,size,deleted', ...real.flatMap((e) => ([['mtime', e.mtime], ['atime', e.atime], ['ctime', e.ctime], ['crtime', e.crtime]] as const).filter(([, v]) => v > 0).map(([k, v]) => `${iso(v)},${k},"${e.path.replace(/"/g, '""')}",${e.size},${e.deleted}`))].sort();
      writeFileSync(join(ctx.workDir, `timeline-${i + 1}.csv`), csv.join('\n'));
      ev.push(m({ operation: 'file-count', observation: `${s.name} (${s.type}): ${files.length} files, ${dirs.length} folders, ${del.length} deleted names still listed`, source: `${s.name}, sector ${s.offset}` }));
      const times = (e: BodyEntry) => [['modified', e.mtime], ['created', e.crtime], ['accessed', e.atime], ['changed', e.ctime]].filter(([, v]) => (v as number) > 0).map(([k, v]) => `${k} ${iso(v as number)}`).join(', ');
      for (const e of del.slice(0, maxDeleted)) {
        ev.push(m({ operation: 'deleted-file', observation: `Deleted ${e.dir ? 'folder' : 'file'}: ${e.path} (${human(e.size)})${times(e) ? ` — ${times(e)}` : ''}${/FAT/i.test(s.type ?? '') && /\/_[^/]*$/.test(e.path) ? ' (FAT replaces the first letter of a deleted name with _)' : ''}`, source: `${s.name}, entry ${e.inode}`, when: iso(e.mtime || e.crtime) }));
      }
      if (del.length > maxDeleted) ev.push(m({ operation: 'deleted-file', observation: `${del.length - maxDeleted} more deleted names not listed here (see timeline-${i + 1}.csv in the case)`, source: s.name }));
      const latest = files.filter((e) => e.mtime > 0).sort((a, b) => b.mtime - a.mtime).slice(0, recent);
      for (const e of latest) ev.push(m({ operation: 'file-modified', observation: `Modified: ${e.path} (${human(e.size)})`, source: `${s.name}, entry ${e.inode}`, when: iso(e.mtime) }));
    }
    if (!fs.spots.some((s) => s.readable)) return { evidence: ev, summary: 'no readable file system', skipped: 'no file system The Sleuth Kit can read (carving can still search the raw data)' };
    return { evidence: ev, summary: `${total} names, ${deletedTotal} deleted` };
  },
};

export const recoverDeleted: Plugin = {
  id: 'recover-deleted',
  name: 'Recovered deleted files',
  version: '0.1.0',
  describes: 'Deleted files brought back through the file system (works when the file system still knows where the data was). Each recovered file is fingerprinted and saved in the case; the drive image is not changed.',
  auto: false,
  handles: isDisk,
  async run(t, ctx) {
    if (!which('tsk_recover')) return { evidence: [], summary: '', skipped: 'tsk_recover not installed' };
    const m = mk(t.ref, 'recover-deleted');
    const max = Number(ctx.settings.maxListed ?? 500);
    const fs = await fileSystems(t.casePath);
    const ev: Evidence[] = [];
    let n = 0;
    for (const [i, s] of fs.spots.entries()) {
      if (!s.readable) continue;
      const out = join(ctx.workDir, `partition-${i + 1}`);
      rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
      await runTool('tsk_recover', ['-o', String(s.offset), t.casePath, out], { timeoutMs: 6 * 60 * 60000 });
      const got = listFilesRec(out);
      n += got.length;
      for (const f of got.slice(0, max)) {
        const size = statSync(f).size;
        ev.push(m({ operation: 'recovered-file', observation: `Recovered ${relative(out, f)} from ${s.name} (${human(size)}), SHA-256 ${sha256File(f)}`, source: `saved as ${relative(ctx.workDir, f)}`, confidence: 'derived' }));
      }
      if (got.length > max) ev.push(m({ operation: 'recovered-file', observation: `${got.length - max} more recovered files saved in the case but not listed`, source: out }));
    }
    return { evidence: ev, summary: `${n} deleted files recovered` };
  },
};

export const carveFiles: Plugin = {
  id: 'carve',
  name: 'Files carved from raw data',
  version: '0.1.0',
  describes: 'Files found by their content in the raw data (PhotoRec), even where no file system remembers them — after a format, an erase or a damaged table. Names and folders are lost; each file is named by where it was found and fingerprinted.',
  auto: false,
  handles: (t) => (t.ref.size ?? 0) > 0,
  async run(t, ctx) {
    if (!which('photorec')) return { evidence: [], summary: '', skipped: 'PhotoRec not installed (package testdisk)' };
    const m = mk(t.ref, 'carve');
    const max = Number(ctx.settings.maxListed ?? 300);
    const base = join(ctx.workDir, 'recup');
    for (let k = 1; existsSync(`${base}.${k}`); k++) rmSync(`${base}.${k}`, { recursive: true, force: true });
    const opts = typeof ctx.settings.types === 'string'
      ? `fileopt,everything,disable,${String(ctx.settings.types).split(',').map((x) => `${x.trim()},enable`).join(',')},search`
      : 'fileopt,everything,enable,search';
    const r = await runTool('photorec', ['/log', '/d', base, '/cmd', t.casePath, `partition_none,options,keep_corrupted_file_no,${opts}`], { cwd: ctx.workDir, timeoutMs: Number(ctx.settings.timeoutMs ?? 12 * 60 * 60000) });
    const files = listFilesRec(ctx.workDir).filter((f) => f.startsWith(base + '.') && !f.endsWith('report.xml'));
    if (r.code !== 0 && !files.length) throw new Error(`PhotoRec failed (exit ${r.code})`);
    const byType = new Map<string, number>();
    for (const f of files) { const x = extname(f).slice(1).toLowerCase() || '(none)'; byType.set(x, (byType.get(x) ?? 0) + 1); }
    const ev: Evidence[] = [m({ operation: 'carve-summary', observation: `Carved ${files.length} files: ${[...byType].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}`, source: 'whole image, PhotoRec', confidence: 'derived' })];
    for (const f of files.slice(0, max)) {
      const sector = /f(\d+)/.exec(f)?.[1];
      ev.push(m({ operation: 'carved-file', observation: `Carved ${extname(f).slice(1)} file, ${human(statSync(f).size)}, SHA-256 ${sha256File(f)}`, source: `${sector ? `found at sector ${Number(sector)}, ` : ''}saved as ${relative(ctx.workDir, f)}`, confidence: 'derived' }));
    }
    if (files.length > max) ev.push(m({ operation: 'carved-file', observation: `${files.length - max} more carved files saved in the case but not listed`, source: base }));
    return { evidence: ev, summary: `${files.length} files carved` };
  },
};
