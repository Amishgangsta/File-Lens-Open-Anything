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
 * Unreal Engine games on disk (agent and desktop app): find the game, its engine version and code modules, list its
 * .pak files and IoStore containers, and copy files out.
 */
import { createDecipheriv, createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { deflateSync, gunzipSync, inflateSync } from 'node:zlib';
import { lz4Block } from '../src/core/unity';
import { decodeTexture } from '../src/core/textureDecode';
import { pngFromPixels } from '../src/core/godotTexture';
import { readPackageSummary, readTextures } from '../src/core/unrealAsset';
import { ioChunkBytes, pakCheck, pakFileBytes, readPak, readUtoc, unrealVersionIn, type Decrypt, type IoStore, type Pak, type ReadAt } from '../src/core/unreal';

const MAX_BYTES = 2 * 1024 * 1024 * 1024 - 1;
const absolute = (p: string) => (isAbsolute(p) ? p : resolve(p));

export const OODLE_NOTE = 'Packed with Oodle, Epic\'s closed compressor. File Lens lists these files but cannot unpack them yet.';

/** Unpacks one block with the method the package names, as far as the size it names. */
export function unrealUnpack(method: string, data: Uint8Array, size: number): Uint8Array {
  const upTo = (unpack: typeof inflateSync) => {
    try { return new Uint8Array(unpack(data, { maxOutputLength: Math.max(1, size) })); }
    catch (e) { throw (e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? new Error('A block has more in it than the package says: damaged package.') : e; }
  };
  switch (method.toLowerCase()) {
    case 'zlib': return upTo(inflateSync);
    case 'gzip': return upTo(gunzipSync);
    case 'lz4': return lz4Block(data, size);
    case 'oodle': throw new Error(OODLE_NOTE);
    default: throw new Error(`Packed with "${method}", which File Lens does not unpack.`);
  }
}

/** The game's AES key: 64 hex characters (0x optional) or base64 (as in the project's Crypto.json). */
export function aesKey(key?: string): Decrypt | undefined {
  if (!key) return undefined;
  const k = key.trim().replace(/^0x/i, '');
  const raw = /^[0-9a-f]{64}$/i.test(k) ? Buffer.from(k, 'hex') : Buffer.from(k, 'base64');
  if (raw.length !== 32) throw new Error('The AES key must be 32 bytes: 64 hex characters, or base64.');
  return (d: Uint8Array) => { const c = createDecipheriv('aes-256-ecb', raw, null); c.setAutoPadding(false); return new Uint8Array(Buffer.concat([c.update(d), c.final()])); };
}

function opener(file: string): { size: number; readAt: ReadAt; close: () => void } {
  const fd = openSync(file, 'r');
  const size = fstatSync(fd).size;
  return { size, close: () => closeSync(fd), readAt: (o, n) => {
    if (o < 0 || o + n > size) throw new Error(`Read outside ${basename(file)}: damaged package.`);
    const b = Buffer.alloc(n); readSync(fd, b, 0, n, o); return new Uint8Array(b.buffer, b.byteOffset, n);
  } };
}

interface Found { root: string; game: string; packages: string[]; program?: string; platform?: string }

const walk = (d: string, depth: number): string[] => {
  if (depth < 0) return [];
  let out: string[] = [];
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) out = out.concat(walk(p, depth - 1)); else out.push(p);
  }
  return out;
};

