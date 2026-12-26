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
 * Website capture with Firefox, the second engine beside the built-in Chrome one.
 *
 * File Lens drives the Firefox installed on the computer (WebDriver BiDi, through puppeteer-core) with a profile of
 * its own, so add-ons put in that profile (a VPN) are there for every scan. The window is visible: the person
 * switches the VPN on, File Lens shows the public address Firefox uses, then the scan starts. Each scan runs in its
 * own private container (cookies thrown away afterwards). Every request goes through Firefox, never straight from
 * File Lens, so nothing about the scan bypasses the VPN.
 *
 * The capture has the same shape as a Chrome capture (pages, screenshots, layout, presses, network.har, scripts,
 * fonts, cookies, ASSEMBLY.md, BACKEND.md). Chrome-only measurements (script and style coverage) are left out.
 */
import puppeteer, { type Browser, type BrowserContext, type HTTPRequest, type Page } from 'puppeteer-core';
import { nativeImage } from 'electron';
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { SWITCH } from './firefoxLauncher';
import { cleanSourcePath } from '../src/core/sourcemap';
import { pageKey } from '../src/core/scanHistory';
import { WATCH_READ_SCRIPT, WATCH_SCRIPT, type PageRuntime } from '../src/core/webRuntime';
import { buildAssembly } from '../src/core/assembly';
import { answersFromHar, backendMarkdown, mapBackend, type BackendAnswer } from '../src/core/backend';
import { HIDE_CONSENT_SCRIPT, MEASURE_SCRIPT, MOTION_SCRIPT, MOVING_ROWS_SCRIPT, SETTLE_SCRIPT, type LayoutSpec, type MotionObservation, type MovingRow } from '../src/core/layoutSpec';
import { TEXT_LINES_SCRIPT, type TextLine } from '../src/core/textLines';
import { fontFacesFromCss } from '../src/core/fonts';
import { crawlableLink, scanScriptSecrets, sourceMapComment, type CapturedPage, type CapturedRequest, type CapturedScript, type PageInteraction, type WebsiteCapture } from '../src/core/website';
import {
  applyHistory, EXTRACT, FONT_FACES_SCRIPT, PLAIN_SCRIPT, PROBE_LIST, PROBE_SNAP, STOP_SCRIPT, UNPLAIN_SCRIPT, probeClick,
  type CaptureFrame, type CaptureOptions, type CaptureProgress, type Extracted, type ProbeSnap,
} from './website';

