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
import { classifyApkEntry } from '../lib/classifyApkEntry';

describe('classifyApkEntry', () => {
  it('classifies common APK entries', () => {
    expect(classifyApkEntry('AndroidManifest.xml')).toBe('manifest');
    expect(classifyApkEntry('classes.dex')).toBe('dex');
    expect(classifyApkEntry('classes2.dex')).toBe('dex');
    expect(classifyApkEntry('lib/arm64-v8a/libexample.so')).toBe('native-lib');
    expect(classifyApkEntry('assets/config.json')).toBe('asset');
    expect(classifyApkEntry('res/drawable/icon.png')).toBe('resource');
    expect(classifyApkEntry('resources.arsc')).toBe('resource');
    expect(classifyApkEntry('META-INF/CERT.RSA')).toBe('certificate');
    expect(classifyApkEntry('META-INF/services/example')).toBe('metadata');
  });

  it('falls back to unknown', () => {
    expect(classifyApkEntry('kotlin/example.kotlin_module')).toBe('unknown');
  });
});
