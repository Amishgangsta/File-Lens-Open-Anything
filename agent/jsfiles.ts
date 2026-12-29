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
/** Gathers JavaScript and source maps from a script, a .map, a folder, a ZIP or an Electron app.asar (read only). */
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { MB } from '../src/core/inflate';
import { claimed, named, NotRead, Zip } from '../src/core/zip';
import { asarIndexLength, parseAsarIndex } from '../src/core/electronApp';

export interface JsFiles { scripts: { path: string; text: string }[]; maps: { path: string; text: string }[]; kind: 'script' | 'map' | 'folder' | 'zip' | 'asar'; skipped: number; notes: string[];
  /** Parts of a ZIP that were not read, each with the reason (also in `notes`). */
  unread?: string[] }
const JS = /\.(m?js|cjs)$/i, MAP = /\.(m?js|cjs|css)\.map$|\.map$/i;
const LIMIT_FILES = 4000, LIMIT_BYTES = 300 * 1024 * 1024, ONE = 20 * 1024 * 1024;
// In a ZIP the two limits above go by the sizes its list states, and no part comes to more than that; this is the same once more, for all of it together.
const ZIP_ALL = 512 * MB;

export async function collectJs(path: string, o: { packages?: boolean } = {}): Promise<JsFiles> {
  const out: JsFiles = { scripts: [], maps: [], kind: 'script', skipped: 0, notes: [] }; let bytes = 0;
  const unread: string[] = [];
  const add = (p: string, size: number, read: () => string | Promise<string>) => {
    const isMap = MAP.test(p), isJs = !isMap && JS.test(p); if (!isMap && !isJs) return;
    if (!o.packages && /(^|\/)node_modules\//.test(p)) { out.skipped++; return; }
    if (size > ONE || out.scripts.length + out.maps.length >= LIMIT_FILES || bytes + size > LIMIT_BYTES) { out.skipped++; return; }
    bytes += size; return Promise.resolve(read()).then((text) => { (isMap ? out.maps : out.scripts).push({ path: p, text }); }, (e) => { if (!(e instanceof NotRead)) throw e; unread.push(e.message); });
  };
  const st = statSync(path);
  if (st.isDirectory()) {
    out.kind = 'folder'; const walk = async (d: string, depth: number) => { if (depth > 30) return; for (const n of readdirSync(d).sort()) { const f = join(d, n); const l = lstatSync(f); if (l.isSymbolicLink()) continue; if (l.isDirectory()) { if (n === '.git' || (!o.packages && n === 'node_modules')) { if (n === 'node_modules') out.skipped++; continue; } await walk(f, depth + 1); } else await add(relative(path, f), l.size, () => readFileSync(f, 'utf8')); } };
    await walk(path, 0);
  } else if (/\.asar$/i.test(path)) {
    out.kind = 'asar'; const fd = openSync(path, 'r');
    try { const head = Buffer.alloc(16); readSync(fd, head, 0, 16, 0); const len = asarIndexLength(new Uint8Array(head)); const idx = Buffer.alloc(len); readSync(fd, idx, 0, len, 0); const a = parseAsarIndex(new Uint8Array(idx));
      for (const e of a.files) { if (e.unpacked) { const u = join(`${path}.unpacked`, e.path); if (existsSync(u)) await add(e.path, e.size, () => readFileSync(u, 'utf8')); continue; } await add(e.path, e.size, () => { const b = Buffer.alloc(e.size); readSync(fd, b, 0, e.size, a.dataOffset + e.offset); return b.toString('utf8'); }); } }
    finally { closeSync(fd); }
  } else if (readFileSync(path).subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    out.kind = 'zip'; const z = await Zip.open(readFileSync(path), ZIP_ALL);
    for (const e of Object.values(z.files)) if (!e.dir) await add(e.name, claimed(e), () => z.text(e, ONE));
  } else if (MAP.test(path)) { out.kind = 'map'; out.maps.push({ path: basename(path), text: readFileSync(path, 'utf8') }); }
  else {
    out.scripts.push({ path: basename(path), text: readFileSync(path, 'utf8') });
    const text = out.scripts[0].text; const ref = /\/[/*][#@]\s*sourceMappingURL=([^\s'"*]+)/.exec(text.slice(-2000))?.[1];
    for (const cand of [ref && !ref.startsWith('data:') && !/^[a-z]+:/i.test(ref) ? join(dirname(path), ref.split(/[?#]/)[0]) : '', `${path}.map`]) if (cand && existsSync(cand) && statSync(cand).isFile()) { out.maps.push({ path: basename(cand), text: readFileSync(cand, 'utf8') }); break; }
  }
  if (unread.length) { out.unread = named(unread); out.notes.push(...out.unread); }
  if (out.skipped) out.notes.push(`${out.skipped} file(s) or folder(s) left out (npm packages unless asked for, over 20 MB each, or past ${LIMIT_FILES} files / 300 MB).`);
  return out;
}
