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
 * Unity games on disk (agent and desktop app): version, product, code (IL2CPP or Mono), assemblies, classes with their
 * fields and methods (and, for IL2CPP, each method's address in GameAssembly), scenes, asset files and bundles.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { freemem } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { readIl2CppMetadata, il2cppTypeText, type Il2CppMetadata } from '../src/core/il2cpp';
import { isUnitySerialized, readBundle, readSerialized, UNITY_PLATFORM, type UnityObject } from '../src/core/unity';
import { inspectPe } from '../src/core/pe';
import { decodeAndroidManifest } from '../src/features/apk-lens/lib/decodeAndroidManifest';
import { readTexture, readAudio, readMesh, readTextAsset, meshGeometry, meshToObj, type StreamRef } from '../src/core/unityFields';
import { decodeTexture, textureFormatName } from '../src/core/textureDecode';
import { pngFromPixels } from '../src/core/godotTexture';
import { isFsb5, readFsb5, fsbSampleFile } from '../src/core/fsb5';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { decompileType, findIlspy } from '../electron/ilspy';

const MAX_FILE = 1024 * 1024 * 1024;
/** Free, inactive and speculative memory, from what a Mac's vm_stat says. */
export function macMemory(said: string): number | null {
  const page = Number(/page size of (\d+) bytes/.exec(said)?.[1]), pages = (of: string) => Number(new RegExp(`^Pages ${of}:\\s+(\\d+)`, 'm').exec(said)?.[1]);
  const all = (pages('free') + pages('inactive') + pages('speculative')) * page; return Number.isFinite(all) ? all : null;
}
/** The memory that can be had now. A Mac names only what lies idle, almost nothing; what it keeps of files it has read can be had as well. */
function memory(): number {
  if (process.platform === 'darwin') try { const all = macMemory(execFileSync('vm_stat', { encoding: 'utf8', timeout: 3000 })); if (all !== null) return all; } catch { /* then what it names */ }
  return process.availableMemory?.() ?? freemem();
}
/** What an unpacked bundle may take: most of that, never more. */
const room = () => memory() * 0.75;
const read = (f: string) => new Uint8Array(readFileSync(f));

/** The game's "<Name>_Data" folder, from the game folder, the data folder itself, or a file inside either. */
export function unityDataDir(path: string): string {
  let p = isAbsolute(path) ? path : resolve(path);
  if (!statSync(p).isDirectory()) p = dirname(p);
  for (const android of [join(p, 'assets', 'bin', 'Data'), join(p, 'bin', 'Data')]) if (existsSync(join(android, 'data.unity3d')) || existsSync(join(android, 'globalgamemanagers'))) return android;
  for (let i = 0; i < 4; i++) {
    if (existsSync(join(p, 'globalgamemanagers')) || existsSync(join(p, 'data.unity3d')) || existsSync(join(p, 'mainData'))) return p;
    const data = readdirSync(p).find((n) => /_Data$/.test(n) && statSync(join(p, n)).isDirectory() && (existsSync(join(p, n, 'globalgamemanagers')) || existsSync(join(p, n, 'data.unity3d'))));
    if (data) return join(p, data);
    p = dirname(p);
  }
  throw new Error(`No Unity game data found at ${path} (looked for a "<Name>_Data" folder with globalgamemanagers).`);
}

/** Where an Android app keeps its IL2CPP program, 64-bit first. */
export const ANDROID_PROGRAMS = ['arm64-v8a', 'x86_64', 'armeabi-v7a', 'x86'].map((abi) => `lib/${abi}/libil2cpp.so`);
/** The IL2CPP program: GameAssembly.dll/.so next to the data folder (PC), or lib/<abi>/libil2cpp.so (Android). */
function programOf(data: string): string | undefined {
  const game = dirname(data);
  const apkRoot = basename(data) === 'Data' && basename(dirname(data)) === 'bin' ? dirname(dirname(dirname(data))) : undefined;
  const list = [join(game, 'GameAssembly.dll'), join(game, 'GameAssembly.so'),
    ...(apkRoot ? ANDROID_PROGRAMS.map((p) => join(apkRoot, p)) : [])];
  return list.find(existsSync);
}

const metaCache = new Map<string, Il2CppMetadata>();
function il2cpp(data: string): Il2CppMetadata | undefined {
  const meta = [join(data, 'il2cpp_data/Metadata/global-metadata.dat'), join(data, 'Managed/Metadata/global-metadata.dat')].find(existsSync);
  if (!meta) return undefined;
  const prog = programOf(data);
  const key = `${meta}:${statSync(meta).mtimeMs}`;
  let m = metaCache.get(key);
  if (!m) { m = readIl2CppMetadata(read(meta), prog && statSync(prog).size < MAX_FILE ? read(prog) : undefined); metaCache.clear(); metaCache.set(key, m); }
  return m;
}

type FileSummary = { file: string; kind: 'scene' | 'assets' | 'bundle' | 'settings'; objects: number; byKind: Record<string, number>; error?: string };
/** file: data file or bundle (relative to the data folder); unit: the file inside a bundle; id: the object's path id. */
type NamedObject = { file: string; unit?: string; id: string; kind: string; name: string; projectPath?: string };

type Content = Awaited<ReturnType<typeof readContent>>;
const contentCache = new Map<string, Content>();
/** The data of one game, read once (kept until a file changes size or time). */
async function contentOf(data: string): Promise<Content> {
  const sig = walkFiles(data).map((f) => { const st = statSync(f); return `${f}:${st.size}:${st.mtimeMs}`; }).join('|');
  const key = createHash('sha256').update(sig).digest('hex');
  const hit = contentCache.get(data);
  if (hit && hit.key === key) return hit;
  const c = await readContent(data, key);
  contentCache.clear(); contentCache.set(data, c);
  return c;
}

const walkFiles = (dir: string, depth = 0): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (depth < 12 ? walkFiles(join(dir, e.name), depth + 1) : []) : [join(dir, e.name)]);
/** Lets other work run (the app window stays responsive while a large game is read). */
const breathe = () => new Promise<void>((r) => setImmediate(r));

