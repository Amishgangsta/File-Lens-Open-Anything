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
 * Desktop app (local): a small web server on 127.0.0.1 with a one-time key, serving the light-table
 * page and a JSON API over the same core the command line uses. Cases live under the selected cases folder.
 */
import { cleanRoomOn } from '../../../agent/settingsStore';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, mkdirSync, lstatSync, statSync } from 'node:fs';
import { join, resolve, basename, extname } from 'node:path';
import { homedir } from 'node:os';
import { spawn } from 'node:child_process';
import { createCase, openCase, addTarget, targets, evidence, timeline, checkIntegrity, runRecipe } from '../core/case';
import { readCustody } from '../core/custody';
import { allPlugins } from '../core/plugins';
import { loadRecipes, findRecipe } from '../core/recipes';
import { writeReport } from '../core/report';
import { DEEP_LENS_VERSION } from '../core/evidence';
import { imageDrive, systemDisk } from '../core/imaging';
import { runTool } from '../core/tools';
import { registerBuiltins } from '../plugins/index';

type Job = { id: string; case: string; device: string; state: 'running' | 'done' | 'failed'; progress: string; started: string; ended?: string; message?: string; result?: unknown };

/** Drives attached to this computer, for the "Copy a drive" panel. */
async function listDrives(root: string) {
  const r = await runTool('lsblk', ['-J', '-b', '-d', '-o', 'NAME,PATH,MODEL,SERIAL,SIZE,TRAN,TYPE,RM,RO']);
  const sys = await systemDisk();
  const drives = [];
  for (const d of JSON.parse(r.stdout).blockdevices as Record<string, unknown>[]) {
    if (/^\/dev\/zram/.test(String(d.path))) continue;
    if ((d.type !== 'disk' || /^\/dev\/loop/.test(String(d.path))) && !(process.env.DEEPLENS_TEST_LOOP && d.type === 'loop')) continue;   // virtual drives only in tests
    const parts = await runTool('lsblk', ['-J', '-b', '-o', 'PATH,FSTYPE,LABEL,SIZE,MOUNTPOINTS', String(d.path)]);
    const flat: { path: string; fstype?: string; label?: string; size: number; mountpoints?: (string | null)[] }[] = [];
    const walk = (x: { children?: unknown[] } & Record<string, unknown>) => { flat.push(x as never); for (const c of (x.children ?? []) as typeof x[]) walk(c); };
    for (const x of JSON.parse(parts.stdout).blockdevices) walk(x);
    drives.push({
      path: d.path, model: String(d.model ?? '').trim(), serial: String(d.serial ?? '').trim(), size: Number(d.size), transport: d.tran ?? '', removable: !!d.rm,
      system: d.path === sys,
      parts: flat.filter((x) => x.path !== d.path).map((x) => ({ path: x.path, fstype: x.fstype ?? '', label: x.label ?? '', size: Number(x.size), mounted: (x.mountpoints ?? []).filter(Boolean) })),
    });
  }
  const free = Number((await runTool('df', ['-B1', '--output=avail', root])).stdout.trim().split('\n').pop());
  const sudo = process.getuid?.() === 0 || (await runTool('sudo', ['-n', 'true'])).code === 0;
  return { drives, free, sudo };
}

import { PAGE_HTML } from './page';

