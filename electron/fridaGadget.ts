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
 * Frida tracing for Android apps on a phone that is not rooted. File Lens makes a "traceable
 * copy" of an app: the Frida gadget library is added and loaded from the app's own startup class,
 * then the APK is rebuilt and signed with a File Lens key. Installed in place of the original,
 * the copy waits at startup until File Lens attaches and loads its trace script
 * (electron/frida/trace.js), which reports network, files, commands, code loading, crypto,
 * device data, WebView use and messages to other apps.
 *
 * Needs: apktool, zipalign and apksigner (Android build-tools), keytool (Java), and Python with
 * the frida module; the gadget of the same version is downloaded once from Frida's releases.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { MB } from '../src/core/inflate';
import { claimed, Zip } from '../src/core/zip';
import { decodeAndroidManifest } from '../src/features/apk-lens/lib/decodeAndroidManifest';

export type TraceEvent = { kind: string; api: string; detail: string; count: number; first: number; last: number; stack: string[]; caller?: string; value?: string };

// Of one APK: the manifest (under 1 MB in real apps) and the DEX files, one at a time, until the start class is found (the largest real app measured unpacks to
// 236 MB as a whole). Every part of it is packed again by repack.py, so what the whole app says it unpacks to has an end too: it is written to disk.
const APK_ALL = 2048 * MB, MANIFEST_MOST = 16 * MB, DEX_MOST = 256 * MB, PACK_MOST = 4096 * MB;

const toolsRoot = () => join(homedir(), 'Documents', 'File Lens', 'tools');

function which(names: string[], extraDirs: string[] = []): string | null {
  const dirs = [...extraDirs, ...(process.env.PATH ?? '').split(delimiter)];
  for (const d of dirs) for (const n of names) {
    for (const ext of process.platform === 'win32' ? ['.exe', '.bat', '.cmd', ''] : ['']) {
      const p = join(d, n + ext);
      if (d && existsSync(p)) return p;
    }
  }
  return null;
}

function buildToolsDirs(): string[] {
  const sdks = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'Android', 'Sdk'), join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk'), '/usr/lib/android-sdk'].filter(Boolean) as string[];
  const out: string[] = [];
  for (const s of sdks) {
    const bt = join(s, 'build-tools');
    if (existsSync(bt)) out.push(...readdirSync(bt).sort().reverse().map((v) => join(bt, v)));
  }
  return out;
}

