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
 * Two website captures compared: pages (matched by path, so a test site and the live site can be compared),
 * and for each page what it shows (title, headings, text, links, forms, buttons, colours, fonts, headers) and what
 * it did while it ran (listeners, AI tools offered, code used); then requests, scripts, cookies and web fonts.
 * Screenshots are compared pixel by pixel separately (pictureCompare), by the caller that can read the files.
 */
import { wasRecorded } from './webRuntime';
import { askedByTheSite, gaps, type CapturedPage, type WebsiteCapture } from './website';

export interface Change { what: string; before?: string; after?: string; added?: string[]; removed?: string[] }
export interface PageCompare { path: string; urlA: string; urlB: string; changes: Change[] }
export interface CaptureCompare {
  a: { startUrl: string; startedAt: string; pages: number; folder: string }; b: { startUrl: string; startedAt: string; pages: number; folder: string };
  /** notCompared: one of the two scans could not read them. That says nothing about the page or the script. */
  pages: { onlyA: string[]; onlyB: string[]; same: string[]; changed: PageCompare[]; notCompared: string[] };
  requests: { hostsAdded: string[]; hostsRemoved: string[]; added: string[]; removed: string[]; statusChanged: Change[]; failedNow: string[]; sizeChanged: Change[] };
  scripts: { added: string[]; removed: string[]; contentChanged: Change[]; sourceMaps: Change[]; newSecrets: Change[]; notCompared: string[] };
  cookies: { added: string[]; removed: string[]; changed: Change[] };
  fonts: { added: string[]; removed: string[] };
  summary: string[];
}

/** Path and query, no host; "/" for the root; no trailing slash; no #fragment. */
export function pageKey(url: string): string {
  try { const u = new URL(url); const p = u.pathname.replace(/\/+$/, '') || '/'; return p + u.search; } catch { return url; }
}
/** Host and path of a request (query left out, so cache-busting numbers don't count as new requests). */
export function requestKey(url: string, sameSite?: { a: string; b: string }): string {
  try { const u = new URL(url); const host = sameSite && u.host === sameSite.b ? sameSite.a : u.host; let path = u.pathname; try { path = decodeURIComponent(path); } catch { /* keep */ } return `${host}${path}`; } catch { return url; }
}
const NOISY_HEADERS = /^(date|age|expires|last-modified|etag|set-cookie|x-request-id|x-amz-[a-z-]+|cf-ray|x-served-by|x-timer|x-cache(-hits)?|server-timing|report-to|nel|x-runtime|content-length|via|x-trace-id|traceparent)$/i;

function setDiff(what: string, a: string[], b: string[], out: Change[]) {
  const A = new Set(a), B = new Set(b); const added = [...B].filter((x) => !A.has(x)), removed = [...A].filter((x) => !B.has(x));
  if (added.length || removed.length) out.push({ what, added, removed });
}
function value(what: string, a: unknown, b: unknown, out: Change[]) { const s = (v: unknown) => (v === undefined || v === null ? '' : String(v)); if (s(a) !== s(b)) out.push({ what, before: s(a), after: s(b) }); }
function record(what: string, a: Record<string, string>, b: Record<string, string>, out: Change[], skip?: RegExp) {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!skip?.test(k) && a[k] !== b[k]) out.push({ what: `${what}: ${k}`, before: a[k] ?? '(none)', after: b[k] ?? '(none)' });
}

