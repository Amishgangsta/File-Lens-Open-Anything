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
 * Saved web traffic, read by File Lens itself without contacting any recorded address:
 * HAR 1.2 (browsers, proxies), mitmproxy flow files, Fiddler .saz archives, qlog (QUIC / HTTP/3)
 * and Playwright trace ZIPs. Every request gets one shape (WebEntry) with a `source` saying where
 * in the file it came from. Pure functions; the bodies stay as bytes.
 */
import { THEIRS } from './website';
import { inflateWithin, MB, room, TooMuch, type Room } from './inflate';
import { claimed, named, NotRead, Zip } from './zip';

export type Header = [string, string];
export interface WebBody { size: number; wireSize?: number; mime?: string; bytes?: Uint8Array; text?: string; note?: string; sha1?: string }
export interface WebEntry {
  /** The capture kept no answer of it (not the site's own). */
  notKept?: true;
  n: number; source: string;
  start?: number; time?: number; timings?: Record<string, number>;
  method: string; url: string; scheme: string; host: string; path: string; query: Header[];
  httpVersion?: string; status?: number; statusText?: string;
  reqHeaders: Header[]; resHeaders: Header[]; reqBody?: WebBody; resBody?: WebBody;
  serverIp?: string; clientIp?: string; process?: string; resourceType?: string; page?: string;
  error?: string; protocol?: string; messages?: { dir: 'sent' | 'received'; time?: number; text: string; size: number }[];
  producer?: Record<string, string | number | boolean>;
}
export interface QuicConnection { n: number; source: string; vantage?: string; odcid?: string; start?: number; version?: string; alpn?: string; local?: string; remote?: string; packetsSent: number; packetsReceived: number; bytesSent: number; bytesReceived: number; lost: number; closed?: string; events: number; eventNames: Record<string, number>; requests: number }
export interface TraceAction { callId: string; title: string; params: string; start?: number; end?: number; time?: number; error?: string; source: string; page?: string }
export interface TraceConsole { type: string; text: string; time?: number; where?: string; source: string }
export interface WebRecording {
  format: 'HAR' | 'mitmproxy' | 'Fiddler SAZ' | 'qlog' | 'Playwright trace';
  version?: string; creator?: string; browser?: string;
  entries: WebEntry[]; pages: { id: string; title: string; start?: number }[];
  quic?: QuicConnection[]; actions?: TraceAction[]; console?: TraceConsole[];
  trace?: { browser?: string; platform?: string; title?: string; viewport?: string; screenshots: number; snapshots: number; language?: string };
  notes: string[];
  /** What of a ZIP was not read, each with the reason (also in `notes`). */
  unread?: string[];
}
/** Decoder for encodings pako cannot do (br, zstd); the agent passes Node's zlib. */
/** `most`: how far it may unpack. */
export type Decoder = (encoding: string, b: Uint8Array, most: number) => Uint8Array | undefined;
/** One answer, and all of one recording (in a ZIP: everything unpacked from it, the bodies once more when they were compressed inside it). */
const BODY_MOST = 256 * MB, RECORDING_MOST = 1024 * MB;
// In a ZIP. A session's timers and flags, and the head of a request or answer, are some KB; a trace of a long test is some tens of MB of text, and one line
// of it a few MB at most. Lines, headers, actions and messages are kept as objects, so all of them together are counted too: a real recording of 10,000
// requests has some 300,000, and 2,000,000 are a few hundred MB of memory.
const BODIES_FULL = 'Over 200 MB of saved bodies: the rest are not loaded.';
const XML_MOST = 4 * MB, INDEX_MOST = 64 * MB, TRACE_MOST = 256 * MB, LINE_MOST = 32 * MB, HEAD_MOST = 256 * 1024, RECORDS_MOST = 2_000_000;
/** The reasons go to the notes; with nothing at all read, the recording is refused, so that an empty one is not taken for what it holds. */
function tell(rec: WebRecording, why: string[]) {
  if (!why.length) return rec;
  if (!rec.entries.length && !rec.actions?.length && !rec.console?.length) throw new Error(`Nothing of this recording could be read. ${named(why, 3).join(' ')}`);
  rec.unread = named(why); rec.notes.push(...rec.unread);
  return rec;
}
export const openRecording = (b: Uint8Array) => Zip.open(b, RECORDING_MOST);

const utf8 = new TextDecoder('utf-8');
/** For the texts in a ZIP: a byte order mark at the beginning stays. */
const utf8Keep = new TextDecoder('utf-8', { ignoreBOM: true });
const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const enc = new TextEncoder();
const header = (h: Header[], name: string) => h.find(([k]) => k.toLowerCase() === name)?.[1];
const ms = (s?: string) => { if (!s) return undefined; const t = Date.parse(s.replace(/(\.\d{3})\d+/, '$1')); return Number.isNaN(t) ? undefined : t; };

export function fromBase64(s: string): Uint8Array {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = s.replace(/[^A-Za-z0-9+/_-]/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4)); let o = 0, buf = 0, bits = 0;
  for (const c of clean) { buf = (buf << 6) | A.indexOf(c); bits += 6; if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; } }
  return out.subarray(0, o);
}

function splitUrl(url: string) {
  try { const u = new URL(url); return { scheme: u.protocol.replace(':', ''), host: u.host, path: u.pathname, query: [...u.searchParams.entries()] as Header[] }; }
  catch { return { scheme: '', host: '', path: url, query: [] as Header[] }; }
}

const TEXTY = /(^text\/|json|javascript|ecmascript|xml|html|x-www-form-urlencoded|svg|csv|graphql|yaml)/i;
/** Undo Content-Encoding and make text when it is text. */
export function makeBody(raw: Uint8Array, headers: Header[], decoder?: Decoder, mime?: string, all: Room = room(BODY_MOST)): WebBody {
  const m = mime ?? header(headers, 'content-type'); let b = raw; let note: string | undefined;
  const encs = (header(headers, 'content-encoding') ?? '').toLowerCase().split(',').map((x) => x.trim()).filter((x) => x && x !== 'identity').reverse();
  for (const e of encs) {
    try {
      const o = { most: BODY_MOST };
      if (e === 'gzip' || e === 'x-gzip') b = inflateWithin(b, all, o);
      else if (e === 'deflate') { try { b = inflateWithin(b, all, o); } catch (x) { if (x instanceof TooMuch) throw x; b = inflateWithin(b, all, { ...o, raw: true }); } }
      else { const d = decoder?.(e, b, Math.max(1, Math.min(BODY_MOST, all.left))); all.left -= d?.length ?? 0; if (!d) { note = `${e}-compressed; File Lens could not undo it here`; break; } b = d; }
    } catch (x) { note = x instanceof TooMuch ? `${e}: ${x.message.replace(/^It/, 'it').replace(/\.$/, '')}; shown as stored` : `marked ${e} but did not decode; shown as stored`; b = raw; break; }
  }
  const body: WebBody = { size: b.length, wireSize: raw.length !== b.length ? raw.length : undefined, mime: m, bytes: b, note };
  if (!note && (TEXTY.test(m ?? '') || (!m && looksText(b)))) body.text = utf8.decode(b);
  return body;
}
const looksText = (b: Uint8Array) => { const n = Math.min(b.length, 2048); if (!n) return false; let bad = 0; for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0) return false; if (c < 9 || (c > 13 && c < 32)) bad++; } return bad / n < 0.02; };