async function readContent(data: string, key: string) {
  const files: FileSummary[] = [];
  const sceneNames: string[] = [];
  const named: NamedObject[] = [];
  const scripts = new Map<string, { className: string; namespace: string; assembly: string }>();
  let unityVersion = '', platform = -1, settingsSeen = false;
  const nameAll = (label: string, unit: string | undefined, objs: UnityObject[]) => {
    for (const o of objs) if (o.name) named.push({ file: label, unit, id: String(o.pathId), kind: o.kind, name: o.name, projectPath: o.projectPath });
  };
  const add = (label: string, kind: FileSummary['kind'], objs: UnityObject[]) => {
    const byKind: Record<string, number> = {};
    for (const o of objs) byKind[o.kind] = (byKind[o.kind] ?? 0) + 1;
    files.push({ file: label, kind, objects: objs.length, byKind });
  };
  for (const f of walkFiles(data)) {
    await breathe();
    const rel = relative(data, f), size = statSync(f).size;
    if (size > MAX_FILE || size < 48 || /\.(resS|resource|dll|dat|json|xml|info|config|txt)$/i.test(f)) continue;
    const b = read(f);
    try {
      if (isUnitySerialized(b)) {
        const s = readSerialized(b);
        if (basename(f) === 'globalgamemanagers' || basename(f) === 'data.unity3d' || !unityVersion) { if (!settingsSeen) { unityVersion = s.unityVersion; platform = s.platform; } if (basename(f) === 'globalgamemanagers') settingsSeen = true; }
        for (const x of s.scripts) scripts.set(`${x.assembly}|${x.namespace}.${x.className}`, x);
        const isScene = /^level\d+$/.test(basename(f));
        if (isScene) sceneNames.push(basename(f));
        nameAll(rel, undefined, s.objects);
        add(rel, isScene ? 'scene' : basename(f) === 'globalgamemanagers' ? 'settings' : 'assets', s.objects);
      } else if (b[0] === 0x55 && new TextDecoder().decode(b.subarray(0, 7)) === 'UnityFS') {
        const r = readBundle(b, room());
        if (r.error) { files.push({ file: rel, kind: 'bundle', objects: 0, byKind: {}, error: r.error }); continue; }
        const objs: UnityObject[] = [];
        for (const x of r.files) if (x.data && isUnitySerialized(x.data)) { const s = readSerialized(x.data); if (x.path === 'globalgamemanagers' && !settingsSeen) { unityVersion = s.unityVersion; platform = s.platform; settingsSeen = true; } else if (!unityVersion) { unityVersion = s.unityVersion; platform = s.platform; } objs.push(...s.objects); nameAll(rel, x.path, s.objects); if (/^level\d+$/.test(x.path)) sceneNames.push(`${rel}: ${x.path}`); sceneNames.push(...s.containerPaths.filter((c) => c.endsWith('.unity'))); for (const y of s.scripts) scripts.set(`${y.assembly}|${y.namespace}.${y.className}`, y); }
        add(rel, 'bundle', objs);
      }
    } catch (e) { files.push({ file: rel, kind: 'assets', objects: 0, byKind: {}, error: e instanceof Error ? e.message : String(e) }); }
  }
  return { key, files, named, sceneNames, scripts: [...scripts.values()], unityVersion, platform };
}

