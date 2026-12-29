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
import type { WasmReport } from '../../core/wasm';

export function wasmEvidence(ref: TargetRef, r: WasmReport): Evidence[] {
  const out = r.findings.map((f) => makeEvidence(ref, 'wasm', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'module sections', 'derived'));
  out.push(makeEvidence(ref, 'wasm', `${r.imports.length} imports, ${r.exports.length} exports, ${r.functions} functions${Object.keys(r.producers).length ? `; produced by ${Object.values(r.producers).flat().join(', ')}` : ''}`, 'import, export, function and producers sections'));
  return out;
}
