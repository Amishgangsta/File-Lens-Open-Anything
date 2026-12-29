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
import type { OfficeReport } from '../../core/office';
import type { LnkReport } from '../../core/lnk';

export function officeEvidence(ref: TargetRef, r: OfficeReport): Evidence[] {
  const out = r.findings.map((f) => makeEvidence(ref, 'office', `${f.severity.toUpperCase()}: ${f.title}`, f.detail.slice(0, 300), 'derived'));
  for (const v of r.vba) for (const m of v.modules) out.push(makeEvidence(ref, 'office', `VBA module ${m.filename}: ${m.code.split(/\r?\n/).length} lines`, `${v.path ? `${v.path}/` : ''}${m.stream}`));
  for (const f of r.macroFlags.filter((x) => x.kind !== 'ioc')) out.push(makeEvidence(ref, 'office', `Macro ${f.kind}: ${f.keyword} (${f.description})`, `${f.module} line ${f.line}: ${f.text.slice(0, 160)}`));
  for (const s of r.xlm) for (const x of s.formulas.slice(0, 50)) out.push(makeEvidence(ref, 'office', `Excel 4 macro ${s.name}!${x.cell}: ${x.formula.slice(0, 200)}`, s.source));
  out.push(makeEvidence(ref, 'office', `${r.format}${r.encrypted ? ', encrypted' : ''}: ${r.vba.reduce((n, v) => n + v.modules.length, 0)} VBA module(s), ${r.xlm.length} Excel 4 macro sheet(s), ${r.dde.length} DDE, ${r.external.length} external link(s), ${r.embedded.length} embedded object(s)`, `${r.container} container, ${r.parts.length} parts`));
  return out;
}

export function lnkEvidence(ref: TargetRef, r: LnkReport): Evidence[] {
  const out = r.findings.map((f) => makeEvidence(ref, 'lnk', `${f.severity.toUpperCase()}: ${f.title}`, f.detail.slice(0, 300), 'derived'));
  out.push(makeEvidence(ref, 'lnk', `Runs ${r.target || '(no target)'}${r.arguments ? ` with arguments: ${r.arguments.trim().slice(0, 300)}` : ''}`, 'shortcut target and arguments'));
  if (r.workingDir) out.push(makeEvidence(ref, 'lnk', `Working folder ${r.workingDir}`, 'StringData'));
  if (r.iconLocation || r.iconEnvironment) out.push(makeEvidence(ref, 'lnk', `Icon ${r.iconEnvironment || r.iconLocation} (index ${r.iconIndex})`, 'StringData / IconEnvironment'));
  if (r.tracker) out.push(makeEvidence(ref, 'lnk', `Made on computer ${r.tracker.machineId}; file ID ${r.tracker.droidFile}${r.tracker.macAddress ? `; network card ${r.tracker.macAddress}` : ''}`, 'TrackerDataBlock'));
  if (r.linkInfo?.volumeLabel || r.linkInfo?.driveSerial) out.push(makeEvidence(ref, 'lnk', `Target was on volume "${r.linkInfo.volumeLabel ?? ''}" (serial ${r.linkInfo.driveSerial ?? '?'}, ${r.linkInfo.driveType ?? '?'} drive)`, 'LinkInfo VolumeID'));
  out.push(makeEvidence(ref, 'lnk', `Target times: created ${r.created ?? '-'}, modified ${r.modified ?? '-'}, accessed ${r.accessed ?? '-'}; target size ${r.targetSize} bytes`, 'ShellLinkHeader'));
  return out;
}
