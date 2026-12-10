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
import { summariseCapture, type Capture } from '../../core/pcap';

/** Evidence for a network capture: what it holds, names looked up, sites contacted, devices seen. */
export function captureEvidence(target: TargetRef, c: Capture): Evidence[] {
  const s = summariseCapture(c);
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'capture', obs, src, conf);
  const out: Evidence[] = [ev(`${c.format} capture: ${c.total.toLocaleString()} packets, ${c.bytes.toLocaleString()} bytes over ${s.seconds.toFixed(3)} s on ${c.interfaces.length} interface(s) (${[...new Set(c.interfaces.map((i) => i.linkName))].join(', ')})`, `${c.format} headers`)];
  if (c.first !== undefined) out.push(ev(`First packet ${new Date(c.first * 1000).toISOString()}, last ${new Date((c.last ?? c.first) * 1000).toISOString()}`, 'packet times'));
  if (s.application || s.os || s.hardware) out.push(ev(`Recorded with ${[s.application, s.os, s.hardware].filter(Boolean).join(' · ')}`, 'pcapng section header'));
  out.push(ev(`${c.flows.length} conversations; top protocols: ${s.protocols.slice(0, 8).map((p) => `${p.name} ${p.packets}`).join(', ')}`, 'File Lens packet decoder', 'derived'));
  for (const d of s.dns.slice(0, 100)) out.push(ev(`DNS ${d.question}${d.answers.length ? ` → ${d.answers.slice(0, 6).join(', ')}` : ' (no answer seen)'}`, 'DNS packets'));
  for (const t of s.tls.slice(0, 100)) out.push(ev(`TLS to ${t.server}:${t.port}${t.sni ? ` for server name ${t.sni}` : ''}${t.version ? `, ${t.version}` : ''}${t.alpn ? `, offers ${t.alpn.join('/')}` : ''}`, `conversation ${t.flow} (TLS hello)`));
  for (const h of s.http.slice(0, 100)) out.push(ev(`HTTP ${h.method} ${h.host ?? h.server}${h.uri}${h.status ? ` → ${h.status}` : ''}${h.userAgent ? ` (User-Agent ${h.userAgent})` : ''}`, `conversation ${h.flow} (HTTP)`));
  for (const d of s.dhcp.slice(0, 40)) out.push(ev(`DHCP ${d.type} from ${d.client}${d.hostname ? ` named "${d.hostname}"` : ''}${d.requested ? `, asks for ${d.requested}` : ''}${d.yiaddr ? `, given ${d.yiaddr}` : ''}`, `packet ${d.n} (DHCP)`));
  for (const n of c.notes) out.push(ev(n, 'capture reader', 'derived'));
  return out;
}
