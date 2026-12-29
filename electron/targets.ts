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
import { pipeline } from 'stream/promises';
import { createReadStream, createWriteStream, openSync, readSync, closeSync, fstatSync, linkSync, mkdirSync, rmSync, statfsSync, statSync, symlinkSync, readdirSync, readFileSync } from './rawFs';
import { basename, dirname, join, relative, resolve, sep } from 'path';
import { findZipDirectory, fromOutside, identifyFile, readZipEntryNames, type Triage } from '../src/core/triage';

type InspectedFile = { kind: 'file'; path: string; name: string; size: number; sha256: string; stamp: string };
type InspectedFolder = { kind: 'folder'; path: string; name: string; sha256: string; entries: string[]; truncated: boolean; clean?: boolean };
export type PathInspection = (InspectedFile & { head: Uint8Array; tail: Uint8Array; zipEntries?: string[] }) | InspectedFolder;
/** Clean room: what the file is, worked out here. Its bytes stay in this module, and an archive's list isn't read. */
export type OutsideInspection = (InspectedFile & { outside: Triage }) | InspectedFolder;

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

/**
 * Says which exact file a path holds: another file there, or a change to this one, gives another stamp. A program can set the date of a file back
 * after it has written to it, but not the time of that (ctime).
 */
export const stampOf = (st: { dev: number; ino: number; size: number; mtimeMs: number; ctimeMs: number }) => `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;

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

export const CHANGED = 'The program was changed or replaced meanwhile, so nothing was kept. Open it again and ask once more.';
/** What another program looks for beside a file: debug information, by the names it has there. */
const BESIDE = /\.(pdb|pd_|pdb\.xml|debug|dbg|dsym)$/i;
/**
 * A copy of the file with this fingerprint, for a program that reads files by itself. Only File Lens knows it, so it is still the same when that
 * program is done, whatever happens to the original. `folder` must be a new one: the caller removes it.
 */
export async function ownCopy(path: string, sha256: string, folder: string, beside = false): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const from = resolve(path), copy = join(folder, basename(from)), hash = createHash('sha256'), { size } = statSync(from), { bavail, bsize } = statfsSync(folder);
  const mb = (n: number) => `${Math.ceil(n / 1e6).toLocaleString('en')} MB`, room = bavail * bsize;
  if (room < size + 100e6) throw new Error(`There is not enough free space for a copy of ${basename(from)} in ${folder}: it needs ${mb(size + 100e6)}, and ${mb(room)} is free.`);
  try {
    // The fingerprint is taken from the same bytes that are written.
    await pipeline(createReadStream(from), async function* (bytes: AsyncIterable<Buffer>) { for await (const c of bytes) { hash.update(c); yield c; } }, createWriteStream(copy, { flags: 'wx' }));
    if (hash.digest('hex') !== sha256) throw new Error(CHANGED);
  } catch (err) { rmSync(copy, { force: true }); throw err; }
  if (beside) for (const n of besideIt(from)) await putBeside(join(dirname(from), n), join(folder, n));
  return copy;
}
function besideIt(file: string): string[] {
  const own = basename(file), stem = own.replace(/\.[^.]*$/, ''); let all: string[] = []; try { all = readdirSync(dirname(file)); } catch { /* a folder that can't be listed */ }
  // The program's own come first; a folder of thousands isn't gone through.
  return all.filter((n) => BESIDE.test(n) && n !== own).sort((a, b) => Number(b.startsWith(stem)) - Number(a.startsWith(stem))).slice(0, 200);
}
/** Without it there is only less to say about the program, so what doesn't work is left out. */
async function putBeside(there: string, here: string): Promise<void> {
  const byName = () => symlinkSync(there, here), same = () => linkSync(there, here), copy = async () => {
    const { size } = statSync(there), { bavail, bsize } = statfsSync(dirname(here));
    if (size < 1e9 && bavail * bsize > size + 1e9) await pipeline(createReadStream(there), createWriteStream(here, { flags: 'wx' }));
  };
  // Ghidra takes a link for a .pdb. For the others it wants a real file.
  for (const go of /\.(debug|dbg)$/i.test(there) ? [same, copy] : [byName, same, copy]) try { await go(); return; } catch { rmSync(here, { force: true, recursive: true }); }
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

export function inspectPath(path: string): Promise<PathInspection>;
export function inspectPath(path: string, clean: boolean): Promise<PathInspection | OutsideInspection>;
export async function inspectPath(path: string, clean = false): Promise<PathInspection | OutsideInspection> {
  const st = statSync(path);
  if (st.isDirectory()) {
    const { entries, truncated } = listFolder(path);
    const sha256 = createHash('sha256').update(entries.join('\n')).digest('hex');
    return { kind: 'folder', path, name: basename(path), sha256, entries, truncated, ...(clean ? { clean } : {}) };
  }
  const head = readRange(path, 0, Math.min(HEAD_BYTES, st.size));
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  const sha256 = await sha256OfFile(path); const stamp = stampOf(st);
  const tail = readRange(path, Math.max(0, st.size - 12), Math.min(12, st.size));
  const file = { kind: 'file' as const, path, name: basename(path), size: st.size, sha256, stamp: stampOf(statSync(path)) === stamp ? stamp : 'changed while it was opened' };
  if (clean) return { ...file, outside: fromOutside(identifyFile({ name: file.name, size: st.size, head, tail }), 'file') };
  return { ...file, head, tail, zipEntries: isZip ? listZipEntries(path, st.size) : undefined };
}

export type UrlInspection = {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  html?: string;
  /** Fetched in Clean room: the page's source was not kept. */
  clean?: boolean;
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
const WHY: Record<string, string | undefined> = {
  ENOTFOUND: 'there is no website with this address (ENOTFOUND)', EAI_AGAIN: 'the address could not be looked up; is this computer online? (EAI_AGAIN)', ECONNREFUSED: 'nothing answers there (ECONNREFUSED)',
  ECONNRESET: 'the connection was cut off (ECONNRESET)', EHOSTUNREACH: 'there is no way to it from here (EHOSTUNREACH)', ENETUNREACH: 'this computer has no network connection (ENETUNREACH)', TimeoutError: 'it did not answer in time',
};
export async function inspectUrl(input: string, o: { clean?: boolean; timeoutMs?: number } = {}): Promise<UrlInspection> {
  const requestedUrl = normaliseUrl(input);
  const started = Date.now();
  const redirects: string[] = [];
  let url = requestedUrl;
  for (let hop = 0; hop <= 10; hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(o.timeoutMs ?? 20000),
      headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) FileLens/0.2', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    }).catch((e: Error & { cause?: { code?: string; message?: string } }) => { throw new Error(`${new URL(url).host} could not be reached: ${WHY[e.cause?.code ?? e.name] ?? e.cause?.message ?? e.message}`, { cause: e }); }); // fetch itself only says "fetch failed"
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
      html: isHtml && !o.clean ? new TextDecoder().decode(body.subarray(0, 2 * 1024 * 1024)) : undefined,
      ...(o.clean ? { clean: true } : {}),
      redirects,
      elapsedMs: Date.now() - started,
      sha256: createHash('sha256').update(body).digest('hex'),
      bytes: body.length,
    };
  }
  throw new Error('Too many redirects (more than 10).');
}