// ── HAR ────────────────────────────────────────────────────────────────────
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const hdrs = (a: unknown): Header[] => (Array.isArray(a) ? a.map((h: J) => [String(h.name ?? ''), String(h.value ?? '')] as Header) : []);
function scalarFields(o: J): Record<string, string | number | boolean> | undefined {
  const r: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(o)) if (k.startsWith('_') && ['string', 'number', 'boolean'].includes(typeof v) && String(v).length < 300) r[k] = v as string | number | boolean;
  return Object.keys(r).length ? r : undefined;
}
/** The bodies a trace saved beside its lines. `body` is undefined for one that is not there; `gone` says that it is there and was not read. */
interface Saved { body: (sha1: string, mime?: string) => WebBody | undefined; gone: (sha1: string) => boolean }
function harEntry(e: J, n: number, source: string, saved?: Saved): WebEntry {
  const req: J = e.request ?? {}, res: J = e.response ?? {}, url = String(req.url ?? '');
  const u = splitUrl(url);
  const reqHeaders = hdrs(req.headers), resHeaders = hdrs(res.headers);
  const entry: WebEntry = { n, source, start: ms(e.startedDateTime), time: typeof e.time === 'number' && e.time >= 0 ? e.time : undefined, method: String(req.method ?? 'GET'), url, ...u,
    httpVersion: req.httpVersion || undefined, status: typeof res.status === 'number' ? res.status : undefined, statusText: res.statusText || undefined, reqHeaders, resHeaders,
    serverIp: e.serverIPAddress || undefined, resourceType: e._resourceType, page: e.pageref, producer: scalarFields({ ...e, _resourceType: undefined }) };
  if (Array.isArray(req.queryString) && req.queryString.length) entry.query = hdrs(req.queryString);
  if (e.timings && typeof e.timings === 'object') { const t: Record<string, number> = {}; for (const [k, v] of Object.entries(e.timings as J)) if (typeof v === 'number' && v >= 0 && !k.startsWith('_')) t[k] = v; entry.timings = t; }
  const pd: J | undefined = req.postData;
  if (pd) {
    const b = typeof pd.text === 'string' ? makeBody(enc.encode(pd.text), [], undefined, pd.mimeType) : pd._sha1 && saved ? saved.body(pd._sha1, pd.mimeType) : undefined;
    if (b) { b.text ??= typeof pd.text === 'string' ? pd.text : undefined; entry.reqBody = b; }
    else if (Array.isArray(pd.params)) entry.reqBody = { size: 0, mime: pd.mimeType, text: pd.params.map((p: J) => `${p.name}=${p.value ?? (p.fileName ? `<file ${p.fileName}>` : '')}`).join('&') };
  }
  const c: J = res.content ?? {};
  const mime = c.mimeType || header(resHeaders, 'content-type');
  // A File Lens capture only notes what others asked for: that there is nothing more is meant, not an empty answer of the site.
  if (c.comment === THEIRS) { entry.notKept = true; entry.resBody = { size: 0, mime, note: THEIRS }; }
  else if (typeof c.text === 'string') {
    if (c.encoding === 'base64') { const b = fromBase64(c.text); entry.resBody = { ...makeBody(b, [], undefined, mime), size: b.length }; }
    else entry.resBody = { size: typeof c.size === 'number' && c.size >= 0 ? c.size : enc.encode(c.text).length, mime, text: c.text };
  } else if (c._sha1 && saved) { const b = saved.body(c._sha1, mime); entry.resBody = b ?? { size: c.size ?? 0, mime, sha1: c._sha1, note: `body ${c._sha1} ${saved.gone(c._sha1) ? 'was not read' : 'is not in the archive'}` }; if (b) entry.resBody.sha1 = c._sha1; }
  else if (typeof c.size === 'number' && c.size > 0) entry.resBody = { size: c.size, mime, note: 'the body was not saved in the recording' };
  const err = e._error ?? res._error ?? (res.status === 0 ? res._failureText ?? e._failureText : undefined);
  if (err) entry.error = String(err);
  if (Array.isArray(e._webSocketMessages)) {
    entry.protocol = 'websocket';
    entry.messages = e._webSocketMessages.map((m: J) => ({ dir: m.type === 'send' ? 'sent' : 'received', time: typeof m.time === 'number' ? m.time * 1000 : undefined, text: m.opcode === 2 ? `(binary, base64) ${String(m.data).slice(0, 200)}` : String(m.data ?? ''), size: String(m.data ?? '').length }));
  }
  return entry;
}
export function readHar(text: string): WebRecording {
  const j = JSON.parse(text.replace(/^\uFEFF/, '')); const log: J = j.log ?? j;
  if (!Array.isArray(log.entries)) throw new Error('Not a HAR file: no log.entries.');
  return { format: 'HAR', version: log.version, creator: log.creator ? `${log.creator.name ?? ''} ${log.creator.version ?? ''}`.trim() : undefined, browser: log.browser ? `${log.browser.name ?? ''} ${log.browser.version ?? ''}`.trim() : undefined,
    pages: (log.pages ?? []).map((p: J) => ({ id: String(p.id ?? ''), title: String(p.title ?? ''), start: ms(p.startedDateTime) })),
    entries: log.entries.map((e: J, i: number) => harEntry(e, i + 1, `log.entries[${i}]`)), notes: [] };
}

