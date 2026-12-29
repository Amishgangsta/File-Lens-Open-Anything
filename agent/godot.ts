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
 * Godot games on disk (agent and desktop app): find the package, list it, turn scripts back to text, copy files out.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { findPck, parsePck, pckFileBytes, type GodotFile } from '../src/core/godot';
import { MB } from '../src/core/inflate';
import { gdcHeader, gdcTokens, gdcToText } from '../src/core/gdscript';
import { ctexToPicture } from '../src/core/godotTexture';

const MAX_BYTES = 2 * 1024 * 1024 * 1024 - 1;   // the most Node reads in one go
const absolute = (p: string) => (isAbsolute(p) ? p : resolve(p));

/** Finds the Godot package: a .pck file, a game program with the package built in, or a game folder holding either. */
function godotTarget(path: string): { file: string; bytes: Uint8Array } {
  const p = absolute(path);
  const candidates = statSync(p).isDirectory()
    ? readdirSync(p).filter((n) => /\.pck$/i.test(n)).concat(readdirSync(p).filter((n) => /\.(exe|x86_64|x86_32|arm64|64|32)$/i.test(n) || !n.includes('.')))
      .map((n) => join(p, n)).filter((f) => statSync(f).isFile())
    : [p];
  const tooBig: string[] = [];
  for (const f of candidates) {
    if (statSync(f).size > MAX_BYTES) { tooBig.push(f); continue; }
    const bytes = new Uint8Array(readFileSync(f));
    if (findPck(bytes)) return { file: f, bytes };
  }
  if (tooBig.length) throw new Error(`Not read: ${tooBig.join(', ')} is over 2 GB, which File Lens cannot read for Godot yet.`);
  throw new Error(`No Godot package found in ${p} (looked for a .pck file or a game program with one built in).`);
}

function gdScriptText(bytes: Uint8Array, f: GodotFile): string {
  const raw = pckFileBytes(bytes, f);
  if (f.path.endsWith('.gd')) return new TextDecoder().decode(raw);
  const h = gdcHeader(raw);
  const data = h.decompressedSize ? new Uint8Array(zstdDecompressSync(h.body, { maxOutputLength: Math.min(h.decompressedSize, 256 * MB) })) : h.body;
  return gdcToText(gdcTokens(h.version, data));
}

/** Godot game: engine version, package format, every file with its project path, MD5 check, contents by kind. */
export function godotReport(path: string, query?: string) {
  const { file, bytes } = godotTarget(path);
  const r = parsePck(bytes);
  let md5ok = 0;
  const md5bad: string[] = [];
  for (const f of r.files) {
    if (f.encrypted) continue;
    if (createHash('md5').update(pckFileBytes(bytes, f)).digest('hex') === f.md5) md5ok++; else md5bad.push(f.path);
  }
  const q = query?.toLowerCase();
  const files = r.files.filter((f) => !q || f.path.toLowerCase().includes(q) || f.original?.toLowerCase().includes(q))
    .map((f) => ({ path: f.path, original: f.original, size: f.size, md5: f.md5, encrypted: f.encrypted }));
  return { package: file, pckStart: r.pckStart, godotVersion: r.godotVersion, formatVersion: r.formatVersion, embedded: r.embedded, directoryEncrypted: r.directoryEncrypted, kinds: r.kinds, md5ok, md5bad, totalFiles: r.files.length, files: files.slice(0, 5000), more: files.length > 5000 };
}

export type GodotReport = ReturnType<typeof godotReport>;

/** What the report shows, as evidence lines (observation, where it was read, how sure). */
export function godotEvidence(r: GodotReport): { observation: string; source: string; confidence: 'observed' | 'derived' }[] {
  const out: { observation: string; source: string; confidence: 'observed' | 'derived' }[] = [
    { observation: `Godot ${r.godotVersion} package, format ${r.formatVersion}${r.embedded ? ', built into the program' : ''}`, source: `GDPC header at offset ${r.pckStart}`, confidence: 'observed' },
    { observation: `${r.totalFiles} files in the package; ${r.md5ok} match their stored MD5${r.md5bad.length ? `, ${r.md5bad.length} do not` : ''}`, source: 'package file list and file data', confidence: 'derived' },
    ...r.kinds.map((k) => ({ observation: `${k.kind}: ${k.count} files, ${k.bytes.toLocaleString('en-US')} bytes`, source: 'package file list', confidence: 'derived' as const })),
  ];
  if (r.directoryEncrypted) out.push({ observation: 'The file list is encrypted (the game was exported with an encryption key).', source: 'package flags', confidence: 'observed' });
  return out;
}

