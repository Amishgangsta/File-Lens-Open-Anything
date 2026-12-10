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
import type { FirmwareMap } from '../../core/firmware';

/** Evidence for a firmware map. */
export function firmwareEvidence(target: TargetRef, m: FirmwareMap, unpackedFrom?: string): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'firmware-map', obs, src, conf);
  const out: Evidence[] = [];
  if (unpackedFrom) out.push(ev(`The file is ${unpackedFrom}-compressed; the map is of the unpacked image (${m.size.toLocaleString()} bytes)`, 'compression magic', 'derived'));
  out.push(ev(`Firmware map: ${m.regions.length} regions (${m.regions.filter((r) => r.confidence === 'high').length} with checked headers)`, 'File Lens signature scan', 'derived'));
  for (const r of m.regions.filter((x) => (x.depth ?? 0) <= 1).slice(0, 60)) {
    out.push(ev(`${r.label} at byte ${r.offset}${r.size ? `, ${r.size.toLocaleString()} bytes` : ''}${r.details.length ? ` (${r.details.slice(0, 4).map(([k, v]) => `${k}: ${v}`).join('; ').slice(0, 240)})` : ''}`, `signature at byte ${r.offset}, ${r.confidence} confidence`, r.confidence === 'high' ? 'observed' : 'derived'));
  }
  if (m.arch.length) out.push(ev(`CPU: ${m.arch.map((a) => `${a.arch} (${a.evidence})`).join('; ')}`, 'headers and instruction patterns', 'derived'));
  for (const s of m.strings.slice(0, 20)) out.push(ev(`${s.kind}: ${s.text}`, `version string at byte ${s.offset}`));
  const hi = m.entropy.values.filter((v) => v > 0.95).length;
  if (hi) out.push(ev(`${Math.round((hi / m.entropy.values.length) * 100)}% of the image looks compressed or encrypted (entropy above 0.95)`, `entropy in ${m.entropy.blockSize}-byte blocks`, 'derived'));
  return out;
}
