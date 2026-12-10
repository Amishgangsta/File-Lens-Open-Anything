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
import { test, vi } from 'vitest';

// Drive images, unpacking and virus scans are slow when the whole suite runs at once.
vi.setConfig({ testTimeout: 300_000 });
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { proguardToTiny } from '../core/proguard';
import { readManifest } from '../plugins/android-manifest';
import { elfFacts } from '../plugins/native-libs';

test('ProGuard mapping converts to Tiny v2 with obfuscated descriptors', () => {
  const map = [
    '# compiler: R8',
    'com.lockwitness.Evidence -> a.b:',
    '    java.lang.String path -> a',
    '    1:4:void save(com.lockwitness.Evidence,int[]):10:13 -> b',
    '    void <init>() -> <init>',
    'com.lockwitness.Kept -> com.lockwitness.Kept:',
  ].join('\n');
  const r = proguardToTiny(map);
  assert.equal(r.classes, 2);
  assert.equal(r.renamed, 1);
  const lines = r.tiny.split('\n');
  assert.equal(lines[0], 'tiny\t2\t0\tofficial\tnamed');
  assert.ok(lines.includes('c\ta/b\tcom/lockwitness/Evidence'));
  assert.ok(lines.includes('\tf\tLjava/lang/String;\ta\tpath'));
  assert.ok(lines.includes('\tm\t(La/b;[I)V\tb\tsave'));
  assert.ok(!r.tiny.includes('<init>'));
});

const FW = '/usr/share/android-framework-res/framework-res.apk';
test.skipIf(Boolean(!existsSync(FW)))('manifest reader matches aapt on framework-res.apk', () => {
  const m = readManifest(FW);
  assert.equal(m.pkg, 'android');
  assert.equal(m.versionName, '13.0.0');
  assert.equal(m.permissions.length, 24); // aapt dump xmltree counts 24
});

test('ELF facts read machine type of /bin/ls', () => {
  const f = elfFacts(readFileSync('/bin/ls'));
  assert.equal(f.machine, process.arch === 'arm64' ? 'ARM 64-bit' : 'x86-64');
});
