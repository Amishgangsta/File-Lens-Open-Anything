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
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { dexClassDescriptors, injectLoadLibrary } from './fridaGadget';
import { parseForeground } from '../src/core/androidDevice';

const has = (cmd: string, args: string[]) => { try { execFileSync(cmd, args, { stdio: 'ignore' }); return true; } catch { return false; } };
const fixtures = join(__dirname, 'testdata', 'frida');

describe('traceable copy: loading the gadget', () => {
  it('adds loadLibrary at the start of an existing static initializer and makes room for a register', () => {
    const out = injectLoadLibrary(readFileSync(join(fixtures, 'src', 'App.smali'), 'utf8'));
    expect(out).toMatch(/<clinit>\(\)V\n {4}\.locals 1\n\n {4}const-string v0, "frida-gadget"\n\n {4}invoke-static \{v0\}, Ljava\/lang\/System;->loadLibrary\(Ljava\/lang\/String;\)V\n/);
    expect(out.match(/<clinit>/g)).toHaveLength(1);
  });

  it('keeps a larger register count and handles .registers', () => {
    const src = '.class public LA;\n.super Ljava/lang/Object;\n\n.method static constructor <clinit>()V\n    .registers 3\n\n    return-void\n.end method\n';
    expect(injectLoadLibrary(src)).toContain('    .registers 3\n\n    const-string v0, "frida-gadget"');
  });

  it('adds a static initializer when the class has none', () => {
    const out = injectLoadLibrary(readFileSync(join(fixtures, 'src', 'Other.smali'), 'utf8'));
    expect(out).toContain('.method static constructor <clinit>()V\n    .locals 1\n\n    const-string v0, "frida-gadget"');
    expect(out.indexOf('<clinit>')).toBeLessThan(out.indexOf('<init>'));
  });

  it('lists the classes a DEX file defines (checked against baksmali list classes)', () => {
    expect([...dexClassDescriptors(readFileSync(join(fixtures, 'two-classes.dex')))].sort()).toEqual(['Lorg/filelens/test/App;', 'Lorg/filelens/test/Other;']);
  });

  it.skipIf(!has('smali', ['--version']) || !has('baksmali', ['--version']))('patched classes assemble and keep the call (smali/baksmali round trip)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-gadget-'));
    try {
      mkdirSync(join(dir, 'src'));
      for (const f of ['App.smali', 'Other.smali']) writeFileSync(join(dir, 'src', f), injectLoadLibrary(readFileSync(join(fixtures, 'src', f), 'utf8')));
      execFileSync('smali', ['a', '--api', '24', '-o', join(dir, 'out.dex'), join(dir, 'src')]);
      expect([...dexClassDescriptors(readFileSync(join(dir, 'out.dex')))].sort()).toEqual(['Lorg/filelens/test/App;', 'Lorg/filelens/test/Other;']);
      execFileSync('baksmali', ['d', '-o', join(dir, 'back'), join(dir, 'out.dex')]);
      for (const f of ['App.smali', 'Other.smali']) expect(readFileSync(join(dir, 'back', 'org', 'filelens', 'test', f), 'utf8')).toContain('Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe.skipIf(!has('python3', ['--version']))('repack.py', () => {
  it('replaces and adds entries, removes the old signature, stores native libraries and keeps stored entries stored', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-repack-'));
    try {
      const z = new JSZip();
      z.file('AndroidManifest.xml', 'manifest'.repeat(50), { compression: 'DEFLATE' });
      z.file('classes.dex', 'old dex', { compression: 'DEFLATE' });
      z.file('res/raw/clip.mp3', 'audio'.repeat(50), { compression: 'STORE' });
      z.file('resources.arsc', 'arsc'.repeat(50), { compression: 'DEFLATE' });
      z.file('lib/arm64-v8a/libapp.so', 'elf'.repeat(50), { compression: 'DEFLATE' });
      z.file('META-INF/MANIFEST.MF', 'x'); z.file('META-INF/CERT.SF', 'x'); z.file('META-INF/CERT.RSA', 'x'); z.file('META-INF/services/a.b', 'kept');
      writeFileSync(join(dir, 'in.apk'), await z.generateAsync({ type: 'nodebuffer' }));
      writeFileSync(join(dir, 'new.dex'), 'new dex');
      writeFileSync(join(dir, 'gadget.so'), 'gadget');
      writeFileSync(join(dir, 'spec.json'), JSON.stringify({ src: join(dir, 'in.apk'), out: join(dir, 'out.apk'), replace: { 'classes.dex': join(dir, 'new.dex') }, add: { 'lib/arm64-v8a/libfrida-gadget.so': join(dir, 'gadget.so') } }));
      execFileSync('python3', ['-I', join(__dirname, 'frida', 'repack.py'), join(dir, 'spec.json')]);
      // Read compression methods from the central directory.
      const buf = readFileSync(join(dir, 'out.apk'));
      const methods: Record<string, number> = {};
      let eocd = buf.length - 22; while (buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
      let p = buf.readUInt32LE(eocd + 16);
      for (let i = 0; i < buf.readUInt16LE(eocd + 10); i++) { const n = buf.readUInt16LE(p + 28); methods[buf.toString('utf8', p + 46, p + 46 + n)] = buf.readUInt16LE(p + 10); p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32); }
      expect(Object.keys(methods).filter((n) => !n.endsWith('/')).sort()).toEqual(['AndroidManifest.xml', 'META-INF/services/a.b', 'classes.dex', 'lib/arm64-v8a/libapp.so', 'lib/arm64-v8a/libfrida-gadget.so', 'res/raw/clip.mp3', 'resources.arsc']);
      expect(methods).toMatchObject({ 'res/raw/clip.mp3': 0, 'resources.arsc': 0, 'lib/arm64-v8a/libapp.so': 0, 'lib/arm64-v8a/libfrida-gadget.so': 0, 'AndroidManifest.xml': 8 });
      const out = await JSZip.loadAsync(buf);
      expect(await out.file('classes.dex')!.async('string')).toBe('new dex');
      expect(await out.file('META-INF/services/a.b')!.async('string')).toBe('kept');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('foreground activity', () => {
  it('reads the resumed activity, also when no window has focus (real Galaxy S10 output)', () => {
    expect(parseForeground('  topResumedActivity=ActivityRecord{f20d91c u0 org.fdroid.fdroid/org.fdroid.IconActivity t12996}\n  mCurrentFocus=null\n')).toBe('org.fdroid.fdroid/org.fdroid.IconActivity');
    expect(parseForeground('    mResumedActivity: ActivityRecord{672cd87 u0 com.sec.android.app.launcher/.activities.LauncherActivity t12980}')).toBe('com.sec.android.app.launcher/.activities.LauncherActivity');
    expect(parseForeground('  mCurrentFocus=Window{3e1b2c1 u0 com.android.chrome/com.google.android.apps.chrome.Main}')).toBe('com.android.chrome/com.google.android.apps.chrome.Main');
    expect(parseForeground('  mCurrentFocus=null')).toBe('');
  });
});
