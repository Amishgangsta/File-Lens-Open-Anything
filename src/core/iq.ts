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
 * Radio recordings (I/Q samples as saved by rtl_sdr, rtl_433, GQRX, SDR++, SigMF), read by File Lens itself:
 * format and sample rate from the name (or SigMF metadata), the signal's envelope, its bursts, the on/off
 * pulse and gap timings, a guess of the coding (PWM / PPM) with the bits, and an rtl_433 flex decoder
 * spec to try. Pure functions.
 */

export type IqFormat = 'cu8' | 'cs8' | 'cs16' | 'cf32' | 'am.s16' | 'fm.s16';
export interface IqInfo { format?: IqFormat; rate?: number; centerHz?: number; from: string; notes: string[] }
export interface Pulse { start: number; end: number } // samples
export interface Cluster { us: number; count: number; min: number; max: number }
export interface Burst {
  n: number; start: number; length: number; // seconds
  pulses: number; peak: number; pulseWidths: Cluster[]; gapWidths: Cluster[];
  coding?: 'PWM' | 'PPM' | 'PCM'; rows?: string[]; flex?: string;
}
export interface IqReport { format: IqFormat; rate: number; centerHz?: number; samples: number; seconds: number; noise: number; peak: number; snrDb: number; envelope: number[]; envelopeStep: number; bursts: Burst[]; notes: string[] }

const SUFFIX: [RegExp, IqFormat][] = [[/\.cu8$/, 'cu8'], [/\.cs8$/, 'cs8'], [/\.(cs16|cs16le|complex16s)$/, 'cs16'], [/\.(cf32|cfile|complex|fc32|complex32f)$/, 'cf32'], [/\.am\.s16$/, 'am.s16'], [/\.fm\.s16$/, 'fm.s16']];
const SIGMF: Record<string, IqFormat> = { cu8: 'cu8', ci8: 'cs8', ci16_le: 'cs16', cf32_le: 'cf32', ri16_le: 'am.s16' };
/** What the name says: format, sample rate (250k, 2.4M, 1024ksps, 2Msps) and centre frequency (433.92M, 868MHz). */
export function iqFromName(name: string): IqInfo {
  const lower = name.toLowerCase(); const base = lower.split('/').pop()!;
  const info: IqInfo = { from: 'file name', notes: [] };
  for (const [re, f] of SUFFIX) if (re.test(base)) info.format = f;
  const gqrx = /gqrx_\d{8}_\d{6}_(\d+)_(\d+)_fc\.raw$/.exec(base); // GQRX: centre Hz and rate in the name, complex float
  if (gqrx) return { format: 'cf32', centerHz: Number(gqrx[1]), rate: Number(gqrx[2]), from: 'GQRX file name', notes: [] };
  const sdrpp = /baseband_(\d+)hz_\d{2}-\d{2}-\d{2}_\d{2}-\d{2}-\d{4}\.wav$/.exec(base); if (sdrpp) info.centerHz = Number(sdrpp[1]);
  for (const tok of base.replace(/\.(cu8|cs8|cs16|cf32|s16|raw|bin|iq|wav)$/g, '').split(/[^0-9a-z.]+/)) {
    let m = /^(\d+(?:\.\d+)?)(k|m|g)?(sps)$|^(\d+(?:\.\d+)?)(k|m)$/.exec(tok);
    if (m && !info.rate) { const v = Number(m[1] ?? m[4]); const u = m[2] ?? m[5]; const r = v * (u === 'k' ? 1e3 : u === 'm' ? 1e6 : u === 'g' ? 1e9 : 1); if (m[3] || u === 'k' || (u === 'm' && v <= 20)) { info.rate = r; continue; } }
    m = /^(\d+(?:\.\d+)?)(m|mhz|g|ghz|khz|hz)$/.exec(tok);
    if (m && !info.centerHz) { const v = Number(m[1]); const u = m[2]; info.centerHz = v * (u.startsWith('g') ? 1e9 : u.startsWith('m') ? 1e6 : u === 'khz' ? 1e3 : 1); }
  }
  return info;
}
/** SigMF metadata (the .sigmf-meta JSON beside a .sigmf-data file). */
export function iqFromSigmf(metaText: string): IqInfo {
  const j = JSON.parse(metaText); const g = j.global ?? {}; const cap = (j.captures ?? [])[0] ?? {};
  const dt = String(g['core:datatype'] ?? '').toLowerCase();
  const info: IqInfo = { format: SIGMF[dt], rate: g['core:sample_rate'], centerHz: cap['core:frequency'], from: 'SigMF metadata', notes: [] };
  if (!info.format) info.notes.push(`SigMF data type ${dt || '(none)'} is not read here (cu8, ci8, ci16_le, cf32_le are).`);
  for (const k of ['core:description', 'core:author', 'core:hw', 'core:recorder']) if (g[k]) info.notes.push(`${k.slice(5)}: ${g[k]}`);
  return info;
}

