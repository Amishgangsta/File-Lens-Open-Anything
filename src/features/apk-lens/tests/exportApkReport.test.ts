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
import { buildApkReportJson, buildApkReportMarkdown } from '../lib/exportApkReport';
import type { ApkReport } from '../types/apkTypes';

const report: ApkReport = {
  fileName: 'synthetic-fixture.apk',
  fileSize: 1234,
  generatedAt: '2026-05-25T00:00:00.000Z',
  fileCount: 2,
  warnings: ['Synthetic parser warning'],
  entries: [
    {
      path: 'classes.dex',
      name: 'classes.dex',
      folder: '(root)',
      size: 100,
      compressedSize: 80,
      category: 'dex',
      isDirectory: false
    },
    {
      path: 'META-INF/CERT.RSA',
      name: 'CERT.RSA',
      folder: 'META-INF',
      size: 50,
      compressedSize: 40,
      category: 'certificate',
      isDirectory: false
    }
  ],
  folderGroups: [
    { folder: '(root)', fileCount: 1, totalSize: 100 },
    { folder: 'META-INF', fileCount: 1, totalSize: 50 }
  ],
  manifest: {
    exists: true,
    status: 'decoded',
    decodeStatus: 'decoded',
    note: 'AndroidManifest.xml decoded locally.',
    packageName: 'com.example.file.lens',
    versionCode: 42,
    versionName: '1.2.3',
    minSdkVersion: 23,
    targetSdkVersion: 35,
    decodeWarnings: [],
    components: []
  },
  permissions: [{ name: 'android.permission.INTERNET', source: 'AndroidManifest.xml', status: 'decoded' }],
  dex: {
    files: [
      {
        path: 'classes.dex',
        name: 'classes.dex',
        folder: '(root)',
        size: 100,
        compressedSize: 80,
        category: 'dex',
        isDirectory: false
      }
    ],
    totalSize: 100,
    decodedFiles: []
  },
  nativeLibraries: {
    files: [],
    totalSize: 0,
    architectures: [],
    elfFiles: []
  },
  certificates: {
    files: [
      {
        path: 'META-INF/CERT.RSA',
        name: 'CERT.RSA',
        folder: 'META-INF',
        size: 50,
        compressedSize: 40,
        category: 'certificate',
        isDirectory: false
      }
    ],
    note: 'File Lens computes local SHA fingerprints for META-INF files. Full PKCS#7/X.509 signer parsing is pending.',
    details: [
      {
        path: 'META-INF/CERT.RSA',
        size: 50,
        fileType: 'rsa-signature-block',
        sha1: 'AA',
        sha256: 'BB',
        chainInfo: 'PKCS#7 signature block detected. Certificate-chain extraction is not implemented yet.'
      }
    ]
  },
  sizeReport: {
    totalSize: 1234,
    fileCount: 2,
    largestFiles: [],
    sizeByTopLevelFolder: [],
    dexSize: 100,
    nativeLibrarySize: 0,
    assetSize: 0,
    resourceSize: 0,
    certificateSize: 50
  },
  resources: {
    status: 'failed',
    error: 'resources.arsc not found in archive.',
    warnings: [],
    packageCount: 0,
    packages: []
  },
  security: {
    findings: [],
    riskScore: 0,
    obfuscationRatio: 0,
    obfuscationVerdict: 'none',
    permissionsByTier: { dangerous: [], signature: [], normal: [], unknown: [] }
  }
};

describe('export report builders', () => {
  it('builds JSON report text', () => {
    const parsed = JSON.parse(buildApkReportJson(report)) as ApkReport;

    expect(parsed.fileName).toBe('synthetic-fixture.apk');
    expect(parsed.warnings).toEqual(['Synthetic parser warning']);
    expect(parsed.dex.totalSize).toBe(100);
    expect(parsed.manifest.packageName).toBe('com.example.file.lens');
    expect(parsed.permissions[0].name).toBe('android.permission.INTERNET');
  });

  it('builds Markdown report text', () => {
    const markdown = buildApkReportMarkdown(report);

    expect(markdown).toContain('# File Lens APK Report');
    expect(markdown).toContain('- File: synthetic-fixture.apk');
    expect(markdown).toContain('- Package: com.example.file.lens');
    expect(markdown).toContain('android.permission.INTERNET');
    expect(markdown).toContain('## Parser Warnings');
    expect(markdown).toContain('- Synthetic parser warning');
  });
});
