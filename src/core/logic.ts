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
 * Logic-analyser recordings, read by File Lens itself: sigrok/PulseView sessions (.sr), Value Change Dumps (.vcd)
 * and digital CSV exports (Saleae Logic and others). Every channel becomes a list of level changes; File Lens's own
 * UART, I²C and SPI decoders read bytes from them, and it guesses which channels carry which. Pure functions.
 */
import { MB } from './inflate';
import { claimed, NotRead, Zip } from './zip';

export interface Channel { name: string; initial: 0 | 1; edges: number[] } // times in seconds where the level flips
export interface LogicCapture { format: 'sigrok session' | 'VCD' | 'CSV'; rate?: number; seconds: number; channels: Channel[]; analog: string[]; meta: Record<string, string>; notes: string[];
  /** What of the samples was not read, each with the reason (also in `notes`): what is decoded from them is not all there was. */
  unread?: string[] }

const HZ = (s: string) => { const m = /^\s*([\d.]+)\s*(g|m|k)?hz/i.exec(s); if (!m) return undefined; return Number(m[1]) * ({ g: 1e9, m: 1e6, k: 1e3 }[(m[2] ?? '').toLowerCase() as 'g'] ?? 1); };
function ini(text: string) { const out: Record<string, Record<string, string>> = {}; let sec = ''; for (const l of text.split(/\r?\n/)) { const s = /^\s*\[(.+)\]\s*$/.exec(l); if (s) { sec = s[1]; out[sec] = {}; continue; } const kv = /^\s*([^=#;]+?)\s*=\s*(.*)$/.exec(l); if (kv && sec) out[sec][kv[1]] = kv[2].trim(); } return out; }

// A .sr session is a ZIP. All its samples are one stretch of memory: 1 GB is 8 channels at 24 MHz for 44 seconds, and may be one part (older sessions have
// no pieces). Every change of level is kept as a number: 30,000,000 of them are some 300 MB. Sessions have some dozens of channels, not thousands.
const SESSION_MOST = 1024 * MB, TEXT_MOST = 16 * MB, EDGES_MOST = 30_000_000, PROBES_MOST = 1024;

/** Bits of fixed-rate samples (unitsize bytes each, bit i = channel i) to level-change lists. `read`: how many samples it got through. */
function fromSamples(data: Uint8Array, unit: number, names: string[], rate: number): { channels: Channel[]; read: number } {
  const n = Math.floor(data.length / unit); let edges = 0; const chans = names.map((name) => ({ name, initial: 0 as 0 | 1, edges: [] as number[] }));
  const prev = new Array(names.length).fill(-1);
  let i = 0;
  for (; i < n && edges <= EDGES_MOST; i++) {
    for (let c = 0; c < names.length; c++) {
      const v = (data[i * unit + (c >> 3)] >> (c & 7)) & 1;
      if (prev[c] < 0) { chans[c].initial = v as 0 | 1; prev[c] = v; } else if (v !== prev[c]) { chans[c].edges.push(i / rate); prev[c] = v; edges++; }
    }
  }
  return { channels: chans, read: i };
}
export async function readSigrok(b: Uint8Array): Promise<LogicCapture> {
  const zip = await Zip.open(b, SESSION_MOST); const notes: string[] = [], unread: string[] = [];
  const small = async (n: string) => { const f = zip.file(n); return f ? zip.text(f, TEXT_MOST) : undefined; };
  let ver: string | undefined; try { ver = (await small('version'))?.trim(); } catch (e) { if (!(e instanceof NotRead)) throw e; notes.push(e.message); }
  const m = ini((await small('metadata')) ?? '');
  const dev = m['device 1'] ?? Object.entries(m).find(([k]) => k.startsWith('device'))?.[1];
  if (!dev) throw new Error('No [device 1] in the session metadata.');
  const rate = HZ(dev.samplerate ?? '') ?? 1; if (!dev.samplerate) notes.push('No sample rate in the session; times are in samples.');
  const total = Number(dev['total probes'] ?? 0); const unit = Number(dev.unitsize ?? Math.max(1, Math.ceil(total / 8)));
  if (total > PROBES_MOST) throw new Error(`The session metadata names ${total.toLocaleString('en-US')} channels: File Lens reads up to ${PROBES_MOST}.`);
  const names = Array.from({ length: total }, (_, i) => dev[`probe${i + 1}`] ?? `D${i}`);
  const cap = dev.capturefile ?? 'logic-1';
  const parts = Object.keys(zip.files).filter((n) => !zip.files[n].dir && (n === cap || n.startsWith(`${cap}-`))).sort((a, c) => (Number(a.split('-').pop()) || 0) - (Number(c.split('-').pop()) || 0));
  // One after the other, straight into one stretch of memory. A piece that is not read ends the recording there: what comes after it has no place in time.
  const room = Math.min(SESSION_MOST, parts.reduce((a, p) => a + claimed(zip.files[p]), 0));
  let all: Uint8Array = new Uint8Array(parts.length > 1 ? room : 0), o = 0;
  for (const [i, p] of parts.entries()) {
    let c: Uint8Array;
    try { c = await zip.bytes(zip.files[p], SESSION_MOST); }
    catch (e) { if (!(e instanceof NotRead) || !i) throw e; unread.push(`${e.message} The recording is shown up to there; ${parts.length - i} of ${parts.length} pieces of samples were not read.`); break; }
    if (parts.length === 1) all = c; else all.set(c, o);
    o += c.length;
  }
  all = all.subarray(0, o);
  const analog = Object.keys(dev).filter((k) => /^analog\d+$/.test(k)).map((k) => dev[k]);
  if (analog.length) notes.push(`${analog.length} analog channel(s) (${analog.join(', ')}) are listed but not read here.`);
  const meta: Record<string, string> = { 'session version': ver ?? '?', ...(m.global ?? {}), ...Object.fromEntries(Object.entries(dev).filter(([k]) => !/^probe\d+$/.test(k))) };
  const { channels, read } = fromSamples(all, unit, names, rate), seconds = Math.floor(all.length / unit);
  if (read < seconds) unread.push(`More than ${EDGES_MOST.toLocaleString('en-US')} changes of level: only the first ${read.toLocaleString('en-US')} of ${seconds.toLocaleString('en-US')} samples were read.`);
  return { format: 'sigrok session', rate, seconds: read / rate, channels, analog, meta, notes: [...notes, ...unread], ...(unread.length ? { unread } : {}) };
}
const VCD_UNIT: Record<string, number> = { s: 1, ms: 1e-3, us: 1e-6, ns: 1e-9, ps: 1e-12, fs: 1e-15 };
export function readVcd(text: string): LogicCapture {
  const notes: string[] = []; const meta: Record<string, string> = {};
  let scale = 1e-9; const ids = new Map<string, Channel>(); const wide: string[] = []; const scope: string[] = [];
  const head = text.indexOf('$enddefinitions'); if (head < 0) throw new Error('Not a VCD file: no $enddefinitions.');
  for (const m of text.slice(0, head).matchAll(/\$(\w+)\s+([\s\S]*?)\s*\$end/g)) {
    const [, k, v] = m;
    if (k === 'timescale') { const t = /^\s*(\d+)\s*(s|ms|us|ns|ps|fs)/.exec(v); if (t) scale = Number(t[1]) * VCD_UNIT[t[2]]; meta.timescale = v.trim(); }
    else if (k === 'scope') scope.push(v.trim().split(/\s+/).pop() ?? '');
    else if (k === 'upscope') scope.pop();
    else if (k === 'var') { const p = v.trim().split(/\s+/); const [, size, id, ...nm] = p; const name = [...scope.filter(Boolean).slice(1), nm.join(' ').replace(/\s*\[\d+(:\d+)?\]$/, '')].join('.'); if (Number(size) === 1 && !ids.has(id)) ids.set(id, { name, initial: 0, edges: [] }); else if (Number(size) !== 1) wide.push(name); }
    else if (['date', 'version', 'comment'].includes(k)) meta[k] = v.trim();
  }
  if (wide.length) notes.push(`${wide.length} bus signal(s) wider than one bit are not listed: ${wide.slice(0, 8).join(', ')}`);
  let t = 0, t0: number | undefined; const level = new Map<string, number>(); let last = 0;
  for (const tok of text.slice(head).split(/\s+/)) {
    if (!tok || tok.startsWith('$')) continue;
    if (tok[0] === '#') { t = Number(tok.slice(1)) * scale; t0 ??= t; last = t; continue; }
    if ('01xzXZ'.includes(tok[0]) && tok.length > 1) {
      const id = tok.slice(1), ch = ids.get(id); if (!ch) continue; const v = tok[0] === '1' ? 1 : 0; const p = level.get(id);
      if (p === undefined) { ch.initial = v as 0 | 1; } else if (p !== v) ch.edges.push(t - (t0 ?? 0)); level.set(id, v);
    }
  }
  return { format: 'VCD', seconds: last - (t0 ?? 0), channels: [...ids.values()], analog: [], meta, notes };
}
export function readLogicCsv(text: string): LogicCapture {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()); if (lines.length < 2) throw new Error('Too few lines for a capture.');
  const sep = lines[0].includes(';') ? ';' : ','; const head = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ''));
  const tcol = head.findIndex((h) => /^time/i.test(h)); if (tcol < 0) throw new Error('No Time column.');
  const unit = /\[ms\]/i.test(head[tcol]) ? 1e-3 : /\[us\]|\[µs\]/i.test(head[tcol]) ? 1e-6 : /\[ns\]/i.test(head[tcol]) ? 1e-9 : 1;
  const cols = head.map((h, i) => ({ h, i })).filter((c) => c.i !== tcol);
  const chans: Channel[] = cols.map((c) => ({ name: c.h, initial: 0, edges: [] })); const prev = cols.map(() => -1); let t0: number | undefined, last = 0;
  for (const l of lines.slice(1)) {
    const v = l.split(sep).map((x) => x.trim()); const t = Number(v[tcol]) * unit; if (!Number.isFinite(t)) continue; t0 ??= t; last = t;
    cols.forEach((c, k) => { const x = Number(v[c.i]) ? 1 : 0; if (prev[k] < 0) chans[k].initial = x as 0 | 1; else if (x !== prev[k]) chans[k].edges.push(t - t0!); prev[k] = x; });
  }
  return { format: 'CSV', seconds: last - (t0 ?? 0), channels: chans, analog: [], meta: {}, notes: ['A CSV export lists level changes; the last level lasts until the last time in the file.'] };
}
export type LogicFormat = 'sr' | 'vcd' | 'csv';
export function logicFormat(head: Uint8Array, name: string, zipNames?: string[]): LogicFormat | null {
  if (zipNames?.includes('metadata') && zipNames.some((n) => /^logic-\d/.test(n) || n === 'version')) return 'sr';
  if (/\.sr$/i.test(name) && head[0] === 0x50 && head[1] === 0x4b) return 'sr';
  const t = new TextDecoder().decode(head.subarray(0, 2048));
  if (/\$(timescale|var|scope|date|version)\b[\s\S]*\$end/.test(t)) return 'vcd';
  if (/^\s*"?time(\s*\[\w+\])?"?\s*[,;]\s*"?(channel|d\d|ch\d|\w+)/i.test(t) && /\.csv$/i.test(name) && /\n\s*[-\d.e]+\s*[,;]\s*[01]\b/.test(t)) return 'csv';
  return null;
}
export async function readLogic(b: Uint8Array, name: string): Promise<LogicCapture> {
  if (b[0] === 0x50 && b[1] === 0x4b) return readSigrok(b);
  const f = logicFormat(b, name); const text = new TextDecoder().decode(b);
  if (f === 'vcd') return readVcd(text);
  if (f === 'csv') return readLogicCsv(text);
  throw new Error('Not a recognised logic recording (sigrok .sr, VCD, digital CSV).');
}

/** Level of a channel at time t. */
export function levelAt(c: Channel, t: number): 0 | 1 {
  let lo = 0, hi = c.edges.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (c.edges[mid] <= t) lo = mid + 1; else hi = mid; }
  return ((c.initial + lo) & 1) as 0 | 1;
}
export interface ChannelStats { name: string; edges: number; idle: 0 | 1; shortest?: number; frequency?: number; dutyHigh: number }
export function channelStats(cap: LogicCapture): ChannelStats[] {
  return cap.channels.map((c) => {
    let shortest = Infinity; for (let i = 1; i < c.edges.length; i++) shortest = Math.min(shortest, c.edges[i] - c.edges[i - 1]);
    let high = 0, lvl = c.initial, t = 0; for (const e of c.edges) { if (lvl) high += e - t; t = e; lvl = (lvl ^ 1) as 0 | 1; } if (lvl) high += cap.seconds - t;
    const idle = c.initial; // the level it rests at before anything happens
    return { name: c.name, edges: c.edges.length, idle, shortest: Number.isFinite(shortest) ? shortest : undefined, frequency: c.edges.length > 2 ? (c.edges.length / 2) / Math.max(1e-12, c.edges[c.edges.length - 1] - c.edges[0]) : undefined, dutyHigh: cap.seconds > 0 ? high / cap.seconds : 0 };
  });
}

// ── decoders ───────────────────────────────────────────────────────────────
export interface Frame { time: number; end?: number; text: string; bytes?: number[]; error?: string }
const BAUDS = [300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 31250, 38400, 57600, 74880, 115200, 230400, 250000, 460800, 500000, 921600, 1000000, 1500000, 2000000, 3000000];
/** A baud rate from the shortest level that repeats (one bit). */
export function guessBaud(c: Channel): number | undefined {
  if (c.edges.length < 4) return undefined;
  const w: number[] = []; for (let i = 1; i < c.edges.length; i++) w.push(c.edges[i] - c.edges[i - 1]);
  w.sort((a, b) => a - b); const bit = w[Math.floor(w.length * 0.05)]; if (!(bit > 0)) return undefined;
  const raw = 1 / bit; return BAUDS.reduce((best, b) => (Math.abs(Math.log(b / raw)) < Math.abs(Math.log(best / raw)) ? b : best), BAUDS[0]);
}
const show = (b: number) => (b >= 32 && b < 127 ? String.fromCharCode(b) : `\\x${b.toString(16).padStart(2, '0')}`);
export function decodeUart(cap: LogicCapture, o: { channel: string; baud?: number; bits?: number; parity?: 'none' | 'even' | 'odd'; stop?: number; invert?: boolean }) {
  const c = cap.channels.find((x) => x.name === o.channel); if (!c) throw new Error(`No channel ${o.channel}.`);
  const baud = o.baud ?? guessBaud(c); if (!baud) throw new Error(`Channel ${o.channel} has too few changes to find a baud rate.`);
  const bits = o.bits ?? 8, par = o.parity ?? 'none', stop = o.stop ?? 1, T = 1 / baud;
  const lv = (t: number) => (o.invert ? 1 - levelAt(c, t) : levelAt(c, t));
  const frames: Frame[] = []; let i = 0;
  while (i < c.edges.length && frames.length < 200_000) {
    const t = c.edges[i];
    if (lv(t + T * 0.01) !== 0 || lv(t - T * 0.01) !== 1) { i++; continue; } // not a falling (start) edge
    if (lv(t + T / 2) !== 0) { i++; continue; } // glitch
    let v = 0; for (let k = 0; k < bits; k++) v |= lv(t + T * (1.5 + k)) << k;
    let err: string | undefined;
    if (par !== 'none') { const p = lv(t + T * (1.5 + bits)); let ones = p; for (let k = 0; k < bits; k++) ones += (v >> k) & 1; if ((ones & 1) !== (par === 'odd' ? 1 : 0)) err = 'parity'; }
    const stopAt = t + T * (1.5 + bits + (par !== 'none' ? 1 : 0)); if (lv(stopAt) !== 1) err = err ? `${err}, framing` : 'framing';
    const end = stopAt + T * (stop - 0.5);
    frames.push({ time: t, end, text: show(v), bytes: [v], error: err });
    while (i < c.edges.length && c.edges[i] < end - T * 0.5) i++;
  }
  return { decoder: 'uart', channel: o.channel, baud, settings: `${bits}${par[0].toUpperCase()}${stop}`, frames, text: frames.filter((f) => !f.error).map((f) => String.fromCharCode(f.bytes![0])).join('') };
}
export function decodeI2c(cap: LogicCapture, o: { scl: string; sda: string }) {
  const scl = cap.channels.find((x) => x.name === o.scl), sda = cap.channels.find((x) => x.name === o.sda);
  if (!scl || !sda) throw new Error('Give the SCL and SDA channels.');
  type Ev = { t: number; k: 'start' | 'stop' | 'bit'; v?: number };
  const ev: Ev[] = [];
  for (const t of sda.edges) if (levelAt(scl, t) === 1) ev.push({ t, k: levelAt(sda, t) === 0 ? 'start' : 'stop' });
  for (const t of scl.edges) if (levelAt(scl, t) === 1) ev.push({ t, k: 'bit', v: levelAt(sda, t) });
  ev.sort((a, b) => a.t - b.t);
  const frames: (Frame & { address?: number; read?: boolean; acks?: boolean[] })[] = []; let cur: (typeof frames)[number] | null = null; let bitsBuf: number[] = [];
  for (const e of ev) {
    if (e.k === 'start') { if (cur) frames.push(cur); cur = { time: e.t, text: '', bytes: [], acks: [] }; bitsBuf = []; continue; }
    if (e.k === 'stop') { if (cur) { cur.end = e.t; frames.push(cur); } cur = null; continue; }
    if (!cur) continue; bitsBuf.push(e.v!);
    if (bitsBuf.length === 9) {
      const byte = bitsBuf.slice(0, 8).reduce((a, b) => (a << 1) | b, 0); const ack = bitsBuf[8] === 0; bitsBuf = [];
      if (cur.address === undefined) { cur.address = byte >> 1; cur.read = !!(byte & 1); } else cur.bytes!.push(byte);
      cur.acks!.push(ack);
    }
  }
  if (cur) frames.push(cur);
  for (const f of frames) f.text = `${f.read ? 'read from' : 'write to'} 0x${(f.address ?? 0).toString(16).padStart(2, '0')}${f.acks?.[0] === false ? ' (no ACK)' : ''}: ${f.bytes!.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
  return { decoder: 'i2c', scl: o.scl, sda: o.sda, frames };
}
export function decodeSpi(cap: LogicCapture, o: { clk: string; mosi?: string; miso?: string; cs?: string; mode?: number; bits?: number; lsbFirst?: boolean; csActiveHigh?: boolean }) {
  const clk = cap.channels.find((x) => x.name === o.clk); if (!clk) throw new Error(`No channel ${o.clk}.`);
  const ch = (n?: string) => (n ? cap.channels.find((x) => x.name === n) : undefined);
  const mosi = ch(o.mosi), miso = ch(o.miso), cs = ch(o.cs); const mode = o.mode ?? 0, cpol = mode >> 1, cpha = mode & 1, bits = o.bits ?? 8;
  const sampleRising = cpol === cpha; // modes 0 and 3 sample on rising edges
  const active = (t: number) => !cs || levelAt(cs, t) === (o.csActiveHigh ? 1 : 0);
  const frames: (Frame & { mosi: number[]; miso: number[] })[] = []; let cur: (typeof frames)[number] | null = null; let n = 0, a = 0, b = 0, last = -1;
  const csEdges = new Set(cs?.edges ?? []);
  const halves: number[] = []; for (let i = 1; i < clk.edges.length; i++) halves.push(clk.edges[i] - clk.edges[i - 1]); halves.sort((x, y) => x - y);
  const period = 2 * (halves[Math.floor(halves.length / 2)] ?? 0);
  for (const t of [...clk.edges, ...(cs?.edges ?? [])].sort((x, y) => x - y)) {
    if (csEdges.has(t)) { if (cur && cur.mosi.length + cur.miso.length) { cur.end = t; frames.push(cur); } cur = null; n = 0; a = 0; b = 0; continue; }
    const rising = levelAt(clk, t) === 1; if (rising !== sampleRising || !active(t)) continue;
    if (!cs && cur && last >= 0 && t - last > 10 * period) { frames.push(cur); cur = null; n = 0; a = 0; b = 0; } // a pause starts a new frame
    cur ??= { time: t, text: '', mosi: [], miso: [] };
    const bm = mosi ? levelAt(mosi, t) : 0, bs = miso ? levelAt(miso, t) : 0;
    if (o.lsbFirst) { a |= bm << n; b |= bs << n; } else { a = (a << 1) | bm; b = (b << 1) | bs; }
    n++; last = t;
    if (n === bits) { cur.mosi.push(a); cur.miso.push(b); n = 0; a = 0; b = 0; }
  }
  if (cur && cur.mosi.length) frames.push(cur);
  const hex = (x: number[]) => x.map((v) => v.toString(16).padStart(Math.ceil(bits / 4), '0')).join(' ');
  for (const f of frames) f.text = `${mosi ? `MOSI ${hex(f.mosi)}` : ''}${mosi && miso ? ' · ' : ''}${miso ? `MISO ${hex(f.miso)}` : ''}`;
  return { decoder: 'spi', mode, frames };
}
/** Which channels look like UART, I²C or SPI. */
export function guessBuses(cap: LogicCapture) {
  const st = channelStats(cap); const out: { decoder: 'uart' | 'i2c' | 'spi'; channels: Record<string, string>; why: string }[] = [];
  const byName = (n: string) => cap.channels.find((c) => c.name === n)!;
  const busy = st.filter((s) => s.edges >= 8);
  const span = (c: Channel) => [c.edges[0], c.edges[c.edges.length - 1]] as const;
  const high = (c: Channel, from: number, to: number) => { let h = 0, t = from, l = levelAt(c, from); for (const e of c.edges) { if (e <= from || e >= to) continue; if (l) h += e - t; t = e; l = (l ^ 1) as 0 | 1; } if (l) h += to - t; return h / Math.max(1e-15, to - from); };
  const isClock = (c: Channel) => {
    const w: number[] = []; for (let i = 1; i < c.edges.length; i++) w.push(c.edges[i] - c.edges[i - 1]);
    const sorted = [...w].sort((x, y) => x - y); const m = sorted[Math.floor(sorted.length / 2)];
    const steady = w.filter((x) => Math.abs(x - m) < m * 0.2).length / w.length; const [a, z] = span(c); const d = high(c, a, z);
    return c.edges.length >= 16 && steady > 0.75 && d > 0.3 && d < 0.7;
  };
  const inside = (c: Channel, a: number, z: number, slack: number) => c.edges.filter((e) => e >= a - slack && e <= z + slack).length / Math.max(1, c.edges.length) > 0.9;
  const used = new Set<string>();
  for (const k of busy.map((s) => byName(s.name)).filter(isClock).sort((x, y) => y.edges.length - x.edges.length)) {
    if (used.has(k.name)) continue;
    const [a, z] = span(k); const per = (z - a) / Math.max(1, k.edges.length) * 2;
    const near = cap.channels.filter((c) => c.name !== k.name && !used.has(c.name) && c.edges.length >= 2 && inside(c, a, z, per * 4));
    const sda = near.find((c) => c.initial === 1 && k.initial === 1 && c.edges.filter((t) => levelAt(k, t) === 1).length >= 2);
    if (sda) { out.push({ decoder: 'i2c', channels: { scl: k.name, sda: sda.name }, why: `${k.name} ticks while ${sda.name} changes; ${sda.name} also changes while ${k.name} is high (start and stop)` }); used.add(k.name); used.add(sda.name); continue; }
    const cs = st.map((s) => byName(s.name)).find((c) => c.name !== k.name && !used.has(c.name) && c.initial === 1 && c.edges.length >= 2 && c.edges.length <= k.edges.length / 4 && c.edges[0] <= a && c.edges[c.edges.length - 1] >= z);
    const data = near.filter((c) => c.name !== cs?.name).slice(0, 2);
    if (data.length) { out.push({ decoder: 'spi', channels: { clk: k.name, mosi: data[0].name, ...(data[1] ? { miso: data[1].name } : {}), ...(cs ? { cs: cs.name } : {}) }, why: `${k.name} ticks steadily and ${data.map((c) => c.name).join(', ')} change only while it does${cs ? `; ${cs.name} is low around it` : ''}` }); [k, cs, ...data].forEach((c) => c && used.add(c.name)); }
  }
  for (const s of busy) if (!used.has(s.name) && s.idle === 1) { const b = guessBaud(byName(s.name)); if (b) out.push({ decoder: 'uart', channels: { rx: s.name }, why: `${s.name} rests high and its shortest level fits ${b} baud` }); }
  return out;
}
export const fmtTime = (t: number) => (t >= 1 ? `${t.toFixed(4)} s` : t >= 1e-3 ? `${(t * 1e3).toFixed(3)} ms` : `${(t * 1e6).toFixed(2)} µs`);