function exec(cmd: string, args: string[], opts: { timeout?: number; env?: NodeJS.ProcessEnv; cwd?: string } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    // .bat/.cmd launchers (apktool, apksigner on Windows) need a shell.
    const shell = process.platform === 'win32' && /\.(bat|cmd)$/i.test(cmd);
    execFile(cmd, args, { timeout: opts.timeout ?? 600000, maxBuffer: 64 * 1024 * 1024, env: opts.env ?? process.env, cwd: opts.cwd, shell }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${basename(cmd)} failed: ${String(stderr || err.message).trim().split('\n').slice(-6).join('\n')}`));
      else resolve(String(stdout));
    });
  });
}

export type FridaTools = { python: string | null; frida: string | null; baksmali: string | null; smali: string | null; zipalign: string | null; apksigner: string | null; keytool: string | null; missing: string[] };

let cachedPython: { python: string; version: string } | null | undefined;
async function findFridaPython(): Promise<{ python: string; version: string } | null> {
  if (cachedPython !== undefined) return cachedPython;
  const candidates = [
    process.env.FILELENS_FRIDA_PYTHON,
    join(homedir(), '.local', 'share', 'pipx', 'venvs', 'frida-tools', 'bin', 'python'),
    join(homedir(), 'pipx', 'venvs', 'frida-tools', 'Scripts', 'python.exe'),
    which(['python3']), which(['python']),
  ].filter((p): p is string => !!p && existsSync(p));
  for (const python of candidates) {
    try { const v = (await exec(python, ['-I', '-c', 'import frida;print(frida.__version__)'], { timeout: 20000 })).trim(); if (v) return (cachedPython = { python, version: v }); } catch { /* next */ }
  }
  return (cachedPython = null);
}

export async function fridaTools(): Promise<FridaTools> {
  const bt = buildToolsDirs();
  const py = await findFridaPython();
  const t: FridaTools = {
    python: py?.python ?? null, frida: py?.version ?? null,
    baksmali: which(['baksmali']), smali: which(['smali']), zipalign: which(['zipalign'], bt), apksigner: which(['apksigner'], bt), keytool: which(['keytool'], process.env.JAVA_HOME ? [join(process.env.JAVA_HOME, 'bin')] : []),
    missing: [],
  };
  if (!t.frida) t.missing.push('Python with the frida module (pip install frida)');
  if (!t.baksmali || !t.smali) t.missing.push('smali and baksmali');
  if (!t.zipalign) t.missing.push('zipalign (Android build-tools)');
  if (!t.apksigner) t.missing.push('apksigner (Android build-tools)');
  if (!t.keytool) t.missing.push('keytool (Java)');
  return t;
}

const GADGET_ARCH: Record<string, string> = { 'arm64-v8a': 'arm64', 'armeabi-v7a': 'arm', armeabi: 'arm', x86_64: 'x86_64', x86: 'x86' };

/** The Frida gadget for this ABI and version, downloaded once to Documents/File Lens/tools. */
export async function gadgetLibrary(version: string, abi: string, python: string): Promise<string> {
  const arch = GADGET_ARCH[abi];
  if (!arch) throw new Error(`No Frida gadget for ${abi}.`);
  const dir = join(toolsRoot(), 'frida-gadget', version);
  const out = join(dir, `libfrida-gadget-${arch}.so`);
  if (existsSync(out)) return out;
  mkdirSync(dir, { recursive: true });
  const url = `https://github.com/frida/frida/releases/download/${version}/frida-gadget-${version}-android-${arch}.so.xz`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download the Frida gadget (${res.status}) from ${url}`);
  const xz = `${out}.xz`;
  writeFileSync(xz, Buffer.from(await res.arrayBuffer()));
  // Python is already required for tracing; its lzma module unpacks .xz on every system.
  await exec(python, ['-I', '-c', 'import lzma,sys;open(sys.argv[2],"wb").write(lzma.open(sys.argv[1]).read())', xz, `${out}.part`]);
  renameSync(`${out}.part`, out);
  rmSync(xz, { force: true });
  return out;
}

/** The key File Lens signs traceable copies with, made once. */
async function signingKey(keytool: string): Promise<{ ks: string; pass: string; alias: string }> {
  const ks = join(toolsRoot(), 'filelens-trace-signing.jks');
  const k = { ks, pass: 'filelens-trace', alias: 'filelens' };
  if (!existsSync(ks)) {
    mkdirSync(dirname(ks), { recursive: true });
    await exec(keytool, ['-genkeypair', '-keystore', ks, '-storepass', k.pass, '-keypass', k.pass, '-alias', k.alias, '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=File Lens traceable copy']);
  }
  return k;
}

/** Adds `System.loadLibrary("frida-gadget")` at the start of the class's static initializer. */
export function injectLoadLibrary(smali: string): string {
  const load = '    const-string v0, "frida-gadget"\n\n    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V\n';
  const m = /^\.method static constructor <clinit>\(\)V\n(\s*)\.(locals|registers) (\d+)\n/m.exec(smali);
  if (m) {
    const n = Math.max(1, Number(m[3]));
    return smali.replace(m[0], `.method static constructor <clinit>()V\n${m[1]}.${m[2]} ${n}\n\n${load}`);
  }
  const method = `\n.method static constructor <clinit>()V\n    .locals 1\n\n${load}\n    return-void\n.end method\n`;
  const firstMethod = smali.search(/^\.method /m);
  return firstMethod >= 0 ? smali.slice(0, firstMethod) + method.slice(1) + '\n' + smali.slice(firstMethod) : smali + method;
}

/** The class names a DEX file defines, as descriptors (Lcom/example/App;). */
export function dexClassDescriptors(dex: Buffer): Set<string> {
  const u32 = (o: number) => dex.readUInt32LE(o);
  const stringIdsOff = u32(0x3c), typeIdsOff = u32(0x44), classDefsSize = u32(0x60), classDefsOff = u32(0x64);
  const readString = (idx: number) => {
    let p = u32(stringIdsOff + idx * 4);
    while (dex[p] & 0x80) p++; // skip the ULEB128 length
    p++;
    const end = dex.indexOf(0, p);
    return dex.toString('utf8', p, end);
  };
  const out = new Set<string>();
  for (let i = 0; i < classDefsSize; i++) out.add(readString(u32(typeIdsOff + u32(classDefsOff + i * 32) * 4)));
  return out;
}

export type TraceableCopy = { package: string; versionName?: string; startClass: string; abi: string; files: string[]; dir: string; gadgetVersion: string; notes: string[] };

/**
 * Makes the traceable copy of an app from its APK files (base first, then splits).
 * The copy is written next to the originals in a "traceable" folder; nothing on the phone changes.
 */
export async function makeTraceableCopy(apks: string[], deviceAbis: string[], progress: (m: string) => void = () => {}): Promise<TraceableCopy> {
  const t = await fridaTools();
  if (t.missing.length) throw new Error(`Missing for tracing: ${t.missing.join('; ')}.`);
  const base = apks.find((a) => basename(a) === 'base.apk') ?? apks[0];
  const splits = apks.filter((a) => a !== base);
  const zip = await Zip.open(readFileSync(base), APK_ALL);
  const mf = decodeAndroidManifest((await zip.bytes(zip.file('AndroidManifest.xml')!, MANIFEST_MOST)).buffer as ArrayBuffer);
  if (mf.status !== 'decoded' || !mf.packageName) throw new Error('Could not read the app\'s manifest.');
  if (Object.keys(zip.files).some((n) => /^lib\/[^/]+\/libfrida-gadget\.so$/.test(n))) throw new Error(`This ${mf.packageName} already contains the Frida gadget: it is a traceable copy. Make the copy from the original app.`);
  const startClass = mf.application?.name ?? mf.application?.launcherActivity;
  if (!startClass) throw new Error('The app declares neither an Application class nor a launcher activity, so there is no place to load the gadget.');
  // The app runs with the first device ABI it has native code for; without native code, the device's first ABI.
  const libAbis = new Set<string>();
  for (const f of [base, ...splits]) {
    const z = f === base ? zip : await Zip.open(readFileSync(f), APK_ALL);
    if (Object.values(z.files).reduce((n, p) => n + claimed(p), 0) > PACK_MOST) throw new Error(`${basename(f)} says it unpacks to more than ${PACK_MOST / MB} MB, which File Lens does not pack again. No traceable copy was made.`);
    for (const name of Object.keys(z.files)) { const m = /^lib\/([^/]+)\/[^/]+\.so$/.exec(name); if (m) libAbis.add(m[1]); }
  }
  const abi = deviceAbis.find((a) => libAbis.has(a)) ?? deviceAbis[0];
  const notes: string[] = [];
  if (libAbis.size && !libAbis.has(abi)) notes.push(`The app has no native code for ${abi}.`);

  const outDir = join(dirname(base), 'traceable');
  const work = join(process.env.FILELENS_WORK_DIR ?? tmpdir(), `filelens-trace-${process.pid}-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  const repack = join(dirname(fridaRunnerPath()), 'repack.py');
  const jobs = String(Math.max(1, Math.min(8, cpus().length)));
  try {
    progress('Getting the Frida gadget…');
    const gadget = await gadgetLibrary(t.frida!, abi, t.python!);
    // Only the DEX file that defines the start class is disassembled and rebuilt; everything else is copied as it is.
    const descriptor = `L${startClass.replace(/\./g, '/')};`;
    let dexName: string | undefined;
    let dex: Buffer | undefined;
    for (const name of Object.keys(zip.files).filter((n) => /^classes\d*\.dex$/.test(n)).sort()) {
      const b = Buffer.from((await zip.bytes(zip.file(name)!, DEX_MOST)).buffer);
      if (dexClassDescriptors(b).has(descriptor)) { dexName = name; dex = b; break; }
    }
    if (!dexName || !dex) throw new Error(`The start class ${startClass} is not in the app's code.`);
    progress(`Disassembling ${dexName}…`);
    const dexFile = join(work, dexName);
    writeFileSync(dexFile, dex);
    dex = undefined;
    const smaliDir = join(work, 'smali');
    await exec(t.baksmali!, ['d', '-j', jobs, '-o', smaliDir, dexFile]);
    const classFile = join(smaliDir, `${startClass.replace(/\./g, '/')}.smali`);
    if (!existsSync(classFile)) throw new Error(`baksmali did not produce ${startClass}.`);
    writeFileSync(classFile, injectLoadLibrary(readFileSync(classFile, 'utf8')));
    progress(`Rebuilding ${dexName}…`);
    const newDex = join(work, `new-${dexName}`);
    const api = Math.max(15, Number(mf.minSdkVersion) || 15);
    await exec(t.smali!, ['a', '-j', jobs, '--api', String(api), '-o', newDex, smaliDir]);
    rmSync(smaliDir, { recursive: true, force: true });
    const config = join(work, 'gadget.config');
    // "wait": the app pauses at startup until File Lens attaches, so startup behaviour is traced too.
    writeFileSync(config, JSON.stringify({ interaction: { type: 'listen', address: '127.0.0.1', port: 27042, on_load: 'wait' } }));
    const key = await signingKey(t.keytool!);
    const files: string[] = [];
    progress('Packing and signing…');
    for (const src of [base, ...splits]) {
      const spec = join(work, 'spec.json');
      const unsigned = join(work, `unsigned-${basename(src)}`);
      writeFileSync(spec, JSON.stringify(src === base
        ? { src, out: unsigned, replace: { [dexName]: newDex }, add: { [`lib/${abi}/libfrida-gadget.so`]: gadget, [`lib/${abi}/libfrida-gadget.config.so`]: config } }
        : { src, out: unsigned }));
      await exec(t.python!, ['-I', repack, spec]);
      const aligned = join(work, `aligned-${basename(src)}`);
      await exec(t.zipalign!, ['-f', '-p', '4', unsigned, aligned]);
      const out = join(work, `signed-${basename(src)}`);
      await exec(t.apksigner!, ['sign', '--ks', key.ks, '--ks-pass', `pass:${key.pass}`, '--ks-key-alias', key.alias, '--out', out, aligned]);
      rmSync(`${out}.idsig`, { force: true });
      files.push(out);
    }
    progress('Checking the signature…');
    for (const f of files) await exec(t.apksigner!, ['verify', f]);
    // Only now beside the originals: a failure on the way leaves no half of a copy there.
    mkdirSync(outDir, { recursive: true });
    for (const [i, src] of [base, ...splits].entries()) { const out = join(outDir, basename(src)); copyFileSync(files[i], out); files[i] = out; }
    writeFileSync(join(outDir, 'traceable.json'), JSON.stringify({ package: mf.packageName, versionName: mf.versionName, startClass, dex: dexName, abi, gadget: t.frida, made: new Date().toISOString(), files: files.map((f) => basename(f)) }, null, 1));
    return { package: mf.packageName, versionName: mf.versionName, startClass, abi, files, dir: outDir, gadgetVersion: t.frida!, notes };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** A trace in progress: the runner process attached to the gadget through an adb port forward. */
export type TraceSession = { stop: () => Promise<{ events: TraceEvent[]; errors: string[]; ready?: Record<string, unknown> }>; attached: Promise<void> };

export async function startTrace(hostPort: number, scriptPath: string, runnerPath: string): Promise<TraceSession> {
  const t = await fridaTools();
  if (!t.python || !t.frida) throw new Error('Python with the frida module is needed (pip install frida).');
  const events = new Map<string, TraceEvent>();
  const errors: string[] = [];
  let ready: Record<string, unknown> | undefined;
  let finished = false;
  let resolveAttached!: () => void, rejectAttached!: (e: Error) => void;
  const attached = new Promise<void>((res, rej) => { resolveAttached = res; rejectAttached = rej; });
  // The gadget starts listening a moment after the app starts; retry the attach for ~20 s.
  let child: ChildProcess | null = null;
  const done = new Promise<void>((resolveDone) => {
    const tryAttach = (attempt: number) => {
      const c = spawn(t.python!, ['-I', runnerPath, `127.0.0.1:${hostPort}`, scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
      child = c;
      let buf = '';
      let gotAttached = false;
      let retrying = false;
      c.stdout!.on('data', (d: Buffer) => {
        buf += d.toString();
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let m: Record<string, unknown>;
          try { m = JSON.parse(line); } catch { continue; }
          if (m.type === 'attached') { gotAttached = true; resolveAttached(); }
          else if (m.type === 'ready') ready = m;
          else if (m.type === 'events' || m.type === 'final') {
            for (const e of (m.events as TraceEvent[]) ?? []) events.set(`${e.kind}|${e.api}|${e.detail}`, { ...events.get(`${e.kind}|${e.api}|${e.detail}`), ...e });
            for (const [k, count, last] of (m.counts as [string, number, number][]) ?? []) { const e = events.get(k); if (e) { e.count = count; e.last = last; } }
          } else if (m.type === 'fatal') {
            if (!gotAttached && attempt < 20 && /reach the gadget|refused|closed|no process/i.test(String(m.error))) retrying = true;
            else errors.push(String(m.error));
          } else if (m.type === 'script-error') errors.push(`Trace script: ${m.description}`);
          else if (m.type === 'detached' && m.reason !== 'application-requested') errors.push(`The app ended the trace (${m.reason})${m.crash ? `: ${String(m.crash).slice(0, 300)}` : ''}`);
        }
      });
      c.stderr!.on('data', (d: Buffer) => { const s = d.toString().trim(); if (s && !retrying) errors.push(s.slice(0, 500)); });
      c.on('close', () => {
        if (retrying && !finished) { setTimeout(() => tryAttach(attempt + 1), 1000); return; }
        if (!gotAttached) rejectAttached(new Error(errors[errors.length - 1] ?? 'Could not attach to the app. Is the traceable copy installed?'));
        resolveDone();
      });
    };
    tryAttach(0);
  });
  return {
    attached,
    stop: async () => {
      finished = true;
      const c = child as ChildProcess | null;
      if (c && c.exitCode === null) { c.stdin?.write('stop\n'); c.stdin?.end(); }
      await Promise.race([done, new Promise((r) => setTimeout(r, 15000))]);
      if (c && c.exitCode === null) c.kill();
      return { events: [...events.values()].sort((a, b) => a.first - b.first), errors: [...new Set(errors)], ready };
    },
  };
}

let fridaDir: string | null = null;
/** Set by the app or agent: the folder with trace.bundle.js, runner.py and repack.py. */
export function setFridaDir(dir: string): void { fridaDir = dir; }
function fridaRunnerPath(): string {
  if (!fridaDir) throw new Error('The Frida scripts folder is not set.');
  return join(fridaDir, 'runner.py');
}
export function fridaScriptPaths(): { script: string; runner: string } {
  return { script: join(dirname(fridaRunnerPath()), 'trace.bundle.js'), runner: fridaRunnerPath() };
}
