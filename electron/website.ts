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
 * Captures a website in a hidden, sandboxed browser window: visits pages on the same host
 * (breadth-first, up to a page limit), records every network request, saves desktop and
 * phone screenshots, reads each page's structure, downloads scripts to scan them, checks
 * source maps, and collects cookies.
 *
 * Safety: the window has no Node access and no preload; it runs in its own temporary
 * session (cookies are thrown away), refuses permission requests, pop-ups and downloads.
 */
import { BrowserWindow, nativeImage, session, type WebContents } from 'electron';
import { createHash } from 'crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { pageKey, scanHistory, type PastCapture, type ScanHistory } from '../src/core/scanHistory';
import { dirname, join } from 'path';
import { cleanSourcePath } from '../src/core/sourcemap';
import { harRecorder } from './harRecorder';
import { usedBytes, usedCss, WATCH_READ_SCRIPT, WATCH_SCRIPT, type CoverageRow, type PageRuntime } from '../src/core/webRuntime';
import { buildAssembly } from '../src/core/assembly';
import { answersFromHar, backendMarkdown, mapBackend, type BackendAnswer } from '../src/core/backend';
import { HIDE_CONSENT_SCRIPT, MEASURE_SCRIPT, MOTION_SCRIPT, MOVING_ROWS_SCRIPT, SETTLE_SCRIPT, type LayoutSpec, type MotionObservation, type MovingRow } from '../src/core/layoutSpec';
import { TEXT_LINES_SCRIPT, type TextLine } from '../src/core/textLines';
import { fontFacesFromCss } from '../src/core/fonts';
import {
  crawlableLink, scanScriptSecrets, sourceMapComment,
  type CapturedPage, type PageInteraction, type CapturedRequest, type CapturedScript, type WebsiteCapture,
} from '../src/core/website';

/** clean: Clean room — the site's scripts are not downloaded or read (no script contents, secrets scan or source maps). */
/** urls: visit exactly these pages (from a survey) instead of following links. */
/** signedIn (Firefox only): scan in Firefox's own window, with what the person is signed in to (sign-in codes blanked in saved files). */
/** skipScanned: leave out pages earlier captures of the site already scanned, and start from the ones they found but did not get to. */
export type CaptureOptions = { url: string; maxPages: number; maxDepth: number; outRoot: string; clean?: boolean; urls?: string[]; signedIn?: boolean; skipScanned?: boolean };

/** What earlier captures of one site (saved in outRoot) already scanned and still have to do. */
export function siteHistory(outRoot: string, host: string): ScanHistory {
  const caps: PastCapture[] = [];
  let names: string[] = []; try { names = readdirSync(outRoot); } catch { /* no captures yet */ }
  for (const n of names) {
    if (!n.startsWith(`${host}-`)) continue;
    try { caps.push(JSON.parse(readFileSync(join(outRoot, n, 'capture.json'), 'utf8')) as PastCapture); } catch { /* unfinished or unreadable */ }
  }
  return scanHistory(caps, host);
}

/** Applies the site's history to a new scan's queue. Returns the pages to leave out when following links, and how many were left out. */
export function applyHistory(opts: CaptureOptions, startUrl: string, startHost: string, queue: Array<{ url: string; depth: number }>, seen: Set<string>): { done: Set<string>; skipped: number } {
  const done = new Set<string>();
  if (!opts.skipScanned) return { done, skipped: 0 };
  const h = siteHistory(opts.outRoot, startHost);
  for (const u of h.done) { done.add(pageKey(u)); seen.add(u); }
  const before = queue.length;
  const keep = queue.filter((q) => !done.has(pageKey(q.url)));
  if (!opts.urls?.length && keep.length === 0) keep.push(...h.next.map((u) => ({ url: u, depth: Math.min(1, opts.maxDepth) })));
  for (const q of keep) seen.add(q.url);
  queue.splice(0, queue.length, ...keep);
  if (!queue.length) throw new Error(`Every page found so far on ${startHost} has already been scanned (${h.done.length} pages in ${h.scans} scans). Untick "Skip pages already scanned" to scan them again.`);
  return { done, skipped: opts.urls?.length ? before - keep.length : h.done.length };
}
export type CaptureProgress = { stage: string; page?: string; done: number; total: number };
/** A picture of the page as the hidden browser draws it, for watching the inspection live. */
export type CaptureFrame = { page: string; view: 'desktop' | 'phone'; data: string };

