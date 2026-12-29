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
import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { androidSource, classesIn, findVineflower, inspectJava, javaSource } from './javaInspect';

const VF = '/opt/re-tools/vineflower-1.12.0.jar';
const cache = mkdtempSync(join(tmpdir(), 'fl-javasrc-')), hash = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
afterAll(() => rmSync(cache, { recursive: true, force: true }));

describe.skipIf(!existsSync(VF))('Vineflower\'s own JAR', () => {
  it('reads every class (count from unzip) and the manifest', async () => {
    const listed = execFileSync('unzip', ['-Z1', VF], { encoding: 'utf8' }).split('\n').filter((n) => n.endsWith('.class') && !n.startsWith('META-INF/versions/'));
    const r = await inspectJava(VF);
    expect(r.kind).toBe('jar');
    expect(r.classes).toHaveLength(listed.length);
    expect(r.failed).toEqual([]);
    expect(r.manifest['Main-Class']).toBe('org.jetbrains.java.decompiler.main.decompiler.ConsoleDecompiler');
    expect(r.findings.map((f) => f.id)).toContain('java-reflection');
  });
  it('gives Java source for one class through Vineflower and saves it', async () => {
    const vf = findVineflower();
    expect(vf).toBe(VF);
    const opts = { path: VF, sha256: hash(readFileSync(VF)), className: 'org.jetbrains.java.decompiler.main.decompiler.ConsoleDecompiler', vineflower: vf!, cacheRoot: cache };
    const r = await javaSource(opts);
    expect(r.code).toContain('public class ConsoleDecompiler');
    expect((await javaSource(opts)).cached).toBe(true);
    await expect(javaSource({ ...opts, className: 'no.such.Clazz' })).rejects.toThrow('No class named'); await expect(javaSource({ ...opts, className: `${opts.className}$Gone` })).rejects.toThrow(`No class named ${opts.className}$Gone.`);
    await expect(javaSource({ ...opts, sha256: 'c'.repeat(64) })).rejects.toThrow(/changed or replaced meanwhile/); // kept under a fingerprint it doesn't have
  }, 120_000);
});

describe('one class from a JAR, by the kept source', () => {
  /** A class file with nothing in it but its name. */
  const classFile = (name: string) => { const n = Buffer.from(name.replace(/\./g, '/')); return Buffer.concat([Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52, 0, 3, 7, 0, 2, 1, n.length >> 8, n.length & 255]), n, Buffer.from([0, 0x20, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])]); };
  const kept = (bytes: Buffer, name: string) => { const dir = mkdtempSync(join(tmpdir(), 'fl-jar-')), path = join(dir, name), sha256 = hash(bytes), of = join(dir, 'cache', sha256); writeFileSync(path, bytes); mkdirSync(of, { recursive: true }); writeFileSync(join(of, 'p.A.java'), 'class A { class In {} }'); return { path, ask: (className: string) => javaSource({ path, sha256, className, vineflower: '/no/such.jar', cacheRoot: join(dir, 'cache') }) }; };
  it('answers for a class without a name of its own only when the file has exactly that one', async () => {
    const zip = new JSZip(); for (const n of ['p.A', 'p.A$In', 'p.A$1', 'p.A$1Local', 'p.A$In$2']) zip.file(`${n.replace(/\./g, '/')}.class`, classFile(n));
    const jar = kept(await zip.generateAsync({ type: 'nodebuffer' }), 'x.jar'), source = { className: 'p.A', code: 'class A { class In {} }', cached: true };
    for (const n of ['p.A', 'p.A$In', 'p.A$1', 'p.A$1Local', 'p.A$In$2']) expect(await jar.ask(n), n).toEqual(source);
    for (const n of ['p.A$2', 'p.A$1Loca', 'p.A$1Local2', 'p.A$In$1', 'p.A$1$1', 'p.a$1']) await expect(jar.ask(n), n).rejects.toThrow(`No class named ${n}.`);
    writeFileSync(jar.path, 'another one'); await expect(jar.ask('p.A$1')).rejects.toThrow(/changed or replaced meanwhile/);
    const one = kept(classFile('p.A$1'), 'A$1.class'); expect(await one.ask('p.A$1')).toEqual(source); await expect(one.ask('p.A$2')).rejects.toThrow('No class named p.A$2.');
  });
});

