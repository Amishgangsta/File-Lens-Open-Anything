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
 * File Lens's own identification of the case copy, now called directly (Deep Lens lives inside File Lens).
 * Its evidence records are brought into the case unchanged (same record shape).
 */
import { inspectPath } from '../../targets';
import { identifyFile, identifyFolder } from '../../../src/core/triage';
import { makeEvidence as makeFileLensEvidence, type TargetRef } from '../../../src/core/evidence';
import type { Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

export const fileLensBridge: Plugin = {
  id: 'filelens',
  name: 'File Lens',
  version: '0.2.0',
  describes: 'What File Lens finds when it identifies the file (its evidence is brought in as-is).',
  auto: true,
  handles: () => true,
  async run(t) {
    const x = await inspectPath(t.casePath);
    const ref: TargetRef = x.kind === 'folder'
      ? { name: x.name, kind: 'folder', sha256: x.sha256, path: x.path }
      : { name: x.name, kind: 'file', sha256: x.sha256, size: x.size, path: x.path };
    const triage = x.kind === 'folder'
      ? identifyFolder({ name: x.name, entries: x.entries })
      : identifyFile({ name: x.name, size: x.size, head: new Uint8Array(x.head), tail: x.tail && new Uint8Array(x.tail), zipEntries: x.zipEntries });
    const source = x.kind === 'folder' ? 'folder listing' : 'file header (first 64 KiB)';
    const records = [makeFileLensEvidence(ref, 'triage', `Identified as: ${triage.label}`, source, 'derived'),
      ...triage.facts.map((f) => makeFileLensEvidence(ref, 'triage', `${f.label}: ${f.value}`, source))];
    const evidence = records.map((e) => ({ ...e, plugin: 'filelens' })) as unknown as Evidence[];
    return { evidence, summary: [triage.label, triage.plainEnglish].filter(Boolean).join(' — ') || `${evidence.length} records` };
  },
};
