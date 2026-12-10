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
 * Phase 4: hidden data.
 *  - hidden-data (every file): data appended after the file's real end, files hidden inside it,
 *    a second format in the same file, text carried in pictures, non-standard parts, entropy map.
 *  - ntfs-detail (drive images): alternate data streams, and file times that look changed on purpose
 *    ($STANDARD_INFORMATION vs $FILE_NAME).
 *  - slack-space (drive images, recipe): leftover bytes after the end of each file in its last block.
 * All of them only read.
 */
import { openSync, readSync, closeSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { structureOf, findEmbedded, entropy, zipEnd } from '../core/structure';
import { sniff } from './file-facts';
import { bodyfile, looksLikeDisk, tskMissing, fileSystems } from '../core/tsk';
import { runTool, which } from '../core/tools';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

const MiB = 1048576;
const human = (n: number) => (n >= MiB ? `${(n / MiB).toFixed(1)} MiB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} bytes`);
const COMPRESSED = /ZIP|JPEG|PNG|GIF|gzip|7-Zip|RAR|PDF|WebAssembly/;

function readUpTo(path: string, max: number): Buffer {
  const size = statSync(path).size;
  const n = Math.min(size, max);
  const b = Buffer.alloc(n);
  const fd = openSync(path, 'r');
  try { let got = 0; while (got < n) { const r = readSync(fd, b, got, n - got, got); if (!r) break; got += r; } } finally { closeSync(fd); }
  return b;
}

export const hiddenData: Plugin = {
  id: 'hidden-data',
  name: 'Hidden data in files',
  version: '0.1.0',
  describes: 'Data added after a file\'s real end, files hidden inside other files, files that are two formats at once, text carried inside pictures, non-standard parts, and how random each part of the file looks (packed or encrypted areas).',
  auto: true,
  handles: (t) => (t.ref.size ?? 0) > 0 && !(!tskMissing() && looksLikeDisk(t.head, t.ref.name)),
  async run(t, ctx) {
    const m = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'hidden-data', e);
    const max = Number(ctx.settings.maxBytes ?? 256 * MiB);
    const b = readUpTo(t.casePath, max);
    const size = statSync(t.casePath).size;
    const ev: Evidence[] = [];
    const notes: string[] = [];
    if (size > b.length) ev.push(m({ operation: 'scan-limit', observation: `Only the first ${human(b.length)} of ${human(size)} were checked (raise with --set hidden-data.maxBytes=…)`, source: 'whole file' }));
    const type = sniff(b.subarray(0, 0x8010)) ?? 'unknown type';

    const st = structureOf(b);
    let scanFrom = 1, scanTo = b.length;
    if (st) {
      if (st.texts.length) notes.push(`text inside the ${st.format}`);
      if (st.unusual.length) notes.push('non-standard parts');
      for (const x of st.texts) ev.push(m({ operation: 'embedded-text', observation: `${st.format} carries text: ${x.text}`, source: x.where }));
      for (const x of st.unusual) ev.push(m({ operation: 'unusual-part', observation: `${st.format}: ${x.what}`, source: x.where }));
      if (st.end === undefined) {
        ev.push(m({ operation: 'structure', observation: `${st.format} structure could not be followed to its end (damaged, cut short, or not really ${st.format})`, source: 'whole file' }));
      } else if (st.end < size) {
        const extra = b.subarray(st.end);
        const what = sniff(extra.subarray(0, 0x8010));
        ev.push(m({
          operation: 'appended-data',
          observation: `${human(size - st.end)} after the ${st.format}'s real end${what ? ` — it starts with a ${what}` : ''}${extra.every((x) => x === 0) ? ' (all zero bytes, often padding)' : ''}`,
          source: `bytes ${st.end}..${size - 1}`,
        }));
        notes.push('data after end');
        scanFrom = st.end; scanTo = b.length;
      } else {
        scanFrom = scanTo = 0;                                                    // structure ends exactly at the file end: nothing outside it to scan
      }
      if (st.format !== 'ZIP') {
        const z = zipEnd(b);
        if (z && (st.end === undefined || z.eocd >= st.end)) {
          ev.push(m({ operation: 'polyglot', observation: `Also a ZIP archive: a ZIP directory sits at byte ${z.eocd}, so this ${st.format} opens as an archive too`, source: `byte ${z.eocd}` }));
          notes.push('also a ZIP');
        }
      }
    }
    if (scanTo > scanFrom) {
      const inNormal = (o: number) => st?.normalEmbedded.some(([a, z]) => o >= a && o < z);
      const hits = findEmbedded(b, scanFrom, scanTo, 51).filter((h) => !inNormal(h.offset));
      for (const h of hits.slice(0, 50)) ev.push(m({ operation: 'embedded-file', observation: `A ${h.name} starts inside this file at byte ${h.offset}`, source: `byte ${h.offset}` }));
      if (hits.length > 50) ev.push(m({ operation: 'embedded-file', observation: 'More than 50 embedded starts found; only the first 50 listed', source: 'whole file' }));
      if (hits.length) notes.push(`${hits.length} embedded`);
    }

    // entropy map: 64 KiB blocks (smaller files: 4 KiB)
    const block = b.length >= 4 * MiB ? 65536 : 4096;
    const rows: string[] = ['offset,bits_per_byte'];
    const blocks: number[] = [];
    for (let o = 0; o < b.length; o += block) { const h = entropy(b.subarray(o, o + block)); blocks.push(h); rows.push(`${o},${h.toFixed(3)}`); }
    writeFileSync(join(ctx.workDir, 'entropy.csv'), rows.join('\n'));
    const whole = entropy(b);
    ev.push(m({ operation: 'entropy', observation: `Overall ${whole.toFixed(2)} bits per byte (8 = looks random)${COMPRESSED.test(type) ? '; high values are normal for this compressed type' : ''}. Map saved as entropy.csv`, source: 'whole file', confidence: 'derived' }));
    if (!COMPRESSED.test(type) && b.length >= 2 * block) {
      let run: [number, number] | undefined;
      const regions: [number, number][] = [];
      blocks.forEach((h, i) => {
        if (h >= 7.6) run = run ? [run[0], i] : [i, i];
        else if (run) { regions.push(run); run = undefined; }
      });
      if (run) regions.push(run);
      for (const [a, z] of regions.filter(([a, z]) => (z - a + 1) * block >= Math.min(65536, b.length / 4)).slice(0, 20)) {
        ev.push(m({ operation: 'high-entropy', observation: `Random-looking area of ${human((z - a + 1) * block)} (compressed, encrypted or packed data) inside a ${type}`, source: `bytes ${a * block}..${Math.min(b.length, (z + 1) * block) - 1}`, confidence: 'derived' }));
        notes.push('random-looking area');
      }
    }
    return { evidence: ev, summary: notes.length ? [...new Set(notes)].join(', ') : 'nothing hidden found' };
  },
};

