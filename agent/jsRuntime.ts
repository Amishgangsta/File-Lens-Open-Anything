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
 * Watching JavaScript while it runs: list the inspectable targets of a program started with --inspect (Node,
 * Electron) or a browser started with --remote-debugging-port, and watch one for a set time. Only loopback addresses.
 * Passive: nothing is evaluated in the program, nothing is paused, clicked or navigated. Coverage (which functions ran)
 * is optional because switching it on resets the program's counters and slows it a little.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { summariseWatch, scriptPath, isInternalScript, type RuntimeTarget, type RuntimeWatch } from '../src/core/jsRuntime';

export const watchesDir = () => join(homedir(), '.config', 'filelens', 'runtime-watches');
type P = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** host:port of a local inspector. Bare ports are allowed; anything not on this computer is refused. */
export function loopbackEndpoint(ep: string | number | undefined, fallback = 9229): string {
  let s = String(ep ?? fallback).trim().replace(/^(https?|wss?):\/\//, '').replace(/\/.*$/, '');
  if (/^\d+$/.test(s)) s = `127.0.0.1:${s}`;
  const m = /^(\[::1\]|127\.\d+\.\d+\.\d+|localhost):(\d{1,5})$/i.exec(s);
  if (!m) throw new Error(`${ep}: only an inspector on this computer can be watched (127.0.0.1:<port>, localhost:<port> or [::1]:<port>).`);
  return s;
}
async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return await r.json() as T;
}
/** Inspectable targets: pages, workers, iframes, Node programs. */
export async function listRuntimeTargets(endpoint?: string | number) {
  const ep = loopbackEndpoint(endpoint);
  let targets: P[];
  try { targets = await getJson<P[]>(`http://${ep}/json/list`); } catch (e) { throw new Error(`Nothing to watch at ${ep} (${e instanceof Error ? e.message : String(e)}). Start the program with --inspect=127.0.0.1:${ep.split(':').pop()} (Node, Electron) or the browser with --remote-debugging-port=${ep.split(':').pop()}.`); }
  const version = await getJson<P>(`http://${ep}/json/version`).catch(() => ({} as P));
  return { endpoint: ep, product: version.Browser ?? (version['Protocol-Version'] ? `${version.Browser ?? 'Node'} (protocol ${version['Protocol-Version']})` : undefined), targets: targets.map((t): RuntimeTarget => ({ id: String(t.id), type: String(t.type ?? 'node'), title: String(t.title ?? ''), url: String(t.url ?? ''), webSocketDebuggerUrl: t.webSocketDebuggerUrl, attached: t.attached })) };
}

class Cdp {
  private n = 0; private wait = new Map<number, { ok: (v: P) => void; bad: (e: Error) => void }>(); listeners: ((method: string, params: P) => void)[] = [];
  constructor(private ws: WebSocket) {
    ws.addEventListener('message', (ev) => { const m = JSON.parse(String(ev.data)) as P; if (m.id !== undefined) { const w = this.wait.get(m.id); this.wait.delete(m.id); if (m.error) w?.bad(new Error(`${m.error.message ?? 'error'}`)); else w?.ok(m.result ?? {}); } else for (const l of this.listeners) l(m.method, m.params ?? {}); });
    ws.addEventListener('close', () => { for (const w of this.wait.values()) w.bad(new Error('The program closed the connection.')); this.wait.clear(); });
  }
  static open(url: string): Promise<Cdp> { return new Promise((ok, bad) => { const ws = new WebSocket(url); const t = setTimeout(() => { bad(new Error('Could not connect to the inspector in 5 s.')); try { ws.close(); } catch { /* closed */ } }, 5000); ws.addEventListener('open', () => { clearTimeout(t); ok(new Cdp(ws)); }); ws.addEventListener('error', () => { clearTimeout(t); bad(new Error(`Could not connect to ${url}.`)); }); }); }
  send(method: string, params: P = {}, ms = 15000): Promise<P> { const id = ++this.n; return new Promise((ok, bad) => { this.wait.set(id, { ok, bad }); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.wait.delete(id)) bad(new Error(`${method} timed out`)); }, ms); }); }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const where = (p: P | undefined) => p ? `${p.url || p.scriptId || ''}${p.lineNumber !== undefined ? `:${p.lineNumber + 1}` : ''}${p.columnNumber !== undefined ? `:${p.columnNumber + 1}` : ''}` : undefined;
const argText = (a: P) => a.value !== undefined ? (typeof a.value === 'string' ? a.value : JSON.stringify(a.value)) : a.unserializableValue ?? a.description ?? `(${a.type}${a.subtype ? ` ${a.subtype}` : ''})`;