export function comparePages(A: CapturedPage, B: CapturedPage, hosts?: { a: string; b: string; originA: string; originB: string }): Change[] {
  const c: Change[] = []; const local = (href: string) => (hosts && href.startsWith(hosts.originB) ? hosts.originA + href.slice(hosts.originB.length) : href);
  value('status', A.status, B.status, c); value('title', A.title, B.title, c); value('description', A.description, B.description, c);
  setDiff('headings', A.headings.map((h) => `h${h.level} ${h.text}`), B.headings.map((h) => `h${h.level} ${h.text}`), c);
  setDiff('menu links', A.navLinks.map((l) => `${l.text} → ${l.href}`), B.navLinks.map((l) => `${l.text} → ${local(l.href)}`), c);
  setDiff('links', A.links.map((l) => l.href), B.links.map((l) => local(l.href)), c);
  setDiff('forms', A.forms.map((f) => `${f.method.toUpperCase()} ${f.action} (${f.inputs.map((i) => `${i.name || '?'}:${i.type}`).join(', ')})`), B.forms.map((f) => `${f.method.toUpperCase()} ${local(f.action)} (${f.inputs.map((i) => `${i.name || '?'}:${i.type}`).join(', ')})`), c);
  setDiff('buttons', A.buttons, B.buttons, c);
  value('pictures', A.images, B.images, c); value('pictures without a description (alt)', A.imagesWithoutAlt, B.imagesWithoutAlt, c);
  if (A.inlineScripts !== undefined && B.inlineScripts !== undefined) value('inline scripts', A.inlineScripts, B.inlineScripts, c); // not counted in Clean room
  const lines = (t: string) => t.split('\n').map((l) => l.trim()).filter(Boolean);
  const la = lines(A.text), lb = lines(B.text); const sa = new Set(la), sb = new Set(lb);
  const tAdd = lb.filter((l) => !sa.has(l)), tRem = la.filter((l) => !sb.has(l));
  if (tAdd.length || tRem.length) c.push({ what: `text (${tAdd.length} line(s) new, ${tRem.length} gone; ${la.length} → ${lb.length} lines)`, added: tAdd.slice(0, 40), removed: tRem.slice(0, 40) });
  record('colour', A.colours, B.colours, c); record('font', A.fonts, B.fonts, c);
  record('header', lower(A.headers), lower(B.headers), c, NOISY_HEADERS);
  const ra = A.runtime, rb = B.runtime;
  // Recorded in one of the two only: that says nothing about the page.
  if (wasRecorded(ra) && wasRecorded(rb)) {
    const ls = (r?: typeof ra) => { const m = new Map<string, number>(); for (const l of r?.listeners ?? []) m.set(`${l.type} on ${l.target}`, (m.get(`${l.type} on ${l.target}`) ?? 0) + l.count); return m; };
    const ma = ls(ra), mb = ls(rb);
    setDiff('event listeners', [...ma.keys()], [...mb.keys()], c);
    setDiff('tools offered to AI agents (WebMCP)', (ra?.tools ?? []).map((t) => `${t.name}(${t.inputs.join(', ')})${t.readOnly ? ' read-only' : ''}`), (rb?.tools ?? []).map((t) => `${t.name}(${t.inputs.join(', ')})${t.readOnly ? ' read-only' : ''}`), c);
  }
  if (ra?.coverage && rb?.coverage) {
    const cov = (r?: typeof ra) => new Map((r?.coverage?.scripts ?? []).map((s) => [requestKey(s.url), s]));
    const ca = cov(ra), cb = cov(rb);
    for (const [k, s] of cb) { const o = ca.get(hosts ? k.replace(hosts.b, hosts.a) : k) ?? ca.get(k); if (o && o.bytes && s.bytes) { const pa = Math.round((o.used / o.bytes) * 100), pb = Math.round((s.used / s.bytes) * 100); if (Math.abs(pa - pb) >= 5) c.push({ what: `code used: ${k}`, before: `${pa}% of ${o.bytes} B`, after: `${pb}% of ${s.bytes} B` }); } }
  }
  return c;
}
const lower = (h: Record<string, string>) => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), v]));

