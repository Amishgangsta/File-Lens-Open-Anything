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
import { flutterFromPaths } from '../../../core/flutter';
import { buildCertificateDetail } from './buildCertificateDetails';
import { buildFolderGroups, buildSizeReport } from './buildSizeReport';
import { buildResourcePreview } from './buildResourcePreview';
import { classifyApkEntry, normalizeApkPath } from './classifyApkEntry';
import { decodeAndroidManifest } from './decodeAndroidManifest';
import { decodeResourceTable } from './decodeResourceTable';
import { decodeDex } from './decodeDex';
import { clearDexBytes, registerDexBytes } from './smaliOnDemand';
import { analyzeApk } from './analyzeApk';
import { decodeElf } from './decodeElf';
import type { DexFileSummary, ElfFileSummary } from '../types/apkTypes';
import type {
  ApkCertificateSummary,
  ApkDexSummary,
  ApkFileEntry,
  ApkManifestDecodeResult,
  ApkManifestSummary,
  ApkNativeLibrarySummary,
  ApkReport,
  ResourceTableSummary
} from '../types/apkTypes';

const LARGE_FILE_WARNING_THRESHOLD = 100 * 1024 * 1024;
const HARD_SIZE_LIMIT = 800 * 1024 * 1024; // 800 MB — beyond this, OOM is likely

function getFolder(path: string): string {
  const parts = path.split('/');
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '(root)';
}

