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
 * Stand-in: a recorded site (a network recording, or a File Lens website capture's network.har) turned into a file of
 * answers that a small local web server plays back, so a copied site (or a rebuilt front end) runs with no internet.
 *
 * Matching a request, best first: same origin + method + path + query (repeats played back in recorded order) →
 * same origin + method + path, closest query → same method + path on any recorded origin → same origin + method +
 * path template (/api/users/42 answers /api/users/7) → no answer (logged). Addresses of the recorded origins inside
 * pages, scripts, styles and JSON are rewritten to the stand-in, so links and API calls stay on this computer.
 */
import { pathTemplate, type Header, type WebEntry } from './netrec';

export interface StandinAnswer {
  id: number; method: string; origin: string; path: string; query: string; template: string;
  status: number; statusText?: string; headers: Header[]; mime?: string;
  /** File of the body inside the stand-in folder (bodies/…), when the recording had it. */
  body?: string; bodyBytes: number; noBody?: string; entry: number;
}
export interface StandinRoute { method: string; origin: string; template: string; answers: number; statuses: Record<string, number> }
export interface StandinFile {
  kind: 'filelens-standin'; version: 1; built: string; source: string; mainOrigin: string; origins: string[];
  routes: StandinRoute[]; answers: StandinAnswer[]; skipped: { entry: number; url: string; why: string }[]; notes: string[];
}
export type MatchHow = 'exact' | 'closest query' | 'other origin' | 'path template' | 'page fallback';

const ORIGIN_PREFIX = '/__origin/';
const sortQuery = (q: string) => (q ? q.replace(/^\?/, '').split('&').filter(Boolean).sort().join('&') : '');
const originOf = (u: URL) => `${u.protocol}//${u.host}`;

/** Build the answers from recorded requests. `bodyOf` returns each entry's response body, if recorded. */
export function buildStandin(entries: WebEntry[], source: string, bodyOf: (e: WebEntry) => Uint8Array | undefined, o: { mainOrigin?: string } = {}): { file: StandinFile; bodies: (Uint8Array | undefined)[] } {
  const answers: StandinAnswer[] = [], bodies: (Uint8Array | undefined)[] = [], skipped: StandinFile['skipped'] = [], notes: string[] = [];
  const perOrigin = new Map<string, number>();
  for (const e of entries) {
    let u: URL; try { u = new URL(e.url); } catch { skipped.push({ entry: e.n, url: e.url, why: 'not a web address' }); continue; }
    // Nothing was kept of it: an empty answer must not be played back as if it were the site's.
    if (e.notKept) { skipped.push({ entry: e.n, url: e.url, why: e.resBody?.note ?? 'not kept' }); continue; }
    if (!/^(https?|wss?):$/.test(u.protocol)) { skipped.push({ entry: e.n, url: e.url, why: `${u.protocol} address` }); continue; }
    if (/^wss?:$/.test(u.protocol) || e.messages?.length) { skipped.push({ entry: e.n, url: e.url, why: 'WebSocket (messages are listed in the recording, not played back)' }); continue; }
    if (!e.status || e.status <= 0) { skipped.push({ entry: e.n, url: e.url, why: e.error ? `failed when recorded: ${e.error}` : 'no answer recorded' }); continue; }
    const origin = originOf(u); perOrigin.set(origin, (perOrigin.get(origin) ?? 0) + 1);
    const b = bodyOf(e); const id = answers.length;
    const mime = e.resBody?.mime ?? e.resHeaders.find(([k]) => k.toLowerCase() === 'content-type')?.[1];
    const noBody = b ? undefined : e.status === 204 || e.status === 304 || (e.status >= 300 && e.status < 400) || e.method === 'HEAD' ? undefined : e.resBody?.note ?? 'the recording has no body for this answer';
    answers.push({ id, method: e.method.toUpperCase(), origin, path: u.pathname || '/', query: sortQuery(u.search), template: pathTemplate(u.pathname || '/'),
      status: e.status, statusText: e.statusText, headers: e.resHeaders, mime, body: b ? `bodies/${String(id).padStart(5, '0')}.bin` : undefined, bodyBytes: b?.length ?? 0, noBody, entry: e.n });
    bodies.push(b);
  }
  const origins = [...perOrigin.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  let mainOrigin = o.mainOrigin ?? '';
  if (!mainOrigin) { const firstDoc = entries.find((e) => !e.notKept && ((e.resourceType ?? '').toLowerCase() === 'document' || /text\/html/i.test(e.resBody?.mime ?? ''))); try { mainOrigin = firstDoc ? originOf(new URL(firstDoc.url)) : origins[0] ?? ''; } catch { mainOrigin = origins[0] ?? ''; } }
  const routes = new Map<string, StandinRoute>();
  for (const a of answers) { const k = `${a.method} ${a.origin}${a.template}`; const r = routes.get(k) ?? { method: a.method, origin: a.origin, template: a.template, answers: 0, statuses: {} }; r.answers++; r.statuses[a.status] = (r.statuses[a.status] ?? 0) + 1; routes.set(k, r); }
  const missing = answers.filter((a) => a.noBody).length;
  if (missing) notes.push(`${missing} answer(s) were recorded without their body; the stand-in sends their status and headers with an empty body.`);
  const theirs = entries.filter((e) => e.notKept).length;
  if (theirs) notes.push(`${theirs} request(s) were only noted when recorded (not the site's own): the stand-in has no answer for them.`);
  if (skipped.length > theirs) notes.push(`${skipped.length - theirs} request(s) could not be played back (failed when recorded, WebSocket, or not a web address).`);
  return { file: { kind: 'filelens-standin', version: 1, built: new Date().toISOString(), source, mainOrigin, origins, routes: [...routes.values()], answers, skipped, notes }, bodies };
}

/** Which recorded origin and path a request to the stand-in means: /__origin/<host>/… is another recorded origin. */
export function requestTarget(file: StandinFile, rawPath: string): { origin: string; path: string; query: string } {
  const q = rawPath.indexOf('?'); let path = q < 0 ? rawPath : rawPath.slice(0, q); const query = sortQuery(q < 0 ? '' : rawPath.slice(q + 1));
  let origin = file.mainOrigin;
  if (path.startsWith(ORIGIN_PREFIX)) {
    const rest = path.slice(ORIGIN_PREFIX.length); const slash = rest.indexOf('/'); const key = decodeURIComponent(slash < 0 ? rest : rest.slice(0, slash));
    origin = file.origins.find((x) => x === key || x.replace(/^[a-z]+:\/\//, '') === key) ?? `https://${key}`; path = slash < 0 ? '/' : rest.slice(slash);
  }
  return { origin, path: path || '/', query };
}

/** Find the recorded answer for a request. `seen` counts repeats so the same address is answered in recorded order. */
export function findAnswer(file: StandinFile, method: string, rawPath: string, seen: Map<string, number> = new Map()): { answer: StandinAnswer; how: MatchHow } | null {
  const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase(); const t = requestTarget(file, rawPath);
  const pick = (list: StandinAnswer[], how: MatchHow) => { const k = `${how}|${m}|${t.origin}|${t.path}|${t.query}`; const i = seen.get(k) ?? 0; seen.set(k, i + 1); return { answer: list[Math.min(i, list.length - 1)], how }; };
  const same = file.answers.filter((a) => a.method === m && a.origin === t.origin && a.path === t.path);
  const exact = same.filter((a) => a.query === t.query); if (exact.length) return pick(exact, 'exact');
  if (same.length) { const want = new Set(t.query.split('&').filter(Boolean)); const score = (a: StandinAnswer) => a.query.split('&').filter((p) => want.has(p)).length; const best = Math.max(...same.map(score)); return pick(same.filter((a) => score(a) === best), 'closest query'); }
  const other = file.answers.filter((a) => a.method === m && a.path === t.path); if (other.length) return pick(other, 'other origin');
  const tpl = pathTemplate(t.path); const byTpl = file.answers.filter((a) => a.method === m && a.origin === t.origin && a.template === tpl && a.template !== a.path); if (byTpl.length) return pick(byTpl, 'path template');
  // A page address the recording only has with or without a trailing slash or index.html.
  if (m === 'GET') { const alt = [t.path.endsWith('/') ? `${t.path}index.html` : `${t.path}/`, t.path.replace(/\/index\.html?$/, '/')]; const page = file.answers.filter((a) => a.method === 'GET' && a.origin === t.origin && alt.includes(a.path)); if (page.length) return pick(page, 'page fallback'); }
  return null;
}

/** Where a recorded origin lives on the stand-in. */
export function standinBase(file: StandinFile, origin: string, base: string) { return origin === file.mainOrigin ? base : `${base}${ORIGIN_PREFIX}${origin.replace(/^[a-z]+:\/\//, '')}`; }

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Rewrite recorded origins inside text (HTML, scripts, styles, JSON; also JSON-escaped slashes and // addresses). */
export function rewriteOrigins(text: string, file: StandinFile, base: string): string {
  const ws = base.replace(/^http/, 'ws');
  for (const origin of [...file.origins].sort((a, b) => b.length - a.length)) {
    const host = origin.replace(/^[a-z]+:\/\//, ''); const to = standinBase(file, origin, base); const toWs = standinBase(file, origin, ws);
    const h = escRe(host);
    text = text.replace(new RegExp(`https?:(\\\\?/)\\1${h}(?![\\w.-])`, 'g'), (_m, sl: string) => sl === '/' ? to : to.replace(/\//g, '\\/'))
      .replace(new RegExp(`wss?:(\\\\?/)\\1${h}(?![\\w.-])`, 'g'), (_m, sl: string) => sl === '/' ? toWs : toWs.replace(/\//g, '\\/'))
      .replace(new RegExp(`(["'(=\\s])//${h}(?![\\w.-])`, 'g'), (_m, pre: string) => `${pre}${to}`);
  }
  return text;
}
export const isTextMime = (mime = '') => /^text\/|javascript|json|xml|svg|ecmascript|manifest|x-www-form-urlencoded/i.test(mime);

const DROP = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'strict-transport-security', 'alt-svc', 'content-security-policy', 'content-security-policy-report-only', 'report-to', 'reporting-endpoints', 'nel', 'expect-ct', 'public-key-pins', 'upgrade', 'proxy-connection', 'trailer', 'access-control-allow-origin', 'access-control-allow-credentials']);
/** Headers to send: transport and HTTPS-only headers left out, cookies made to work on http://127.0.0.1, redirects kept local. */
export function answerHeaders(a: StandinAnswer, file: StandinFile, base: string, rewrite: boolean): Header[] {
  const out: Header[] = [];
  for (const [k0, v] of a.headers) {
    const k = k0.toLowerCase(); if (DROP.has(k) || k.startsWith(':')) continue;
    if (k === 'set-cookie') { out.push([k0, v.split(/;\s*/).filter((p) => !/^(domain|secure|samesite|partitioned)\b/i.test(p)).join('; ')]); continue; }
    if (k === 'location' && rewrite) { out.push([k0, rewriteOrigins(v, file, base)]); continue; }
    out.push([k0, v]);
  }
  return out;
}

/** Short report of a stand-in file. */
export function describeStandin(file: StandinFile) {
  const byKind: Record<string, number> = {};
  for (const a of file.answers) { const m = (a.mime ?? '').split(';')[0] || 'unknown'; byKind[m] = (byKind[m] ?? 0) + 1; }
  return { source: file.source, built: file.built, mainOrigin: file.mainOrigin, origins: file.origins, answers: file.answers.length, withoutBody: file.answers.filter((a) => a.noBody).length,
    routes: file.routes.length, skipped: file.skipped.length, kinds: Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([mime, count]) => ({ mime, count })),
    apiRoutes: file.routes.filter((r) => r.template !== r.template.replace(/\{(n|uuid|hex|date|email|token)\}/g, '') || /\/api\/|graphql|\.json$/i.test(r.template) || r.method !== 'GET').slice(0, 200), notes: file.notes };
}
