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
 * Flutter apps: the compiled Dart code (libapp.so) and the Flutter engine (libflutter.so). Reads the Dart AOT
 * snapshot symbols and headers (snapshot kind, the Dart version hash, the build features such as CPU, OS and
 * compressed pointers), the Dart version and target from the engine, and every Dart library the app was built
 * from (package:… and dart:… names), grouped into the app's own code, Flutter, Dart and other packages.
 * Nothing is run. Written from the Dart VM's published snapshot layout.
 */

export interface DartSnapshot { symbol: string; offset: number; size: number; kind?: string; hash?: string; features?: string[] }
export interface DartPackage { name: string; libraries: number; kind: 'own' | 'flutter' | 'dart' | 'dependency' }
export interface DartAot {
  bits: number; machine: string; buildId?: string;
  snapshots: DartSnapshot[]; versionHash?: string; features: string[];
  compressedPointers: boolean; soundNullSafety?: boolean;
  libraries: string[]; packages: DartPackage[]; ownPackage?: string;
}
export interface FlutterEngine { dartVersion?: string; channel?: string; built?: string; target?: string; buildId?: string; compiler?: string }

const KINDS = ['full', 'full-core', 'full-JIT', 'full-AOT (release build)'];
const SYMBOLS = ['_kDartVmSnapshotData', '_kDartVmSnapshotInstructions', '_kDartIsolateSnapshotData', '_kDartIsolateSnapshotInstructions', '_kDartSnapshotBuildId'];
const FLUTTER_SDK = new Set(['flutter', 'flutter_localizations', 'flutter_web_plugins', 'flutter_driver', 'flutter_test', 'sky_engine', 'integration_test']);

/** ELF dynamic symbols (name, value, size) and the address-to-file-offset mapping from the section table. */
function elfDynSyms(b: Uint8Array) {
  if (b.length < 52 || b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46) return undefined;
  const is64 = b[4] === 2, v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const P = (o: number) => (is64 ? Number(v.getBigUint64(o, true)) : v.getUint32(o, true));
  const shoff = P(is64 ? 40 : 32), es = v.getUint16(is64 ? 58 : 46, true), n = v.getUint16(is64 ? 60 : 48, true);
  const m = v.getUint16(18, true);
  const secs: { type: number; addr: number; off: number; size: number; link: number; entsize: number }[] = [];
  for (let i = 0; i < n && shoff + (i + 1) * es <= b.length; i++) {
    const o = shoff + i * es;
    secs.push(is64
      ? { type: v.getUint32(o + 4, true), addr: P(o + 16), off: P(o + 24), size: P(o + 32), link: v.getUint32(o + 40, true), entsize: P(o + 56) }
      : { type: v.getUint32(o + 4, true), addr: P(o + 12), off: P(o + 16), size: P(o + 20), link: v.getUint32(o + 24, true), entsize: P(o + 36) });
  }
  const toOff = (a: number) => { for (const s of secs) if (s.type !== 8 && s.addr && a >= s.addr && a < s.addr + s.size) return s.off + a - s.addr; return undefined; };
  const syms: { name: string; value: number; size: number }[] = [];
  const dyn = secs.find((s) => s.type === 11);
  if (dyn && secs[dyn.link]) {
    const str = secs[dyn.link], ent = is64 ? 24 : 16;
    for (let o = dyn.off + ent; o + ent <= dyn.off + dyn.size && o + ent <= b.length; o += ent) {
      const nameOff = v.getUint32(o, true);
      const value = is64 ? P(o + 8) : v.getUint32(o + 4, true), size = is64 ? P(o + 16) : v.getUint32(o + 8, true);
      let e = str.off + nameOff; while (e < b.length && b[e]) e++;
      syms.push({ name: new TextDecoder().decode(b.subarray(str.off + nameOff, e)), value, size });
    }
  }
  const machine = ({ 62: 'x86-64', 183: 'ARM64', 3: 'x86', 40: 'ARM', 243: 'RISC-V' } as Record<number, string>)[m] ?? `machine ${m}`;
  return { bits: is64 ? 64 : 32, machine, syms, toOff, secs };
}

