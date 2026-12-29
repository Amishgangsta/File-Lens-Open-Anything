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
import type { ApkFileCategory } from '../types/apkTypes';

export function normalizeApkPath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^[a-z]:/i, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .split('/')
    .filter((part) => part.length > 0 && part !== '.')
    .map((part) => (part === '..' ? '__parent__' : part))
    .join('/');
}

export function classifyApkEntry(path: string): ApkFileCategory {
  const normalized = normalizeApkPath(path);
  const lower = normalized.toLowerCase();

  if (lower === 'androidmanifest.xml') {
    return 'manifest';
  }

  if (/^classes(\d*)\.dex$/.test(lower)) {
    return 'dex';
  }

  if (lower.startsWith('lib/') && /\.(so)$/i.test(lower)) {
    return 'native-lib';
  }

  if (lower.startsWith('assets/')) {
    return 'asset';
  }

  if (lower.startsWith('res/') || lower === 'resources.arsc') {
    return 'resource';
  }

  if (lower.startsWith('meta-inf/') && /\.(rsa|dsa|ec|sf|mf)$/i.test(lower)) {
    return 'certificate';
  }

  if (lower.startsWith('meta-inf/')) {
    return 'metadata';
  }

  return 'unknown';
}
