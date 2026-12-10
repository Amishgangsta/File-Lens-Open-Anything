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
import { formatHz, type IqInfo, type IqReport } from '../../core/iq';

/** Evidence for a radio recording: what it is, its bursts and codings, and what rtl_433 decoded. */
export function radioEvidence(target: TargetRef, info: IqInfo, r: IqReport, messages?: { time?: number; model: string; protocol?: number; fields: Record<string, unknown> }[]): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'radio', obs, src, conf);
  const out = [ev(`Radio recording: ${r.format} samples at ${formatHz(r.rate).replace('Hz', 'samples/s')}${r.centerHz ? `, centred on ${formatHz(r.centerHz)}` : ''}, ${r.seconds.toFixed(3)} s (${r.samples.toLocaleString()} samples); signal ${r.snrDb} dB above the noise`, `sample format and rate from the ${info.from}`)];
  if (r.bursts.length) out.push(ev(`${r.bursts.length} burst(s) of on/off signal: ${r.bursts.slice(0, 8).map((b) => `at ${(b.start * 1000).toFixed(1)} ms, ${b.pulses} pulses${b.coding ? `, ${b.coding}` : ''}${b.rows?.length ? ` ${[...new Set(b.rows)].slice(0, 3).join(' ')}` : ''}`).join('; ')}`, 'signal envelope (File Lens reader)', 'derived'));
  for (const b of r.bursts.filter((x) => x.coding).slice(0, 5)) out.push(ev(`Burst ${b.n}: pulses ${b.pulseWidths.map((c) => `${c.us} µs ×${c.count}`).join(', ')}; gaps ${b.gapWidths.map((c) => `${c.us} µs ×${c.count}`).join(', ')}; looks like ${b.coding}; rtl_433 flex spec ${b.flex}`, 'pulse timings (File Lens reader)', 'derived'));
  if (messages) out.push(ev(messages.length ? `rtl_433 decoded ${messages.length} message(s): ${[...new Set(messages.map((m) => m.model))].slice(0, 10).join(', ')}` : 'rtl_433 decoded no device messages with its default decoders', 'rtl_433 (sandboxed, no network)'));
  for (const m of (messages ?? []).slice(0, 10)) out.push(ev(`${m.model}${m.protocol ? ` (decoder ${m.protocol})` : ''} at ${m.time ?? '?'} s: ${Object.entries(m.fields).filter(([k]) => !['mod', 'freq', 'rssi', 'snr', 'noise', 'freq1', 'freq2'].includes(k)).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ').slice(0, 300)}`, 'rtl_433 message'));
  for (const n of [...info.notes, ...r.notes]) out.push(ev(n, 'radio reader', 'derived'));
  return out;
}
