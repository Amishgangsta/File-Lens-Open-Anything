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
import { apiSurface, summariseRecording, type WebRecording } from '../../core/netrec';

const when = (t?: number) => (t === undefined ? '?' : new Date(t).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'));
/** Evidence for a saved web recording; secret values are masked. */
export function webRecordingEvidence(target: TargetRef, rec: WebRecording): Evidence[] {
  const s = summariseRecording(rec); const api = apiSurface(rec.entries).filter((r) => r.kind === 'api');
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'web-recording', obs, src, conf);
  const out = [ev(`${rec.format}${rec.version ? ` (${rec.version})` : ''}${rec.creator ? `, made by ${rec.creator}` : ''}${rec.browser ? `, browser ${rec.browser}` : ''}: ${s.requests} request${s.requests === 1 ? '' : 's'} to ${s.hosts.length} host${s.hosts.length === 1 ? '' : 's'}${s.from ? `, ${when(s.from)} to ${when(s.to)}` : ''}`, 'recording header and entries')];
  if (s.hosts.length) out.push(ev(`Hosts: ${s.hosts.slice(0, 15).map((h) => `${h.host} (${h.requests}${h.ips.length ? `, ${h.ips.join(' ')}` : ''})`).join(', ')}${s.hosts.length > 15 ? `, and ${s.hosts.length - 15} more` : ''}`, 'request URLs and server addresses'));
  if (api.length) out.push(ev(`${api.length} API routes: ${api.slice(0, 20).map((r) => `${r.method} ${r.origin}${r.template}`).join('; ')}${api.length > 20 ? `; and ${api.length - 20} more` : ''}`, 'requests grouped by method, origin and path template', 'derived'));
  for (const a of s.auth.slice(0, 10)) out.push(ev(`Credentials sent to ${a.host} in ${a.header}: ${a.value} (value hidden)`, `request ${a.entry} headers`));
  if (s.cookies.length) out.push(ev(`Cookies set: ${[...new Set(s.cookies.map((c) => `${c.name} by ${c.host}${c.flags ? ` (${c.flags})` : ''}`))].slice(0, 20).join('; ')}`, 'Set-Cookie response headers'));
  if (s.failed.length) out.push(ev(`${s.failed.length} request(s) failed: ${s.failed.slice(0, 5).map((f) => `${f.url}: ${f.error}`).join('; ')}`, 'entries without an answer'));
  if (s.processes.length) out.push(ev(`Programs that made the requests: ${s.processes.join(', ')}`, 'Fiddler session flags (x-processinfo)'));
  if (s.websockets) out.push(ev(`${s.websockets} WebSocket connection(s) with their messages`, 'WebSocket entries'));
  for (const c of rec.quic ?? []) out.push(ev(`QUIC connection ${c.odcid ?? c.n} (${c.vantage ?? '?'})${c.remote ? ` to ${c.remote}` : ''}${c.version ? `, version ${c.version}` : ''}${c.alpn ? `, ${c.alpn}` : ''}: ${c.packetsSent} packets sent, ${c.packetsReceived} received, ${c.lost} lost, ${c.requests} HTTP/3 requests${c.closed ? `; closed: ${c.closed}` : ''}`, c.source));
  if (rec.actions?.length) { const bad = rec.actions.filter((a) => a.error); out.push(ev(`${rec.actions.length} test actions${bad.length ? `, ${bad.length} failed: ${bad.slice(0, 5).map((a) => `${a.title}: ${a.error}`).join('; ')}` : ', none failed'}`, 'trace.trace before/after events')); }
  if (rec.trace) out.push(ev(`Playwright trace: ${rec.trace.browser ?? '?'} on ${rec.trace.platform ?? '?'}${rec.trace.title ? `, "${rec.trace.title}"` : ''}${rec.trace.viewport ? `, viewport ${rec.trace.viewport}` : ''}; ${rec.trace.screenshots} screenshots, ${rec.trace.snapshots} page snapshots; ${rec.console?.length ?? 0} console messages`, 'trace.trace context-options'));
  for (const n of rec.notes) out.push(ev(n, 'web recording reader', 'derived'));
  return out;
}
