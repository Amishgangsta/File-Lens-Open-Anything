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

function escapeHtml(value: string | number | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadHtml(fileName: string, html: string) {
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function buildUiSnapshotHtml(report: ApkReport): string {
  const topFiles = report.sizeReport.largestFiles.slice(0, 8);
  const permissions = report.permissions.slice(0, 12);
  const certificates = report.certificates.details.slice(0, 6);

  return `<!-- File Lens UI Snapshot — edit freely with Tailwind or plain CSS and send back to Codex/Claude -->
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>File Lens UI Snapshot</title>
  <style>
    body{margin:0;background:#07111f;color:#dbeafe;font-family:Inter,Segoe UI,Arial,sans-serif}
    .shell{padding:28px;display:grid;gap:18px}
    .top{display:flex;justify-content:space-between;align-items:center;border:1px solid #1f334a;background:#0b1728;padding:16px 18px;border-radius:14px}
    .brand{font-size:13px;color:#67e8f9;text-transform:uppercase;font-weight:800}.title{font-size:24px;font-weight:800}
    .grid{display:grid;grid-template-columns:1.1fr .9fr;gap:18px}.card{border:1px solid #1f334a;background:#0d1b2d;border-radius:14px;padding:18px}
    h2{margin:0 0 12px;font-size:16px;color:#f8fafc}.muted{color:#94a3b8}.row{display:flex;justify-content:space-between;border-bottom:1px solid #1f334a;padding:8px 0}
    code{font-family:Consolas,monospace;color:#bae6fd}.pill{display:inline-block;border:1px solid #155e75;background:#083344;color:#a5f3fc;padding:4px 8px;border-radius:999px;font-size:12px}
  </style>
</head>
<body>
  <main class="shell">
    <section class="top"><div><div class="brand">File Lens</div><div class="title">APK Lens Snapshot</div></div><span class="pill">Local archive inspection</span></section>
    <section class="grid">
      <div class="card"><h2>Archive Summary</h2>
        <div class="row"><span class="muted">File</span><code>${escapeHtml(report.fileName)}</code></div>
        <div class="row"><span class="muted">Size</span><span>${formatBytes(report.fileSize)}</span></div>
        <div class="row"><span class="muted">Files</span><span>${report.fileCount}</span></div>
        <div class="row"><span class="muted">Package</span><code>${escapeHtml(report.manifest.packageName ?? 'Not decoded')}</code></div>
        <div class="row"><span class="muted">Manifest status</span><span>${escapeHtml(report.manifest.decodeStatus ?? report.manifest.status)}</span></div>
      </div>
      <div class="card"><h2>SDK & Permissions</h2>
        <div class="row"><span class="muted">Min SDK</span><span>${escapeHtml(report.manifest.minSdkVersion ?? 'Not decoded')}</span></div>
        <div class="row"><span class="muted">Target SDK</span><span>${escapeHtml(report.manifest.targetSdkVersion ?? 'Not decoded')}</span></div>
        ${permissions.map((permission) => `<div class="row"><code>${escapeHtml(permission.name)}</code><span class="muted">AndroidManifest.xml</span></div>`).join('')}
      </div>
    </section>
    <section class="grid">
      <div class="card"><h2>Largest Files</h2>${topFiles.map((entry) => `<div class="row"><code>${escapeHtml(entry.path)}</code><span>${formatBytes(entry.size)}</span></div>`).join('')}</div>
      <div class="card"><h2>Certificate Files</h2>${certificates.map((detail) => `<div class="row"><code>${escapeHtml(detail.path)}</code><span>${escapeHtml(detail.fileType)}</span></div>`).join('')}</div>
    </section>
  </main>
</body>
</html>`;
}

export function exportUiSnapshotHtml(report: ApkReport) {
  const baseName = report.fileName.replace(/\.apk$/i, '').replace(/[^a-z0-9._-]+/gi, '-');
  downloadHtml(`${baseName}-file-lens-ui-snapshot.html`, buildUiSnapshotHtml(report));
}
