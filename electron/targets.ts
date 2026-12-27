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
 * Reads what the triage needs from a file, folder or website, in the main process.
 * Files are never loaded whole: File Lens hashes them as a stream and reads only the first
 * 64 KiB and, for ZIP files, the central directory.
 */
import { createHash } from 'crypto';
import { createReadStream, openSync, readSync, closeSync, fstatSync, statSync, readdirSync, readFileSync } from './rawFs';
import { basename, join, relative, sep } from 'path';
import { findZipDirectory, readZipEntryNames } from '../src/core/triage';

export type PathInspection =
  | { kind: 'file'; path: string; name: string; size: number; sha256: string; stamp: string; head: Uint8Array; tail: Uint8Array; zipEntries?: string[] }
  | { kind: 'folder'; path: string; name: string; sha256: string; entries: string[]; truncated: boolean };

const HEAD_BYTES = 64 * 1024;
const MAX_FOLDER_ENTRIES = 5000;
const MAX_FOLDER_DEPTH = 4;

function readRange(path: string, start: number, length: number): Uint8Array {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = readSync(fd, buf, 0, length, start);
    return new Uint8Array(buf.buffer, buf.byteOffset, n);
  } finally {
    closeSync(fd);
  }
}

/** Says which exact file a path holds: another file there, or a change to this one, gives another stamp. */
export const stampOf = (st: { dev: number; ino: number; size: number; mtimeMs: number }) => `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}`;

/** Bytes of a file. With the stamp from opening it: nothing once the path no longer holds that same file. */
export function readOpened(path: string, start: number, length: number, stamp?: string): { size: number; stamp: string; bytes: Uint8Array } | null {
  const fd = openSync(path, 'r');
  try {
    const st = fstatSync(fd); const now = stampOf(st);
    if (stamp !== undefined && now !== stamp) return null;
    const n = Math.max(0, Math.min(length, 256 * 1024 * 1024, st.size - start));
    const buf = Buffer.alloc(n);
    const got = readSync(fd, buf, 0, n, start);
    if (stamp !== undefined && (got !== n || stampOf(fstatSync(fd)) !== stamp)) return null;
    return { size: st.size, stamp: now, bytes: new Uint8Array(buf.buffer, buf.byteOffset, got) };
  } finally { closeSync(fd); }
}

/** A whole file, under the same rule. */
export function readOpenedFile(path: string, stamp?: string): Buffer | null {
  const same = () => stamp === undefined || stampOf(statSync(path)) === stamp;
  if (!same()) return null;
  const buf = readFileSync(path);
  return same() ? buf : null;
}

export function sha256OfFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

export function listZipEntries(path: string, size: number): string[] | undefined {
  const tailLen = Math.min(size, 65_557);
  const dir = findZipDirectory(readRange(path, size - tailLen, tailLen), size);
  if (!dir || dir.size > 64 * 1024 * 1024) return undefined;
  return readZipEntryNames(readRange(path, dir.offset, dir.size));
}

export function listFolder(root: string): { entries: string[]; truncated: boolean } {
  const entries: string[] = [];
  let truncated = false;
  const walk = (dir: string, depth: number) => {
    let names: import('fs').Dirent[];
    try { names = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    names.sort((a, b) => a.name.localeCompare(b.name));
    for (const d of names) {
      if (entries.length >= MAX_FOLDER_ENTRIES) { truncated = true; return; }
      const full = join(dir, d.name);
      const rel = relative(root, full).split(sep).join('/');
      if (d.isDirectory()) {
        entries.push(rel + '/');
        if (depth < MAX_FOLDER_DEPTH && d.name !== 'node_modules' && d.name !== '.git') walk(full, depth + 1);
      } else {
        entries.push(rel);
      }
    }
  };
  walk(root, 1);
  return { entries, truncated };
}

export async function inspectPath(path: string): Promise<PathInspection> {
  const st = statSync(path);
  if (st.isDirectory()) {
    const { entries, truncated } = listFolder(path);
    const sha256 = createHash('sha256').update(entries.join('\n')).digest('hex');
    return { kind: 'folder', path, name: basename(path), sha256, entries, truncated };
  }
  const head = readRange(path, 0, Math.min(HEAD_BYTES, st.size));
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  const sha256 = await sha256OfFile(path); const stamp = stampOf(st);
  return {
    kind: 'file',
    path,
    name: basename(path),
    size: st.size,
    sha256,
    stamp: stampOf(statSync(path)) === stamp ? stamp : 'changed while it was opened',
    head,
    tail: readRange(path, Math.max(0, st.size - 12), Math.min(12, st.size)),
    zipEntries: isZip ? listZipEntries(path, st.size) : undefined,
  };
}

export type UrlInspection = {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  html?: string;
  redirects: string[];
  elapsedMs: number;
  sha256: string;
  bytes: number;
};

/** Normalises what a person typed: adds https:// when no scheme is given; only http(s). */
export function normaliseUrl(input: string): string {
  const raw = input.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  const u = new URL(withScheme);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http and https addresses can be inspected.');
  return u.toString();
}

/** Fetches a page (following up to 10 redirects by hand, so each hop is recorded). */
export async function inspectUrl(input: string, timeoutMs = 20000): Promise<UrlInspection> {
  const requestedUrl = normaliseUrl(input);
  const started = Date.now();
  const redirects: string[] = [];
  let url = requestedUrl;
  for (let hop = 0; hop <= 10; hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) FileLens/0.2', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const next = new URL(res.headers.get('location')!, url).toString();
      redirects.push(`${res.status} ${url}`);
      url = next;
      await res.body?.cancel();
      continue;
    }
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
    const body = new Uint8Array(await res.arrayBuffer());
    const isHtml = (headers['content-type'] ?? '').includes('html');
    return {
      requestedUrl,
      finalUrl: url,
      status: res.status,
      headers,
      html: isHtml ? new TextDecoder().decode(body.subarray(0, 2 * 1024 * 1024)) : undefined,
      redirects,
      elapsedMs: Date.now() - started,
      sha256: createHash('sha256').update(body).digest('hex'),
      bytes: body.length,
    };
  }
  throw new Error('Too many redirects (more than 10).');
}
