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
import { mkdirSync, readdirSync, readFileSync, rmdirSync, writeFileSync } from 'fs';
import { pageKey, scanHistory, type PastCapture, type ScanHistory } from '../src/core/scanHistory';
import { dirname, join } from 'path';
import { cleanSourcePath } from '../src/core/sourcemap';
import { harRecorder } from './harRecorder';
import { ON_ITS_WAY, requestList, whoseRequest, type Begun, type Ended } from './requestList';
import { NOT_RECORDED, usedBytes, usedCss, wasRecorded, WATCH_READ_SCRIPT, WATCH_SCRIPT, type CoverageRow, type PageRuntime } from '../src/core/webRuntime';
import { buildAssembly } from '../src/core/assembly';
import { answersFromHar, backendMarkdown, mapBackend, type BackendAnswer } from '../src/core/backend';
import { HIDE_CONSENT_SCRIPT, MEASURE_SCRIPT, MOTION_SCRIPT, MOVING_ROWS_SCRIPT, SETTLE_SCRIPT, type LayoutSpec, type MotionObservation, type MovingRow } from '../src/core/layoutSpec';
import { TEXT_LINES_SCRIPT, type TextLine } from '../src/core/textLines';
import { heldBack, isolatedPress, type PressedPage, type Press } from './pressControls';
import { fontFacesFromCss } from '../src/core/fonts';
import {
  askedByTheSite, crawlableLink, reason, scanScriptSecrets, sourceMapComment, stepsInto, undelivered, withoutPictures,
  type CapturedPage, type MissedStep, type CapturedRequest, type CapturedScript, type WebsiteCapture,
} from '../src/core/website';

/** clean: Clean room — the site's scripts are not downloaded or read (no script contents, secrets scan or source maps). */
/** urls: visit exactly these pages (from a survey) instead of following links. */
/** signedIn (Firefox only): scan in Firefox's own window, with what the person is signed in to (sign-in codes blanked in saved files). */
/** skipScanned: leave out pages earlier captures of the site already scanned, and start from the ones they found but did not get to. */
/** press: false leaves the controls alone. For the build check's scan of the copy, which does not use what they do; pressing all of them could take hours. */
export type CaptureOptions = { press?: false; url: string; maxPages: number; maxDepth: number; outRoot: string; clean?: boolean; urls?: string[]; signedIn?: boolean; skipScanned?: boolean; /** Take the first screen at tablet width too. */ tablet?: boolean };

/** What earlier captures of one site (saved in outRoot) already scanned and still have to do. */
export function siteHistory(outRoot: string, host: string, clean = false): ScanHistory {
  const caps: PastCapture[] = [];
  let names: string[] = []; try { names = readdirSync(outRoot); } catch { /* no captures yet */ }
  for (const n of names) {
    if (!n.startsWith(`${host}-`)) continue;
    try { caps.push(JSON.parse(readFileSync(join(outRoot, n, 'capture.json'), 'utf8')) as PastCapture); } catch { /* unfinished or unreadable */ }
  }
  return scanHistory(caps, host, clean);
}