/** Unity game overview. */
export async function unityReport(path: string) {
  const data = unityDataDir(path);
  const game = dirname(data);
  const info = existsSync(join(data, 'app.info')) ? readFileSync(join(data, 'app.info'), 'utf8').split(/\r?\n/) : [];
  // Android: no app.info; the app's package name and version come from its manifest.
  const manifest = join(data, '..', '..', '..', 'AndroidManifest.xml');
  if (!info.length && basename(data) === 'Data' && existsSync(manifest)) {
    const mb = readFileSync(manifest); const m = decodeAndroidManifest(mb.buffer.slice(mb.byteOffset, mb.byteOffset + mb.byteLength) as ArrayBuffer);
    if (m.packageName) info.push('', `${m.packageName}${m.versionName ? ` ${m.versionName}` : ''}`);
  }
  const c = await contentOf(data);
  const managed = existsSync(join(data, 'Managed')) ? readdirSync(join(data, 'Managed')).filter((n) => n.endsWith('.dll')) : [];
  let m: Il2CppMetadata | undefined, il2cppError: string | undefined;
  try { m = il2cpp(data); } catch (e) { il2cppError = e instanceof Error ? e.message : String(e); }
  const backend = m || il2cppError ? 'IL2CPP (C# compiled to machine code)' : managed.length ? 'Mono (C# kept as .NET assemblies)' : 'unknown';
  const byKind: Record<string, number> = {};
  for (const f of c.files) for (const [k, n] of Object.entries(f.byKind)) byKind[k] = (byKind[k] ?? 0) + n;
  const own = OWN;
  return {
    game, data, company: info[0] ?? '', product: info[1] ?? basename(data).replace(/_Data$/, ''),
    unityVersion: c.unityVersion, platform: UNITY_PLATFORM[c.platform] ?? `platform ${c.platform}`, backend,
    program: m?.program ? { file: relative(game, programOf(data) ?? '') || 'the game program', methodsWithAddress: m.program.methodsWithAddress, format: `${m.program.format ?? ''} ${m.program.machine ?? ''}`.trim() } : undefined,
    il2cppError: il2cppError ?? m?.programError,
    code: m ? { metadataVersion: m.version, ...m.counts, assemblies: m.assemblies, ownClasses: m.types.filter((t) => own(t.assembly)).length }
      : { assemblies: managed.map((n) => ({ name: n, types: 0 })), managedFolder: managed.length ? join(data, 'Managed') : undefined },
    scenes: c.sceneNames,
    files: c.files, objects: Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({ kind, count })),
    scripts: c.scripts.sort((a, b) => a.assembly.localeCompare(b.assembly) || a.className.localeCompare(b.className)),
    namedObjects: c.named.length,
  };
}
export type UnityReport = Awaited<ReturnType<typeof unityReport>>;

const OWN = (a: string) => /^Assembly-CSharp/.test(a) || !/^(mscorlib|System|Mono\.|UnityEngine|Unity\.|netstandard|Microsoft\.|nunit)/i.test(a);

/** Mono games: the classes in the .NET assemblies of the Managed folder. */
function monoTypes(data: string, ownOnly: boolean) {
  const dir = join(data, 'Managed');
  if (!existsSync(dir)) throw new Error('This Unity game has neither IL2CPP metadata nor a Managed folder with .NET assemblies.');
  const out: { name: string; assembly: string; kind: string; parent?: string; fields: number; methods: number; text: string }[] = [];
  for (const dll of readdirSync(dir).filter((n) => n.endsWith('.dll') && (!ownOnly || OWN(n)))) {
    const meta = inspectPe(read(join(dir, dll))).dotnetMeta;
    for (const t of meta?.types ?? []) {
      if (t.name === '<Module>') continue;
      out.push({ name: t.fullName, assembly: dll, kind: t.kind, parent: t.extends, fields: t.fields, methods: t.methods, text: '' });
    }
  }
  return out;
}

