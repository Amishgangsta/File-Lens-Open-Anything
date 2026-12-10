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
 * Follow a feature through a JavaScript app (Electron or website) from a starting point: some text, an IPC channel,
 * a function, a file, an address it calls or a route. Finds where it appears, the functions it is in, and follows
 * from there: who calls them, what they call, the other side of IPC channels (page ↔ preload ↔ main), the files that
 * import them and the addresses they talk to. Read from the code only; nothing is run.
 */
import type { JsFile, JsFunction, JsGraph } from '../src/core/jsapp';

export type SeedKind = 'auto' | 'text' | 'channel' | 'function' | 'file' | 'endpoint' | 'route';
interface Site { file: string; line: number; fn?: JsFunction; snippet: string }
interface IpcSite extends Site { channel: string; side: 'handles' | 'sends'; via: string }
const IPC = /\b(ipcMain\.(?:handle|handleOnce|on|once)|ipcRenderer\.(?:invoke|send|sendSync|sendTo|sendToHost|on|once)|webContents\.send|\w+\.webContents\.send)\(\s*(['"`])([^'"`\n]{1,120})\2/g;
const BRIDGE = /contextBridge\.exposeInMainWorld\(\s*(['"`])([^'"`\n]{1,80})\1/g;

const lineAt = (text: string, pos: number) => { let n = 1; for (let i = text.indexOf('\n'); i !== -1 && i < pos; i = text.indexOf('\n', i + 1)) n++; return n; };
const snippetAt = (text: string, pos: number) => { const a = text.lastIndexOf('\n', pos) + 1, b = text.indexOf('\n', pos); const l = text.slice(a, b === -1 ? undefined : b).trim(); return l.length > 160 ? `${l.slice(Math.max(0, pos - a - 60), pos - a + 100).trim()}…` : l; };
/** The callback given to an IPC call (handle('x', async () => …)): the first function starting just after it. */
const handlerAt = (f: JsFile, pos: number) => f.functions.filter((x) => x.start > pos && x.start < pos + 240).sort((a, b) => a.start - b.start)[0];
const innermost = (f: JsFile, pos: number) => f.functions.filter((x) => x.start <= pos && pos < x.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
const last = (s: string) => s.split('.').pop() ?? s;
const where = (f: string, fn?: JsFunction) => `${fn?.name ?? '(top level)'} in ${f}`;

/** Which part of an Electron app a file runs in, from what it uses (a guess, said as such). */
function sideOf(path: string, text: string): 'main' | 'preload' | 'page' | 'unknown' {
  if (/contextBridge\.exposeInMainWorld/.test(text) || /(^|\/)preload[^/]*\.[cm]?js$/i.test(path)) return 'preload';
  if (/\bipcMain\b|\bBrowserWindow\b|\bapp\.(whenReady|on)\(/.test(text)) return 'main';
  if (/\bdocument\.|\bwindow\.\w+\.\w+\(|\bReact\b|\bcreateElement\(/.test(text)) return 'page';
  return 'unknown';
}

export function followFeature(scripts: { path: string; text: string }[], graph: JsGraph, seed: { kind?: SeedKind; value: string }, o: { depth?: number; limit?: number } = {}) {
  const value = seed.value.trim(); if (!value) throw new Error('Give a starting point: some text, a channel, a function or a file.');
  const depth = Math.min(6, Math.max(1, o.depth ?? 3)), limit = Math.min(500, Math.max(10, o.limit ?? 120));
  const text = new Map(scripts.map((s) => [s.path, s.text])); const files = graph.files.filter((f) => text.has(f.path));
  const side = new Map(files.map((f) => [f.path, sideOf(f.path, text.get(f.path)!)]));
  // Every IPC use in the app, with its function.
  const ipc: IpcSite[] = []; const bridges: Site[] = [];
  for (const f of files) { const t = text.get(f.path)!;
    // Bundlers rename ipcMain/ipcRenderer (import { ipcMain as le }, const { ipcMain: le } = require('electron')).
    const alias = (nm: string) => [...t.matchAll(new RegExp(`\\b${nm}\\s+as\\s+([\\w$]+)|\\b${nm}\\s*:\\s*([\\w$]+)\\s*[,}]|([\\w$]+)\\s*=\\s*[\\w$.()"']*\\.${nm}\\b`, 'g'))].map((m) => m[1] ?? m[2] ?? m[3]).filter((x) => x && x !== nm);
    const esc = (x: string) => x.replace(/\$/g, '\\$');
    const mains = alias('ipcMain').map(esc), rends = alias('ipcRenderer').map(esc);
    const extra = mains.length || rends.length ? new RegExp(`(?<![\\w$.])(${[...mains.map((a) => `${a}\\.(?:handle|handleOnce|on|once)`), ...rends.map((a) => `${a}\\.(?:invoke|send|sendSync|on|once)`)].join('|')})\\(\\s*(['"\`])([^'"\`\\n]{1,120})\\2`, 'g') : null;
    if (extra) for (const m of t.matchAll(extra)) { const isMain = mains.some((a) => m[1].startsWith(`${a.replace(/\\\$/g, '$')}.`)); const sd: 'handles' | 'sends' = isMain || /\.(on|once)$/.test(m[1]) ? 'handles' : 'sends'; ipc.push({ file: f.path, line: lineAt(t, m.index!), fn: (sd === 'handles' ? handlerAt(f, m.index!) : undefined) ?? innermost(f, m.index!), snippet: snippetAt(t, m.index!), channel: m[3], side: sd, via: `${isMain ? 'ipcMain' : 'ipcRenderer'} (as ${m[1]})` }); }
    for (const m of t.matchAll(IPC)) { const sd: 'handles' | 'sends' = /ipcMain|\.handle/.test(m[1]) || /ipcRenderer\.on|ipcRenderer\.once/.test(m[1]) ? 'handles' : 'sends'; ipc.push({ file: f.path, line: lineAt(t, m.index!), fn: (sd === 'handles' ? handlerAt(f, m.index!) : undefined) ?? innermost(f, m.index!), snippet: snippetAt(t, m.index!), channel: m[3], side: sd, via: m[1] }); }
    for (const m of t.matchAll(BRIDGE)) bridges.push({ file: f.path, line: lineAt(t, m.index!), fn: innermost(f, m.index!), snippet: `window.${m[2]} (given to the page by the preload)` }); }
  // 1. Where the starting point appears.
  const kind: SeedKind = seed.kind && seed.kind !== 'auto' ? seed.kind
    : ipc.some((s) => s.channel === value) ? 'channel' : files.some((f) => f.functions.some((x) => x.name === value || last(x.name) === value)) ? 'function'
    : files.some((f) => f.path === value || f.path.endsWith(`/${value}`)) ? 'file' : /^(https?:|wss?:)/.test(value) ? 'endpoint' : 'text';
  const hits: Site[] = []; const lower = value.toLowerCase();
  for (const f of files) { const t = text.get(f.path)!;
    if (kind === 'function') for (const x of f.functions) { if (x.name === value || last(x.name) === value) hits.push({ file: f.path, line: x.line, fn: x, snippet: `function ${x.name}` }); }
    else if (kind === 'file') { if (f.path === value || f.path.endsWith(`/${value}`)) hits.push({ file: f.path, line: 1, snippet: `${f.functions.length} function(s), exports ${[...f.exports.esm, ...f.exports.cjs].slice(0, 8).join(', ') || 'none'}` }); }
    else if (kind === 'channel') for (const s of ipc) { if (s.file === f.path && s.channel === value) hits.push(s); }
    else if (kind === 'endpoint') for (const e of f.endpoints) { if (e.url.includes(value)) { const pos = t.split('\n').slice(0, e.line - 1).join('\n').length + 1; hits.push({ file: f.path, line: e.line, fn: innermost(f, pos), snippet: `${e.via} ${e.url}` }); } }
    else { const tl = kind === 'text' || kind === 'route' ? t.toLowerCase() : t; for (let i = tl.indexOf(lower), k = 0; i !== -1 && k < 50; i = tl.indexOf(lower, i + lower.length), k++) hits.push({ file: f.path, line: lineAt(t, i), fn: innermost(f, i), snippet: snippetAt(t, i) }); }
    if (hits.length >= limit) break; }
  // 2. Follow from the functions found.
  const byName = new Map<string, { file: string; fn: JsFunction }[]>(); for (const f of files) for (const x of f.functions) { const k = last(x.name); if (!byName.has(k)) byName.set(k, []); byName.get(k)!.push({ file: f.path, fn: x }); }
  const key = (file: string, fn: JsFunction) => `${file}#${fn.start}`;
  const steps: { depth: number; function: string; file: string; line: number; side: string; how: string }[] = []; const seen = new Set<string>();
  let frontier: { file: string; fn: JsFunction; how: string }[] = [];
  for (const h of hits) if (h.fn && !seen.has(key(h.file, h.fn))) { seen.add(key(h.file, h.fn)); frontier.push({ file: h.file, fn: h.fn, how: kind === 'function' ? 'the function itself' : `contains it (line ${h.line})` }); }
  if (kind === 'file') { const f = files.find((x) => x.path === hits[0]?.file); for (const x of f?.functions ?? []) if (!seen.has(key(f!.path, x))) { seen.add(key(f!.path, x)); frontier.push({ file: f!.path, fn: x, how: 'defined in the file' }); } frontier = frontier.slice(0, 40); }
  const channels = new Set<string>(kind === 'channel' ? [value] : []); const endpoints = new Map<string, string>();
  for (let d = 0; d <= depth && frontier.length && steps.length < limit; d++) {
    const next: typeof frontier = []; const add = (file: string, fn: JsFunction, how: string) => { const k = key(file, fn); if (seen.has(k)) return; seen.add(k); next.push({ file, fn, how }); };
    for (const s of frontier) {
      if (steps.length >= limit) break;
      steps.push({ depth: d, function: s.fn.name, file: s.file, line: s.fn.line, side: side.get(s.file) ?? 'unknown', how: s.how });
      const t = text.get(s.file)!; const body = t.slice(s.fn.start, s.fn.end);
      // Addresses it talks to and IPC channels it uses.
      const f = files.find((x) => x.path === s.file)!; const l0 = s.fn.line, l1 = l0 + (body.match(/\n/g)?.length ?? 0);
      for (const e of f.endpoints) if (e.line >= l0 && e.line <= l1) endpoints.set(e.url, `${e.via} in ${where(s.file, s.fn)}`);
      for (const c of ipc) if (c.file === s.file && c.fn === s.fn) channels.add(c.channel);
      if (d === depth) continue;
      // What it calls, who calls it, and the other side of its IPC channels.
      for (const c of new Set(s.fn.calls.map(last))) for (const t2 of (byName.get(c) ?? []).filter((y) => y.file === s.file || (byName.get(c)!.length <= 3))) add(t2.file, t2.fn, `called by ${s.fn.name}`);
      for (const [, list] of byName) for (const y of list) if (y.fn.calls.some((c) => last(c) === last(s.fn.name)) && last(s.fn.name).length > 2) add(y.file, y.fn, `calls ${s.fn.name}`);
      for (const c of ipc) if (c.file === s.file && c.fn === s.fn) for (const other of ipc) if (other.channel === c.channel && other.side !== c.side && other.fn) add(other.file, other.fn, `${other.side === 'handles' ? 'handles' : 'sends'} IPC "${c.channel}" (${other.via})`);
    }
    frontier = next;
  }
  // Files that import the files involved.
  const involved = [...new Set([...hits.map((h) => h.file), ...steps.map((s) => s.file)])];
  const importers = involved.flatMap((p) => files.filter((f) => f.imports.some((i) => i.from && p.replace(/\.[cm]?[jt]sx?$/, '').endsWith(i.from.replace(/^\.\/?|^\.\.\//g, '').replace(/\.[cm]?[jt]sx?$/, '')))).map((f) => ({ file: f.path, imports: p }))).filter((x) => x.file !== x.imports).slice(0, 60);
  const ipcFound = [...channels].map((c) => ({ channel: c, handledIn: ipc.filter((s) => s.channel === c && s.side === 'handles').map((s) => `${where(s.file, s.fn)}:${s.line}`), sentFrom: ipc.filter((s) => s.channel === c && s.side === 'sends').map((s) => `${where(s.file, s.fn)}:${s.line}`) }));
  const sides = [...new Set(steps.map((s) => s.side).filter((x) => x !== 'unknown'))];
  const summary = hits.length ? `"${value}" (${kind}) found in ${hits.length} place(s) across ${new Set(hits.map((h) => h.file)).size} file(s); followed to ${steps.length} function(s)${sides.length ? ` in ${sides.join(', ')}` : ''}, ${channels.size} IPC channel(s), ${endpoints.size} address(es).`
    : `"${value}" was not found in the app's ${files.length} JavaScript file(s).`;
  const notes = ['Read from the code only: calls through variables, events or dynamic names are not seen. The page/preload/main labels are guesses from what each file uses.'];
  if (hits.length >= limit || steps.length >= limit) notes.push(`Stopped at ${limit} results; give a more specific starting point.`);
  return { seed: value, kind, summary, hits: hits.slice(0, limit).map((h) => ({ file: h.file, line: h.line, function: h.fn?.name ?? null, side: side.get(h.file), text: h.snippet })), steps, ipc: ipcFound,
    bridges: bridges.map((b) => ({ file: b.file, line: b.line, what: b.snippet })), endpoints: [...endpoints].map(([url, where2]) => ({ url, where: where2 })), importers, notes };
}