const BYTES: Record<IqFormat, number> = { cu8: 2, cs8: 2, cs16: 4, cf32: 8, 'am.s16': 2, 'fm.s16': 2 };
/** Signal strength (0..1) of every sample. */
export function magnitudes(b: Uint8Array, f: IqFormat, max = Infinity): Float32Array {
  const n = Math.min(Math.floor(b.length / BYTES[f]), max); const out = new Float32Array(n); const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < n; i++) {
    let I = 0, Q = 0;
    switch (f) {
      case 'cu8': I = (b[2 * i] - 127.5) / 127.5; Q = (b[2 * i + 1] - 127.5) / 127.5; break;
      case 'cs8': I = dv.getInt8(2 * i) / 128; Q = dv.getInt8(2 * i + 1) / 128; break;
      case 'cs16': I = dv.getInt16(4 * i, true) / 32768; Q = dv.getInt16(4 * i + 2, true) / 32768; break;
      case 'cf32': I = dv.getFloat32(8 * i, true); Q = dv.getFloat32(8 * i + 4, true); break;
      case 'am.s16': I = Math.abs(dv.getInt16(2 * i, true)) / 32768; break;
      case 'fm.s16': I = (dv.getInt16(2 * i, true) / 32768 + 1) / 2; break;
    }
    out[i] = Math.sqrt(I * I + Q * Q);
  }
  return out;
}
const pct = (a: Float32Array, p: number) => { const step = Math.max(1, Math.floor(a.length / 200000)); const s: number[] = []; for (let i = 0; i < a.length; i += step) s.push(a[i]); s.sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; };
/** Group widths (µs) that are within ~30% of each other. */
export function clusters(us: number[]): Cluster[] {
  const s = [...us].sort((a, b) => a - b); const out: { v: number[] }[] = [];
  for (const v of s) { const c = out[out.length - 1]; if (c && v <= c.v[c.v.length - 1] * 1.3 + 30) c.v.push(v); else out.push({ v: [v] }); }
  return out.map((c) => ({ us: Math.round(c.v[Math.floor(c.v.length / 2)]), count: c.v.length, min: Math.round(c.v[0]), max: Math.round(c.v[c.v.length - 1]) }));
}
const hexBits = (bits: string) => { if (!bits) return '{0}'; const p = bits.padEnd(Math.ceil(bits.length / 4) * 4, '0'); let h = ''; for (let i = 0; i < p.length; i += 4) h += parseInt(p.slice(i, i + 4), 2).toString(16); return `{${bits.length}}${h}`; };

