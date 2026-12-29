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
 * Java archives and class files from disk, and Java source for one class through Vineflower
 * (run locally, no shell). Nothing from the archive is run.
 */
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { MB } from '../src/core/inflate';
import { named, NotRead, Zip, type Part } from '../src/core/zip';
import { analyzeJar, parseClass, type JarReport } from '../src/core/java';
import { readFileSync as rawRead } from './rawFs';
import { runFolder } from './runFolder';
import { CHANGED, ownCopy } from './targets';

const MAX_CLASSES = 50_000;
// The classes of an archive are all in memory while it is looked over: the largest real JARs unpack to a few hundred MB. A class is far below a MB as a
// rule, and MANIFEST.MF names every class of a signed archive, some 150 bytes each. The source of one class needs it and its inner classes only.
const JAR_ALL = 1024 * MB, CLASS_MOST = 64 * MB, MANIFEST_MOST = 16 * MB, SOURCE_ALL = 256 * MB;

export async function inspectJava(path: string): Promise<JarReport & { kind: 'jar' | 'class' }> {
  const bytes = new Uint8Array(rawRead(path));
  if (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe) {
    return { kind: 'class', ...analyzeJar([{ path, bytes }]) };
  }
  const zip = await Zip.open(bytes, JAR_ALL);
  const classEntries = Object.values(zip.files).filter((f) => !f.dir && f.name.endsWith('.class') && !f.name.startsWith('META-INF/versions/'));
  const files: Array<{ path: string; bytes: Uint8Array }> = [], unread: string[] = [];
  const read = async <T>(f: () => Promise<T>) => { try { return await f(); } catch (e) { if (!(e instanceof NotRead)) throw e; unread.push(e.message); return undefined; } };
  for (const f of classEntries.slice(0, MAX_CLASSES)) { const b = await read(() => zip.bytes(f, CLASS_MOST)); if (b) files.push({ path: f.name, bytes: b }); }
  const mf = zip.file('META-INF/MANIFEST.MF');
  const report = analyzeJar(files, mf ? await read(() => zip.text(mf, MANIFEST_MOST)) : undefined);
  // What was not read is said first, and the findings are not those of the whole archive.
  if (unread.length) {
    report.failed.unshift(...named(unread));
    report.findings.unshift({ id: 'not-read', severity: 'medium', title: 'Part of the archive was not read', detail: `${unread.length.toLocaleString('en-US')} part(s) were not read. What they do is not found here, so what is missing may still be there.`, locations: named(unread, 12) });
  }
  if (classEntries.length > MAX_CLASSES) report.failed.push(`Only the first ${MAX_CLASSES} of ${classEntries.length} classes were read.`);
  return { kind: 'jar', ...report };
}

export function findVineflower(): string | null {
  for (const d of ['/opt/re-tools', join(homedir(), 'tools'), join(homedir(), '.local', 'share')]) {
    try { const f = readdirSync(d).filter((n) => /^vineflower.*\.jar$/i.test(n)).sort().pop(); if (f) return join(d, f); } catch { /* not there */ }
  }
  return null;
}

export const javaCacheRoot = () => join(homedir(), 'Documents', 'File Lens', 'Java source cache');

type SourceRequest = { path: string; sha256: string; className: string; cacheRoot?: string };
type Source = { className: string; code: string; cached: boolean };
/** Every letter a class can have in an Android app: many shortened apps use other alphabets. No quotes, no slashes, nothing invisible. */
const CLASS_NAME = /^[\w.$\-\u00a1-\u1fff\u2010-\u2027\u2030-\ud7ff\ue000-\uffef\u{10000}-\u{10ffff}]{1,400}$/u;
/** "a.b.Outer$Inner" is read with its outer class. A $ in the package ("j$.time.Instant") or at the beginning of a name belongs to it. */
const outerOf = (name: string) => name.replace(/(?<=[^.])\$[^.]*$/, '');
/** The file a class is kept in. On Windows and Mac names that differ in capitals only (a.A and a.a, usual in shortened apps) would be one file. */
const keptAs = (name: string) => `${process.platform === 'linux' && Buffer.byteLength(name) < 200 ? name : `${name.slice(0, 60)}.${createHash('sha256').update(name).digest('hex').slice(0, 16)}`}.java`;
/** The file of a request, when it still is the one with that fingerprint. */
function fileOf(opts: SourceRequest): Buffer {
  const bytes = rawRead(opts.path); if (createHash('sha256').update(bytes).digest('hex') !== opts.sha256) throw new Error(CHANGED); return bytes;
}
const isClass = (bytes: Uint8Array) => bytes[0] === 0xca && bytes[1] === 0xfe;
const entryOf = (className: string) => `${className.replace(/\./g, '/')}.class`;
/** The class in a .class file, or null when File Lens can't read its name. */
const nameIn = (bytes: Uint8Array) => { try { return parseClass(new Uint8Array(bytes)).name; } catch { return null; } };
/** Is there a class of exactly this name in the JAR, or is the .class file that one? */
async function inFile(opts: SourceRequest): Promise<boolean> {
  const bytes = fileOf(opts); return isClass(bytes) ? nameIn(bytes) === opts.className : !!(await Zip.open(bytes, SOURCE_ALL)).file(entryOf(opts.className));
}
/**
 * Source that was made before is kept by the file's SHA-256. The source of the outer class answers for a class in it when `holds` says that it is there.
 * Otherwise `make` returns the source and which class it is, with an empty folder of its own to work in. It must read the file with that SHA-256.
 */
