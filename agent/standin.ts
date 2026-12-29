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
 * Stand-in servers: build a stand-in folder (standin.json + bodies/) from a network recording or a website capture,
 * then answer HTTP requests on this computer (127.0.0.1 only, unless told otherwise) from it. Every request is logged:
 * answered (and how it was matched) or not answered, so missing parts of a copied or rebuilt site show up.
 */
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { isIPv4, isIPv6 } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import * as zlib from 'node:zlib';
import { makeBody, readWebRecording, type Decoder, type WebEntry } from '../src/core/netrec';
import { answerHeaders, buildStandin, describeStandin, findAnswer, isTextMime, rewriteOrigins, type MatchHow, type StandinFile } from '../src/core/standin';
import { capturesDir } from './webCompare';

export const standinsDir = () => join(homedir(), '.config', 'filelens', 'standins');
const enc = new TextEncoder();
const decoder: Decoder = (e, b, most) => { try { if (e === 'br') return new Uint8Array(zlib.brotliDecompressSync(b, { maxOutputLength: most })); const z = (zlib as unknown as { zstdDecompressSync?: (x: Uint8Array, o: { maxOutputLength: number }) => Buffer }).zstdDecompressSync; if (e === 'zstd' && z) return new Uint8Array(z(b, { maxOutputLength: most })); } catch { /* left as is */ } return undefined; };
/** The answer's body as the browser saw it. Some tools save bodies still compressed: undone when Content-Encoding says so and it decodes. */
const bodyOf = (e: WebEntry) => {
  if (e.resBody?.note) return undefined;
  const b = e.resBody?.bytes ?? (e.resBody?.text !== undefined ? enc.encode(e.resBody.text) : undefined);
  if (!b || !e.resHeaders.some(([k, v]) => k.toLowerCase() === 'content-encoding' && v && v.toLowerCase() !== 'identity')) return b;
  const d = makeBody(b, e.resHeaders, decoder); return d.note || !d.bytes ? b : d.bytes;
};
const isStandinFolder = (p: string) => existsSync(join(p, 'standin.json'));

/** Resolve what was given: a stand-in folder or its standin.json, a capture (name, folder, capture.json) or a recording file. */
function sourceOf(ref: string): { kind: 'standin'; folder: string } | { kind: 'recording'; file: string; label: string; out?: string } {
  const cands = [ref, isAbsolute(ref) ? '' : join(standinsDir(), ref), isAbsolute(ref) ? '' : join(capturesDir(), ref), isAbsolute(ref) ? '' : resolve(ref)].filter(Boolean);
  for (let c of cands) {
    if (!existsSync(c)) continue;
    if (basename(c) === 'standin.json') return { kind: 'standin', folder: dirname(c) };
    if (basename(c) === 'capture.json') c = dirname(c);
    if (statSync(c).isDirectory()) {
      if (isStandinFolder(c)) return { kind: 'standin', folder: c };
      if (existsSync(join(c, 'network.har'))) {
        // A capture's stand-in is built once, inside the capture folder, and rebuilt only if its recording is newer.
        const own = join(c, 'standin');
        if (isStandinFolder(own) && statSync(join(own, 'standin.json')).mtimeMs >= statSync(join(c, 'network.har')).mtimeMs) return { kind: 'standin', folder: own };
        return { kind: 'recording', file: join(c, 'network.har'), label: `website capture ${basename(c)}`, out: own };
      }
      if (existsSync(join(c, 'capture.json'))) throw new Error(`The capture ${basename(c)} was made before captures saved the network answers (network.har). Capture the site again, then build the stand-in from the new capture.`);
      continue;
    }
    return { kind: 'recording', file: c, label: basename(c) };
  }
  throw new Error(`Nothing at ${ref}: give a network recording (.har, mitmproxy, .saz, Playwright trace), a website capture (name or folder) or a stand-in folder.`);
}
function newFolder(name: string) { const base = join(standinsDir(), name.replace(/[^\w.-]+/g, '_').slice(0, 100) || 'standin'); let d = base, i = 2; while (existsSync(d)) d = `${base}-${i++}`; mkdirSync(join(d, 'bodies'), { recursive: true }); return d; }

