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
import type { ElfInternals } from '../../core/elfInternals';

/** Evidence for ELF notes and unwind tables. */
export function elfInternalsEvidence(target: TargetRef, r: ElfInternals): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'elf-internals', obs, src, conf);
  const out: Evidence[] = [];
  for (const n of r.notes) {
    if (n.typeName === 'SystemTap probe' || n.typeName === 'build id') continue;
    if (n.typeName === 'package metadata' && n.fields) {
      const f = Object.fromEntries(n.fields);
      out.push(ev(`Came from the ${f.os ?? ''} ${f.type ?? ''} package ${f.name ?? '?'} ${f.version ?? ''}${f.architecture ? ` (${f.architecture})` : ''}`.replace(/\s+/g, ' '), `${n.where} at byte ${n.offset} (FDO package note)`));
      continue;
    }
    out.push(ev(`${n.owner} note, ${n.typeName}: ${n.text.length > 300 ? n.text.slice(0, 300) + '…' : n.text}`, `${n.where} at byte ${n.offset}`));
  }
  const probes = r.notes.filter((n) => n.typeName === 'SystemTap probe');
  if (probes.length) out.push(ev(`${probes.length} SystemTap probe points: ${probes.slice(0, 20).map((n) => n.fields?.[0][1] + ':' + n.fields?.[1][1]).join(', ')}`, 'stapsdt notes'));
  const u = r.unwind;
  if (u) {
    out.push(ev(`Unwind table: ${u.fdes.length.toLocaleString()} function ranges in .eh_frame (${u.fdes.filter((f) => f.lsda).length} with C++ exception tables)${u.hdr ? `; .eh_frame_hdr search table has ${u.hdr.entries} entries, ${u.hdr.matches} match, ${u.hdr.sorted ? 'sorted' : 'NOT sorted'}` : ''}`, '.eh_frame CIE/FDE records'));
    if (u.covered.functions) out.push(ev(`${u.covered.withUnwind} of ${u.covered.functions} named functions have unwind information`, 'symbol table compared with FDE ranges', 'derived'));
  }
  return out;
}