/** Applies the site's history to a new scan's queue. Returns the pages to leave out when following links, and how many were left out. */
export function applyHistory(opts: CaptureOptions, startUrl: string, startHost: string, queue: Array<{ url: string; depth: number }>, seen: Set<string>): { done: Set<string>; skipped: number } {
  const done = new Set<string>();
  if (!opts.skipScanned) return { done, skipped: 0 };
  const h = siteHistory(opts.outRoot, startHost, !!opts.clean);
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
export type CaptureFrame = { page: string; view: 'desktop' | 'tablet' | 'phone'; data: string };

const DESKTOP = { width: 1366, height: 900 };
const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 820, height: 1180 };
const MAX_SHOT_HEIGHT = 16000;
/** The first few, and how many more. */
export const few = (all: string[]) => `${all.slice(0, 4).join(', ')}${all.length > 4 ? ` and ${all.length - 4} more` : ''}`;
/** Scripts that could not be read or kept, and source maps nobody looked for: told once for the whole scan. */
export function scriptGaps(all: CapturedScript[], missed: MissedStep[]): void {
  const unread = all.filter((s) => s.unread), unsaved = all.filter((s) => !s.unread && !s.file);
  const maps = all.filter((s) => s.sourceMapUrl && !s.sourceMapUrl.startsWith('inline')), unasked = maps.filter((s) => !s.sourceMap || /time|within/i.test(s.sourceMap.error ?? ''));
  if (unread.length) missed.push({ step: 'scripts', why: `${unread.length} of ${all.length} could not be read: ${few(unread.map((s) => `${s.url} (${s.unread})`))}.` });
  if (unsaved.length) missed.push({ step: 'scripts', why: `${unsaved.length} of ${all.length} were read but could not be saved: ${few(unsaved.map((s) => s.url))}.` });
  if (unasked.length) missed.push({ step: 'source maps', why: `${unasked.length} of ${maps.length} were not checked (a scan checks ${MAPS_MOST} at most, and waits only so long): ${few(unasked.map((s) => s.sourceMapUrl!))}.` });
}
/** What the pages said about their web fonts: the faces they declare, the files and style sheets they loaded and the families they use. */
export const noFontsYet = () => ({ faces: [] as Array<{ family: string; weight: string; style: string; urls: string[] }>, files: new Set<string>(), sheets: new Set<string>(), used: new Set<string>() });
const SHEETS_MOST = 30, FONTS_MOST = 40;
/** The web fonts of the pages: which family, weight and style each file is, and a copy of the file. `lost` says what of them could not be read. */
export async function takeFonts(seen: ReturnType<typeof noFontsYet>, all: CapturedRequest[], folder: string, fileOf: (url: string, most: number) => Promise<Buffer>) {
  const fonts: NonNullable<WebsiteCapture['fonts']> = [], lost: string[] = [], faces = [...seen.faces], requests = askedByTheSite(all);
  const got = (loaded: Set<string>, type: string) => new Set([...loaded, ...requests.filter((r) => r.type === type).map((r) => r.url)].filter((u) => !undelivered(u, requests)));
  // Sheets the page could not read (other sites) are read from their text.
  const sheets = [...got(seen.sheets, 'Stylesheet')];
  for (const sheet of sheets.slice(0, SHEETS_MOST)) try { faces.push(...fontFacesFromCss((await fileOf(sheet, MAX_SCRIPT_BYTES)).toString('utf-8'), sheet)); } catch (e) { lost.push(`${sheet} (${reason(e)})`); }
  // Font files the pages loaded, and the first file of every declared face whose family the page used.
  const loaded = got(seen.files, 'Font'), used = new Set([...seen.used].map((u) => u.toLowerCase()));
  for (const f of faces) if (f.urls.length && !f.urls.some((u) => loaded.has(u)) && used.has(f.family.toLowerCase())) loaded.add(f.urls.find((u) => /woff2/i.test(u)) ?? f.urls[0]);
  for (const url of [...loaded].slice(0, FONTS_MOST)) try {
    const face = faces.find((f) => f.urls.includes(url)), family = face?.family ?? '(unknown family)', weight = face?.weight ?? '400', style = face?.style ?? 'normal', buf = await fileOf(url, 5 * 1024 * 1024);
    mkdirSync(join(folder, 'fonts'), { recursive: true });
    const ext = (/\.(woff2|woff|ttf|otf)(?:$|\?)/i.exec(url)?.[1] ?? 'woff2').toLowerCase(), name = (face?.family ?? 'font').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'font';
    const file = join(folder, 'fonts', `${name}-${weight}-${style}-${fonts.length + 1}.${ext}`.replace(/\s+/g, '_'));
    writeFileSync(file, buf);
    fonts.push({ family, weight, style, url, file });
  } catch (e) { lost.push(`${url} (${reason(e)})`); }
  for (const [n, most, what] of [[sheets.length, SHEETS_MOST, 'style sheets'], [loaded.size, FONTS_MOST, 'font files']] as const) if (n > most) lost.push(`${n - most} more ${what} than the ${most} a scan reads`);
  return { fonts, lost };
}
/** At most this many source maps are asked for in one scan. */
export const MAPS_MOST = 40;
export const FULL_HEIGHT = 'Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)';
/** Which measurements of a view are not known, for its layout file. */
export const notMeasured = (got: Record<NonNullable<LayoutSpec['missed']>[number], unknown>): NonNullable<LayoutSpec['missed']> => (['motion', 'movingRows', 'textLines'] as const).filter((k) => !got[k]);
/** Height of each section picture given to the builder (a long page read whole is shrunk too much to see detail). */
const PART_HEIGHT = 1100;
const PAGE_TIMEOUT_MS = 30000;
const MAX_SCRIPT_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_SCRIPT_BYTES = 60 * 1024 * 1024;
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

// Runs inside the page; returns plain data only.
export const extractScript = (clean = false) => `(() => {
  const abs = (h) => { try { return new URL(h, location.href).toString(); } catch { return h; } };
  const text = (el) => (el.innerText || ${clean ? /* what isn't shown can be a script */ `''` : 'el.textContent'} || '').replace(/\\s+/g, ' ').trim();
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
    ${clean ? '' : `inlineScripts: [...document.scripts].filter((s) => !s.src).length,
    inlineScriptBytes: [...document.scripts].filter((s) => !s.src).reduce((n, s) => n + s.text.length, 0),
    inlineScriptText: [...document.scripts].filter((s) => !s.src).map((s) => s.text).join('\\n;\\n').slice(0, 2000000),`}
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
  };
})()`;

export type Extracted = Omit<CapturedPage, 'url' | 'requestedUrl' | 'depth' | 'status' | 'headers' | 'screenshots' | 'error'> & { inlineScriptText?: string; scrollHeight: number };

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

/** A new folder for one scan. One that is there already belongs to something else and is never used. */
export function scanFolder(outRoot: string, name: string): string {
  mkdirSync(outRoot, { recursive: true });
  for (let n = 1; ; n++) {
    const folder = join(outRoot, n > 1 ? `${name}-${n}` : name);
    try { mkdirSync(folder); return folder; } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
  }
}
/** Only takes away a folder with nothing in it: a capture that was cut off keeps what it has. */
export const removeIfEmpty = (folder: string) => { try { rmdirSync(folder); } catch { /* not empty, or never made */ } };