describe.skipIf(process.platform === 'win32')('one class from an Android app', () => {
  /** Stands in for jadx: writes down how it was called and does what its answer file says. */
  const jadx = (body: string) => { const dir = mkdtempSync(join(tmpdir(), 'fl-jadx-')), file = join(dir, 'jadx'); writeFileSync(file, `#!/bin/sh\nfor a in "$@"; do echo "$a"; done > "${dir}/called"\nwhile [ "$1" != --single-class-output ]; do shift; done; out="$2"\n${body}\n`); chmodSync(file, 0o755); return { file, called: () => readFileSync(join(dir, 'called'), 'utf8').trim().split('\n') }; };
  // Every app is a small file of its own.
  const app = (name: string) => { const dir = join(cache, `app ${name}`), path = join(dir, 'my app.apk'); mkdirSync(dir, { recursive: true }); writeFileSync(path, `app ${name}`); return { path, sha256: hash(`app ${name}`) }; }, keptOf = (name: string) => join(cache, hash(`app ${name}`));
  const ask = (j: { file: string }, className: string, name: string) => androidSource({ ...app(name), className, jadx: j.file, cacheRoot: cache });

  it('asks jadx for that class only, with its inner classes, and keeps the source', async () => {
    const j = jadx('echo "WARN - Input class is inner, parent class will be saved: com.example.Main"; echo "class Main { enum Other {} }" > "$out"'), r = await ask(j, 'com.example.Main$Inner', 'a');
    expect(r).toEqual({ className: 'com.example.Main', code: 'class Main { enum Other {} }\n', cached: false });
    expect(j.called()).toEqual(expect.arrayContaining(['--no-res', '--single-class', 'com.example.Main$Inner'])); expect(j.called().at(-1)).toMatch(/run-\d+-.*\/my app\.apk$/);
    for (const name of ['com.example.Main', 'com.example.Main$Other']) expect(await ask(jadx('exit 1'), name, 'a')).toEqual({ ...r, cached: true });
  });
  it('does not take the kept outer class for one that is not in it', async () => {
    const saved = (parent: string, code: string) => jadx(`echo 'WARN - Input class is inner, parent class will be saved: ${parent}'; echo '${code}' > "$out"`), gone = jadx('echo "ERROR - Incorrect arguments: Input class not found"; exit 1');
    await ask(jadx(`echo 'class A { class In {} Object x = new Object() {}; }' > "$out"`), 'p.A', '3'); expect(await ask(gone, 'p.A$In', '3')).toMatchObject({ className: 'p.A', cached: true });
    for (const name of ['p.A$Gone', 'p.A$I', 'p.A$1', 'p.A$']) await expect(ask(gone, name, '3')).rejects.toThrow(`No class named ${name}.`);
    // Which class it was is what jadx says: here the outer one is p.B$C, not p.B.
    expect(await ask(saved('p.B$C', 'class B$C {}'), 'p.B$C$D', '3')).toMatchObject({ className: 'p.B$C' }); await expect(ask(gone, 'p.B', '3')).rejects.toThrow('No class named p.B.');
    expect(await ask(saved('defpackage.x1', 'class x1 { class y {} }'), 'x1$y', '3')).toMatchObject({ className: 'x1' }); expect((await ask(gone, 'x1', '3')).cached).toBe(true);
    expect(await ask(saved('p.Cdo', 'class Cdo {}'), 'p.do$x', '3')).toMatchObject({ className: 'p.Cdo', cached: false }); expect(readdirSync(keptOf('3')).sort()).toEqual(['p.A.java', 'p.B$C.java', 'x1.java']); // a new name from jadx, not kept
  });
  it('goes by the whole name of a class, and by code only', async () => {
    const gone = jadx('echo "ERROR - Incorrect arguments: Input class not found"; exit 1'), code = 'class A { /* class Said {} */ String s = "class Quoted {"; class In { class Deep {} } void f() { class Local {} } }';
    await ask(jadx(`echo '${code}' > "$out"`), 'p.A', '6'); for (const name of ['p.A$In', 'p.A$In$Deep']) expect((await ask(gone, name, '6')).cached, name).toBe(true);
    for (const name of ['p.A$Deep', 'p.A$Said', 'p.A$Quoted', 'p.A$Local', 'p.A$In$In', 'p.A$A']) await expect(ask(gone, name, '6'), name).rejects.toThrow(`No class named ${name}.`);
  });
  it('reads the app with that fingerprint, also when it is swapped while jadx is at it, and leaves nothing behind', async () => {
    const it7 = app('7'), swap = jadx(`echo 'app 8' > '${it7.path}'; for a; do last="$a"; done; echo "class A { /* $(cat "$last") */ }" > "$out"`), of = { ...it7, className: 'p.A', cacheRoot: cache };
    expect((await androidSource({ ...of, jadx: swap.file })).code).toBe('class A { /* app 7 */ }\n');
    await expect(androidSource({ ...of, className: 'p.B', jadx: swap.file })).rejects.toThrow(/changed or replaced meanwhile/); // now it is another one
    expect(readdirSync(cache).filter((n) => n.startsWith('run-'))).toEqual([]);
  });
  it('knows an inner class whose outer class is no longer in the app, and does not take it for that one', async () => {
    const j = jadx('echo "class Main\\$Inner {}" > "$out"'); expect(await ask(j, 'com.example.Main$Inner', 'f')).toEqual({ className: 'com.example.Main$Inner', code: 'class Main$Inner {}\n', cached: false });
    expect((await ask(jadx('exit 1'), 'com.example.Main$Inner', 'f')).cached).toBe(true);
    await expect(ask(jadx('echo "ERROR - Incorrect arguments: Input class not found: com.example.Main"; exit 1'), 'com.example.Main', 'f')).rejects.toThrow('No class named com.example.Main.');
  });
  it('takes the names shortened apps really have: a $ in the package, other alphabets, capitals that make the difference', async () => {
    const names = ['j$.time.Instant', '$r8$x', 'com.example.ϯ', 'com.example.ﭨ', 'A.a', 'A.A', 'a.a', `com.example.${'x'.repeat(300)}`];
    for (const [i, name] of names.entries()) expect(await ask(jadx(`echo "{${i}}" > "$out"`), name, '1')).toMatchObject({ className: name, code: `{${i}}\n`, cached: false });
    for (const [i, name] of names.entries()) expect(await ask(jadx('exit 1'), name, '1')).toMatchObject({ className: name, code: `{${i}}\n`, cached: true });
    for (const bad of ['', 'a/b', '..\\b', 'a"b', "a'b", 'a b', 'a\nb', 'a%PATH%', 'x'.repeat(401)]) await expect(ask(jadx('exit 0'), bad, '1')).rejects.toThrow('Bad class name.');
  });
  it('keeps names that differ in capitals only apart on Windows and Mac too', async () => {
    const was = process.platform; Object.defineProperty(process, 'platform', { value: 'darwin' });
    try { await ask(jadx('echo "{small}" > "$out"'), 'b.a', '2'); await ask(jadx('echo "{big}" > "$out"'), 'b.A', '2'); } finally { Object.defineProperty(process, 'platform', { value: was }); }
    const files = readdirSync(keptOf('2')); expect(files).toHaveLength(2); expect(new Set(files.map((f) => f.toLowerCase())).size).toBe(2);
  });
  it('says when there is no such class, and keeps nothing then', async () => {
    const j = jadx('echo "ERROR - Incorrect arguments: Input class not found: com.example.None"; exit 1');
    await expect(ask(j, 'com.example.None', 'b')).rejects.toThrow('No class named com.example.None.'); await expect(ask(j, 'com.example.None', 'b')).rejects.toThrow('No class named');
    await expect(ask(j, '../../etc/passwd', 'b')).rejects.toThrow('Bad class name.');
  });
  it('takes a source with parts jadx could not decompile, and passes on why there is none', async () => {
    expect((await ask(jadx('echo "class Hard { /* could not be decompiled */ }" > "$out"; echo "ERROR - finished with errors, count: 1"; exit 3'), 'com.example.Hard', 'c')).code).toContain('could not be decompiled');
    await expect(ask(jadx('echo "ERROR: JAVA_HOME is not set and no java command could be found" >&2; exit 1'), 'com.example.Main', 'd')).rejects.toThrow(/^jadx made no source of com\.example\.Main\. .*no java command could be found/);
    await expect(ask({ file: '/no/such/jadx' }, 'com.example.Main', 'e')).rejects.toThrow(/^jadx made no source .*ENOENT/);
  });
  it('does not keep a source that may have been cut off', async () => {
    for (const end of ['kill -9 $$', 'echo "OutOfMemoryError"; exit 1', 'exit 0']) await expect(ask(jadx(`printf 'class Half { int a;' > "$out"; ${end}`), 'p.Half', '4')).rejects.toThrow(/^jadx made no source of p\.Half\./);
    await expect(ask(jadx(`echo 'class Half { }' > "$out"; kill -9 $$`), 'p.Half', '4')).rejects.toThrow(/^jadx made no source/); expect(existsSync(keptOf('4'))).toBe(false);
  });
  it('starts Java itself on Windows, so that a % in a path stays as it is', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-jadx-')), was = { platform: process.platform, java: process.env.JAVA_HOME }, bat = join(dir, 'bin', 'jadx.bat'); for (const d of ['bin', 'lib']) mkdirSync(join(dir, d));
    writeFileSync(join(dir, 'bin', 'java'), readFileSync(jadx(`echo 'class A { }' > "$out"`).file, 'utf8').replace(/> ".*called"/, `> "${dir}/called"`)); chmodSync(join(dir, 'bin', 'java'), 0o755); writeFileSync(join(dir, 'lib', 'jadx-1.5.7-all.jar'), '');
    Object.defineProperty(process, 'platform', { value: 'win32' }); process.env.JAVA_HOME = dir;
    const path = join(dir, '100% %PATH% app.apk'); writeFileSync(path, 'x');
    try { expect((await androidSource({ path, sha256: hash('x'), className: 'p.A', jadx: bat, cacheRoot: cache })).code).toBe('class A { }\n'); }
    finally { Object.defineProperty(process, 'platform', { value: was.platform }); if (was.java === undefined) delete process.env.JAVA_HOME; else process.env.JAVA_HOME = was.java; }
    const args = readFileSync(join(dir, 'called'), 'utf8').trim().split('\n'); expect(args.slice(args.indexOf('-cp'), args.indexOf('-cp') + 3)).toEqual(['-cp', join(dir, 'lib', '*'), 'jadx.cli.JadxCLI']); expect(args.at(-1)).toMatch(/\/100% %PATH% app\.apk$/);
  });
});

