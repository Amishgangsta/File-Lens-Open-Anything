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
 * Application report: one picture of a web application built from whatever was recorded of it — File Lens website
 * scans, HAR files, saved HTML and CSS, screenshots and recorded user steps (Chrome Recorder, Playwright traces, File
 * Lens's own button presses). Each piece is tied to the screen it belongs to and, where times exist, each user step
 * to the requests it set off. Everything here is pure; the desktop side reads the files.
 */

import { THEIRS } from './website';
import { reportWords } from '../locales/reports';
import type { Language } from '../locales/language';

export type StepKind = 'navigate' | 'click' | 'type' | 'key' | 'scroll' | 'submit' | 'hover' | 'other';
export interface Step { n: number; kind: StepKind; target: string; value?: string; url?: string; time?: number; end?: number; result?: string; appeared?: string[]; disappeared?: string[]; source: string;
  /** The recorder went back afterwards (File Lens presses a button, notes what happened, then returns to the page). */
  stays?: boolean }
export interface Request { method: string; url: string; type?: string; status?: number; start?: number; page?: string; mime?: string; source: string }
export interface HtmlFacts { title?: string; headings: string[]; forms: { action: string; method: string; fields: string[] }[]; buttons: string[]; links: number; scripts: string[]; styles: string[]; classes: string[]; ids: string[]; images: number }
export interface CssFacts { rules: number; classes: string[]; ids: string[]; colours: string[]; fonts: string[]; media: string[]; imports: string[]; assets: string[] }
export interface Shot { name: string; url?: string; time?: number; view?: string; width?: number; height?: number; file?: string; source: string }
export interface AppInput {
  name: string;
  requests: Request[]; steps: Step[]; shots: Shot[];
  html: { name: string; url?: string; facts: HtmlFacts }[];
  css: { name: string; url?: string; facts: CssFacts }[];
  pages?: { url: string; title?: string; headings?: string[]; buttons?: string[]; forms?: HtmlFacts['forms']; colours?: Record<string, string>; fonts?: Record<string, string>; source: string }[];
  notes?: string[];
}
export interface Screen {
  key: string; url: string; title?: string; sources: string[];
  html?: HtmlFacts; css: { name: string; matched: boolean; facts: CssFacts }[]; shots: Shot[]; steps: number[];
  requests: { total: number; byType: Record<string, number>; hosts: string[]; api: Request[] };
  formTargets: { form: string; request?: string }[];
  unusedCssClasses?: number; usedCssClasses?: number;
}
export interface StepLink { step: Step; screen?: string; requests: Request[]; shot?: Shot; basis: string }
export interface ApiUse { key: string; method: string; path: string; host: string; count: number; screens: string[]; steps: number[] }
export interface AppReport {
  name: string; screens: Screen[]; timeline: StepLink[]; api: ApiUse[];
  totals: { requests: number; hosts: number; screens: number; steps: number; shots: number; html: number; css: number };
  hosts: { host: string; requests: number; firstParty: boolean }[];
  loose: { shots: string[]; css: string[]; requests: number }; notes: string[];
}

// ── Reading ────────────────────────────────────────────────────────────────

const strip = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const attr = (tag: string, name: string) => { const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : undefined; };
const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** Facts from saved HTML: title, headings, forms and their fields, buttons, scripts, style sheets, classes and ids. */
export function readHtml(text: string): HtmlFacts {
  const t = text.replace(/<!--[\s\S]*?-->/g, '');
  const body = t.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(t)?.[1];
  const headings = [...body.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => strip(m[2])).filter(Boolean).slice(0, 40);
  const forms = [...body.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].map((m) => ({
    action: attr(m[1], 'action') ?? '', method: (attr(m[1], 'method') ?? 'GET').toUpperCase(),
    fields: [...m[2].matchAll(/<(input|select|textarea)\b([^>]*)>/gi)].map((f) => attr(f[2], 'name') || attr(f[2], 'id') || attr(f[2], 'type') || f[1]).filter((x) => x && x !== 'hidden').slice(0, 30) as string[],
  }));
  const buttons = uniq([...body.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => strip(m[2]) || attr(m[1], 'aria-label') || attr(m[1], 'title') || '').filter(Boolean)).slice(0, 60);
  const scripts = uniq([...t.matchAll(/<script\b([^>]*)>/gi)].map((m) => attr(m[1], 'src')).filter(Boolean) as string[]);
  const styles = uniq([...t.matchAll(/<link\b([^>]*)>/gi)].filter((m) => /stylesheet/i.test(attr(m[1], 'rel') ?? '')).map((m) => attr(m[1], 'href')).filter(Boolean) as string[]);
  const classes = uniq([...body.matchAll(/\sclass\s*=\s*("([^"]*)"|'([^']*)')/gi)].flatMap((m) => (m[2] ?? m[3] ?? '').split(/\s+/)).filter(Boolean));
  const ids = uniq([...body.matchAll(/\sid\s*=\s*("([^"]*)"|'([^']*)')/gi)].map((m) => m[2] ?? m[3] ?? '').filter(Boolean));
  return { title: title ? strip(title) : undefined, headings, forms, buttons, links: (body.match(/<a\b[^>]*\shref=/gi) ?? []).length, scripts, styles, classes, ids, images: (body.match(/<img\b/gi) ?? []).length };
}

/** Facts from a style sheet: rule count, the classes and ids it styles, colours, fonts, screen widths, imports and files it loads. */
export function readCss(text: string): CssFacts {
  const t = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...t.matchAll(/([^{}@;]+)\{/g)].map((m) => m[1]);
  const colours = uniq([...t.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi)].map((m) => m[0].toLowerCase().replace(/\s+/g, ''))).slice(0, 60);
  const fonts = uniq([...t.matchAll(/font-family\s*:\s*([^;}]+)/gi)].map((m) => m[1].split(',')[0].trim().replace(/^["']|["']$/g, ''))).filter((f) => !/^var\(/.test(f)).slice(0, 30);
  return {
    rules: selectors.length,
    classes: uniq(selectors.flatMap((s) => [...s.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]))),
    ids: uniq(selectors.flatMap((s) => [...s.matchAll(/#(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]))),
    colours, fonts,
    media: uniq([...t.matchAll(/@media\s*([^{]+)\{/gi)].map((m) => m[1].trim().replace(/\s+/g, ' '))).slice(0, 30),
    imports: uniq([...t.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)/gi)].map((m) => m[1])),
    assets: uniq([...t.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((m) => m[1]).filter((u) => !u.startsWith('data:'))).slice(0, 80),
  };
}

const KIND: Record<string, StepKind> = { navigate: 'navigate', click: 'click', doubleClick: 'click', change: 'type', keyDown: 'key', keyUp: 'key', scroll: 'scroll', hover: 'hover', waitForElement: 'other', waitForExpression: 'other', setViewport: 'other', close: 'other' };
/** Steps from a Chrome DevTools Recorder (or Puppeteer Replay) JSON file. It has no times, only the order. */
export function readRecorder(text: string, source = 'Chrome Recorder'): Step[] {
  const j = JSON.parse(text) as { steps?: Array<Record<string, unknown>> };
  if (!Array.isArray(j.steps)) throw new Error('Not a Chrome Recorder file: no steps.');
  const out: Step[] = [];
  for (const s of j.steps) {
    const type = String(s.type ?? '');
    if (type === 'keyUp' || type === 'setViewport') continue;
    const sel = Array.isArray(s.selectors) ? (s.selectors as unknown[]).flat().map(String) : [];
    const label = sel.find((x) => x.startsWith('aria/'))?.slice(5) ?? sel.find((x) => x.startsWith('text/'))?.slice(5) ?? sel[0] ?? '';
    const nav = Array.isArray(s.assertedEvents) ? (s.assertedEvents as Array<Record<string, unknown>>).find((e) => e.type === 'navigation') : undefined;
    out.push({ n: out.length + 1, kind: KIND[type] ?? 'other', target: type === 'navigate' ? String(s.url ?? '') : type === 'keyDown' ? String(s.key ?? '') : label || type,
      value: s.value !== undefined ? String(s.value) : undefined, url: type === 'navigate' ? String(s.url ?? '') : nav?.url ? String(nav.url) : undefined, result: nav ? `went to ${nav.title || nav.url}` : undefined, source });
  }
  return out;
}

/** Steps from Playwright trace actions (these have start and end times). */
export function stepsFromTrace(actions: Array<{ title: string; params: string; start?: number; end?: number; error?: string; page?: string }>, source = 'Playwright trace'): Step[] {
  return actions.filter((a) => !/^(expect|waitFor|evaluate|screenshot|close|newPage|newContext|route)/i.test(a.title)).map((a, i) => {
    const t = a.title.toLowerCase(); let p: Record<string, unknown> = {}; try { p = JSON.parse(a.params) as Record<string, unknown>; } catch { /* plain text */ }
    const kind: StepKind = /goto|navigate/.test(t) ? 'navigate' : /fill|type|press|selectoption|check/.test(t) ? (/press/.test(t) ? 'key' : 'type') : /click|tap|dblclick/.test(t) ? 'click' : /hover/.test(t) ? 'hover' : /scroll/.test(t) ? 'scroll' : 'other';
    return { n: i + 1, kind, target: String(p.url ?? p.selector ?? a.title), value: p.value !== undefined ? String(p.value) : p.key !== undefined ? String(p.key) : undefined,
      url: kind === 'navigate' ? String(p.url ?? '') : undefined, time: a.start, end: a.end, result: a.error ? `failed: ${a.error}` : undefined, source };
  });
}

/** A light HAR reader for the report: keeps method, address, type, status and start time; drops bodies (HARs can be hundreds of MB). */
export function harRequests(text: string, source: string): { requests: Request[]; pages: { id: string; title: string; start?: number }[] } {
  const j = JSON.parse(text.replace(/^\uFEFF/, ''), (k, v) => (k === 'text' && typeof v === 'string' ? undefined : v)) as { log?: { entries?: J[]; pages?: J[] } };
  const log = j.log; if (!log || !Array.isArray(log.entries)) throw new Error(`${source}: not a HAR file (no log.entries).`);
  const pages = (log.pages ?? []).map((p) => ({ id: String(p.id ?? ''), title: String(p.title ?? ''), start: Date.parse(String(p.startedDateTime ?? '')) || undefined }));
  const pageUrl = new Map(pages.map((p) => [p.id, p.title]));
  return { pages, requests: log.entries.filter((e) => e.response?.content?.comment !== THEIRS).map((e) => ({ method: String(e.request?.method ?? 'GET'), url: String(e.request?.url ?? ''), type: e._resourceType ? String(e._resourceType) : undefined,
    status: Number(e.response?.status) || undefined, start: Date.parse(String(e.startedDateTime ?? '')) || undefined, page: e.pageref ? pageUrl.get(String(e.pageref)) || undefined : undefined,
    mime: e.response?.content?.mimeType ? String(e.response.content.mimeType).split(';')[0] : undefined, source })) };
}

// ── Tying it together ──────────────────────────────────────────────────────

/** The address of a screen: origin and path, without query, hash or a trailing slash. */
export function screenKey(url: string): string {
  try { const u = new URL(url); return `${u.origin}${u.pathname.replace(/\/+$/, '') || '/'}`.toLowerCase(); } catch { return url.toLowerCase(); }
}
const host = (url: string) => { try { return new URL(url).host; } catch { return ''; } };
const pathOf = (url: string) => { try { return new URL(url).pathname; } catch { return url; } };
const base = (s: string) => s.split(/[\\/]/).pop()!.split('?')[0].toLowerCase();

/** What kind of request this is, from the browser's own label or from the address and type. */
export function requestType(r: Request): string {
  const t = (r.type ?? '').toLowerCase();
  if (/^(xhr|fetch)$/.test(t)) return 'api';
  if (t === 'document' || t === 'navigation') return 'page';
  if (/script|stylesheet|image|font|media/.test(t)) return t.replace('stylesheet', 'style');
  const p = pathOf(r.url).toLowerCase(); const m = (r.mime ?? '').toLowerCase();
  if (/\.(js|mjs)$/.test(p) || /javascript/.test(m)) return 'script';
  if (/\.css$/.test(p) || /text\/css/.test(m)) return 'style';
  if (/\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(p) || /^image\//.test(m)) return 'image';
  if (/\.(woff2?|ttf|otf)$/.test(p) || /font/.test(m)) return 'font';
  if (/\.(mp4|webm|m3u8|mp3)$/.test(p) || /^(video|audio)\//.test(m)) return 'media';
  if (/json|graphql|x-ndjson|event-stream/.test(m) || /\/(api|trpc|graphql|v\d+)\//.test(p) || r.method !== 'GET') return 'api';
  if (/html/.test(m)) return 'page';
  return 'other';
}
/** A route with its changing parts (numbers, ids) replaced, so repeated calls group together. */
export const route = (r: Request) => `${r.method} ${host(r.url)}${pathOf(r.url).split('/').map((s) => (/^\d+$|^[0-9a-f-]{16,}$|^[A-Za-z0-9_-]{20,}$/.test(s) ? ':id' : s)).join('/')}`;

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const WINDOW = 4000; // a step's requests: from the step until the next step, at most this many ms after it ends

export function buildAppReport(input: AppInput): AppReport {
  const notes = [...(input.notes ?? [])];
  const screens = new Map<string, Screen>();
  const screen = (url: string, source: string): Screen => {
    const key = screenKey(url); let s = screens.get(key);
    if (!s) { s = { key, url, sources: [], css: [], shots: [], steps: [], requests: { total: 0, byType: {}, hosts: [], api: [] }, formTargets: [] }; screens.set(key, s); }
    if (!s.sources.includes(source)) s.sources.push(source);
    return s;
  };
  for (const p of input.pages ?? []) { const s = screen(p.url, p.source); s.title ??= p.title; if (!s.html && (p.headings || p.buttons || p.forms)) s.html = { title: p.title, headings: p.headings ?? [], forms: p.forms ?? [], buttons: p.buttons ?? [], links: 0, scripts: [], styles: [], classes: [], ids: [], images: 0 }; }
  for (const h of input.html) {
    const url = h.url ?? input.requests.find((r) => requestType(r) === 'page' && base(r.url) === base(h.name))?.url ?? `file:///${h.name}`;
    const s = screen(url, h.name); s.html = h.facts; s.title ??= h.facts.title;
  }
  // page loads in the recordings are screens too
  for (const r of input.requests) if (requestType(r) === 'page' && r.method === 'GET' && (!r.status || r.status < 400) && /^https?:/.test(r.url)) screen(r.url, r.source);
  for (const st of input.steps) if (st.kind === 'navigate' && st.url) screen(st.url, st.source);

  // requests belong to the screen named by the recording, else the last page load before them
  const loads = input.requests.filter((r) => requestType(r) === 'page' && r.start).sort((a, b) => a.start! - b.start!);
  const owner = (r: Request) => {
    if (r.page) { const k = screenKey(r.page); if (screens.has(k)) return screens.get(k)!; }
    if (r.start) { let best: Request | undefined; for (const l of loads) { if (l.start! <= r.start) best = l; else break; } if (best) return screens.get(screenKey(best.url)); }
    return undefined;
  };
  let loose = 0;
  const firstParty = new Set([...screens.values()].map((s) => host(s.url)).filter(Boolean));
  const hostCount = new Map<string, number>();
  const apiMap = new Map<string, ApiUse>();
  for (const r of input.requests) {
    const h = host(r.url); if (h) hostCount.set(h, (hostCount.get(h) ?? 0) + 1);
    const s = owner(r); const type = requestType(r);
    if (!s) loose++; else { s.requests.total++; s.requests.byType[type] = (s.requests.byType[type] ?? 0) + 1; if (h && !s.requests.hosts.includes(h)) s.requests.hosts.push(h); if (type === 'api' && s.requests.api.length < 400) s.requests.api.push(r); }
    if (type === 'api') { const k = route(r); const a = apiMap.get(k) ?? { key: k, method: r.method, path: k.slice(k.indexOf('/')), host: h, count: 0, screens: [], steps: [] }; a.count++; if (s && !a.screens.includes(s.key)) a.screens.push(s.key); apiMap.set(k, a); }
  }

  // style sheets: tied to the screens whose HTML links them, and checked against the classes those screens use
  for (const c of input.css) {
    let tied = false;
    for (const s of screens.values()) {
      if (!s.html) continue;
      if (s.html.styles.some((href) => base(href) === base(c.url ?? c.name))) { s.css.push({ name: c.name, matched: true, facts: c.facts }); tied = true; }
    }
    if (!tied) {
      const users = [...screens.values()].filter((s) => s.html?.classes.length && c.facts.classes.some((k) => s.html!.classes.includes(k)));
      for (const s of users) s.css.push({ name: c.name, matched: false, facts: c.facts });
      if (!users.length && screens.size === 1) [...screens.values()][0].css.push({ name: c.name, matched: false, facts: c.facts });
    }
  }
  for (const s of screens.values()) {
    if (!s.html?.classes.length || !s.css.length) continue;
    const styled = new Set(s.css.flatMap((c) => c.facts.classes));
    s.usedCssClasses = s.html.classes.filter((k) => styled.has(k)).length;
    s.unusedCssClasses = [...styled].filter((k) => !s.html!.classes.includes(k)).length;
  }
  // forms: matched to the request that sends them
  for (const s of screens.values()) for (const f of s.html?.forms ?? []) {
    let target: string; try { target = new URL(f.action || s.url, s.url).toString(); } catch { target = f.action; }
    const hit = input.requests.find((r) => r.method === f.method && screenKey(r.url) === screenKey(target));
    s.formTargets.push({ form: `${f.method} ${f.action || '(this page)'}${f.fields.length ? ` with ${f.fields.join(', ')}` : ''}`, request: hit ? `${hit.method} ${hit.url}${hit.status ? ` (${hit.status})` : ''}` : undefined });
  }

  // screenshots: by address, by page number in the name (page-03-…), else by time
  const order = [...screens.values()];
  const shotLoose: string[] = [];
  const timed = [...loads, ...input.steps.filter((s) => s.kind === 'navigate' && s.time && s.url).map((s) => ({ url: s.url!, start: s.time! }))].sort((a, b) => a.start! - b.start!);
  for (const sh of input.shots) {
    let s = sh.url ? screens.get(screenKey(sh.url)) : undefined;
    const num = /page-(\d+)/i.exec(sh.name);
    if (!s && num && input.pages?.[Number(num[1]) - 1]) s = screens.get(screenKey(input.pages[Number(num[1]) - 1].url));
    if (!s && sh.time) { let best: { url: string } | undefined; for (const l of timed) { if (l.start! <= sh.time) best = l; else break; } if (best) s = screens.get(screenKey(best.url)); }
    if (s) s.shots.push(sh); else shotLoose.push(sh.name);
  }

  // the user's steps: which screen each happened on, what it set off, and the nearest screenshot
  // typed text is replaced by dots of the same length before anything is kept
  const steps = input.steps.map((st) => (st.value !== undefined && st.kind === 'type' ? { ...st, value: '•'.repeat(Math.min(st.value.length, 200)) } : st));
  const timeline: StepLink[] = [];
  let here: Screen | undefined = order[0];
  steps.forEach((st, i) => {
    if (st.kind === 'navigate' && st.url) here = screens.get(screenKey(st.url)) ?? here;
    const at = here; if (at && !at.steps.includes(st.n)) at.steps.push(st.n);
    let reqs: Request[] = []; let basis = 'order only (this recording has no times)';
    if (st.time) {
      const next = steps.slice(i + 1).find((x) => x.time)?.time ?? Infinity;
      const until = Math.min(next, (st.end ?? st.time) + WINDOW);
      reqs = input.requests.filter((r) => r.start !== undefined && r.start >= st.time! - 50 && r.start < until);
      basis = `requests started from the step until ${next === Infinity || next > until ? `${WINDOW / 1000} s after it` : 'the next step'}`;
    } else if (st.result?.startsWith('went to') && st.url) {
      reqs = input.requests.filter((r) => requestType(r) === 'page' && screenKey(r.url) === screenKey(st.url!)).slice(0, 1);
      basis = 'the page load the recording says it led to';
    }
    for (const r of reqs) if (requestType(r) === 'api') { const a = apiMap.get(route(r)); if (a && !a.steps.includes(st.n)) a.steps.push(st.n); }
    const shot = st.time ? input.shots.filter((s) => s.time && s.time >= st.time!).sort((a, b) => a.time! - b.time!)[0] : undefined;
    if (st.result?.startsWith('went to') && st.url && !st.stays) here = screens.get(screenKey(st.url)) ?? here;
    timeline.push({ step: st, screen: at?.key, requests: reqs, shot, basis });
  });

  if (!input.requests.length) notes.push('No network recording was given, so screens show no requests and steps show no calls.');
  const untimed = input.steps.filter((s) => !s.time);
  if (untimed.length && untimed.every((s) => s.stays || s.kind === 'navigate') && untimed.some((s) => s.stays)) notes.push('File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.');
  else if (untimed.length && !input.steps.some((s) => s.time)) notes.push('The recorded steps have no times, so the calls each step made cannot be told apart; only navigation is tied to its page load.');
  if (input.requests.length && !input.requests.some((r) => r.start) && input.steps.some((s) => s.time)) notes.push('The network recording has no times, so steps could not be tied to requests.');
  if (shotLoose.length) notes.push(`${shotLoose.length} screenshot(s) could not be tied to a screen (no address, page number or time).`);
  const cssLoose = input.css.filter((c) => ![...screens.values()].some((s) => s.css.some((x) => x.name === c.name))).map((c) => c.name);
  if (cssLoose.length) notes.push(`${cssLoose.length} style sheet(s) are not linked from any saved HTML and share no classes with it.`);

  return {
    name: input.name, screens: order, timeline,
    api: [...apiMap.values()].sort((a, b) => b.count - a.count),
    totals: { requests: input.requests.length, hosts: hostCount.size, screens: order.length, steps: steps.length, shots: input.shots.length, html: input.html.length, css: input.css.length },
    hosts: [...hostCount].sort((a, b) => b[1] - a[1]).map(([h, n]) => ({ host: h, requests: n, firstParty: [...firstParty].some((f) => h === f || h.endsWith('.' + f.replace(/^www\./, ''))) })),
    loose: { shots: shotLoose, css: cssLoose, requests: loose }, notes,
  };
}

// ── The report as text ─────────────────────────────────────────────────────

/** "1 screen", "2 screens". */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const STEP_WORD: Record<StepKind, string> = { navigate: 'Opened', click: 'Pressed', type: 'Typed into', key: 'Pressed the key', scroll: 'Scrolled', submit: 'Sent the form', hover: 'Pointed at', other: 'Did' };
export function stepText(s: Step, language: Language = 'en'): string {
  const { word } = reportWords(language);
  // Typed text is never shown (it can be an email, a password or a code); only its length.
  const v = s.value !== undefined && s.kind === 'type' ? ` (${s.value.length} ${word(s.value.length === 1 && language !== 'en' ? 'character' : 'characters')})` : '';
  return `${word(STEP_WORD[s.kind])} ${s.target}${v}${s.result ? ` → ${s.result}` : ''}${s.appeared?.length ? ` → ${word('appeared')}: ${s.appeared.slice(0, 6).join(', ')}` : ''}`;
}

export function appReportMarkdown(r: AppReport, language: Language = 'en'): string {
  const { word, count, note } = reportWords(language);
  const L: string[] = [`# ${word('Application report')}: ${r.name}`, ''];
  const t = r.totals;
  L.push(`${count(t.screens, 'screen')} · ${count(t.steps, 'recorded step')} · ${count(t.requests, 'request')} ${word('to')} ${count(t.hosts, 'host')} · ${count(r.api.length, 'back-end call')} · ${count(t.shots, 'screenshot')} · ${t.html} HTML ${word('and')} ${count(t.css, 'CSS file')}`, '');
  if (r.notes.length) { L.push('## ' + word('What could not be tied together'), ''); for (const n of r.notes) L.push(`- ${note(n)}`); L.push(''); }
  L.push('## ' + word('Screens'), '');
  for (const s of r.screens) {
    L.push(`### ${s.title || s.url}`, '', `${word('Address')}: ${s.url}  `, `${word('From')}: ${s.sources.join(', ')}`, '');
    if (s.html) {
      if (s.html.headings.length) L.push(`- ${word('Headings')}: ${s.html.headings.slice(0, 8).join(' · ')}`);
      if (s.html.buttons.length) L.push(`- ${word('Buttons')}: ${s.html.buttons.slice(0, 15).join(', ')}`);
      for (const f of s.formTargets) L.push(`- ${word('Form')} ${f.form}${f.request ? ` → ${word('sent as')} ${f.request}` : ' → ' + word('not seen being sent')}`);
    }
    for (const c of s.css) L.push(`- ${word('Style sheet')} ${c.name}${c.matched ? '' : ' (' + word('matched by shared classes') + ')'}: ${count(c.facts.rules, 'rule')}${c.facts.fonts.length ? `, ${word('fonts')} ${c.facts.fonts.slice(0, 4).join(', ')}` : ''}${c.facts.colours.length ? `, ${count(c.facts.colours.length, 'colour')}` : ''}${c.facts.media.length ? `, ${count(c.facts.media.length, 'screen-size rule')}` : ''}`);
    if (s.usedCssClasses !== undefined) L.push(`- ${word('Classes')}: ${s.usedCssClasses} ${language === 'en' ? `used on this screen ${s.usedCssClasses === 1 ? 'is' : 'are'} styled` : word('used on this screen')}; ${count(s.unusedCssClasses ?? 0, 'styled class', 'styled classes')} ${word('not used here')}`);
    if (s.requests.total) L.push(`- ${word('Loads')} ${count(s.requests.total, 'request')} (${Object.entries(s.requests.byType).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ')}) ${word('from')} ${count(s.requests.hosts.length, 'host')}`);
    const api = uniq(s.requests.api.map(route));
    if (api.length) L.push(`- ${word('Back-end calls')}: ${api.slice(0, 12).join('; ')}${api.length > 12 ? `; ${word('and')} ${api.length - 12} ${word('more')}` : ''}`);
    if (s.shots.length) L.push(`- ${word('Screenshots')}: ${s.shots.map((x) => x.name).slice(0, 6).join(', ')}`);
    if (s.steps.length) L.push(`- ${word('Recorded steps here')}: ${s.steps.slice(0, 20).join(', ')}`);
    L.push('');
  }
  if (r.timeline.length) {
    L.push('## ' + word('What the user did'), '');
    for (const x of r.timeline) {
      const api = uniq(x.requests.filter((q) => requestType(q) === 'api').map(route));
      L.push(`${x.step.n}. ${stepText(x.step, language)}${x.screen ? ` (${word('on')} ${x.screen})` : ''}`);
      if (x.requests.length) L.push(`   - ${word('Set off')} ${count(x.requests.length, 'request')}${api.length ? `; ${word('back-end calls')}: ${api.slice(0, 8).join('; ')}${api.length > 8 ? '; …' : ''}` : ''} (${note(x.basis)})`);
      if (x.shot) L.push(`   - ${word('Screenshot after it')}: ${x.shot.name}`);
    }
    L.push('');
  }
  if (r.api.length) {
    L.push('## ' + word('Back-end calls'), '', '| ' + ['Call', 'Times', 'Screens', 'Steps'].map(word).join(' | ') + ' |', '|---|---|---|---|');
    for (const a of r.api.slice(0, 80)) L.push(`| ${a.key} | ${a.count} | ${a.screens.length} | ${a.steps.join(', ') || '—'} |`);
    if (r.api.length > 80) L.push('', `…${word('and')} ${r.api.length - 80} ${word('more')}.`);
    L.push('');
  }
  if (r.hosts.length) { L.push('## ' + word('Hosts'), ''); for (const h of r.hosts.slice(0, 40)) L.push(`- ${h.host}: ${count(h.requests, 'request')}${h.firstParty ? '' : ' (' + word('external') + ')'}`); L.push(''); }
  return L.join('\n');
}