/** Finds the game's packages (.pak and .utoc) and its program from a game folder, a package, or the program. */
function findGame(path: string): Found {
  const p = absolute(path);
  if (!existsSync(p)) throw new Error(`Not found: ${p}`);
  let root = p;
  if (!statSync(p).isDirectory()) {
    if (/\.(pak|utoc|ucas)$/i.test(p)) {
      const pk = p.replace(/\.ucas$/i, '.utoc');
      const up = dirname(dirname(dirname(dirname(pk))));       // <root>/<Game>/Content/Paks/x.pak
      const game = basename(dirname(dirname(dirname(pk))));
      return { ...programOf(up, game), root: up, game, packages: [pk] };
    }
    root = dirname(p);
    if (/Binaries$/i.test(dirname(root))) root = dirname(dirname(dirname(root)));   // <root>/<Game>/Binaries/Win64/x.exe
  }
  const files = walk(root, 5);
  const packages = files.filter((f) => /[\\/]Content[\\/]Paks[\\/].*\.(pak|utoc)$/i.test(f)).sort();
  if (!packages.length) throw new Error(`No Unreal packages found in ${root} (looked for <Game>/Content/Paks/*.pak or *.utoc).`);
  const gameDir = packages.map((f) => f.slice(0, f.search(/[\\/]Content[\\/]Paks[\\/]/i))).find((g) => basename(g) !== 'Engine') ?? dirname(packages[0]);
  const game = basename(gameDir);
  return { ...programOf(dirname(gameDir), game), root: dirname(gameDir), game, packages };
}

function programOf(root: string, game: string): { program?: string; platform?: string } {
  const bin = join(root, game, 'Binaries');
  if (!existsSync(bin)) return {};
  for (const plat of readdirSync(bin)) {
    const d = join(bin, plat);
    if (!statSync(d).isDirectory()) continue;
    const names = readdirSync(d).filter((n) => statSync(join(d, n)).isFile());
    const pick = names.find((n) => /-Shipping(\.exe)?$/i.test(n)) ?? names.find((n) => n.toLowerCase().startsWith(game.toLowerCase()) && (/\.exe$/i.test(n) || !n.includes('.')))
      ?? names.filter((n) => /\.exe$/i.test(n)).sort((a, b) => statSync(join(d, b)).size - statSync(join(d, a)).size)[0];
    if (pick) return { program: join(d, pick), platform: { Win64: 'Windows (64-bit)', Win32: 'Windows (32-bit)', Linux: 'Linux', LinuxArm64: 'Linux (ARM64)', Mac: 'macOS' }[plat] ?? plat };
  }
  return {};
}

/** Code modules named in the program (/Script/<Module>), the game's own first. */
function modulesIn(program: Uint8Array, game: string): string[] {
  const out = new Set<string>();
  const pat = [0x2f, 0, 0x53, 0, 0x63, 0, 0x72, 0, 0x69, 0, 0x70, 0, 0x74, 0, 0x2f, 0];   // "/Script/" as UTF-16
  for (let i = program.indexOf(0x2f); i >= 0 && i < program.length - 16; i = program.indexOf(0x2f, i + 1)) {
    let k = 0; while (k < 16 && program[i + k] === pat[k]) k++;
    if (k < 16) continue;
    let s = ''; let j = i + 16;
    while (j + 1 < program.length && program[j + 1] === 0 && /[A-Za-z0-9_]/.test(String.fromCharCode(program[j])) && s.length < 64) { s += String.fromCharCode(program[j]); j += 2; }
    if (s && program[j] === 0 && program[j + 1] === 0) out.add(s);
  }
  return [...out].sort((a, b) => Number(b.toLowerCase() === game.toLowerCase()) - Number(a.toLowerCase() === game.toLowerCase()) || a.localeCompare(b));
}

export interface UnrealFile { path: string; size: number; packed: string; encrypted: boolean; package: string; chunk?: number }
interface Opened { file: string; kind: 'pak' | 'IoStore'; pak?: Pak; io?: IoStore; files: UnrealFile[]; note?: string; error?: string }

function openPackage(file: string, decrypt?: Decrypt): Opened {
  try {
    if (/\.utoc$/i.test(file)) {
      const io = readUtoc(new Uint8Array(readFileSync(file)), decrypt);
      const files = io.chunks.map((c, i) => ({ c, i })).filter(({ c }) => c.path).map(({ c, i }) => {
        const first = Math.floor(c.offset / io.blockSize), last = Math.floor((c.offset + Math.max(c.length, 1) - 1) / io.blockSize);
        const m = new Set(io.blocks.slice(first, last + 1).map((b) => b.method).filter(Boolean));
        return { path: c.path!.replace(/^(\.\.\/)+/, ''), size: c.length, packed: [...m].join('+'), encrypted: io.flags.includes('encrypted'), package: file, chunk: i };
      });
      return { file, kind: 'IoStore', io, files, note: io.note };
    }
    const f = opener(file);
    try {
      const pak = readPak(f.readAt, f.size, decrypt);
      return { file, kind: 'pak', pak, note: pak.note, files: pak.files.map((e) => ({ path: e.path.replace(/^(\.\.\/)+/, ''), size: e.usize, packed: e.method, encrypted: e.encrypted, package: file })) };
    } finally { f.close(); }
  } catch (e) { return { file, kind: /\.utoc$/i.test(file) ? 'IoStore' : 'pak', files: [], error: e instanceof Error ? e.message : String(e) }; }
}

