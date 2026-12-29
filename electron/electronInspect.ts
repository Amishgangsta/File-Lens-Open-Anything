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
/**
 * Reads an installed Electron app (its folder) or a bare app.asar from disk: the archive
 * index, package.json, the app's own JavaScript (outside node_modules), the Electron
 * version and fuses from the Electron binary. Nothing is run.
 */
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync, readFileSync } from './rawFs';
import { basename, join } from 'node:path';
import {
  analyzeElectronCode, asarIndexLength, findFuseSentinel, fuseFindings, parseAsarIndex, readFusesAt,
  type AsarEntry, type ElectronCodeReport, type ElectronFinding, type Fuses,
} from '../src/core/electronApp';

export type ElectronAppReport = {
  root: string;
  asarPath?: string;
  appFolder?: string;
  binary?: string;
  electronVersion?: string;
  chromeVersion?: string;
  fuses: Fuses | null;
  packageJson?: { name?: string; productName?: string; version?: string; description?: string; main?: string; author?: unknown; dependencies: string[] };
  files: number;
  folders: number;
  totalBytes: number;
  unpackedFiles: string[];
  nativeModules: string[];
  topLevel: Array<{ name: string; files: number; bytes: number }>;
  code: ElectronCodeReport;
  findings: ElectronFinding[];
  warnings: string[];
};

const MAX_SCAN_BYTES = 40 * 1024 * 1024;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function readAt(fd: number, offset: number, length: number): Buffer {
  const b = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = readSync(fd, b, got, length - got, offset + got);
    if (n <= 0) break;
    got += n;
  }
  return b.subarray(0, got);
}

/** Streams a file looking for the fuse sentinel and version strings. */
function scanBinary(path: string): { fuses: Fuses | null; electron?: string; chrome?: string } {
  const fd = openSync(path, 'r');
  try {
    const size = statSync(path).size, chunk = 16 * 1024 * 1024, overlap = 256;
    let fuses: Fuses | null = null, electron: string | undefined, chrome: string | undefined;
    for (let off = 0; off < size && (!fuses || !electron || !chrome); off += chunk - overlap) {
      const b = readAt(fd, off, Math.min(chunk, size - off));
      if (!fuses) { const at = findFuseSentinel(b); if (at >= 0 && at + 64 < b.length) fuses = readFusesAt(b, at); }
      const text = b.toString('latin1');
      electron ??= /Electron\/(\d+\.\d+\.\d+)/.exec(text)?.[1];
      chrome ??= /Chrome\/(\d+\.\d+\.\d+\.\d+)/.exec(text)?.[1];
    }
    return { fuses, electron, chrome };
  } finally { closeSync(fd); }
}

function findBinary(root: string): string | undefined {
  const skip = /\.(so(\.\d+)*|pak|dat|bin|json|txt|html|dll|dylib)$/i;
  const cands = readdirSync(root)
    .map((n) => join(root, n))
    .filter((p) => { try { const s = statSync(p); return s.isFile() && s.size > 40 * 1024 * 1024 && !skip.test(p); } catch { return false; } })
    .sort((a, b) => statSync(b).size - statSync(a).size);
  return cands[0];
}

