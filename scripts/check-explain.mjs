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
 * Checks "Explain this" from the button to the page: a real File Lens opens a program, a web recording and a website study,
 * and a real PlainSight shows the answers and what is under them.
 *
 *   node scripts/check-explain.mjs <File Lens program> <PlainSight program> [folder for pictures]
 *
 * Linux only; needs google-chrome, bwrap and xvfb-run. Everything runs in its own sealed network, home folder and screen, so
 * the person's own File Lens, PlainSight and scans are never touched and nothing reaches the internet.
 */
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const inside = process.argv[2] === '--inside';
const [app, plainsight, pictures] = process.argv.slice(inside ? 3 : 2).map((p) => resolve(p));

if (!inside) {
  if (process.platform !== 'linux' || !app || !plainsight || !existsSync(app) || !existsSync(plainsight)) { console.error('Usage (Linux): node scripts/check-explain.mjs <File Lens program> <PlainSight program> [folder for pictures]'); process.exit(2); }
  const work = mkdtempSync(join(tmpdir(), 'filelens-explain-check-'));
  for (const d of ['home', 'run']) mkdirSync(join(work, d)); chmodSync(join(work, 'run'), 0o700);
  // PlainSight's window gets a door for this check, on the port named in the file "port".
  writeFileSync(join(work, 'chrome'), `#!/bin/bash\nexec google-chrome --no-sandbox --disable-gpu --remote-debugging-port="$(cat "${work}/port")" "$@"\n`, { mode: 0o755 });
  const env = { PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: join(work, 'home'), XDG_RUNTIME_DIR: join(work, 'run'), DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent',
    TMPDIR: work, CHECK_WORK: work, CHROME_BIN: join(work, 'chrome'), PLAINSIGHT_BIN: plainsight, ...(process.env.CHECK_APP ? { CHECK_APP: process.env.CHECK_APP } : {}) };
  const r = spawnSync('bwrap', ['--dev-bind', '/', '/', '--unshare-net', '--unshare-pid', '--proc', '/proc', '--die-with-parent',
    'xvfb-run', '-a', '-s', '-screen 0 1500x1300x24', process.execPath, fileURLToPath(import.meta.url), '--inside', app, plainsight, ...(pictures ? [pictures] : [])], { env, stdio: 'inherit', timeout: 110_000 });
  rmSync(work, { recursive: true, force: true });
  process.exit(r.status ?? 1);
}