/** Clean room: the page can be open from before; what it asks for is refused like everywhere else. */
export const DEEP_LENS_REFUSED = 'Clean room is on: Deep Lens examines targets from the inside, so it is not used. Switch to Deep in the title bar of File Lens to allow it.';
export function startUi(opts: { root?: string; port?: number; open?: boolean } = {}): Promise<{ link: string; root: string; close: () => void }> {
  registerBuiltins();
  const root = resolve(opts.root ?? join(homedir(), 'Documents', 'DeepLens-cases'));
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const key = randomBytes(16).toString('hex');
  const jobs = new Map<string, Job>();
  // The colon cannot occur in an ordinary case ID. Never infer identity from a title.
  const previous = opts.root === undefined ? join(homedir(), 'DeepLens-cases') : undefined;
  const prefix = 'previous:';
  const isFolder = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
  const caseDir = (name: unknown, creating = false) => {
    const id = String(name ?? '');
    const old = id.startsWith(prefix);
    const n = old ? id.slice(prefix.length) : id;
    if (!/^[\w .-]{1,80}$/.test(n) || n.startsWith('.')) throw new Error('case name: letters, digits, space, dot, dash, underscore');
    if (old) {
      if (creating || !previous || !isFolder(previous) || !isFolder(join(previous, n)) || !existsSync(join(previous, n, 'case.json'))) {
        throw new Error('Unknown previous study. New studies belong in the current cases folder.');
      }
      return join(previous, n);
    }
    return join(root, n);
  };
  const listCases = (folder: string, old: boolean) => {
    return readdirSync(folder, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(folder, d.name, 'case.json')))
      .map(({ name }) => {
        const path = join(folder, name);
        return { ...openCase(path), dir: old ? prefix + name : name, previous: old, targets: targets(path).length };
      });
  };
  const send = (res: ServerResponse, code: number, body: unknown, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(type === 'application/json' ? JSON.stringify(body) : body as string);
  };
  const body = (req: IncomingMessage): Promise<Record<string, unknown>> => new Promise((ok, bad) => {
    let s = ''; req.on('data', (c) => { s += c; if (s.length > 1e6) req.destroy(); });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.searchParams.get('key') !== key && req.headers['x-deeplens-key'] !== key) return send(res, 403, 'Open Deep Lens with the link it printed (it carries a one-time key).', 'text/plain');
      const host = req.headers.host ?? '';
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return send(res, 403, 'bad host', 'text/plain');
      const p = url.pathname;
      if (p !== '/' && cleanRoomOn()) return send(res, 403, { error: DEEP_LENS_REFUSED });
      if (p === '/') return send(res, 200, PAGE_HTML.replace('__KEY__', key).replace('__VERSION__', DEEP_LENS_VERSION), 'text/html; charset=utf-8');
      if (p === '/api/meta') return send(res, 200, { root, version: DEEP_LENS_VERSION, plugins: allPlugins().map(({ id, name, auto, describes }) => ({ id, name, auto, describes })), recipes: loadRecipes() });
      if (p === '/api/cases') {
        const cases = listCases(root, false);
        if (previous && isFolder(previous)) cases.push(...listCases(previous, true));
        return send(res, 200, cases);
      }
      if (p === '/api/drives') return send(res, 200, await listDrives(root));
      if (p === '/api/jobs') return send(res, 200, [...jobs.values()]);
      if (p === '/api/case') {
        const dir = caseDir(url.searchParams.get('case'));
        return send(res, 200, { info: openCase(dir), targets: targets(dir), evidence: evidence(dir), timeline: timeline(dir).map((e) => e.id), custody: readCustody(join(dir, 'custody.jsonl')), reports: readdirSync(join(dir, 'reports')).filter((f) => f.endsWith('.html')).sort().reverse() });
      }
      if (p === '/api/report-file') {
        const dir = caseDir(url.searchParams.get('case')), f = basename(String(url.searchParams.get('file')));
        if (extname(f) !== '.html' || !existsSync(join(dir, 'reports', f))) return send(res, 404, 'no such report', 'text/plain');
        return send(res, 200, readFileSync(join(dir, 'reports', f), 'utf8'), 'text/html; charset=utf-8');
      }
      if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
      const b = await body(req);
      const dir = caseDir(b.case, p === '/api/new');
      if (p === '/api/new') return send(res, 200, createCase(dir, String(b.title || b.case)));
      if (p === '/api/add') { const path = String(b.path ?? ''); if (!existsSync(path) || !statSync(path)) throw new Error(`not found: ${path}`); return send(res, 200, await addTarget(dir, path)); }
      if (p === '/api/recipe') { const r = findRecipe(String(b.recipe)); if (!r) throw new Error('no such recipe'); return send(res, 200, await runRecipe(dir, r, String(b.target), (b.settings ?? {}) as Record<string, Record<string, unknown>>)); }
      if (p === '/api/image') {
        const device = String(b.device ?? '');
        const known = (await listDrives(resolve(dir, '..'))).drives.find((d) => d.path === device);
        if (!known) throw new Error(`not an attached drive: ${device}`);
        if (known.system) throw new Error(`${device} holds the running system; Deep Lens will not image it`);
        if ([...jobs.values()].some((j) => j.state === 'running')) throw new Error('a drive copy is already running; wait for it to finish');
        openCase(dir);
        const job: Job = { id: randomBytes(4).toString('hex'), case: String(b.case), device, state: 'running', progress: 'starting', started: new Date().toISOString() };
        jobs.set(job.id, job);
        imageDrive(dir, device, { sparse: b.sparse === true, allowMounted: false, onProgress: (x) => { job.progress = x; } })
          .then((r) => { job.state = 'done'; job.progress = '100%'; job.result = { image: r.added[0]?.ref.name, sha256: r.added[0]?.ref.sha256, complete: r.complete, badBytes: r.badBytes, runs: r.runs.map((x) => ({ plugin: x.plugin, summary: x.summary, skipped: x.skipped, error: x.error })) }; })
          .catch((e) => { job.state = 'failed'; job.message = e instanceof Error ? e.message : String(e); })
          .finally(() => { job.ended = new Date().toISOString(); });
        return send(res, 200, job);
      }
      if (p === '/api/verify') return send(res, 200, await checkIntegrity(dir));
      if (p === '/api/report') return send(res, 200, await writeReport(dir));
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      return send(res, 400, { error: e instanceof Error ? e.message : String(e) });
    }
  });
  return new Promise((ok) => server.listen(opts.port ?? 0, '127.0.0.1', () => {
    const port = (server.address() as { port: number }).port;
    const link = `http://127.0.0.1:${port}/?key=${key}`;
    if (opts.open !== false) spawn('xdg-open', [link], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    ok({ link, root, close: () => server.close() });
  }));
}