/** Build a stand-in folder from a recording or a capture. */
export async function buildStandinFolder(ref: string, o: { out?: string; mainOrigin?: string } = {}) {
  const s = sourceOf(ref); if (s.kind === 'standin') return { folder: s.folder, ...describeStandin(loadStandin(s.folder)) };
  const rec = await readWebRecording(new Uint8Array(readFileSync(s.file)), basename(s.file), { decoder });
  const { file, bodies } = buildStandin(rec.entries, `${s.label} (${s.file})`, bodyOf, { mainOrigin: o.mainOrigin });
  if (!file.answers.length) throw new Error(`${s.label}: no answered requests to play back${rec.entries.length ? ` (${rec.entries.length} request(s), none with an answer)` : ''}.`);
  const out = o.out ?? s.out; const folder = out ? (mkdirSync(join(out, 'bodies'), { recursive: true }), out) : newFolder(`${file.mainOrigin.replace(/^[a-z]+:\/\//, '')}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  file.answers.forEach((a, i) => { const b = bodies[i]; if (a.body && b) writeFileSync(join(folder, a.body), b); });
  writeFileSync(join(folder, 'standin.json'), JSON.stringify(file, null, 1));
  // What of the recording was not read cannot be played back: said, not left to be found out.
  return { folder, ...describeStandin(file), ...(rec.unread ? { notRead: rec.unread } : {}) };
}
export function loadStandin(folder: string): StandinFile {
  const f = JSON.parse(readFileSync(join(folder, 'standin.json'), 'utf8')) as StandinFile;
  if (f.kind !== 'filelens-standin') throw new Error(`${folder}/standin.json is not a File Lens stand-in.`); return f;
}

export interface StandinLogLine { n: number; time: string; method: string; path: string; status: number; how: MatchHow | 'no answer' | 'preflight'; answer?: number; recorded?: string; ms: number }
interface Running { id: string; url: string; folder: string; file: StandinFile; server: Server; started: string; log: StandinLogLine[]; answered: number; unanswered: number; rewrite: boolean; cors: boolean }
const running = new Map<string, Running>();
export const standinEvents = new EventEmitter();
let nextId = 1;

/** A name or address meaning this computer: localhost, 127.x.x.x, ::1, ::ffff:127.x.x.x (one trailing dot allowed). */
export function isLocalName(h: string): boolean {
  const n = h.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '');
  if (n === 'localhost') return true;
  if (isIPv4(n)) return n.startsWith('127.');
  if (isIPv6(n)) return n === '::1' || n === '0:0:0:0:0:0:0:1' || /^::ffff:127\.\d+\.\d+\.\d+$/.test(n) && isIPv4(n.slice(7));
  return false;
}
/** A Host header naming this computer (with or without a port); no Host header (HTTP/1.0) counts as local. */
export const isLocalHost = (h?: string) => h === undefined || (h !== '' && isLocalName(h.replace(/:\d+$/, '')));
/** A browser page served from this computer (a rebuilt front end on a local dev server, for example). */
export function isLocalOrigin(o: string) { try { const u = new URL(o); return /^https?:$/.test(u.protocol) && isLocalName(u.hostname); } catch { return false; } }

/** Start answering requests. Builds the stand-in first when given a recording or a capture. */
export async function startStandin(ref: string, o: { port?: number; host?: string; rewrite?: boolean; cors?: boolean } = {}) {
  const built = await buildStandinFolder(ref); const folder = built.folder; const file = loadStandin(folder);
  const host = o.host ?? '127.0.0.1'; const loopback = isLocalName(host); const rewrite = o.rewrite !== false, cors = o.cors !== false;
  const seen = new Map<string, number>(); const cache = new Map<string, Buffer>();
  const id = `standin-${nextId++}`;
  const r: Running = { id, url: '', folder, file, server: createServer(), started: new Date().toISOString(), log: [], answered: 0, unanswered: 0, rewrite, cors };
  r.server.on('request', (req, res) => {
    const t0 = Date.now(); const method = (req.method ?? 'GET').toUpperCase(); const path = req.url ?? '/';
    // Only pages on this computer may read the recorded answers: a web site open in a browser must not read what the
    // recording holds (sign-ins, personal details). The Host check stops a web site reaching the stand-in by renaming
    // its own address to 127.0.0.1 (DNS rebinding).
    const origin = req.headers.origin;
    // A web site's page (fetch, <script>, <img>) is refused too, not only kept from reading the answer.
    const crossSite = !!origin && !isLocalOrigin(origin) || req.headers['sec-fetch-site'] === 'cross-site';
    if (loopback && (!isLocalHost(req.headers.host) || crossSite)) { req.resume(); res.writeHead(403, { 'content-type': 'text/plain' }); res.end('File Lens stand-in: only this computer may use it.'); return; }
    const corsHeaders: [string, string][] = cors && (!origin || !loopback || isLocalOrigin(origin)) ? [['access-control-allow-origin', origin ?? '*'], ...(origin ? [['access-control-allow-credentials', 'true'] as [string, string]] : []), ['vary', 'Origin']] : [];
    const done = (status: number, how: StandinLogLine['how'], answer?: number, recorded?: string) => {
      const line: StandinLogLine = { n: r.log.length + 1, time: new Date().toISOString(), method, path, status, how, answer, recorded, ms: Date.now() - t0 };
      r.log.push(line); if (r.log.length > 5000) r.log.splice(0, r.log.length - 5000); if (how === 'no answer') r.unanswered++; else r.answered++; standinEvents.emit('request', id, line);
    };
    req.resume();
    req.on('end', () => {
      try {
        const m = findAnswer(file, method, path, seen);
        if (!m) {
          if (method === 'OPTIONS' && cors) { res.writeHead(204, [...corsHeaders, ['access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS'], ['access-control-allow-headers', String(req.headers['access-control-request-headers'] ?? '*')], ['access-control-max-age', '600']].flat() as unknown as string[]); res.end(); done(204, 'preflight'); return; }
          const msg = JSON.stringify({ standin: 'File Lens stand-in', error: 'This request was not in the recording.', method, path });
          res.writeHead(404, [...corsHeaders, ['content-type', 'application/json'], ['x-filelens-standin', 'no answer']].flat() as unknown as string[]); res.end(msg); done(404, 'no answer'); return;
        }
        const a = m.answer; const base = `http://${req.headers.host ?? r.url.replace(/^https?:\/\//, '')}`;
        let body: Buffer = Buffer.alloc(0);
        if (a.body && method !== 'HEAD') { body = cache.get(a.body) ?? readFileSync(join(folder, a.body)); if (cache.size < 2000) cache.set(a.body, body); if (rewrite && isTextMime(a.mime)) body = Buffer.from(rewriteOrigins(body.toString('utf8'), file, base), 'utf8'); }
        const headers = answerHeaders(a, file, base, rewrite).filter(([k]) => !cors || !/^(access-control-|vary$)/i.test(k));
        const flat = [...headers, ...corsHeaders, ['x-filelens-standin', `${m.how}; recorded answer ${a.id}`], ['content-length', String(body.length)]].flat();
        res.writeHead(a.status, a.statusText, flat as string[]); res.end(body);
        done(a.status, m.how, a.id, `${a.method} ${a.origin}${a.path}${a.query ? `?${a.query}` : ''}`);
      } catch (e) { try { res.writeHead(500, { 'content-type': 'text/plain' }); res.end(`File Lens stand-in error: ${e instanceof Error ? e.message : String(e)}`); } catch { /* closed */ } done(500, 'no answer'); }
    });
  });
  await new Promise<void>((ok, bad) => { r.server.once('error', bad); r.server.listen(o.port ?? 0, host, () => ok()); });
  const addr = r.server.address(); const port = typeof addr === 'object' && addr ? addr.port : o.port;
  r.url = `http://${host.includes(':') ? `[${host}]` : host}:${port}`; running.set(id, r);
  return { id, url: r.url, openPage: `${r.url}${pageOf(file)}`, folder, listening: host, rewrite, cors, ...describeStandin(file), ...('notRead' in built ? { notRead: built.notRead } : {}),
    note: `${loopback ? '' : `Listening on ${host}: other computers on the network can read the recording, including any sign-ins in it. `}Answers only from the recording; nothing goes to the internet. Point a rebuilt front end at ${r.url}${file.origins.length > 1 ? `; other recorded sites are under ${r.url}/__origin/<host>/` : ''}.` };
}
/** The first page of the recorded site, to open in a browser. */
function pageOf(file: StandinFile) { const p = file.answers.find((a) => a.origin === file.mainOrigin && a.method === 'GET' && a.status === 200 && /html/i.test(a.mime ?? '')); return p ? `${p.path}${p.query ? `?${p.query}` : ''}` : '/'; }

