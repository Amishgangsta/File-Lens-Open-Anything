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
 * Evidence records, in the same shape as File Lens (src/core/evidence.ts there) so both tools'
 * findings merge into one report. Deep Lens adds `when` (the time the observed event happened,
 * used for the timeline) and `plugin` (which plug-in produced it).
 */
export const DEEP_LENS_VERSION = '0.1.0';

export type TargetRef = {
  name: string;
  kind: 'file' | 'folder' | 'website';
  sha256: string;
  size?: number;
  path?: string;
};

export type Evidence = {
  id: string;
  target: TargetRef;
  operation: string;
  observation: string;
  source: string;
  confidence: 'observed' | 'derived';
  tool: string;
  /** When Deep Lens (or File Lens) made the observation. */
  at: string;
  /** When the observed event happened, if the record has one (ISO 8601). Feeds the timeline. */
  when?: string;
  /** Plug-in that produced the record. */
  plugin?: string;
};

/** 64-bit FNV-1a, hex — same id scheme as File Lens, so ids are stable and repeatable. */
export function fnv1a64(text: string): string {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(text)) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

export type EvidenceInput = {
  operation: string;
  observation: string;
  source: string;
  confidence?: Evidence['confidence'];
  when?: Date | string;
};

export function makeEvidence(target: TargetRef, plugin: string, e: EvidenceInput, at: Date = new Date()): Evidence {
  const when = e.when === undefined ? undefined : new Date(e.when).toISOString();
  const id = 'ev_' + fnv1a64(JSON.stringify([target.sha256, e.operation, e.observation, e.source, when ?? '', plugin])).slice(0, 12);
  const rec: Evidence = {
    id, target, operation: e.operation, observation: e.observation, source: e.source,
    confidence: e.confidence ?? 'observed', tool: `Deep Lens ${DEEP_LENS_VERSION}`, at: at.toISOString(), plugin,
  };
  if (when) rec.when = when;
  return rec;
}
