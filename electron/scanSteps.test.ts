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
/** A whole website scan in either browser against a page in which single steps go wrong. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HIDE_CONSENT_SCRIPT, MEASURE_SCRIPT, MOTION_SCRIPT, MOVING_ROWS_SCRIPT, SETTLE_SCRIPT, type LayoutSpec } from '../src/core/layoutSpec';
import { TEXT_LINES_SCRIPT } from '../src/core/textLines';
import { WATCH_READ_SCRIPT } from '../src/core/webRuntime';
import type { WebsiteCapture } from '../src/core/website';

const HOME = 'https://shop.example/';
/** The page: what it is asked, what it answers, and how each picture of it was taken. */
const web = vi.hoisted(() => ({ answer: (code: string): unknown => code, plain: false, width: 1366, url: '', loads: 0, shots: [] as { plain: boolean; width: number; clip: number }[], plainFails: false,
  /** What the scan listens to, and what it was told to do. */ on: {} as Record<string, (...x: any[]) => any>, command: (() => undefined) as (method: string) => unknown })); // eslint-disable-line @typescript-eslint/no-explicit-any
const main = { processId: 1, routingId: 1, parent: null, url: 'https://shop.example/', origin: 'https://shop.example', framesInSubtree: [] }, inFirefox = { url: () => web.url, parentFrame: () => null };
const picture = async (clip: { width: number }) => { web.shots.push({ plain: web.plain, width: web.width, clip: clip.width }); if (web.plain && web.plainFails) throw new Error('no picture'); return 'cGljdHVyZQ=='; };
// Only debugger messages have multiple listeners. Request callbacks belong to the current tab.
const listen = (name: string, f: (...x: unknown[]) => unknown) => {
  const before = name === 'message' ? web.on[name] : undefined;
  web.on[name] = (...x) => { before?.(...x); return f(...x); };
};
const go = async (url: string) => { web.url = url; web.plain = false; web.loads++; };
vi.mock('electron', () => {
  const nativeImage = { createFromBuffer: () => ({ getSize: () => ({ width: 1366, height: 900 }), crop: () => ({ toPNG: () => Buffer.from('x') }), resize: () => ({ toJPEG: () => Buffer.from('x') }) }) };
  class BrowserWindow {
    webContents = {
      id: 1, getAllSharedWorkers: () => [], session: { getUserAgent: () => 'UA' }, mainFrame: main, setFrameRate() {}, on: listen, setWindowOpenHandler() {}, setAudioMuted() {}, loadURL: go, isLoadingMainFrame: () => false, stop() {}, getURL: () => web.url, executeJavaScript: async (code: string) => web.answer(code),
      debugger: { on: listen, attach() {}, detach() {}, sendCommand: async (method: string, p: { width?: number; clip?: { width: number } }) => {
        web.command(method);
        if (method === 'Emulation.setDeviceMetricsOverride') web.width = p.width!; if (method === 'Emulation.clearDeviceMetricsOverride') web.width = 1366;
        return method === 'Page.captureScreenshot' ? { data: await picture(p.clip!) } : { result: [], ruleUsage: [], identifier: '1' };
      } },
    };
    isDestroyed() { return false; } destroy() {}
  }
  const webRequest = Object.fromEntries(['onHeadersReceived', 'onBeforeRequest', 'onSendHeaders', 'onCompleted', 'onBeforeRedirect', 'onErrorOccurred'].map((name) => [name, (f: () => void) => listen(name, f)]));
  return { nativeImage, BrowserWindow, session: { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {}, webRequest, serviceWorkers: { getAllRunning: () => ({}) }, cookies: { get: async () => [] }, clearStorageData: async () => {} }) } };
});
vi.mock('puppeteer-core', () => ({ default: { connect: async () => {
  const newPage = async () => ({ on: listen, close: async () => {}, mainFrame: () => inFirefox, frames: () => [inFirefox], workers: () => [], setRequestInterception: async () => {}, removeScriptToEvaluateOnNewDocument: async () => {}, url: () => web.url, goto: go, evaluateOnNewDocument: async () => ({ identifier: '1' }), setUserAgent: async () => {}, setViewport: async (v: { width: number }) => { web.width = v.width; },
    evaluate: async (code: string) => (code === 'document.body.innerText' ? '1.2.3.4' : web.answer(code)), screenshot: async (o: { clip: { width: number } }) => Buffer.from(await picture(o.clip), 'base64') });
  return { connected: true, on() {}, userAgent: async () => 'UA', createBrowserContext: async () => ({ newPage, on() {}, close: async () => {}, cookies: async () => [] }), defaultBrowserContext: () => ({ newPage, on() {}, cookies: async () => [] }) };
} } }));

