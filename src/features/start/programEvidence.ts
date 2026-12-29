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
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { PeReport, ProgramFinding } from '../../core/pe';
import type { SignatureReport } from '../../core/authenticode';

export function programEvidence(ref: TargetRef, r: PeReport, s: SignatureReport, findings: ProgramFinding[]): Evidence[] {
  const out: Evidence[] = [];
  for (const f of findings) out.push(makeEvidence(ref, 'program-inspection', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'PE headers', 'derived'));
  if (s.present) {
    out.push(makeEvidence(ref, 'signature', `Signer: ${s.signer?.subject ?? 'unknown'}; issuer: ${s.signer?.issuer ?? '?'}`, 'Authenticode certificate table'));
    out.push(makeEvidence(ref, 'signature', `Signed hash ${s.digestAlgorithm} ${s.signedHash}; computed ${s.computedHash ?? 'not computed'}`, 'Authenticode SpcIndirectDataContent'));
  }
  for (const [k, v] of Object.entries(r.version)) out.push(makeEvidence(ref, 'program-inspection', `${k}: ${v}`, 'version resource'));
  for (const i of r.imports) out.push(makeEvidence(ref, 'program-inspection', `Imports ${i.functions.length} functions from ${i.dll}${i.delayLoad ? ' (delay-loaded)' : ''}`, 'import table'));
  return out;
}