export function isDartAot(b: Uint8Array): boolean { return !!elfDynSyms(b)?.syms.some((s) => s.name === '_kDartIsolateSnapshotData'); }

/** Every package:/dart: library name in the file, as the snapshot keeps them as plain text. */
export function dartLibraries(b: Uint8Array): string[] {
  const out = new Set<string>();
  const P = [0x70, 0x61, 0x63, 0x6b, 0x61, 0x67, 0x65, 0x3a], D = [0x64, 0x61, 0x72, 0x74, 0x3a];   // "package:", "dart:"
  const ok = (c: number) => (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || c === 0x5f || c === 0x2e || c === 0x2f || c === 0x2d;
  for (let i = 0; i < b.length - 8; i++) {
    if (b[i] !== 0x70 && b[i] !== 0x64) continue;
    const pat = b[i] === 0x70 ? P : D;
    let k = 0; while (k < pat.length && b[i + k] === pat[k]) k++;
    if (k !== pat.length) continue;
    let e = i + k; while (e < b.length && e - i < 300 && ok(b[e])) e++;
    const s = new TextDecoder('latin1').decode(b.subarray(i, e));
    if (/^(package:[A-Za-z_]\w*\/.+\.dart|dart:[a-z_]+(-patch)?(\/.+\.dart)?)$/.test(s)) out.add(s);
    i = e - 1;
  }
  return [...out].sort();
}

export function readDartAot(b: Uint8Array, withLibraries = true): DartAot | undefined {
  const elf = elfDynSyms(b);
  if (!elf || !elf.syms.some((s) => s.name === '_kDartIsolateSnapshotData')) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const snapshots: DartSnapshot[] = [];
  let buildId: string | undefined;
  for (const name of SYMBOLS) {
    const s = elf.syms.find((x) => x.name === name);
    if (!s) continue;
    const off = elf.toOff(s.value) ?? s.value;
    const snap: DartSnapshot = { symbol: name, offset: off, size: s.size };
    if (name === '_kDartSnapshotBuildId') {
      // An ELF note: name size, description size, type, "GNU\0", then the id.
      const nsz = v.getUint32(off, true), dsz = v.getUint32(off + 4, true), d = off + 12 + ((nsz + 3) & ~3);
      if (dsz > 0 && dsz <= 64 && d + dsz <= b.length) buildId = [...b.subarray(d, d + dsz)].map((x) => x.toString(16).padStart(2, '0')).join('');
    } else if (name.endsWith('Data') && off + 52 <= b.length && v.getUint32(off, true) === 0xdcdcf5f5) {
      const kind = Number(v.getBigInt64(off + 12, true));
      snap.kind = KINDS[kind] ?? `kind ${kind}`;
      snap.hash = new TextDecoder('latin1').decode(b.subarray(off + 20, off + 52));
      let e = off + 52; while (e < b.length && b[e] && e - off < 1100) e++;
      snap.features = new TextDecoder('latin1').decode(b.subarray(off + 52, e)).split(' ').filter(Boolean);
    }
    snapshots.push(snap);
  }
  const main = snapshots.find((s) => s.symbol === '_kDartIsolateSnapshotData' && s.hash) ?? snapshots.find((s) => s.hash);
  const features = main?.features ?? [];
  const libraries = withLibraries ? dartLibraries(b) : [];
  const counts = new Map<string, number>();
  for (const l of libraries) { const p = l.startsWith('dart:') ? 'dart:' + l.slice(5).split(/[-/]/)[0] : l.slice(8).split('/')[0]; counts.set(p, (counts.get(p) ?? 0) + 1); }
  const ownPackage = libraries.find((l) => /^package:\w+\/main\.dart$/.test(l))?.slice(8).split('/')[0];
  const packages: DartPackage[] = [...counts].map(([name, n]) => ({
    name, libraries: n,
    kind: name.startsWith('dart:') ? 'dart' as const : name === ownPackage ? 'own' as const : FLUTTER_SDK.has(name) ? 'flutter' as const : 'dependency' as const,
  })).sort((a, c) => c.libraries - a.libraries);
  return {
    bits: elf.bits, machine: elf.machine, buildId, snapshots, versionHash: main?.hash, features,
    compressedPointers: features.includes('compressed-pointers'),
    soundNullSafety: features.includes('null-safety') ? true : features.includes('no-null-safety') ? false : undefined,
    libraries, packages, ownPackage,
  };
}

/** The Dart version line the engine carries, e.g. 3.11.5 (stable) (Wed Apr 15 …) on "android_arm64". */
export function readFlutterEngine(b: Uint8Array): FlutterEngine {
  const t = new TextDecoder('latin1').decode(b);
  const m = /(\d+\.\d+\.\d+(?:-[\w.]+)?) \((stable|beta|dev|main|be)\) \(([^)]{6,60})\) on "([\w-]+)"/.exec(t);
  const out: FlutterEngine = m ? { dartVersion: m[1], channel: m[2], built: m[3], target: m[4] } : {};
  const c = /Android \([^)]*\) clang version [^\0]{1,200}/.exec(t);
  if (c) out.compiler = c[0];
  // GNU build id: a note (section type 7) whose owner is "GNU" and type 3.
  const elf = elfDynSyms(b), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (const s of elf?.secs ?? []) {
    if (s.type !== 7) continue;
    for (let o = s.off; o + 12 <= s.off + s.size;) {
      const nsz = v.getUint32(o, true), dsz = v.getUint32(o + 4, true), type = v.getUint32(o + 8, true), d = o + 12 + ((nsz + 3) & ~3);
      if (type === 3 && nsz === 4 && b[o + 12] === 0x47 && d + dsz <= b.length) { out.buildId = [...b.subarray(d, d + dsz)].map((x) => x.toString(16).padStart(2, '0')).join(''); break; }
      o = d + ((dsz + 3) & ~3);
    }
    if (out.buildId) break;
  }
  return out;
}

