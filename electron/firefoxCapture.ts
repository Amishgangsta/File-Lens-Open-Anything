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
import puppeteer, { type Browser, type BrowserContext, type Frame as PageFrame, type HTTPRequest, type Page } from 'puppeteer-core';
import { nativeImage } from 'electron';
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { SWITCH } from './firefoxLauncher';
import { cleanSourcePath } from '../src/core/sourcemap';
import { pageKey } from '../src/core/scanHistory';
import { wasRecorded, WATCH_READ_SCRIPT, WATCH_SCRIPT, type PageRuntime } from '../src/core/webRuntime';
import { buildAssembly } from '../src/core/assembly';
import { answersFromHar, backendMarkdown, mapBackend, type BackendAnswer } from '../src/core/backend';
import { HIDE_CONSENT_SCRIPT, MEASURE_SCRIPT, MOTION_SCRIPT, MOVING_ROWS_SCRIPT, SETTLE_SCRIPT, type LayoutSpec, type MotionObservation, type MovingRow } from '../src/core/layoutSpec';
import { TEXT_LINES_SCRIPT, type TextLine } from '../src/core/textLines';
import { fontFacesFromCss } from '../src/core/fonts';
import { THEIRS, askedByTheSite, crawlableLink, reason, scanScriptSecrets, sourceMapComment, stepsInto, withoutPictures, type CapturedPage, type CapturedRequest, type CapturedScript, type MissedStep, type WebsiteCapture } from '../src/core/website';
import { HELD } from './harRecorder';
import { heldBack, isolatedPress, type PressedPage, type Press } from './pressControls';
import {
  applyHistory, extractScript, few, FONT_FACES_SCRIPT, FULL_HEIGHT, MAPS_MOST, noFontsYet, notMeasured, PLAIN_SCRIPT, STOP_SCRIPT, takeFonts, UNPLAIN_SCRIPT,
  type CaptureFrame, type CaptureOptions, type CaptureProgress, type Extracted,
  removeIfEmpty, scanFolder, scriptGaps, TABLET,
} from './website';
import { insideOtherSite, siteAt, type Frame } from './requestList';

const DESKTOP = { width: 1366, height: 900 };
const PHONE = { width: 390, height: 844 };
const MAX_SHOT_HEIGHT = 16000;
const PART_HEIGHT = 1100;
const PAGE_TIMEOUT_MS = 30000;
const MAX_BODY = 50 * 1024 * 1024;
const MAX_TOTAL = 300 * 1024 * 1024;
const MAX_SCRIPT_BYTES = 8 * 1024 * 1024;
const PHONE_UA = 'Mozilla/5.0 (Android 14; Mobile; rv:130.0) Gecko/130.0 Firefox/130.0';
const IP_URL = 'https://api.ipify.org?format=json';
const IP_TEXT_URL = 'https://api.ipify.org/';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T,>(p: Promise<T>, ms: number, what: string) => Promise.race([p, sleep(ms).then(() => { throw new Error(`${what} timed out after ${ms / 1000} s.`); })]);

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

type Rec = { req: HTTPRequest; /** Is it a request of the site itself? */ own: Promise<boolean>; post?: Promise<string | undefined>; r: CapturedRequest & { _headers?: Record<string, string> }; wall: number; started: number; done?: number; res?: { status: number; statusText: string; headers: Record<string, string>; remote?: string }; body?: Promise<Buffer | undefined>; /** Loaded again while controls were pressed. */ again?: boolean; /** The page of a frame that comes from another site: who asked may be the site, the answer is that site's. */ asked?: boolean };

/**
 * Tells of each request whether it was asked for inside a frame of another site. Firefox names what is in a frame only when it has loaded, so until then
 * the address counts that its document was asked for by. What is sent on to another address is still asked for by whoever asked first.
 */
export function askedInOtherSite<F extends { url(): string; parentFrame(): F | null }>() {
  type Whose = { theirs: boolean; /** The frame that asked, and what was in it then. */ asker: F | null; document: object };
  const documents = new WeakMap<F, { url?: string }>(), known = new WeakMap<object, Whose>(), at = (f: F) => documents.get(f)?.url ?? f.url();
  const asFrame = (f: F | null): Frame | null => f && { url: at(f), parent: asFrame(f.parentFrame()) };
  return (req: { url(): string; isNavigationRequest(): boolean; frame(): F | null; redirectChain(): object[] }, held = false): Whose => {
    const first = req.redirectChain()[0], frame = req.frame(), document = req.isNavigationRequest(); let whose = first && known.get(first);
    if (!whose) {
      const asker = frame && document && /^(about:|$)/.test(at(frame)) ? frame.parentFrame() ?? frame : frame; if (asker && !documents.has(asker)) documents.set(asker, {});
      whose = { theirs: insideOtherSite(asFrame(frame), document), asker, document: asker ? documents.get(asker)! : {} };
    }
    known.set(req, whose); if (frame && !held && document) documents.set(frame, { url: req.url() }); // one that was held back changes nothing
    return whose;
  };
}
/** Firefox does not tell that a frame is in a sandbox, where it belongs to no site. Only the frame itself knows, so what is in it is asked for its origin, once. */
export function originOfDocument<F>(ask: (frame: F) => Promise<unknown>) {
  const answers = new WeakMap<object, Promise<string | undefined>>();
  return (frame: F, document: object): Promise<string | undefined> => { let a = answers.get(document); if (!a) answers.set(document, a = ask(frame).then((o) => (o === undefined ? undefined : String(o)), () => undefined)); return a; };
}