// ── mitmproxy (tnetstrings) ────────────────────────────────────────────────
type TV = Uint8Array | string | number | boolean | null | TV[] | { [k: string]: TV };
function tnet(b: Uint8Array, p: number): [TV, number] {
  let c = p; while (c < b.length && c - p < 12 && b[c] !== 0x3a) c++;
  if (b[c] !== 0x3a) throw new Error(`not a tnetstring at byte ${p}`);
  const len = Number(latin1(b.subarray(p, c))); const s = c + 1, e = s + len; const t = b[e];
  if (!Number.isFinite(len) || e >= b.length) throw new Error(`cut-off tnetstring at byte ${p}`);
  const d = b.subarray(s, e);
  switch (t) {
    case 0x2c: return [d, e + 1];
    case 0x3b: return [utf8.decode(d), e + 1];
    case 0x23: { const v = latin1(d); const x = Number(v); return [Number.isSafeInteger(x) ? x : v, e + 1]; }
    case 0x5e: return [Number(latin1(d)), e + 1];
    case 0x21: return [latin1(d) === 'true', e + 1];
    case 0x7e: return [null, e + 1];
    case 0x5d: { const out: TV[] = []; let q = s; while (q < e) { const [v, nq] = tnet(b, q); out.push(v); q = nq; } return [out, e + 1]; }
    case 0x7d: { const out: { [k: string]: TV } = {}; let q = s; while (q < e) { const [k, nq] = tnet(b, q); const [v, nq2] = tnet(b, nq); out[typeof k === 'string' ? k : k instanceof Uint8Array ? utf8.decode(k) : String(k)] = v; q = nq2; } return [out, e + 1]; }
    default: throw new Error(`unknown tnetstring type ${String.fromCharCode(t)} at byte ${e}`);
  }
}
const str = (v: TV | undefined) => (v instanceof Uint8Array ? utf8.decode(v) : v === null || v === undefined ? '' : String(v));
const obj = (v: TV | undefined) => (v && typeof v === 'object' && !(v instanceof Uint8Array) && !Array.isArray(v) ? v : undefined) as { [k: string]: TV } | undefined;
const tHeaders = (v: TV | undefined): Header[] => (Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? [str(x[0]), str(x[1])] as Header : ['', ''] as Header)) : []);
export const isMitm = (b: Uint8Array) => /^\d{1,9}:\d{1,9}:[a-z_]+[;,]/.test(latin1(b.subarray(0, 40)));
export function readMitm(b: Uint8Array, decoder?: Decoder): WebRecording {
  const all = room(RECORDING_MOST);
  const rec: WebRecording = { format: 'mitmproxy', entries: [], pages: [], notes: [] }; const other: Record<string, number> = {};
  let p = 0, i = 0;
  while (p < b.length) {
    while (p < b.length && (b[p] === 0x0a || b[p] === 0x0d || b[p] === 0x20)) p++;
    if (p >= b.length) break;
    let f: TV; const at = p;
    try { [f, p] = tnet(b, p); } catch (e) { rec.notes.push(`Stopped at byte ${at}: ${(e as Error).message}`); break; }
    i++; const fl = obj(f); if (!fl) continue;
    rec.version ??= str(fl.version);
    const type = str(fl.type) || 'http';
    if (type !== 'http') { other[type] = (other[type] ?? 0) + 1; continue; }
    const rq = obj(fl.request) ?? {}, rs = obj(fl.response), sc = obj(fl.server_conn), cc = obj(fl.client_conn);
    const scheme = str(rq.scheme) || 'http', host = str(rq.host), port = Number(rq.port) || undefined, auth = str(rq.authority);
    const hostPort = auth || (port && !((scheme === 'http' && port === 80) || (scheme === 'https' && port === 443)) ? `${host.includes(':') ? `[${host}]` : host}:${port}` : host);
    const url = `${scheme}://${hostPort}${str(rq.path)}`;
    const reqHeaders = tHeaders(rq.headers), resHeaders = rs ? tHeaders(rs.headers) : [];
    const ts = Number(rq.timestamp_start) || undefined, te = Number(rs?.timestamp_end ?? rq.timestamp_end) || undefined;
    const e: WebEntry = { n: rec.entries.length + 1, source: `flow ${i} (bytes ${at}–${p - 1})`, start: ts ? ts * 1000 : undefined, time: ts && te ? (te - ts) * 1000 : undefined,
      method: str(rq.method), url, ...splitUrl(url), httpVersion: str(rq.http_version) || undefined, reqHeaders, resHeaders,
      status: rs ? Number(rs.status_code) : undefined, statusText: rs ? str(rs.reason) || undefined : undefined,
      serverIp: str((Array.isArray(sc?.peername) ? sc.peername : Array.isArray(sc?.address) ? sc.address : [])[0]) || undefined, clientIp: str((Array.isArray(cc?.peername) ? cc.peername : [])[0]) || undefined };
    if (rq.content instanceof Uint8Array && rq.content.length) e.reqBody = makeBody(rq.content, reqHeaders, decoder, undefined, all);
    if (rs?.content instanceof Uint8Array) e.resBody = makeBody(rs.content, resHeaders, decoder, undefined, all);
    const er = obj(fl.error); if (er) e.error = str(er.msg);
    const ws = obj(fl.websocket);
    if (ws && Array.isArray(ws.messages)) { e.protocol = 'websocket'; e.messages = ws.messages.map((m) => { const a = Array.isArray(m) ? m : []; const c = a[2] instanceof Uint8Array ? a[2] : enc.encode(str(a[2])); return { dir: a[1] ? 'sent' : 'received', time: Number(a[3]) * 1000 || undefined, text: a[0] === 2 ? `(binary ${c.length} bytes)` : utf8.decode(c), size: c.length }; }); }
    const md = obj(fl.metadata); const comment = str(fl.comment); const prod: Record<string, string | number | boolean> = {};
    if (comment) prod.comment = comment; if (fl.marked && str(fl.marked)) prod.marked = str(fl.marked); if (fl.is_replay) prod.replay = str(fl.is_replay);
    if (md) for (const [k, v] of Object.entries(md)) if (typeof v !== 'object') prod[`metadata.${k}`] = v as string | number | boolean;
    if (Object.keys(prod).length) e.producer = prod;
    rec.entries.push(e);
  }
  for (const [k, n] of Object.entries(other)) rec.notes.push(`${n} ${k} flow(s) are not web requests and are not listed.`);
  if (rec.version) rec.version = `flow format ${rec.version}`;
  return rec;
}

