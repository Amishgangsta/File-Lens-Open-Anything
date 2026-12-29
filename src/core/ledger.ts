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
 * Rebuild ledger: everything a rebuild must match (pages, forms, buttons, menu links, API calls, AI agent tools,
 * fonts; from code: endpoints, routes, settings, WebMCP tools), each ticked off only with proof. A coverage score
 * says how much is proven and what each open item still needs; the claim check refuses "done" unless every item in
 * scope is proven and every proof is still intact (its file exists and has the fingerprint it had).
 */
import { pageKey } from './captureCompare';
import type { JsGraph } from './jsapp';
import { pathTemplate } from './netrec';
import { wasRecorded } from './webRuntime';
import { askedByTheSite, type WebsiteCapture } from './website';

export type Layer = 'page' | 'form' | 'button' | 'menu link' | 'api call' | 'ai agent tool' | 'font' | 'endpoint in code' | 'route' | 'setting';
export type Status = 'open' | 'proven' | 'failed' | 'out of scope';
export interface Proof { kind: 'capture' | 'code' | 'evidence' | 'note'; ref: string; sha256?: string; detail: string; at: string }
export interface Expectation { id: string; layer: Layer; what: string; where: string; key: string; status: Status; proof: Proof[]; needs: string; note?: string }
export interface Ledger { kind: 'filelens-ledger'; version: 1; name: string; created: string; source: { kind: 'website capture' | 'javascript app'; ref: string; sha256?: string; label: string }; expectations: Expectation[]; checks: { at: string; against: string; proven: number; failed: number; /** Not measured in that check. */ unknown?: number }[] }

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const apiTemplate = (url: string) => { try { const u = new URL(url); return pathTemplate(u.pathname); } catch { return url; } };
const NEEDS: Record<Layer, string> = {
  page: 'a capture of the rebuild with this page (same path) answering',
  form: 'the same form (same fields) on that page of the rebuild',
  button: 'a button with this text on that page of the rebuild',
  'menu link': 'a menu link with this text and target in the rebuild',
  'api call': 'the rebuild making this call (a capture of it, or a watch while it runs)',
  'ai agent tool': 'the rebuild offering this tool to AI agents (WebMCP)',
  font: 'the rebuild loading this font family',
  'endpoint in code': 'this address in the rebuild\'s code',
  route: 'this route in the rebuild\'s code',
  setting: 'this build-time setting read by the rebuild\'s code',
};
function add(list: Expectation[], seen: Set<string>, layer: Layer, what: string, where: string, key: string) {
  const k = `${layer}|${key}`; if (seen.has(k)) return; seen.add(k);
  list.push({ id: `${layer.replace(/\s+/g, '-')}-${list.filter((e) => e.layer === layer).length + 1}`, layer, what, where, key, status: 'open', proof: [], needs: NEEDS[layer] });
}