export function compareCaptures(A: WebsiteCapture, B: WebsiteCapture): CaptureCompare {
  const host = (u: string) => { try { return new URL(u).host; } catch { return ''; } };
  const ha = host(A.startUrl), hb = host(B.startUrl); const origin = (u: string) => { try { return new URL(u).origin; } catch { return ''; } };
  const hosts = ha && hb && ha !== hb ? { a: ha, b: hb, originA: origin(A.startUrl), originB: origin(B.startUrl) } : undefined;
  const pa = new Map(A.pages.map((p) => [pageKey(p.url), p])), pb = new Map(B.pages.map((p) => [pageKey(p.url), p]));
  const changed: PageCompare[] = [], same: string[] = [], unreadPages: string[] = [];
  for (const [k, p] of pa) { const q = pb.get(k); if (!q) continue; if (p.error || q.error) { unreadPages.push(k); continue; } const ch = comparePages(p, q, hosts); if (ch.length) changed.push({ path: k, urlA: p.url, urlB: q.url, changes: ch }); else same.push(k); }
  const onlyA = [...pa.keys()].filter((k) => !pb.has(k)), onlyB = [...pb.keys()].filter((k) => !pa.has(k));
  // requests (the other site's own host counted as the same site)
  const ra = new Map<string, (typeof A.requests)[number]>(), rb = new Map<string, (typeof B.requests)[number]>();
  for (const r of askedByTheSite(A.requests)) if (!ra.has(requestKey(r.url))) ra.set(requestKey(r.url), r);
  for (const r of askedByTheSite(B.requests)) { const k = requestKey(r.url, hosts); if (!rb.has(k)) rb.set(k, r); }
  const hostsOf = (m: Map<string, unknown>) => new Set([...m.keys()].map((k) => k.split('/')[0]));
  const hA = hostsOf(ra), hB = hostsOf(rb);
  const statusChanged: Change[] = [], sizeChanged: Change[] = [], failedNow: string[] = [];
  for (const [k, r] of rb) { const o = ra.get(k); if (!o) continue; if ((o.status ?? 0) !== (r.status ?? 0)) statusChanged.push({ what: k, before: String(o.status ?? o.failed ?? ''), after: String(r.status ?? r.failed ?? '') }); if (r.failed && !o.failed) failedNow.push(`${k} (${r.failed})`); if (o.bytes && r.bytes && Math.abs(r.bytes - o.bytes) / o.bytes > 0.1 && Math.abs(r.bytes - o.bytes) > 512) sizeChanged.push({ what: k, before: `${o.bytes} B`, after: `${r.bytes} B` }); }
  // scripts
  // In Clean room no script, font or running page is looked at: beside a scan that did, that is no difference.
  const alike = !A.clean === !B.clean, unreadScripts: string[] = [], isUnread = (s: (typeof A.scripts)[number]) => !!s.unread || (!s.bytes && !s.sha256);
  const sa = new Map((alike ? A.scripts : []).map((s) => [requestKey(s.url), s])), sb = new Map((alike ? B.scripts : []).map((s) => [requestKey(s.url, hosts), s]));
  const contentChanged: Change[] = [], sourceMaps: Change[] = [], newSecrets: Change[] = [];
  for (const [k, s] of sb) {
    const o = sa.get(k); if (!o) continue; if (isUnread(o) || isUnread(s)) { unreadScripts.push(k); continue; }
    if ((o.sha256 && s.sha256 && o.sha256 !== s.sha256) || (!o.sha256 && o.bytes !== s.bytes)) contentChanged.push({ what: k, before: `${o.bytes} B${o.sha256 ? ` ${o.sha256.slice(0, 12)}` : ''}`, after: `${s.bytes} B${s.sha256 ? ` ${s.sha256.slice(0, 12)}` : ''}` });
    const mapState = (x: typeof s) => (x.sourceMap ? (x.sourceMap.status === 200 ? `source map readable (${x.sourceMap.sources} files${x.sourceMap.hasSourcesContent ? ', with source' : ''})` : `source map ${x.sourceMap.status}`) : 'no source map');
    if (mapState(o) !== mapState(s)) sourceMaps.push({ what: k, before: mapState(o), after: mapState(s) });
    const sec = (x: typeof s) => x.secrets.map((z) => `${z.label}: ${z.match}`); const ns = sec(s).filter((z) => !sec(o).includes(z)); if (ns.length) newSecrets.push({ what: k, added: ns });
  }
  for (const [k, s] of sb) if (!sa.has(k) && s.secrets.length) newSecrets.push({ what: `${k} (new script)`, added: s.secrets.map((z) => `${z.label}: ${z.match}`) });
  // cookies
  const ck = (c: (typeof A.cookies)[number], h?: { a: string; b: string }) => `${c.name} @ ${h ? c.domain.replace(h.b.replace(/:\d+$/, ''), h.a.replace(/:\d+$/, '')) : c.domain}${c.path}`;
  const cflags = (c: (typeof A.cookies)[number]) => [c.secure ? 'Secure' : 'not Secure', c.httpOnly ? 'HttpOnly' : 'readable by scripts', `SameSite=${c.sameSite || 'unset'}`, c.session ? 'session' : 'kept'].join(', ');
  const ca = new Map(A.cookies.map((c) => [ck(c), c])), cb = new Map(B.cookies.map((c) => [ck(c, hosts), c]));
  const cookieChanged: Change[] = []; for (const [k, c] of cb) { const o = ca.get(k); if (o && cflags(o) !== cflags(c)) cookieChanged.push({ what: k, before: cflags(o), after: cflags(c) }); }
  const fk = (f: NonNullable<WebsiteCapture['fonts']>[number]) => `${f.family} ${f.weight} ${f.style}`;
  const fa = new Set((alike ? A.fonts ?? [] : []).map(fk)), fb = new Set((alike ? B.fonts ?? [] : []).map(fk));
  const r: CaptureCompare = {
    a: { startUrl: A.startUrl, startedAt: A.startedAt, pages: A.pages.length, folder: A.folder }, b: { startUrl: B.startUrl, startedAt: B.startedAt, pages: B.pages.length, folder: B.folder },
    pages: { onlyA, onlyB, same, changed, notCompared: unreadPages },
    requests: { hostsAdded: [...hB].filter((h) => !hA.has(h)), hostsRemoved: [...hA].filter((h) => !hB.has(h)), added: [...rb.keys()].filter((k) => !ra.has(k)), removed: [...ra.keys()].filter((k) => !rb.has(k)), statusChanged, failedNow, sizeChanged },
    scripts: { added: [...sb.keys()].filter((k) => !sa.has(k)), removed: [...sa.keys()].filter((k) => !sb.has(k)), contentChanged, sourceMaps, newSecrets, notCompared: unreadScripts },
    cookies: { added: [...cb.keys()].filter((k) => !ca.has(k)), removed: [...ca.keys()].filter((k) => !cb.has(k)), changed: cookieChanged },
    fonts: { added: [...fb].filter((f) => !fa.has(f)), removed: [...fa].filter((f) => !fb.has(f)) },
    summary: [],
  };
  const s = r.summary;
  s.push(`Pages: ${same.length} the same, ${changed.length} changed, ${onlyA.length} only in A, ${onlyB.length} only in B.${unreadPages.length ? ` ${unreadPages.length} not compared, because one of the scans could not read them: ${unreadPages.slice(0, 5).join(', ')}.` : ''}${hosts ? ` (${hb} compared as if it were ${ha}.)` : ''}`);
  s.push(`Requests: ${r.requests.added.length} new, ${r.requests.removed.length} gone, ${statusChanged.length} with a different answer${r.requests.hostsAdded.length ? `; new hosts: ${r.requests.hostsAdded.join(', ')}` : ''}.`);
  if (alike) s.push(`Scripts: ${r.scripts.added.length} new, ${r.scripts.removed.length} gone, ${contentChanged.length} changed.${unreadScripts.length ? ` ${unreadScripts.length} not compared, because one of the scans could not read them.` : ''}${newSecrets.length ? ` NEW possible secrets in ${newSecrets.length} script(s).` : ''}`);
  else s.push('Scripts, fonts and what the pages did while they ran are not compared: one of the two scans was made in Clean room, which does not look at them.');
  if (r.cookies.added.length || r.cookies.removed.length || cookieChanged.length) s.push(`Cookies: ${r.cookies.added.length} new, ${r.cookies.removed.length} gone, ${cookieChanged.length} with different settings.`);
  for (const [name, x] of [['A', A], ['B', B]] as const) { const g = gaps(x); if (g.length) s.push(`Scan ${name} could not measure everything, so what seems new or gone there may not be: ${g.slice(0, 5).join(' | ')}${g.length > 5 ? ` | and ${g.length - 5} more` : ''}`); }
  const tools = changed.flatMap((p) => p.changes.filter((x) => x.what.startsWith('tools offered')));
  if (tools.length) s.push(`AI agent tools (WebMCP) changed on ${tools.length} page(s).`);
  return r;
}
