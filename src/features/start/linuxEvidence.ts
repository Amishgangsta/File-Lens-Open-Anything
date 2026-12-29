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
import type { ElfFinding, ElfReport } from '../../core/elf';

export function linuxEvidence(ref: TargetRef, r: ElfReport, findings: ElfFinding[]): Evidence[] {
  const out = findings.map((f) => makeEvidence(ref, 'linux-program', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'ELF headers', 'derived'));
  for (const n of r.needed) out.push(makeEvidence(ref, 'linux-program', `Needs library ${n}`, 'dynamic section (DT_NEEDED)'));
  if (r.buildId) out.push(makeEvidence(ref, 'linux-program', `GNU build id ${r.buildId}`, '.note.gnu.build-id'));
  out.push(makeEvidence(ref, 'linux-program', `Protections: PIE ${r.hardening.pie}, NX ${r.hardening.nx}, RELRO ${r.hardening.relro}, canary ${r.hardening.canary}, FORTIFY ${r.hardening.fortify}`, 'program headers, dynamic section and imports', 'derived'));
  return out;
}
