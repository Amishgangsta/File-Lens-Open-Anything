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
 * Unpack a target once per case so several plug-ins can look at the same files:
 * a drive image → every file of its file systems (tsk_recover -a); an archive or installer → 7-Zip;
 * archives found inside are opened too (up to 3 levels), each into "<name>.unpacked/".
 * A plain file is returned as itself. Only the case's copy is read.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { runTool, which, listFilesRec } from './tools';
import { looksLikeDisk, tskMissing, fileSystems } from './tsk';
import type { PluginTarget } from './plugins';

export const ARCHIVE_NAME = /\.(zip|pima|7z|rar|cab|msi|msp|iso|tar|gz|tgz|xz|bz2|zxp|appx|msix|nupkg)$/i;
// eslint-disable-next-line no-control-regex
const ARCHIVE_MAGIC = (h: Buffer) => /^(PK\x03\x04|7z\xbc\xaf|Rar!|MSCF|\xd0\xcf\x11\xe0)/.test(h.subarray(0, 4).toString('latin1'));

function head(p: string, n = 4096): Buffer {
  const b = Buffer.alloc(n); const fd = openSync(p, 'r');
  try { const r = readSync(fd, b, 0, n, 0); return b.subarray(0, r); } finally { closeSync(fd); }
}

/** 7-Zip's name for the archive type, or undefined if it is not an archive (a plain program counts as not one). */
export async function archiveType(p: string): Promise<string | undefined> {
  if (!which('7z')) return undefined;
  const r = await runTool('7z', ['l', '-slt', '-bd', p], { timeoutMs: 60000 });
  const types = [...r.stdout.matchAll(/^Type = (\S+)/gm)].map((m) => m[1]);
  const t = types.find((x) => x !== 'PE' && x !== 'TE');
  return r.code <= 1 ? t : undefined;
}

export type Unpacked = { root: string; files: string[]; notes: string[]; single: boolean };

/** `caseWorkDir` is a plug-in's work folder (work/<sha>/<plugin>); the unpacked tree is shared next to it. */
export async function unpackTarget(t: PluginTarget, caseWorkDir: string, opts: { depth?: number } = {}): Promise<Unpacked> {
  const name = t.ref.name;
  const isDisk = !tskMissing() && looksLikeDisk(t.head, name);
  const isArchive = ARCHIVE_NAME.test(name) || ARCHIVE_MAGIC(t.head) || (/\.exe$/i.test(name) && (await archiveType(t.casePath)) !== undefined);
  if (!isDisk && !isArchive) return { root: dirname(t.casePath), files: [t.casePath], notes: [], single: true };
  const root = join(dirname(caseWorkDir), '_unpacked');
  const done = join(root, '.done.json');
  if (existsSync(done)) { const d = JSON.parse(readFileSync(done, 'utf8')); return { root, files: listFilesRec(root).filter((f) => f !== done), notes: d.notes, single: false }; }
  mkdirSync(root, { recursive: true });
  const notes: string[] = [];
  if (isDisk) {
    const fs = await fileSystems(t.casePath);
    for (const [i, s] of fs.spots.entries()) {
      if (!s.readable) continue;
      const r = await runTool('tsk_recover', ['-a', '-o', String(s.offset), t.casePath, join(root, `partition-${i + 1}`)], { timeoutMs: 6 * 3600000 });
      notes.push(`partition ${i + 1} (${s.type}): every file copied out with tsk_recover${r.code ? ` (exit ${r.code}; some files may be missing)` : ''}`);
    }
  } else {
    if (!which('7z')) throw new Error('7z not installed (sudo apt install 7zip)');
    const r = await runTool('7z', ['x', '-y', '-bd', `-o${join(root, 'top')}`, t.casePath], { timeoutMs: 3 * 3600000 });
    if (r.code > 1) { notes.push(`7-Zip could not unpack ${name}`); writeFileSync(done, JSON.stringify({ notes })); return { root, files: [t.casePath], notes, single: true }; }
    notes.push(`${name} unpacked with 7-Zip${r.code === 1 ? ' (with warnings)' : ''}`);
  }
  // archives inside archives
  const maxDepth = opts.depth ?? 3;
  let level = listFilesRec(root);
  for (let d = 1; d <= maxDepth && which('7z'); d++) {
    const next: string[] = [];
    for (const f of level) {
      try {
        if (statSync(f).size < 22) continue;
        if (!(ARCHIVE_NAME.test(f) || ARCHIVE_MAGIC(head(f, 8)))) continue;
        const out = f + '.unpacked';
        const r = await runTool('7z', ['x', '-y', '-bd', `-o${out}`, f], { timeoutMs: 3600000 });
        if (r.code > 1) { notes.push(`could not unpack ${f.slice(root.length + 1)} (damaged or not an archive)`); continue; }
        next.push(...listFilesRec(out));
      } catch { /* unreadable: skip */ }
    }
    if (!next.length) break;
    notes.push(`level ${d + 1}: ${next.length} files from archives inside`);
    level = next;
  }
  writeFileSync(done, JSON.stringify({ notes }));
  return { root, files: listFilesRec(root).filter((f) => f !== done), notes, single: false };
}

export const isPeFile = (p: string) => { try { const h = head(p, 4096); if (h.length < 64 || h[0] !== 0x4d || h[1] !== 0x5a) return false; const pe = h.readUInt32LE(60); return pe + 4 <= h.length && h.readUInt32BE(pe) === 0x50450000; } catch { return false; } };
