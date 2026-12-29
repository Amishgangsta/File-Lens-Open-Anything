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
 * The survey: a quick look at a whole website before the full inspection, so nobody has to guess a page limit.
 * It reads the site's own page list (robots.txt and sitemaps) and links, groups the pages by design (one design for
 * all /videos/… pages), notes languages and areas behind sign-in, and recommends which pages the full inspection
 * should visit. Deeper levels add what each kind of page loads (companies, size), the back end, and a design check.
 */

export type SurveyLevel = 1 | 2 | 3 | 4;
export const SURVEY_LEVELS: Array<{ level: SurveyLevel; name: string; about: string; minutes: string }> = [
  { level: 1, name: 'Quick look', about: 'The site\'s page list (sitemaps) and links: sections, page counts, languages, areas behind sign-in.', minutes: 'under a minute' },
  { level: 2, name: 'Standard', about: 'Quick look, plus one example of each kind of page opened: its title, the outside companies it loads (payments, AI, sign-in, age check, tracking) and its size.', minutes: 'a few minutes' },
  { level: 3, name: 'Deep', about: 'Standard, plus the scripts read for the back end: API calls, AI providers, models, routes and costs, plans, prices and coin packs.', minutes: 'a few minutes' },
  { level: 4, name: 'Everything', about: 'Deep, plus a design check (two pages of each group compared, so look-alike pages really share one design) and each page\'s buttons, tabs and switches counted.', minutes: 'about 5 minutes' },
];

export type SurveyRow = {
  /** "/videos/…" for a group of pages sharing a design, "/upgrade" for a one-off page. */
  section: string;
  kind: 'one-off' | 'group';
  pages: number;
  /** Addresses to visit in the full inspection (all of a one-off, a spread of examples for a group). */
  examples: string[];
  /** Every address in the section (kept for "visit all"). */
  all: string[];
  /** Other languages this section also comes in (fr, de…). */
  languages: string[];
  signIn: boolean;
  /** The section exists only in translated pages (the same pages in other languages): not ticked. */
  translationsOnly?: boolean;
  recommended: boolean;
  // Level 2 and up
  title?: string;
  companies?: string[];
  requests?: number;
  bytes?: number;
  apiCalls?: number;
  error?: string;
  // Level 4
  sameDesign?: boolean;
  controls?: number;
};
export type SurveyBackend = { builtWith: string[]; apiCalls: number; apiGroups: number; aiProviders: string[]; aiModels: number; payments: string[]; prices: string[]; packs: string[]; markdown: string };
export type Survey = {
  startUrl: string;
  level: SurveyLevel;
  at: string;
  folder?: string;
  sitemaps: string[];
  totalPages: number;
  /** Pages per language prefix (en = no prefix). */
  languages: Record<string, number>;
  rows: SurveyRow[];
  /** Made in Clean room: no script was read. */
  clean?: boolean;
  /** Level 3: the back end in short. */
  backend?: SurveyBackend;
  /** The same, worked out from the requests alone, without a word from the scripts: all that Clean room shows. */
  backendOutside?: SurveyBackend;
  notes: string[];
};

const LANGS = new Set('af ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ja ka kk km kn ko lo lt lv mk ml mn mr ms my nb ne nl no pa pl pt ro ru si sk sl sq sr sv sw ta te th tl tr uk ur uz vi zh zu'.split(' '));
const SIGN_IN = /^(login|log-in|signin|sign-in|signup|sign-up|register|account|accounts|profile|settings|dashboard|my|me|library|checkout|billing|inbox|messages|notifications|wallet|orders|cart|admin)$/i;

/** The language a path starts with ("fr", "pt-br"), if any. */
export function languageOf(path: string): string | undefined {
  const s = path.split('/')[1]?.toLowerCase() ?? '';
  const m = /^([a-z]{2,3})(?:[-_]([a-z]{2,4}))?$/.exec(s);
  return m && LANGS.has(m[1]) ? s : undefined;
}

/** Page and sitemap addresses in a sitemap or sitemap index. */
export function parseSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
  const locs = (re: RegExp) => [...xml.matchAll(re)].map((m) => m[1].trim().replace(/&amp;/g, '&'));
  const sitemaps = locs(/<sitemap>[\s\S]*?<loc>\s*([^<]+?)\s*<\/loc>/gi);
  const pages = locs(/<url>[\s\S]*?<loc>\s*([^<]+?)\s*<\/loc>/gi);
  return { pages, sitemaps };
}
export function sitemapsInRobots(text: string): string[] {
  return [...text.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
}
/** Same-site links in a page's HTML. */
export function linksInHtml(html: string, base: string): string[] {
  const out = new Set<string>(); const host = new URL(base).hostname.replace(/^www\./, '');
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#]+)/gi)) {
    try { const u = new URL(m[1].replace(/&amp;/g, '&'), base); if (/^https?:$/.test(u.protocol) && u.hostname.replace(/^www\./, '') === host && !/\.(pdf|zip|jpe?g|png|gif|webp|svg|mp4|webm|mp3|xml|txt|json|css|js)$/i.test(u.pathname)) { u.hash = ''; out.add(u.toString()); } } catch { /* not an address */ }
  }
  return [...out];
}