export async function captureWebsite(opts: CaptureOptions, onProgress: (p: CaptureProgress) => void, onFrame?: (f: CaptureFrame) => void): Promise<WebsiteCapture> {
  const startUrl = new URL(opts.url).toString();
  const startHost = new URL(startUrl).hostname;
  // Which pages, before anything is made: a scan with nothing left to do stops here, without a window or a folder.
  // From a survey: exactly the chosen pages, links not followed (depth already at the limit).
  const listed = opts.urls?.length ? [...new Set(opts.urls)] : undefined;
  if (listed) { opts = { ...opts, maxPages: listed.length }; }
  const queue: Array<{ url: string; depth: number }> = listed ? listed.map((u) => ({ url: u, depth: opts.maxDepth })) : [{ url: startUrl, depth: 0 }];
  const seen = new Set<string>(listed ?? [startUrl]);
  const history = applyHistory(opts, startUrl, startHost, queue, seen);
  const startedAt = new Date().toISOString();
  const folder = scanFolder(opts.outRoot, `${startHost}-${startedAt.replace(/[:.]/g, '-')}`);

  let currentPage = startUrl;
  async function openWindow(pressing: boolean, shared?: ReturnType<typeof harRecorder>) {
    const ses = session.fromPartition(`filelens-inspect-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (e) => e.preventDefault());

    const win = new BrowserWindow({
      show: false, width: DESKTOP.width, height: DESKTOP.height,
      // Off-screen rendering: the page is drawn without a visible window, which screenshots need
      // (a plain hidden window never paints, so screenshot commands would wait forever).
      // Nobody is there to answer what a page asks in a box of its own: such a question gets a "no" at once.
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, offscreen: true, disableDialogs: true },
    });
    const wc: WebContents = win.webContents;
    /** The browser did not get going: its window goes again, and so does the folder, which is still empty. */
    const giveUp = (e: unknown): never => { win.destroy(); if (!pressing) removeIfEmpty(folder); throw e; };
    wc.setFrameRate(30);
    // Live view: at most two pictures a second of what the hidden browser is drawing.
    let lastFrame = 0;
    if (onFrame) wc.on('paint', (_e, _dirty, image) => {
      const now = Date.now(); if (now - lastFrame < 500 || image.isEmpty()) return; lastFrame = now;
      try {
        // What is really drawn says which size it is; of a page drawn at its full length the first screen is shown.
        const { width, height } = image.getSize(), [view, screen, w]: [CaptureFrame['view'], { height: number }, number] = width > 1000 ? ['desktop', DESKTOP, 640] : width > 600 ? ['tablet', TABLET, 420] : ['phone', PHONE, 260];
        const small = image.crop({ x: 0, y: 0, width, height: Math.min(height, Math.round(screen.height * Math.max(1, width / DESKTOP.width))) }).resize({ width: w });
        onFrame({ page: currentPage || startUrl, view, data: `data:image/jpeg;base64,${small.toJPEG(60).toString('base64')}` });
      } catch { /* skipped */ }
    });
    // Every browser command gets a time limit, so a stuck step reports an error instead of hanging.
    const cdp = <T = unknown>(method: string, params?: object, ms = 20000): Promise<T> => Promise.race([
      wc.debugger.sendCommand(method, params) as Promise<T>,
      sleep(ms).then(() => { throw new Error(`Browser command ${method} timed out after ${ms / 1000} s.`); }),
    ]);
    /** Asks something inside the page. One that is busy with itself may never answer. */
    const js = <T = unknown>(code: string, ms = 15000): Promise<T> => Promise.race([wc.executeJavaScript(code, true) as Promise<T>, sleep(ms).then(() => { throw new Error(`The page did not answer within ${ms / 1000} s.`); })]);
    const load = (url: string): Promise<void> => Promise.race([wc.loadURL(url), sleep(PAGE_TIMEOUT_MS).then(() => { throw new Error('Timed out loading the page.'); })]);
    /** Loads a page once more. A slow one is stopped and used as far as it has come (while it loads it can't be asked anything), and one that sends itself on (ERR_ABORTED) is followed. */
    const again = async (url: string) => { await Promise.race([wc.loadURL(url).catch((e: { code?: string }) => { if (e.code !== 'ERR_ABORTED') throw e; }), sleep(PAGE_TIMEOUT_MS)]); if (wc.isLoadingMainFrame()) wc.stop(); await settle(); };
    const empty = () => Promise.race([wc.loadURL('about:blank'), sleep(8000).then(() => { throw new Error('The page can not be left.'); })]);
    // GET and HEAD can have side effects even in a fresh profile. Keep track of requests and navigation held back.
    let probing: Press | null = null, holding = false;
    wc.setWindowOpenHandler(({ url }) => { if (probing) probing.newWindow = url; return { action: 'deny' }; });
    wc.on('will-navigate', (e, url) => { if (!holding) return; e.preventDefault(); if (probing) probing.to = url; });
    wc.on('will-prevent-unload', (e) => e.preventDefault()); // a page can't keep File Lens from leaving it
    // What the page asked for, not what File Lens downloads again for itself through the same session: that has neither page nor frame. Of what a page sends while it is
    // left, the browser often tells the sender only at the very beginning, so that is kept. What has none from the beginning (the site's service workers and shared
    // workers, and some of what is sent at leaving) can not be told from File Lens's own: it is not listed, and the results say so.
    type OfPage = { webContentsId?: number; frame?: Electron.WebFrameMain | null };
    const pageId = wc.id, senders = new Map<number, ReturnType<typeof whoseRequest>>();
    // Also covers inherited policies in sandboxed srcdoc frames that already exist when their debugger attaches.
    if (pressing) ses.webRequest.onHeadersReceived((d, tell) => {
      if (d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame') return tell({});
      const headers = { ...d.responseHeaders };
      const key = Object.keys(headers).find((k) => k.toLowerCase() === 'content-security-policy') ?? 'Content-Security-Policy';
      headers[key] = [...(headers[key] ?? []), "worker-src 'none'"];
      tell({ responseHeaders: headers });
    });
    ses.webRequest.onBeforeRequest((d, tell) => {
      if (!win.isDestroyed() && d.webContentsId === pageId) senders.set(d.id, whoseRequest(d, wc.mainFrame.processId));
      if (pressing && d.resourceType === 'webSocket') return tell({ cancel: true });
      if (!holding || (/^(GET|HEAD)$/.test(d.method) && !/^(mainFrame|ping|webSocket)$/.test(d.resourceType))) return tell({});
      if (d.resourceType === 'mainFrame') { if (probing) probing.to ??= d.url; } else probing?.held.push(heldBack(d.method, d.url, startHost));
      tell({ cancel: true });
    });
    wc.setAudioMuted(true);

    const recorded = requestList(() => currentPage), requests = recorded.list;
    let lastNetworkActivity = Date.now();
    const docHeaders = new Map<string, { status: number; headers: Record<string, string> }>();

    // The debugger only answers once the window has loaded something, so load an empty page first.
    await wc.loadURL('data:text/html,<html><body></body></html>').catch(giveUp);
    try { wc.debugger.attach('1.3'); } catch (e) { giveUp(e); }
    // Not in Clean room: every answer the site sent is kept (network.har), so the stand-in can play the site back offline.
    const har = opts.clean ? undefined : (shared ?? harRecorder(cdp));
    const channel = shared?.channel(cdp) ?? har;
    let generation = 0, unguarded = false;
    wc.on('frame-created', () => { generation++; });
    wc.on('did-frame-navigate', () => { generation++; });
    wc.debugger.on('message', (_e, method, params) => {
      lastNetworkActivity = Date.now();
      if (recorded.onMessage(method, params)) return; // read by the browser's inspector, not by the page
      // The recorder keeps contents only of what is certainly the site's own. It asks again until that is decided; a redirect's next hop is a new entry.
      const row = recorded.rowOf(params.requestId); channel?.onMessage(method, params, () => recorded.own(row));
      if (method === 'Network.responseReceived' && params.type === 'Document') docHeaders.set(params.response.url, { status: params.response.status, headers: recorded.headersOf(params.requestId) ?? {} });
    });
    const ofPage = <D extends Begun & OfPage>(tell: (d: D, whose: ReturnType<typeof whoseRequest>) => void) => (d: D) => {
      if (win.isDestroyed()) return;
      const whose = d.webContentsId === pageId ? whoseRequest(d, wc.mainFrame.processId) : d.webContentsId === undefined ? senders.get(d.id) : undefined; if (!whose) return;
      if (whose.otherFrame !== true) lastNetworkActivity = Date.now();
      tell(d, whose);
    };
    ses.webRequest.onSendHeaders(ofPage((d, whose) => recorded.onBegun(d, whose)));
    ses.webRequest.onCompleted(ofPage((d: Ended & OfPage, whose) => recorded.onEnded(d, whose))); ses.webRequest.onBeforeRedirect(ofPage((d: Ended & OfPage, whose) => recorded.onEnded(d, whose)));
    ses.webRequest.onErrorOccurred(ofPage((d: Ended & OfPage & { error: string }, whose) => recorded.onEnded(d, whose, d.error)));
    /** Requests the browser never told about, see requestList. Only what is certainly the site's own is read or downloaded again; the rest is only listed. */
    const theSites = () => recorded.list.filter((r) => recorded.own(r) === true);
    const fillIn = (last?: boolean) => { const more = recorded.fillIn(last).filter((r) => recorded.own(r) === true); if (!pressing) har?.pageLoaded(more.filter((r) => r.method === 'GET' && r.status && r.status < 300).map((r) => r.url)); };
    await cdp('Network.enable', opts.clean ? { maxResourceBufferSize: MAX_SCRIPT_BYTES, maxTotalBufferSize: MAX_TOTAL_SCRIPT_BYTES } : { maxResourceBufferSize: 50 * 1024 * 1024, maxTotalBufferSize: 200 * 1024 * 1024 }).catch(giveUp);
    async function settle() {
      const until = Date.now() + 8000;
      while (Date.now() < until && Date.now() - lastNetworkActivity < 1200) await sleep(250);
    }

    const controls = (url: string): PressedPage => ({
      js, url: () => wc.getURL(), reload: () => again(url), leave: empty, hold: (on) => { holding = on; }, watch: (p) => { probing = p; },
      workers: () => unguarded || wc.getAllSharedWorkers().length > 0 || Object.keys(ses.serviceWorkers.getAllRunning()).length > 0,
      inFrames: async (code) => {
        const start = generation, frames = wc.mainFrame.framesInSubtree;
        const replies = await Promise.all(frames.filter((f) => f.parent).map((f) => f.executeJavaScript(code)));
        const now = wc.mainFrame.framesInSubtree;
        return start === generation && frames.length === now.length && frames.every((f, i) => f === now[i]) && replies.every((v) => v === true);
      },
      before: async (source) => {
        const auto = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
        // Other processes need the same early script. Leave workers paused until this window is destroyed.
        wc.debugger.on('message', (_e, method, params) => {
          if (method !== 'Target.attachedToTarget') return;
          const { sessionId, targetInfo } = params;
          if (/worker/.test(targetInfo.type)) { if (!params.waitingForDebugger) unguarded = true; return; }
          const send = (name: string, args = {}) => wc.debugger.sendCommand(name, args, sessionId);
          void (async () => {
            await send('Page.enable');
            await send('Page.addScriptToEvaluateOnNewDocument', { source, runImmediately: true });
            await send('Target.setAutoAttach', auto);
            await send('Runtime.runIfWaitingForDebugger');
          })().catch(() => { unguarded = true; });
        });
        await cdp('Page.enable');
        await cdp('Page.addScriptToEvaluateOnNewDocument', { source });
        await cdp('Target.setAutoAttach', auto);
        return () => {}; // removed with the window
      },
    });
    const close = async () => {
      try {
        if (pressing) { await sleep(ON_ITS_WAY); fillIn(true); await channel?.drain(); }
      } finally {
        win.destroy();
        await ses.clearStorageData().catch(() => undefined);
      }
    };
    return { ses, wc, win, cdp, js, load, again, empty, recorded, requests, docHeaders, har, theSites, fillIn, settle, controls, close };
  }
  const { ses, wc, win, cdp, js, load, again, empty, recorded, requests, docHeaders, har, theSites, fillIn, settle } = await openWindow(false);
  const pressedRequests: typeof requests = [];
  // Not in Clean room: a recorder goes into every page before its own scripts (listeners added, WebMCP tools offered;
  // nothing the page registers is called), and Chrome's coverage measures what each script and style sheet used.
  const sheets = new Map<string, { url: string; length: number }>();
  wc.debugger.on('message', (_e, method, params) => { if (method === 'CSS.styleSheetAdded') sheets.set(params.header.styleSheetId, { url: params.header.sourceURL || '(inline style)', length: params.header.length ?? 0 }); });
  // Also in Clean room: the browser then tells of the frames, which says whose a request is (which scripts are read).
  await cdp('Page.enable').catch(() => undefined); // without it only what the page itself asks is certain
  if (!opts.clean) { try { await cdp('Page.addScriptToEvaluateOnNewDocument', { source: WATCH_SCRIPT }); await cdp('Profiler.enable'); } catch { /* recorded without it */ } }
  const scriptsDir = join(folder, 'scripts'); const savedNames = new Set<string>();
  const saveText = (rel: string, text: string) => { let r = rel, k = 1; while (savedNames.has(r)) r = rel.replace(/(\.[^./]+)?$/, (e) => `~${++k}${e}`); savedNames.add(r); const f = join(scriptsDir, r); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); return `scripts/${r}`; };
  const scriptName = (u: string) => { try { const x = new URL(u); const p = cleanSourcePath(`${x.hostname}${x.pathname}`); return /\.[cm]?js$/i.test(p) ? p : `${p}.js`; } catch { return 'script.js'; } };

  const pages: CapturedPage[] = [];
  const fontsSeen = noFontsYet();
  const scripts = new Map<string, CapturedScript>();
  let scriptBytes = 0;
  let networkFile: WebsiteCapture['network'];

  /** Takes and measures one view of a page. What gives no result goes into `missed`; without the picture itself there is no view. */
  async function shoot(page: CapturedPage, view: 'desktop' | 'phone', index: number, scrollHeight: number, missed: MissedStep[], watchedRows?: MovingRow[] | null): Promise<void> {
    const size = view === 'desktop' ? DESKTOP : PHONE, step = stepsInto(missed, view);
    // Cookie and consent boxes are hidden (not clicked) so the page itself is pictured and measured.
    await step('consent boxes', async () => { if (await js<number>(HIDE_CONSENT_SCRIPT)) { await sleep(300); scrollHeight = Math.max(scrollHeight, await js<number>(FULL_HEIGHT)); } });
    // How things move is read first; then animations come to rest, so the picture and the measurements show where things end up.
    const motion = await step('movement', () => js<MotionObservation[]>(MOTION_SCRIPT));
    // Rows that move on their own timers (carousels): watched in view for a few seconds each.
    // (Watched earlier when given: stopping movement for one view stops the page's timers for the next. null: that gave nothing.)
    const movingRows = watchedRows === undefined ? await step('moving rows', () => js<MovingRow[]>(MOVING_ROWS_SCRIPT, 40000)) : watchedRows ?? undefined;
    // Things that move on timers (carousels, rotating words) are stopped at their start, so original and copy are measured alike.
    await step('standstill', async () => { try { if (await js<number>(SETTLE_SCRIPT)) await sleep(100); } finally { await js(STOP_SCRIPT); await sleep(400); } });
    const height = Math.max(size.height, Math.min(scrollHeight || size.height, MAX_SHOT_HEIGHT));
    const { data } = await cdp<{ data: string }>('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height, scale: 1 },
    }, 30000);
    const file = join(folder, `page-${String(index + 1).padStart(2, '0')}-${view}.png`), png = Buffer.from(data, 'base64'), sha256 = createHash('sha256').update(png).digest('hex');
    writeFileSync(file, png);
    // The page in sections at full size, for reading detail.
    const parts: string[] = [];
    await step('sections', () => {
      const img = nativeImage.createFromBuffer(png);
      const { width: iw, height: ih } = img.getSize(); if (!iw || !ih) throw new Error('The picture could not be opened.');
      for (let y = 0, k = 1; y < ih && k <= 20; y += PART_HEIGHT, k++) {
        const part = file.replace(/\.png$/, `.part-${k}.png`);
        writeFileSync(part, img.crop({ x: 0, y, width: iw, height: Math.min(PART_HEIGHT, ih - y) }).toPNG());
        parts.push(part);
      }
    });
    // Layout measurements at the same size: boxes and styles, every line of text as drawn.
    const spec = await step('layout', () => js<LayoutSpec>(MEASURE_SCRIPT));
    if (spec) {
      spec.screenshot = sha256;
      if (motion?.length) spec.motion = motion;
      if (movingRows?.length) spec.movingRows = movingRows;
      const textLines = await step('text lines', () => js<TextLine[]>(TEXT_LINES_SCRIPT)); if (textLines) spec.textLines = textLines;
      const unknown = notMeasured({ motion, movingRows, textLines }); if (unknown.length) spec.missed = unknown;
    }
    // The plain picture: pictures hidden and movement stopped, for a pixel comparison that only sees layout, text and colour.
    const plainFile = await step('plain picture', async () => {
      await js(PLAIN_SCRIPT);
      await sleep(500);
      const full = Math.min(MAX_SHOT_HEIGHT, await js<number>(FULL_HEIGHT));
      const plain = await cdp<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: Math.max(size.height, full), scale: 1 } }, 30000);
      const to = file.replace(/\.png$/, '.plain.png'); writeFileSync(to, Buffer.from(plain.data, 'base64')); return to;
    });
    const layoutFile = spec && file.replace(/\.png$/, '.layout.json'); if (layoutFile) writeFileSync(layoutFile, JSON.stringify(spec));
    page.screenshots.push({ view, width: size.width, height, file, sha256, layoutFile, plainFile, parts, dataUrl: `data:image/png;base64,${data}` });
    // The page gets its pictures back, also when the plain one went wrong. If it does not take them it is loaded afresh: the next view must not be a plain one.
    await js(UNPLAIN_SCRIPT).catch(() => again(page.url));
  }

  /** A file of the site once more, through the same session (same cookies and network settings). */
  async function download(url: string, ms: number, most: number): Promise<{ buf: Buffer; res: Response }> {
    const late = sleep(ms).then(() => { throw new Error(`no answer within ${ms / 1000} s`); });
    const res = await Promise.race([ses.fetch(url), late]); if (!res.ok) throw new Error(`the site answered ${res.status}`);
    const buf = Buffer.from(await Promise.race([res.arrayBuffer(), late])); if (buf.length > most) throw new Error(`larger than ${most / 1024 / 1024} MB`);
    return { buf, res };
  }

  // Reads the scripts loaded so far and scans them. Must run before leaving a page: the
  // browser discards a page's response bodies when it navigates away.
  async function readPendingScripts() {
    if (opts.clean) return;
    for (const { url, type, status, failed, _headers } of theSites()) {
      if (type !== 'Script' || failed || !status || status >= 300 || scripts.has(url)) continue; // sent on, or not delivered: no script
      const entry: CapturedScript = { url, bytes: 0, secrets: [] };
      try {
        if (scriptBytes > MAX_TOTAL_SCRIPT_BYTES) throw new Error(`the scan reads ${MAX_TOTAL_SCRIPT_BYTES / 1024 / 1024} MB of scripts at most`);
        // Chromium does not keep script bodies for this window, so the script is downloaded again and that copy is scanned.
        const { buf, res } = await download(url, 20000, MAX_SCRIPT_BYTES);
        const text = buf.toString('utf-8');
        entry.bytes = text.length;
        scriptBytes += text.length;
        entry.secrets = scanScriptSecrets(text);
        entry.sha256 = createHash('sha256').update(buf).digest('hex');
        try { entry.file = saveText(scriptName(url), text); } catch { /* not saved */ }
        const header = _headers ?? Object.fromEntries([...res.headers].map(([k, v]) => [k.toLowerCase(), v]));
        const mapRef = header?.['sourcemap'] ?? header?.['x-sourcemap'] ?? sourceMapComment(text);
        if (mapRef && !mapRef.startsWith('data:')) entry.sourceMapUrl = URL.parse(mapRef, url)?.toString();
        else if (mapRef) entry.sourceMapUrl = 'inline data: URL';
      } catch (e) { entry.unread = reason(e); }
      scripts.set(url, entry);
    }
  }

  /** Steps for the whole scan that gave no result. */
  const missedInAll: MissedStep[] = [], inAll = stepsInto(missedInAll);

  try {
    while (queue.length && pages.length < opts.maxPages) {
      const { url, depth } = queue.shift()!;
      currentPage = url;
      onProgress({ stage: 'Loading', page: url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
      const page: CapturedPage = {
        url, requestedUrl: url, depth, title: '', headings: [], navLinks: [], links: [], forms: [], buttons: [], images: 0, imagesWithoutAlt: 0,
        text: '', colours: {}, fonts: {}, headers: {}, screenshots: [],
      };
      const missed: MissedStep[] = [], step = stepsInto(missed);
      try {
        recorded.inspecting = false; // also when the last page was left in the middle of it
        await cdp('Emulation.clearDeviceMetricsOverride');
        await cdp('Emulation.setUserAgentOverride', { userAgent: wc.session.getUserAgent() });
        const covering = !opts.clean && await step('scripts used', async () => { await cdp('Profiler.startPreciseCoverage', { callCount: true, detailed: true }); return true; });
        await load(url);
        const cssTracking = !opts.clean && await step('styles used', async () => {
          sheets.clear(); await cdp('DOM.enable');
          // When it gives no answer it is called off: whatever style sheet comes after that is the page's own.
          recorded.inspecting = true; try { await cdp('CSS.enable'); } catch (e) { void cdp('CSS.disable').catch(() => undefined); throw e; } finally { recorded.inspecting = false; }
          await cdp('CSS.startRuleUsageTracking'); return true;
        });
        await settle();
        const pageSheets = new Set(sheets.keys()); // the page's own sheets, before File Lens adds any for its pictures
        page.url = wc.getURL();
        currentPage = page.url;
        const doc = docHeaders.get(page.url) ?? docHeaders.get(url);
        page.status = doc?.status;
        page.headers = doc?.headers ?? {};
        onProgress({ stage: 'Reading the page', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        const { inlineScriptText, scrollHeight, ...rest } = await js<Extracted>(extractScript(opts.clean), 20000);
        Object.assign(page, rest);
        if (inlineScriptText && !opts.clean) {
          const secrets = scanScriptSecrets(inlineScriptText);
          let file: string | undefined; try { file = saveText(`inline/page-${String(pages.length + 1).padStart(2, '0')}.js`, inlineScriptText); } catch { /* not saved */ }
          scripts.set(`${page.url}#inline`, { url: `${page.url} (inline scripts)`, bytes: inlineScriptText.length, secrets, file, sha256: createHash('sha256').update(inlineScriptText).digest('hex') });
        }
        // Not the documents of frames: their address may lead to another site, and then downloading it again would fetch that one's page.
        if (har) har.pageLoaded([page.url, ...await step('network file', () => js<string[]>('performance.getEntriesByType("resource").filter((e) => !/^(i?frame|object|embed)$/.test(e.initiatorType)).map((e) => e.name)')) ?? []]);
        fillIn();
        await readPendingScripts();
        if (!opts.clean) {
          await step('while it ran', async () => { page.runtime = await js<PageRuntime>(WATCH_READ_SCRIPT, 10000); if (!wasRecorded(page.runtime)) throw new Error('The recorder did not run in this page.'); });
          if (covering) await step('scripts used', async () => {
            const { result } = await cdp<{ result: { url: string; functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[] }[] }>('Profiler.takePreciseCoverage');
            await cdp('Profiler.stopPreciseCoverage');
            const rows: CoverageRow[] = result.filter((r) => /^https?:/i.test(r.url)).map((r) => { const len = Math.max(0, ...r.functions.flatMap((f) => f.ranges.map((x) => x.endOffset))); return { url: r.url, bytes: len, used: usedBytes(r.functions, len) }; });
            page.runtime = { ...(page.runtime ?? NOT_RECORDED), coverage: { scripts: rows, css: [] } };
          });
        }
        // Rows that move on timers are watched at phone size first, while the page still moves by itself.
        onProgress({ stage: 'Watching what moves (phone size)', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        const phoneRows = await stepsInto(missed, 'phone')('moving rows', async () => {
          await cdp('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 1, mobile: true });
          await sleep(800);
          return js<MovingRow[]>(MOVING_ROWS_SCRIPT, 40000);
        }) ?? null;
        await cdp('Emulation.clearDeviceMetricsOverride'); // whatever came of it: the next picture is of the desktop
        await sleep(800);
        onProgress({ stage: 'Picture: desktop', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        await shoot(page, 'desktop', pages.length, scrollHeight, missed);
        onProgress({ stage: 'Picture: phone', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
        // Phone view: emulate a phone screen and let the page re-lay itself out.
        await cdp('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 1, mobile: true });
        await cdp('Emulation.setUserAgentOverride', { userAgent: PHONE_UA });
        await sleep(800);
        await shoot(page, 'phone', pages.length, await js<number>(FULL_HEIGHT), missed, phoneRows);
        if (!opts.clean) await step('fonts', async () => {
          const f = await js<{ faces: Array<{ family: string; weight: string; style: string; src: string; base: string }>; files: string[]; sheets: string[]; used: string[] }>(FONT_FACES_SCRIPT);
          for (const x of f.faces) fontsSeen.faces.push(...fontFacesFromCss(`@font-face{font-family:${x.family};font-weight:${x.weight};font-style:${x.style};src:${x.src}}`, x.base));
          for (const k of ['files', 'sheets', 'used'] as const) for (const u of f[k]) fontsSeen[k].add(u);
        });
        if (cssTracking) await step('styles used', async () => {
          const { ruleUsage } = await cdp<{ ruleUsage: { styleSheetId: string; startOffset: number; endOffset: number; used: boolean }[] }>('CSS.stopRuleUsageTracking');
          const used = usedCss(ruleUsage); const css: CoverageRow[] = [...sheets].filter(([id, s]) => s.length > 0 && pageSheets.has(id)).map(([id, s]) => ({ url: s.url, bytes: s.length, used: Math.min(s.length, used.get(id) ?? 0) }));
          page.runtime = { ...(page.runtime ?? NOT_RECORDED), coverage: { scripts: page.runtime?.coverage?.scripts ?? [], css } };
          await cdp('CSS.disable');
        });
        // The first screen at tablet width, last of all: the page is loaded afresh after it, so nothing measured above changes.
        if (opts.tablet) try {
          onProgress({ stage: 'Picture: tablet', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) });
          await cdp('Emulation.setUserAgentOverride', { userAgent: wc.session.getUserAgent() });
          await cdp('Emulation.setDeviceMetricsOverride', { ...TABLET, deviceScaleFactor: 1, mobile: true });
          await sleep(600);
          const { data } = await cdp<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, ...TABLET, scale: 1 } }, 30000);
          const file = join(folder, `page-${String(pages.length + 1).padStart(2, '0')}-tablet.png`);
          writeFileSync(file, Buffer.from(data, 'base64'));
          page.tablet = { ...TABLET, file, dataUrl: `data:image/png;base64,${data}` };
        } catch (e) { page.tabletError = reason(e); }
        // Press every control and see what it does (at desktop size, the page reloaded first).
        if (opts.press !== false) await step('controls', async () => {
          await cdp('Emulation.clearDeviceMetricsOverride');
          await cdp('Emulation.setUserAgentOverride', { userAgent: wc.session.getUserAgent() });
          if (opts.signedIn) { page.interactions = []; throw new Error('Nothing was pressed: you are signed in there.'); }
          await empty();
          const { did, why } = await isolatedPress(async () => {
            const tab = await openWindow(true, har);
            return { ...tab.controls(page.url), close: async () => {
              await tab.close();
              for (const r of tab.requests) pressedRequests.push(r);
            } };
          }, (label) => onProgress({ stage: `Pressing: ${label}`, page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length + 1) }));
          page.interactions = did; if (why) throw new Error(why);
        });
        if (depth < opts.maxDepth) {
          for (const l of [...page.navLinks, ...page.links]) {
            const next = crawlableLink(l.href, page.url, startHost);
            if (next && !seen.has(next) && !history.done.has(pageKey(next))) { seen.add(next); queue.push({ url: next, depth: depth + 1 }); }
          }
        }
      } catch (err) {
        page.error = reason(err);
      }
      if (missed.length) page.missed = missed;
      pages.push(page);
      onProgress({ stage: page.error ? 'Page failed' : 'Page done', page: page.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length) });
      await sleep(400); // be gentle with the site
    }

    onProgress({ stage: 'Checking source maps', done: pages.length, total: pages.length });
    await sleep(ON_ITS_WAY); fillIn(true); // what the browser has to say about the last requests may still be on its way
    await readPendingScripts();
    let mapsChecked = 0;
    for (const s of opts.clean ? [] : scripts.values()) {
      if (!s.sourceMapUrl || s.sourceMapUrl.startsWith('inline') || mapsChecked >= MAPS_MOST) continue;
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
        s.sourceMap = { status: 0, sources: 0, hasSourcesContent: false, error: reason(err) };
      }
    }
    scriptGaps([...scripts.values()], missedInAll);

    let fonts: NonNullable<WebsiteCapture['fonts']> = [];
    // Clean room: the site's style sheets and font files are not read or taken.
    if (!opts.clean) await inAll('fonts', async () => {
      onProgress({ stage: 'Reading fonts', done: pages.length, total: pages.length });
      const got = await takeFonts(fontsSeen, theSites(), folder, async (url, most) => (await download(url, 15000, most)).buf);
      fonts = got.fonts; if (got.lost.length) throw new Error(`Not read: ${few(got.lost)}.`);
    });

    if (savedNames.size) try { writeFileSync(join(scriptsDir, 'MANIFEST.json'), JSON.stringify({ site: startUrl, saved: new Date().toISOString(), note: 'Scripts as this capture downloaded them. Open this folder with File Lens\'s JavaScript tools (filelens_inspect_js_app, filelens_js_restore, filelens_js_locate).', scripts: [...scripts.values()].filter((s) => s.file).map((s) => ({ url: s.url, file: s.file, sha256: s.sha256, bytes: s.bytes, sourceMapUrl: s.sourceMapUrl, mapFile: s.mapFile })) }, null, 1)); } catch { /* manifest is a help */ }
    let answers: BackendAnswer[] = [];
    if (har) await inAll('network file', async () => {
      onProgress({ stage: 'Saving the network answers', done: pages.length, total: pages.length });
      const h = await har.finish(new Date().toISOString().slice(0, 10), async (u) => {
        const res = await Promise.race([ses.fetch(u, { bypassCustomProtocolHandlers: true }), sleep(15000).then(() => undefined)]); if (!res) return undefined;
        const body = Buffer.from(await res.arrayBuffer()); const headers: Record<string, string> = {}; res.headers.forEach((v, k) => { if (k !== 'content-encoding' && k !== 'content-length') headers[k] = v; });
        return { status: res.status, statusText: res.statusText, headers, mime: res.headers.get('content-type') ?? '', body };
      });
      answers = await inAll('back end', () => answersFromHar(h.har as Parameters<typeof answersFromHar>[0], startUrl)) ?? []; // without them the map is made of the requests alone
      writeFileSync(join(folder, 'network.har'), JSON.stringify(h.har));
      networkFile = { file: 'network.har', entries: h.entries, bodies: h.bodies, notSaved: h.notSaved, theirs: h.theirs, refetched: h.refetched, additionalEntries: h.har.log.entries.filter((e: { _refetched?: boolean }) => e._refetched).length };
    });
    const cookies = (await ses.cookies.get({})).map((k) => ({
      name: k.name, domain: k.domain ?? '', path: k.path ?? '/', secure: !!k.secure, httpOnly: !!k.httpOnly,
      sameSite: k.sameSite ?? 'unspecified', session: !!k.session, expires: k.expirationDate,
    }));

    const capture: WebsiteCapture = {
      clean: !!opts.clean, engine: 'chrome', skippedScanned: history.skipped || undefined, startUrl, startedAt, finishedAt: new Date().toISOString(), options: { maxPages: opts.maxPages, maxDepth: opts.maxDepth },
      pages, requests: requests.concat(pressedRequests).sort((a, b) => a._at - b._at).map(({ url, method, type, status, mimeType, bytes, failed, held, pageUrl, otherFrame }) => ({ url, method, type, status, mimeType, bytes, failed, held, pageUrl, otherFrame })),
      scripts: [...scripts.values()], cookies, folder, notVisited: queue.map((q) => q.url).slice(0, 200), fonts, network: networkFile,
    };
    // How it's put together, from the visits and each page's layout measurements.
    await inAll('summary', () => {
      const read = (f?: string) => { try { return f ? JSON.parse(readFileSync(f, 'utf8')) as LayoutSpec : undefined; } catch { return undefined; } };
      const layouts = pages.filter((p) => !p.error).map((p) => ({ desktop: read(p.screenshots.find((x) => x.view === 'desktop')?.layoutFile), phone: read(p.screenshots.find((x) => x.view === 'phone')?.layoutFile) }));
      capture.assembly = buildAssembly(capture, layouts);
      writeFileSync(join(folder, 'ASSEMBLY.md'), capture.assembly);
    });
    // The back end: servers, API calls and their answers, outside companies, AI providers and models, prices.
    await inAll('back end', () => {
      onProgress({ stage: 'Mapping the back end', done: pages.length, total: pages.length });
      const texts: Array<{ file: string; text: string }> = []; let total = 0;
      for (const s of scripts.values()) { if (!s.file || total > 120 * 1024 * 1024) continue; try { const t = readFileSync(join(folder, s.file), 'utf8'); total += t.length; texts.push({ file: s.file, text: t }); } catch { /* not saved */ } }
      capture.backend = backendMarkdown(mapBackend({ startUrl, requests: capture.requests, scripts: texts, answers }));
      writeFileSync(join(folder, 'BACKEND.md'), capture.backend);
    });
    if (missedInAll.length) capture.missed = missedInAll;
    const forDisk = { ...capture, pages: withoutPictures(capture.pages) };
    writeFileSync(join(folder, 'capture.json'), JSON.stringify(forDisk, null, 2));
    onProgress({ stage: 'Done', done: pages.length, total: pages.length });
    return capture;
  } finally {
    try { wc.debugger.detach(); } catch { /* already detached */ }
    win.destroy(); removeIfEmpty(folder);
    await ses.clearStorageData().catch(() => undefined);
  }
}

export { slug as captureSlug };