/** Classes matching a query (name, namespace or assembly). IL2CPP: C#-like signatures with method addresses.
 *  Mono: the class list; the C# source of one class comes from unityClassSource (ILSpy). */
export function unityClasses(path: string, query = '', ownOnly = true, limit = 200) {
  const data = unityDataDir(path);
  const m = il2cpp(data);
  const q = query.toLowerCase();
  const rank = (name: string) => { const short = name.split(/[.+]/).pop()!.toLowerCase(); return short === q ? 0 : short.startsWith(q) ? 1 : 2; };
  const pickable = (name: string, asm: string) => (q.includes('<') || !name.includes('<')) && (!q || name.toLowerCase().includes(q) || asm.toLowerCase().includes(q));
  if (!m) {
    const hits = monoTypes(data, ownOnly).filter((t) => pickable(t.name, t.assembly)).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
    return { code: 'mono' as const, total: hits.length, shown: Math.min(limit, hits.length), classes: hits.slice(0, limit) };
  }
  const hits = m.types.filter((t) => (!ownOnly || OWN(t.assembly)) && pickable(t.fullName, t.assembly));
  hits.sort((a, b) => rank(a.fullName) - rank(b.fullName) || a.fullName.localeCompare(b.fullName));
  return {
    code: 'il2cpp' as const, total: hits.length, shown: Math.min(limit, hits.length),
    classes: hits.slice(0, limit).map((t) => ({ name: t.fullName, assembly: t.assembly, kind: t.kind, parent: t.parent, fields: t.fields.length, methods: t.methods.length, text: il2cppTypeText(t) })),
  };
}

/** C# source of one class of a Mono Unity game, through ILSpy (kept per file, so each class is decompiled once). */
export async function unityClassSource(path: string, assembly: string, typeName: string) {
  const data = unityDataDir(path);
  const file = join(data, 'Managed', basename(assembly));
  if (!existsSync(file)) throw new Error(`No ${assembly} in the game's Managed folder.`);
  const ilspy = findIlspy();
  if (!ilspy) throw new Error('ILSpy (ilspycmd) was not found; install it with: dotnet tool install -g ilspycmd');
  const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
  const r = await decompileType({ ilspy, path: file, sha256, typeName });
  return { assembly: basename(file), type: r.type, code: r.code };
}

/** Named objects (textures, meshes, sounds, scripts, game objects…) in the game's data, filtered by kind or name. */
export async function unityObjects(path: string, query = '', kind = '', limit = 2000) {
  const c = await contentOf(unityDataDir(path));
  const q = query.toLowerCase(), k = kind.toLowerCase();
  const hits = c.named.filter((o) => (!k || o.kind.toLowerCase() === k) && (!q || o.name.toLowerCase().includes(q) || !!o.projectPath?.toLowerCase().includes(q)));
  return { total: hits.length, objects: hits.slice(0, limit) };
}

// ---- Taking assets out ---------------------------------------------------------------------------------------------

export const EXPORTABLE = ['Texture2D', 'AudioClip', 'Mesh', 'TextAsset'] as const;

/** One serialized file (a data file, or a file inside a bundle) with a way to reach its .resS/.resource neighbours. */
/** A few recently opened files (bundles are unpacked once, not once per object). */
const recent = new Map<string, unknown>();
function remember<T>(key: string, make: () => T): T {
  if (recent.has(key)) { const v = recent.get(key) as T; recent.delete(key); recent.set(key, v); return v; }
  const v = make();
  recent.set(key, v);
  while (recent.size > 6) recent.delete(recent.keys().next().value as string);
  return v;
}

/** Lets go of everything that was kept for the next question (the files it came from are about to be removed). */
export function forget() { metaCache.clear(); contentCache.clear(); recent.clear(); }

