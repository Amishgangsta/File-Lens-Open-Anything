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
 * ZIP-based packages (APK, AAB, JAR, Python wheel, Office, plain ZIP): lists every stored entry from
 * the central directory, notes the parts that matter for an app review, flags files that should
 * not ship (keys, keystores, .env), and adds entry times to the timeline.
 */
import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { join } from 'node:path';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

export type ZipEntry = { name: string; size: number; compressed: number; method: number; crc: number; dosTime: Date; utcTime?: Date; offset: number };

function readAt(fd: number, pos: number, len: number): Buffer {
  const b = Buffer.alloc(len);
  const got = readSync(fd, b, 0, len, pos);
  return b.subarray(0, got);
}

function dosDate(date: number, time: number): Date {
  // DOS times carry no time zone; read as UTC and say so.
  return new Date(Date.UTC(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2));
}

/** `whole`: the archive's list was read to its end and has as many entries as it says. A list longer than `most` bytes is not read at all. */
export function readZip(path: string, most = Infinity): { entries: ZipEntry[]; whole: boolean; comment: string; zip64: boolean } {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const tailLen = Math.min(size, 65557);
    const tail = readAt(fd, size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('no ZIP end record found');
    let count = tail.readUInt16LE(eocd + 10);
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdOff = tail.readUInt32LE(eocd + 16);
    const comment = tail.subarray(eocd + 22, eocd + 22 + tail.readUInt16LE(eocd + 20)).toString('utf8');
    let zip64 = false;
    if (cdOff === 0xffffffff || count === 0xffff) {
      const loc = eocd - 20;
      if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
        const rec = readAt(fd, Number(tail.readBigUInt64LE(loc + 8)), 56);
        count = Number(rec.readBigUInt64LE(32)); cdSize = Number(rec.readBigUInt64LE(40)); cdOff = Number(rec.readBigUInt64LE(48)); zip64 = true;
      }
    }
    if (cdSize > most) throw new Error(`its list of files takes ${Math.ceil(cdSize / 1e6)} MB, which is too much`);
    const cd = readAt(fd, cdOff, Math.max(0, Math.min(cdSize, size - cdOff)));   // what it says can be wrong: no memory for more than there is
    const entries: ZipEntry[] = [];
    let i = 0;
    while (i + 46 <= cd.length && cd.readUInt32LE(i) === 0x02014b50 && entries.length < count) {
      const nameLen = cd.readUInt16LE(i + 28), extraLen = cd.readUInt16LE(i + 30), comLen = cd.readUInt16LE(i + 32);
      const name = cd.subarray(i + 46, i + 46 + nameLen).toString('utf8');
      const extra = cd.subarray(i + 46 + nameLen, i + 46 + nameLen + extraLen);
      let utcTime: Date | undefined;
      for (let j = 0; j + 4 <= extra.length;) {
        const id = extra.readUInt16LE(j), len = extra.readUInt16LE(j + 2);
        if (id === 0x5455 && len >= 5 && (extra[j + 4] & 1)) utcTime = new Date(extra.readUInt32LE(j + 5) * 1000);
        j += 4 + len;
      }
      entries.push({
        name, method: cd.readUInt16LE(i + 10), crc: cd.readUInt32LE(i + 16), dosTime: dosDate(cd.readUInt16LE(i + 14), cd.readUInt16LE(i + 12)), utcTime,
        compressed: cd.readUInt32LE(i + 20), size: cd.readUInt32LE(i + 24), offset: cd.readUInt32LE(i + 42),
      });
      i += 46 + nameLen + extraLen + comLen;
    }
    return { entries, whole: cd.length === cdSize && i === cdSize && entries.length === count, comment, zip64 };
  } finally { closeSync(fd); }
}