type Times = Record<string, { iso: string; frac: string }>;
function istatTimes(text: string): { si: Times; fn: Times; streams: string[] } {
  const si: Times = {}, fn: Times = {};
  let cur: Times | undefined;
  const streams: string[] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('$STANDARD_INFORMATION')) cur = si;
    else if (line.startsWith('$FILE_NAME')) cur = Object.keys(fn).length ? undefined : fn;   // first $FILE_NAME (long name)
    else if (line.startsWith('Attributes:')) cur = undefined;
    const t = /^(Created|File Modified|MFT Modified|Accessed):\s+(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\.(\d+)/.exec(line);
    if (t && cur && !cur[t[1]]) cur[t[1]] = { iso: `${t[2].replace(' ', 'T')}.${t[3].slice(0, 3)}Z`, frac: t[3] };
    const s = /^Type: \$DATA \(\S+\)\s+Name: (\S+)/.exec(line);
    if (s && s[1] !== 'N/A') streams.push(s[1]);
  }
  return { si, fn, streams };
}

export const ntfsDetail: Plugin = {
  id: 'ntfs-detail',
  name: 'NTFS hidden streams and changed times',
  version: '0.1.0',
  describes: 'On NTFS drives: extra hidden data streams attached to files (alternate data streams; "Zone.Identifier" streams record where a download came from), and file times that look changed on purpose — NTFS keeps two sets of times, and most tools that change times only change one.',
  auto: true,
  handles: (t) => !tskMissing() && looksLikeDisk(t.head, t.ref.name),
  async run(t, ctx) {
    const m = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'ntfs-detail', e);
    const maxFiles = Number(ctx.settings.maxFiles ?? 5000);
    const fs = await fileSystems(t.casePath);
    const ntfs = fs.spots.filter((s) => s.readable && /NTFS/i.test(s.type ?? ''));
    if (!ntfs.length) return { evidence: [], summary: '', skipped: 'no NTFS file system on this drive' };
    const ev: Evidence[] = [];
    let streams = 0, changed = 0, checked = 0;
    for (const s of ntfs) {
      const { entries } = await bodyfile(t.casePath, s.offset);
      const files = entries.filter((e) => !e.system && !e.dir && !/:[^/]*$/.test(e.path));
      for (const e of entries.filter((e) => !e.system && /:[^/]+$/.test(e.path))) {
        const [file, stream] = [e.path.replace(/:[^:/]+$/, ''), e.path.replace(/^.*:/, '')];
        streams++;
        const zone = stream === 'Zone.Identifier';
        let detail = '';
        if (zone && e.size < 4096) {
          const r = await runTool('icat', ['-o', String(s.offset), t.casePath, e.inode]);
          const url = /(?:HostUrl|ReferrerUrl)=(.*)/.exec(r.stdout)?.[1]?.trim();
          const zid = /ZoneId=(\d)/.exec(r.stdout)?.[1];
          detail = ` — downloaded${zid === '3' ? ' from the internet' : zid ? ` (zone ${zid})` : ''}${url ? `, from ${url.slice(0, 200)}` : ''}`;
        }
        ev.push(m({ operation: zone ? 'download-mark' : 'alternate-stream', observation: `${zone ? 'Download mark' : 'Hidden data stream'} "${stream}" on ${file} (${human(e.size)})${detail}`, source: `${s.name}, entry ${e.inode}${e.deleted ? ' (deleted)' : ''}` }));
      }
      for (const e of files.slice(0, maxFiles)) {
        const r = await runTool('istat', ['-z', 'UTC', '-o', String(s.offset), t.casePath, e.inode.replace(/-.*$/, '')]);
        if (r.code !== 0) continue;
        checked++;
        const { si, fn } = istatTimes(r.stdout);
        const why: string[] = [];
        for (const [k, label] of [['Created', 'created'], ['File Modified', 'modified']] as const) {
          if (si[k] && fn[k] && si[k].iso < fn[k].iso) why.push(`${label} time ${si[k].iso} is earlier than the hidden copy ${fn[k].iso}`);
        }
        const roundSi = ['Created', 'File Modified'].filter((k) => si[k] && /^0+$/.test(si[k].frac));
        if (roundSi.length && Object.values(fn).some((x) => !/^0+$/.test(x.frac))) why.push(`${roundSi.map((k) => (k === 'Created' ? 'created' : 'modified')).join(' and ')} time${roundSi.length > 1 ? 's are' : ' is'} exactly on the second (Windows normally records fractions)`);
        if (why.length) {
          changed++;
          ev.push(m({ operation: 'times-changed', observation: `Times on ${e.path} may have been changed on purpose: ${why.join('; ')}`, source: `${s.name}, entry ${e.inode}`, when: si['Created']?.iso, confidence: 'derived' }));
        }
      }
      if (files.length > maxFiles) ev.push(m({ operation: 'scan-limit', observation: `Times checked on the first ${maxFiles} of ${files.length} files (raise with --set ntfs-detail.maxFiles=…)`, source: s.name }));
    }
    ev.unshift(m({ operation: 'ntfs-summary', observation: `${ntfs.length} NTFS file system(s): ${streams} hidden data stream(s), ${changed} of ${checked} files with times that may have been changed`, source: ntfs.map((s) => s.name).join(', ') }));
    return { evidence: ev, summary: `${streams} streams, ${changed} files with changed-looking times` };
  },
};