/** Unreal game: engine version, program, code modules, every package with its files. */
export function unrealReport(path: string, query = '', key?: string, limit = 2000) {
  const g = findGame(path);
  const decrypt = aesKey(key);
  let engine: ReturnType<typeof unrealVersionIn>, modules: string[] = [];
  if (g.program && statSync(g.program).size <= MAX_BYTES) {
    const prog = new Uint8Array(readFileSync(g.program));
    engine = unrealVersionIn(prog);
    modules = modulesIn(prog, g.game);
  }
  const opened = g.packages.map((f) => openPackage(f, decrypt));
  const all = opened.flatMap((o) => o.files);
  const kinds = new Map<string, { kind: string; count: number; bytes: number }>();
  for (const f of all) { const k = extname(f.path).toLowerCase() || '(none)'; const x = kinds.get(k) ?? { kind: k, count: 0, bytes: 0 }; x.count++; x.bytes += f.size; kinds.set(k, x); }
  const q = query.toLowerCase();
  const oodle = all.filter((f) => /oodle/i.test(f.packed)).length;
  return {
    game: g.game, folder: g.root, program: g.program ? relative(g.root, g.program) : undefined, platform: g.platform,
    engineVersion: engine?.version, engineBuild: engine?.branch,
    modules, ownModules: modules.filter((m) => m.toLowerCase() === g.game.toLowerCase()),
    packages: opened.map((o) => ({
      file: relative(g.root, o.file), kind: o.kind, version: o.pak?.version ?? o.io?.version, files: o.files.length,
      bytes: o.files.reduce((n, f) => n + f.size, 0), compression: [...new Set(o.files.map((f) => f.packed).filter(Boolean))],
      encrypted: o.pak ? (o.pak.indexEncrypted ? 'file list encrypted' : o.files.some((f) => f.encrypted) ? 'some files encrypted' : 'no')
        : o.io ? (o.io.flags.includes('encrypted') ? 'encrypted' : 'no') : '?',
      keyGuid: o.pak?.encryptionKeyGuid || o.io?.encryptionKeyGuid || undefined,
      unnamedChunks: o.io ? o.io.chunks.length - o.files.length : undefined,
      note: o.error ?? o.note,
    })),
    totalFiles: all.length, kinds: [...kinds.values()].sort((a, b) => b.bytes - a.bytes),
    oodleFiles: oodle, oodleNote: oodle ? OODLE_NOTE : undefined,
    files: all.filter((f) => !q || f.path.toLowerCase().includes(q)).slice(0, limit),
  };
}
export type UnrealReport = ReturnType<typeof unrealReport>;

/** One file's contents (unpacked), and whether its stored SHA-1 matched (.pak only). */
export function unrealFileBytes(path: string, file: string, key?: string): { bytes: Uint8Array; checked?: boolean } {
  const g = findGame(path), decrypt = aesKey(key);
  for (const pf of g.packages) {
    const o = openPackage(pf, decrypt);
    const hit = o.files.find((f) => f.path === file);
    if (!hit) continue;
    if (o.io) {
      const ucas = pf.replace(/\.utoc$/i, '');
      const parts = new Map<number, ReturnType<typeof opener>>();
      try {
        return { bytes: ioChunkBytes(o.io, o.io.chunks[hit.chunk!], (p, at, n) => {
          if (!parts.has(p)) parts.set(p, opener(p ? `${ucas}_s${p}.ucas` : `${ucas}.ucas`));
          return parts.get(p)!.readAt(at, n);
        }, unrealUnpack, decrypt) };
      } finally { parts.forEach((x) => x.close()); }
    }
    const f = opener(pf);
    try {
      const e = o.pak!.files.find((x) => x.path.replace(/^(\.\.\/)+/, '') === file)!;
      const bad = pakCheck(f.readAt, o.pak!.version, o.pak!.methods, e, sha1, decrypt);
      if (bad) throw new Error(`${file}: ${bad}.`);
      return { bytes: pakFileBytes(f.readAt, e, unrealUnpack, decrypt), checked: !e.encrypted || !!decrypt };
    } finally { f.close(); }
  }
  throw new Error(`No file named ${file} in this game.`);
}

