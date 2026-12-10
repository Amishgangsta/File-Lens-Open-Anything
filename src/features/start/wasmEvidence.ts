import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { WasmReport } from '../../core/wasm';

export function wasmEvidence(ref: TargetRef, r: WasmReport): Evidence[] {
  const out = r.findings.map((f) => makeEvidence(ref, 'wasm', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'module sections', 'derived'));
  out.push(makeEvidence(ref, 'wasm', `${r.imports.length} imports, ${r.exports.length} exports, ${r.functions} functions${Object.keys(r.producers).length ? `; produced by ${Object.values(r.producers).flat().join(', ')}` : ''}`, 'import, export, function and producers sections'));
  return out;
}