function openUnit(data: string, file: string, unit?: string) {
  const full = resolve(data, file);
  if (relative(data, full).startsWith('..')) throw new Error('That file is outside the game data.');
  const stamp = `${full}:${statSync(full).mtimeMs}`;
  if (!unit) {
    return remember(`unit|${stamp}`, () => { const b = read(full); return { bytes: b, s: readSerialized(b), neighbour: (p: string) => { const n = join(dirname(full), basename(p)); return existsSync(n) ? remember(`file|${n}:${statSync(n).mtimeMs}`, () => read(n)) : undefined; } }; });
  }
  return remember(`unit|${stamp}|${unit}`, () => openBundleUnit(full, stamp, file, unit));
}

function openBundleUnit(full: string, stamp: string, file: string, unit: string) {
  const bu = remember(`bundle|${stamp}`, () => readBundle(read(full), room()));
  const f = bu.files.find((x) => x.path === unit);
  if (!f?.data) throw new Error(`No ${unit} in ${file}.`);
  return { bytes: f.data, s: readSerialized(f.data), neighbour: (p: string) => {
    const inside = bu.files.find((x) => x.path === basename(p))?.data;
    if (inside) return inside;
    const n = join(dirname(full), basename(p));                 // Android: .resource files sit next to data.unity3d
    return existsSync(n) ? remember(`file|${n}:${statSync(n).mtimeMs}`, () => read(n)) : undefined;
  } };
}

function slice(src: Uint8Array | undefined, r: StreamRef, what: string) {
  if (!src) throw new Error(`The ${what} data file ${basename(r.path)} is missing.`);
  if (r.offset + r.size > src.length) throw new Error(`The ${what} data runs past the end of ${basename(r.path)}.`);
  return src.subarray(r.offset, r.offset + r.size);
}

export type UnityAsset = { kind: string; name: string; ext: string; bytes: Uint8Array; detail: string; note?: string };

/** One object as a normal file: Texture2D -> .png, AudioClip -> .ogg/.wav/.mp3 (or the FMOD bank .fsb), Mesh -> .obj, TextAsset -> .txt/.bytes. */
export function unityAssetFile(path: string, file: string, id: string, unit?: string): UnityAsset {
  const data = unityDataDir(path);
  const u = openUnit(data, file, unit);
  const o = u.s.objects.find((x) => String(x.pathId) === String(id));
  if (!o) throw new Error(`No object ${id} in ${file}${unit ? `:${unit}` : ''}.`);
  if (o.classId === 28) {
    const t = readTexture(u.bytes, u.s, o);
    const px = t.stream && t.stream.size ? slice(u.neighbour(t.stream.path), t.stream, 'picture') : t.data;
    const rgba = decodeTexture(t.format, t.width, t.height, px);
    return { kind: o.kind, name: t.name, ext: 'png', bytes: pngFromPixels(rgba, t.width, t.height, 4, '', (b) => deflateSync(b, { level: 6 })), detail: `${t.width}x${t.height}, ${textureFormatName(t.format)}${t.mipCount > 1 ? `, ${t.mipCount} sizes (largest taken)` : ''}` };
  }
  if (o.classId === 83) {
    const a = readAudio(u.bytes, u.s, o);
    const bank = a.stream && a.stream.size ? slice(u.neighbour(a.stream.path), a.stream, 'sound') : a.data;
    if (!bank.length) throw new Error('This sound has no data.');
    const detail = `${a.seconds.toFixed(1)} s, ${a.channels === 1 ? 'mono' : a.channels === 2 ? 'stereo' : `${a.channels} channels`}, ${a.rate} Hz`;
    if (!isFsb5(bank)) return { kind: o.kind, name: a.name, ext: 'bin', bytes: bank.slice(), detail, note: 'Not an FMOD bank; saved as it is.' };
    const f = readFsb5(bank);
    try { const x = fsbSampleFile(bank, f, 0); return { kind: o.kind, name: a.name, ext: x.ext, bytes: x.bytes, detail: `${detail}, ${f.codecName}` }; }
    catch (e) { return { kind: o.kind, name: a.name, ext: 'fsb', bytes: bank.slice(), detail: `${detail}, ${f.codecName}`, note: `${e instanceof Error ? e.message : String(e)} Saved as the FMOD sound bank (.fsb).` }; }
  }
  if (o.classId === 43) {
    const m = readMesh(u.bytes, u.s, o);
    const g = meshGeometry(m, m.stream && m.stream.size && !m.vertexData.length ? slice(u.neighbour(m.stream.path), m.stream, 'mesh') : undefined);
    const tris = g.tris.reduce((a, l) => a + l.length / 3, 0);
    return { kind: o.kind, name: m.name, ext: 'obj', bytes: new TextEncoder().encode(meshToObj(m, g)), detail: `${g.pos.length} points, ${tris} triangles, ${m.subMeshes.length} part${m.subMeshes.length === 1 ? '' : 's'}${g.uv.length ? ', with texture coordinates' : ''}` };
  }
  if (o.classId === 49) {
    const t = readTextAsset(u.bytes, u.s, o);
    let text = true; for (const c of t.data.subarray(0, 4096)) if (c === 0) { text = false; break; }
    return { kind: o.kind, name: t.name, ext: text ? 'txt' : 'bytes', bytes: t.data.slice(), detail: `${t.data.length} bytes${text ? ', text' : ''}` };
  }
  throw new Error(`${o.kind} objects are not taken out yet (pictures, sounds, models and text are).`);
}