export interface FlutterAbi {
  abi: string;
  libapp?: { size: number; sha256: string }; libflutter?: { size: number; sha256: string };
  aot?: Omit<DartAot, 'libraries' | 'packages'>; engine?: FlutterEngine;
}
export interface FlutterApp { abis: FlutterAbi[]; libraries: string[]; packages: DartPackage[]; ownPackage?: string; dartVersion?: string; versionHash?: string }

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** A Flutter app inside an APK (or any zip with lib/<abi>/libapp.so): per ABI the libraries with their SHA-256, the
 *  snapshot and engine facts; the Dart library list from the first ABI. read(path) returns a file's bytes. */
export async function flutterFromPaths(paths: string[], read: (p: string) => Promise<Uint8Array | undefined>): Promise<FlutterApp | undefined> {
  const abis = [...new Set(paths.map((p) => /^lib\/([^/]+)\/(libapp|libflutter)\.so$/.exec(p)?.[1]).filter((x): x is string => !!x))].sort();
  if (!abis.length) return undefined;
  const out: FlutterApp = { abis: [], libraries: [], packages: [] };
  for (const abi of abis) {
    const a: FlutterAbi = { abi };
    const app = paths.includes(`lib/${abi}/libapp.so`) ? await read(`lib/${abi}/libapp.so`) : undefined;
    if (app) {
      a.libapp = { size: app.length, sha256: hex(await crypto.subtle.digest('SHA-256', app as unknown as ArrayBuffer)) };
      const r = readDartAot(app, out.libraries.length === 0);
      if (r) {
        const { libraries, packages, ...rest } = r; a.aot = rest;
        if (!out.libraries.length && libraries.length) { out.libraries = libraries; out.packages = packages; out.ownPackage = r.ownPackage; }
        out.versionHash ??= r.versionHash;
      }
    }
    const eng = paths.includes(`lib/${abi}/libflutter.so`) ? await read(`lib/${abi}/libflutter.so`) : undefined;
    if (eng) {
      a.libflutter = { size: eng.length, sha256: hex(await crypto.subtle.digest('SHA-256', eng as unknown as ArrayBuffer)) };
      a.engine = readFlutterEngine(eng);
      out.dartVersion ??= a.engine.dartVersion;
    }
    out.abis.push(a);
  }
  return out;
}