function getArchitecture(path: string): string | null {
  const match = path.match(/^lib\/([^/]+)\//i);
  return match?.[1] ?? null;
}

function buildManifestSummary(entries: ApkFileEntry[], decodeResult?: ApkManifestDecodeResult): ApkManifestSummary {
  const exists = entries.some((entry) => entry.path.toLowerCase() === 'androidmanifest.xml');

  if (exists && decodeResult) {
    const statusNote =
      decodeResult.status === 'decoded'
        ? 'AndroidManifest.xml decoded locally.'
        : `AndroidManifest.xml decode ${decodeResult.status}.`;

    return {
      exists,
      status: decodeResult.status,
      decodeStatus: decodeResult.status,
      note: statusNote,
      packageName: decodeResult.packageName,
      versionCode: decodeResult.versionCode,
      versionName: decodeResult.versionName,
      minSdkVersion: decodeResult.minSdkVersion,
      targetSdkVersion: decodeResult.targetSdkVersion,
      decodedXmlText: decodeResult.decodedXmlText,
      decodeWarnings: decodeResult.warnings,
      error: decodeResult.error,
      application: decodeResult.application,
      components: decodeResult.components
    };
  }

  return {
    exists,
    status: exists ? 'binary-detected-decoder-pending' : 'missing',
    note: exists
      ? 'Manifest decoder pending. Raw binary manifest detected.'
      : 'AndroidManifest.xml was not found in this archive.',
    decodeWarnings: [],
    components: []
  };
}

// Skip DEX parse for files larger than this — large apps have multidex files up to 30 MB each.
// Real apps ship DEX files over 30 MB (Cantina 6.40.0: classes.dex is 31.8 MB) and more than
// 6 DEX files, so these limits only guard against absurd inputs.
const DEX_SIZE_LIMIT = 256 * 1024 * 1024; // 256 MB per DEX file
const DEX_FILE_LIMIT = 64; // parse at most 64 DEX files per APK

function skippedDex(name: string, reason: string): DexFileSummary {
  return { ...decodeDex(new ArrayBuffer(0), name), status: 'unsupported', error: reason, warnings: [] };
}

async function buildDexSummary(entries: ApkFileEntry[], zip: JSZip): Promise<ApkDexSummary> {
  const files = entries.filter((entry) => entry.category === 'dex');
  // Sequential — avoids OOM from decompressing and parsing multiple large DEX files simultaneously.
  // Each DEX is also isolated so one bad file does not abort the rest.
  const decodedFiles = [];
  let dexParsed = 0;
  for (const entry of files) {
    if (entry.size > DEX_SIZE_LIMIT) {
      decodedFiles.push(skippedDex(entry.name, `Not decoded: ${(entry.size / 1024 / 1024).toFixed(1)} MB is over the ${DEX_SIZE_LIMIT / 1024 / 1024} MB per-file limit.`));
      continue;
    }
    if (dexParsed >= DEX_FILE_LIMIT) {
      decodedFiles.push(skippedDex(entry.name, `Not decoded: only the first ${DEX_FILE_LIMIT} DEX files are decoded.`));
      continue;
    }
    try {
      const zipEntry = Object.values(zip.files).find(
        (candidate) => normalizeApkPath(candidate.name) === entry.path && !candidate.dir
      );
      const buf = zipEntry ? await zipEntry.async('arraybuffer') : new ArrayBuffer(0);
      decodedFiles.push(decodeDex(buf, entry.name));
      if (buf.byteLength > 0) registerDexBytes(entry.name, buf);
      dexParsed++;
    } catch (err) {
      decodedFiles.push(skippedDex(entry.name, `Could not read this DEX file from the APK: ${err instanceof Error ? err.message : String(err)}`));
    }
  }
  return {
    files,
    totalSize: files.reduce((sum, entry) => sum + entry.size, 0),
    decodedFiles
  };
}

// Skip ELF parse for .so files larger than this — large native libs (React Native,
// Chromium WebView) can be 20–60 MB each; decompressing them spikes the heap.
const ELF_SIZE_LIMIT = 8 * 1024 * 1024; // 8 MB
const ELF_FILE_LIMIT = 20; // parse at most 20 .so files per APK

async function buildNativeLibrarySummary(entries: ApkFileEntry[], zip: JSZip): Promise<ApkNativeLibrarySummary> {
  const files = entries.filter((entry) => entry.category === 'native-lib');
  const architectures = Array.from(
    new Set(files.map((entry) => getArchitecture(entry.path)).filter((item): item is string => Boolean(item)))
  ).sort();

  const elfFiles: ElfFileSummary[] = [];
  let elfParsed = 0;
  for (const entry of files) {
    if (!entry.path.endsWith('.so')) continue;
    if (entry.size > ELF_SIZE_LIMIT) {
      elfFiles.push({ path: entry.path, status: 'failed', arch: `Skipped (${(entry.size / 1024 / 1024).toFixed(1)} MB > 8 MB limit)`, bits: 64, importedSymbols: [], exportedSymbols: [], rodataStrings: [], dangerousImports: [] });
      continue;
    }
    if (elfParsed >= ELF_FILE_LIMIT) {
      elfFiles.push({ path: entry.path, status: 'failed', arch: 'Skipped (limit: 20 .so files per APK)', bits: 64, importedSymbols: [], exportedSymbols: [], rodataStrings: [], dangerousImports: [] });
      continue;
    }
    try {
      const zipEntry = Object.values(zip.files).find(
        (c) => normalizeApkPath(c.name) === entry.path && !c.dir
      );
      if (!zipEntry) continue;
      const buf = await zipEntry.async('arraybuffer');
      elfFiles.push(decodeElf(buf, entry.path));
      elfParsed++;
    } catch {
      elfFiles.push({ path: entry.path, status: 'failed', arch: 'Parse error', bits: 64, importedSymbols: [], exportedSymbols: [], rodataStrings: [], dangerousImports: [] });
    }
  }

  return {
    files,
    totalSize: files.reduce((sum, entry) => sum + entry.size, 0),
    architectures,
    elfFiles,
  };
}

function buildCertificateSummary(entries: ApkFileEntry[]): ApkCertificateSummary {
  const files = entries.filter((entry) => entry.category === 'certificate' || entry.category === 'metadata');
  return {
    files,
    note: 'File Lens computes local SHA fingerprints for META-INF files. Full PKCS#7/X.509 signer parsing is pending.',
    details: []
  };
}

export async function parseApk(file: File): Promise<ApkReport> {
  if (!file.name.toLowerCase().endsWith('.apk')) {
    throw new Error('Please choose a file with the .apk extension.');
  }

  if (file.size > HARD_SIZE_LIMIT) {
    throw new Error(
      `This APK is ${(file.size / 1024 / 1024).toFixed(0)} MB — too large to parse safely in-memory (limit: ${HARD_SIZE_LIMIT / 1024 / 1024} MB). ` +
      `Try analyzing it with JADX directly via the DEX tab.`
    );
  }

  clearDexBytes();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const seenPaths = new Map<string, number>();
  const warnings: string[] = [];

  // 40 MB cap on accumulated base64 image/video preview data.
  // A dating app can have 500+ drawable variants; storing all of them as base64
  // strings keeps 200–400 MB alive in the report object for the entire session.
  const MEDIA_PREVIEW_BUDGET = 40_000_000;
  let mediaBudgetUsed = 0;
  const MEDIA_EXT = /\.(png|webp|jpg|jpeg|gif|svg|mp4|m4v|webm|3gp|mkv|mov|avi)$/i;

  // Sequential — avoids OOM from decompressing and base64-encoding hundreds of
  // images/videos simultaneously (Promise.all on a large APK can spike 400–600 MB).
  const entries: ApkFileEntry[] = [];
  for (const zipEntry of Object.values(zip.files)) {
    const originalName = (zipEntry as unknown as { unsafeOriginalName?: string }).unsafeOriginalName ?? zipEntry.name;
    const normalizedPath = normalizeApkPath(zipEntry.name);
    const unsafeZipEntry = zipEntry as unknown as { _data?: { uncompressedSize?: number; compressedSize?: number } };
    const size = unsafeZipEntry._data?.uncompressedSize ?? 0;
    const compressedSize = unsafeZipEntry._data?.compressedSize ?? 0;
    const duplicateCount = seenPaths.get(normalizedPath) ?? 0;
    seenPaths.set(normalizedPath, duplicateCount + 1);
    const path = duplicateCount > 0 ? `${normalizedPath}#duplicate-${duplicateCount + 1}` : normalizedPath;
    const name = path.split('/').filter(Boolean).at(-1) ?? path;

    if (originalName.includes('..')) {
      warnings.push(`Path traversal-like segment normalized: ${originalName}`);
    }

    if (!zipEntry.dir && size >= LARGE_FILE_WARNING_THRESHOLD) {
      warnings.push(`Large file detected: ${path} (${size} bytes)`);
    }

    const entry: ApkFileEntry = {
      path,
      name,
      folder: getFolder(path),
      size,
      compressedSize,
      category: classifyApkEntry(normalizedPath),
      isDirectory: zipEntry.dir
    };

    if (!zipEntry.dir) {
      const isMedia = MEDIA_EXT.test(path);
      if (isMedia && mediaBudgetUsed >= MEDIA_PREVIEW_BUDGET) {
        entry.preview = {
          kind: 'unavailable',
          label: 'Preview skipped',
          warning: 'APK has too many media files to hold all previews in memory. Select JADX or export to inspect this file.'
        };
      } else {
        entry.preview = await buildResourcePreview(entry, () => zipEntry.async('uint8array'));
        if (isMedia && entry.preview?.dataUrl) {
          mediaBudgetUsed += entry.preview.dataUrl.length;
        }
      }
    }

    entries.push(entry);
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));

  const files = entries.filter((entry) => !entry.isDirectory && entry.path.length > 0);

  if (files.length === 0) {
    throw new Error('This archive does not contain any files to inspect.');
  }

  const sizeReport = buildSizeReport(files, file.size);

  const resourcesZipEntry = Object.values(zip.files).find(
    (zipEntry) => normalizeApkPath(zipEntry.name).toLowerCase() === 'resources.arsc' && !zipEntry.dir
  );
  const { summary: resourcesSummary, resolveRef } = resourcesZipEntry
    ? decodeResourceTable(await resourcesZipEntry.async('arraybuffer'))
    : { summary: { status: 'failed' as const, error: 'resources.arsc not found in archive.', warnings: [], packageCount: 0, packages: [] } satisfies ResourceTableSummary, resolveRef: undefined };

  const manifestZipEntry = Object.values(zip.files).find(
    (zipEntry) => normalizeApkPath(zipEntry.name).toLowerCase() === 'androidmanifest.xml' && !zipEntry.dir
  );
  const manifestDecodeResult = manifestZipEntry
    ? decodeAndroidManifest(await manifestZipEntry.async('arraybuffer'), resolveRef)
    : undefined;

  const certificateSummary = buildCertificateSummary(files);
  certificateSummary.details = await Promise.all(
    certificateSummary.files.map((entry) => {
      const zipEntry = Object.values(zip.files).find((candidate) => normalizeApkPath(candidate.name) === entry.path);
      return zipEntry
        ? buildCertificateDetail(entry, () => zipEntry.async('uint8array'))
        : Promise.resolve({
            path: entry.path,
            size: entry.size,
            fileType: 'metadata' as const,
            chainInfo: 'Original archive entry was not found for hashing.',
            warning: 'Fingerprint unavailable.'
          });
    })
  );

  const permissions = manifestDecodeResult?.status === 'decoded' ? manifestDecodeResult.permissions : [];
  const manifest = buildManifestSummary(files, manifestDecodeResult);
  const dex = await buildDexSummary(files, zip);
  const nativeLibraries = await buildNativeLibrarySummary(files, zip);
  const flutter = await flutterFromPaths(files.map((f) => f.path), async (p) => {
    const z = Object.values(zip.files).find((c) => normalizeApkPath(c.name) === p && !c.dir);
    return z ? z.async('uint8array') : undefined;
  }).catch(() => undefined);

  // Extract string-kind resource values for secrets scanning
  const resourceStrings: string[] = [];
  if (resourcesSummary.status === 'decoded') {
    for (const pkg of resourcesSummary.packages) {
      for (const entry of pkg.entries) {
        if (entry.kind === 'string' && entry.value.startsWith('"') && entry.value.endsWith('"')) {
          resourceStrings.push(entry.value.slice(1, -1));
        }
      }
    }
  }

  // Detect network security config
  const hasNetworkSecurityConfig = files.some(
    (e) => e.path.toLowerCase() === 'res/xml/network_security_config.xml'
  );

  const manifestInfo = {
    debuggable: manifest.application?.debuggable,
    allowBackup: manifest.application?.allowBackup,
    hasNetworkSecurityConfig,
  };

  const security = analyzeApk(dex.decodedFiles, permissions, manifest.components ?? [], resourceStrings, manifestInfo);

  return {
    fileName: file.name,
    fileSize: file.size,
    generatedAt: new Date().toISOString(),
    fileCount: files.length,
    warnings: Array.from(new Set(warnings)),
    entries: files,
    folderGroups: buildFolderGroups(files),
    manifest,
    permissions,
    dex,
    nativeLibraries,
    flutter,
    certificates: certificateSummary,
    sizeReport,
    resources: resourcesSummary,
    security,
  };
}
