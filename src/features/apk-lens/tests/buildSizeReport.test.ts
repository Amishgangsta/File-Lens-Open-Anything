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
import { buildSizeReport } from '../lib/buildSizeReport';
import type { ApkFileEntry } from '../types/apkTypes';

function entry(path: string, size: number, category: ApkFileEntry['category']): ApkFileEntry {
  return {
    path,
    name: path.split('/').at(-1) ?? path,
    folder: path.includes('/') ? path.split('/').slice(0, -1).join('/') : '(root)',
    size,
    compressedSize: size,
    category,
    isDirectory: false
  };
}

describe('buildSizeReport', () => {
  it('builds category totals and largest files', () => {
    const report = buildSizeReport(
      [
        entry('classes.dex', 100, 'dex'),
        entry('lib/arm64-v8a/liba.so', 200, 'native-lib'),
        entry('assets/data.bin', 50, 'asset'),
        entry('res/drawable/icon.png', 25, 'resource'),
        entry('META-INF/CERT.RSA', 10, 'certificate')
      ],
      500
    );

    expect(report.totalSize).toBe(500);
    expect(report.dexSize).toBe(100);
    expect(report.nativeLibrarySize).toBe(200);
    expect(report.assetSize).toBe(50);
    expect(report.resourceSize).toBe(25);
    expect(report.certificateSize).toBe(10);
    expect(report.largestFiles[0].path).toBe('lib/arm64-v8a/liba.so');
    expect(report.sizeByTopLevelFolder[0]).toMatchObject({ folder: 'lib', totalSize: 200 });
  });
});