const safeName = (s: string) => [...s].map((c) => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? '_' : c)).join('').slice(0, 120) || 'unnamed';

/**
 * Saves something in a folder and never over anything: the file system itself says whether the name is free, also when somebody else writes there at
 * the same moment, or a link has that name. A name that is taken, by something saved just now (`used`) or by a file of yours, gets a number. The
 * same file from an earlier time is left as it is.
 */
function saveBeside(dir: string, base: string, ext: string, bytes: Uint8Array, used: Set<string>): void {
  mkdirSync(dir, { recursive: true });
  for (let i = 1; ; i++) {
    const file = join(dir, i === 1 ? `${base}.${ext}` : `${base} (${i}).${ext}`), key = file.toLowerCase(); if (used.has(key)) continue;
    let fd: number; try { fd = openSync(file, 'wx'); } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const same = (() => { try { return statSync(file).size === bytes.length && Buffer.compare(readFileSync(file), bytes) === 0; } catch { return false; } })();
      if (!same) continue; used.add(key); return;
    }
    try { writeFileSync(fd, bytes); } catch (err) { closeSync(fd); rmSync(file, { force: true }); throw err; } // no half of a file
    closeSync(fd); used.add(key); return;
  }
}

/** Takes pictures, sounds, models and text out of a Unity game into a folder, one subfolder per kind. */
export async function unityExport(path: string, outDir: string, opts: { query?: string; kind?: string; limit?: number } = {}) {
  const data = unityDataDir(path);
  const c = await contentOf(data);
  const q = (opts.query ?? '').toLowerCase(), k = (opts.kind ?? '').toLowerCase();
  const pick = c.named.filter((o) => (EXPORTABLE as readonly string[]).includes(o.kind) && (!k || o.kind.toLowerCase() === k) && (!q || o.name.toLowerCase().includes(q) || !!o.projectPath?.toLowerCase().includes(q)));
  pick.sort((a, b) => a.file.localeCompare(b.file) || (a.unit ?? '').localeCompare(b.unit ?? ''));   // one file at a time
  const limit = opts.limit ?? 100_000;
  const used = new Set<string>();
  const saved: Record<string, number> = {}, failed: { name: string; kind: string; error: string }[] = [], notes: Record<string, number> = {};
  let n = 0;
  for (const o of pick.slice(0, limit)) {
    if (n++ % 20 === 0) await breathe();
    try {
      const a = unityAssetFile(path, o.file, o.id, o.unit);
      const dir = join(outDir, a.kind);
      const base = o.projectPath ? safeName(basename(o.projectPath).replace(/\.[^.]+$/, '')) : safeName(a.name);
      saveBeside(dir, base, a.ext, a.bytes, used);
      saved[a.kind] = (saved[a.kind] ?? 0) + 1;
      if (a.note) notes[a.note.replace(/\(CRC-32 [0-9a-f]+\) /, '')] = (notes[a.note.replace(/\(CRC-32 [0-9a-f]+\) /, '')] ?? 0) + 1;
    } catch (e) { failed.push({ name: o.name, kind: o.kind, error: e instanceof Error ? e.message : String(e) }); }
  }
  const why: Record<string, number> = {}; for (const f of failed) why[f.error] = (why[f.error] ?? 0) + 1;
  return { outDir, matched: pick.length, saved, failedCount: failed.length, failedBecause: Object.entries(why).sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count })), notes: Object.entries(notes).map(([note, count]) => ({ note, count })), failed: failed.slice(0, 50) };
}
