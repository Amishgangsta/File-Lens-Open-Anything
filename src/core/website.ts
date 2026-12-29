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
 * Website inspection: what was captured from a site (pages, network, scripts, cookies) and
 * the findings worked out from it. The capture itself runs in the desktop app (a hidden
 * browser window); everything here is pure, so it is tested without a browser.
 */
import { getDomain } from 'tldts';
import { scanSecrets } from './secrets';

import type { PageRuntime } from './webRuntime';

/** What network.har says when nothing of a request was kept. Used by both browsers. */
export const THEIRS = 'not saved: asked for inside a frame of another site, or of one nobody can name';

export type CapturedRequest = {
  url: string;
  method: string;
  /** Document, Script, Stylesheet, Image, Font, XHR, Fetch, Media, WebSocket, Other... */
  type: string;
  status?: number;
  mimeType?: string;
  bytes?: number;
  failed?: string;
  /** File Lens held it back, while it pressed a control: it never left. */
  held?: true;
  /** The page that made the request. */
  pageUrl: string;
  /** Asked for inside a frame of another site (an advert, a player): what runs there can't reach the page itself. The frame's own address was asked for by the page.
   *  'unknown': nobody can say which frame it was. It counts as another site's then: it is only listed. */
  otherFrame?: boolean | 'unknown';
};
/** What the site's own pages asked for. What frames of other sites loaded inside themselves is listed too, but it says nothing about the site. */
export const askedByTheSite = <R extends { otherFrame?: CapturedRequest['otherFrame'] }>(requests: readonly R[]): R[] => requests.filter((r) => !r.otherFrame);
/** The page asked for this and never got it: the site said no, or no answer came. */
export const undelivered = (url: string, requests: CapturedRequest[]): boolean => { const rows = requests.filter((r) => r.url === url); return rows.length > 0 && rows.every((r) => !!r.failed || (r.status ?? 0) >= 400); };

export type CapturedForm = { action: string; method: string; inputs: Array<{ type: string; name: string; autocomplete?: string }> };

export type CapturedPage = {
  url: string;
  requestedUrl: string;
  depth: number;
  status?: number;
  title: string;
  description?: string;
  headings: Array<{ level: number; text: string }>;
  navLinks: Array<{ text: string; href: string }>;
  links: Array<{ text: string; href: string }>;
  forms: CapturedForm[];
  buttons: string[];
  images: number;
  imagesWithoutAlt: number;
  text: string;
  colours: Record<string, string>;
  fonts: Record<string, string>;
  /** Not there in Clean room. */
  inlineScripts?: number;
  inlineScriptBytes?: number;
  /** Response headers of the page's own document. */
  headers: Record<string, string>;
  screenshots: Array<{ view: 'desktop' | 'phone'; width: number; height: number; file: string; /** Of the picture. Its measurements name the same one. */ sha256?: string; layoutFile?: string; /** Same view with pictures hidden and movement stopped, full page. */ plainFile?: string; /** The screenshot in sections, top to bottom. */ parts?: string[]; dataUrl?: string }>;
  /** The first screen at tablet width: a picture to look at. Nothing is measured on it and nothing is compared with it. */
  tablet?: { width: number; height: number; file: string; dataUrl?: string };
  /** Why there is no picture at tablet width. The rest of the page is complete without it. */
  tabletError?: string;
  error?: string;
  /** What the page did while it ran: listeners, WebMCP tools (recorded, never called), coverage. Not in Clean room. */
  runtime?: PageRuntime;
  /** What each control did when File Lens pressed it (one at a time, the page put back after each). */
  interactions?: PageInteraction[];
  /** Steps of the scan that gave no result on this page, or only a part. */
  missed?: MissedStep[];
};

/** What a scan does with a page, and at the end with all of them, that can go wrong while the rest goes on. */
export type ScanStep = 'consent boxes' | 'movement' | 'moving rows' | 'standstill' | 'sections' | 'layout' | 'text lines' | 'plain picture' | 'tablet picture' | 'while it ran' | 'scripts used' | 'styles used' | 'fonts' | 'controls' | 'scripts' | 'source maps' | 'cookies' | 'network file' | 'summary' | 'back end';
/** A step without a result, and why. What it would have shown is not known, which is something else than that there is nothing. */
export type MissedStep = { step: ScanStep; view?: 'desktop' | 'phone'; why: string };
/** All of a page's, the picture at tablet width included. */
export const missedOn = (p: Pick<CapturedPage, 'missed' | 'tabletError'>): MissedStep[] => [...(p.missed ?? []), ...(p.tabletError ? [{ step: 'tablet picture' as const, why: p.tabletError }] : [])];
export const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** Does one step. When it goes wrong that is written down in `missed`, and the scan goes on without its result. */
export const stepsInto = (missed: MissedStep[], view?: MissedStep['view']) => async <T>(step: ScanStep, work: () => T | Promise<T>): Promise<T | undefined> => {
  try { return await work(); } catch (e) { missed.push({ step, ...(view ? { view } : {}), why: reason(e) }); return undefined; }
};