export function inspectElectronApp(target: string): ElectronAppReport {
  const warnings: string[] = [];
  const isAsar = target.endsWith('.asar') && statSync(target).isFile();
  const root = isAsar ? join(target, '..', '..') : target;
  const asarPath = isAsar ? target : ['resources/app.asar', 'Contents/Resources/app.asar', 'app.asar'].map((p) => join(target, p)).find((p) => existsSync(p));
  const appFolder = !asarPath ? ['resources/app', 'Contents/Resources/app'].map((p) => join(target, p)).find((p) => existsSync(join(p, 'package.json'))) : undefined;

  let entries: AsarEntry[] = [], folders = 0;
  let closeArchive = () => {};
  const readEntry: (e: AsarEntry) => Buffer | null = (() => {
    if (asarPath) {
      const fd = openSync(asarPath, 'r');
      const head = readAt(fd, 0, 16);
      const index = parseAsarIndex(readAt(fd, 0, asarIndexLength(head)));
      entries = index.files; folders = index.folders;
      const unpackedRoot = `${asarPath}.unpacked`;
      closeArchive = () => closeSync(fd);
      return (e: AsarEntry) => {
        if (e.unpacked) { const p = join(unpackedRoot, e.path); return existsSync(p) ? readFileSync(p) : null; }
        return readAt(fd, index.dataOffset + e.offset, e.size);
      };
    }
    if (appFolder) {
      const walk = (dir: string, rel: string) => {
        for (const n of readdirSync(dir)) {
          const p = join(dir, n), r = `${rel}/${n}`;
          const s = statSync(p);
          if (s.isDirectory()) { folders++; if (entries.length < 200_000) walk(p, r); }
          else entries.push({ path: r, size: s.size, offset: 0, unpacked: false, executable: false });
        }
      };
      walk(appFolder, '');
      return (e: AsarEntry) => readFileSync(join(appFolder, e.path));
    }
    throw new Error('No Electron app code found (no resources/app.asar or resources/app folder).');
  })();

  try {
    return finish();
  } finally {
    closeArchive();
  }

  function finish(): ElectronAppReport {
  let packageJson: ElectronAppReport['packageJson'];
  const pj = entries.find((e) => e.path === '/package.json');
  if (pj) {
    try {
      const j = JSON.parse(readEntry(pj)?.toString('utf8') ?? '{}');
      packageJson = { name: j.name, productName: j.productName, version: j.version, description: j.description, main: j.main, author: j.author, dependencies: Object.keys(j.dependencies ?? {}) };
    } catch { warnings.push('package.json could not be read.'); }
  } else warnings.push('There is no package.json at the top of the app.');

  // The app's own code: JavaScript outside node_modules, main entry first.
  const main = packageJson?.main ? `/${packageJson.main.replace(/^\.?\//, '')}` : undefined;
  const own = entries.filter((e) => /\.(c|m)?js$/.test(e.path) && !e.path.includes('/node_modules/') && e.size <= MAX_FILE_BYTES)
    .sort((a, b) => Number(b.path === main) - Number(a.path === main) || a.size - b.size);
  const toScan: Array<{ path: string; text: string }> = [];
  let budget = MAX_SCAN_BYTES;
  for (const e of own) {
    if (e.size > budget) { warnings.push(`Stopped reading code at ${Math.round(MAX_SCAN_BYTES / 1024 / 1024)} MB; ${own.length - toScan.length} file(s) not scanned.`); break; }
    const b = readEntry(e);
    if (!b) continue;
    budget -= e.size;
    toScan.push({ path: e.path, text: b.toString('utf8') });
  }
  const code = analyzeElectronCode(toScan, entries.map((e) => e.path));

  const top = new Map<string, { files: number; bytes: number }>();
  for (const e of entries) {
    const k = e.path.split('/')[1] ?? '';
    const t = top.get(k) ?? { files: 0, bytes: 0 };
    t.files++; t.bytes += e.size;
    top.set(k, t);
  }

  const binary = existsSync(root) && statSync(root).isDirectory() ? findBinary(root) : undefined;
  const bin = binary ? scanBinary(binary) : { fuses: null };
  if (!binary) warnings.push('The Electron program file was not found next to the app, so its version and fuses were not read.');

  return {
    root, asarPath, appFolder, binary, electronVersion: bin.electron, chromeVersion: 'chrome' in bin ? bin.chrome : undefined, fuses: bin.fuses,
    packageJson, files: entries.length, folders, totalBytes: entries.reduce((n, e) => n + e.size, 0),
    unpackedFiles: entries.filter((e) => e.unpacked).map((e) => e.path).slice(0, 500),
    nativeModules: entries.filter((e) => e.path.endsWith('.node')).map((e) => e.path),
    topLevel: [...top.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.bytes - a.bytes),
    code,
    findings: [...code.findings, ...(binary ? fuseFindings(bin.fuses) : [])],
    warnings,
  };
  }
}

export { basename };