/** What a rebuild of a captured site must show and do. */
export function ledgerFromCapture(c: WebsiteCapture): Expectation[] {
  const out: Expectation[] = [], seen = new Set<string>();
  for (const p of c.pages) {
    if (p.error) continue; const path = pageKey(p.url);
    add(out, seen, 'page', `${path} "${p.title}"`, path, path);
    for (const f of p.forms) { const fields = f.inputs.filter((i) => i.name).map((i) => i.name).sort(); add(out, seen, 'form', `form ${f.method.toUpperCase()} ${apiTemplate(f.action) || f.action} with ${fields.join(', ') || 'no named fields'}`, path, `${path}|${fields.join(',')}`); }
    for (const b of p.buttons) if (norm(b)) add(out, seen, 'button', `button "${b.trim().slice(0, 80)}"`, path, `${path}|${norm(b)}`);
    for (const l of p.navLinks) if (norm(l.text)) add(out, seen, 'menu link', `"${l.text.trim().slice(0, 60)}" → ${pageKey(l.href)}`, path, `${norm(l.text)}|${pageKey(l.href)}`);
    for (const t of p.runtime?.tools ?? []) add(out, seen, 'ai agent tool', `${t.name}${t.inputs.length ? `(${t.inputs.join(', ')})` : ''}`, path, t.name);
  }
  const start = (() => { try { return new URL(c.startUrl).host; } catch { return ''; } })();
  for (const r of askedByTheSite(c.requests)) {
    if (!/^(xhr|fetch|eventsource|websocket)$/i.test(r.type)) continue;
    let host = ''; try { host = new URL(r.url).host; } catch { continue; }
    if (host !== start) continue; // the site's own API; other sites (analytics, ads) are not part of the rebuild
    add(out, seen, 'api call', `${r.method} ${apiTemplate(r.url)}`, pageKey(r.pageUrl), `${r.method}|${apiTemplate(r.url)}`);
  }
  for (const f of c.fonts ?? []) add(out, seen, 'font', `${f.family} ${f.weight} ${f.style}`, '', norm(f.family));
  return out;
}
/** What a rebuild of a JavaScript app must contain, from its code. */
export function ledgerFromGraph(g: JsGraph): Expectation[] {
  const out: Expectation[] = [], seen = new Set<string>();
  for (const e of g.endpoints) add(out, seen, 'endpoint in code', e.url, `${e.file}:${e.line}`, codeKey(e.url));
  for (const r of g.routes) add(out, seen, 'route', r, '', r);
  for (const e of g.env) add(out, seen, 'setting', e, '', e);
  for (const t of g.webmcp) add(out, seen, 'ai agent tool', t.name, `${t.file}:${t.line}`, t.name);
  return out;
}
const codeKey = (url: string) => url.replace(/\$\{[^}]*\}/g, '{x}').replace(/^\{x\}(?=\/)/, '').replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '');

const now = () => new Date().toISOString();
/** Tick off what a capture of the rebuild shows. Items it lacks are marked failed with what was found instead. */
export function checkWithCapture(l: Ledger, r: WebsiteCapture, ref: { path: string; sha256?: string }): { proven: number; failed: number; unknown?: number } {
  const got = ledgerFromCapture(r); const have = new Map(got.map((e) => [`${e.layer}|${e.key}`, e]));
  const pages = new Set(r.pages.filter((p) => !p.error).map((p) => pageKey(p.url)));
  // What this capture could not measure is not missing from the rebuild: such an item stays as it was.
  const read = r.pages.filter((p) => !p.error), unmeasured: Partial<Record<Layer, boolean>> = {
    'ai agent tool': r.clean || read.some((p) => !wasRecorded(p.runtime)),
    font: r.clean || [...(r.missed ?? []), ...read.flatMap((p) => p.missed ?? [])].some((m) => m.step === 'fonts'),
  };
  let proven = 0, failed = 0, unknown = 0;
  for (const e of l.expectations) {
    if (e.status === 'out of scope' || !['page', 'form', 'button', 'menu link', 'api call', 'ai agent tool', 'font'].includes(e.layer)) continue;
    const hit = have.get(`${e.layer}|${e.key}`);
    if (hit) { e.status = 'proven'; e.note = undefined; e.proof.push({ kind: 'capture', ref: ref.path, sha256: ref.sha256, detail: `found in the capture of ${r.startUrl} (${r.startedAt}): ${hit.what}${hit.where ? ` on ${hit.where}` : ''}`, at: now() }); proven++; }
    else if (unmeasured[e.layer]) { e.note = `Not measured in the capture of ${r.startUrl} (${r.startedAt})${r.clean ? ': it was made in Clean room' : ''}.`; unknown++; }
    else {
      // The latest check counts: something proven before and missing now has gone backwards.
      const pageThere = !e.where || pages.has(e.where);
      e.status = 'failed'; e.note = `Not in the capture of ${r.startUrl} (${r.startedAt})${e.layer !== 'page' && e.where && !pageThere ? `: the page ${e.where} was not captured` : ''}.`; failed++;
    }
  }
  const sum = { proven, failed, ...(unknown ? { unknown } : {}) };
  l.checks.push({ at: now(), against: `capture ${r.startUrl} ${r.startedAt}`, ...sum });
  return sum;
}
/** Tick off what the rebuild's code contains. */
export function checkWithGraph(l: Ledger, g: JsGraph, ref: { path: string; sha256?: string }): { proven: number; failed: number } {
  const got = ledgerFromGraph(g); const have = new Map(got.map((e) => [`${e.layer}|${e.key}`, e]));
  let proven = 0, failed = 0;
  for (const e of l.expectations) {
    if (e.status === 'out of scope' || !['endpoint in code', 'route', 'setting', 'ai agent tool'].includes(e.layer)) continue;
    const hit = have.get(`${e.layer}|${e.key}`);
    if (hit) { e.status = 'proven'; e.note = undefined; e.proof.push({ kind: 'code', ref: ref.path, sha256: ref.sha256, detail: `found in the rebuild's code: ${hit.what}${hit.where ? ` at ${hit.where}` : ''}`, at: now() }); proven++; }
    else { e.status = 'failed'; e.note = 'Not found in the rebuild\'s code.'; failed++; }
  }
  l.checks.push({ at: now(), against: `code ${ref.path}`, proven, failed });
  return { proven, failed };
}