/** Everything a scan did not get, or only a part of, in words. Pages that could not be read at all say so themselves. */
export const gaps = (c: Pick<WebsiteCapture, 'pages' | 'missed'>): string[] => {
  const say = (where: string, m: MissedStep) => `${where}, ${m.step}${m.view ? ` (${m.view})` : ''}: ${m.why}`;
  const path = (u: string) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };
  return [...c.pages.filter((p) => !p.error).flatMap((p) => missedOn(p).map((m) => say(`page ${path(p.url)}`, m))), ...(c.missed ?? []).map((m) => say('the whole scan', m))];
};

/** The pages as they are written to disk: the pictures are files there already. */
export const withoutPictures = (pages: CapturedPage[]): CapturedPage[] => pages.map((p) => ({ ...p,
  screenshots: p.screenshots.map((s) => ({ ...s, dataUrl: undefined })), ...(p.tablet ? { tablet: { ...p.tablet, dataUrl: undefined } } : {}) }));

/** One control pressed during the scan and what was seen to happen. */
export type PageInteraction = { label: string; /** Which one it is, when others on the page have the same label and kind: the text around it, its id, or which of how many. */ near?: string; kind: string; result: 'opened' | 'closed' | 'changed' | 'went to' | 'jumped to' | 'new window' | 'scrolled' | 'nothing seen'; appeared: string[]; disappeared: string[]; to?: string; /** What it wanted to send, like "POST /api/like". File Lens held that back. */ held?: string[] };

export type CapturedScript = {
  /** Script address. Its contents were downloaded again through the inspection session. */
  url: string;
  bytes: number;
  /** sourceMappingURL comment or SourceMap header, resolved to an absolute URL. */
  sourceMapUrl?: string;
  /** What fetching the source map returned. */
  sourceMap?: { status: number; sources: number; hasSourcesContent: boolean; error?: string };
  secrets: Array<{ label: string; severity: 'high' | 'medium'; match: string; index: number }>;
  /** Saved copy, relative to the capture folder (scripts/...), its SHA-256, and the saved source map next to it. */
  file?: string; sha256?: string; mapFile?: string;
  /** Why its text could not be read. Then it was not looked through for secrets either. */
  unread?: string;
};

export type CapturedCookie = {
  name: string; domain: string; path: string; secure: boolean; httpOnly: boolean;
  sameSite: string; session: boolean; expires?: number;
};

export type WebsiteCapture = {
  /** Made in Clean room (nothing read inside) or in Deep. Captures from before 0.3.2 don't say. */
  clean?: boolean;
  /** Which browser made the capture (older captures: Chrome). */
  engine?: 'chrome' | 'firefox';
  /** Firefox scans: the public address the scan used (to check a VPN was on). */
  publicIp?: string;
  /** Firefox scans: made with the person's sign-in (sign-in codes blanked in saved files). */
  signedIn?: boolean;
  /** Pages left out because earlier scans of the site already did them. */
  skippedScanned?: number;
  startUrl: string;
  startedAt: string;
  finishedAt: string;
  options: { maxPages: number; maxDepth: number };
  pages: CapturedPage[];
  requests: CapturedRequest[];
  scripts: CapturedScript[];
  cookies: CapturedCookie[];
  /** Folder on disk with the screenshots and capture.json. */
  folder: string;
  /** Pages that were found but not visited because of the page limit. */
  notVisited: string[];
  /** "How it's put together" (Markdown), made from the visits and layout measurements; also ASSEMBLY.md in the folder. */
  assembly?: string;
  /** The back end behind it (Markdown): servers, API calls with answer shapes, outside companies, AI providers and models, prices; also BACKEND.md. */
  backend?: string;
  /** Web fonts the pages loaded, with a saved copy of each file (fonts/ in the capture folder). */
  fonts?: Array<{ family: string; weight: string; style: string; url: string; file: string }>;
  /** Every request and answer with bodies (HAR, relative to the folder); the stand-in plays it back. Not in Clean room. */
  network?: { file: string; entries: number; bodies: number; notSaved: number; refetched?: number; additionalEntries?: number; /** Entries of others, of which only the fact is noted. */ theirs?: number };
  /** Steps for the whole capture that gave no result, or only a part. */
  missed?: MissedStep[];
};