const root = mkdtempSync(join(tmpdir(), 'fl-steps-')); afterAll(() => rmSync(root, { recursive: true, force: true }));
const never = new Promise<never>(() => {}), layout = (c: WebsiteCapture, view: string) => JSON.parse(readFileSync(c.pages[0].screenshots.find((s) => s.view === view)!.layoutFile!, 'utf8')) as LayoutSpec;
const steps = (c: WebsiteCapture) => (c.pages[0].missed ?? []).map((m) => `${m.step}${m.view ? ` ${m.view}` : ''}`).sort();

describe.each(['chrome', 'firefox'] as const)('a scan in %s', (engine) => {
  beforeEach(() => { vi.useFakeTimers(); Object.assign(web, { plain: false, width: 1366, url: '', loads: 0, shots: [], plainFails: false, on: {}, command: () => undefined }); }); afterEach(() => { vi.useRealTimers(); });
  /** Scans the page; `wrong` says for a script what happens instead of an answer. */
  async function scan(wrong: (code: string) => unknown = () => undefined, more: object = {}): Promise<WebsiteCapture> {
    const { PLAIN_SCRIPT, STOP_SCRIPT, UNPLAIN_SCRIPT, FONT_FACES_SCRIPT, extractScript, captureWebsite } = await import('./website'), { PROBE_LIST, SILENT } = await import('./pressControls'), { captureWebsiteFirefox, useMyFirefox: attach } = await import('./firefoxCapture');
    const spec = { url: HOME, viewport: { width: 1366, height: 900 }, scrollHeight: 900, fonts: [], elements: [], truncated: false };
    const page = { title: 'Shop', description: '', lang: 'en', headings: [], navLinks: [], links: [], forms: [], buttons: [], images: 0, imagesWithoutAlt: 0, text: '', colours: {}, fonts: {}, inlineScripts: 0, inlineScriptBytes: 0, inlineScriptText: '', scrollHeight: 900 };
    const answers: [string, () => unknown][] = [[SILENT, () => true], [extractScript(false), () => page], [HIDE_CONSENT_SCRIPT, () => 0], [MOTION_SCRIPT, () => []], [MOVING_ROWS_SCRIPT, () => []], [SETTLE_SCRIPT, () => 0], [STOP_SCRIPT, () => true], [MEASURE_SCRIPT, () => ({ ...spec })], [TEXT_LINES_SCRIPT, () => []],
      [PLAIN_SCRIPT, () => (web.plain = true)], [UNPLAIN_SCRIPT, () => { web.plain = false; return true; }], [WATCH_READ_SCRIPT, () => ({ listeners: [], tools: [], toolsFrom: 'none', notes: [] })], [FONT_FACES_SCRIPT, () => ({ faces: [], files: [], sheets: [], used: [] })], [PROBE_LIST, () => []]];
    web.answer = (code) => wrong(code) ?? answers.find(([c]) => c === code)?.[1]() ?? (code.includes('getEntriesByType') ? [] : 900);
    await attach(); let over = false;
    const got = (engine === 'chrome' ? captureWebsite : captureWebsiteFirefox)({ url: HOME, maxPages: 1, maxDepth: 0, outRoot: root, tablet: true, ...more }, () => {}).finally(() => { over = true; }); got.catch(() => {});
    while (!over) await vi.advanceTimersByTimeAsync(250);
    return got;
  }
  const taken = () => web.shots.filter((s) => !s.plain).map((s) => `${s.width}/${s.clip}`).sort();

  it('has nothing to add when every step worked', async () => {
    const c = await scan(); expect(c.pages[0].error).toBeUndefined(); expect(c.pages[0].missed).toBeUndefined(); expect(c.missed).toBeUndefined();
    expect(taken()).toEqual(['1366/1366', '390/390', '820/820']); expect(web.shots.filter((s) => s.plain)).toHaveLength(2); expect(layout(c, 'desktop').missed).toBeUndefined(); expect(c.pages[0].interactions).toEqual([]);
  });
  it('gives the page its pictures back when the plain picture goes wrong', async () => {
    web.plainFails = true; const c = await scan(); expect(steps(c)).toEqual(['plain picture desktop', 'plain picture phone']); expect(c.pages[0].missed?.[0].why).toBe('no picture');
    expect(taken()).toEqual(['1366/1366', '390/390', '820/820']); // no view after it is a plain one
    expect(c.pages[0].screenshots.map((s) => s.plainFile)).toEqual([undefined, undefined]); expect(c.pages[0].screenshots.every((s) => existsSync(s.layoutFile!))).toBe(true);
  });
  it('loads the page afresh when it does not take its pictures back', async () => {
    const { UNPLAIN_SCRIPT } = await import('./website'), usual = await scan().then(() => web.loads); Object.assign(web, { loads: 0, shots: [] });
    const c = await scan((code) => (code === UNPLAIN_SCRIPT ? never : undefined)); expect(c.pages[0].error).toBeUndefined(); expect(web.loads).toBe(usual + 2); expect(taken()).toEqual(['1366/1366', '390/390', '820/820']);
  });
  it('takes the desktop picture at desktop size, whatever became of watching the phone view, and does not say that no row moves', async () => {
    const c = await scan((code) => { if (code === MOVING_ROWS_SCRIPT) throw new Error('Script failed to execute'); });
    expect(steps(c)).toEqual(['moving rows desktop', 'moving rows phone']); expect(taken()).toEqual(['1366/1366', '390/390', '820/820']); expect([layout(c, 'desktop').missed, layout(c, 'phone').missed]).toEqual([['movingRows'], ['movingRows']]);
  });
  it('names every step that got no answer, with the reason, and still brings the pictures home', async () => {
    const { FONT_FACES_SCRIPT } = await import('./website'), { PROBE_LIST } = await import('./pressControls');
    const silent = [HIDE_CONSENT_SCRIPT, MOTION_SCRIPT, MOVING_ROWS_SCRIPT, SETTLE_SCRIPT, MEASURE_SCRIPT, WATCH_READ_SCRIPT, FONT_FACES_SCRIPT, PROBE_LIST], c = await scan((code) => (silent.includes(code) ? never : undefined));
    expect(steps(c)).toEqual(['consent boxes desktop', 'consent boxes phone', 'controls', 'fonts', 'layout desktop', 'layout phone', 'movement desktop', 'movement phone', 'moving rows desktop', 'moving rows phone', 'standstill desktop', 'standstill phone', 'while it ran'].sort());
    expect(c.pages[0].missed?.find((m) => m.step === 'layout')?.why).toMatch(/15 s\.$/); expect(c.pages[0].interactions).toBeUndefined(); expect(taken()).toEqual(['1366/1366', '390/390', '820/820']);
    expect(c.assembly).toContain('## What the scan could not measure'); expect(c.assembly).not.toContain('Nothing interactive was seen');
    expect(JSON.parse(readFileSync(join(c.folder, 'capture.json'), 'utf8')).pages[0].missed).toEqual(c.pages[0].missed);
  });
  /** What the page asks for, and whether the browser lets it out. */
  const asks = async (method: string, path: string, kind = 'xhr'): Promise<string> => {
    const url = new URL(path, HOME).href; let answer = 'let out';
    if (engine === 'chrome') { const d = { id: 100 + Math.random(), url, method, resourceType: kind, webContentsId: 1, frame: main }; web.on.onBeforeRequest(d, (a: { cancel?: boolean }) => { if (a.cancel) answer = 'held'; }); if (answer === 'held') web.on.onErrorOccurred({ ...d, error: 'net::ERR_BLOCKED_BY_CLIENT' }); else { web.on.onSendHeaders(d); web.on.onCompleted({ ...d, statusCode: 200 }); } return answer; }
    const said = (what: string) => async () => { answer = what; }; const req = { url: () => url, method: () => method, isNavigationRequest: () => kind === 'mainFrame', frame: () => inFirefox, redirectChain: () => [], hasPostData: () => false, headers: () => ({}), failure: () => ({ errorText: 'NS_ERROR_ABORT' }), continue: said('let out'), abort: said('held'), respond: said('held') };
    web.on.request(req); if (answer === 'held') web.on.requestfailed(req); return answer;
  };
  it('lets nothing out that could change something while it presses, and says what it held back', async () => {
    const { PROBE_LIST, PROBE_SNAP } = await import('./pressControls'), control = { i: 0, label: 'Like', kind: 'button', who: 'like', bare: 'like', id: '', near: '' }, seen: string[] = []; let pressed = false;
    const c = await scan((code) => {
      if (code === PROBE_LIST) return [control]; if (code === PROBE_SNAP) return { url: HOME, texts: [], expanded: '', dialogs: 0, y: 0 }; if (code.includes('serviceWorker.controller')) return false; if (code === MOTION_SCRIPT && !seen.length) void asks('POST', '/count').then((a) => seen.push(`before: ${a}`));
      if (code.includes('el.click()')) { pressed = true; for (const [method, path, kind] of [['POST', '/api/like?x=1'], ['GET', '/more'], ['GET', '/next', 'mainFrame'], ['PUT', 'https://count.example/v1']]) void asks(method, path, kind).then((a) => seen.push(`${path}: ${a}`)); return 0; }
    });
    expect(pressed).toBe(true); expect(seen).toEqual(['before: let out', '/api/like?x=1: held', '/more: let out', '/next: held', 'https://count.example/v1: held']); expect(await asks('POST', '/after')).toBe('let out');
    expect(c.pages[0].missed).toBeUndefined(); expect(c.pages[0].interactions).toEqual([{ label: 'Like', kind: 'button', result: 'went to', to: `${HOME}next`, appeared: [], disappeared: [], held: ['POST /api/like', 'PUT count.example/v1'] }]);
    const row = (path: string) => c.requests.find((r) => r.url === new URL(path, HOME).href); expect([row('/api/like?x=1'), row('/more')].map((r) => [r?.held, r?.failed])).toEqual([[true, undefined], [undefined, undefined]]);
    expect(c.assembly).toContain('It wanted to send POST /api/like, PUT count.example/v1; File Lens held that back.');
  });
  it.runIf(engine === 'firefox')('presses nothing where the person is signed in, and says so', async () => {
    const { PROBE_LIST, NO_WORKERS } = await import('./pressControls'), asked: string[] = [], usual = await scan().then(() => web.loads); Object.assign(web, { loads: 0, shots: [] });
    const c = await scan((code) => { asked.push(code); if (code === PROBE_LIST) return [{ i: 0, label: 'Menu', kind: 'button', who: 'menu', bare: 'menu', id: '', near: '' }]; }, { signedIn: true });
    expect(c.pages[0].interactions).toEqual([]); expect(asked).not.toContain(PROBE_LIST); expect(asked).not.toContain(NO_WORKERS); expect(asked.some((code) => code.includes('.click()'))).toBe(false);
    expect(web.loads).toBe(usual - 4); // no departure for a separate profile, two loads and departure from it
    expect(c.pages[0].missed?.find((m) => m.step === 'controls')?.why).toMatch(/signed in/);
  });
  it('loads the page twice before the first press, and says in the report which of two alike was pressed', async () => {
    const { PROBE_LIST, PROBE_SNAP } = await import('./pressControls'), alike = (i: number, near: string) => ({ i, label: 'Read more', kind: 'button', who: 'read', bare: 'read', id: '', near });
    const listed: number[] = []; let pressed = false;
    const c = await scan((code) => {
      if (code === PROBE_LIST && !pressed) listed.push(web.loads); if (code === PROBE_LIST) return [alike(0, 'Winter coats'), alike(1, 'Summer hats')]; if (code === PROBE_SNAP) return { url: HOME, texts: [], expanded: '', dialogs: 0, y: 0 }; if (code.includes('serviceWorker.controller')) return false;
      if (code.includes('.click()')) { pressed = true; return 0; }
    });
    expect(listed).toEqual([listed[0], listed[0] + 1, listed[0] + 1]); // the second load is listed twice
    expect(c.pages[0].interactions?.map((x) => x.near)).toEqual(['Winter coats', 'Summer hats']);
    const { makeAppReport } = await import('./appReport'), made = (await makeAppReport(root, c.folder, [])).markdown;
    expect(made).toContain('Read more (Winter coats)'); expect(made).toContain('Read more (Summer hats)');
  });
  it.runIf(engine === 'chrome')('leaves the controls alone when asked to, as the build check does for the copy, and says nothing about it', async () => {
    const { PROBE_LIST } = await import('./pressControls'), asked: string[] = [];
    const c = await scan((code) => { asked.push(code); return undefined; }, { press: false });
    expect(asked).not.toContain(PROBE_LIST); expect(c.pages[0].interactions).toBeUndefined(); expect(c.pages[0].missed).toBeUndefined();
  });
  it.runIf(engine === 'chrome')('knows what a page sends while it is left by the first thing the browser says of it', async () => {
    let told = false; const send = (id: number, path: string, first: object) => { const d = { id, url: new URL(path, HOME).href, method: 'POST', resourceType: 'ping' }; web.on.onBeforeRequest({ ...d, ...first }, () => {}); web.on.onSendHeaders(d); web.on.onCompleted({ ...d, statusCode: 204 }); };
    const c = await scan((code) => { if (code === MOTION_SCRIPT && !told) { told = true; send(1, '/left', { webContentsId: 1, frame: main }); send(2, '/by-nobody', {}); send(3, '/other-window', { webContentsId: 2, frame: main }); } });
    expect(c.requests.filter((r) => /left|by-nobody|other-window/.test(r.url)).map((r) => [new URL(r.url).pathname, r.method, r.status, r.otherFrame])).toEqual([['/left', 'POST', 204, undefined]]);
  });
  it.runIf(engine === 'chrome')('goes on listing style sheets when the inspector can not be switched on', async () => {
    // The page has the style sheet already. Later it asks for it again, and the browser tells of that by its answer alone, just as it would tell of its own inspector's reading.
    const sheet = `${HOME}own.css`, told = (id: string) => web.on.message({}, 'Network.responseReceived', { requestId: id, type: 'Stylesheet', loaderId: 'doc', response: { url: sheet, status: 200, mimeType: 'text/css', headers: {} } });
    let switched = 0; web.command = (method) => { if (method === 'CSS.enable') { switched++; told('first'); throw new Error('no inspector'); } };
    const c = await scan((code) => { if (code === MOTION_SCRIPT && switched === 1) { switched++; told('second'); } }); expect(switched).toBeGreaterThan(1);
    expect(steps(c)).toContain('styles used'); expect(c.requests.filter((r) => r.url === sheet)).toHaveLength(2);
  });
  it('takes a page in which the recorder did not run for one nobody watched', async () => {
    const c = await scan((code) => (code === WATCH_READ_SCRIPT ? { listeners: [], tools: [], toolsFrom: 'not recorded', notes: [] } : undefined)); expect(steps(c)).toEqual(['while it ran']);
  });
});
