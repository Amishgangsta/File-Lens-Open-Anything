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
/**
 * Report: one section per plug-in (topic), each opening with a plain sentence, then the records.
 * Followed by the timeline and the custody log check. Written as HTML and JSON.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openCase, targets, evidence, timeline, checkIntegrity } from './case';
import { readCustody } from './custody';
import { getPlugin } from './plugins';
import type { Evidence } from './evidence';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export async function writeReport(dir: string): Promise<{ html: string; json: string }> {
  const info = openCase(dir);
  const integrity = await checkIntegrity(dir);
  const ts = targets(dir), ev = evidence(dir), tl = timeline(dir), custody = readCustody(join(dir, 'custody.jsonl'));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const json = join(dir, 'reports', `report-${stamp}.json`);
  writeFileSync(json, JSON.stringify({ case: info, targets: ts, integrity, evidence: ev, timeline: tl.map((e) => e.id), custody }, null, 2));

  const byPlugin = new Map<string, Evidence[]>();
  for (const e of ev) { const k = e.plugin ?? 'other'; byPlugin.set(k, [...(byPlugin.get(k) ?? []), e]); }
  const row = (e: Evidence) => `<tr><td class="id">${esc(e.id)}</td><td>${esc(e.target.name)}</td><td>${esc(e.observation)}</td><td class="src">${esc(e.source)}</td><td class="c-${e.confidence}">${e.confidence}</td></tr>`;
  const sections = [...byPlugin].map(([id, list]) => {
    const p = getPlugin(id);
    return `<section><h2>${esc(p?.name ?? id)}</h2><p class="plain">${esc(p?.describes ?? '')}</p>
<table><tr><th>Evidence</th><th>Target</th><th>Observation</th><th>Where</th><th></th></tr>${list.map(row).join('')}</table></section>`;
  }).join('\n');
  const ok = integrity.custody.ok && integrity.files.every((f) => f.ok);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(info.name)} — Deep Lens report</title><style>
:root{--bg:#f4f1ea;--ink:#1b1a17;--mute:#6b665c;--rule:#cfc8b8;--amber:#b5761b;--oxide:#a23b2a}
@media (prefers-color-scheme:dark){:root{--bg:#121110;--ink:#e9e3d6;--mute:#9a9385;--rule:#33302b;--amber:#e0a33c;--oxide:#d0614c}}
body{background:var(--bg);color:var(--ink);font:14px/1.5 "IBM Plex Sans Condensed",system-ui,sans-serif;margin:0 auto;max-width:1100px;padding:24px 16px}
h1,h2{font-family:"Instrument Serif",Georgia,serif;font-weight:400}h1{font-size:34px;margin:0}h2{font-size:24px;border-top:1px solid var(--rule);padding-top:16px}
.plain{color:var(--mute)}table{border-collapse:collapse;width:100%;font-size:13px;display:block;overflow-x:auto}td,th{border-bottom:1px solid var(--rule);padding:4px 8px;text-align:left;vertical-align:top}
.id,.src,code,.mono{font-family:"IBM Plex Mono",monospace;font-size:12px}.src{word-break:break-all}.c-derived{color:var(--amber)}.bad{color:var(--oxide)}.good{color:var(--amber)}
</style></head><body>
<h1>${esc(info.name)}</h1><p class="mono">Deep Lens report · case created ${esc(info.created)} · written ${esc(new Date().toISOString())}</p>
<section><h2>Integrity</h2><p class="${ok ? 'good' : 'bad'}">${ok ? 'Every case copy still matches its intake fingerprint, and the custody log chain is unbroken.' : 'PROBLEM: ' + esc(integrity.custody.problem ?? 'a case copy no longer matches its intake fingerprint')}</p>
<table><tr><th>Target</th><th>SHA-256 at intake</th><th>Now</th></tr>${integrity.files.map((f) => `<tr><td>${esc(f.name)}</td><td class="id">${f.sha256}</td><td class="${f.ok ? 'good' : 'bad'}">${f.ok ? 'matches' : esc(f.now)}</td></tr>`).join('')}</table></section>
<section><h2>Targets</h2><table><tr><th>Name</th><th>Size</th><th>SHA-256 / SHA-1 / MD5</th><th>Original location</th></tr>${ts.map((t) => `<tr><td>${esc(t.ref.name)}</td><td>${t.intake.size}</td><td class="id">${t.intake.sha256}<br>${t.intake.sha1}<br>${t.intake.md5}</td><td class="src">${esc(t.originalPath)}</td></tr>`).join('')}</table></section>
${sections}
<section><h2>Timeline</h2><p class="plain">Everything in the case that has a time, oldest first. "Derived" times are interpretations; ZIP times carry no time zone.</p>
<table><tr><th>When</th><th>Target</th><th>Event</th><th>Evidence</th></tr>${tl.map((e) => `<tr><td class="mono">${esc(e.when)}</td><td>${esc(e.target.name)}</td><td>${esc(e.observation)}</td><td class="id">${e.id}</td></tr>`).join('')}</table></section>
<section><h2>Custody log</h2><p class="plain">Every action taken in this case. Each line is chained to the one before it by its hash, so a changed line would show.</p>
<table><tr><th>#</th><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr>${custody.map((c) => `<tr><td>${c.seq}</td><td class="mono">${esc(c.at)}</td><td>${esc(c.who)}</td><td>${esc(c.action)}</td><td class="src">${esc(JSON.stringify(c.detail))}</td></tr>`).join('')}</table></section>
</body></html>`;
  const htmlPath = join(dir, 'reports', `report-${stamp}.html`);
  writeFileSync(htmlPath, html);
  return { html: htmlPath, json };
}