const sha1 = (parts: Uint8Array[]) => { const h = createHash('sha1'); parts.forEach((p) => h.update(p)); return h.digest('hex'); };

/** Copies files out of the game's packages into outDir, keeping their folders. query limits by path. */
export function unrealExtract(path: string, outDir: string, query = '', key?: string) {
  const g = findGame(path), decrypt = aesKey(key);
  const out = absolute(outDir);
  mkdirSync(out, { recursive: true });
  const q = query.toLowerCase();
  let written = 0, bytes = 0, checked = 0;
  const failed: { path: string; reason: string }[] = [];
  /** Asked before a file is unpacked. The computer needs some room of its own. */
  const fits = (size: number) => { const { bavail, bsize } = statfsSync(out); if (bavail * bsize < size + 100e6) throw new Error(`There is not enough free space in ${out}.`); };
  for (const pf of g.packages) {
    const o = openPackage(pf, decrypt);
    if (o.error) { failed.push({ path: relative(g.root, pf), reason: o.error }); continue; }
    const want = o.files.filter((f) => !q || f.path.toLowerCase().includes(q));
    if (!want.length) continue;
    const save = (rel: string, data: Uint8Array) => {
      const dest = resolve(out, rel);
      if (dest !== out && !dest.startsWith(out + sep)) throw new Error('Path leaves the output folder.');
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, data); written++; bytes += data.length;
    };
    if (o.io) {
      const ucas = pf.replace(/\.utoc$/i, '');
      const parts = new Map<number, ReturnType<typeof opener>>();
      const read = (p: number, at: number, n: number) => { if (!parts.has(p)) parts.set(p, opener(p ? `${ucas}_s${p}.ucas` : `${ucas}.ucas`)); return parts.get(p)!.readAt(at, n); };
      try {
        for (const f of want) {
          try { fits(f.size); save(f.path, ioChunkBytes(o.io, o.io.chunks[f.chunk!], read, unrealUnpack, decrypt)); } catch (e) { failed.push({ path: f.path, reason: e instanceof Error ? e.message : String(e) }); }
        }
      } finally { parts.forEach((x) => x.close()); }
      continue;
    }
    const fo = opener(pf);
    try {
      const byPath = new Map(o.pak!.files.map((e) => [e.path.replace(/^(\.\.\/)+/, ''), e]));
      for (const f of want) {
        const e = byPath.get(f.path)!;
        try {
          const bad = pakCheck(fo.readAt, o.pak!.version, o.pak!.methods, e, sha1, decrypt);
          if (bad) throw new Error(bad);
          if (!e.encrypted || decrypt) checked++;
          fits(e.usize); save(f.path, pakFileBytes(fo.readAt, e, unrealUnpack, decrypt));
        } catch (x) { failed.push({ path: f.path, reason: x instanceof Error ? x.message : String(x) }); }
      }
    } finally { fo.close(); }
  }
  const reasons = new Map<string, number>();
  for (const f of failed) reasons.set(f.reason, (reasons.get(f.reason) ?? 0) + 1);
  return { folder: out, written, bytes, checked, failed: failed.slice(0, 200), failedCount: failed.length, reasons: [...reasons].map(([reason, count]) => ({ reason, count })) };
}

