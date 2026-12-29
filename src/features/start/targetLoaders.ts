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
 * Turns a picked file, folder or address into a triage, its evidence records and a target
 * reference. Uses the desktop app's main process when available, and the browser otherwise.
 */
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import { findZipDirectory, fromOutside, identifyFile, identifyFolder, identifyWebsite, NOT_LOOKED_AT, readZipEntryNames, type Triage } from '../../core/triage';

export type OpenedTarget = {
  ref: TargetRef;
  triage: Triage;
  evidence: Evidence[];
  /** Folder listing, for folders. */
  entries?: string[];
  entriesTruncated?: boolean;
  /** A browser File for targets opened without the desktop app. */
  file?: File;
  /** Which exact file was opened, so later reads notice when another one takes its place. */
  stamp?: string;
  /** Looked at in Clean room: nothing in here is from inside. */
  clean?: boolean;
  /** What Deep showed of it before Clean room was switched on. Out of sight, but still there when the switch goes back. */
  inside?: OpenedTarget;
};

export const targetKey = (t: OpenedTarget) => `${t.ref.kind}:${t.ref.sha256}:${t.ref.path ?? ''}`;
/** The open target, looked at again after the switch between Deep and Clean room was turned. When there is another file in its place by now, it stays: what was typed for it would be gone. */
export function seenAgain(was: OpenedTarget, now: OpenedTarget): OpenedTarget {
  if (targetKey(was) !== targetKey(now)) return was;
  const inside = was.clean ? was.inside : was;
  return now.clean ? { ...now, inside } : inside && inside.stamp === now.stamp ? inside : now;
}

const api = () => (typeof window !== 'undefined' ? window.electron : undefined);

function evidenceFromTriage(ref: TargetRef, triage: Triage, source: string): Evidence[] {
  const out = [makeEvidence(ref, 'triage', `Identified as: ${triage.label}`, source, 'derived')];
  for (const f of triage.facts) if (f.value !== NOT_LOOKED_AT.value) out.push(makeEvidence(ref, 'triage', `${f.label}: ${f.value}`, source));
  return out;
}

export async function openPath(path: string): Promise<OpenedTarget> {
  const r = await api()!.targetInspectPath(path);
  if (!r.ok) throw new Error(r.error);
  const x = r.result;
  if (x.kind === 'folder') {
    const ref: TargetRef = { name: x.name, kind: 'folder', sha256: x.sha256, path: x.path };
    const all = identifyFolder({ name: x.name, entries: x.entries }), triage = x.clean ? fromOutside(all, 'folder') : all;
    return { ref, triage, evidence: evidenceFromTriage(ref, triage, `folder listing (${x.entries.length} items${x.truncated ? ', truncated' : ''})`), entries: x.entries, entriesTruncated: x.truncated, clean: x.clean };
  }
  const ref: TargetRef = { name: x.name, kind: 'file', sha256: x.sha256, size: x.size, path: x.path };
  if ('outside' in x) return { ref, triage: x.outside, evidence: evidenceFromTriage(ref, x.outside, 'file header (first 64 KiB)'), stamp: x.stamp, clean: true };
  const triage = identifyFile({ name: x.name, size: x.size, head: new Uint8Array(x.head), tail: x.tail && new Uint8Array(x.tail), zipEntries: x.zipEntries });
  const source = x.zipEntries ? 'file header and ZIP central directory' : 'file header (first 64 KiB)';
  return { ref, triage, evidence: evidenceFromTriage(ref, triage, source), stamp: x.stamp };
}

export async function openUrl(address: string): Promise<OpenedTarget> {
  const r = await api()!.targetInspectUrl(address);
  if (!r.ok) throw new Error(r.error);
  const w = r.result;
  const ref: TargetRef = { name: w.finalUrl, kind: 'website', sha256: w.sha256, size: w.bytes, path: w.finalUrl };
  const triage = identifyWebsite(w);
  return { ref, triage, evidence: evidenceFromTriage(ref, triage, `HTTP response from ${w.finalUrl}`), clean: w.clean };
}

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Browser build, and a file dropped on the desktop app that isn't on the disk: identifies a File without the main process. */
export async function openBrowserFile(file: File, clean = false): Promise<OpenedTarget> {
  const head = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
  let zipEntries: string[] | undefined;
  if (!clean && head[0] === 0x50 && head[1] === 0x4b) {
    const tailLen = Math.min(file.size, 65_557);
    const dir = findZipDirectory(new Uint8Array(await file.slice(file.size - tailLen).arrayBuffer()), file.size);
    if (dir) zipEntries = readZipEntryNames(new Uint8Array(await file.slice(dir.offset, dir.offset + dir.size).arrayBuffer()));
  }
  const ref: TargetRef = { name: file.name, kind: 'file', sha256: await sha256Hex(await file.arrayBuffer()), size: file.size };
  const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 12)).arrayBuffer());
  const all = identifyFile({ name: file.name, size: file.size, head, tail, zipEntries }), triage = clean ? fromOutside(all, 'file') : all;
  return { ref, triage, evidence: evidenceFromTriage(ref, triage, zipEntries ? 'file header and ZIP central directory' : 'file header (first 64 KiB)'), file, clean };
}

/** Browser build: identifies a folder chosen with a directory picker. */
export async function openBrowserFolder(files: FileList): Promise<OpenedTarget> {
  const list = Array.from(files);
  const root = list[0]?.webkitRelativePath.split('/')[0] ?? 'folder';
  const entries = list.map((f) => f.webkitRelativePath.split('/').slice(1).join('/')).sort();
  const ref: TargetRef = { name: root, kind: 'folder', sha256: await sha256Hex(new TextEncoder().encode(entries.join('\n')).buffer as ArrayBuffer) };
  const triage = identifyFolder({ name: root, entries });
  return { ref, triage, evidence: evidenceFromTriage(ref, triage, `folder listing (${entries.length} items)`), entries };
}
