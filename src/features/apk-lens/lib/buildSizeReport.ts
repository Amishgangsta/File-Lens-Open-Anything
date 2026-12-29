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
import type { ApkFileEntry, ApkFolderGroup, ApkSizeReport } from '../types/apkTypes';

function topLevelFolder(path: string): string {
  const [first] = path.split('/');
  return path.includes('/') ? first : '(root)';
}

export function buildFolderGroups(entries: ApkFileEntry[]): ApkFolderGroup[] {
  const groups = new Map<string, ApkFolderGroup>();

  for (const entry of entries.filter((item) => !item.isDirectory)) {
    const folder = topLevelFolder(entry.path);
    const current = groups.get(folder) ?? { folder, fileCount: 0, totalSize: 0 };
    current.fileCount += 1;
    current.totalSize += entry.size;
    groups.set(folder, current);
  }

  return Array.from(groups.values()).sort((a, b) => b.totalSize - a.totalSize);
}

export function buildSizeReport(entries: ApkFileEntry[], totalSize: number): ApkSizeReport {
  const files = entries.filter((entry) => !entry.isDirectory);

  return {
    totalSize,
    fileCount: files.length,
    largestFiles: [...files].sort((a, b) => b.size - a.size).slice(0, 20),
    sizeByTopLevelFolder: buildFolderGroups(files),
    dexSize: files.filter((entry) => entry.category === 'dex').reduce((sum, entry) => sum + entry.size, 0),
    nativeLibrarySize: files
      .filter((entry) => entry.category === 'native-lib')
      .reduce((sum, entry) => sum + entry.size, 0),
    assetSize: files.filter((entry) => entry.category === 'asset').reduce((sum, entry) => sum + entry.size, 0),
    resourceSize: files
      .filter((entry) => entry.category === 'resource')
      .reduce((sum, entry) => sum + entry.size, 0),
    certificateSize: files
      .filter((entry) => entry.category === 'certificate' || entry.category === 'metadata')
      .reduce((sum, entry) => sum + entry.size, 0)
  };
}
