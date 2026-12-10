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
 * JavaScript while it runs: what a watch of a live Node/Electron program or browser page recorded, matched against
 * what File Lens read from the files (same code, changed code, never loaded, only at runtime), and the addresses
 * found in the code compared with the requests actually made.
 */
import { pathTemplate } from './netrec';

export interface RuntimeTarget { id: string; type: string; title: string; url: string; webSocketDebuggerUrl?: string; attached?: boolean }
export interface RuntimeScript { scriptId: string; url: string; context?: number; length: number; lines: number; v8hash?: string; isModule?: boolean; sourceMapURL?: string; sha256?: string; file?: string; at: number; note?: string }
export interface RuntimeWatch {
  endpoint: string; target: RuntimeTarget; product?: string; started: string; seconds: number; coverageOn: boolean;
  contexts: { id: number; origin: string; name: string; at: number }[];
  scripts: RuntimeScript[];
  /** at = ms after the watch started; -1 = written before the watch (the program replays these on attach). */
  console: { type: string; text: string; where?: string; at: number }[];
  earlierConsole?: number;
  exceptions: { text: string; where?: string; at: number }[];
  requests: { method: string; url: string; type?: string; status?: number; failed?: string; at: number }[];
  websockets: { url: string; sent: number; received: number; samples: { dir: 'sent' | 'received'; text: string; at: number }[] }[];
  coverage?: { url: string; functions: number; ran: number; ranNames: string[]; notRun: string[] }[];
  /** Folder with watch.json and the scripts (scripts/…), when saved. */
  folder?: string;
  notes: string[];
}

