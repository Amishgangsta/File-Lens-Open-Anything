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
import type { BeamReport } from '../../core/beam';

/** Evidence for a .beam module: name, language, compiler, source, behaviours, exports and calls out. */
export function beamEvidence(target: TargetRef, r: BeamReport): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'beam', obs, src, conf);
  const out: Evidence[] = [];
  if (r.module) out.push(ev(`Module ${r.module} (${r.language})`, 'first atom of the atom table'));
  if (r.compilerVersion) out.push(ev(`Compiled by Erlang compiler ${r.compilerVersion}`, 'CInf chunk: version'));
  if (r.source) out.push(ev(`Compiled from ${r.source}`, 'CInf chunk: source'));
  for (const b of r.behaviours) out.push(ev(`Behaviour ${b}`, 'Attr chunk: behaviour'));
  if (r.debugInfo) out.push(ev(`Debug information: ${r.debugInfo}`, 'Dbgi chunk'));
  out.push(ev(`Exports ${r.exports.map((e) => `${e.name}/${e.arity}`).join(', ')}`, 'ExpT chunk'));
  const mods = [...new Set(r.imports.map((i) => i.module))];
  if (mods.length) out.push(ev(`Calls into ${mods.length} modules: ${mods.join(', ')}`, 'ImpT chunk'));
  if (r.error) out.push(ev(r.error, 'BEAM chunks'));
  return out;
}