/** Share of in-scope expectations proven, by layer, with the open gaps and what each still needs. */
export function ledgerCoverage(l: Ledger) {
  const inScope = l.expectations.filter((e) => e.status !== 'out of scope'); const proven = inScope.filter((e) => e.status === 'proven');
  const layers = [...new Set(l.expectations.map((e) => e.layer))].map((layer) => { const all = inScope.filter((e) => e.layer === layer); const ok = all.filter((e) => e.status === 'proven').length; return { layer, total: all.length, proven: ok, failed: all.filter((e) => e.status === 'failed').length, open: all.filter((e) => e.status === 'open').length, percent: all.length ? Math.round((ok / all.length) * 100) : 100 }; });
  return { total: l.expectations.length, inScope: inScope.length, proven: proven.length, failed: inScope.filter((e) => e.status === 'failed').length, open: inScope.filter((e) => e.status === 'open').length, outOfScope: l.expectations.length - inScope.length,
    percent: inScope.length ? Math.round((proven.length / inScope.length) * 1000) / 10 : 0, layers, gaps: inScope.filter((e) => e.status !== 'proven').map((e) => ({ id: e.id, layer: e.layer, what: e.what, where: e.where, status: e.status, needs: e.needs, note: e.note })) };
}

/**
 * The claim check: "the rebuild is done" holds only if every in-scope item is proven and every proof still stands:
 * its file exists and, when a fingerprint was recorded, still has it. `look` returns a file's SHA-256 (undefined if
 * it is gone).
 */
export function claimCheck(l: Ledger, look: (path: string) => string | undefined) {
  const problems: { id: string; what: string; problem: string }[] = []; const cache = new Map<string, string | undefined>();
  const sha = (p: string) => { if (!cache.has(p)) cache.set(p, look(p)); return cache.get(p); };
  for (const e of l.expectations) {
    if (e.status === 'out of scope') continue;
    if (e.status !== 'proven') { problems.push({ id: e.id, what: `${e.layer}: ${e.what}`, problem: e.status === 'failed' ? `failed: ${e.note ?? 'not found in the rebuild'}` : `no proof yet (needs ${e.needs})` }); continue; }
    const fileProofs = e.proof.filter((p) => p.kind !== 'note');
    if (!fileProofs.length) { problems.push({ id: e.id, what: `${e.layer}: ${e.what}`, problem: 'marked proven with a note only; a capture, code or evidence record is needed' }); continue; }
    const good = fileProofs.filter((p) => { const now2 = sha(p.ref); return now2 !== undefined && (!p.sha256 || p.sha256 === now2); });
    if (!good.length) { const p = fileProofs[fileProofs.length - 1]; const now2 = sha(p.ref); problems.push({ id: e.id, what: `${e.layer}: ${e.what}`, problem: now2 === undefined ? `its proof is gone (${p.ref})` : `its proof changed since it was recorded (${p.ref})` }); }
  }
  const cov = ledgerCoverage(l);
  return { done: problems.length === 0 && cov.inScope > 0, verdict: problems.length === 0 && cov.inScope > 0 ? `Done: all ${cov.inScope} item(s) in scope are proven and every proof is intact.` : `Not done: ${problems.length} of ${cov.inScope} item(s) in scope lack sound proof.`, coverage: cov.percent, problems };
}