/** Holds nothing that was read inside the site. What is in it decides, also when it says it was made in Clean room: it can come from somebody else. */
export const madeInCleanRoom = (c: { clean?: boolean; network?: unknown; scripts?: readonly unknown[]; fonts?: readonly unknown[]; pages?: ReadonlyArray<{ runtime?: unknown; inlineScripts?: number }> }): boolean =>
  c.clean !== false && !c.network && !c.scripts?.length && !c.fonts?.length && !c.pages?.some((p) => p.runtime || p.inlineScripts);

// ── Hosts and trackers ──────────────────────────────────────────────────────

/**
 * The site a host belongs to: the name somebody registered, by the public list of endings under which names are given out (Mozilla's Public Suffix List, which
 * comes with the package "tldts"). Providers who give names to their customers are in it too: one.github.io and two.github.io are two sites.
 */
export function siteOf(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, '');
  return getDomain(h, { allowPrivateDomains: true }) ?? h; // an address or a name inside the house is a site of its own
}

export const TRACKERS: Array<{ host: RegExp; name: string; category: 'analytics' | 'advertising' | 'session replay' | 'tag manager' | 'social' | 'marketing' | 'error tracking' }> = [
  { host: /(^|\.)google-analytics\.com$|(^|\.)analytics\.google\.com$/, name: 'Google Analytics', category: 'analytics' },
  { host: /(^|\.)googletagmanager\.com$/, name: 'Google Tag Manager', category: 'tag manager' },
  { host: /(^|\.)doubleclick\.net$|(^|\.)googlesyndication\.com$|(^|\.)googleadservices\.com$|(^|\.)adservice\.google\./, name: 'Google Ads / DoubleClick', category: 'advertising' },
  { host: /(^|\.)connect\.facebook\.net$|(^|\.)facebook\.com$/, name: 'Meta (Facebook) Pixel', category: 'advertising' },
  { host: /(^|\.)hotjar\.(com|io)$/, name: 'Hotjar', category: 'session replay' },
  { host: /(^|\.)clarity\.ms$/, name: 'Microsoft Clarity', category: 'session replay' },
  { host: /(^|\.)fullstory\.com$/, name: 'FullStory', category: 'session replay' },
  { host: /(^|\.)mouseflow\.com$/, name: 'Mouseflow', category: 'session replay' },
  { host: /(^|\.)segment\.(com|io)$/, name: 'Segment', category: 'analytics' },
  { host: /(^|\.)mixpanel\.com$/, name: 'Mixpanel', category: 'analytics' },
  { host: /(^|\.)amplitude\.com$/, name: 'Amplitude', category: 'analytics' },
  { host: /(^|\.)heap(analytics)?\.(com|io)$/, name: 'Heap', category: 'analytics' },
  { host: /(^|\.)plausible\.io$/, name: 'Plausible', category: 'analytics' },
  { host: /(^|\.)matomo\.(cloud|org)$/, name: 'Matomo', category: 'analytics' },
  { host: /(^|\.)bat\.bing\.com$/, name: 'Microsoft Ads (Bing UET)', category: 'advertising' },
  { host: /(^|\.)ads-twitter\.com$|(^|\.)analytics\.twitter\.com$|(^|\.)static\.ads-twitter\.com$/, name: 'X (Twitter) Ads', category: 'advertising' },
  { host: /(^|\.)snap\.licdn\.com$|(^|\.)px\.ads\.linkedin\.com$/, name: 'LinkedIn Insight', category: 'advertising' },
  { host: /(^|\.)analytics\.tiktok\.com$/, name: 'TikTok Pixel', category: 'advertising' },
  { host: /(^|\.)ct\.pinterest\.com$/, name: 'Pinterest Tag', category: 'advertising' },
  { host: /(^|\.)criteo\.(com|net)$/, name: 'Criteo', category: 'advertising' },
  { host: /(^|\.)taboola\.com$/, name: 'Taboola', category: 'advertising' },
  { host: /(^|\.)outbrain\.com$/, name: 'Outbrain', category: 'advertising' },
  { host: /(^|\.)hubspot\.com$|(^|\.)hs-scripts\.com$|(^|\.)hs-analytics\.net$/, name: 'HubSpot', category: 'marketing' },
  { host: /(^|\.)intercom(cdn)?\.(io|com)$/, name: 'Intercom', category: 'marketing' },
  { host: /(^|\.)sentry\.io$|(^|\.)sentry-cdn\.com$/, name: 'Sentry', category: 'error tracking' },
  { host: /(^|\.)newrelic\.com$|(^|\.)nr-data\.net$/, name: 'New Relic', category: 'error tracking' },
  { host: /(^|\.)datadoghq\.(com|eu)$|(^|\.)browser-intake-datadoghq\.com$/, name: 'Datadog', category: 'error tracking' },
  { host: /(^|\.)quantserve\.com$|(^|\.)scorecardresearch\.com$/, name: 'Quantcast / Comscore', category: 'analytics' },
];