// ── Fiddler SAZ ────────────────────────────────────────────────────────────
function rawHttp(b: Uint8Array, cut?: () => void) {
  let end = -1, sep = 4;
  for (let i = 0; i + 3 < b.length; i++) if (b[i] === 13 && b[i + 1] === 10 && b[i + 2] === 13 && b[i + 3] === 10) { end = i; break; }
  if (end < 0) for (let i = 0; i + 1 < b.length; i++) if (b[i] === 10 && b[i + 1] === 10) { end = i; sep = 2; break; }
  if ((end < 0 ? b.length : end) > HEAD_MOST) cut?.();
  const head = latin1(b.subarray(0, Math.min(end < 0 ? b.length : end, HEAD_MOST))).split(/\r?\n/);
  const headers: Header[] = head.slice(1).filter((l) => l.includes(':')).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]);
  let body = end < 0 ? new Uint8Array() : b.subarray(end + sep);
  if (/chunked/i.test(header(headers, 'transfer-encoding') ?? '')) body = dechunk(body);
  return { first: head[0] ?? '', headers, body };
}
function dechunk(b: Uint8Array): Uint8Array {
  // Gone through twice (the length, then the bytes): millions of tiny chunks kept one by one would take gigabytes.
  const each = (add: (x: Uint8Array) => void) => {
    let p = 0;
    while (p < b.length) {
      let e = p; while (e < b.length && b[e] !== 10) e++;
      const size = parseInt(latin1(b.subarray(p, e)).split(';')[0].trim(), 16); if (!Number.isFinite(size) || size <= 0) break;
      add(b.subarray(e + 1, e + 1 + size)); p = e + 1 + size + 2;
    }
  };
  let n = 0; each((x) => { n += x.length; });
  const out = new Uint8Array(n); let o = 0; each((x) => { out.set(x, o); o += x.length; }); return out;
}
const xmlAttrs = (s: string) => Object.fromEntries([...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')]));
export async function readSaz(zip: Zip, decoder?: Decoder): Promise<WebRecording> {
  const all = zip.room, why: string[] = []; let records = 0;
  /** A part of a session; undefined when it is not there or was not read (and then it is said). */
  const part = async (n: string, most: number) => { const f = zip.file(n); if (!f) return undefined; try { return await zip.bytes(f, most); } catch (e) { if (!(e instanceof NotRead)) throw e; why.push(e.message); return undefined; } };
  const rec: WebRecording = { format: 'Fiddler SAZ', entries: [], pages: [], notes: [] };
  const ids = Object.keys(zip.files).map((n) => /^raw\/(\d+)_c\.txt$/i.exec(n)).filter((m): m is RegExpExecArray => !!m).sort((a, b) => Number(a[1]) - Number(b[1]));
  for (const m of ids) {
    const id = m[1], base = `raw/${id}_`;
    if (records > RECORDS_MOST) { why.push(`Only the first ${rec.entries.length.toLocaleString('en-US')} of ${ids.length.toLocaleString('en-US')} sessions were read: the recording holds too many headers and sessions.`); break; }
    const c = await part(m[0], BODY_MOST); if (!c) continue;
    const s = await part(`${base}s.txt`, BODY_MOST); const xb = await part(`${base}m.xml`, XML_MOST); const x = xb && utf8Keep.decode(xb);
    const cut = (name: string) => () => why.push(`${name}: only the first ${HEAD_MOST / 1024} KB of its headers were read.`);
    const rq = rawHttp(c, cut(m[0])); const [method = '', target = '', ver] = rq.first.split(' ');
    const host = header(rq.headers, 'host') ?? '';
    const url = /^[a-z]+:\/\//i.test(target) ? target : method === 'CONNECT' ? `https://${target}` : `http://${host}${target}`;
    const e: WebEntry = { n: rec.entries.length + 1, source: `${base}c.txt${s ? `, ${base}s.txt` : ''}${x ? `, ${base}m.xml` : ''}`, method, url, ...splitUrl(url), httpVersion: ver, reqHeaders: rq.headers, resHeaders: [] };
    if (method === 'CONNECT') e.protocol = 'tunnel';
    if (rq.body.length) e.reqBody = makeBody(rq.body, rq.headers, decoder, undefined, all);
    if (s && s.length) {
      const rs = rawHttp(s, cut(`${base}s.txt`)); records += rs.headers.length; const sm = /^(HTTP\/[\d.]+)\s+(\d{3})\s*(.*)$/.exec(rs.first);
      e.status = sm ? Number(sm[2]) : undefined; e.statusText = sm?.[3] || undefined; e.resHeaders = rs.headers; e.resBody = makeBody(rs.body, rs.headers, decoder, undefined, all);
    } else if (!s && zip.file(`${base}s.txt`)) e.resBody = { size: 0, note: 'the answer was not read' };
    if (x) {
      const tm = xmlAttrs(/<SessionTimers\s([^>]*?)\/?>/.exec(x)?.[1] ?? '');
      e.start = ms(tm.ClientBeginRequest) ?? ms(tm.ClientConnected); const done = ms(tm.ClientDoneResponse) ?? ms(tm.ServerDoneResponse);
      if (e.start && done && done >= e.start) e.time = done - e.start;
      const t: Record<string, number> = {}; const d = (a?: string, b?: string) => { const x1 = ms(a), x2 = ms(b); return x1 && x2 && x2 >= x1 ? x2 - x1 : undefined; };
      const dns = Number(tm.DNSTime), tcp = Number(tm.TCPConnectTime), tls = Number(tm.HTTPSHandshakeTime);
      if (dns >= 0) t.dns = dns; if (tcp >= 0) t.connect = tcp; if (tls >= 0) t.ssl = tls;
      const send = d(tm.FiddlerBeginRequest, tm.ServerGotRequest), wait = d(tm.ServerGotRequest, tm.ServerBeginResponse), rcv = d(tm.ServerBeginResponse, tm.ServerDoneResponse);
      if (send !== undefined) t.send = send; if (wait !== undefined) t.wait = wait; if (rcv !== undefined) t.receive = rcv;
      if (Object.keys(t).length) e.timings = t;
      const flags: Record<string, string> = {}; for (const f of x.matchAll(/<SessionFlag\s([^>]*?)\/?>/g)) { const a = xmlAttrs(f[1]); if (a.N) flags[a.N] = a.V ?? ''; }
      e.clientIp = flags['x-clientip']?.replace(/^::ffff:/, ''); e.serverIp = flags['x-hostip']; e.process = flags['x-processinfo'];
      records += Object.keys(flags).length;
      const prod: Record<string, string> = {}; for (const [k, v] of Object.entries(flags)) if (!['x-clientip', 'x-hostip', 'x-processinfo'].includes(k)) prod[k] = v; if (Object.keys(prod).length) e.producer = prod;
      const sa = xmlAttrs(/<Session\s([^>]*?)>/.exec(x)?.[1] ?? ''); if (sa.SID) e.source += ` (session ${sa.SID})`;
    }
    records += 1 + rq.headers.length;
    rec.entries.push(e);
  }
  const h = await part('_index.htm', INDEX_MOST); if (h) { const v = /Fiddler\s*v?([\d.]+)/i.exec(utf8Keep.decode(h)); if (v) rec.creator = `Fiddler ${v[1]}`; }
  if (!ids.length) rec.notes.push('No raw/NN_c.txt sessions were found in this archive.');
  return tell(rec, why);
}

// ── qlog (QUIC, HTTP/3) ────────────────────────────────────────────────────
export function readQlog(text: string): WebRecording {
  const rec: WebRecording = { format: 'qlog', entries: [], pages: [], quic: [], notes: [] };
  let traces: J[];
  if (text.includes('\u001e')) {
    const recs = text.split('\u001e').map((x) => x.trim()).filter(Boolean).map((x) => JSON.parse(x));
    const head = recs[0]; rec.version = head.qlog_version; rec.creator = head.title;
    traces = [{ ...(head.trace ?? {}), events: recs.slice(1) }];
  } else {
    const j = JSON.parse(text); rec.version = j.qlog_version; rec.creator = j.title || j.description || undefined;
    traces = j.traces ?? (j.trace ? [j.trace] : []);
  }
  traces.forEach((tr, ti) => {
    const cf: J = tr.common_fields ?? {}; const fields: string[] = tr.event_fields ?? ['relative_time', 'category', 'event', 'data'];
    const ref = typeof cf.reference_time === 'number' ? cf.reference_time : Number(cf.reference_time) || undefined;
    const c: QuicConnection = { n: ti + 1, source: `traces[${ti}]`, vantage: tr.vantage_point?.type, odcid: cf.ODCID ?? cf.odcid ?? cf.group_id ?? tr.title, start: ref, packetsSent: 0, packetsReceived: 0, bytesSent: 0, bytesReceived: 0, lost: 0, events: 0, eventNames: {}, requests: 0 };
    const streams = new Map<number, { req?: Header[]; res?: Header[]; first: number; last: number; reqBytes: number; resBytes: number; ev: number }>();
    for (const raw of tr.events ?? []) {
      const ev: J = Array.isArray(raw) ? Object.fromEntries(fields.map((f, k) => [f, raw[k]])) : raw;
      const name = String(ev.name ?? `${ev.category ?? ''}:${ev.event ?? ''}`); const d: J = ev.data ?? {};
      const time = Number(ev.time ?? ev.relative_time ?? 0);
      c.events++; c.eventNames[name] = (c.eventNames[name] ?? 0) + 1;
      const size = Number(d.raw?.length ?? d.header?.packet_size ?? d.packet_size ?? 0) || 0;
      if (/packet_sent$/.test(name)) { c.packetsSent++; c.bytesSent += size; }
      else if (/packet_received$/.test(name)) { c.packetsReceived++; c.bytesReceived += size; }
      else if (/packet_lost$/.test(name)) c.lost++;
      else if (/connection_started$/.test(name)) { c.local = d.src_ip ? `${d.src_ip}:${d.src_port}` : c.local; c.remote = d.dst_ip ? `${d.dst_ip}:${d.dst_port}` : c.remote; }
      else if (/connection_closed$/.test(name)) c.closed = [d.owner, d.connection_code ?? d.error_code ?? d.application_code, d.reason ?? d.trigger].filter((x) => x !== undefined && x !== '').join(' ') || 'closed';
      else if (/version_information$/.test(name) && d.chosen_version) c.version = String(d.chosen_version);
      const alpn = d.alpn ?? d.chosen_alpn?.string_value ?? d.chosen_alpn; if (typeof alpn === 'string' && alpn) c.alpn = alpn;
      if (/packet_(sent|received)$/.test(name) && d.header?.version && !c.version) c.version = String(d.header.version);
      if (/^(http|h3):frame_(created|parsed)$/.test(name)) {
        const sid = Number(d.stream_id); const fr: J = d.frame ?? {}; if (!Number.isFinite(sid)) continue;
        const s = streams.get(sid) ?? { first: time, last: time, reqBytes: 0, resBytes: 0, ev: 0 }; s.last = time; s.ev++;
        if (fr.frame_type === 'headers' && Array.isArray(fr.headers)) { const h = hdrs(fr.headers); if (h.some(([k]) => k === ':method')) s.req = h; else if (h.some(([k]) => k === ':status')) s.res = h; }
        else if (fr.frame_type === 'data') { const n = Number(d.length ?? d.raw?.length ?? fr.length ?? 0) || 0; if (s.res) s.resBytes += n; else s.reqBytes += n; }
        streams.set(sid, s);
      }
    }
    for (const [sid, s] of [...streams].sort((a, b) => a[0] - b[0])) {
      if (!s.req) continue;
      const g = (h: Header[] | undefined, k: string) => h?.find(([x]) => x === k)?.[1];
      const url = `${g(s.req, ':scheme') ?? 'https'}://${g(s.req, ':authority') ?? ''}${g(s.req, ':path') ?? '/'}`;
      rec.entries.push({ n: rec.entries.length + 1, source: `traces[${ti}] stream ${sid}`, start: ref !== undefined ? ref + s.first : undefined, time: s.last - s.first, method: g(s.req, ':method') ?? '', url, ...splitUrl(url), httpVersion: 'HTTP/3',
        status: s.res ? Number(g(s.res, ':status')) : undefined, reqHeaders: s.req, resHeaders: s.res ?? [], serverIp: c.remote,
        reqBody: s.reqBytes ? { size: s.reqBytes, note: 'qlog records sizes, not the bodies' } : undefined, resBody: { size: s.resBytes, mime: g(s.res, 'content-type'), note: 'qlog records sizes, not the bodies' } });
      c.requests++;
    }
    rec.quic!.push(c);
  });
  return rec;
}

// ── Playwright trace ZIP ───────────────────────────────────────────────────
const short = (v: unknown, n = 160) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > n ? `${s.slice(0, n)}…` : s ?? ''; };
function actionParams(p: J | undefined) {
  if (!p) return '';
  const keep: string[] = [];
  for (const [k, v] of Object.entries(p)) { if (v === undefined || k === 'timeout' || k === 'strict') continue; keep.push(`${k}=${/pass(word)?|secret|token/i.test(k) ? '•••' : short(v, 120)}`); }
  return keep.join(', ');
}
export async function readPlaywrightTrace(zip: Zip): Promise<WebRecording> {
  const rec: WebRecording = { format: 'Playwright trace', entries: [], pages: [], actions: [], console: [], trace: { screenshots: 0, snapshots: 0 }, notes: [] };
  const names = Object.keys(zip.files), why: string[] = []; let records = 0, notJson = 0;
  const skip = (e: unknown) => { if (!(e instanceof NotRead)) throw e; why.push(e.message); };
  /** The lines of a trace file one by one (all of them at once could be millions of texts). */
  async function* lines(n: string): AsyncGenerator<readonly [string, number]> {
    let text: string; try { text = await zip.text(zip.files[n], TRACE_MOST); } catch (e) { skip(e); return; }
    for (let at = 0, ln = 1; at <= text.length; ln++) {
      if (records > RECORDS_MOST) { why.push(`${n}: not read after line ${ln - 1}: the recording holds too many lines, headers and messages.`); return; }
      let end = text.indexOf('\n', at); if (end < 0) end = text.length;
      if (end - at > LINE_MOST) why.push(`${n}: line ${ln} was not read: it is longer than ${LINE_MOST / MB} MB.`);
      else { const l = text.slice(at, end); if (l.trim()) { if (zip.due) await zip.breathe(); yield [l, ln]; } }
      at = end + 1;
    }
  }
  const res = new Map<string, Uint8Array>(), unread = new Set<string>(); let resBytes = 0, full = false;
  for (const n of names) if (n.startsWith('resources/') && !zip.files[n].dir) {
    const size = claimed(zip.files[n]), sha1 = n.slice('resources/'.length);
    if (!full && resBytes + size > 200 * MB) { full = true; rec.notes.push(BODIES_FULL); }
    if (full) { unread.add(sha1); continue; }
    try { res.set(sha1, await zip.bytes(zip.files[n], 200 * MB)); resBytes += size; } catch (e) { skip(e); unread.add(sha1); }
  }
  // Many requests may name one saved body: it is turned into text once.
  const made = new Map<string, WebBody>();
  const saved: Saved = { gone: (sha1) => unread.has(sha1), body: (sha1, mime) => {
    const raw = res.get(sha1); if (!raw) return undefined;
    const key = `${sha1} ${mime ? TEXTY.test(mime) : 'no type'}`; let b = made.get(key); if (!b) made.set(key, b = makeBody(raw, [], undefined, mime));
    return { ...b, mime };
  } };
  let base: { wall: number; mono: number } | undefined;
  const wall = (t?: number) => (t === undefined ? undefined : base ? base.wall + (t - base.mono) : undefined);
  const open = new Map<string, TraceAction>();
  for (const tn of names.filter((n) => /(^|\/)(\d+-)?trace\.trace$/.test(n)).sort()) {
    for await (const [l, ln] of lines(tn)) {
      let ev: J; try { ev = JSON.parse(l); } catch { if (++notJson <= 100) rec.notes.push(`${tn} line ${ln} is not JSON`); records++; continue; }
      records++;
      const src = `${tn} line ${ln}`;
      if (ev.type === 'context-options') {
        rec.version ??= ev.version !== undefined ? `trace format ${ev.version}` : undefined; base ??= typeof ev.wallTime === 'number' ? { wall: ev.wallTime, mono: Number(ev.monotonicTime ?? 0) } : undefined;
        Object.assign(rec.trace!, { browser: ev.browserName, platform: ev.platform, title: ev.title, language: ev.sdkLanguage, viewport: ev.options?.viewport ? `${ev.options.viewport.width}×${ev.options.viewport.height}` : undefined });
      } else if (ev.type === 'before') {
        const a: TraceAction = { callId: String(ev.callId), title: ev.title ?? ev.apiName ?? `${ev.class ?? ''}.${ev.method ?? ''}`, params: actionParams(ev.params), start: wall(ev.startTime) ?? ev.startTime, source: src, page: ev.pageId };
        open.set(a.callId, a); rec.actions!.push(a);
      } else if (ev.type === 'after') {
        const a = open.get(String(ev.callId)); if (!a) continue;
        a.end = wall(ev.endTime) ?? ev.endTime; if (a.start !== undefined && a.end !== undefined) a.time = a.end - a.start;
        const er = ev.error?.message ?? ev.error?.error?.message; if (er) a.error = String(er).split('\n')[0];
      } else if (ev.type === 'console') rec.console!.push({ type: ev.messageType ?? 'log', text: String(ev.text ?? ''), time: wall(ev.time) ?? ev.time, where: ev.location?.url ? `${ev.location.url}:${ev.location.lineNumber ?? ''}` : undefined, source: src });
      else if (ev.type === 'event' && ev.method === 'pageError') rec.console!.push({ type: 'page error', text: String(ev.params?.error?.error?.message ?? ev.params?.error?.message ?? short(ev.params)), time: wall(ev.time) ?? ev.time, source: src });
      else if (ev.type === 'screencast-frame') rec.trace!.screenshots++;
      else if (ev.type === 'frame-snapshot') rec.trace!.snapshots++;
    }
  }
  for (const nn of names.filter((n) => /(^|\/)(\d+-)?trace\.network$/.test(n)).sort()) {
    for await (const [l, ln] of lines(nn)) {
      let ev: J; try { ev = JSON.parse(l); } catch { records++; continue; }
      if (ev.type !== 'resource-snapshot' || !ev.snapshot) continue;
      const e = harEntry(ev.snapshot, rec.entries.length + 1, `${nn} line ${ln}`, saved);
      records += 1 + e.reqHeaders.length + e.resHeaders.length + (e.query?.length ?? 0) + (e.messages?.length ?? 0);
      rec.entries.push(e);
    }
  }
  if (notJson > 100) rec.notes.push(`${(notJson - 100).toLocaleString('en-US')} more lines are not JSON.`);
  if (!names.some((n) => /trace\.trace$/.test(n))) rec.notes.push('No trace.trace file: this ZIP may not be a Playwright trace.');
  tell(rec, why);
  if (full) rec.unread = [...(rec.unread ?? []), BODIES_FULL];
  return rec;
}

// ── which format, and one entry point ──────────────────────────────────────
export type WebFormat = 'har' | 'mitmproxy' | 'saz' | 'qlog' | 'playwright';
export function webRecordingFormat(head: Uint8Array, name: string, zipNames?: string[]): WebFormat | null {
  if (zipNames?.length) {
    if (zipNames.some((n) => /^raw\/\d+_c\.txt$/i.test(n))) return 'saz';
    if (zipNames.some((n) => /(^|\/)(\d+-)?trace\.(trace|network)$/.test(n))) return 'playwright';
    return null;
  }
  const lower = name.toLowerCase(); const t = latin1(head.subarray(0, 4096)).replace(/^\uFEFF|^\xEF\xBB\xBF/, '');
  if (/^\s*\{/.test(t) && /"log"\s*:\s*\{/.test(t) && /"(version|creator|entries|pages)"\s*:/.test(t)) return 'har';
  if (/"qlog_(version|format)"\s*:/.test(t) || t.startsWith('\u001e') || /\.s?qlog$/.test(lower)) return 'qlog';
  if (isMitm(head) || /\.(mitm|flows?)$/.test(lower) && /^\d+:/.test(t)) return 'mitmproxy';
  if (lower.endsWith('.har') && /^\s*\{/.test(t)) return 'har';
  return null;
}
export async function readWebRecording(b: Uint8Array, name: string, o: { decoder?: Decoder } = {}): Promise<WebRecording> {
  const isZip = b[0] === 0x50 && b[1] === 0x4b;
  if (isZip) {
    const zip = await openRecording(b); const f = webRecordingFormat(b, name, Object.keys(zip.files));
    if (f === 'saz') return readSaz(zip, o.decoder);
    if (f === 'playwright') return readPlaywrightTrace(zip);
    throw new Error('This ZIP is not a Fiddler .saz or a Playwright trace.');
  }
  const f = webRecordingFormat(b, name);
  if (f === 'mitmproxy') return readMitm(b, o.decoder);
  if (f === 'qlog') return readQlog(utf8.decode(b));
  if (f === 'har') return readHar(utf8.decode(b));
  throw new Error('Not a recognised web recording (HAR, mitmproxy, Fiddler SAZ, qlog, Playwright trace).');
}

// ── reading it: secrets masked, API surface, summary, filter ───────────────
const SECRET_HEADERS = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|x-amz-security-token|x-goog-api-key)$/i;
export const SECRET_PARAM = /(pass(word)?|secret|token|api[_-]?key|apikey|auth|sig(nature)?|session|sid|code|key)$/i;
export const isSecretHeader = (name: string) => SECRET_HEADERS.test(name);
const dots = (v: string) => `•••(${v.length})`;
/** A header value with the secret part hidden: the kind and length stay visible. */
export function maskHeader(name: string, value: string): string {
  const n = name.toLowerCase();
  if (!SECRET_HEADERS.test(n)) return value;
  if (n === 'set-cookie') { const [first, ...attrs] = value.split(';'); const eq = first.indexOf('='); return [eq > 0 ? `${first.slice(0, eq)}=${dots(first.slice(eq + 1))}` : dots(first), ...attrs].join(';'); }
  if (n === 'cookie') return value.split(';').map((c) => { const eq = c.indexOf('='); return eq > 0 ? `${c.slice(0, eq)}=${dots(c.slice(eq + 1))}` : dots(c); }).join(';');
  const sp = value.indexOf(' ');
  if (/authorization$/.test(n) && sp > 0) return `${value.slice(0, sp)} ${dots(value.slice(sp + 1))}`;
  return dots(value);
}
export const maskUrl = (url: string) => { try { const u = new URL(url); for (const [k, v] of [...u.searchParams]) if (SECRET_PARAM.test(k)) u.searchParams.set(k, dots(v)); return u.toString().replace(/%E2%80%A2/g, '•').replace(/%28/g, '(').replace(/%29/g, ')'); } catch { return url; } };

/** A path with its ids replaced: /api/users/42 → /api/users/{n}. */
export function pathTemplate(path: string): string {
  return path.split('/').map((s) => {
    if (!s) return s;
    if (/^\d+$/.test(s)) return '{n}';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return '{uuid}';
    if (/^[0-9a-f]{12,}$/i.test(s)) return '{hex}';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return '{date}';
    if (/^[^@/]+@[^@/]+\.[a-z]{2,}$/i.test(s)) return '{email}';
    if (s.length >= 20 && /^[A-Za-z0-9_-]+$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s)) return '{token}';
    return s;
  }).join('/');
}
/** The shape of a JSON value without its values: {id: number, tags: [string]}. */
export function jsonOutline(v: unknown, depth = 0): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.length ? `[${jsonOutline(v[0], depth + 1)}${v.length > 1 ? ', …' : ''}]` : '[]';
  if (typeof v === 'object') {
    if (depth > 5) return '{…}';
    const ks = Object.keys(v as object); const shown = ks.slice(0, 30).map((k) => `${/^[\w$]+$/.test(k) ? k : JSON.stringify(k)}: ${jsonOutline((v as J)[k], depth + 1)}`);
    return `{${shown.join(', ')}${ks.length > 30 ? `, … ${ks.length - 30} more` : ''}}`;
  }
  return typeof v;
}
const outlineOf = (b?: WebBody) => { if (!b?.text || !/json/i.test(b.mime ?? '') && !/^\s*[[{]/.test(b.text)) return undefined; try { return jsonOutline(JSON.parse(b.text)); } catch { return undefined; } };
const baseMime = (m?: string) => (m ?? '').split(';')[0].trim().toLowerCase();
export function entryKind(e: WebEntry): 'api' | 'page' | 'script' | 'style' | 'image' | 'font' | 'media' | 'other' {
  const m = baseMime(e.resBody?.mime ?? header(e.resHeaders, 'content-type')); const rt = (e.resourceType ?? '').toLowerCase();
  if (['xhr', 'fetch', 'websocket', 'eventsource'].includes(rt) || /json|xml|grpc|protobuf|graphql/.test(m) || e.method !== 'GET' && e.method !== 'HEAD' && e.method !== 'CONNECT' || /\/(api|graphql|v\d+)\b/i.test(e.path)) return 'api';
  if (m === 'text/html' || rt === 'document') return 'page';
  if (/javascript|ecmascript/.test(m) || rt === 'script') return 'script';
  if (m === 'text/css' || rt === 'stylesheet') return 'style';
  if (m.startsWith('image/') || rt === 'image') return 'image';
  if (m.startsWith('font/') || /woff|opentype|truetype/.test(m) || rt === 'font') return 'font';
  if (/^(audio|video)\//.test(m) || rt === 'media') return 'media';
  return 'other';
}
export interface ApiRoute { key: string; method: string; origin: string; template: string; kind: ReturnType<typeof entryKind>; count: number; statuses: Record<string, number>; queryKeys: string[]; mime?: string; requestOutline?: string; responseOutline?: string; avgTime?: number; entries: number[] }
export function apiSurface(entries: WebEntry[]): ApiRoute[] {
  const m = new Map<string, ApiRoute & { t: number[] }>();
  for (const e of entries) {
    if (e.method === 'CONNECT' || e.notKept) continue; // what others asked for is not the site's API
    const origin = e.scheme && e.host ? `${e.scheme}://${e.host}` : e.host; const template = pathTemplate(e.path || '/'); const key = `${e.method} ${origin}${template}`;
    const r = m.get(key) ?? { key, method: e.method, origin, template, kind: entryKind(e), count: 0, statuses: {}, queryKeys: [], entries: [], t: [] };
    r.count++; r.entries.push(e.n); const st = e.status === undefined ? (e.error ? 'failed' : 'none') : String(e.status); r.statuses[st] = (r.statuses[st] ?? 0) + 1;
    for (const [k] of e.query) if (!r.queryKeys.includes(k)) r.queryKeys.push(k);
    r.mime ??= baseMime(e.resBody?.mime ?? header(e.resHeaders, 'content-type')) || undefined;
    r.requestOutline ??= outlineOf(e.reqBody); r.responseOutline ??= outlineOf(e.resBody);
    if (e.time !== undefined) r.t.push(e.time);
    m.set(key, r);
  }
  const order = ['api', 'page', 'other', 'script', 'style', 'image', 'font', 'media'];
  return [...m.values()].map(({ t, ...r }) => ({ ...r, avgTime: t.length ? t.reduce((a, b) => a + b, 0) / t.length : undefined }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.origin.localeCompare(b.origin) || a.template.localeCompare(b.template) || a.method.localeCompare(b.method));
}
export function summariseRecording(rec: WebRecording) {
  const es = rec.entries; const times = es.map((e) => e.start).filter((x): x is number => x !== undefined);
  const hosts = new Map<string, { host: string; requests: number; bytes: number; ips: Set<string> }>();
  const statuses: Record<string, number> = {}, methods: Record<string, number> = {}, kinds: Record<string, number> = {};
  const cookies: { host: string; name: string; flags: string; entry: number }[] = []; const auth: { host: string; header: string; value: string; entry: number }[] = []; const seenAuth = new Set<string>();
  let bytes = 0;
  for (const e of es) {
    const h = hosts.get(e.host) ?? { host: e.host, requests: 0, bytes: 0, ips: new Set<string>() }; h.requests++; h.bytes += e.resBody?.size ?? 0; if (e.serverIp) h.ips.add(e.serverIp); hosts.set(e.host, h);
    bytes += e.resBody?.size ?? 0;
    const st = e.status === undefined ? (e.error ? 'failed' : 'no answer') : e.status === 0 ? 'failed' : `${String(e.status)[0]}xx`; statuses[st] = (statuses[st] ?? 0) + 1;
    methods[e.method] = (methods[e.method] ?? 0) + 1; const k = entryKind(e); kinds[k] = (kinds[k] ?? 0) + 1;
    for (const [n, v] of e.resHeaders) if (n.toLowerCase() === 'set-cookie') { const [first, ...attrs] = v.split(';'); cookies.push({ host: e.host, name: first.split('=')[0].trim(), flags: attrs.map((a) => a.trim().split('=')[0]).filter(Boolean).join(', '), entry: e.n }); }
    for (const [n, v] of e.reqHeaders) if (/^(authorization|proxy-authorization|x-api-key|api-key|x-auth-token|x-access-token|x-goog-api-key)$/i.test(n)) { const key = `${e.host} ${n.toLowerCase()} ${v.split(' ')[0]}`; if (!seenAuth.has(key)) { seenAuth.add(key); auth.push({ host: e.host, header: n, value: maskHeader(n, v), entry: e.n }); } }
  }
  return {
    format: rec.format, version: rec.version, creator: rec.creator, browser: rec.browser, requests: es.length, pages: rec.pages.length,
    from: times.length ? Math.min(...times) : undefined, to: times.length ? Math.max(...times.map((t, i) => t + (es.filter((e) => e.start !== undefined)[i]?.time ?? 0))) : undefined,
    bytes, hosts: [...hosts.values()].sort((a, b) => b.requests - a.requests).map((h) => ({ host: h.host, requests: h.requests, bytes: h.bytes, ips: [...h.ips] })),
    statuses, methods, kinds, cookies, auth,
    failed: es.filter((e) => e.error || e.status === 0).map((e) => ({ entry: e.n, url: maskUrl(e.url), error: e.error ?? 'no answer' })),
    websockets: es.filter((e) => e.protocol === 'websocket').length, tunnels: es.filter((e) => e.protocol === 'tunnel').length,
    processes: [...new Set(es.map((e) => e.process).filter(Boolean) as string[])],
    slowest: [...es].filter((e) => e.time !== undefined).sort((a, b) => b.time! - a.time!).slice(0, 5).map((e) => ({ entry: e.n, method: e.method, url: maskUrl(e.url), time: e.time! })),
    notes: rec.notes,
  };
}
/** Words must all match; host:, status: (404, 4xx), method:, type: (api, image…), mime: narrow it. */
export function filterEntries(es: WebEntry[], q: string): WebEntry[] {
  const parts = q.trim().toLowerCase().split(/\s+/).filter(Boolean); if (!parts.length) return es;
  return es.filter((e) => parts.every((p) => {
    const [k, v] = p.includes(':') && !p.startsWith('http') ? [p.slice(0, p.indexOf(':')), p.slice(p.indexOf(':') + 1)] : ['', p];
    if (k === 'host') return e.host.toLowerCase().includes(v);
    if (k === 'status') return v.endsWith('xx') ? String(e.status ?? '')[0] === v[0] : String(e.status ?? (e.error ? 'failed' : '')) === v;
    if (k === 'method') return e.method.toLowerCase() === v;
    if (k === 'type') return entryKind(e) === v;
    if (k === 'mime') return (e.resBody?.mime ?? '').toLowerCase().includes(v);
    return `${e.method} ${e.url} ${e.status ?? ''} ${e.resBody?.mime ?? ''} ${e.process ?? ''} ${e.error ?? ''}`.toLowerCase().includes(p);
  }));
}
/** A body for reading: JSON pretty, text as is, other bytes as a hex start. */
export function showBody(b: WebBody | undefined, max = 200_000): string {
  if (!b) return '';
  if (b.text !== undefined) { if (/json/i.test(b.mime ?? '') || /^\s*[[{]/.test(b.text)) { try { const s = JSON.stringify(JSON.parse(b.text), null, 2); return s.length > max ? `${s.slice(0, max)}\n… (${s.length} characters)` : s; } catch { /* as text */ } } return b.text.length > max ? `${b.text.slice(0, max)}\n… (${b.text.length} characters)` : b.text; }
  if (b.bytes) { const n = Math.min(b.bytes.length, 512); let s = ''; for (let i = 0; i < n; i += 16) s += `${i.toString(16).padStart(6, '0')}  ${[...b.bytes.subarray(i, Math.min(i + 16, n))].map((x) => x.toString(16).padStart(2, '0')).join(' ')}\n`; return `${s}${b.bytes.length > n ? `… ${b.bytes.length} bytes` : ''}`; }
  return b.note ?? '';
}