const spread = (list: string[], n: number) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]));

/** Groups same-site addresses into one-off pages and groups sharing a design; translations fold into their section. */
export function groupPages(urls: string[], startUrl: string): { rows: SurveyRow[]; languages: Record<string, number>; total: number } {
  const host = new URL(startUrl).hostname.replace(/^www\./, '');
  const seen = new Set<string>(); const languages: Record<string, number> = {};
  type Bucket = { section: string; kind: SurveyRow['kind']; urls: string[]; langUrls: string[]; langs: Set<string>; signIn: boolean };
  const buckets = new Map<string, Bucket>();
  for (const raw of urls) {
    let u: URL; try { u = new URL(raw); } catch { continue; }
    if (u.hostname.replace(/^www\./, '') !== host) continue;
    u.hash = ''; const key = u.toString().replace(/\/$/, ''); if (seen.has(key)) continue; seen.add(key);
    let path = u.pathname.replace(/\/+$/, '') || '/';
    const lang = languageOf(path);
    languages[lang ?? 'main'] = (languages[lang ?? 'main'] ?? 0) + 1;
    if (lang) path = path.slice(lang.length + 1) || '/';
    const segs = path.split('/').filter(Boolean);
    const section = segs.length <= 1 ? (path || '/') : `/${segs[0]}/${segs.slice(1).map(() => '…').join('/')}`;
    const b = buckets.get(section) ?? { section, kind: segs.length <= 1 ? 'one-off' : 'group', urls: [], langUrls: [], langs: new Set<string>(), signIn: segs.some((s) => SIGN_IN.test(s)) };
    if (lang) { b.langs.add(lang); b.langUrls.push(u.toString()); } else b.urls.push(u.toString());
    buckets.set(section, b);
  }
  const rows: SurveyRow[] = [];
  for (const b of buckets.values()) {
    // A section seen only in translations is visited through its first translated address.
    const list = b.urls.length ? b.urls : b.langUrls;
    if (!list.length) continue;
    const kind: SurveyRow['kind'] = b.kind === 'group' && list.length > 1 ? 'group' : 'one-off';
    const translationsOnly = !b.urls.length;
    rows.push({ section: b.section, kind, pages: list.length, examples: kind === 'group' ? spread(list, 3) : list.slice(0, 1), all: list, languages: [...b.langs].sort(), signIn: b.signIn, ...(translationsOnly ? { translationsOnly } : {}), recommended: !b.signIn && !translationsOnly });
  }
  rows.sort((a, b) => (a.section === '/' ? -1 : b.section === '/' ? 1 : a.kind === b.kind ? b.pages - a.pages || a.section.localeCompare(b.section) : a.kind === 'one-off' ? -1 : 1));
  return { rows, languages, total: seen.size };
}

/** Visits, minutes and disk for a full inspection of the ticked rows (reckoned at 100 s a page: about 10 s for the page and 2.3 s for a button, so some 40 buttons. How many a page has is not known before, so the text says that more take longer). */
export function surveyEstimate(rows: SurveyRow[]): { visits: number; minutes: number; bytes?: number } {
  const picked = rows.filter((r) => r.recommended);
  const visits = picked.reduce((n, r) => n + r.examples.length, 0);
  const measured = picked.filter((r) => r.bytes);
  const per = measured.length ? measured.reduce((n, r) => n + (r.bytes ?? 0), 0) / measured.length : undefined;
  return { visits, minutes: Math.ceil((visits * 100) / 60), bytes: per ? Math.round(per * visits * 2.5) : undefined };
}
/** The addresses a full inspection of the ticked rows visits, home first. */
export function surveyUrls(rows: SurveyRow[]): string[] {
  return [...new Set(rows.filter((r) => r.recommended).flatMap((r) => r.examples))];
}

/** How alike two page outlines are (0–1), from their landmark and block sequences. */
export function outlineSimilarity(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 1;
  const count = (l: string[]) => l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());
  const A = count(a), B = count(b); let both = 0, any = 0;
  for (const k of new Set([...A.keys(), ...B.keys()])) { both += Math.min(A.get(k) ?? 0, B.get(k) ?? 0); any += Math.max(A.get(k) ?? 0, B.get(k) ?? 0); }
  return any ? both / any : 1;
}

