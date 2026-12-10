// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// Free to use, copy, change and share, including commercially,
// as long as this copyright notice and the MIT license are kept.
// See the LICENSE file.
// ============================================================
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import { channelStats, fmtTime, guessBuses, type LogicCapture } from '../../core/logic';

/** Evidence for a logic recording: channels, activity, and which buses File Lens sees. */
export function logicEvidence(target: TargetRef, cap: LogicCapture, decoded: { decoder: string; summary: string }[] = []): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'logic', obs, src, conf);
  const st = channelStats(cap);
  const out = [ev(`Logic recording (${cap.format}): ${cap.channels.length} channels${cap.rate ? ` at ${cap.rate.toLocaleString()} samples/s` : ''}, ${fmtTime(cap.seconds)}`, cap.format === 'sigrok session' ? 'session metadata' : 'file header')];
  out.push(ev(`Active channels: ${st.filter((s) => s.edges).map((s) => `${s.name} (${s.edges} changes${s.frequency && s.edges > 16 ? `, ~${Math.round(s.frequency).toLocaleString()} Hz` : ''})`).join(', ') || 'none'}; quiet: ${st.filter((s) => !s.edges).map((s) => s.name).join(', ') || 'none'}`, 'level changes per channel'));
  for (const g of guessBuses(cap)) out.push(ev(`Looks like ${g.decoder.toUpperCase()} on ${Object.entries(g.channels).map(([k, v]) => `${k}=${v}`).join(', ')}: ${g.why}`, 'channel timing (File Lens)', 'derived'));
  for (const d of decoded) out.push(ev(`${d.decoder}: ${d.summary}`, 'File Lens decoder', 'derived'));
  for (const n of cap.notes) out.push(ev(n, 'logic reader', 'derived'));
  return out;
}