/** Pictures of the Texture2D objects in one .uasset of the game (classic packages, as kept in .pak files). */
function texturesOf(get: (file: string) => Uint8Array | undefined, file: string) {
  const ua = get(file);
  if (!ua) throw new Error(`No file named ${file} in this game.`);
  const pkg = readPackageSummary(ua);
  const base = file.replace(/\.uasset$/i, '');
  return readTextures(pkg, ua, (ext) => get(base + ext), (f, w, h, d) => decodeTexture(f, w, h, d, false));
}

/** Opens every .pak of the game once and gives a reader by path; IoStore packages are left out (their packages use a different layout). */
function pakFiles(path: string, key?: string) {
  const g = findGame(path), decrypt = aesKey(key);
  const open: { f: ReturnType<typeof opener> }[] = [];
  const byPath = new Map<string, { f: ReturnType<typeof opener>; e: Pak['files'][number] }>();
  let ioStore = 0;
  for (const pf of g.packages) {
    if (/\.utoc$/i.test(pf)) { ioStore++; continue; }
    const f = opener(pf); open.push({ f });
    try { const pak = readPak(f.readAt, f.size, decrypt); for (const e of pak.files) byPath.set(e.path.replace(/^(\.\.\/)+/, ''), { f, e }); } catch { /* listed as an error by the report */ }
  }
  const get = (p: string) => { const x = byPath.get(p); return x ? pakFileBytes(x.f.readAt, x.e, unrealUnpack, decrypt) : undefined; };
  return { g, get, paths: [...byPath.keys()], ioStore, close: () => open.forEach((x) => x.f.close()) };
}

/** One texture package (.uasset) as a PNG picture, for viewing. */
export function unrealTexturePicture(path: string, file: string, key?: string) {
  const p = pakFiles(path, key);
  try {
    const t = texturesOf(p.get, file)[0];
    if (!t) throw new Error(`${file} holds no texture.`);
    return { name: t.name, width: t.width, height: t.height, format: t.format, mips: t.mips, levelWidth: t.levelWidth, levelHeight: t.levelHeight,
      png: t.rgba ? pngFromPixels(t.rgba, t.levelWidth, t.levelHeight, 4, '', (b) => new Uint8Array(deflateSync(b, { level: 1 }))) : undefined, reason: t.reason };
  } finally { p.close(); }
}

/** Saves every texture of the game (or those whose path contains query) as PNG pictures, keeping their folders. */
export function unrealTextures(path: string, outDir: string, query = '', key?: string, limit = Infinity) {
  const p = pakFiles(path, key);
  const out = absolute(outDir);
  mkdirSync(out, { recursive: true });
  const q = query.toLowerCase();
  let saved = 0, looked = 0;
  const formats: Record<string, number> = {};
  const failed: { path: string; reason: string }[] = [];
  try {
    for (const file of p.paths.filter((x) => /\.uasset$/i.test(x) && (!q || x.toLowerCase().includes(q)))) {
      if (saved >= limit) break;
      looked++;
      let ts;
      try { ts = texturesOf(p.get, file); } catch (e) { if (/^\/?Game|Content/i.test(file)) failed.push({ path: file, reason: e instanceof Error ? e.message : String(e) }); continue; }
      for (const t of ts) {
        formats[t.format || '?'] = (formats[t.format || '?'] ?? 0) + 1;
        if (!t.rgba) { failed.push({ path: file, reason: t.reason ?? 'not decoded' }); continue; }
        const dest = resolve(out, file.replace(/\.uasset$/i, ts.length > 1 ? `.${t.name}.png` : '.png'));
        if (!dest.startsWith(out + sep)) continue;
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, pngFromPixels(t.rgba, t.levelWidth, t.levelHeight, 4, '', (b) => new Uint8Array(deflateSync(b, { level: 1 }))));
        saved++;
      }
    }
  } finally { p.close(); }
  const reasons = new Map<string, number>();
  for (const f of failed) reasons.set(f.reason, (reasons.get(f.reason) ?? 0) + 1);
  return { folder: out, packagesLooked: looked, saved, formats, failed: failed.slice(0, 200), reasons: [...reasons].map(([reason, count]) => ({ reason, count })),
    note: p.ioStore ? `${p.ioStore} IoStore container(s) not looked at: their packages use Unreal 5's own layout, which File Lens does not read for pictures yet.` : undefined };
}