function slugName(u: string) { try { const x = new URL(u); const p = cleanSourcePath(`${x.hostname}${x.pathname}`); return /\.[cm]?js$/i.test(p) ? p : `${p}.js`; } catch { return 'script.js'; } }

export async function captureWebsiteFirefox(opts: CaptureOptions, onProgress: (p: CaptureProgress) => void, onFrame?: (f: CaptureFrame) => void): Promise<WebsiteCapture> {
  if (!ff?.connected) throw new Error('Firefox is not open. Click "Open Firefox", switch the VPN on, then start.');
  const browser = ff, startUrl = new URL(opts.url).toString();
  const startHost = new URL(startUrl).hostname;
  // Which pages, before anything is made: a scan with nothing left to do stops here, without a tab or a folder.
  const listed = opts.urls?.length ? [...new Set(opts.urls)] : undefined;
  if (listed) opts = { ...opts, maxPages: listed.length };
  const queue: Array<{ url: string; depth: number }> = listed ? listed.map((u) => ({ url: u, depth: opts.maxDepth })) : [{ url: startUrl, depth: 0 }];
  const seen = new Set<string>(listed ?? [startUrl]);
  const history = applyHistory(opts, startUrl, startHost, queue, seen);
  const startedAt = new Date().toISOString();

  // Signed in: Firefox's own window (its sign-ins); otherwise a private container emptied afterwards.
  const ctx: BrowserContext = opts.signedIn ? ff.defaultBrowserContext() : await ff.createBrowserContext();
  const page = await ctx.newPage().catch(async (e: unknown) => { if (!opts.signedIn) await ctx.close().catch(() => undefined); throw e; });
  let helper: Page | null = null;
  // Downloads a file again through Firefox (so it goes through the VPN too), in a second tab of the same container.
  const viaFirefox = async (url: string): Promise<{ status: number; body: Buffer }> => {
    helper ??= await ctx.newPage();
    const res = await within(helper.goto(url, { waitUntil: 'load' }), 20000, 'The download');
    if (!res) throw new Error('Firefox got no answer');
    return { status: res.status(), body: Buffer.from(await res.buffer()) };
  };

  let currentPage = startUrl;
  let total = () => 1;
  const recs: Rec[] = []; const byReq = new Map<HTTPRequest, Rec>(); const requests: CapturedRequest[] = [], scanRequests: CapturedRequest[] = [];
  const docHeaders = new Map<string, { status: number; headers: Record<string, string> }>();
  let planned = 0;
  // Pressing loads one page over and over. A file that was read already is not read again then, or one page could use up the room for all the others.
  const read = new Set<string>();
  let folder = '';

  try {
    folder = scanFolder(opts.outRoot, `${startHost}-${startedAt.replace(/[:.]/g, '-')}-firefox`);
    await page.setViewport(DESKTOP);
    onProgress({ stage: 'Checking the address the scan uses', done: 0, total: 1 });
    const publicIp = await ipThrough(page);

    function observe(page: Page, pressing: boolean) {
      let probing: Press | null = null, holding = false, lastActivity = Date.now(), generation = 0;
      const changed = () => { generation++; };
      page.on('frameattached', changed); page.on('framedetached', changed); page.on('framenavigated', changed);
      const whose = askedInOtherSite<PageFrame>(), originOf = originOfDocument<PageFrame>((f) => within(f.evaluate('self.origin'), 5000, 'Asking a frame'));
      page.on('request', (req) => {
        // Only the disposable tab intercepts requests. GET and HEAD remain allowed and can have side effects.
        const leaves = req.isNavigationRequest() && req.frame() === page.mainFrame(), held = holding && (leaves || !/^(GET|HEAD)$/.test(req.method()));
        // "No content" lets a page stay where it is. After a visit that is broken off Firefox does not go anywhere any more.
        if (holding) void (!held ? req.continue() : leaves ? req.respond({ status: 204, body: '' }) : req.abort()).catch(() => { const rec = byReq.get(req); if (rec) delete rec.r.held; }); // it was on its way before Firefox began to ask
        if (held && leaves) { if (probing) probing.to ??= req.url(); } else if (held) probing?.held.push(heldBack(req.method(), req.url(), startHost));
        lastActivity = Date.now(); const url = req.url(), { theirs, asker, document } = whose(req, held); if (!/^https?:/i.test(url)) return;
        // Whether a frame of the site is in a sandbox is not known yet. Until it is, nothing of it is read.
        const inFrame = !theirs && !!asker?.parentFrame(), otherFrame = theirs && asker ? true : theirs || inFrame ? 'unknown' as const : undefined;
        const r: CapturedRequest = { url, method: req.method(), type: guessType(url, req.isNavigationRequest() && req.frame() === page.mainFrame()), pageUrl: currentPage, ...(otherFrame ? { otherFrame } : {}), ...(held ? { held: true as const } : {}) };
        const rec: Rec = { req, r, wall: Date.now() / 1000, started: Date.now(), own: Promise.resolve(!otherFrame) };
        // The site is where the window really is: a start address may send on to another domain.
        const top = page.mainFrame().url(), here = siteAt(top && top !== 'about:blank' ? top : startUrl);
        if (inFrame) rec.own = originOf(asker!, document).then((origin) => { if (origin === undefined) return false; if (siteAt(origin) !== here) r.otherFrame = true; else delete r.otherFrame; return !r.otherFrame; });
        if (!opts.clean && otherFrame !== true && req.hasPostData()) rec.post = rec.own.then((own) => (own ? req.fetchPostData() : undefined)).catch(() => undefined);
        // Every hop by its own address: a hop of the site itself that leads to another site stays the site's.
        if (req.isNavigationRequest() && req.frame() !== page.mainFrame() && siteAt(url) !== here) rec.asked = true;
        byReq.set(req, rec); recs.push(rec); requests.push(r); if (!pressing) scanRequests.push(r);
      });
      page.on('response', (res) => {
        lastActivity = Date.now(); const rec = byReq.get(res.request()); if (!rec) return;
        const headers: Record<string, string> = {}; for (const [k, v] of Object.entries(res.headers())) headers[k.toLowerCase()] = String(v);
        rec.res = { status: res.status(), statusText: res.statusText(), headers, remote: res.remoteAddress()?.ip };
        rec.r.status = res.status(); rec.r.mimeType = headers['content-type']?.split(';')[0].trim(); rec.r._headers = headers;
        if (rec.r.type !== 'Document' || rec.req.frame() !== page.mainFrame()) rec.r.type = guessType(rec.r.url, rec.r.type === 'Document' && rec.req.frame() === page.mainFrame(), rec.r.mimeType);
        if (!pressing && rec.r.type === 'Document') docHeaders.set(res.url(), { status: res.status(), headers });
        const len = Number(headers['content-length'] ?? 0);
        if (!opts.clean && rec.r.otherFrame !== true && !rec.asked) { // what frames of other sites loaded, and their pages, is only listed
          const which = `${rec.r.method} ${rec.r.url}`; if (pressing && read.has(which)) { rec.again = true; return; }
          // Only what is certainly the site's own counts towards the limit, is noted as read, and is read.
          // Read at once: Firefox drops a page's answers when it moves on.
          rec.body = rec.own.then(async (own) => {
            if (!own || len > MAX_BODY || (planned += len) > MAX_TOTAL || (res.status() >= 300 && res.status() < 400)) return undefined;
            read.add(which); return Buffer.from(await res.buffer());
          }).catch(() => undefined);
        }
      });
      page.on('requestfinished', (req) => { lastActivity = Date.now(); const rec = byReq.get(req); if (rec && !rec.r.held) { rec.done = Date.now(); const n = Number(rec.res?.headers['content-length'] ?? NaN); if (Number.isFinite(n)) rec.r.bytes = n; } });
      page.on('requestfailed', (req) => { lastActivity = Date.now(); const rec = byReq.get(req); if (rec) { rec.done = Date.now(); if (!rec.r.held) rec.r.failed = req.failure()?.errorText ?? 'failed'; } });
      // Nobody is there to answer what a page asks in a box of its own: such a question gets a "no" at once.
      page.on('dialog', (d) => { void d.dismiss().catch(() => undefined); });
      // New windows opened while pressing controls are written down and closed. Only what this page opened: other tabs can be the person's own.
      page.on('popup', (p) => { if (!pressing) return; if (probing) probing.newWindow = p?.url(); void p?.close().catch(() => undefined); });


      const js = <T,>(code: string, ms = 15000) => within(page.evaluate(code) as Promise<T>, ms, 'Reading the page');
      const settle = async () => { const until = Date.now() + 8000; while (Date.now() < until && Date.now() - lastActivity < 1200) await sleep(250); };
      const load = (url: string) => within(page.goto(url, { waitUntil: 'load' }), PAGE_TIMEOUT_MS, 'Loading the page');
      /** Loads a page once more. A slow one is used as far as it has come, and one that sends itself on is followed. */
      const again = async (url: string) => { await Promise.race([page.goto(url, { waitUntil: 'load', timeout: 0 }).catch((e: unknown) => { if (!/abort|cancel/i.test(reason(e))) throw e; }), sleep(PAGE_TIMEOUT_MS)]); await settle(); };
      const atDesktop = async () => { await page.setViewport(DESKTOP); try { await page.setUserAgent(await browser.userAgent()); } catch { /* Firefox's own */ } };

      const controls = (url: string): PressedPage => ({
        js, url: () => page.url(), reload: () => again(url), leave: () => within(page.goto('about:blank'), 8000, 'Leaving the page'),
        watch: (p) => { probing = p; }, workers: () => page.workers().length > 0,
        hold: async (on) => { if (on === holding) return; holding = true; await page.setRequestInterception(on); holding = on; },
        inFrames: async (code) => {
          const start = generation, frames = page.frames().filter((f) => f.parentFrame());
          const replies = await Promise.all(frames.map((f) => f.evaluate(code)));
          return start === generation && replies.every((v) => v === true);
        },
        before: async (code) => { const { identifier } = await page.evaluateOnNewDocument(code); return () => page.removeScriptToEvaluateOnNewDocument(identifier); },
      });
      return { js, settle, load, again, atDesktop, controls };
    }
    const { js, settle, load, again, atDesktop } = observe(page, false);
    if (!opts.clean) { try { await page.evaluateOnNewDocument(WATCH_SCRIPT); } catch { /* recorded without it */ } }
    /** Steps for the whole scan that gave no result. */
    const missedInAll: MissedStep[] = [], inAll = stepsInto(missedInAll);

    const scriptsDir = join(folder, 'scripts'); const savedNames = new Set<string>();
    const saveText = (rel: string, text: string) => { let r = rel, k = 1; while (savedNames.has(r)) r = rel.replace(/(\.[^./]+)?$/, (e) => `~${++k}${e}`); savedNames.add(r); const f = join(scriptsDir, r); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); return `scripts/${r}`; };
    const scripts = new Map<string, CapturedScript>();
    /** A file of the site: what Firefox kept of it, or else downloaded again. */
    const fileOf = async (url: string, most: number): Promise<Buffer> => {
      let buf: Buffer | undefined;
      for (let i = recs.length - 1; i >= 0 && !buf; i--) if (recs[i].r.url === url && (recs[i].r.status ?? 0) < 300) buf = await recs[i].body;
      if (!buf) { const got = await viaFirefox(url); if (got.status >= 400) throw new Error(`the site answered ${got.status}`); buf = got.body; }
      if (buf.length > most) throw new Error(`larger than ${most / 1024 / 1024} MB`);
      return buf;
    };
    async function readPendingScripts() {
      if (opts.clean) return;
      await Promise.all(recs.map((x) => x.own)); // until a frame has said where it belongs, it is not the site's
      for (const { url, type, status, failed } of askedByTheSite(scanRequests)) {
        if (type !== 'Script' || failed || !status || status >= 300 || scripts.has(url)) continue; // sent on, or not delivered: no script
        const entry: CapturedScript = { url, bytes: 0, secrets: [] };
        try {
          const buf = await fileOf(url, MAX_SCRIPT_BYTES);
          const text = buf.toString('utf-8');
          entry.bytes = text.length; entry.secrets = scanScriptSecrets(text); entry.sha256 = createHash('sha256').update(buf).digest('hex');
          try { entry.file = saveText(slugName(url), text); } catch { /* not saved */ }
          const h = recs.find((x) => x.r.url === url)?.res?.headers ?? {};
          const mapRef = h['sourcemap'] ?? h['x-sourcemap'] ?? sourceMapComment(text);
          if (mapRef && !mapRef.startsWith('data:')) entry.sourceMapUrl = URL.parse(mapRef, url)?.toString(); else if (mapRef) entry.sourceMapUrl = 'inline data: URL';
        } catch (e) { entry.unread = reason(e); }
        scripts.set(url, entry);
      }
    }

    /** Takes and measures one view of a page. What gives no result goes into `missed`; without the picture itself there is no view. */
    async function shoot(pg: CapturedPage, view: 'desktop' | 'phone', index: number, scrollHeight: number, missed: MissedStep[]): Promise<void> {
      const size = view === 'desktop' ? DESKTOP : PHONE, step = stepsInto(missed, view);
      const picture = async (height: number) => Buffer.from(await within(page.screenshot({ type: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height } }), 60000, 'Picture'));
      await step('consent boxes', async () => { if (await js<number>(HIDE_CONSENT_SCRIPT)) { await sleep(300); scrollHeight = Math.max(scrollHeight, await js<number>(FULL_HEIGHT)); } });
      const motion = await step('movement', () => js<MotionObservation[]>(MOTION_SCRIPT));
      const movingRows = await step('moving rows', () => js<MovingRow[]>(MOVING_ROWS_SCRIPT, 40000));
      await step('standstill', async () => { try { if (await js<number>(SETTLE_SCRIPT)) await sleep(100); } finally { await js(STOP_SCRIPT); await sleep(400); } });
      const height = Math.max(size.height, Math.min(scrollHeight || size.height, MAX_SHOT_HEIGHT));
      const png = await picture(height);
      const file = join(folder, `page-${String(index + 1).padStart(2, '0')}-${view}.png`), sha256 = createHash('sha256').update(png).digest('hex');
      writeFileSync(file, png);
      const parts: string[] = [];
      await step('sections', () => {
        const img = nativeImage.createFromBuffer(png); const { width: iw, height: ih } = img.getSize(); if (!iw || !ih) throw new Error('The picture could not be opened.');
        if (onFrame) { const small = img.crop({ x: 0, y: 0, width: iw, height: Math.min(ih, view === 'phone' ? 844 : 900) }).resize({ width: view === 'phone' ? 260 : 640 }); onFrame({ page: currentPage, view, data: `data:image/jpeg;base64,${small.toJPEG(60).toString('base64')}` }); }
        for (let y = 0, k = 1; y < ih && k <= 20; y += PART_HEIGHT, k++) { const part = file.replace(/\.png$/, `.part-${k}.png`); writeFileSync(part, img.crop({ x: 0, y, width: iw, height: Math.min(PART_HEIGHT, ih - y) }).toPNG()); parts.push(part); }
      });
      const spec = await step('layout', () => js<LayoutSpec>(MEASURE_SCRIPT));
      if (spec) {
        spec.screenshot = sha256; if (motion?.length) spec.motion = motion; if (movingRows?.length) spec.movingRows = movingRows;
        const textLines = await step('text lines', () => js<TextLine[]>(TEXT_LINES_SCRIPT)); if (textLines) spec.textLines = textLines;
        const unknown = notMeasured({ motion, movingRows, textLines }); if (unknown.length) spec.missed = unknown;
      }
      const plainFile = await step('plain picture', async () => {
        await js(PLAIN_SCRIPT); await sleep(500);
        const plain = await picture(Math.max(size.height, Math.min(MAX_SHOT_HEIGHT, await js<number>(FULL_HEIGHT))));
        const to = file.replace(/\.png$/, '.plain.png'); writeFileSync(to, plain); return to;
      });
      const layoutFile = spec && file.replace(/\.png$/, '.layout.json'); if (layoutFile) writeFileSync(layoutFile, JSON.stringify(spec));
      pg.screenshots.push({ view, width: size.width, height, file, sha256, layoutFile, plainFile, parts, dataUrl: `data:image/png;base64,${png.toString('base64')}` });
      // The page gets its pictures back, also when the plain one went wrong. If it does not take them it is loaded afresh: the next picture must not be a plain one.
      await js(UNPLAIN_SCRIPT).catch(() => again(pg.url));
    }

    const pages: CapturedPage[] = [];
    const fontsSeen = noFontsYet();
    total = () => Math.min(opts.maxPages, pages.length + queue.length + 1);

    while (queue.length && pages.length < opts.maxPages) {
      const { url, depth } = queue.shift()!;
      currentPage = url;
      onProgress({ stage: 'Loading', page: url, done: pages.length, total: total() });
      const pg: CapturedPage = { url, requestedUrl: url, depth, title: '', headings: [], navLinks: [], links: [], forms: [], buttons: [], images: 0, imagesWithoutAlt: 0, text: '', colours: {}, fonts: {}, headers: {}, screenshots: [] };
      const missed: MissedStep[] = [], step = stepsInto(missed);
      try {
        await atDesktop();
        await load(url); await settle();
        pg.url = page.url(); currentPage = pg.url;
        const doc = docHeaders.get(pg.url) ?? docHeaders.get(url); pg.status = doc?.status; pg.headers = doc?.headers ?? {};
        onProgress({ stage: 'Reading the page', page: pg.url, done: pages.length, total: total() });
        const { inlineScriptText, scrollHeight, ...rest } = await js<Extracted>(extractScript(opts.clean), 20000);
        Object.assign(pg, rest);
        if (inlineScriptText && !opts.clean) {
          let file: string | undefined; try { file = saveText(`inline/page-${String(pages.length + 1).padStart(2, '0')}.js`, inlineScriptText); } catch { /* not saved */ }
          scripts.set(`${pg.url}#inline`, { url: `${pg.url} (inline scripts)`, bytes: inlineScriptText.length, secrets: scanScriptSecrets(inlineScriptText), file, sha256: createHash('sha256').update(inlineScriptText).digest('hex') });
        }
        await readPendingScripts();
        if (!opts.clean) await step('while it ran', async () => { pg.runtime = await js<PageRuntime>(WATCH_READ_SCRIPT, 10000); if (!wasRecorded(pg.runtime)) throw new Error('The recorder did not run in this page.'); });
        onProgress({ stage: 'Picture: desktop', page: pg.url, done: pages.length, total: total() });
        await shoot(pg, 'desktop', pages.length, scrollHeight, missed);
        // The first screen at tablet width; the phone view loads the page afresh after it.
        if (opts.tablet) try {
          onProgress({ stage: 'Picture: tablet', page: pg.url, done: pages.length, total: total() });
          await page.setViewport(TABLET); await sleep(600);
          const png = Buffer.from(await within(page.screenshot({ type: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, ...TABLET } }), 60000, 'Picture'));
          const file = join(folder, `page-${String(pages.length + 1).padStart(2, '0')}-tablet.png`);
          writeFileSync(file, png);
          pg.tablet = { ...TABLET, file, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
          onFrame?.({ page: currentPage, view: 'tablet', data: `data:image/jpeg;base64,${nativeImage.createFromBuffer(png).resize({ width: 420 }).toJPEG(60).toString('base64')}` });
        } catch (e) { pg.tabletError = reason(e); }
        onProgress({ stage: 'Picture: phone', page: pg.url, done: pages.length, total: total() });
        try { await page.setViewport({ ...PHONE, isMobile: true, hasTouch: true }); } catch { await page.setViewport(PHONE); }
        try { await page.setUserAgent(PHONE_UA); } catch { /* a Firefox that keeps its own name: phone size only */ }
        await again(pg.url); // its movement was stopped for the desktop picture
        await sleep(800);
        await shoot(pg, 'phone', pages.length, await js<number>(FULL_HEIGHT), missed);
        if (!opts.clean) await step('fonts', async () => {
          const f = await js<{ faces: Array<{ family: string; weight: string; style: string; src: string; base: string }>; files: string[]; sheets: string[]; used: string[] }>(FONT_FACES_SCRIPT);
          for (const x of f.faces) fontsSeen.faces.push(...fontFacesFromCss(`@font-face{font-family:${x.family};font-weight:${x.weight};font-style:${x.style};src:${x.src}}`, x.base));
          for (const k of ['files', 'sheets', 'used'] as const) for (const u of f[k]) fontsSeen[k].add(u);
        });
        await step('controls', async () => {
          await atDesktop();
          if (opts.signedIn) { pg.interactions = []; throw new Error('Nothing was pressed: you are signed in there.'); }
          await within(page.goto('about:blank'), 8000, 'Leaving the scan page');
          const { did, why } = await isolatedPress(async () => {
            const profile = await browser.createBrowserContext();
            try {
              const tab = observe(await profile.newPage(), true);
              await tab.atDesktop();
              return { ...tab.controls(pg.url), close: () => profile.close() };
            } catch (e) { await profile.close(); throw e; }
          }, (label) => onProgress({ stage: `Pressing: ${label}`, page: pg.url, done: pages.length, total: total() }));
          pg.interactions = did; if (why) throw new Error(why);
        });
        if (depth < opts.maxDepth) for (const l of [...pg.navLinks, ...pg.links]) { const next = crawlableLink(l.href, pg.url, startHost); if (next && !seen.has(next) && !history.done.has(pageKey(next))) { seen.add(next); queue.push({ url: next, depth: depth + 1 }); } }
      } catch (err) { pg.error = reason(err); }
      if (missed.length) pg.missed = missed;
      pages.push(pg);
      onProgress({ stage: pg.error ? 'Page failed' : 'Page done', page: pg.url, done: pages.length, total: Math.min(opts.maxPages, pages.length + queue.length) });
      await sleep(400);
    }

    onProgress({ stage: 'Checking source maps', done: pages.length, total: pages.length });
    await readPendingScripts();
    let mapsChecked = 0;
    for (const s of opts.clean ? [] : scripts.values()) {
      if (!s.sourceMapUrl || s.sourceMapUrl.startsWith('inline') || mapsChecked >= MAPS_MOST) continue;
      mapsChecked++;
      const got = await viaFirefox(s.sourceMapUrl).catch(reason);
      if (typeof got === 'string') { s.sourceMap = { status: 0, sources: 0, hasSourcesContent: false, error: got }; continue; }
      const text = got.status < 400 ? got.body.toString('utf-8') : ''; let sources = 0; let hasSourcesContent = false;
      try { const j = JSON.parse(text); sources = Array.isArray(j.sources) ? j.sources.length : 0; hasSourcesContent = Array.isArray(j.sourcesContent) && j.sourcesContent.some((x: unknown) => typeof x === 'string' && x.length > 0); } catch { /* not JSON */ }
      s.sourceMap = { status: got.status, sources, hasSourcesContent };
      if (sources && s.file && text.length < MAX_BODY) try { s.mapFile = saveText(`${s.file.slice('scripts/'.length)}.map`, text); } catch { /* not saved */ }
    }

    scriptGaps([...scripts.values()], missedInAll);

    let fonts: NonNullable<WebsiteCapture['fonts']> = [];
    if (!opts.clean) await inAll('fonts', async () => {
      onProgress({ stage: 'Reading fonts', done: pages.length, total: pages.length });
      const got = await takeFonts(fontsSeen, scanRequests, folder, fileOf);
      fonts = got.fonts; if (got.lost.length) throw new Error(`Not read: ${few(got.lost)}.`);
    });

    if (savedNames.size) try { writeFileSync(join(scriptsDir, 'MANIFEST.json'), JSON.stringify({ site: startUrl, engine: 'firefox', saved: new Date().toISOString(), scripts: [...scripts.values()].filter((s) => s.file).map((s) => ({ url: s.url, file: s.file, sha256: s.sha256, bytes: s.bytes, sourceMapUrl: s.sourceMapUrl, mapFile: s.mapFile })) }, null, 1)); } catch { /* a help */ }

    // network.har from what Firefox reported, with the answers it kept.
    let networkFile: WebsiteCapture['network']; let answers: BackendAnswer[] = [];
    if (!opts.clean) await inAll('network file', async () => {
      onProgress({ stage: 'Saving the network answers', done: pages.length, total: pages.length });
      const har = await harFrom(recs, startedAt.slice(0, 10), !!opts.signedIn);
      answers = await inAll('back end', () => answersFromHar(har.har as Parameters<typeof answersFromHar>[0], startUrl)) ?? []; // without them the map is made of the requests alone
      writeFileSync(join(folder, 'network.har'), JSON.stringify(har.har));
      networkFile = { file: 'network.har', entries: har.entries, bodies: har.bodies, notSaved: har.notSaved, refetched: 0, theirs: har.theirs };
    });

    let cookies: WebsiteCapture['cookies'] = [];
    await inAll('cookies', async () => {
      const raw = await (ctx as unknown as { cookies?: () => Promise<Array<Record<string, unknown>>> }).cookies?.() ?? await page.cookies();
      cookies = (raw as Array<{ name: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; sameSite?: string; session?: boolean; expires?: number }>).map((k) => ({
        name: k.name, domain: k.domain ?? '', path: k.path ?? '/', secure: !!k.secure, httpOnly: !!k.httpOnly, sameSite: k.sameSite ?? 'unspecified', session: !!k.session || !k.expires || k.expires < 0, expires: k.expires && k.expires > 0 ? k.expires : undefined,
      }));
    });

    const capture: WebsiteCapture = {
      clean: !!opts.clean, engine: 'firefox', skippedScanned: history.skipped || undefined, publicIp, signedIn: !!opts.signedIn, startUrl, startedAt, finishedAt: new Date().toISOString(), options: { maxPages: opts.maxPages, maxDepth: opts.maxDepth },
      pages, requests: requests.map(({ url, method, type, status, mimeType, bytes, failed, held, pageUrl, otherFrame }) => ({ url, method, type, status, mimeType, bytes, failed, held, pageUrl, otherFrame })),
      scripts: [...scripts.values()], cookies, folder, notVisited: queue.map((q) => q.url).slice(0, 200), fonts, network: networkFile,
    };
    await inAll('summary', () => {
      const read = (f?: string) => { try { return f ? JSON.parse(readFileSync(f, 'utf8')) as LayoutSpec : undefined; } catch { return undefined; } };
      const layouts = pages.filter((p) => !p.error).map((p) => ({ desktop: read(p.screenshots.find((x) => x.view === 'desktop')?.layoutFile), phone: read(p.screenshots.find((x) => x.view === 'phone')?.layoutFile) }));
      capture.assembly = buildAssembly(capture, layouts);
      writeFileSync(join(folder, 'ASSEMBLY.md'), capture.assembly);
    });
    await inAll('back end', () => {
      onProgress({ stage: 'Mapping the back end', done: pages.length, total: pages.length });
      const texts: Array<{ file: string; text: string }> = []; let t = 0;
      for (const s of scripts.values()) { if (!s.file || t > 120 * 1024 * 1024) continue; try { const x = readFileSync(join(folder, s.file), 'utf8'); t += x.length; texts.push({ file: s.file, text: x }); } catch { /* not saved */ } }
      capture.backend = backendMarkdown(mapBackend({ startUrl, requests: capture.requests, scripts: texts, answers }));
      writeFileSync(join(folder, 'BACKEND.md'), capture.backend);
    });
    if (missedInAll.length) capture.missed = missedInAll;
    const forDisk = { ...capture, pages: withoutPictures(capture.pages) };
    writeFileSync(join(folder, 'capture.json'), JSON.stringify(forDisk, null, 2));
    onProgress({ stage: 'Done', done: pages.length, total: pages.length });
    return capture;
  } finally {
    if (folder) removeIfEmpty(folder);
    if (opts.signedIn) { await page.close().catch(() => undefined); await (helper as Page | null)?.close().catch(() => undefined); }
    else await ctx.close().catch(() => undefined);
  }
}