export function trackerFor(host: string) {
  return TRACKERS.find((t) => t.host.test(host.toLowerCase()));
}

export type HostSummary = { host: string; firstParty: boolean; requests: number; bytes: number; types: string[]; tracker?: string; trackerCategory?: string };

export function summariseHosts(capture: Pick<WebsiteCapture, 'startUrl' | 'requests'>): HostSummary[] {
  const site = siteOf(new URL(capture.startUrl).hostname);
  const map = new Map<string, HostSummary>();
  for (const r of askedByTheSite(capture.requests)) {
    let host: string;
    try { host = new URL(r.url).hostname; } catch { continue; }
    if (!host) continue;
    const s = map.get(host) ?? { host, firstParty: siteOf(host) === site, requests: 0, bytes: 0, types: [] };
    s.requests++;
    s.bytes += r.bytes ?? 0;
    if (!s.types.includes(r.type)) s.types.push(r.type);
    const tr = trackerFor(host);
    if (tr) { s.tracker = tr.name; s.trackerCategory = tr.category; }
    map.set(host, s);
  }
  return [...map.values()].sort((a, b) => Number(b.firstParty) - Number(a.firstParty) || b.requests - a.requests);
}

// ── Crawling helpers ────────────────────────────────────────────────────────

const SKIP_EXT = /\.(pdf|zip|gz|tgz|rar|7z|exe|msi|dmg|apk|ipa|jpg|jpeg|png|gif|webp|svg|ico|mp4|mp3|mov|avi|webm|woff2?|ttf|css|js|json|xml|rss|txt|csv|docx?|xlsx?|pptx?)$/i;

