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
import { summarise, type DeviceTree } from '../../core/devicetree';

/** Evidence for a device tree or overlay. */
export function deviceTreeEvidence(target: TargetRef, t: DeviceTree): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'devicetree', obs, src, conf);
  const s = summarise(t);
  const out: Evidence[] = [ev(`Device tree${t.overlay ? ' overlay' : ''} v${t.header.version}: ${t.nodeCount} nodes, ${t.propCount} properties, ${t.labels.size} labels`, 'FDT header and structure block')];
  if (s.model) out.push(ev(`Board: ${s.model}`, '/ model'));
  if (s.compatible) out.push(ev(`Compatible: ${s.compatible}`, '/ compatible'));
  if (s.cpus.length) out.push(ev(`${s.cpus.length} CPUs: ${[...new Set(s.cpus.map((c) => c.compatible ?? '?'))].join(', ')}`, '/cpus'));
  if (s.bootargs) out.push(ev(`Boot arguments: ${s.bootargs}`, '/chosen bootargs'));
  if (s.devices.length) out.push(ev(`${s.devices.length} devices described, ${s.devices.filter((d) => d.status === 'okay' || d.status === 'ok').length} enabled`, 'nodes with compatible and status', 'derived'));
  for (const f of s.fragments.slice(0, 40)) out.push(ev(`Overlay ${f.name} changes ${f.target}${f.props.length ? `: sets ${f.props.join(', ')}` : ''}${f.nodes.length ? `; adds ${f.nodes.join(', ')}` : ''}`, `${f.name}/__overlay__`));
  if (s.overrides.length) out.push(ev(`${s.overrides.length} parameters (__overrides__): ${s.overrides.slice(0, 40).join(', ')}`, '/__overrides__'));
  for (const n of t.notes) out.push(ev(n, 'FDT reader', 'derived'));
  return out;
}