const DESKTOP = { width: 1366, height: 900 };
const PHONE = { width: 390, height: 844 };
const MAX_SHOT_HEIGHT = 16000;
const PART_HEIGHT = 1100;
const PAGE_TIMEOUT_MS = 30000;
const PROBE_MS = 90000;
const MAX_BODY = 50 * 1024 * 1024;
const MAX_TOTAL = 300 * 1024 * 1024;
const MAX_SCRIPT_BYTES = 8 * 1024 * 1024;
const PHONE_UA = 'Mozilla/5.0 (Android 14; Mobile; rv:130.0) Gecko/130.0 Firefox/130.0';
const IP_URL = 'https://api.ipify.org?format=json';
const IP_TEXT_URL = 'https://api.ipify.org/';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T,>(p: Promise<T>, ms: number, what: string) => Promise.race([p, sleep(ms).then(() => { throw new Error(`${what} timed out after ${ms / 1000} s.`); })]);
const noHash = (u: string) => u.replace(/#.*$/, '');

/** Firefox does not name a request's kind; it is worked out the way Chrome captures write it, from the address and then the answer. */
export function guessType(url: string, navigation: boolean, mime?: string): string {
  if (navigation) return 'Document';
  const m = (mime ?? '').toLowerCase(); let path = ''; try { path = new URL(url).pathname.toLowerCase(); } catch { /* not a web address */ }
  if (/javascript|ecmascript/.test(m) || (!m && /\.[cm]?js$/.test(path))) return 'Script';
  if (m.includes('text/css') || (!m && path.endsWith('.css'))) return 'Stylesheet';
  if (m.startsWith('font/') || /font|woff/.test(m) || /\.(woff2?|ttf|otf|eot)$/.test(path)) return 'Font';
  if (m.startsWith('image/') || (!m && /\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(path))) return 'Image';
  if (m.startsWith('video/') || m.startsWith('audio/') || (!m && /\.(mp4|webm|m3u8|mp3|ogg)$/.test(path))) return 'Media';
  if (m.includes('event-stream')) return 'EventSource';
  if (m.includes('text/html') && !m.includes('json')) return 'Document';
  if (m) return 'Fetch';
  return 'Other';
}

export function firefoxPath(): string | null {
  for (const p of ['/usr/bin/firefox', '/usr/local/bin/firefox', '/snap/bin/firefox', '/opt/firefox/firefox']) if (existsSync(p)) return p;
  return null;
}

let ff: Browser | null = null;
/** True when File Lens is attached to the person's own running Firefox (never closed by File Lens). */
let attached = false;
export const FIREFOX_PORT = 9222;
let setupRunning = false;
export const firefoxOpen = () => !!ff?.connected;

/** Opens Firefox (visible, File Lens's own profile) under File Lens's control. */
export async function openFirefox(profile: string, o: { headless?: boolean } = {}): Promise<void> {
  if (ff?.connected) return;
  if (setupRunning) throw new Error('Close the Firefox set-up window first (the profile can only be open once).');
  const bin = firefoxPath(); if (!bin) throw new Error('Firefox is not installed.');
  mkdirSync(profile, { recursive: true });
  ff = await puppeteer.launch({ browser: 'firefox', executablePath: bin, headless: !!o.headless, userDataDir: profile, defaultViewport: null,
    extraPrefsFirefox: { 'browser.shell.checkDefaultBrowser': false, 'browser.aboutwelcome.enabled': false, 'extensions.autoDisableScopes': 0 } });
  attached = false;
  ff.on('disconnected', () => { ff = null; });
}

export async function closeFirefox(): Promise<void> {
  const b = ff; ff = null;
  // The person's own Firefox is only let go of, never closed.
  if (attached) { attached = false; await b?.disconnect().catch(() => undefined); } else await b?.close().catch(() => undefined);
}

/** Why File Lens could not take control of the person's Firefox. */
export type FirefoxProblem = 'no-switch' | 'busy' | 'other';
export class FirefoxConnectError extends Error {
  constructor(readonly problem: FirefoxProblem, message: string) { super(message); this.name = 'FirefoxConnectError'; }
}

/**
 * Turns a failed connection into its real reason. Firefox lets one program control it at a time, and keeps that place
 * taken when a program goes away without letting go, until Firefox is restarted.
 */
export function firefoxConnectError(err: unknown, port = FIREFOX_PORT): FirefoxConnectError {
  // ws reports a refused connection as an event with a message, not as an Error.
  const said = (err as { message?: unknown } | null | undefined)?.message;
  const text = (typeof said === 'string' && said ? said : String(err)).split('\n')[0];
  const again = `close Firefox completely and open it again from the taskbar (or start it with: firefox ${SWITCH} ${port}), then click "Use my Firefox" again.`;
  if (/maximum number of active sessions|session not created/i.test(text))
    return new FirefoxConnectError('busy', `Another program is already controlling Firefox, or one closed without letting go. Firefox allows only one at a time. Close the other program. If that does not help, ${again}`);
  if (/ECONNREFUSED|ECONNRESET|socket hang up|closed before|unexpected server response/i.test(text))
    return new FirefoxConnectError('no-switch', `Firefox is not letting File Lens control it yet. It needs its control switch, which Firefox only reads when it starts: ${again}`);
  return new FirefoxConnectError('other', `File Lens could not take control of Firefox: ${text}`);
}

/**
 * Attaches to the Firefox the person already has open (their VPN add-on switched on, their sign-ins), which must
 * have been started with its control switch: firefox --remote-debugging-port 9222 (File Lens can set up the person's Firefox launcher for this: firefoxLauncher.ts).
 */
export async function useMyFirefox(port = FIREFOX_PORT): Promise<void> {
  if (ff?.connected) return;
  try {
    ff = await puppeteer.connect({ browserWSEndpoint: `ws://127.0.0.1:${port}/session`, protocol: 'webDriverBiDi' });
  } catch (err) {
    throw firefoxConnectError(err, port);
  }
  attached = true;
  ff.on('disconnected', () => { ff = null; attached = false; });
}
export const firefoxAttached = () => attached && !!ff?.connected;

/** Plain Firefox with the same profile (not under File Lens's control), for adding the VPN add-on once. */
export function setupFirefox(profile: string): void {
  if (ff?.connected) throw new Error('Firefox is open for scanning. Click "Close Firefox" first.');
  const bin = firefoxPath(); if (!bin) throw new Error('Firefox is not installed.');
  mkdirSync(profile, { recursive: true });
  setupRunning = true;
  const p = spawn(bin, ['--no-remote', '--profile', profile, 'https://addons.mozilla.org/firefox/search/?q=vpn'], { detached: true, stdio: 'ignore' });
  p.on('exit', () => { setupRunning = false; }); p.on('error', () => { setupRunning = false; });
  p.unref();
}

async function ipThrough(page: Page): Promise<string | undefined> {
  // Plain-text answer: Firefox shows JSON answers in its own viewer, which is not the raw text.
  try { await within(page.goto(IP_TEXT_URL, { waitUntil: 'load' }), 20000, 'Checking the address'); const t = (await page.evaluate('document.body.innerText') as string).trim(); return /^[0-9a-f.:]{3,45}$/i.test(t) ? t : undefined; } catch { return undefined; }
}

/** The public address Firefox's scans use, and the computer's own address without the VPN (to compare). */
export async function firefoxAddress(): Promise<{ firefox: string; direct?: string }> {
  if (!ff?.connected) throw new Error('Firefox is not open.');
  const ctx = await ff.createBrowserContext(); const page = await ctx.newPage();
  try {
    const firefox = await ipThrough(page);
    if (!firefox) throw new Error('Firefox could not reach the address check. Is the VPN connected?');
    let direct: string | undefined; try { const r = await fetch(IP_URL, { signal: AbortSignal.timeout(10000) }); direct = ((await r.json()) as { ip?: string }).ip; } catch { /* not shown */ }
    return { firefox, direct };
  } finally { await ctx.close().catch(() => undefined); }
}

type Rec = { req: HTTPRequest; post?: Promise<string | undefined>; r: CapturedRequest & { _headers?: Record<string, string> }; wall: number; started: number; done?: number; res?: { status: number; statusText: string; headers: Record<string, string>; remote?: string }; body?: Promise<Buffer | undefined> };

function slugName(u: string) { try { const x = new URL(u); const p = cleanSourcePath(`${x.hostname}${x.pathname}`); return /\.[cm]?js$/i.test(p) ? p : `${p}.js`; } catch { return 'script.js'; } }

export async function captureWebsiteFirefox(opts: CaptureOptions, onProgress: (p: CaptureProgress) => void, onFrame?: (f: CaptureFrame) => void): Promise<WebsiteCapture> {
  if (!ff?.connected) throw new Error('Firefox is not open. Click "Open Firefox", switch the VPN on, then start.');
  const startUrl = new URL(opts.url).toString();
  const startHost = new URL(startUrl).hostname;
  const startedAt = new Date().toISOString();
  const folder = join(opts.outRoot, `${startHost}-${startedAt.replace(/[:.]/g, '-')}-firefox`);
  mkdirSync(folder, { recursive: true });

  // Signed in: Firefox's own window (its sign-ins); otherwise a private container emptied afterwards.
  const ctx: BrowserContext = opts.signedIn ? ff.defaultBrowserContext() : await ff.createBrowserContext();
  const page = await ctx.newPage();
  let helper: Page | null = null;
  // Downloads a file again through Firefox (so it goes through the VPN too), in a second tab of the same container.
  const viaFirefox = async (url: string): Promise<{ status: number; statusText: string; headers: Record<string, string>; body: Buffer } | undefined> => {
    try {
      helper ??= await ctx.newPage();
      const res = await within(helper.goto(url, { waitUntil: 'load' }), 20000, 'Download');
      if (!res) return undefined;
      return { status: res.status(), statusText: res.statusText(), headers: res.headers(), body: Buffer.from(await res.buffer()) };
    } catch { return undefined; }
  };

  let currentPage = startUrl;
  let total = () => 1;
  const recs: Rec[] = []; const byReq = new Map<HTTPRequest, Rec>(); const requests: CapturedRequest[] = [];
  const docHeaders = new Map<string, { status: number; headers: Record<string, string> }>();
  const scriptUrls: string[] = [];
  let planned = 0; let lastActivity = Date.now();
  let probing: { to?: string; newWindow?: string } | null = null;

  try {
    await page.setViewport(DESKTOP);
    onProgress({ stage: 'Checking the address the scan uses', done: 0, total: 1 });
    const publicIp = await ipThrough(page);

    page.on('request', (req) => {
      lastActivity = Date.now(); const url = req.url(); if (!/^https?:/i.test(url)) return;
      const r = { url, method: req.method(), type: guessType(url, req.isNavigationRequest() && req.frame() === page.mainFrame()), pageUrl: currentPage };
      const rec: Rec = { req, r, wall: Date.now() / 1000, started: Date.now(), post: req.hasPostData() ? req.fetchPostData().catch(() => undefined) : undefined }; byReq.set(req, rec); recs.push(rec); requests.push(r);
    });
    page.on('response', (res) => {
      lastActivity = Date.now(); const rec = byReq.get(res.request()); if (!rec) return;
      const headers: Record<string, string> = {}; for (const [k, v] of Object.entries(res.headers())) headers[k.toLowerCase()] = String(v);
      rec.res = { status: res.status(), statusText: res.statusText(), headers, remote: res.remoteAddress()?.ip };
      rec.r.status = res.status(); rec.r.mimeType = headers['content-type']?.split(';')[0].trim(); rec.r._headers = headers;
      if (rec.r.type !== 'Document' || rec.req.frame() !== page.mainFrame()) rec.r.type = guessType(rec.r.url, rec.r.type === 'Document' && rec.req.frame() === page.mainFrame(), rec.r.mimeType);
      if (rec.r.type === 'Document') docHeaders.set(res.url(), { status: res.status(), headers });
      if (rec.r.type === 'Script') scriptUrls.push(res.url());
      const len = Number(headers['content-length'] ?? 0);
      if (!opts.clean || rec.r.type === 'Script') {
        if (len > MAX_BODY || (planned += len) > MAX_TOTAL) return;
        if (res.status() >= 300 && res.status() < 400) return;
        // Read at once: Firefox drops a page's answers when it moves on.
        rec.body = res.buffer().then((b) => Buffer.from(b)).catch(() => undefined);
      }
    });
    page.on('requestfinished', (req) => { lastActivity = Date.now(); const rec = byReq.get(req); if (rec) { rec.done = Date.now(); const n = Number(rec.res?.headers['content-length'] ?? NaN); if (Number.isFinite(n)) rec.r.bytes = n; } });
    page.on('requestfailed', (req) => { lastActivity = Date.now(); const rec = byReq.get(req); if (rec) { rec.done = Date.now(); rec.r.failed = req.failure()?.errorText ?? 'failed'; } });
    // New windows opened while pressing controls are written down and closed.
    ctx.on('targetcreated', (t) => { if (probing && t.type() === 'page') { probing.newWindow = t.url(); void t.page().then((p) => p?.close()).catch(() => undefined); } });
    if (!opts.clean) { try { await page.evaluateOnNewDocument(WATCH_SCRIPT); } catch { /* recorded without it */ } }

    const js = <T,>(code: string, ms = 15000) => within(page.evaluate(code) as Promise<T>, ms, 'Reading the page');
    const settle = async () => { const until = Date.now() + 8000; while (Date.now() < until && Date.now() - lastActivity < 1200) await sleep(250); };
    const load = (url: string) => within(page.goto(url, { waitUntil: 'load' }), PAGE_TIMEOUT_MS, 'Loading the page');

    const scriptsDir = join(folder, 'scripts'); const savedNames = new Set<string>();
    const saveText = (rel: string, text: string) => { let r = rel, k = 1; while (savedNames.has(r)) r = rel.replace(/(\.[^./]+)?$/, (e) => `~${++k}${e}`); savedNames.add(r); const f = join(scriptsDir, r); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); return `scripts/${r}`; };
    const scripts = new Map<string, CapturedScript>();
    let scriptsRead = 0;
    const bodyOf = async (url: string) => { for (let i = recs.length - 1; i >= 0; i--) if (recs[i].r.url === url && recs[i].body) { const b = await recs[i].body; if (b) return b; } return undefined; };
    async function readPendingScripts() {
      if (opts.clean) return;
      for (; scriptsRead < scriptUrls.length; scriptsRead++) {
        const url = scriptUrls[scriptsRead]; if (scripts.has(url)) continue;
        const entry: CapturedScript = { url, bytes: 0, secrets: [] };
        try {
          const buf = (await bodyOf(url)) ?? (await viaFirefox(url))?.body;
          if (!buf) throw new Error('no body'); if (buf.length > MAX_SCRIPT_BYTES) throw new Error('too large');
          const text = buf.toString('utf-8');
          entry.bytes = text.length; entry.secrets = scanScriptSecrets(text); entry.sha256 = createHash('sha256').update(buf).digest('hex');
          try { entry.file = saveText(slugName(url), text); } catch { /* not saved */ }
          const h = recs.find((x) => x.r.url === url)?.res?.headers ?? {};
          const mapRef = h['sourcemap'] ?? h['x-sourcemap'] ?? sourceMapComment(text);
          if (mapRef && !mapRef.startsWith('data:')) entry.sourceMapUrl = new URL(mapRef, url).toString(); else if (mapRef) entry.sourceMapUrl = 'inline data: URL';
        } catch { /* body not available */ }
        scripts.set(url, entry);
      }
    }

    async function shoot(view: 'desktop' | 'phone', index: number, scrollHeight: number, watchedRows?: MovingRow[] | null): Promise<CapturedPage['screenshots'][number]> {
      const size = view === 'desktop' ? DESKTOP : PHONE;
      try { const n = await js<number>(HIDE_CONSENT_SCRIPT); if (n) { await sleep(300); scrollHeight = Math.max(scrollHeight, await js<number>('Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)')); } } catch { /* page did not allow it */ }
      let motion: MotionObservation[] | undefined; try { motion = await js<MotionObservation[]>(MOTION_SCRIPT); } catch { /* not read */ }
      let movingRows: MovingRow[] | undefined = watchedRows ?? undefined;
      if (watchedRows === undefined) { try { movingRows = await js<MovingRow[]>(MOVING_ROWS_SCRIPT, 40000); } catch { /* not watched */ } }
      try { if (await js<number>(SETTLE_SCRIPT)) await sleep(100); } catch { /* page did not allow it */ }
      try { await js(STOP_SCRIPT); await sleep(400); } catch { /* page did not allow it */ }
      const height = Math.max(size.height, Math.min(scrollHeight || size.height, MAX_SHOT_HEIGHT));
      const png = Buffer.from(await within(page.screenshot({ type: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height } }), 60000, 'Picture'));
      const file = join(folder, `page-${String(index + 1).padStart(2, '0')}-${view}.png`);
      writeFileSync(file, png);
      const parts: string[] = [];
      try {
        const img = nativeImage.createFromBuffer(png); const { width: iw, height: ih } = img.getSize();
        if (onFrame) { const small = img.crop({ x: 0, y: 0, width: iw, height: Math.min(ih, view === 'phone' ? 844 : 900) }).resize({ width: view === 'phone' ? 260 : 640 }); onFrame({ page: currentPage, view, data: `data:image/jpeg;base64,${small.toJPEG(60).toString('base64')}` }); }
        for (let y = 0, k = 1; y < ih && k <= 20; y += PART_HEIGHT, k++) { const part = file.replace(/\.png$/, `.part-${k}.png`); writeFileSync(part, img.crop({ x: 0, y, width: iw, height: Math.min(PART_HEIGHT, ih - y) }).toPNG()); parts.push(part); }
      } catch { /* sections are a convenience */ }
      let spec: LayoutSpec | undefined; let layoutFile: string | undefined; let plainFile: string | undefined;
      try {
        spec = await js<LayoutSpec>(MEASURE_SCRIPT);
        if (motion?.length) spec.motion = motion; if (movingRows?.length) spec.movingRows = movingRows;
        try { spec.textLines = await js<TextLine[]>(TEXT_LINES_SCRIPT); } catch { /* lines not measured */ }
      } catch { /* layout not measured */ }
      try {
        await js(PLAIN_SCRIPT); await sleep(500);
        const full = Math.min(MAX_SHOT_HEIGHT, await js<number>('Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)'));
        const plain = await within(page.screenshot({ type: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: Math.max(size.height, full) } }), 60000, 'Picture');
        plainFile = file.replace(/\.png$/, '.plain.png'); writeFileSync(plainFile, Buffer.from(plain));
        await js(UNPLAIN_SCRIPT);
      } catch { /* no plain picture */ }
      if (spec) { layoutFile = file.replace(/\.png$/, '.layout.json'); writeFileSync(layoutFile, JSON.stringify(spec)); }
      return { view, width: size.width, height, file, layoutFile, plainFile, parts, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
    }

    async function probeInteractions(pageUrl: string, progress: (label: string) => void): Promise<PageInteraction[]> {
      const out: PageInteraction[] = []; const until = Date.now() + PROBE_MS;
      const putBack = async () => { try { await load(pageUrl); } catch { /* reported next */ } await settle(); await js(PROBE_LIST); };
      const items = await js<Array<{ i: number; label: string; kind: string }>>(PROBE_LIST);
      for (const item of items) {
        if (Date.now() > until) break;
        progress(item.label);
        try {
          const before = await js<ProbeSnap>(PROBE_SNAP);
          probing = {};
          if (!await js<boolean>(probeClick(item.i), 8000)) { probing = null; continue; }
          await sleep(800);
          const seen = probing as { to?: string; newWindow?: string }; probing = null;
          let after: ProbeSnap | null = null; try { after = await js<ProbeSnap>(PROBE_SNAP, 8000); } catch { /* page was replacing itself */ }
          const now = page.url();
          try { if (new URL(now).hostname !== startHost) seen.to = now; } catch { /* not a web address */ }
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
          if (result !== 'nothing seen' && result !== 'scrolled' && result !== 'new window') await putBack();
        } catch { probing = null; try { await putBack(); } catch { break; } }
      }
      return out;
    }

    const pages: CapturedPage[] = [];
    const fontFaces: Array<{ family: string; weight: string; style: string; urls: string[] }> = [];
    const fontFiles = new Set<string>(), fontSheets = new Set<string>(), fontsUsed = new Set<string>();
    const listed = opts.urls?.length ? [...new Set(opts.urls)] : undefined;
    if (listed) opts = { ...opts, maxPages: listed.length };
    const queue: Array<{ url: string; depth: number }> = listed ? listed.map((u) => ({ url: u, depth: opts.maxDepth })) : [{ url: startUrl, depth: 0 }];
    const seen = new Set<string>(listed ?? [startUrl]);
    const history = applyHistory(opts, startUrl, startHost, queue, seen);
    total = () => Math.min(opts.maxPages, pages.length + queue.length + 1);

    while (queue.length && pages.length < opts.maxPages) {
      const { url, depth } = queue.shift()!;
      currentPage = url;
      onProgress({ stage: 'Loading', page: url, done: pages.length, total: total() });
      const pg: CapturedPage = { url, requestedUrl: url, depth, title: '', headings: [], navLinks: [], links: [], forms: [], buttons: [], images: 0, imagesWithoutAlt: 0, text: '', colours: {}, fonts: {}, inlineScripts: 0, inlineScriptBytes: 0, headers: {}, screenshots: [] };
      try {
        await page.setViewport(DESKTOP); try { await page.setUserAgent(await ff.userAgent()); } catch { /* Firefox's own */ }
        await load(url); await settle();
        pg.url = page.url(); currentPage = pg.url;
        const doc = docHeaders.get(pg.url) ?? docHeaders.get(url); pg.status = doc?.status; pg.headers = doc?.headers ?? {};
        onProgress({ stage: 'Reading the page', page: pg.url, done: pages.length, total: total() });
        const { inlineScriptText, scrollHeight, ...rest } = await js<Extracted>(EXTRACT, 20000);
        Object.assign(pg, rest);
        if (inlineScriptText && !opts.clean) {
          let file: string | undefined; try { file = saveText(`inline/page-${String(pages.length + 1).padStart(2, '0')}.js`, inlineScriptText); } catch { /* not saved */ }
          scripts.set(`${pg.url}#inline`, { url: `${pg.url} (inline scripts)`, bytes: inlineScriptText.length, secrets: scanScriptSecrets(inlineScriptText), file, sha256: createHash('sha256').update(inlineScriptText).digest('hex') });
        }
        await readPendingScripts();
        if (!opts.clean) { try { const rt = await js<PageRuntime>(WATCH_READ_SCRIPT, 10000); if (rt) pg.runtime = rt; } catch { /* not recorded */ } }
        onProgress({ stage: 'Picture: desktop', page: pg.url, done: pages.length, total: total() });
        pg.screenshots.push(await shoot('desktop', pages.length, scrollHeight));
        onProgress({ stage: 'Picture: phone', page: pg.url, done: pages.length, total: total() });
        try { await page.setViewport({ ...PHONE, isMobile: true, hasTouch: true }); } catch { await page.setViewport(PHONE); }
        try { await page.setUserAgent(PHONE_UA); await load(pg.url); await settle(); } catch { /* phone size only */ }
        await sleep(800);
        const phoneHeight = await js<number>('Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)');
        pg.screenshots.push(await shoot('phone', pages.length, phoneHeight));
        if (!opts.clean) try {
          const f = await js<{ faces: Array<{ family: string; weight: string; style: string; src: string; base: string }>; files: string[]; sheets: string[]; used: string[] }>(FONT_FACES_SCRIPT);
          for (const x of f.faces) fontFaces.push(...fontFacesFromCss(`@font-face{font-family:${x.family};font-weight:${x.weight};font-style:${x.style};src:${x.src}}`, x.base));
          f.files.forEach((u) => fontFiles.add(u)); f.sheets.forEach((u) => fontSheets.add(u)); f.used.forEach((u) => fontsUsed.add(u));
        } catch { /* page did not allow it */ }
        try {
          await page.setViewport(DESKTOP); try { await page.setUserAgent(await ff.userAgent()); } catch { /* Firefox's own */ }
          await load(pg.url); await settle();
          pg.interactions = await probeInteractions(pg.url, (label) => onProgress({ stage: `Pressing: ${label}`, page: pg.url, done: pages.length, total: total() }));
        } catch { /* the page did not allow it */ }
        if (depth < opts.maxDepth) for (const l of [...pg.navLinks, ...pg.links]) { const next = crawlableLink(l.href, pg.url, startHost); if (next && !seen.has(next) && !history.done.has(pageKey(next))) { seen.add(next); queue.push({ url: next, depth: depth + 1 }); } }
      } catch (err) { pg.error = err instanceof Error ? err.message : String(err); }
      pages.push(pg);
      onProgress({ stage: pg.error ? 'Page failed' : 'Page done', page: pg.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length) });
      await sleep(400);
    }

    onProgress({ stage: 'Checking source maps', done: pages.length, total: pages.length });
    await readPendingScripts();
    let mapsChecked = 0;
    for (const s of opts.clean ? [] : scripts.values()) {
      if (!s.sourceMapUrl || s.sourceMapUrl.startsWith('inline') || mapsChecked >= 40) continue;
      mapsChecked++;
      const got = await viaFirefox(s.sourceMapUrl);
      if (!got) { s.sourceMap = { status: 0, sources: 0, hasSourcesContent: false, error: 'not reachable' }; continue; }
      const text = got.status < 400 ? got.body.toString('utf-8') : ''; let sources = 0; let hasSourcesContent = false;
      try { const j = JSON.parse(text); sources = Array.isArray(j.sources) ? j.sources.length : 0; hasSourcesContent = Array.isArray(j.sourcesContent) && j.sourcesContent.some((x: unknown) => typeof x === 'string' && x.length > 0); } catch { /* not JSON */ }
      s.sourceMap = { status: got.status, sources, hasSourcesContent };
      if (sources && s.file && text.length < MAX_BODY) try { s.mapFile = saveText(`${s.file.slice('scripts/'.length)}.map`, text); } catch { /* not saved */ }
    }

    const fonts: NonNullable<WebsiteCapture['fonts']> = [];
    if (!opts.clean) try {
      onProgress({ stage: 'Reading fonts', done: pages.length, total: pages.length });
      const faces = [...fontFaces];
      for (const sheet of [...new Set([...fontSheets, ...requests.filter((r) => r.type === 'Stylesheet' && !r.failed).map((r) => r.url)])].slice(0, 30)) {
        const b = (await bodyOf(sheet)) ?? (await viaFirefox(sheet))?.body; if (b) faces.push(...fontFacesFromCss(b.toString('utf-8'), sheet));
      }
      const loaded = new Set([...fontFiles, ...requests.filter((r) => r.type === 'Font' && !r.failed).map((r) => r.url)]);
      for (const f of faces) { if (!f.urls.length || f.urls.some((u) => loaded.has(u))) continue; if ([...fontsUsed].some((u) => u.toLowerCase() === f.family.toLowerCase())) loaded.add(f.urls.find((u) => /woff2/i.test(u)) ?? f.urls[0]); }
      const fontDir = join(folder, 'fonts'); let n = 0;
      for (const url of loaded) {
        if (n >= 40) break;
        const face = faces.find((f) => f.urls.includes(url));
        const buf = (await bodyOf(url)) ?? (await viaFirefox(url))?.body; if (!buf || buf.length > 5 * 1024 * 1024) continue;
        mkdirSync(fontDir, { recursive: true });
        const ext = (/\.(woff2|woff|ttf|otf)(?:$|\?)/i.exec(url)?.[1] ?? 'woff2').toLowerCase();
        const fam = (face?.family ?? 'font').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'font';
        const file = join(fontDir, `${fam}-${face?.weight ?? '400'}-${face?.style ?? 'normal'}-${++n}.${ext}`.replace(/\s+/g, '_'));
        writeFileSync(file, buf);
        fonts.push({ family: face?.family ?? '(unknown family)', weight: face?.weight ?? '400', style: face?.style ?? 'normal', url, file });
      }
    } catch { /* fonts are a help */ }

    if (savedNames.size) try { writeFileSync(join(scriptsDir, 'MANIFEST.json'), JSON.stringify({ site: startUrl, engine: 'firefox', saved: new Date().toISOString(), scripts: [...scripts.values()].filter((s) => s.file).map((s) => ({ url: s.url, file: s.file, sha256: s.sha256, bytes: s.bytes, sourceMapUrl: s.sourceMapUrl, mapFile: s.mapFile })) }, null, 1)); } catch { /* a help */ }

    // network.har from what Firefox reported, with the answers it kept.
    let networkFile: WebsiteCapture['network']; let answers: BackendAnswer[] = [];
    if (!opts.clean) try {
      onProgress({ stage: 'Saving the network answers', done: pages.length, total: pages.length });
      const har = await harFrom(recs, startedAt.slice(0, 10), !!opts.signedIn);
      try { answers = answersFromHar(har.har as Parameters<typeof answersFromHar>[0], startUrl); } catch { /* map made without answers */ }
      writeFileSync(join(folder, 'network.har'), JSON.stringify(har.har));
      networkFile = { file: 'network.har', entries: har.entries, bodies: har.bodies, notSaved: har.notSaved, refetched: 0 };
    } catch { /* the rest is still useful */ }

    let cookies: WebsiteCapture['cookies'] = [];
    try {
      const raw = await (ctx as unknown as { cookies?: () => Promise<Array<Record<string, unknown>>> }).cookies?.() ?? await page.cookies();
      cookies = (raw as Array<{ name: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; sameSite?: string; session?: boolean; expires?: number }>).map((k) => ({
        name: k.name, domain: k.domain ?? '', path: k.path ?? '/', secure: !!k.secure, httpOnly: !!k.httpOnly, sameSite: k.sameSite ?? 'unspecified', session: !!k.session || !k.expires || k.expires < 0, expires: k.expires && k.expires > 0 ? k.expires : undefined,
      }));
    } catch { /* cookies not read */ }

    const capture: WebsiteCapture = {
      engine: 'firefox', skippedScanned: history.skipped || undefined, publicIp, signedIn: !!opts.signedIn, startUrl, startedAt, finishedAt: new Date().toISOString(), options: { maxPages: opts.maxPages, maxDepth: opts.maxDepth },
      pages, requests: requests.map(({ url, method, type, status, mimeType, bytes, failed, pageUrl }) => ({ url, method, type, status, mimeType, bytes, failed, pageUrl })),
      scripts: [...scripts.values()], cookies, folder, notVisited: queue.map((q) => q.url).slice(0, 200), fonts, network: networkFile,
    };
    try {
      const read = (f?: string) => { try { return f ? JSON.parse(readFileSync(f, 'utf8')) as LayoutSpec : undefined; } catch { return undefined; } };
      const layouts = pages.filter((p) => !p.error).map((p) => ({ desktop: read(p.screenshots.find((x) => x.view === 'desktop')?.layoutFile), phone: read(p.screenshots.find((x) => x.view === 'phone')?.layoutFile) }));
      capture.assembly = buildAssembly(capture, layouts);
      writeFileSync(join(folder, 'ASSEMBLY.md'), capture.assembly);
    } catch { /* still useful */ }
    try {
      onProgress({ stage: 'Mapping the back end', done: pages.length, total: pages.length });
      const texts: Array<{ file: string; text: string }> = []; let t = 0;
      for (const s of scripts.values()) { if (!s.file || t > 120 * 1024 * 1024) continue; try { const x = readFileSync(join(folder, s.file), 'utf8'); t += x.length; texts.push({ file: s.file, text: x }); } catch { /* not saved */ } }
      capture.backend = backendMarkdown(mapBackend({ startUrl, requests: capture.requests, scripts: texts, answers }));
      writeFileSync(join(folder, 'BACKEND.md'), capture.backend);
    } catch { /* still useful */ }
    const forDisk = { ...capture, pages: capture.pages.map((p) => ({ ...p, screenshots: p.screenshots.map(({ dataUrl: _d, ...rest }) => { void _d; return rest; }) })) };
    writeFileSync(join(folder, 'capture.json'), JSON.stringify(forDisk, null, 2));
    onProgress({ stage: 'Done', done: pages.length, total: pages.length });
    return capture;
  } finally {
    if (opts.signedIn) { await page.close().catch(() => undefined); await (helper as Page | null)?.close().catch(() => undefined); }
    else await ctx.close().catch(() => undefined);
  }
}

