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
import { MB } from '../../../core/inflate';
import { claimed, named, NotRead, packedSize, Zip } from '../../../core/zip';
import { flutterFromPaths } from '../../../core/flutter';
import { buildCertificateDetail } from './buildCertificateDetails';
import { buildFolderGroups, buildSizeReport } from './buildSizeReport';
import { buildResourcePreview } from './buildResourcePreview';
import { classifyApkEntry, normalizeApkPath } from './classifyApkEntry';
import { decodeAndroidManifest } from './decodeAndroidManifest';
import { decodeResourceTable } from './decodeResourceTable';
import { decodeDex } from './decodeDex';
import type { ReadDex } from './dexThread';
import { clearDexBytes, registerDexBytes } from './smaliOnDemand';
import { analyzeApk } from './analyzeApk';
import { decodeElf, unreadElf } from './decodeElf';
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

// What is unpacked from one APK, all parts together. The largest real app measured unpacks to 236 MB as a whole, and only a part of it is read here. The DEX
// files stay in memory (to show a class's code later), so with the APK itself this is also what keeps the window well under 4 GB.
const APK_ALL = 1024 * MB;
// For one part. Real resources.arsc and Flutter libraries are some tens of MB; a manifest is under 1 MB; MANIFEST.MF lists every file of the app, 10,161
// in the largest one measured, at some 150 bytes each. The DEX and ELF limits are below, and previews go by the largest one (video).
const RESOURCES_MOST = 256 * MB, MANIFEST_MOST = 16 * MB, SIGNING_MOST = 64 * MB, LIBRARY_MOST = 256 * MB, PREVIEW_MOST = 20_000_000;
/** HTML and text previews kept in the report, all together: a real app has a few MB. */
const TEXT_PREVIEW_BUDGET = 100_000_000;
/** Stands for the read of a part whose preview there is no room for any more. */
const NO_ROOM = new Error('no room for this preview');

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

/** What the reader is about to do. It waits until the listener is ready, so what is shown is what is being read. */
export type ApkStep = {
  kind: 'open' | 'list' | 'file' | 'resources' | 'manifest' | 'signing' | 'code' | 'library' | 'compare';
  /** Which one of how many. */
  n?: number;
  all?: number;
  /** How many before it could not be decoded. */
  missed?: number;
  path?: string;
  entries?: { name: string; size: number }[];
  /** One of many quick steps in a row: not worth waiting for a picture of it. */
  quick?: boolean;
};
type Notify = (step: ApkStep) => Promise<void>;