/** One GDScript file of a Godot game back as text (by package path or project path), or all of them into a folder. */
export async function godotScript(path: string, script: string, outDir?: string) {
  const { file, bytes } = godotTarget(path);
  const r = parsePck(bytes);
  const scripts = r.files.filter((f) => /\.gdc?$/.test(f.path) && !f.encrypted);
  const name = (f: GodotFile) => (f.original ?? f.path).replace(/\.gdc$/, '.gd');
  if (script === 'all') {
    if (!outDir) throw new Error('Give a folder to write all scripts into (out_dir).');
    let written = 0; const failed: string[] = [];
    for (const f of scripts) {
      try { const o = join(resolve(outDir), name(f)); mkdirSync(dirname(o), { recursive: true }); writeFileSync(o, gdScriptText(bytes, f)); written++; } catch (e) { failed.push(`${f.path}: ${e instanceof Error ? e.message : e}`); }
    }
    return { package: file, written, failed, folder: resolve(outDir), note: 'Comments are not stored in compiled scripts; code is on its original line numbers.' };
  }
  const f = scripts.find((x) => x.path === script || name(x) === script || name(x).endsWith('/' + script) || x.path.endsWith('/' + script));
  if (!f) throw new Error(`No script "${script}" in the package. ${scripts.length} scripts, e.g. ${scripts.slice(0, 3).map(name).join(', ')}.`);
  return { package: file, script: name(f), packagePath: f.path, code: gdScriptText(bytes, f), note: f.path.endsWith('.gdc') ? 'Turned back from compiled GDScript: comments are not stored, so they are missing; code is on its original line numbers.' : 'Stored as source in the package.' };
}

/** One texture of a Godot game as a picture (PNG or WebP bytes). */
export function godotPicture(path: string, texture: string) {
  const { file, bytes } = godotTarget(path);
  const r = parsePck(bytes);
  const f = r.files.find((x) => x.path === texture || x.original === texture);
  if (!f || !/\.ctex$/.test(f.path)) throw new Error(`No texture "${texture}" in the package.`);
  if (f.encrypted) throw new Error('This texture is encrypted.');
  return { package: file, texture: f.original ?? f.path, ...ctexToPicture(pckFileBytes(bytes, f)) };
}

/** Copies files out of a Godot package into a folder, under their package paths. Textures are also written as
 *  pictures under the project's own names (e.g. assets/cursor.png), and compiled scripts as GDScript text. */
export async function godotExtract(path: string, outDir: string, query?: string) {
  const { file, bytes } = godotTarget(path);
  const r = parsePck(bytes);
  const q = query?.toLowerCase();
  const root = resolve(outDir);
  const write = (rel: string, data: Uint8Array | string) => {
    const o = resolve(root, rel);
    if (!o.startsWith(root + '/')) return false;                           // never write outside the folder
    mkdirSync(dirname(o), { recursive: true }); writeFileSync(o, data); return true;
  };
  let written = 0, skipped = 0, pictures = 0, scripts = 0;
  const notPictures: string[] = [];
  for (const f of r.files) {
    if (q && !f.path.toLowerCase().includes(q) && !f.original?.toLowerCase().includes(q)) continue;
    if (f.encrypted) { skipped++; continue; }
    if (write(f.path, pckFileBytes(bytes, f))) written++; else skipped++;
    if (f.path.endsWith('.ctex') && f.original) {
      try {
        const p = ctexToPicture(pckFileBytes(bytes, f));
        if (p.ok) { const name = f.original.toLowerCase().endsWith('.' + p.type) ? f.original : `${f.original}.${p.type}`; /* close.png and close.svg must not overwrite each other */ if (write(name, p.bytes)) pictures++; } else notPictures.push(`${f.original}: ${p.reason}`);
      } catch (e) { notPictures.push(`${f.original}: ${e instanceof Error ? e.message : e}`); }
    }
    if (f.path.endsWith('.gdc')) {
      try { if (write((f.original ?? f.path).replace(/\.gdc$/, '.gd'), gdScriptText(bytes, f))) scripts++; } catch { /* the .gdc itself is written above */ }
    }
  }
  return { package: file, folder: root, written, skipped, pictures, scripts, notPictures };
}