/** Normalises a link for crawling; returns null when it should not be visited. */
export function crawlableLink(href: string, base: string, startHost: string): string | null {
  let u: URL;
  try { u = new URL(href, base); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.hostname !== startHost) return null;
  if (SKIP_EXT.test(u.pathname)) return null;
  if (/\/(logout|log-out|signout|sign-out|delete|unsubscribe)\b/i.test(u.pathname)) return null;
  // "#/route" and "#!/route" are separate screens in single-page apps; "#section" is the same page.
  if (!/^#!?\//.test(u.hash)) u.hash = '';
  return u.toString();
}

/** Finds a sourceMappingURL comment at the end of a script. */
export function sourceMapComment(script: string): string | undefined {
  const tail = script.slice(-2000);
  return /\/\/[#@]\s*sourceMappingURL=([^\s'"]+)\s*$/m.exec(tail)?.[1];
}

/**
 * In JavaScript the generic "password = …" pattern mostly matches code (jQuery's
 * `password:bd("password")`, form field names), so for scripts it only counts when the
 * value is a quoted literal of at least 8 characters that is not a field or type name.
 */
function plausibleScriptCredential(match: string): boolean {
  const m = /[:=]\s*(["'`])([^"'`\s]{8,})\1/.exec(match);
  if (!m) return false;
  const value = m[2];
  if (/^(password|passwd|secret|text|hidden|string|undefined|null|true|false|new-password|current-password)$/i.test(value)) return false;
  if (/^[a-z]+([A-Z][a-z]+)*$/.test(value) && value.length < 20) return false; // camelCase names
  return true;
}

export function scanScriptSecrets(text: string): CapturedScript['secrets'] {
  return scanSecrets(text, 20)
    .filter((h) => h.patternId !== 'generic-cred' || plausibleScriptCredential(h.match))
    .map((h) => ({ label: h.label, severity: h.severity, match: h.match, index: h.index }));
}

// ── Findings ────────────────────────────────────────────────────────────────

export type WebsiteFinding = {
  id: string;
  severity: 'high' | 'medium' | 'low' | 'info';
  title: string;
  detail: string;
  locations: string[];
};

const SECURITY_HEADERS: Array<[string, string]> = [
  ['strict-transport-security', 'forces browsers to use HTTPS'],
  ['content-security-policy', 'limits which scripts can run, the main defence against cross-site scripting'],
  ['x-frame-options', 'stops other sites framing the page (clickjacking)'],
  ['x-content-type-options', 'stops browsers guessing file types'],
  ['referrer-policy', 'limits what the page leaks in the Referer header'],
  ['permissions-policy', 'limits access to camera, microphone, location and so on'],
];

export function analyzeWebsite(c: WebsiteCapture): WebsiteFinding[] {
  const out: WebsiteFinding[] = [];
  const start = new URL(c.startUrl);
  const first = c.pages[0], requests = askedByTheSite(c.requests);
  const https = (first?.url ?? c.startUrl).startsWith('https:');

  if (!https) {
    out.push({ id: 'no-https', severity: 'high', title: 'The site is not served over HTTPS', detail: 'Everything sent to and from this site, including form data and cookies, can be read and changed by anyone on the network path.', locations: [first?.url ?? c.startUrl] });
  }

  // Secrets in scripts
  for (const s of c.scripts) {
    for (const sec of s.secrets) {
      out.push({ id: `secret-${sec.label}-${s.url}-${sec.index}`, severity: sec.severity, title: `Secret in a script: ${sec.label}`, detail: 'This value is in JavaScript that every visitor downloads, so anyone can read it. Check whether it is meant to be public (some keys are, if they are locked down) or must be revoked.', locations: [`${s.url} at character ${sec.index}: ${sec.match}`] });
    }
  }

  // What could not be read was not looked through: that must not look like nothing was found
  const unread = c.scripts.filter((s) => s.unread);
  if (unread.length) out.push({ id: 'scripts-unread', severity: 'info', title: `Scripts that could not be read (${unread.length})`, detail: 'They were not looked through, so it is not known whether they hold secrets or point to source maps.', locations: unread.map((s) => `${s.url}: ${s.unread}`) });

  // Public source maps
  const maps = c.scripts.filter((s) => s.sourceMap && s.sourceMap.status === 200 && s.sourceMap.sources > 0);
  if (maps.length) {
    out.push({ id: 'source-maps', severity: maps.some((m) => m.sourceMap!.hasSourcesContent) ? 'medium' : 'low', title: `Source maps are public (${maps.length})`, detail: `Anyone can download these maps and read the site's original, unminified source code${maps.some((m) => m.sourceMap!.hasSourcesContent) ? ' — they include the full source text' : ' file names and structure'}.`, locations: maps.map((m) => `${m.sourceMapUrl} (${m.sourceMap!.sources} source files${m.sourceMap!.hasSourcesContent ? ', with source text' : ''})`) });
  }

  // Mixed content
  const mixed = https ? requests.filter((r) => r.url.startsWith('http:') && r.pageUrl.startsWith('https:')) : [];
  if (mixed.length) {
    const active = mixed.filter((r) => ['Script', 'Stylesheet', 'XHR', 'Fetch', 'Document', 'WebSocket'].includes(r.type));
    out.push({ id: 'mixed-content', severity: active.length ? 'high' : 'medium', title: `Insecure (http) requests from secure pages (${mixed.length})`, detail: active.length ? 'Scripts or data are loaded over plain HTTP, so someone on the network could change them and take over the page.' : 'Images or media are loaded over plain HTTP; they can be seen or swapped on the network.', locations: mixed.slice(0, 20).map((r) => `${r.type}: ${r.url} (from ${r.pageUrl})`) });
  }

  // Forms
  for (const p of c.pages) {
    for (const f of p.forms) {
      const action = (() => { try { return new URL(f.action || p.url, p.url); } catch { return null; } })();
      const hasPassword = f.inputs.some((i) => i.type === 'password');
      if (action && action.protocol === 'http:') {
        out.push({ id: `form-http-${p.url}-${f.action}`, severity: hasPassword ? 'high' : 'medium', title: hasPassword ? 'Password form sends over plain HTTP' : 'Form sends over plain HTTP', detail: 'What people type into this form is sent unencrypted.', locations: [`${p.url} → ${action.toString()}`] });
      }
      if (hasPassword && action && action.hostname !== new URL(p.url).hostname) {
        out.push({ id: `form-offsite-${p.url}-${f.action}`, severity: 'medium', title: 'Password form sends to another site', detail: 'The sign-in form posts to a different host. Check that it is the site\'s own login service.', locations: [`${p.url} → ${action.toString()}`] });
      }
    }
  }

  // Security headers on the first page
  if (first && !Object.keys(first.headers).length) out.push({ id: 'headers-unread', severity: 'info', title: 'The headers of the first page were not recorded', detail: 'So it is not known which security headers the site sends.', locations: [first.url] });
  else if (first) {
    const missing = SECURITY_HEADERS.filter(([h]) => !(h in first.headers));
    if (missing.length) {
      out.push({ id: 'security-headers', severity: missing.some(([h]) => h === 'content-security-policy' || h === 'strict-transport-security') ? 'low' : 'info', title: `Missing security headers (${missing.length} of ${SECURITY_HEADERS.length})`, detail: missing.map(([h, why]) => `${h}: ${why}`).join('; ') + '.', locations: [first.url] });
    }
    const disclosed = ['server', 'x-powered-by', 'x-aspnet-version', 'x-aspnetmvc-version'].filter((h) => first.headers[h] && /\d/.test(first.headers[h]));
    if (disclosed.length) {
      out.push({ id: 'version-disclosure', severity: 'low', title: 'Server software versions are disclosed', detail: 'Response headers name the server software and its version, which tells attackers which known bugs to try.', locations: disclosed.map((h) => `${h}: ${first.headers[h]}`) });
    }
  }

  // Cookies
  const site = siteOf(start.hostname);
  const insecure = https ? c.cookies.filter((k) => !k.secure) : [];
  if (insecure.length) out.push({ id: 'cookies-not-secure', severity: 'low', title: `Cookies without the Secure flag (${insecure.length})`, detail: 'These cookies can also be sent over plain HTTP.', locations: insecure.map((k) => `${k.name} (${k.domain})`) });
  const scriptable = c.cookies.filter((k) => !k.httpOnly && /sess|auth|token|sid|login|jwt/i.test(k.name));
  if (scriptable.length) out.push({ id: 'cookies-not-httponly', severity: 'medium', title: `Session-like cookies readable by scripts (${scriptable.length})`, detail: 'These look like login or session cookies but lack HttpOnly, so any script on the page (including an injected one) can read them.', locations: scriptable.map((k) => `${k.name} (${k.domain})`) });
  const thirdPartyCookies = c.cookies.filter((k) => siteOf(k.domain.replace(/^\./, '')) !== site);
  if (thirdPartyCookies.length) out.push({ id: 'third-party-cookies', severity: 'info', title: `Third-party cookies (${thirdPartyCookies.length})`, detail: 'Cookies set by other sites, usually for tracking or advertising.', locations: thirdPartyCookies.map((k) => `${k.name} (${k.domain})`) });

  // Trackers and third parties
  const hosts = summariseHosts(c);
  const trackers = hosts.filter((h) => h.tracker);
  if (trackers.length) {
    out.push({ id: 'trackers', severity: 'info', title: `Trackers (${new Set(trackers.map((t) => t.tracker)).size})`, detail: 'Known analytics, advertising and session-replay services the site loads. Session replay records what visitors do on the page.', locations: trackers.map((t) => `${t.tracker} — ${t.trackerCategory} (${t.host}, ${t.requests} requests)`) });
  }
  const thirdPartyScripts = requests.filter((r) => r.type === 'Script' && (() => { try { return siteOf(new URL(r.url).hostname) !== site; } catch { return false; } })());
  if (thirdPartyScripts.length) {
    out.push({ id: 'third-party-scripts', severity: 'info', title: `Scripts from other sites (${thirdPartyScripts.length})`, detail: 'Each of these runs with full access to the page. If one of those sites is compromised, so is this one. Subresource Integrity (integrity="...") can pin them.', locations: [...new Set(thirdPartyScripts.map((r) => new URL(r.url).hostname))] });
  }

  // Failures
  const failed = requests.filter((r) => r.failed || (r.status !== undefined && r.status >= 400));
  if (failed.length) out.push({ id: 'failed-requests', severity: 'info', title: `Failed or error requests (${failed.length})`, detail: 'Requests that failed or returned an error status.', locations: failed.slice(0, 20).map((r) => `${r.status ?? r.failed} ${r.url}`) });

  const order = { high: 0, medium: 1, low: 2, info: 3 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
