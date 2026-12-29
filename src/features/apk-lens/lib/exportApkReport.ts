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
import type { ApkReport } from '../types/apkTypes';
import { formatBytes } from './formatBytes';

function downloadText(fileName: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function safeBaseName(fileName: string): string {
  return fileName.replace(/\.apk$/i, '').replace(/[^a-z0-9._-]+/gi, '-');
}

export function exportApkReportJson(report: ApkReport) {
  downloadText(`${safeBaseName(report.fileName)}-file-lens-report.json`, buildApkReportJson(report), 'application/json');
}

export function buildApkReportJson(report: ApkReport): string {
  return JSON.stringify(report, null, 2);
}

export function buildApkReportMarkdown(report: ApkReport): string {
  const largestFiles = report.sizeReport.largestFiles
    .map((entry) => `- ${entry.path} - ${formatBytes(entry.size)} - ${entry.category}`)
    .join('\n');
  const folders = report.folderGroups
    .map((group) => `- ${group.folder} - ${group.fileCount} files - ${formatBytes(group.totalSize)}`)
    .join('\n');
  const dexFiles = report.dex.files.map((entry) => `- ${entry.path} - ${formatBytes(entry.size)}`).join('\n') || '- None';
  const nativeLibraries =
    report.nativeLibraries.files.map((entry) => `- ${entry.path} - ${formatBytes(entry.size)}`).join('\n') || '- None';
  const certificateFiles =
    report.certificates.files.map((entry) => `- ${entry.path} - ${formatBytes(entry.size)}`).join('\n') || '- None';
  const certificateDetails =
    report.certificates.details
      .map((detail) => `- ${detail.path} - ${detail.fileType} - SHA-256 ${detail.sha256 ?? 'Unavailable'}`)
      .join('\n') || '- None';
  const permissions =
    report.permissions.map((permission) => `- ${permission.name} - ${permission.source}`).join('\n') || '- None';

  return `# File Lens APK Report

## Summary

- File: ${report.fileName}
- APK size: ${formatBytes(report.fileSize)}
- File count: ${report.fileCount}
- Generated: ${report.generatedAt}
- Manifest: ${report.manifest.exists ? 'Detected' : 'Missing'}
- Manifest decode status: ${report.manifest.decodeStatus ?? report.manifest.status}
- Package: ${report.manifest.packageName ?? 'Not decoded'}
- Version code: ${report.manifest.versionCode ?? 'Not decoded'}
- Version name: ${report.manifest.versionName ?? 'Not decoded'}
- Min SDK: ${report.manifest.minSdkVersion ?? 'Not decoded'}
- Target SDK: ${report.manifest.targetSdkVersion ?? 'Not decoded'}
- Warnings: ${report.warnings.length}

## Folder Groups

${folders || '- None'}

## DEX Files

${dexFiles}

## Native Libraries

${nativeLibraries}

## Certificate and Metadata Files

${certificateFiles}

## Certificate Details

${certificateDetails}

## Largest Files

${largestFiles || '- None'}

## Manifest Note

${report.manifest.note}

## Permissions

${permissions}

## Manifest Decode Warnings

${report.manifest.decodeWarnings.map((warning) => `- ${warning}`).join('\n') || '- None'}

## Parser Warnings

${report.warnings.map((warning) => `- ${warning}`).join('\n') || '- None'}
`;
}

export function exportApkReportMarkdown(report: ApkReport) {
  downloadText(`${safeBaseName(report.fileName)}-file-lens-report.md`, buildApkReportMarkdown(report), 'text/markdown');
}