async function kept(opts: SourceRequest, holds: (code: string) => boolean | Promise<boolean>, make: (outer: string, work: string) => Promise<{ className: string; code: string; keep?: boolean }>): Promise<Source> {
  if (!CLASS_NAME.test(opts.className)) throw new Error('Bad class name.');
  if (!/^[0-9a-f]{64}$/.test(opts.sha256)) throw new Error('Bad SHA-256.');
  const root = opts.cacheRoot ?? javaCacheRoot(), dir = join(root, opts.sha256), outer = outerOf(opts.className);
  for (const className of [opts.className, outer]) {
    const f = join(dir, keptAs(className)); if (!existsSync(f)) continue;
    const code = readFileSync(f, 'utf8'); if (className === opts.className || await holds(code)) return { className, code, cached: true };
  }
  const work = runFolder(root);
  try {
    const { className, code, keep = true } = await make(outer, work), f = join(dir, keptAs(className));
    if (keep) { const part = `${f}.${randomUUID()}.tmp`; mkdirSync(dir, { recursive: true }); writeFileSync(part, code); renameSync(part, f); } // whole or not at all
    return { className, code, cached: false };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Java source of one class (with its inner classes) from a JAR or a .class file. A class without a name of its own can't be told from the source: the file says whether it has it. */
export const javaSource = (opts: SourceRequest & { vineflower: string }): Promise<Source> => kept(opts, (code) => (nameless(opts.className) ? inFile(opts) : declares(code, opts.className)), async (top, work) => {
  const input = join(work, 'in'), output = join(work, 'out');
  mkdirSync(input); mkdirSync(output);
  const internal = top.replace(/\./g, '/');
  const bytes = fileOf(opts), names: string[] = [];
  if (isClass(bytes)) {
    const has = nameIn(bytes); if (has !== null && has !== opts.className) throw new Error(`No class named ${opts.className}.`);
    writeFileSync(join(input, `${internal.split('/').pop()}.class`), bytes);
    names.push(`${internal.split('/').pop()}.class`);
  } else {
    const zip = await Zip.open(bytes, SOURCE_ALL); if (!zip.file(entryOf(opts.className))) throw new Error(`No class named ${opts.className}.`);
    for (const f of Object.values(zip.files) as Part[]) {
      if (f.dir || !(f.name === `${internal}.class` || f.name.startsWith(`${internal}$`))) continue;
      const local = f.name.split('/').pop()!;
      writeFileSync(join(input, local), await zip.bytes(f, CLASS_MOST));
      names.push(local);
    }
  }
  if (!names.length) throw new Error(`No class named ${top}.`);
  await new Promise<void>((resolve, reject) => {
    execFile('java', ['-jar', opts.vineflower, '--silent', ...names.map((n) => join(input, n)), output], { timeout: 180_000, maxBuffer: 64 << 20 }, (err, _o, stderr) => (err ? reject(new Error(`Vineflower failed: ${(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`)) : resolve()));
  });
  const produced = readdirSync(output, { recursive: true }).map(String).filter((n) => n.endsWith('.java'));
  const main = produced.find((n) => n.endsWith(`${internal.split('/').pop()}.java`)) ?? produced[0];
  if (!main) throw new Error('Vineflower produced no source.');
  return { className: top, code: readFileSync(join(output, main), 'utf8') };
});

/** What Java source is made of: comments, texts (""" too), single letters in quotes, words, and every other sign by itself. */
const JAVA = /\/\/.*|\/\*[^]*?(?:\*\/|$)|"""(?:\\[^]|[^\\])*?(?:"""|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|([\p{ID_Start}\p{Sc}\p{Pc}][\p{ID_Continue}\p{Sc}\p{Pc}]*)|[^\s]/gu;
/**
 * The classes in a Java source by their full names ("Outer$Inner$Deep", without the package). A class inside a method, or inside a class without a name,
 * isn't in the list: its real name (Outer$1Local) can't be told from the text.
 */
export function classesIn(code: string): Set<string> {
  const found = new Set<string>(), open: (string | null)[] = []; // for every { that is open: the class whose body it is, or null for any other
  let coming: { name: string | null; round: number; sure: boolean } | null = null, kind = '', round = 0, last = '';
  for (const [t, word] of code.matchAll(JAVA)) {
    if (t.startsWith('//') || t.startsWith('/*')) continue;
    if (word && kind) {
      const holder = open.length ? open[open.length - 1] : '';
      coming = { name: holder === null ? null : holder ? `${holder}$${word}` : word, round, sure: kind !== 'record' }; kind = '';
    } else {
      if (coming && !coming.sure) { if (t === '(' || t === '<') coming.sure = true; else coming = null; } // "record" can be a name like any other
      kind = last !== '.' && /^(?:class|interface|enum|record)$/.test(t) ? t : ''; // and "Outer.class" is a value
      if (t === '(') round++; else if (t === ')') round--; else if (t === ';') coming = null; else if (t === '}') open.pop();
      else if (t === '{') {
        const body = coming?.round === round ? coming : null; open.push(body?.name ?? null);
        if (body) { if (body.name) found.add(body.name); coming = null; }
      }
    }
    last = t;
  }
  return found;
}
/** Is a class of exactly that name in this source? */
const declares = (code: string, className: string) => classesIn(code).has(className.replace(/^.*\./, ''));
/** Outer$1 or Outer$1Local. */
const nameless = (className: string) => /\$\d/.test(className);
/**
 * On Windows jadx is a .bat. The command processor that has to start it changes a path with a % in it, and when the .bat is ended Java goes on
 * unseen. So Java is started there without it, the way the .bat does, when jadx's own program lies beside it as usual.
 */
function jadxStart(jadx: string, args: string[]): { file: string; args: string[]; shell: boolean } {
  if (process.platform !== 'win32') return { file: jadx, args, shell: false };
  const lib = join(dirname(jadx), '..', 'lib'), q = (x: string) => `"${x}"`;
  if (!existsSync(lib) || !readdirSync(lib).some((n) => /^jadx.*\.jar$/i.test(n))) return { file: q(jadx), args: args.map(q), shell: true };
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java', options = ['-XX:+IgnoreUnrecognizedVMOptions', '-XX:MaxRAMPercentage=70.0', '-Djdk.util.zip.disableZip64ExtraFieldValidation=true'];
  return { file: java, args: [...options, '-cp', join(lib, '*'), 'jadx.cli.JadxCLI', ...args], shell: false };
}

/** Java source of one class (with its inner classes) from an Android app or a DEX file, by jadx. It reads the whole app and writes only this class. */
export const androidSource = (opts: SourceRequest & { jadx: string }): Promise<Source> => kept(opts, (code) => declares(code, opts.className), async (_outer, work) => {
  // jadx is asked for the class as it was named: it knows whether the outer class is still in the app.
  const app = await ownCopy(opts.path, opts.sha256, join(work, 'app'));
  const asked = opts.className, file = join(work, 'source.java'), args = ['--no-res', '--single-class', asked, '--single-class-output', file, '--output-dir', join(work, 'out'), app];
  const start = jadxStart(opts.jadx, args);
  const { said, late, well } = await new Promise<{ said: string; late: boolean; well: boolean }>((done) => {
    execFile(start.file, start.args, { shell: start.shell, timeout: 300_000, maxBuffer: 64 << 20 }, (err, out, errors) => done({ said: `${out}\n${errors}${err && !out && !errors ? err.message : ''}`, late: !!err?.killed, well: !err }));
  });
  if (late) throw new Error(`jadx was stopped after 5 minutes without the source of ${asked}.`);
  const code = existsSync(file) ? readFileSync(file, 'utf8') : '';
  // jadx also reports a failure when a part of the class could not be turned into Java; the source says where. Any other failure can have cut it off.
  if (/\}\s*$/.test(code) && (well || /finished with errors, count/i.test(said))) {
    const parent = /parent class will be saved: (\S+)/i.exec(said)?.[1]; if (!parent) return { className: asked, code };
    // jadx shows a class without a package in one called "defpackage", and gives new names to some. Under a name nobody can ask for it isn't kept.
    const named = [parent, parent.replace(/^defpackage\./, '')].find((p) => asked.startsWith(`${p}$`)); return { className: named ?? parent, code, keep: !!named };
  }
  if (/class not found/i.test(said)) throw new Error(`No class named ${asked}.`);
  throw new Error(`jadx made no source of ${asked}. ${said.split('\n').map((l) => l.trim()).filter(Boolean).slice(-3).join(' ')}`.trim());
});

export { parseClass };
