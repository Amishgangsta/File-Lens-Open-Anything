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
import type { JsGraph } from '../../core/jsapp';
import type { summariseMap } from '../../core/sourcemap';

/** Evidence for JavaScript read without running it: what it was built with, from, and what it talks to. */
export function jsAppEvidence(target: TargetRef, g: JsGraph, maps: { name: string; summary: ReturnType<typeof summariseMap> }[] = []): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'javascript', obs, src, conf);
  const out = [ev(`JavaScript: ${g.totals.files} file(s), ${g.totals.bytes.toLocaleString()} bytes, ${g.totals.functions.toLocaleString()} functions${g.totals.modules ? `, ${g.totals.modules} bundled modules` : ''}${g.bundlers.length ? `; built with ${g.bundlers.join(', ')}` : ''}`, 'parsed scripts (not run)')];
  if (g.libraries.length) out.push(ev(`Libraries named in licence banners: ${[...new Map(g.libraries.map((l) => [l.name, l])).values()].slice(0, 20).map((l) => `${l.name}${l.version ? ` ${l.version}` : ''}`).join(', ')}`, 'licence comments'));
  if (g.endpoints.length) out.push(ev(`Network addresses in the code: ${[...new Set(g.endpoints.map((e) => e.url))].slice(0, 25).join(', ')}${g.endpoints.length > 25 ? ' …' : ''}`, 'fetch / XMLHttpRequest / WebSocket / client calls and address strings'));
  if (g.routes.length) out.push(ev(`Routes: ${g.routes.slice(0, 30).join(', ')}`, 'path: properties', 'derived'));
  if (g.env.length) out.push(ev(`Build-time settings read: ${g.env.slice(0, 30).join(', ')}`, 'process.env / import.meta.env'));
  if (g.webmcp.length) out.push(ev(`WebMCP tools this page offers to AI agents: ${g.webmcp.map((w) => `${w.name}${w.description ? ` ("${w.description}")` : ''}`).join(', ')}`, 'navigator.modelContext calls'));
  for (const m of maps) out.push(ev(`Source map ${m.name}: ${m.summary.sources} original files (${m.summary.ownFiles} own, ${m.summary.packages.length} npm packages), ${m.summary.withText} with their full text`, 'source map'));
  for (const n of g.notes) out.push(ev(n, 'JavaScript reader', 'derived'));
  return out;
}
