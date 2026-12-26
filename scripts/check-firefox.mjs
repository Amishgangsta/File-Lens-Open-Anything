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
 * Checks Firefox scanning in a finished (packaged) File Lens with a real Firefox. The unit tests replace the connection
 * library with a dummy, so only this check shows that the packaged program can really talk to Firefox.
 *
 *   node scripts/check-firefox.mjs "/opt/File Lens/filelens"
 *   node scripts/check-firefox.mjs release/FileLens.AppImage
 *
 * Linux only; needs firefox, bwrap and xvfb-run. Everything runs in its own sealed network, home folder and screen, so the
 * person's own Firefox, File Lens and scans are never touched and nothing reaches the internet.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const inside = process.argv[2] === '--inside';
const app = resolve(process.argv[inside ? 3 : 2] ?? '');

if (!inside) {
  if (process.platform !== 'linux' || !process.argv[2] || !existsSync(app)) { console.error('Usage (Linux): node scripts/check-firefox.mjs <File Lens program or AppImage>'); process.exit(2); }
  const work = mkdtempSync(join(tmpdir(), 'filelens-firefox-check-'));
  for (const d of ['home', 'run']) mkdirSync(join(work, d)); chmodSync(join(work, 'run'), 0o700);
  const env = { PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: join(work, 'home'), XDG_RUNTIME_DIR: join(work, 'run'), DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent',
    MOZ_NO_REMOTE: '1', APPIMAGE_EXTRACT_AND_RUN: '1', TMPDIR: work, CHECK_WORK: work, ...(process.env.CHECK_ENV ? Object.fromEntries(process.env.CHECK_ENV.split(',').map((x) => x.split('='))) : {}) };
  const r = spawnSync('bwrap', ['--dev-bind', '/', '/', '--unshare-net', '--unshare-pid', '--proc', '/proc', '--die-with-parent',
    'xvfb-run', '-a', '-s', '-screen 0 1400x900x24', process.execPath, fileURLToPath(import.meta.url), '--inside', app], { env, stdio: 'inherit', timeout: 170_000 });
  rmSync(work, { recursive: true, force: true });
  process.exit(r.status ?? 1);
}

const { default: puppeteer } = await import('puppeteer-core');
const work = process.env.CHECK_WORK;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what}: no answer after ${ms / 1000} s`)), ms))]);
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${more ? ` (${more})` : ''}`); return ok; };

// A small site: a page that asks for a 3 MB answer, a second page and a picture.
const big = JSON.stringify({ items: Array.from({ length: 3000 }, (_, i) => ({ i, text: randomBytes(500).toString('hex') })) });
const site = createServer((q, a) => {
  if (q.url === '/big.json') { a.setHeader('content-type', 'application/json'); a.end(big); return; }
  a.setHeader('content-type', 'text/html; charset=utf-8');
  if (q.url === '/') a.end('<!doctype html><title>First</title><h1>First page</h1><a href="/two">two</a><script>fetch("/big.json").then((r) => r.json()).then((d) => { document.body.append(` ${d.items.length} items`); });</script>');
  else if (q.url === '/two') a.end('<!doctype html><title>Second</title><h1>Second page</h1>');
  else { a.statusCode = 404; a.end(); }
});
await new Promise((r) => site.listen(8090, '127.0.0.1', r));