async function buildDexSummary(entries: ApkFileEntry[], zip: Zip, notify: Notify | undefined, readDex: ReadDex, unread: string[]): Promise<ApkDexSummary> {
  const files = entries.filter((entry) => entry.category === 'dex');
  // Sequential — avoids OOM from decompressing and parsing multiple large DEX files simultaneously.
  // Each DEX is also isolated so one bad file does not abort the rest.
  const decodedFiles: DexFileSummary[] = [];
  let dexParsed = 0;
  for (const entry of files) {
    if (notify) await notify({ kind: 'code', n: decodedFiles.length + 1, all: files.length, missed: decodedFiles.filter((d) => d.status !== 'decoded').length, path: entry.path });
    if (entry.size > DEX_SIZE_LIMIT) {
      decodedFiles.push(skippedDex(entry.name, `Not decoded: ${(entry.size / 1024 / 1024).toFixed(1)} MB is over the ${DEX_SIZE_LIMIT / 1024 / 1024} MB per-file limit.`));
      unread.push(`${entry.path}: ${decodedFiles.at(-1)!.error}`);
      continue;
    }
    if (dexParsed >= DEX_FILE_LIMIT) {
      decodedFiles.push(skippedDex(entry.name, `Not decoded: only the first ${DEX_FILE_LIMIT} DEX files are decoded.`));
      unread.push(`${entry.path}: ${decodedFiles.at(-1)!.error}`);
      continue;
    }
    try {
      const zipEntry = Object.values(zip.files).find(
        (candidate) => normalizeApkPath(candidate.name) === entry.path && !candidate.dir
      );
      const buf = zipEntry ? (await zip.bytes(zipEntry, DEX_SIZE_LIMIT)).buffer as ArrayBuffer : new ArrayBuffer(0);
      decodedFiles.push(await readDex(buf, entry.name));
      if (buf.byteLength > 0) registerDexBytes(entry.name, buf);
      dexParsed++;
    } catch (err) {
      decodedFiles.push(skippedDex(entry.name, `Could not read this DEX file from the APK: ${err instanceof Error ? err.message : String(err)}`));
      if (err instanceof NotRead) unread.push(err.message);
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

async function buildNativeLibrarySummary(entries: ApkFileEntry[], zip: Zip, unread: string[], notify?: Notify): Promise<ApkNativeLibrarySummary> {
  const files = entries.filter((entry) => entry.category === 'native-lib');
  const architectures = Array.from(
    new Set(files.map((entry) => getArchitecture(entry.path)).filter((item): item is string => Boolean(item)))
  ).sort();

  const elfFiles: ElfFileSummary[] = [];
  let elfParsed = 0;
  for (const entry of files) {
    if (!entry.path.endsWith('.so')) continue;
    if (notify && elfParsed < ELF_FILE_LIMIT && entry.size <= ELF_SIZE_LIMIT) await notify({ kind: 'library', path: entry.path });
    if (entry.size > ELF_SIZE_LIMIT) {
      elfFiles.push(unreadElf(entry.path, `Skipped (${(entry.size / 1024 / 1024).toFixed(1)} MB > 8 MB limit)`));
      continue;
    }
    if (elfParsed >= ELF_FILE_LIMIT) {
      elfFiles.push(unreadElf(entry.path, 'Skipped (limit: 20 .so files per APK)'));
      continue;
    }
    try {
      const zipEntry = Object.values(zip.files).find(
        (c) => normalizeApkPath(c.name) === entry.path && !c.dir
      );
      if (!zipEntry) { elfFiles.push(unreadElf(entry.path, 'A second file of this name')); continue; }
      const buf = (await zip.bytes(zipEntry, ELF_SIZE_LIMIT)).buffer as ArrayBuffer;
      elfFiles.push(decodeElf(buf, entry.path));
      elfParsed++;
    } catch (err) {
      elfFiles.push(unreadElf(entry.path, err instanceof NotRead ? err.message : 'Parse error'));
      if (err instanceof NotRead) unread.push(err.message);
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

export async function parseApk(file: File, notify?: Notify, readDex: ReadDex = decodeDex): Promise<ApkReport> {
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
  if (notify) await notify({ kind: 'open', path: file.name });
  const zip = await Zip.open(await file.arrayBuffer(), APK_ALL);
  const archive = Object.values(zip.files);
  /** Parts that were not read, each with the reason. */
  const unread: string[] = [];
  const skipped = (e: unknown) => { if (!(e instanceof NotRead)) throw e; unread.push(e.message); return e.message; };
  if (notify) await notify({ kind: 'list', all: archive.length,
    entries: archive.filter((e) => !e.dir).map((e) => ({ name: normalizeApkPath(e.name), size: claimed(e) })) });
  const seenPaths = new Map<string, number>();
  const warnings: string[] = [];

  // 40 MB cap on accumulated base64 image/video preview data.
  // A dating app can have 500+ drawable variants; storing all of them as base64
  // strings keeps 200–400 MB alive in the report object for the entire session.
  const MEDIA_PREVIEW_BUDGET = 40_000_000;
  let mediaBudgetUsed = 0, textUsed = 0;
  const MEDIA_EXT = /\.(png|webp|jpg|jpeg|gif|svg|mp4|m4v|webm|3gp|mkv|mov|avi)$/i;

  // Sequential — avoids OOM from decompressing and base64-encoding hundreds of
  // images/videos simultaneously (Promise.all on a large APK can spike 400–600 MB).
  const entries: ApkFileEntry[] = [];
  let last = Date.now();
  for (const zipEntry of archive) {
    if (notify && Date.now() - last >= 100) {
      await notify({ kind: 'file', n: entries.length + 1, all: archive.length, path: zipEntry.name, quick: true });
      last = Date.now();
    }
    const originalName = (zipEntry as unknown as { unsafeOriginalName?: string }).unsafeOriginalName ?? zipEntry.name;
    const normalizedPath = normalizeApkPath(zipEntry.name);
    const size = claimed(zipEntry);
    const compressedSize = packedSize(zipEntry);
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
        // With the text budget used up, only what would have had a text or HTML preview gets to the read, and is told so.
        const full = !isMedia && textUsed >= TEXT_PREVIEW_BUDGET;
        try { entry.preview = await buildResourcePreview(entry, () => (full ? Promise.reject(NO_ROOM) : zip.bytes(zipEntry, PREVIEW_MOST))); }
        catch (e) {
          entry.preview = e === NO_ROOM
            ? { kind: 'unavailable', label: 'Preview skipped', warning: 'APK has too much text and HTML to hold all previews in memory. Select JADX or export to inspect this file.' }
            : { kind: 'unavailable', label: 'Not read', warning: skipped(e) };
        }
        textUsed += (entry.preview?.text?.length ?? 0) + (entry.preview?.htmlSource?.length ?? 0);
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
  if (notify && resourcesZipEntry) await notify({ kind: 'resources', path: resourcesZipEntry.name });
  let resourcesBytes: ArrayBuffer | undefined, resourcesWhy = 'resources.arsc not found in archive.';
  if (resourcesZipEntry) try { resourcesBytes = (await zip.bytes(resourcesZipEntry, RESOURCES_MOST)).buffer as ArrayBuffer; } catch (e) { resourcesWhy = skipped(e); }
  const { summary: resourcesSummary, resolveRef } = resourcesBytes
    ? decodeResourceTable(resourcesBytes)
    : { summary: { status: 'failed' as const, error: resourcesWhy, warnings: [], packageCount: 0, packages: [] } satisfies ResourceTableSummary, resolveRef: undefined };

  const manifestZipEntry = Object.values(zip.files).find(
    (zipEntry) => normalizeApkPath(zipEntry.name).toLowerCase() === 'androidmanifest.xml' && !zipEntry.dir
  );
  if (notify && manifestZipEntry) await notify({ kind: 'manifest', path: manifestZipEntry.name });
  let manifestDecodeResult: ApkManifestDecodeResult | undefined;
  if (manifestZipEntry) try { manifestDecodeResult = decodeAndroidManifest((await zip.bytes(manifestZipEntry, MANIFEST_MOST)).buffer as ArrayBuffer, resolveRef); }
  catch (e) { manifestDecodeResult = { status: 'failed', permissions: [], components: [], warnings: [], error: skipped(e) }; }

  const certificateSummary = buildCertificateSummary(files);
  if (notify && certificateSummary.files.length) await notify({ kind: 'signing', path: certificateSummary.files[0].path });
  // One after the other, so that only one of them is in memory at a time.
  for (const entry of certificateSummary.files) {
    const zipEntry = Object.values(zip.files).find((candidate) => normalizeApkPath(candidate.name) === entry.path);
    const none = (chainInfo: string, warning: string) => ({ path: entry.path, size: entry.size, fileType: 'metadata' as const, chainInfo, warning });
    if (!zipEntry) { certificateSummary.details.push(none('Original archive entry was not found for hashing.', 'Fingerprint unavailable.')); continue; }
    try { certificateSummary.details.push(await buildCertificateDetail(entry, () => zip.bytes(zipEntry, SIGNING_MOST))); }
    catch (e) { certificateSummary.details.push(none('This file was not read.', skipped(e))); }
  }

  const permissions = manifestDecodeResult?.status === 'decoded' ? manifestDecodeResult.permissions : [];
  const manifest = buildManifestSummary(files, manifestDecodeResult);
  const dex = await buildDexSummary(files, zip, notify, readDex, unread);
  const nativeLibraries = await buildNativeLibrarySummary(files, zip, unread, notify);
  const flutter = await flutterFromPaths(files.map((f) => f.path), async (p) => {
    const z = Object.values(zip.files).find((c) => normalizeApkPath(c.name) === p && !c.dir);
    if (!z) return undefined;
    try { return await zip.bytes(z, LIBRARY_MOST); } catch (e) { skipped(e); return undefined; }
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

  if (notify) await notify({ kind: 'compare' });
  const security = analyzeApk(dex.decodedFiles, permissions, manifest.components ?? [], resourceStrings, manifestInfo);
  const notRead = [...new Set(unread)];
  // What was not read was not searched: the report may not look as if there were nothing in it.
  if (notRead.length) {
    security.incomplete = true;
    security.findings.unshift({ id: 'not-read', severity: 'medium', category: 'strings', title: 'Part of the app was not read',
      detail: `${notRead.length} part(s) of this APK were not read. Secrets, addresses and risky calls in them are not found, so what is missing here may still be there.`, locations: named(notRead) });
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    generatedAt: new Date().toISOString(),
    fileCount: files.length,
    warnings: Array.from(new Set([...named(notRead), ...warnings])),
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