const mb = (n?: number) => (n === undefined ? '' : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(1)} MB`);
const cellOf = (v: unknown) => String(v ?? '').replace(/\|/g, '\\|');
export function surveyMarkdown(s: Survey): string {
  const lvl = SURVEY_LEVELS.find((l) => l.level === s.level)!;
  const est = surveyEstimate(s.rows);
  const langs = Object.entries(s.languages).filter(([k]) => k !== 'main').map(([k, n]) => `${k} ${n}`);
  const out = [`# Survey of ${s.startUrl}`, '', `Level ${s.level} (${lvl.name}), ${s.at}. File Lens: the most in-depth knowledge base available at this time.`, '',
    `- **Pages found:** ${s.totalPages}${s.sitemaps.length ? ` (from ${s.sitemaps.length} sitemap file(s) and links)` : ' (from links; the site has no sitemap)'}`,
    `- **Kinds of page:** ${s.rows.length} (${s.rows.filter((r) => r.kind === 'group').length} groups sharing a design, ${s.rows.filter((r) => r.kind === 'one-off').length} one-off pages)`,
    ...(langs.length ? [`- **Languages besides the main one:** ${langs.join(', ')}`] : []),
    `- **Full inspection of the ticked rows:** ${est.visits} visits, about ${est.minutes} minutes${est.bytes ? `, about ${mb(est.bytes)} of disk` : ''}. A page with many buttons takes longer: up to 10 minutes for pressing them.`, ''];
  if (s.backend) {
    const b = s.backend;
    out.push('## Back end in short', '', `- **Built with:** ${b.builtWith.join(', ') || '—'}`, `- **API calls:** ${b.apiCalls} kinds in ${b.apiGroups} groups`, `- **AI providers and routes:** ${b.aiProviders.join(', ') || '—'} (${b.aiModels} models)`, `- **Payments:** ${b.payments.join(', ') || '—'}`, `- **Prices:** ${b.prices.join('; ') || '—'}${b.packs.length ? `; packs ${b.packs.join('; ')}` : ''}`, '');
  }
  const l2 = s.level >= 2, l4 = s.level >= 4;
  out.push('## Sections', '', `| Visit | Section | Pages | Kind | Sign-in | Languages${l2 ? ' | Title | Companies | Size' : ''}${s.level >= 3 ? ' | API calls' : ''}${l4 ? ' | One design? | Controls' : ''} | Examples |`,
    `|---|---|---|---|---|---${l2 ? '|---|---|---' : ''}${s.level >= 3 ? '|---' : ''}${l4 ? '|---|---' : ''}|---|`);
  for (const r of s.rows) out.push(`| ${r.recommended ? '✓' : ''} | ${cellOf(r.section)} | ${r.pages} | ${r.translationsOnly ? `${r.kind}, translations only` : r.kind} | ${r.signIn ? 'probably' : ''} | ${r.languages.length}${l2 ? ` | ${cellOf(r.error ? `failed: ${r.error}` : r.title)} | ${cellOf(r.companies?.join(', '))} | ${mb(r.bytes)}` : ''}${s.level >= 3 ? ` | ${r.apiCalls ?? ''}` : ''}${l4 ? ` | ${r.sameDesign === undefined ? '' : r.sameDesign ? 'yes' : 'no: visit more'} | ${r.controls ?? ''}` : ''} | ${r.examples.map((e) => new URL(e).pathname).join(', ')} |`);
  out.push('');
  if (s.notes.length) out.push('## Notes', '', ...s.notes.map((n) => `- ${n}`), '');
  if (s.backend) out.push(s.backend.markdown.replace(/^# .*\n+/, '').replace(/^(#{2,5}) /gm, '#$1 '));
  return out.join('\n');
}

const HIDDEN = 'Clean room is on: the back end of this survey was read from the scripts, so it is not shown.';
const OUTSIDE = 'Clean room is on: the back end is shown as far as the requests alone tell it.';
/**
 * Clean room: the survey without what its scripts said. What the requests alone say is worked out by the survey itself and kept apart. Older surveys did
 * not do that: where their back end comes from nobody can tell from looking at it, so it is not shown.
 */
export function withoutScripts(s: Survey): Survey {
  const note = (n: string) => (s.notes.includes(n) ? s.notes : [...s.notes, n]);
  if (s.backendOutside) return s.clean ? { ...s, backend: s.backendOutside } : { ...s, backend: s.backendOutside, notes: note(OUTSIDE) };
  return s.backend ? { ...s, backend: undefined, notes: note(HIDDEN) } : s;
}
/** Is this one of those? In Deep it is read again, to have all of it. */
export const scriptsHidden = (s: Survey): boolean => s.notes.includes(HIDDEN) || s.notes.includes(OUTSIDE);