let port = 9333;
async function startApp() {
  port++;
  const child = spawn(app, ['--no-sandbox', '--disable-gpu', `--user-data-dir=${join(work, 'data')}`, `--remote-debugging-port=${port}`], { stdio: 'ignore', detached: true });
  const gone = new Promise((r) => child.on('exit', () => r(true)));
  for (let i = 0; i < 80; i++) {
    try {
      const b = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null });
      for (const page of await b.pages()) if (await page.evaluate(() => !!window.electron?.firefoxOpen).catch(() => false)) return { page, child, gone };
      await b.disconnect();
    } catch { /* not up yet */ }
    await wait(300);
  }
  throw new Error('File Lens did not start.');
}
// Closing the window ends File Lens on Linux, the way a person quits it.
const quit = async (a) => { await a.page.close().catch(() => undefined); return Promise.race([a.gone, wait(12_000).then(() => false)]); };
const call = (a, name, ms, ...args) => within(a.page.evaluate((n, x) => window.electron[n](...x), name, args), ms, name).catch((e) => ({ ok: false, error: e.message }));
const scan = (a) => call(a, 'websiteCapture', 70_000, 'http://127.0.0.1:8090/', 5, 2, undefined, 'firefox', false, false);
function checkScan(name, r) {
  if (!check(`${name}: the scan finishes`, r.ok, r.ok ? `${r.result.pages.length} pages, ${r.result.requests.length} requests` : r.error)) return;
  check(`${name}: both pages are in it`, r.result.pages.length === 2);
  const har = JSON.parse(readFileSync(join(r.result.folder, 'network.har'), 'utf8'));
  const e = har.log.entries.find((x) => x.request.url.endsWith('/big.json')); const c = e?.response?.content;
  const body = c?.text === undefined ? '' : c.encoding === 'base64' ? Buffer.from(c.text, 'base64').toString('utf8') : c.text;
  const sha = (x) => createHash('sha256').update(x).digest('hex');
  check(`${name}: the 3 MB answer is saved whole in network.har`, sha(body) === sha(big), `${body.length.toLocaleString('en-US')} of ${big.length.toLocaleString('en-US')} characters`);
}
/** The person's own Firefox, started with the control switch. */
async function startFirefox(name) {
  const profile = join(work, name); mkdirSync(profile, { recursive: true });
  const child = spawn('firefox', ['--no-remote', '--profile', profile, '--remote-debugging-port', '9222', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await fetch('http://127.0.0.1:9222/'); break; } catch { await wait(300); } }
  return child;
}
const takeControl = () => within(puppeteer.connect({ browserWSEndpoint: 'ws://127.0.0.1:9222/session', protocol: 'webDriverBiDi' }), 10_000, 'connect');

try {
  // A launcher that already has the switch, so File Lens does not stop to ask whether it may set one up.
  const system = ['/usr/share/applications/firefox.desktop', '/usr/share/applications/firefox-esr.desktop'].find((p) => existsSync(p));
  if (system) {
    const mine = join(process.env.HOME, '.local', 'share', 'applications'); mkdirSync(mine, { recursive: true });
    copyFileSync(system, join(mine, basename(system)));
    writeFileSync(join(mine, basename(system)), readFileSync(system, 'utf8').split('\n').map((l) => (l.startsWith('Exec=') ? 'Exec=firefox --remote-debugging-port 9222 %u' : l)).join('\n'));
  }
  let a = await startApp();
  await a.page.waitForSelector('.wb-version', { timeout: 10_000 }).catch(() => undefined);
  console.log(`File Lens ${await a.page.evaluate(() => document.querySelector('.wb-version')?.textContent ?? '(version not shown)')}`);

  // 1. File Lens's own separate Firefox.
  const opened = await call(a, 'firefoxOpen', 40_000);
  if (check('Separate Firefox: opens', opened.ok, opened.error)) {
    checkScan('Separate Firefox', await scan(a));
    check('Separate Firefox: closes again', (await call(a, 'firefoxClose', 15_000)).ok);
  }

  // 2. "Use my Firefox": each reason for a failure is told apart.
  const none = await call(a, 'firefoxMine', 20_000);
  check('My Firefox not running: says what to do', !none.ok && /Close Firefox completely|control switch/.test(none.error), none.error?.slice(0, 90));
  let mine = await startFirefox('mine');
  const other = await takeControl();
  const busy = await call(a, 'firefoxMine', 20_000);
  check('Another program controls my Firefox: says so', !busy.ok && /Another program is already controlling Firefox/.test(busy.error), busy.error?.slice(0, 90));
  await other.disconnect(); await wait(500);

  // 3. "Use my Firefox": connect, scan, quit File Lens, and Firefox is free again and still open.
  const joined = await call(a, 'firefoxMine', 20_000);
  if (check('My Firefox: connects', joined.ok, joined.error)) checkScan('My Firefox', await scan(a));
  const from = Date.now();
  check('File Lens quits while it holds my Firefox', await quit(a), `${((Date.now() - from) / 1000).toFixed(1)} s`);
  check('My Firefox stays open', mine.exitCode === null);
  const free = await takeControl().then(async (b) => { await b.disconnect(); return ''; }, (e) => e.message.split('\n')[0]);
  check('My Firefox is free for the next program', !free, free);

  // 4. A new File Lens can use the same Firefox straight away.
  a = await startApp();
  const again = await call(a, 'firefoxMine', 20_000);
  check('File Lens opened again connects to the same Firefox', again.ok, again.error);
  check('File Lens quits again', await quit(a));
  mine.kill();
} catch (e) { failed++; console.log(`FAIL  ${e.message}`); }
site.close();
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