const { default: puppeteer } = await import('puppeteer-core');
const work = process.env.CHECK_WORK;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${more ? ` (${more})` : ''}`); return ok; };
const until = async (what, f, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(200)) { const r = await f().catch(() => null); if (r) return r; } throw new Error(`${what}: not after ${ms / 1000} s`); };
const text = (p, q) => p.evaluate((s) => document.querySelector(s)?.innerText ?? '', q);
const picture = async (p, name) => { if (pictures) { mkdirSync(pictures, { recursive: true }); await p.screenshot({ path: join(pictures, `${name}.png`) }); } };

/** File Lens's window. CHECK_APP is the folder of a File Lens that is not packaged. */
const child = spawn(app, [...(process.env.CHECK_APP ? [process.env.CHECK_APP] : []), '--no-sandbox', '--disable-gpu', `--user-data-dir=${join(work, 'data')}`, '--remote-debugging-port=9400'], { stdio: 'ignore' });
const lens = await until('File Lens starts', async () => {
  const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9400', defaultViewport: null });
  for (const p of await b.pages()) if (await p.evaluate(() => !!window.electron?.explainOpen).catch(() => false)) return p;
  await b.disconnect(); return null;
});
let port = 9500;
const command = async (line) => { await lens.bringToFront(); const box = await until('the command line', () => lens.$('input[placeholder^="type a command"]')); await box.click({ clickCount: 3 }); await box.type(line); await box.press('Enter'); };
const press = (p, label) => p.evaluate((l) => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === l && x.offsetParent && !x.disabled); b?.click(); return !!b; }, label);
/** Presses "Explain this" and gives PlainSight's page. */
async function explain() {
  port++; writeFileSync(join(work, 'port'), String(port)); const from = Date.now();
  await until('the button', () => press(lens, 'Explain this'));
  const page = await until('PlainSight opens', async () => {
    const b = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null });
    const p = (await b.pages()).find((x) => x.url().startsWith('http://127.0.0.1')); if (p && (await p.$$('.q')).length) return p;
    await b.disconnect(); return null;
  });
  page.took = ((Date.now() - from) / 1000).toFixed(1); return page;
}
const ready = (p) => until('the page', () => p.evaluate(() => document.querySelector('progress').hidden));

try {
  if (existsSync('/usr/bin/ssh')) {
    await command('open /usr/bin/ssh'); const p = await explain();
    check('a program: its answers open in PlainSight', (await text(p, 'h1')) === 'ssh' && (await p.$$('.q')).length === 6, `${p.took} s after the press`);
    check('a program: the introduction', (await text(p, '.intro')) === 'A program for Linux computers. It can use the network, start other programs and use encryption. Nothing was run to make this page.');
    await until('the note in File Lens', () => lens.evaluate(() => document.body.innerText.includes('Opened in PlainSight.')));
    await picture(lens, 'file-lens-program'); await picture(p, 'program-answers');
    const from = Date.now(); await press(p, 'See the recovered code'); await ready(p); await wait(300);
    const early = await text(p, '#notice'); if (early) check('a program: says the code is not ready yet', early.includes('still recovering'));
    const path = await until('the recovered code', async () => { if (/\.c$/.test(await text(p, '#path'))) return text(p, '#path'); await press(p, 'See the recovered code'); await ready(p); await wait(700); return null; }, 60_000);
    check('a program: its recovered code opens at main', /code\/[0-9a-f]+_main\.c$/.test(path), `${((Date.now() - from) / 1000).toFixed(1)} s later, ${path.split('/').pop()}`);
    check('a program: the code is not called the original', (await p.evaluate(() => document.querySelector('#source small').textContent)).startsWith('Recovered C'));
    await picture(p, 'program-code'); await p.browser().close();
  }
  const har = { log: { version: '1.2', creator: { name: 'check', version: '1' }, entries: [{ startedDateTime: '2026-01-01T00:00:00Z', time: 1, request: { method: 'GET', url: 'https://a.test/x?q=1', headers: [], queryString: [{ name: 'q', value: '1' }] }, response: { status: 200, headers: [], content: { mimeType: 'text/plain', text: 'hello', size: 5 } } }] } };
  writeFileSync(join(work, 'home', 'saved.har'), JSON.stringify(har));
  await command(`open ${join(work, 'home', 'saved.har')}`); await until('the recording', () => lens.evaluate(() => document.body.innerText.includes('saved.har')));
  {
    const p = await explain(); check('a recording: its answers open in PlainSight', (await text(p, 'h1')) === 'a.test' && (await p.$$('.q')).length === 6, `${p.took} s after the press`);
    await press(p, 'See the whole recording'); await until('the recording opens', async () => /saved\.har$/.test(await text(p, '#path')));
    check('a recording: the whole of it opens underneath', true); await p.browser().close();
  }
  const mode = (m) => lens.evaluate((x) => window.electron.setSettings({ readMode: x }), m);
  await mode('clean'); const no = await lens.evaluate((f) => window.electron.explainOpen(f).then(() => 'opened', (e) => e.message), join(work, 'home', 'saved.har'));
  check('clean room refuses', no.includes('Clean room is on'), no.replace(/^.*Error: /, '')); await mode('deep');

  const site = createServer((q, a) => { a.setHeader('content-type', q.url === '/data?id=7' ? 'application/json' : 'text/html'); a.end(q.url === '/data?id=7' ? '{"ok":true}' : '<!doctype html><title>Site</title><h1>Hello</h1><script>fetch("/data?id=7")</script>'); });
  await new Promise((r) => site.listen(8091, '127.0.0.1', r));
  const c = await lens.evaluate(() => window.electron.websiteCapture('http://127.0.0.1:8091/', 1, 0, undefined, 'chrome', false, false));
  if (check('a website study is made', c.ok, c.error ?? '')) {
    const file = join(c.result.folder, 'network.har'); port++; writeFileSync(join(work, 'port'), String(port));
    const r = await lens.evaluate((f) => window.electron.explainOpen(f), file); check('a website study: its recording is explained', r.ok, r.error ?? '');
    const x = JSON.parse(readFileSync(r.result.answers, 'utf8')); check('a website study: the answers name the site', x.title === '127.0.0.1:8091' || x.title === '127.0.0.1', x.intro);
  }
} catch (e) { check('the check ran to its end', false, e.message); await picture(lens, 'stopped-here').catch(() => undefined); }
child.kill(); await wait(500);
console.log(failed ? `${failed} failed` : 'All passed'); process.exit(failed ? 1 : 0);