/** A script address as a path to compare with files on disk: no scheme, host, query or webpack:// prefix. */
export function scriptPath(url: string): string {
  let p = url.replace(/[?#].*$/, '');
  p = p.replace(/^file:\/\//, '').replace(/^webpack:\/\/[^/]*\//, '').replace(/^[a-z][\w+.-]*:\/\/[^/]*/i, '');
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}
const isInternal = (url: string) => !url || /^(node:|internal\/|electron\/js2c|extensions::|chrome-extension:|devtools:|v8\/|wasm:\/\/)/.test(url) || url.startsWith('evalmachine');

export interface CodeMatchRow { file: string; status: 'same code' | 'different code' | 'not loaded'; runtimeUrl?: string; sha256?: string; runtimeSha256?: string }
/** Match what ran with the files read beforehand. `files` carry a sha256 of each file's text. */
export function matchRuntimeCode(watch: Pick<RuntimeWatch, 'scripts'>, files: { path: string; sha256: string }[]) {
  const rows: CodeMatchRow[] = []; const usedRuntime = new Set<string>();
  const scripts = watch.scripts.filter((s) => !isInternal(s.url));
  const bySha = new Map<string, RuntimeScript[]>(); for (const s of scripts) if (s.sha256) bySha.set(s.sha256, [...(bySha.get(s.sha256) ?? []), s]);
  for (const f of files) {
    const same = bySha.get(f.sha256)?.find((s) => !usedRuntime.has(s.scriptId)) ?? bySha.get(f.sha256)?.[0];
    if (same) { usedRuntime.add(same.scriptId); rows.push({ file: f.path, status: 'same code', runtimeUrl: same.url, sha256: f.sha256 }); continue; }
    const fp = f.path.replace(/\\/g, '/').replace(/^\/+/, '');
    const byPath = scripts.find((s) => { const sp = scriptPath(s.url); return !!sp && (fp.endsWith(sp) || sp.endsWith(fp)) && !usedRuntime.has(s.scriptId); });
    if (byPath) { usedRuntime.add(byPath.scriptId); rows.push({ file: f.path, status: 'different code', runtimeUrl: byPath.url, sha256: f.sha256, runtimeSha256: byPath.sha256 }); continue; }
    rows.push({ file: f.path, status: 'not loaded', sha256: f.sha256 });
  }
  const onlyRuntime = scripts.filter((s) => !usedRuntime.has(s.scriptId)).map((s) => ({ url: s.url || '(no address: eval or inline)', length: s.length, sha256: s.sha256, file: s.file }));
  const count = (st: CodeMatchRow['status']) => rows.filter((r) => r.status === st).length;
  const internal = watch.scripts.length - scripts.length;
  return { rows, onlyAtRuntime: onlyRuntime, totals: { files: files.length, sameCode: count('same code'), differentCode: count('different code'), notLoaded: count('not loaded'), onlyAtRuntime: onlyRuntime.length, runtimeInternal: internal } };
}

/** An address from code or traffic reduced to something comparable: host (if any) and path template. */
export function endpointKey(raw: string): { host?: string; template: string; prefix?: boolean } | null {
  const k = endpointKey0(raw); if (!k) return null;
  // An address the code builds by adding to it ('/api/items/' + id) matches anything below it.
  const bare = raw.trim().replace(/^[`'"]|[`'"]$/g, '').replace(/[?#].*$/, '');
  return bare.length > 1 && bare.endsWith('/') ? { ...k, prefix: true } : k;
}
function endpointKey0(raw: string): { host?: string; template: string } | null {
  let s = raw.trim().replace(/^[`'"]|[`'"]$/g, ''); if (!s || s.length > 2000) return null;
  s = s.replace(/\$\{[^}]*\}/g, '{x}').replace(/:([A-Za-z_]\w*)(?=\/|$)/g, '{x}');
  // A variable in front (`${base}/api/…`) is the server's address: what follows is the path.
  s = s.replace(/^\{x\}(?=\/)/, '');
  try {
    if (/^(https?|wss?):\/\//i.test(s)) { const u = new URL(s.replace(/\{x\}/g, 'X')); return { host: u.host, template: tpl(u.pathname.replace(/\/X(?=\/|$)/g, '/{x}')) }; }
    if (s.startsWith('//')) { const u = new URL(`https:${s.replace(/\{x\}/g, 'X')}`); return { host: u.host, template: tpl(u.pathname.replace(/\/X(?=\/|$)/g, '/{x}')) }; }
  } catch { return null; }
  if (!s.startsWith('/')) { if (/^[\w.-]+\/[\w./{}-]*$/.test(s) && !/\.(js|css|png|svg|jpe?g|gif|woff2?)$/i.test(s)) s = `/${s}`; else return null; }
  return { template: tpl(s.replace(/[?#].*$/, '')) };
}
const tpl = (p: string) => pathTemplate(p).replace(/\{(n|uuid|hex|date|email|token)\}/g, '{x}').replace(/\/+$/, '') || '/';
const segMatch = (a: string, b: string) => { const x = a.split('/'), y = b.split('/'); if (x.length !== y.length) return false; return x.every((s, i) => s === y[i] || s === '{x}' || y[i] === '{x}'); };
/** Static endpoints (from the code) against observed requests (from a watch, a capture or a recording). */
export function compareEndpoints(staticEps: { url: string; file?: string; line?: number }[], observed: { method?: string; url: string }[]) {
  const S = staticEps.flatMap((e) => { const k = endpointKey(e.url); return k ? [{ ...e, key: k }] : []; });
  // Pages, scripts, styles, pictures and fonts the browser loads are not API calls: counted, not compared.
  const ASSET = /\.(html?|[cm]?js|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|wav)$/i;
  let assets = 0;
  const O = observed.flatMap((o) => { const k = endpointKey(o.url); if (!k) return []; if (k.template === '/' || ASSET.test(k.template)) { assets++; return []; } return [{ ...o, key: k }]; });
  const hit = (s: typeof S[number], o: typeof O[number]) => (!s.key.host || !o.key.host || s.key.host === o.key.host) && (segMatch(s.key.template, o.key.template) || (!!s.key.prefix && s.key.template !== '/' && o.key.template.startsWith(`${s.key.template}/`)) || (!s.key.host && o.key.template.endsWith(s.key.template) && s.key.template.split('/').length > 2));
  const confirmed: { static: string; file?: string; line?: number; seen: string[] }[] = [], staticOnly: { static: string; file?: string; line?: number }[] = [];
  const usedO = new Set<number>();
  const seenStatic = new Set<string>();
  for (const s of S) {
    const id = `${s.key.host ?? ''}${s.key.template}`; if (seenStatic.has(id)) continue; seenStatic.add(id);
    const m = O.map((o, i) => ({ o, i })).filter(({ o }) => hit(s, o)); m.forEach(({ i }) => usedO.add(i));
    if (m.length) confirmed.push({ static: s.url, file: s.file, line: s.line, seen: [...new Set(m.map(({ o }) => `${o.method ?? 'GET'} ${o.url}`))].slice(0, 10) });
    else staticOnly.push({ static: s.url, file: s.file, line: s.line });
  }
  const obs = new Map<string, { request: string; count: number }>();
  O.forEach((o, i) => { if (usedO.has(i)) return; const k = `${o.method ?? 'GET'} ${o.key.host ?? ''}${o.key.template}`; const v = obs.get(k) ?? { request: k, count: 0 }; v.count++; obs.set(k, v); });
  return { confirmed, staticOnly, observedOnly: [...obs.values()].sort((a, b) => b.count - a.count), totals: { static: seenStatic.size, confirmed: confirmed.length, staticOnly: staticOnly.length, observedOnly: obs.size, pageAndFileLoads: assets } };
}

/** Short summary lines of a watch. */
export function summariseWatch(w: RuntimeWatch): string[] {
  const app = w.scripts.filter((s) => !isInternal(s.url));
  const out = [`${w.target.type} "${w.target.title || w.target.url}" watched ${w.seconds} s: ${w.scripts.length} script(s) loaded (${app.length} of the program's own, ${w.scripts.length - app.length} built-in), ${w.contexts.length} context(s), ${w.console.filter((c) => c.at >= 0).length} log line(s)${w.earlierConsole ? ` (+${w.earlierConsole} from before the watch)` : ''}, ${w.exceptions.length} error(s), ${w.requests.length} request(s), ${w.websockets.length} WebSocket(s).`];
  if (w.coverage) { const f = w.coverage.reduce((a, c) => a + c.functions, 0), r = w.coverage.reduce((a, c) => a + c.ran, 0); out.push(r ? `Functions that ran: ${r} of ${f} listed, in ${w.coverage.filter((c) => c.ran).length} script(s).` : 'No function of the program\'s own ran during the watch.'); }
  return out;
}
export const isInternalScript = isInternal;