export const slackSpace: Plugin = {
  id: 'slack-space',
  name: 'Leftover data after file ends (slack)',
  version: '0.1.0',
  describes: 'A file rarely fills its last storage block exactly; the rest of that block can still hold pieces of older, deleted files. This collects that leftover space from every file, saves it in the case, and reports readable text and file starts found in it.',
  auto: false,
  handles: (t) => !tskMissing() && looksLikeDisk(t.head, t.ref.name),
  async run(t, ctx) {
    if (!which('blkls')) return { evidence: [], summary: '', skipped: 'blkls (The Sleuth Kit) not installed' };
    const m = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'slack-space', e);
    const fs = await fileSystems(t.casePath);
    const ev: Evidence[] = [];
    let total = 0;
    for (const [i, s] of fs.spots.entries()) {
      if (!s.readable) continue;
      const out = join(ctx.workDir, `slack-${i + 1}.bin`);
      const r = await runTool('sh', ['-c', 'blkls -s -o "$1" "$2" > "$3"', 'sh', String(s.offset), t.casePath, out], { timeoutMs: 6 * 3600000 });
      if (r.code !== 0) { ev.push(m({ operation: 'slack', observation: `${s.name}: slack could not be read (${r.stderr.trim().slice(0, 150)})`, source: s.name })); continue; }
      const b = readFileSync(out);
      const nonZero = b.reduce((n, x) => n + (x ? 1 : 0), 0);
      total += nonZero;
      const strings = (b.toString('latin1').match(/[\x20-\x7e]{8,}/g) ?? []);
      ev.push(m({ operation: 'slack', observation: `${s.name} (${s.type}): ${human(b.length)} of leftover space, ${human(nonZero)} not empty, ${strings.length} readable text pieces; saved as slack-${i + 1}.bin`, source: s.name }));
      for (const x of strings.slice(0, Number(ctx.settings.samples ?? 20))) ev.push(m({ operation: 'slack-text', observation: `Text in leftover space: "${x.slice(0, 120)}${x.length > 120 ? '…' : ''}"`, source: `${s.name}, slack-${i + 1}.bin` }));
      for (const h of findEmbedded(b, 0, b.length, 20)) ev.push(m({ operation: 'slack-file-start', observation: `Start of a ${h.name} in leftover space`, source: `${s.name}, slack-${i + 1}.bin byte ${h.offset}` }));
    }
    return { evidence: ev, summary: `${human(total)} of non-empty leftover space` };
  },
};