describe('the classes in a Java source', () => {
  const code = String.raw`package p; // class No1 {}
/* class No2 { } } */ @Metadata(d1 = {"{", "class No3 {"}) public final class Outer<T extends Map<String, List<T>>> extends Base implements I<Outer.Kind> {
  static final String S = "class No4 { \" }"; char c = '{', q = '\'', b = '\\'; Class<?> k = Outer.class; int record = 1;
  String t = """
    class No5 { " \""" }
    """;
  enum Kind { A { void x() { class No6 {} } class No7 {} }, B(new int[]{1}); static class Deep {} }
  interface Shape { record Round(int a, String b) { static class Sub {} } record Any<T>(T t) {} @interface Mark { } }
  static { class No8 {} } void record(record x) { this.record = record; Runnable r = () -> { class No9 { class No10 {} } }; record = 2; }
  /* renamed from: a, reason: "class No11 {" */ class $serializer { } class ϯ { class Inner { } }
}
class Side { class Inner { } }`;
  it('says each one with everything around it, and none that only looks like one', () => {
    expect([...classesIn(code)]).toEqual(['Outer', 'Outer$Kind', 'Outer$Kind$Deep', 'Outer$Shape', 'Outer$Shape$Round', 'Outer$Shape$Round$Sub', 'Outer$Shape$Any', 'Outer$Shape$Mark', 'Outer$$serializer', 'Outer$ϯ', 'Outer$ϯ$Inner', 'Side', 'Side$Inner']);
    for (const cut of ['class A { String s = "', 'class A { /* ', 'class A { }}} class B {', '']) expect([...classesIn(cut)], cut).toEqual(cut.match(/\b[AB]\b/g) ?? []);
  });
});
