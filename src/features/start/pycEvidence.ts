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
import type { PycReport } from '../../core/pyc';

/** Evidence for a Python compiled file: version, source link, imports, classes and functions. */
export function pycEvidence(target: TargetRef, r: PycReport): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'pyc', obs, src, conf);
  const out: Evidence[] = [];
  if (r.version) out.push(ev(`Python ${r.version} compiled file (magic number ${r.magic})`, 'magic number, first 2 bytes', 'derived'));
  if (r.source?.kind === 'hash') out.push(ev(`Tied to its source by hash ${r.source.hash}${r.source.checked ? ' (Python checks it)' : ' (not checked by Python)'}`, '.pyc header'));
  if (r.source?.kind === 'time-and-size') out.push(ev(`Source last changed ${r.source.modified}${r.source.size !== undefined ? `, ${r.source.size} bytes` : ''}`, '.pyc header'));
  if (r.filename) out.push(ev(`Compiled from ${r.filename}`, 'module code object: file name'));
  for (const i of r.imports) out.push(ev(`Imports ${i}`, 'IMPORT_NAME / IMPORT_FROM instructions', 'derived'));
  for (const f of r.functions.filter((x) => x.kind.startsWith('class'))) out.push(ev(`Class ${f.qualname} (line ${f.line})`, 'class body code object'));
  if (r.error) out.push(ev(r.error, 'marshal data'));
  return out;
}
