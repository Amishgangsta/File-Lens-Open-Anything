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
import { tr } from '../../../locales/ui';
import { fill } from '../../../workshop/inspection';
import type { ApkReport } from '../types/apkTypes';
import type { ApkStep } from './parseApk';

/** What the reader is doing, in the person's language, and what it could not read up to now. */
export function stepText({ kind, n = 0, all = 0, missed = 0 }: ApkStep): string {
  switch (kind) {
    case 'open': return tr("Opening the archive");
    case 'list': return `${tr("Reading the list of files")} · ${all.toLocaleString()}`;
    case 'file': return `${tr("Reading file")} ${n.toLocaleString()} / ${all.toLocaleString()}`;
    case 'resources': return tr("Reading the resource table");
    case 'manifest': return tr("Reading the app’s declaration");
    case 'signing': return tr("Fingerprinting the signing files");
    case 'code': return `${tr("Reading Android code")} · ${fill(tr("file {n} of {total}"), { n, total: all })}${missed ? ` · ${fill(tr("{n} not decoded"), { n: missed })}` : ''}`;
    case 'library': return tr("Reading a native library");
    case 'compare': return tr("Comparing code, permissions and resources");
  }
}

/** The finished report in one line, with what is missing in it, and what was found out about each layer. */
export function reportNotes(report: ApkReport): { label: string; details: Record<string, string> } {
  const details: Record<string, string> = Object.create(null), counts = new Map<string, number>();
  for (const { path } of report.entries) { const slash = path.indexOf('/'); if (slash > 0) counts.set(path.slice(0, slash + 1), (counts.get(path.slice(0, slash + 1)) ?? 0) + 1); }
  for (const [folder, count] of counts) details[folder] = count === 1 ? tr("File Lens found 1 file in this folder.") : fill(tr("File Lens found {n} files in this folder."), { n: count });
  if (report.manifest.decodeStatus === 'decoded') details['AndroidManifest.xml'] = fill(tr("Permissions this app asks for: {n}."), { n: report.permissions.length });
  report.dex.files.forEach((entry, i) => {
    const read = report.dex.decodedFiles[i];
    if (read) details[entry.path] = read.status === 'decoded' ? fill(tr("File Lens decoded {n} classes in this file."), { n: read.classCount }) : `${tr("File Lens could not decode this file.")} ${read.error ?? read.status}`;
  });
  const code = report.dex.decodedFiles.filter((d) => d.status !== 'decoded').length, all = report.nativeLibraries.elfFiles, unread = all.filter((l) => l.status !== 'decoded');
  const libraries = unread.length ? fill(tr("{n} of {all} libraries not read"), { n: unread.length, all: all.length }) : '';
  if (libraries) details['lib/'] = [details['lib/'], `${libraries}.`, unread.slice(0, 5).map((l) => `${l.path.split('/').slice(1).join('/')}: ${l.arch}`).join('; ') + (unread.length > 5 ? '; …' : '')].filter(Boolean).join(' ');
  return { details, label: [tr("Report ready"), `${report.fileCount.toLocaleString()} ${tr("files")}`, ...(code ? [fill(tr("{n} code files not decoded"), { n: code })] : []), ...(libraries ? [libraries] : []), ...(report.security?.incomplete ? [tr("Some parts were not read")] : [])].join(' · ') };
}