/** Headers that carry a sign-in. */
export const SIGN_IN_HEADER = /^(cookie|set-cookie|authorization|proxy-authorization|x-csrf-token|x-xsrf-token|x-auth-token|x-api-key)$/i;
const harHeaders = (h: Record<string, string> | undefined, blank = false) => Object.entries(h ?? {}).flatMap(([name, v]) => String(v).split('\n').map((value) => ({ name, value: blank && SIGN_IN_HEADER.test(name) ? '(sign-in blanked by File Lens)' : value })));
const harQuery = (url: string) => { try { return [...new URL(url).searchParams].map(([name, value]) => ({ name, value })); } catch { return []; } };

/** A HAR 1.2 log from the recorded requests (exported for tests). */
export async function harFrom(recs: Array<Pick<Rec, 'r' | 'wall' | 'started' | 'done' | 'res' | 'body' | 'post'> & { req: { headers(): Record<string, string> } }>, creator: string, blankSignIn = false) {
  let bodies = 0, notSaved = 0, totalBytes = 0;
  const entries = [];
  for (const x of recs) {
    const b = x.body ? await x.body : undefined; let content: Record<string, unknown> = { size: 0, mimeType: x.r.mimeType ?? '' };
    if (b) { totalBytes += b.length; if (totalBytes <= MAX_TOTAL) { content = { size: b.length, mimeType: x.r.mimeType ?? '', text: b.toString('base64'), encoding: 'base64' }; bodies++; } else { notSaved++; content.comment = 'not saved: the capture reached its size limit'; } }
    else if (x.res && !x.r.failed) content.comment = 'Firefox did not keep this body';
    const reqHeaders = x.req.headers(); const post = x.post ? await x.post : undefined; const ms = x.done && x.res ? Math.max(0, x.done - x.started) : -1;
    entries.push({
      startedDateTime: new Date(x.wall * 1000).toISOString(), time: ms,
      request: { method: x.r.method, url: x.r.url, httpVersion: 'HTTP/1.1', headers: harHeaders(reqHeaders, blankSignIn), queryString: harQuery(x.r.url), cookies: [], headersSize: -1, bodySize: post ? post.length : 0, ...(post !== undefined ? { postData: { mimeType: String(reqHeaders['content-type'] ?? ''), text: post } } : {}) },
      response: { status: x.res?.status ?? 0, statusText: x.res?.statusText ?? '', httpVersion: 'HTTP/1.1', headers: harHeaders(x.res?.headers, blankSignIn), cookies: [], redirectURL: x.res?.headers.location ?? '', headersSize: -1, bodySize: b ? b.length : -1, content },
      cache: {}, timings: { send: 0, wait: ms, receive: 0 }, serverIPAddress: x.res?.remote, _resourceType: x.r.type.toLowerCase(), ...(x.r.failed ? { _error: x.r.failed } : {}),
    });
  }
  entries.sort((a, b) => a.startedDateTime.localeCompare(b.startedDateTime));
  return { har: { log: { version: '1.2', creator: { name: 'File Lens website capture (Firefox)', version: creator }, pages: [], entries } }, entries: entries.length, bodies, notSaved };
}