/** Headers that carry a sign-in. */
export const SIGN_IN_HEADER = /^(cookie|set-cookie|authorization|proxy-authorization|x-csrf-token|x-xsrf-token|x-auth-token|x-api-key)$/i;
const harHeaders = (h: Record<string, string> | undefined, blank = false) => Object.entries(h ?? {}).flatMap(([name, v]) => String(v).split('\n').map((value) => ({ name, value: blank && SIGN_IN_HEADER.test(name) ? '(sign-in blanked by File Lens)' : value })));
const harQuery = (url: string) => { try { return [...new URL(url).searchParams].map(([name, value]) => ({ name, value })); } catch { return []; } };

/** A HAR 1.2 log from the recorded requests (exported for tests). */
export async function harFrom(recs: Array<Pick<Rec, 'r' | 'wall' | 'started' | 'done' | 'res' | 'body' | 'post' | 'again'> & Partial<Pick<Rec, 'own' | 'asked'>> & { req: { headers(): Record<string, string> } }>, creator: string, blankSignIn = false) {
  let bodies = 0, notSaved = 0, totalBytes = 0, notOwn = 0;
  const entries = [];
  for (const x of recs) {
    // Of what is not certainly the site's own it is only noted that it happened: no headers, nothing sent, no answer.
    const theirs = (await x.own) === false || !!x.r.otherFrame, ms = x.done && x.res ? Math.max(0, x.done - x.started) : -1;
    const noted = { startedDateTime: new Date(x.wall * 1000).toISOString(), time: ms };
    const rest = { cache: {}, timings: { send: 0, wait: ms, receive: 0 }, _resourceType: x.r.type.toLowerCase(), ...(x.r.held ? { _error: HELD } : x.r.failed ? { _error: x.r.failed } : {}) };
    // The answer side of an entry whose answer is not the site's.
    const unkept = () => ({ status: x.res?.status ?? 0, statusText: x.res?.statusText ?? '', httpVersion: 'HTTP/1.1', headers: [], cookies: [], redirectURL: '', headersSize: -1, bodySize: x.r.bytes ?? -1, content: { size: 0, mimeType: x.r.mimeType ?? '', comment: THEIRS } });
    if (theirs) {
      notOwn++; entries.push({ ...noted, request: { method: x.r.method, url: x.r.url, httpVersion: 'HTTP/1.1', headers: [], queryString: harQuery(x.r.url), cookies: [], headersSize: -1, bodySize: Number(x.req.headers()['content-length'] ?? 0) }, response: unkept(), ...rest });
      continue;
    }
    const b = x.body && !x.asked ? await x.body : undefined; let content: Record<string, unknown> = { size: 0, mimeType: x.r.mimeType ?? '' };
    if (b) { totalBytes += b.length; if (totalBytes <= MAX_TOTAL) { content = { size: b.length, mimeType: x.r.mimeType ?? '', text: b.toString('base64'), encoding: 'base64' }; bodies++; } else { notSaved++; content.comment = 'not saved: the capture reached its size limit'; } }
    else if (x.again) content.comment = 'not read again while controls were pressed: see where it was loaded first'; else if (x.res && !x.r.failed) content.comment = 'Firefox did not keep this body';
    // The cookie a browser sends to another site's frame page is that site's, not the site's.
    const reqHeaders = Object.fromEntries(Object.entries(x.req.headers()).filter(([k]) => !x.asked || k.toLowerCase() !== 'cookie')); const post = x.post ? await x.post : undefined;
    if (x.asked) notOwn++;
    entries.push({ ...noted,
      request: { method: x.r.method, url: x.r.url, httpVersion: 'HTTP/1.1', headers: harHeaders(reqHeaders, blankSignIn), queryString: harQuery(x.r.url), cookies: [], headersSize: -1, bodySize: post ? post.length : 0, ...(post !== undefined ? { postData: { mimeType: String(reqHeaders['content-type'] ?? ''), text: post } } : {}) },
      response: x.asked ? unkept() : { status: x.res?.status ?? 0, statusText: x.res?.statusText ?? '', httpVersion: 'HTTP/1.1', headers: harHeaders(x.res?.headers, blankSignIn), cookies: [], redirectURL: x.res?.headers.location ?? '', headersSize: -1, bodySize: b ? b.length : -1, content },
      serverIPAddress: x.asked ? undefined : x.res?.remote, ...rest,
    });
  }
  entries.sort((a, b) => a.startedDateTime.localeCompare(b.startedDateTime));
  return { har: { log: { version: '1.2', creator: { name: 'File Lens website capture (Firefox)', version: creator }, pages: [], entries } }, entries: entries.length, bodies, notSaved, theirs: notOwn };
}