const DESKTOP = { width: 1366, height: 900 };
const PHONE = { width: 390, height: 844 };
const MAX_SHOT_HEIGHT = 16000;
/** Height of each section picture given to the builder (a long page read whole is shrunk too much to see detail). */
const PART_HEIGHT = 1100;
const PAGE_TIMEOUT_MS = 30000;
/** Pressing controls: at most this many per page, and this long in all per page. */
const PROBE_MAX = 30;
const PROBE_MS = 90000;
// Marks the controls a visitor can press (skipping sign-out, delete, buy, pay and form sending) and lists them.
export const PROBE_LIST = `(() => {
  const bad = /(log ?out|sign ?out|delete|remove|buy|purchase|checkout|\\bpay\\b|place order|unsubscribe|cancel (my )?account)/i;
  const sel = 'button, [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], summary, [aria-expanded], [aria-haspopup], [aria-controls], a[href^="#"]:not([href="#"]), input[type=checkbox], input[type=radio], [onclick]';
  document.querySelectorAll('[data-fl-probe]').forEach((e) => e.removeAttribute('data-fl-probe'));
  const seen = new Set(); const out = [];
  for (const el of document.querySelectorAll(sel)) {
    if (out.length >= ${PROBE_MAX}) break;
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none' || el.disabled) continue;
    if (el.closest('form') && (el.type === 'submit' || (el.tagName === 'BUTTON' && !el.getAttribute('type')))) continue;
    const label = (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '').trim().replace(/\\s+/g, ' ').slice(0, 60) || el.tagName.toLowerCase();
    if (bad.test(label)) continue;
    const key = label + '|' + Math.round(r.x) + '|' + Math.round(r.y + scrollY);
    if (seen.has(key)) continue; seen.add(key);
    el.setAttribute('data-fl-probe', String(out.length));
    out.push({ i: out.length, label, kind: el.getAttribute('role') || (el.tagName === 'INPUT' ? el.type : el.tagName.toLowerCase()) });
  }
  return out;
})()`;
// What a visitor can see now: visible text pieces, open dialogs, open/closed states, scroll place.
export const PROBE_SNAP = `(() => {
  const texts = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode()) && texts.length < 3000) {
    const t = (n.textContent || '').trim().replace(/\\s+/g, ' '); if (!t) continue;
    const el = n.parentElement; if (!el) continue; const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    let shut = false; for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) { const sm = el.closest('summary'); if (!d.open && !(sm && sm.parentElement === d)) { shut = true; break; } } if (shut) continue;
    texts.push(t.slice(0, 80));
  }
  return { url: location.href, texts, expanded: [...document.querySelectorAll('[aria-expanded]')].map((e) => e.getAttribute('aria-expanded')).join(','),
    dialogs: document.querySelectorAll('[role=dialog]:not([hidden]), dialog[open], [aria-modal=true]').length, y: Math.round(scrollY) };
})()`;
export type ProbeSnap = { url: string; texts: string[]; expanded: string; dialogs: number; y: number };
export const probeClick = (i: number) => `(() => { const el = document.querySelector('[data-fl-probe="${i}"]'); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`;
const noHash = (u: string) => u.replace(/#.*$/, '');
const MAX_SCRIPT_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_SCRIPT_BYTES = 60 * 1024 * 1024;
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

// Runs inside the page; returns plain data only.
export const EXTRACT = `(() => {
  const abs = (h) => { try { return new URL(h, location.href).toString(); } catch { return h; } };
  const text = (el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
  const cs = (el, p) => el ? getComputedStyle(el).getPropertyValue(p) : '';
  const btn = document.querySelector('button, .btn, [role=button], input[type=submit]');
  const nav = [...document.querySelectorAll('nav a, header a, [role=navigation] a')];
  return {
    title: document.title,
    description: document.querySelector('meta[name=description]')?.getAttribute('content') || undefined,
    headings: [...document.querySelectorAll('h1,h2,h3')].slice(0, 60).map((h) => ({ level: +h.tagName[1], text: text(h).slice(0, 200) })).filter((h) => h.text),
    navLinks: nav.slice(0, 80).map((a) => ({ text: text(a).slice(0, 100), href: abs(a.getAttribute('href') || '') })),
    links: [...document.querySelectorAll('a[href]')].slice(0, 800).map((a) => ({ text: text(a).slice(0, 100), href: abs(a.getAttribute('href')) })),
    forms: [...document.forms].slice(0, 30).map((f) => ({ action: f.getAttribute('action') ? abs(f.getAttribute('action')) : location.href, method: (f.getAttribute('method') || 'get').toLowerCase(),
      inputs: [...f.elements].filter((e) => e.name || e.type).slice(0, 60).map((e) => ({ type: (e.type || e.tagName).toLowerCase(), name: e.name || '', autocomplete: e.getAttribute('autocomplete') || undefined })) })),
    buttons: [...document.querySelectorAll('button, [role=button], input[type=submit], input[type=button]')].slice(0, 80).map((b) => text(b) || b.value || b.getAttribute('aria-label') || '').filter(Boolean),
    images: document.images.length,
    imagesWithoutAlt: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
    text: text(document.body || document.documentElement).slice(0, 4000),
    colours: { background: cs(document.body, 'background-color'), text: cs(document.body, 'color'), link: cs(document.querySelector('a'), 'color'), buttonBackground: cs(btn, 'background-color'), buttonText: cs(btn, 'color') },
    fonts: { body: cs(document.body, 'font-family'), heading: cs(document.querySelector('h1,h2'), 'font-family') },
    inlineScripts: [...document.scripts].filter((s) => !s.src).length,
    inlineScriptBytes: [...document.scripts].filter((s) => !s.src).reduce((n, s) => n + s.text.length, 0),
    inlineScriptText: [...document.scripts].filter((s) => !s.src).map((s) => s.text).join('\\n;\\n').slice(0, 2000000),
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
  };
})()`;

export type Extracted = Omit<CapturedPage, 'url' | 'requestedUrl' | 'depth' | 'status' | 'headers' | 'screenshots' | 'error'> & { inlineScriptText: string; scrollHeight: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs inside the page before the plain picture: stops what moves on its own (timers, carousels scrolled
 * sideways back to their start) and hides pictures and videos, keeping their frames. Returns nothing.
 */
export const STOP_SCRIPT = `(() => {
  for (const a of document.getAnimations()) { try { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; if (t && isFinite(t.endTime)) a.finish(); else { a.pause(); a.currentTime = 0; } } catch (e) {} }
  const hi = window.setInterval(() => {}, 1e9); for (let i = 1; i <= hi; i++) { window.clearInterval(i); window.clearTimeout(i); }
  for (const el of document.querySelectorAll('*')) { if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible') el.scrollTo({ left: 0, behavior: 'instant' }); }
  return true;
})()`;
export const PLAIN_SCRIPT = `(() => {
  const st = document.createElement('style'); st.id = '__filelens_plain';
  st.textContent = '*,*::before,*::after{transition:none!important;caret-color:transparent!important} img,video,picture,canvas,iframe{visibility:hidden!important}';
  document.head.appendChild(st);
  return true;
})()`;
export const UNPLAIN_SCRIPT = `(() => { const s = document.getElementById('__filelens_plain'); if (s) s.remove(); return true; })()`;

/** Font faces declared in style sheets the page can read (its own); other sites' sheets are parsed from their text. */
export const FONT_FACES_SCRIPT = `(() => {
  const out = [];
  const scan = (rules, base) => { for (const r of Array.from(rules)) { if (r instanceof CSSFontFaceRule) out.push({ family: r.style.getPropertyValue('font-family'), weight: r.style.getPropertyValue('font-weight') || '400', style: r.style.getPropertyValue('font-style') || 'normal', src: r.style.getPropertyValue('src'), base }); else if (r.cssRules) scan(r.cssRules, base); } };
  for (const s of Array.from(document.styleSheets)) { try { scan(s.cssRules, s.href || location.href); } catch (e) {} }
  const files = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /\\.(woff2?|ttf|otf)(\\?|#|$)/i.test(u));
  const sheets = performance.getEntriesByType('resource').filter((e) => e.initiatorType === 'link' || e.initiatorType === 'css' || /\\.css(\\?|$)/i.test(e.name)).map((e) => e.name).filter((u) => /\\.css(\\?|#|$)/i.test(u));
  const used = []; try { document.fonts.forEach((f) => { if (f.status === 'loaded') used.push(f.family.replace(/["']/g, '')); }); } catch (e) {}
  return { faces: out, files, sheets, used };
})()`;


function slug(url: string): string {
  const u = new URL(url);
  return (u.hostname + u.pathname).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 80) || 'page';
}

export async function captureWebsite(opts: CaptureOptions, onProgress: (p: CaptureProgress) => void, onFrame?: (f: CaptureFrame) => void): Promise<WebsiteCapture> {
  const startUrl = new URL(opts.url).toString();
  const startHost = new URL(startUrl).hostname;
  const startedAt = new Date().toISOString();
  const folder = join(opts.outRoot, `${startHost}-${startedAt.replace(/[:.]/g, '-')}`);
  mkdirSync(folder, { recursive: true });

  const ses = session.fromPartition(`filelens-inspect-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (e) => e.preventDefault());

  const win = new BrowserWindow({
    show: false, width: DESKTOP.width, height: DESKTOP.height,
    // Off-screen rendering: the page is drawn without a visible window, which screenshots need
    // (a plain hidden window never paints, so screenshot commands would wait forever).
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, offscreen: true },
  });
  const wc: WebContents = win.webContents;
  wc.setFrameRate(30);
  // Live view: at most two pictures a second of what the hidden browser is drawing.
  let lastFrame = 0; let frameView: 'desktop' | 'phone' = 'desktop';
  if (onFrame) wc.on('paint', (_e, _dirty, image) => {
    const now = Date.now(); if (now - lastFrame < 500 || image.isEmpty()) return; lastFrame = now;
    try { const small = image.resize({ width: frameView === 'phone' ? 260 : 640 }); onFrame({ page: currentPage || startUrl, view: frameView, data: `data:image/jpeg;base64,${small.toJPEG(60).toString('base64')}` }); } catch { /* skipped */ }
  });
  // Every browser command gets a time limit, so a stuck step reports an error instead of hanging.
  const cdp = <T = unknown>(method: string, params?: object, ms = 20000): Promise<T> => Promise.race([
    wc.debugger.sendCommand(method, params) as Promise<T>,
    sleep(ms).then(() => { throw new Error(`Browser command ${method} timed out after ${ms / 1000} s.`); }),
  ]);
  // While controls are pressed: new windows and visits to other sites are stopped and written down.
  let probing: { to?: string; newWindow?: string } | null = null;
  wc.setWindowOpenHandler(({ url }) => { if (probing) probing.newWindow = url; return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!probing) return; try { if (new URL(url).hostname !== startHost) { e.preventDefault(); probing.to = url; } } catch { e.preventDefault(); } });
  wc.setAudioMuted(true);

  const requests: CapturedRequest[] = [];
  const byId = new Map<string, CapturedRequest & { _headers?: Record<string, string> }>();
  const scriptIds: Array<{ requestId: string; url: string }> = [];
  let currentPage = startUrl;
  let lastNetworkActivity = Date.now();
  const docHeaders = new Map<string, { status: number; headers: Record<string, string> }>();

  // The debugger only answers once the window has loaded something, so load an empty page first.
  await wc.loadURL('data:text/html,<html><body></body></html>');
  wc.debugger.attach('1.3');
  // Not in Clean room: every answer the site sent is kept (network.har), so the stand-in can play the site back offline.
  const har = opts.clean ? undefined : harRecorder(cdp);
  wc.debugger.on('message', (_e, method, params) => {
    lastNetworkActivity = Date.now();
    har?.onMessage(method, params);
    if (method === 'Network.requestWillBeSent') {
      const r = { url: params.request.url, method: params.request.method, type: params.type ?? 'Other', pageUrl: currentPage };
      byId.set(params.requestId, r);
      requests.push(r);
    } else if (method === 'Network.responseReceived') {
      // Some requests (preloaded or cached) reach us only as a response, so create the record here if needed.
      let r = byId.get(params.requestId);
      if (!r) {
        r = { url: params.response.url, method: 'GET', type: params.type ?? 'Other', pageUrl: currentPage };
        byId.set(params.requestId, r);
        requests.push(r);
      }
      {
        r.status = params.response.status;
        r.mimeType = params.response.mimeType;
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(params.response.headers ?? {})) headers[k.toLowerCase()] = String(v);
        r._headers = headers;
        if (params.type === 'Document') docHeaders.set(params.response.url, { status: params.response.status, headers });
        if (params.type === 'Script') scriptIds.push({ requestId: params.requestId, url: params.response.url });
      }
    } else if (method === 'Network.loadingFinished') {
      const r = byId.get(params.requestId);
      if (r) r.bytes = params.encodedDataLength;
    } else if (method === 'Network.loadingFailed') {
      const r = byId.get(params.requestId);
      if (r) r.failed = params.errorText;
    }
  });
  await cdp('Network.enable', opts.clean ? { maxResourceBufferSize: MAX_SCRIPT_BYTES, maxTotalBufferSize: MAX_TOTAL_SCRIPT_BYTES } : { maxResourceBufferSize: 50 * 1024 * 1024, maxTotalBufferSize: 200 * 1024 * 1024 });
  // Not in Clean room: a recorder goes into every page before its own scripts (listeners added, WebMCP tools offered;
  // nothing the page registers is called), and Chrome's coverage measures what each script and style sheet used.
  const sheets = new Map<string, { url: string; length: number }>();
  wc.debugger.on('message', (_e, method, params) => { if (method === 'CSS.styleSheetAdded') sheets.set(params.header.styleSheetId, { url: params.header.sourceURL || '(inline style)', length: params.header.length ?? 0 }); });
  if (!opts.clean) { try { await cdp('Page.enable'); await cdp('Page.addScriptToEvaluateOnNewDocument', { source: WATCH_SCRIPT }); await cdp('Profiler.enable'); } catch { /* recorded without it */ } }
  const scriptsDir = join(folder, 'scripts'); const savedNames = new Set<string>();
  const saveText = (rel: string, text: string) => { let r = rel, k = 1; while (savedNames.has(r)) r = rel.replace(/(\.[^./]+)?$/, (e) => `~${++k}${e}`); savedNames.add(r); const f = join(scriptsDir, r); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); return `scripts/${r}`; };
  const scriptName = (u: string) => { try { const x = new URL(u); const p = cleanSourcePath(`${x.hostname}${x.pathname}`); return /\.[cm]?js$/i.test(p) ? p : `${p}.js`; } catch { return 'script.js'; } };

  const pages: CapturedPage[] = [];
  const fontFaces: Array<{ family: string; weight: string; style: string; urls: string[] }> = [];
  const fontFiles = new Set<string>(), fontSheets = new Set<string>(), fontsUsed = new Set<string>();
  const scripts = new Map<string, CapturedScript>();
  let scriptBytes = 0;
  let networkFile: WebsiteCapture['network'];
  // From a survey: exactly the chosen pages, links not followed (depth already at the limit).
  const listed = opts.urls?.length ? [...new Set(opts.urls)] : undefined;
  if (listed) { opts = { ...opts, maxPages: listed.length }; }
  const queue: Array<{ url: string; depth: number }> = listed ? listed.map((u) => ({ url: u, depth: opts.maxDepth })) : [{ url: startUrl, depth: 0 }];
  const seen = new Set<string>(listed ?? [startUrl]);
  const history = applyHistory(opts, startUrl, startHost, queue, seen);

  async function shoot(view: 'desktop' | 'phone', index: number, scrollHeight: number, watchedRows?: MovingRow[] | null): Promise<CapturedPage['screenshots'][number]> {
    const size = view === 'desktop' ? DESKTOP : PHONE;
    // Cookie and consent boxes are hidden (not clicked) so the page itself is pictured and measured.
    try { const n = await wc.executeJavaScript(HIDE_CONSENT_SCRIPT, true) as number; if (n) { await sleep(300); scrollHeight = Math.max(scrollHeight, await wc.executeJavaScript('Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)', true) as number); } } catch { /* page did not allow it */ }
    // How things move is read first; then animations come to rest, so the picture and the measurements show where things end up.
    let motion: MotionObservation[] | undefined;
    try { motion = await wc.executeJavaScript(MOTION_SCRIPT, true) as MotionObservation[]; } catch { /* page did not allow it */ }
    // Rows that move on their own timers (carousels): watched in view for a few seconds each.
    // (Watched earlier when given: stopping movement for one view stops the page's timers for the next.)
    let movingRows: MovingRow[] | undefined = watchedRows ?? undefined;
    if (watchedRows === undefined) { try { movingRows = await Promise.race([wc.executeJavaScript(MOVING_ROWS_SCRIPT, true) as Promise<MovingRow[]>, sleep(40000).then(() => undefined)]); } catch { /* page did not allow it */ } }
    try { if (await wc.executeJavaScript(SETTLE_SCRIPT, true) as number) await sleep(100); } catch { /* page did not allow it */ }
    // Things that move on timers (carousels, rotating words) are stopped at their start, so original and copy are measured alike.
    try { await wc.executeJavaScript(STOP_SCRIPT, true); await sleep(400); } catch { /* page did not allow it */ }
    const height = Math.max(size.height, Math.min(scrollHeight || size.height, MAX_SHOT_HEIGHT));
    const { data } = await cdp<{ data: string }>('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height, scale: 1 },
    }, 30000);
    const file = join(folder, `page-${String(index + 1).padStart(2, '0')}-${view}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    // The page in sections at full size, for reading detail.
    const parts: string[] = [];
    try {
      const img = nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
      const { width: iw, height: ih } = img.getSize();
      for (let y = 0, k = 1; y < ih && k <= 20; y += PART_HEIGHT, k++) {
        const part = file.replace(/\.png$/, `.part-${k}.png`);
        writeFileSync(part, img.crop({ x: 0, y, width: iw, height: Math.min(PART_HEIGHT, ih - y) }).toPNG());
        parts.push(part);
      }
    } catch { /* sections are a convenience */ }
    // Layout measurements at the same size: boxes and styles, every line of text as drawn.
    let layoutFile: string | undefined;
    let spec: LayoutSpec | undefined;
    try {
      spec = await Promise.race([wc.executeJavaScript(MEASURE_SCRIPT, true) as Promise<LayoutSpec>, sleep(15000).then(() => { throw new Error('timed out'); })]);
      if (motion?.length) spec.motion = motion;
      if (movingRows?.length) spec.movingRows = movingRows;
      try { spec.textLines = await Promise.race([wc.executeJavaScript(TEXT_LINES_SCRIPT, true) as Promise<TextLine[]>, sleep(15000).then(() => { throw new Error('timed out'); })]); } catch { /* lines not measured */ }
    } catch { /* layout not measured for this view */ }
    // The plain picture: pictures hidden and movement stopped, for a pixel comparison that only sees layout, text and colour.
    let plainFile: string | undefined;
    try {
      await wc.executeJavaScript(PLAIN_SCRIPT, true);
      await sleep(500);
      const full = Math.min(MAX_SHOT_HEIGHT, await wc.executeJavaScript('Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)', true) as number);
      const plain = await cdp<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: Math.max(size.height, full), scale: 1 } }, 30000);
      plainFile = file.replace(/\.png$/, '.plain.png');
      writeFileSync(plainFile, Buffer.from(plain.data, 'base64'));
      await wc.executeJavaScript(UNPLAIN_SCRIPT, true);
    } catch { /* no plain picture for this view */ }
    if (spec) {
      layoutFile = file.replace(/\.png$/, '.layout.json');
      writeFileSync(layoutFile, JSON.stringify(spec));
    }
    return { view, width: size.width, height, file, layoutFile, plainFile, parts, dataUrl: `data:image/png;base64,${data}` };
  }

  // Reads the scripts loaded so far and scans them. Must run before leaving a page: the
  // browser discards a page's response bodies when it navigates away.
  let scriptsRead = 0;
  async function readPendingScripts() {
    if (opts.clean) return;
    for (; scriptsRead < scriptIds.length; scriptsRead++) {
      const { requestId, url } = scriptIds[scriptsRead];
      if (scripts.has(url) || scriptBytes > MAX_TOTAL_SCRIPT_BYTES) continue;
      const entry: CapturedScript = { url, bytes: 0, secrets: [] };
      try {
        // Chromium does not keep script bodies for this window, so download the script again
        // through the same session (same cookies and network settings) and scan that copy.
        const res = await Promise.race([ses.fetch(url), sleep(20000).then(() => { throw new Error('timed out'); })]);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > MAX_SCRIPT_BYTES) throw new Error('too large');
        const text = buf.toString('utf-8');
        entry.bytes = text.length;
        scriptBytes += text.length;
        entry.secrets = scanScriptSecrets(text);
        entry.sha256 = createHash('sha256').update(buf).digest('hex');
        try { entry.file = saveText(scriptName(url), text); } catch { /* not saved */ }
        const header = byId.get(requestId)?._headers ?? Object.fromEntries([...res.headers].map(([k, v]) => [k.toLowerCase(), v]));
        const mapRef = header?.['sourcemap'] ?? header?.['x-sourcemap'] ?? sourceMapComment(text);
        if (mapRef && !mapRef.startsWith('data:')) entry.sourceMapUrl = new URL(mapRef, url).toString();
        else if (mapRef) entry.sourceMapUrl = 'inline data: URL';
      } catch { /* body not available */ }
      scripts.set(url, entry);
    }
  }

  async function settle() {
    const until = Date.now() + 8000;
    while (Date.now() < until && Date.now() - lastNetworkActivity < 1200) await sleep(250);
  }
  /** Presses each control on the page one at a time and records what a visitor would see happen. */
  async function probeInteractions(pageUrl: string, progress: (label: string) => void): Promise<PageInteraction[]> {
    const out: PageInteraction[] = []; const until = Date.now() + PROBE_MS;
    const js = <T,>(code: string, ms = 8000) => Promise.race([wc.executeJavaScript(code, true) as Promise<T>, sleep(ms).then(() => { throw new Error('timed out'); })]);
    const putBack = async () => { try { await Promise.race([wc.loadURL(pageUrl), sleep(PAGE_TIMEOUT_MS)]); } catch { /* reported by the next step */ } await settle(); await js(PROBE_LIST); };
    const items = await js<Array<{ i: number; label: string; kind: string }>>(PROBE_LIST);
    for (const item of items) {
      if (Date.now() > until) break;
      progress(item.label);
      try {
        const before = await js<ProbeSnap>(PROBE_SNAP);
        probing = {};
        if (!await js<boolean>(probeClick(item.i))) { probing = null; continue; }
        await sleep(800);
        const seen = probing as { to?: string; newWindow?: string }; probing = null;
        let after: ProbeSnap | null = null; try { after = await js<ProbeSnap>(PROBE_SNAP); } catch { /* page was replacing itself */ }
        const now = wc.getURL();
        const a = new Set(before.texts); const b = new Set(after?.texts ?? []);
        const appeared = [...new Set((after?.texts ?? []).filter((t) => !a.has(t)))].slice(0, 8);
        const disappeared = [...new Set(before.texts.filter((t) => !b.has(t)))].slice(0, 8);
        let result: PageInteraction['result']; let to: string | undefined;
        if (seen.newWindow) { result = 'new window'; to = seen.newWindow; }
        else if (seen.to) { result = 'went to'; to = seen.to; }
        else if (noHash(now) !== noHash(before.url)) { result = 'went to'; to = now; }
        else if (now !== before.url) { result = 'jumped to'; to = now.slice(now.indexOf('#')); }
        else if ((after?.dialogs ?? 0) > before.dialogs || (appeared.length && !disappeared.length)) result = 'opened';
        else if (disappeared.length && !appeared.length) result = 'closed';
        else if (appeared.length || disappeared.length || after?.expanded !== before.expanded) result = 'changed';
        else if (after && after.y !== before.y) result = 'scrolled';
        else result = 'nothing seen';
        const moved = result === 'went to' || result === 'new window';
        out.push({ label: item.label, kind: item.kind, result, appeared: moved ? [] : appeared, disappeared: moved ? [] : disappeared, ...(to ? { to } : {}) });
        if (result !== 'nothing seen' && result !== 'scrolled' && result !== 'new window' && !(result === 'went to' && seen.to)) await putBack();
      } catch { probing = null; try { await putBack(); } catch { break; } }
    }
    return out;
  }


  try {
    while (queue.length && pages.length < opts.maxPages) {
      const { url, depth } = queue.shift()!;
      currentPage = url;
      onProgress({ stage: 'Loading', page: url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
      const page: CapturedPage = {
        url, requestedUrl: url, depth, title: '', headings: [], navLinks: [], links: [], forms: [], buttons: [], images: 0, imagesWithoutAlt: 0,
        text: '', colours: {}, fonts: {}, inlineScripts: 0, inlineScriptBytes: 0, headers: {}, screenshots: [],
      };
      try {
        await cdp('Emulation.clearDeviceMetricsOverride');
        await cdp('Emulation.setUserAgentOverride', { userAgent: wc.session.getUserAgent() });
        let covering = false;
        if (!opts.clean) { try { await cdp('Profiler.startPreciseCoverage', { callCount: true, detailed: true }); covering = true; } catch { /* no coverage */ } }
        await Promise.race([wc.loadURL(url), sleep(PAGE_TIMEOUT_MS).then(() => { throw new Error('Timed out loading the page.'); })]);
        let cssTracking = false;
        if (!opts.clean) { try { sheets.clear(); await cdp('DOM.enable'); await cdp('CSS.enable'); await cdp('CSS.startRuleUsageTracking'); cssTracking = true; } catch { /* no CSS coverage */ } }
        await settle();
        const pageSheets = new Set(sheets.keys()); // the page's own sheets, before File Lens adds any for its pictures
        page.url = wc.getURL();
        currentPage = page.url;
        const doc = docHeaders.get(page.url) ?? docHeaders.get(url);
        page.status = doc?.status;
        page.headers = doc?.headers ?? {};
        onProgress({ stage: 'Reading the page', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        const ex = await Promise.race([wc.executeJavaScript(EXTRACT, true) as Promise<Extracted>, sleep(20000).then(() => { throw new Error('Reading the page timed out.'); })]);
        const { inlineScriptText, scrollHeight, ...rest } = ex;
        Object.assign(page, rest);
        if (inlineScriptText && !opts.clean) {
          const secrets = scanScriptSecrets(inlineScriptText);
          let file: string | undefined; try { file = saveText(`inline/page-${String(pages.length + 1).padStart(2, '0')}.js`, inlineScriptText); } catch { /* not saved */ }
          scripts.set(`${page.url}#inline`, { url: `${page.url} (inline scripts)`, bytes: inlineScriptText.length, secrets, file, sha256: createHash('sha256').update(inlineScriptText).digest('hex') });
        }
        if (har) try { har.pageLoaded([page.url, ...await wc.executeJavaScript('performance.getEntriesByType("resource").map((e) => e.name)', true) as string[]]); } catch { /* list not available */ }
        await readPendingScripts();
        if (!opts.clean) {
          try {
            const rt = await Promise.race([wc.executeJavaScript(WATCH_READ_SCRIPT, true) as Promise<PageRuntime>, sleep(10000).then(() => undefined)]);
            if (rt) page.runtime = rt;
          } catch { /* page did not allow it */ }
          if (covering) try {
            const { result } = await cdp<{ result: { url: string; functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[] }[] }>('Profiler.takePreciseCoverage');
            await cdp('Profiler.stopPreciseCoverage');
            const rows: CoverageRow[] = result.filter((r) => /^https?:/i.test(r.url)).map((r) => { const len = Math.max(0, ...r.functions.flatMap((f) => f.ranges.map((x) => x.endOffset))); return { url: r.url, bytes: len, used: usedBytes(r.functions, len) }; });
            page.runtime = { ...(page.runtime ?? { listeners: [], tools: [], toolsFrom: 'not recorded', notes: [] }), coverage: { scripts: rows, css: [] } };
          } catch { /* no coverage */ }
        }
        // Rows that move on timers are watched at phone size first, while the page still moves by itself.
        let phoneRows: MovingRow[] | null = null;
        onProgress({ stage: 'Watching what moves (phone size)', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        frameView = 'phone';
        try {
          await cdp('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 1, mobile: true });
          await sleep(800);
          phoneRows = await Promise.race([wc.executeJavaScript(MOVING_ROWS_SCRIPT, true) as Promise<MovingRow[]>, sleep(40000).then(() => null)]);
          await cdp('Emulation.clearDeviceMetricsOverride');
          await sleep(800);
        } catch { /* watched with the phone view instead */ }
        frameView = 'desktop';
        onProgress({ stage: 'Picture: desktop', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        page.screenshots.push(await shoot('desktop', pages.length, scrollHeight));
        frameView = 'phone';
        onProgress({ stage: 'Picture: phone', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        // Phone view: emulate a phone screen and let the page re-lay itself out.
        await cdp('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 1, mobile: true });
        await cdp('Emulation.setUserAgentOverride', { userAgent: PHONE_UA });
        await sleep(800);
        const phoneHeight = await wc.executeJavaScript('Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)', true) as number;
        page.screenshots.push(await shoot('phone', pages.length, phoneHeight, phoneRows));
        if (!opts.clean) try {
          const f = await wc.executeJavaScript(FONT_FACES_SCRIPT, true) as { faces: Array<{ family: string; weight: string; style: string; src: string; base: string }>; files: string[]; sheets: string[]; used: string[] };
          for (const x of f.faces) fontFaces.push(...fontFacesFromCss(`@font-face{font-family:${x.family};font-weight:${x.weight};font-style:${x.style};src:${x.src}}`, x.base));
          for (const u of f.files) fontFiles.add(u);
          for (const u of f.sheets) fontSheets.add(u);
          for (const u of f.used) fontsUsed.add(u);
        } catch { /* page did not allow it */ }
        if (cssTracking) try {
          const { ruleUsage } = await cdp<{ ruleUsage: { styleSheetId: string; startOffset: number; endOffset: number; used: boolean }[] }>('CSS.stopRuleUsageTracking');
          const used = usedCss(ruleUsage); const css: CoverageRow[] = [...sheets].filter(([id, s]) => s.length > 0 && pageSheets.has(id)).map(([id, s]) => ({ url: s.url, bytes: s.length, used: Math.min(s.length, used.get(id) ?? 0) }));
          if (page.runtime?.coverage) page.runtime.coverage.css = css; else if (page.runtime) page.runtime.coverage = { scripts: [], css };
          await cdp('CSS.disable');
        } catch { /* no CSS coverage */ }
        // Press every control and see what it does (at desktop size, the page reloaded first).
        try {
          await cdp('Emulation.clearDeviceMetricsOverride');
          await cdp('Emulation.setUserAgentOverride', { userAgent: wc.session.getUserAgent() });
          frameView = 'desktop';
          await Promise.race([wc.loadURL(page.url), sleep(PAGE_TIMEOUT_MS)]); await settle();
          page.interactions = await probeInteractions(page.url, (label) => onProgress({ stage: `Pressing: ${label}`, page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) }));
        } catch { /* the page did not allow it */ }
        if (depth < opts.maxDepth) {
          for (const l of [...page.navLinks, ...page.links]) {
            const next = crawlableLink(l.href, page.url, startHost);
            if (next && !seen.has(next) && !history.done.has(pageKey(next))) { seen.add(next); queue.push({ url: next, depth: depth + 1 }); }
          }
        }
      } catch (err) {
        page.error = err instanceof Error ? err.message : String(err);
      }
      frameView = 'desktop';
      pages.push(page);
      onProgress({ stage: page.error ? 'Page failed' : 'Page done', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length) });
      await sleep(400); // be gentle with the site
    }

    onProgress({ stage: 'Checking source maps', done: pages.length, total: pages.length });
    await readPendingScripts();
    let mapsChecked = 0;
    for (const s of opts.clean ? [] : scripts.values()) {
      if (!s.sourceMapUrl || s.sourceMapUrl.startsWith('inline') || mapsChecked >= 40) continue;
      mapsChecked++;
      try {
        const res = await fetch(s.sourceMapUrl, { signal: AbortSignal.timeout(15000) });
        const text = res.ok ? await res.text() : '';
        let sources = 0; let hasSourcesContent = false;
        if (res.ok) { try { const j = JSON.parse(text.slice(0, 50 * 1024 * 1024)); sources = Array.isArray(j.sources) ? j.sources.length : 0; hasSourcesContent = Array.isArray(j.sourcesContent) && j.sourcesContent.some((x: unknown) => typeof x === 'string' && x.length > 0); } catch { /* not JSON */ } }
        s.sourceMap = { status: res.status, sources, hasSourcesContent };
        // Saved next to its script (as <script>.map), so File Lens's JavaScript tools pair them.
        if (res.ok && sources && s.file && text.length < 50 * 1024 * 1024) try { s.mapFile = saveText(`${s.file.slice('scripts/'.length)}.map`, text); } catch { /* not saved */ }
      } catch (err) {
        s.sourceMap = { status: 0, sources: 0, hasSourcesContent: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // Web fonts the pages loaded: which family, weight and style each file is, and a copy of the file.
    const fonts: NonNullable<WebsiteCapture['fonts']> = [];
    // Clean room: the site's style sheets and font files are not read or taken.
    if (!opts.clean) try {
      onProgress({ stage: 'Reading fonts', done: pages.length, total: pages.length });
      const faces = [...fontFaces];
      // Sheets the page could not read (other sites) are read from their text.
      for (const sheet of [...new Set([...fontSheets, ...requests.filter((r) => r.type === 'Stylesheet' && !r.failed).map((r) => r.url)])].slice(0, 30)) {
        try { const res = await Promise.race([ses.fetch(sheet), sleep(15000).then(() => { throw new Error('timed out'); })]); faces.push(...fontFacesFromCss(await res.text(), sheet)); } catch { /* sheet not readable */ }
      }
      // Font files the pages loaded, and the first file of every declared face whose family the page used.
      const loaded = new Set([...fontFiles, ...requests.filter((r) => r.type === 'Font' && !r.failed).map((r) => r.url)]);
      for (const f of faces) {
        if (!f.urls.length || f.urls.some((u) => loaded.has(u))) continue;
        if ([...fontsUsed].some((u) => u.toLowerCase() === f.family.toLowerCase())) loaded.add(f.urls.find((u) => /woff2/i.test(u)) ?? f.urls[0]);
      }
      const fontDir = join(folder, 'fonts');
      let n = 0;
      for (const url of loaded) {
        if (n >= 40) break;
        const face = faces.find((f) => f.urls.includes(url));
        try {
          const res = await Promise.race([ses.fetch(url), sleep(15000).then(() => { throw new Error('timed out'); })]);
          const buf = Buffer.from(await res.arrayBuffer());
          if (!res.ok || buf.length > 5 * 1024 * 1024) continue;
          mkdirSync(fontDir, { recursive: true });
          const ext = (/\.(woff2|woff|ttf|otf)(?:$|\?)/i.exec(url)?.[1] ?? 'woff2').toLowerCase();
          const fam = (face?.family ?? 'font').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'font';
          const file = join(fontDir, `${fam}-${face?.weight ?? '400'}-${face?.style ?? 'normal'}-${++n}.${ext}`.replace(/\s+/g, '_'));
          writeFileSync(file, buf);
          fonts.push({ family: face?.family ?? '(unknown family)', weight: face?.weight ?? '400', style: face?.style ?? 'normal', url, file });
        } catch { /* font not downloaded */ }
      }
    } catch { /* fonts are a help, not required */ }

    if (savedNames.size) try { writeFileSync(join(scriptsDir, 'MANIFEST.json'), JSON.stringify({ site: startUrl, saved: new Date().toISOString(), note: 'Scripts as this capture downloaded them. Open this folder with File Lens\'s JavaScript tools (filelens_inspect_js_app, filelens_js_restore, filelens_js_locate).', scripts: [...scripts.values()].filter((s) => s.file).map((s) => ({ url: s.url, file: s.file, sha256: s.sha256, bytes: s.bytes, sourceMapUrl: s.sourceMapUrl, mapFile: s.mapFile })) }, null, 1)); } catch { /* manifest is a help */ }
    let answers: BackendAnswer[] = [];
    if (har) try {
      onProgress({ stage: 'Saving the network answers', done: pages.length, total: pages.length });
      const h = await har.finish(new Date().toISOString().slice(0, 10), async (u) => {
        const res = await Promise.race([ses.fetch(u, { bypassCustomProtocolHandlers: true }), sleep(15000).then(() => undefined)]); if (!res) return undefined;
        const body = Buffer.from(await res.arrayBuffer()); const headers: Record<string, string> = {}; res.headers.forEach((v, k) => { if (k !== 'content-encoding' && k !== 'content-length') headers[k] = v; });
        return { status: res.status, statusText: res.statusText, headers, mime: res.headers.get('content-type') ?? '', body };
      });
      try { answers = answersFromHar(h.har as Parameters<typeof answersFromHar>[0], startUrl); } catch { /* the map is made without answers */ }
      writeFileSync(join(folder, 'network.har'), JSON.stringify(h.har));
      networkFile = { file: 'network.har', entries: h.entries, bodies: h.bodies, notSaved: h.notSaved, refetched: h.refetched, additionalEntries: h.har.log.entries.filter((e: { _refetched?: boolean }) => e._refetched).length };
    } catch { /* the rest of the capture is still useful */ }
    const cookies = (await ses.cookies.get({})).map((k) => ({
      name: k.name, domain: k.domain ?? '', path: k.path ?? '/', secure: !!k.secure, httpOnly: !!k.httpOnly,
      sameSite: k.sameSite ?? 'unspecified', session: !!k.session, expires: k.expirationDate,
    }));

    const capture: WebsiteCapture = {
      engine: 'chrome', skippedScanned: history.skipped || undefined, startUrl, startedAt, finishedAt: new Date().toISOString(), options: { maxPages: opts.maxPages, maxDepth: opts.maxDepth },
      pages, requests: requests.map(({ url, method, type, status, mimeType, bytes, failed, pageUrl }) => ({ url, method, type, status, mimeType, bytes, failed, pageUrl })),
      scripts: [...scripts.values()], cookies, folder, notVisited: queue.map((q) => q.url).slice(0, 200), fonts, network: networkFile,
    };
    // How it's put together, from the visits and each page's layout measurements.
    try {
      const read = (f?: string) => { try { return f ? JSON.parse(readFileSync(f, 'utf8')) as LayoutSpec : undefined; } catch { return undefined; } };
      const layouts = pages.filter((p) => !p.error).map((p) => ({ desktop: read(p.screenshots.find((x) => x.view === 'desktop')?.layoutFile), phone: read(p.screenshots.find((x) => x.view === 'phone')?.layoutFile) }));
      capture.assembly = buildAssembly(capture, layouts);
      writeFileSync(join(folder, 'ASSEMBLY.md'), capture.assembly);
    } catch { /* the rest of the capture is still useful */ }
    // The back end: servers, API calls and their answers, outside companies, AI providers and models, prices.
    try {
      onProgress({ stage: 'Mapping the back end', done: pages.length, total: pages.length });
      const texts: Array<{ file: string; text: string }> = []; let total = 0;
      for (const s of scripts.values()) { if (!s.file || total > 120 * 1024 * 1024) continue; try { const t = readFileSync(join(folder, s.file), 'utf8'); total += t.length; texts.push({ file: s.file, text: t }); } catch { /* not saved */ } }
      capture.backend = backendMarkdown(mapBackend({ startUrl, requests: capture.requests, scripts: texts, answers }));
      writeFileSync(join(folder, 'BACKEND.md'), capture.backend);
    } catch { /* the rest of the capture is still useful */ }
    const forDisk = { ...capture, pages: capture.pages.map((p) => ({ ...p, screenshots: p.screenshots.map(({ dataUrl: _d, ...rest }) => { void _d; return rest; }) })) };
    writeFileSync(join(folder, 'capture.json'), JSON.stringify(forDisk, null, 2));
    onProgress({ stage: 'Done', done: pages.length, total: pages.length });
    return capture;
  } finally {
    try { wc.debugger.detach(); } catch { /* already detached */ }
    win.destroy();
    await ses.clearStorageData().catch(() => undefined);
  }
}

export { slug as captureSlug };