/** Watch one target for `seconds`. Saves watch.json and the scripts (unless save is false). */
export async function watchRuntime(endpoint?: string | number, o: { target?: string; seconds?: number; coverage?: boolean; save?: boolean; out?: string; onProgress?: (s: string) => void } = {}): Promise<RuntimeWatch> {
  const list = await listRuntimeTargets(endpoint); const want = o.target;
  const t = want ? list.targets.find((x) => x.id === want || x.url === want || x.title === want) : list.targets.find((x) => x.type === 'page') ?? list.targets.find((x) => x.type === 'node') ?? list.targets[0];
  if (!t) throw new Error(want ? `No target ${want} at ${list.endpoint} (targets: ${list.targets.map((x) => `${x.id} ${x.type} ${x.url}`).join('; ')}).` : `No targets at ${list.endpoint}.`);
  if (!t.webSocketDebuggerUrl) throw new Error(`Target ${t.id} has no inspector address (another debugger may be attached).`);
  const seconds = Math.max(1, Math.min(600, o.seconds ?? 10)); const t0 = Date.now(); const at = () => Date.now() - t0;
  const w: RuntimeWatch = { endpoint: list.endpoint, target: t, product: list.product, started: new Date().toISOString(), seconds, coverageOn: !!o.coverage, contexts: [], scripts: [], console: [], exceptions: [], requests: [], websockets: [], notes: [] };
  const reqs = new Map<string, RuntimeWatch['requests'][number]>(); const sockets = new Map<string, RuntimeWatch['websockets'][number]>();
  const c = await Cdp.open(t.webSocketDebuggerUrl);
  c.listeners.push((m, p) => {
    switch (m) {
      case 'Runtime.executionContextCreated': w.contexts.push({ id: p.context.id, origin: p.context.origin ?? '', name: p.context.name ?? '', at: at() }); break;
      case 'Debugger.scriptParsed': w.scripts.push({ scriptId: p.scriptId, url: p.url ?? '', context: p.executionContextId, length: p.length ?? 0, lines: (p.endLine ?? 0) + 1, v8hash: p.hash, isModule: p.isModule, sourceMapURL: p.sourceMapURL || undefined, at: at() }); break;
      case 'Runtime.consoleAPICalled': {
        // On attach the program replays log lines written before the watch: kept apart, so the timeline stays true.
        if (typeof p.timestamp === 'number' && p.timestamp < t0 - 50) { w.earlierConsole = (w.earlierConsole ?? 0) + 1; if ((w.earlierConsole ?? 0) > 200) break; }
        if (w.console.length < 2000) w.console.push({ type: p.type, text: (p.args ?? []).map(argText).join(' ').slice(0, 2000), where: where(p.stackTrace?.callFrames?.[0]), at: typeof p.timestamp === 'number' && p.timestamp < t0 - 50 ? -1 : at() }); break;
      }
      case 'Runtime.exceptionThrown': if (w.exceptions.length < 500) { const d = p.exceptionDetails ?? {}; w.exceptions.push({ text: String(d.exception?.description ?? d.text ?? 'exception').slice(0, 2000), where: where(d), at: at() }); } break;
      case 'Log.entryAdded': { const before = typeof p.entry.timestamp === 'number' && p.entry.timestamp < t0 - 50; if (before) w.earlierConsole = (w.earlierConsole ?? 0) + 1;
        if (w.console.length < 2000) w.console.push({ type: `browser ${p.entry.level}`, text: String(p.entry.text ?? '').slice(0, 2000), where: p.entry.url, at: before ? -1 : at() }); break; }
      case 'Network.requestWillBeSent': { const r = { method: p.request.method, url: p.request.url, type: p.type, at: at() }; reqs.set(p.requestId, r); if (w.requests.length < 5000) w.requests.push(r); break; }
      case 'Network.responseReceived': { const r = reqs.get(p.requestId); if (r) r.status = p.response.status; break; }
      case 'Network.loadingFailed': { const r = reqs.get(p.requestId); if (r) r.failed = p.errorText; break; }
      case 'Network.webSocketCreated': { const s = { url: p.url, sent: 0, received: 0, samples: [] }; sockets.set(p.requestId, s); w.websockets.push(s); break; }
      case 'Network.webSocketFrameSent': case 'Network.webSocketFrameReceived': { const s = sockets.get(p.requestId); if (!s) break; const dir = m.endsWith('Sent') ? 'sent' : 'received'; s[dir]++; if (s.samples.length < 50) s.samples.push({ dir, text: String(p.response?.payloadData ?? '').slice(0, 500), at: at() }); break; }
    }
  });
  try {
    await c.send('Runtime.enable'); await c.send('Debugger.enable', { maxScriptsCacheSize: 100_000_000 });
    for (const d of ['Network.enable', 'Log.enable']) await c.send(d).catch(() => { if (d === 'Network.enable') w.notes.push('This target does not report network requests (Node needs --experimental-network-inspection).'); });
    if (o.coverage) { try { await c.send('Profiler.enable'); await c.send('Profiler.startPreciseCoverage', { callCount: true, detailed: false }); } catch (e) { w.notes.push(`Coverage not available: ${e instanceof Error ? e.message : String(e)}`); w.coverageOn = false; } }
    o.onProgress?.(`watching ${t.type} ${t.url || t.title} for ${seconds} s`);
    await sleep(seconds * 1000);
    if (w.coverageOn) {
      try {
        const cov = await c.send('Profiler.takePreciseCoverage'); await c.send('Profiler.stopPreciseCoverage').catch(() => undefined);
        w.notes.push('Coverage lists the functions the program had compiled; functions it never touched may not be listed at all.');
        w.coverage = (cov.result as P[]).filter((s) => s.url && !isInternalScript(s.url)).map((s) => { const fns = (s.functions as P[]).filter((f) => f.functionName || f.ranges?.[0]?.startOffset > 0); const ran = fns.filter((f) => f.ranges?.[0]?.count > 0);
          return { url: s.url, functions: fns.length, ran: ran.length, ranNames: [...new Set(ran.map((f) => f.functionName || '(anonymous)'))].slice(0, 200), notRun: [...new Set(fns.filter((f) => !(f.ranges?.[0]?.count > 0)).map((f) => f.functionName || '(anonymous)'))].slice(0, 200) }; });
      } catch (e) { w.notes.push(`Coverage could not be read: ${e instanceof Error ? e.message : String(e)}`); }
    }
    // Every script's code (the program's own), fingerprinted; saved so it can be opened with the JavaScript tools.
    const folder = o.save === false ? undefined : o.out ?? newFolder(`${t.type}-${(t.url || t.title).replace(/^[a-z]+:\/\//, '').slice(0, 60)}`);
    let total = 0; const names = new Set<string>();
    for (const s of w.scripts) {
      if (isInternalScript(s.url) && s.url) continue; if (total > 200 * 1024 * 1024) { s.note = 'not read: size limit'; continue; }
      try {
        const src = await c.send('Debugger.getScriptSource', { scriptId: s.scriptId }); const text = String(src.scriptSource ?? ''); total += text.length;
        s.sha256 = createHash('sha256').update(text).digest('hex');
        if (folder && s.url) { let rel = (scriptPath(s.url) || `script-${s.scriptId}.js`).replace(/\.\.+/g, '_').replace(/[^\w./@-]+/g, '_'); if (!/\.[cm]?js$/i.test(rel)) rel += '.js'; let r2 = rel, k = 1; while (names.has(r2)) r2 = rel.replace(/(\.[cm]?js)$/i, `~${++k}$1`); names.add(r2); const f = join(folder, 'scripts', r2); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); s.file = `scripts/${r2}`; }
      } catch (e) { s.note = `code not read: ${e instanceof Error ? e.message : String(e)}`; }
    }
    if (folder) { w.folder = folder; writeFileSync(join(folder, 'watch.json'), JSON.stringify(w, null, 1)); writeFileSync(join(folder, 'SUMMARY.txt'), `${summariseWatch(w).join('\n')}\n`); }
  } finally {
    for (const d of ['Debugger.disable', 'Runtime.disable', 'Network.disable', 'Log.disable', 'Profiler.disable']) await c.send(d, {}, 3000).catch(() => undefined);
    c.close();
  }
  return w;
}
function newFolder(name: string) { const base = join(watchesDir(), `${name.replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}`); mkdirSync(base, { recursive: true }); return base; }
/** Saved watches, newest first. */
export function listWatches() {
  const d = watchesDir(); if (!existsSync(d)) return [];
  return readdirSync(d).filter((n) => existsSync(join(d, n, 'watch.json'))).map((n) => { try { const w = JSON.parse(readFileSync(join(d, n, 'watch.json'), 'utf8')) as RuntimeWatch; return { name: n, folder: join(d, n), started: w.started, target: `${w.target.type} ${w.target.url || w.target.title}`, scripts: w.scripts.length, requests: w.requests.length }; } catch { return { name: n, folder: join(d, n), started: '', target: '?', scripts: 0, requests: 0 }; } }).sort((a, b) => b.started.localeCompare(a.started));
}
export function loadWatch(ref: string): RuntimeWatch {
  const cands = [ref, join(ref, 'watch.json'), join(watchesDir(), ref, 'watch.json')]; const f = cands.find((x) => existsSync(x) && x.endsWith('watch.json'));
  if (!f) throw new Error(`No saved watch at ${ref} (give its folder, its watch.json or a name from js-watches).`);
  const w = JSON.parse(readFileSync(f, 'utf8')) as RuntimeWatch; w.folder = dirname(f); return w;
}
