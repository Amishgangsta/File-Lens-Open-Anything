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
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildApkTree } from '../lib/buildApkTree';
import { parseApk } from '../lib/parseApk';

async function createSyntheticApkFile(name = 'synthetic-fixture.apk'): Promise<File> {
  const zip = new JSZip();

  zip.file('AndroidManifest.xml', 'synthetic manifest placeholder');
  zip.file('classes.dex', 'dex one placeholder');
  zip.file('classes2.dex', 'dex two placeholder');
  zip.file('lib/arm64-v8a/libsample.so', 'arm64 native placeholder');
  zip.file('lib/armeabi-v7a/libsample.so', 'arm native placeholder');
  zip.file('assets/sample.txt', 'asset placeholder');
  zip.file('res/drawable/icon.png', 'png placeholder');
  zip.file('META-INF/CERT.RSA', 'certificate placeholder');
  zip.file('META-INF/MANIFEST.MF', 'metadata placeholder');
  zip.file('weird\\windows\\path.txt', 'windows separator placeholder');
  zip.file('../unsafe/path.txt', 'unsafe path placeholder');
  zip.file('duplicate/path.txt', 'first duplicate-looking placeholder');
  zip.file('duplicate\\path.txt', 'second duplicate-looking placeholder');
  zip.folder('empty-folder');

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  return new File([bytes.buffer as ArrayBuffer], name, { type: 'application/vnd.android.package-archive' });
}

describe('parseApk', () => {
  it('parses a synthetic APK-like ZIP fixture', async () => {
    const report = await parseApk(await createSyntheticApkFile());
    const paths = report.entries.map((entry) => entry.path);

    expect(report.fileName).toBe('synthetic-fixture.apk');
    expect(report.manifest.exists).toBe(true);
    expect(report.manifest.decodeStatus).toBe('failed');
    expect(report.manifest.error).toBeTruthy();
    expect(report.dex.files.map((entry) => entry.path)).toEqual(['classes.dex', 'classes2.dex']);
    expect(report.nativeLibraries.architectures).toEqual(['arm64-v8a', 'armeabi-v7a']);
    expect(report.certificates.files.map((entry) => entry.path)).toEqual([
      'META-INF/CERT.RSA',
      'META-INF/MANIFEST.MF'
    ]);
    expect(paths).toContain('assets/sample.txt');
    expect(paths).toContain('res/drawable/icon.png');
    expect(paths).toContain('weird/windows/path.txt');
    expect(paths).toContain('unsafe/path.txt');
    expect(paths).toContain('duplicate/path.txt');
    expect(paths).toContain('duplicate/path.txt#duplicate-2');
    expect(report.warnings).toContain('Path traversal-like segment normalized: ../unsafe/path.txt');
  });

  it('builds file tree and size report from parsed fixture entries', async () => {
    const report = await parseApk(await createSyntheticApkFile());
    const tree = buildApkTree(report.entries);

    expect(tree.some((node) => node.name === 'lib')).toBe(true);
    expect(tree.some((node) => node.name === 'assets')).toBe(true);
    expect(report.sizeReport.fileCount).toBe(report.fileCount);
    expect(report.sizeReport.dexSize).toBeGreaterThan(0);
    expect(report.sizeReport.nativeLibrarySize).toBeGreaterThan(0);
    expect(report.sizeReport.assetSize).toBeGreaterThan(0);
    expect(report.sizeReport.resourceSize).toBeGreaterThan(0);
    expect(report.sizeReport.certificateSize).toBeGreaterThan(0);
    expect(report.sizeReport.largestFiles.length).toBeLessThanOrEqual(20);
  });

  it('rejects an empty archive', async () => {
    const zip = new JSZip();
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const emptyApk = new File([bytes.buffer as ArrayBuffer], 'empty.apk');

    await expect(parseApk(emptyApk)).rejects.toThrow('This archive does not contain any files to inspect.');
  });
});