const SHOULD_NOT_SHIP: [RegExp, string][] = [
  [/(^|\/)\.env(\.|$)/i, 'environment file (.env) — often holds keys'],
  [/\.(jks|keystore|p12|pfx)$/i, 'signing keystore'],
  [/\.(pem|key)$/i, 'private key or certificate file'],
  [/(^|\/)local\.properties$/i, 'local build settings (local.properties)'],
  [/(^|\/)id_(rsa|ed25519|ecdsa)$/i, 'SSH private key'],
  [/(^|\/)\.git\//, '.git folder (source history)'],
  [/\.(log|bak|orig|swp)$/i, 'log or backup file'],
];

function kindOf(entries: ZipEntry[]): string {
  const n = new Set(entries.map((e) => e.name));
  if (n.has('AndroidManifest.xml') && [...n].some((x) => /^classes\d*\.dex$/.test(x))) return 'Android app (APK)';
  if (n.has('base/manifest/AndroidManifest.xml')) return 'Android App Bundle (AAB)';
  if ([...n].some((x) => /\.dist-info\/WHEEL$/.test(x))) return 'Python wheel';
  if (n.has('META-INF/MANIFEST.MF') && [...n].some((x) => x.endsWith('.class'))) return 'Java archive (JAR)';
  if (n.has('[Content_Types].xml')) return 'Office document (OOXML)';
  return 'ZIP archive';
}

export const zipEntries: Plugin = {
  id: 'zip-entries',
  name: 'Package contents',
  version: '0.1.0',
  describes: 'What is stored inside a ZIP-based package (Android app, Python wheel, Java archive, Office file): every entry, the parts that matter, files that should not ship, and when each entry was stored.',
  auto: true,
  handles: (t) => t.head.length >= 4 && t.head.readUInt32LE(0) === 0x04034b50,
  async run(t, ctx) {
    const { entries, comment, zip64 } = readZip(t.casePath);
    const mk = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'zip-entries', e);
    const ev: Evidence[] = [];
    const kind = kindOf(entries);
    const total = entries.reduce((s, e) => s + e.size, 0);
    ev.push(mk({ operation: 'package-kind', observation: `${kind}: ${entries.length} entries, ${total} bytes unpacked${zip64 ? ' (ZIP64)' : ''}`, source: 'central directory', confidence: 'derived' }));
    if (comment) ev.push(mk({ operation: 'zip-comment', observation: `Archive comment: ${comment.slice(0, 200)}`, source: 'end of central directory' }));
    writeFileSync(join(ctx.workDir, 'entries.json'), JSON.stringify(entries, null, 1));

    const notable = (re: RegExp, label: string) => {
      const hit = entries.filter((e) => re.test(e.name));
      if (hit.length) ev.push(mk({ operation: 'notable-entries', observation: `${label}: ${hit.length} (${hit.slice(0, 8).map((e) => e.name).join(', ')}${hit.length > 8 ? ', …' : ''})`, source: 'central directory' }));
    };
    notable(/^classes\d*\.dex$/, 'Android code files (DEX)');
    notable(/^lib\/[^/]+\/[^/]+\.so$/, 'Native libraries');
    notable(/^META-INF\/[^/]+\.(RSA|DSA|EC|SF)$/i, 'v1 signature files');
    notable(/\.kotlin_module$|^kotlin\//, 'Kotlin metadata');
    notable(/\.py$/, 'Python source files');
    notable(/\.pyc$/, 'Compiled Python files');
    notable(/\.(js|mjs)$/, 'JavaScript files');
    notable(/^assets\//, 'App assets');

    for (const [re, why] of SHOULD_NOT_SHIP) {
      for (const e of entries.filter((x) => re.test(x.name))) {
        ev.push(mk({ operation: 'should-not-ship', observation: `Packaged file looks like a ${why}: ${e.name} (${e.size} bytes)`, source: `entry at offset ${e.offset}`, confidence: 'derived' }));
      }
    }

    // Timeline: group entries by stored time (packages often store thousands with the same time).
    const groups = new Map<string, { when: Date; names: string[]; utc: boolean }>();
    for (const e of entries) {
      const when = e.utcTime ?? e.dosTime;
      const key = when.toISOString() + (e.utcTime ? 'u' : 'd');
      const g = groups.get(key) ?? { when, names: [], utc: !!e.utcTime };
      g.names.push(e.name); groups.set(key, g);
    }
    const sorted = [...groups.values()].sort((a, b) => a.when.getTime() - b.when.getTime());
    const fixed = sorted.length === 1 && sorted[0].when.getUTCFullYear() <= 1981;
    if (fixed) ev.push(mk({ operation: 'entry-times', observation: 'Every entry has the same placeholder time (1980/1981): the build tool fixed the times, so they say nothing about when it was built', source: 'central directory', confidence: 'derived' }));
    else for (const g of sorted.slice(-50)) {
      ev.push(mk({ operation: 'entry-time', observation: `${g.names.length} entr${g.names.length === 1 ? 'y' : 'ies'} stored (${g.utc ? 'UTC time' : 'ZIP time, no time zone, read as UTC'}): ${g.names.slice(0, 5).join(', ')}${g.names.length > 5 ? ', …' : ''}`, source: 'central directory', when: g.when }));
    }
    return { evidence: ev, summary: `${kind}, ${entries.length} entries` };
  },
};

/** Read one entry's bytes (stored or deflated). Refuses entries over `limit` bytes. */
export function readZipEntry(path: string, entry: ZipEntry, limit = 64 * 1024 * 1024): Buffer {
  if (entry.size > limit) throw new Error(`${entry.name} is ${entry.size} bytes, over the ${limit}-byte limit`);
  const fd = openSync(path, 'r');
  try {
    const lh = readAt(fd, entry.offset, 30);
    if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error(`${entry.name}: no local header at offset ${entry.offset}`);
    const start = entry.offset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
    const data = readAt(fd, start, entry.compressed);
    if (entry.method === 0) return data;
    if (entry.method === 8) return inflateRawSync(data, { maxOutputLength: limit });
    throw new Error(`${entry.name}: compression method ${entry.method} not supported`);
  } finally { closeSync(fd); }
}