/** Read the recording: envelope, bursts, timings, coding guess, bits. */
export function analyseIq(b: Uint8Array, info: { format: IqFormat; rate: number; centerHz?: number }, o: { maxSamples?: number; points?: number } = {}): IqReport {
  const { format, rate } = info; const notes: string[] = [];
  const totalSamples = Math.floor(b.length / BYTES[format]); const maxS = o.maxSamples ?? 100_000_000;
  if (totalSamples > maxS) notes.push(`Only the first ${(maxS / rate).toFixed(1)} s of ${(totalSamples / rate).toFixed(1)} s were analysed.`);
  const raw = magnitudes(b, format, maxS);
  // smooth over ~10 µs so carrier ripple does not split pulses
  const w = Math.max(1, Math.round(rate * 10e-6)); const m = new Float32Array(raw.length); let acc = 0;
  for (let i = 0; i < raw.length; i++) { acc += raw[i]; if (i >= w) acc -= raw[i - w]; m[i] = acc / Math.min(i + 1, w); }
  const noise = pct(m, 0.5), peak = pct(m, 0.999); const points = o.points ?? 1500; const step = Math.max(1, Math.ceil(m.length / points));
  const envelope: number[] = []; for (let i = 0; i < m.length; i += step) { let x = 0; for (let k = i; k < Math.min(m.length, i + step); k++) x = Math.max(x, m[k]); envelope.push(Math.round(x * 1000) / 1000); }
  const snrDb = noise > 0 ? 20 * Math.log10(peak / noise) : 99;
  const rep: IqReport = { format, rate, centerHz: info.centerHz, samples: raw.length, seconds: raw.length / rate, noise, peak, snrDb: Math.round(snrDb * 10) / 10, envelope, envelopeStep: step / rate, bursts: [], notes };
  if (snrDb < 6) { notes.push('No clear on/off signal above the noise (less than 6 dB).'); return rep; }
  const on = noise + (peak - noise) * 0.5, off = noise + (peak - noise) * 0.3;
  const pulses: Pulse[] = []; let s = -1;
  for (let i = 0; i < m.length; i++) { if (s < 0 && m[i] > on) s = i; else if (s >= 0 && m[i] < off) { if (i - s >= Math.max(2, w)) pulses.push({ start: s, end: i }); s = -1; } }
  const us = (n: number) => (n / rate) * 1e6;
  // bursts: pulses closer than 10 ms belong together
  const groups: Pulse[][] = [];
  for (const p of pulses) { const g = groups[groups.length - 1]; if (g && us(p.start - g[g.length - 1].end) < 10_000) g.push(p); else groups.push([p]); }
  rep.bursts = groups.slice(0, 500).map((g, i) => {
    const widths = g.map((p) => us(p.end - p.start)); const gaps = g.slice(1).map((p, k) => us(p.start - g[k].end));
    let pk = 0; for (let k = g[0].start; k < g[g.length - 1].end; k++) pk = Math.max(pk, m[k]);
    const bu: Burst = { n: i + 1, start: g[0].start / rate, length: (g[g.length - 1].end - g[0].start) / rate, pulses: g.length, peak: Math.round(pk * 1000) / 1000, pulseWidths: clusters(widths), gapWidths: clusters(gaps) };
    guessCoding(bu, widths, gaps);
    return bu;
  });
  if (groups.length > 500) notes.push(`${groups.length} bursts; the first 500 are listed.`);
  return rep;
}
/** PWM (two pulse widths) or PPM (one pulse width, two gaps); rows split at long gaps, as rtl_433 does. */
function guessCoding(bu: Burst, widths: number[], gaps: number[]) {
  if (widths.length < 8) return;
  const pw = bu.pulseWidths.filter((c) => c.count >= widths.length * 0.05);
  const gw = bu.gapWidths.filter((c) => c.count >= gaps.length * 0.05);
  const dataGaps = [...gw].sort((a, b) => b.count - a.count).slice(0, 2).sort((a, b) => a.us - b.us);
  const rowGap = Math.max(...dataGaps.map((c) => c.max)) * 1.6 + 50;
  const rows: string[] = []; let cur = '';
  const sep = () => { if (cur) rows.push(cur); cur = ''; };
  if (pw.length === 2 && pw.length + dataGaps.length >= 3) {
    const [short, long] = pw; const mid = (short.us + long.us) / 2;
    widths.forEach((wd, k) => { cur += wd < mid ? '1' : '0'; if (k < gaps.length && gaps[k] > rowGap) sep(); }); sep();
    bu.coding = 'PWM'; bu.flex = `n=name,m=OOK_PWM,s=${short.us},l=${long.us},g=${Math.round(rowGap)},r=${Math.round(rowGap * 2)}`;
  } else if (pw.length === 1 && dataGaps.length === 2) {
    const [g0, g1] = dataGaps; const mid = (g0.us + g1.us) / 2;
    gaps.forEach((gp) => { if (gp > rowGap) sep(); else cur += gp < mid ? '0' : '1'; }); sep();
    bu.coding = 'PPM'; bu.flex = `n=name,m=OOK_PPM,s=${g0.us},l=${g1.us},g=${Math.round(rowGap)},r=${Math.round(rowGap * 2)}`;
  } else if (pw.length >= 1 && gw.length >= 1) {
    const unit = Math.min(pw[0].us, gw[0].us); const whole = (c: Cluster) => Math.abs(c.us / unit - Math.round(c.us / unit)) < 0.2;
    if (pw.every(whole) && gw.filter((c) => c.us <= rowGap).every(whole)) { bu.coding = 'PCM'; bu.flex = `n=name,m=OOK_PCM,s=${unit},l=${unit},r=${Math.round(unit * 10)}`; }
    return;
  } else return;
  bu.rows = rows.map(hexBits);
}
export const formatHz = (hz?: number) => (hz === undefined ? '' : hz >= 1e9 ? `${(hz / 1e9).toFixed(3)} GHz` : hz >= 1e6 ? `${(hz / 1e6).toFixed(3)} MHz` : hz >= 1e3 ? `${(hz / 1e3).toFixed(1)} kHz` : `${hz} Hz`);
export const isIqName = (name: string) => /\.(cu8|cs8|cs16|cf32|cfile|am\.s16|fm\.s16|sigmf-data|sigmf-meta)$/i.test(name) || /gqrx_\d{8}_\d{6}_\d+_\d+_fc\.raw$/i.test(name);
