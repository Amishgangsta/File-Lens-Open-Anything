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
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { dartLibraries, readDartAot, readFlutterEngine } from './flutter';

const F = homedir() + '/test-programs/flutter/';
const load = (p: string) => new Uint8Array(readFileSync(F + p));

describe('Flutter apps', () => {
  it('finds Dart library names in raw bytes', () => {
    const b = new TextEncoder().encode('\0package:my_app/main.dart\0junk package:x\0dart:core\0dart:core-patch/string_patch.dart\0package:flutter/src/widgets/text.dart\0');
    expect(dartLibraries(b)).toEqual(['dart:core', 'dart:core-patch/string_patch.dart', 'package:flutter/src/widgets/text.dart', 'package:my_app/main.dart']);
  });

  it('reads the engine version line', () => {
    const b = new TextEncoder().encode('x\x003.11.5 (stable) (Wed Apr 15 00:36:32 2026 -0700) on "android_arm64"\0');
    expect(readFlutterEngine(b)).toMatchObject({ dartVersion: '3.11.5', channel: 'stable', target: 'android_arm64' });
  });

  it('is not fooled by a normal library', () => { expect(readDartAot(new Uint8Array(readFileSync('/bin/ls')))).toBeUndefined(); });

  // LocalSend (open source, github.com/localsend/localsend): 1.19.0 (Dart 3.11.5) and 1.6.2 (Dart 2.18.6).
  // Snapshot hash, engine build id, Dart version and compiler line agree with REA's identify_flutter_build;
  // libapp.so build id agrees with readelf -n.
  it.skipIf(!existsSync(F + 'x64/lib/arm64-v8a/libapp.so'))('reads LocalSend 1.19.0 (Dart 3, ARM64)', () => {
    const r = readDartAot(load('x64/lib/arm64-v8a/libapp.so'))!;
    expect([r.machine, r.versionHash, r.buildId, r.compressedPointers, r.ownPackage]).toEqual(['ARM64', '78da37fed6bf1489361a312568249f3f', '7a3ef930faa5cb8d21a2e1cc66c1f6c0', true, 'localsend_app']);
    expect(r.snapshots.map((s) => s.symbol)).toEqual(['_kDartVmSnapshotData', '_kDartVmSnapshotInstructions', '_kDartIsolateSnapshotData', '_kDartIsolateSnapshotInstructions', '_kDartSnapshotBuildId']);
    expect(r.snapshots[2].kind).toBe('full-AOT (release build)');
    expect(r.libraries).toContain('package:localsend_app/main.dart');
    expect(r.packages.find((p) => p.name === 'flutter')?.kind).toBe('flutter');
  });

  it.skipIf(!existsSync(F + 'a32/lib/armeabi-v7a/libflutter.so'))('reads the 32-bit engine like REA does', () => {
    expect(readFlutterEngine(load('a32/lib/armeabi-v7a/libflutter.so'))).toMatchObject({ dartVersion: '3.11.5', target: 'android_arm', buildId: '3a12dddeb7d927ffd59fafb25152aac811dd47d1' });
  });

  it.skipIf(!existsSync(F + 'old/lib/armeabi-v7a/libapp.so'))('reads LocalSend 1.6.2 (Dart 2.18, 32-bit ARM, null safety)', () => {
    const r = readDartAot(load('old/lib/armeabi-v7a/libapp.so'))!;
    expect([r.machine, r.bits, r.versionHash, r.compressedPointers, r.soundNullSafety]).toEqual(['ARM', 32, 'b6d0a1f034d158b0d37b51d559379697', false, true]);
    expect(readFlutterEngine(load('old/lib/armeabi-v7a/libflutter.so')).dartVersion).toBe('2.18.6');
  });
});