const pick = (id?: string) => { if (id) { const r = running.get(id); if (!r) throw new Error(`No stand-in ${id} is running (running: ${[...running.keys()].join(', ') || 'none'}).`); return [r]; } return [...running.values()]; };
/** Running stand-ins with the requests they answered; `unanswered` pages through the ones with no recorded answer, newest first. */
export function showStandins(o: { id?: string; unanswered?: boolean; offset?: number; limit?: number } = {}) {
  return pick(o.id).map((r) => {
    const lines = (o.unanswered ? r.log.filter((l) => l.how === 'no answer') : r.log).slice().reverse(); const off = o.offset ?? 0, lim = o.limit ?? 100;
    const missing = new Map<string, number>(); for (const l of r.log) if (l.how === 'no answer') { const k = `${l.method} ${l.path.split('?')[0]}`; missing.set(k, (missing.get(k) ?? 0) + 1); }
    return { id: r.id, url: r.url, openPage: `${r.url}${pageOf(r.file)}`, folder: r.folder, started: r.started, site: r.file.mainOrigin, answered: r.answered, unanswered: r.unanswered, total: lines.length,
      missing: [...missing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 100).map(([request, count]) => ({ request, count })), requests: lines.slice(off, off + lim) };
  });
}
/** Stop one stand-in (by id) or all of them; returns what each had answered. */
export async function stopStandins(id?: string) {
  const list = pick(id); const out = [];
  for (const r of list) { await new Promise<void>((ok) => { r.server.close(() => ok()); r.server.closeAllConnections?.(); }); running.delete(r.id); out.push({ id: r.id, url: r.url, answered: r.answered, unanswered: r.unanswered }); }
  return out;
}
export const runningStandins = () => running.size;
