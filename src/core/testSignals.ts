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
import JSZip from 'jszip';

/** Made-up radio signals for the tests (not real devices). */
/** An OOK signal as cu8 I/Q: a carrier 50 kHz off centre, switched on for pulses, with a little noise. */
export function ookCu8(segments: [number, boolean][], rate = 250_000, seed = 7): Uint8Array {
  let x = seed; const rnd = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x / 0x7fffffff - 0.5) * 6; };
  const total = segments.reduce((a, [us]) => a + Math.round((rate * us) / 1e6), 0); const out = new Uint8Array(total * 2); let t = 0;
  for (const [us, on] of segments) for (let k = 0, n = Math.round((rate * us) / 1e6); k < n; k++, t++) {
    const a = on ? 100 : 0, ph = (2 * Math.PI * 50_000 * t) / rate;
    out[2 * t] = Math.max(0, Math.min(255, Math.round(127.5 + a * Math.cos(ph) + rnd()))); out[2 * t + 1] = Math.max(0, Math.min(255, Math.round(127.5 + a * Math.sin(ph) + rnd())));
  }
  return out;
}
export const pwm = (hex: string, bits: number, reps = 3): [number, boolean][] => {
  const s: [number, boolean][] = [[20000, false]];
  for (let r = 0; r < reps; r++) { for (const b of parseInt(hex, 16).toString(2).padStart(bits, '0')) s.push(b === '1' ? [400, true] : [1200, true], b === '1' ? [1200, false] : [400, false]); s.push([3000, false]); }
  s.push([20000, false]); return s;
};
export const ppm = (hex: string, bits: number): [number, boolean][] => {
  const s: [number, boolean][] = [[20000, false]];
  for (let r = 0; r < 2; r++) { for (const b of parseInt(hex, 16).toString(2).padStart(bits, '0')) s.push([500, true], [b === '1' ? 4000 : 2000, false]); s.push([500, true], [9000, false]); }
  s.push([20000, false]); return s;
};

/** Level changes [seconds, level] for made-up logic-analyser traffic. */
export type Wave = [number, 0 | 1][];
export function uartWave(text: string, baud: number, at: number): Wave {
  const T = 1 / baud; const w: Wave = [[0, 1]]; let t = at;
  for (const ch of text) { const v = ch.charCodeAt(0); const bits = [0, ...Array.from({ length: 8 }, (_, k) => (v >> k) & 1), 1] as (0 | 1)[]; for (const b of bits) { w.push([t, b]); t += T; } t += T * 2; }
  return w;
}
/** I²C at 100 kHz: each transaction [address, read?, bytes, ack of the last byte]. */
export function i2cWaves(tx: [number, boolean, number[], boolean][], at: number): { scl: Wave; sda: Wave } {
  const q = 2.5e-6; const scl: Wave = [[0, 1]], sda: Wave = [[0, 1]]; let t = at;
  const bit = (b: 0 | 1) => { scl.push([t, 0]); t += q; sda.push([t, b]); t += q; scl.push([t, 1]); t += 2 * q; };
  for (const [addr, read, bytes, lastAck] of tx) {
    sda.push([t, 0]); t += 2 * q; // start: SDA falls while SCL is high
    const all = [(addr << 1) | (read ? 1 : 0), ...bytes];
    all.forEach((byte, i) => { for (let k = 7; k >= 0; k--) bit(((byte >> k) & 1) as 0 | 1); bit(i === all.length - 1 && !lastAck ? 1 : 0); });
    scl.push([t, 0]); t += q; sda.push([t, 0]); t += q; scl.push([t, 1]); t += 2 * q; sda.push([t, 1]); t += 20 * q; // stop
  }
  return { scl, sda };
}
/** SPI mode 0 at 1 MHz with chip select. */
export function spiWaves(frames: [number[], number[]][], at: number): { clk: Wave; mosi: Wave; miso: Wave; cs: Wave } {
  const h = 0.5e-6; const clk: Wave = [[0, 0]], mosi: Wave = [[0, 0]], miso: Wave = [[0, 0]], cs: Wave = [[0, 1]]; let t = at;
  for (const [o, i] of frames) {
    cs.push([t, 0]); t += 2 * h;
    o.forEach((b, n) => { for (let k = 7; k >= 0; k--) { mosi.push([t, ((b >> k) & 1) as 0 | 1]); miso.push([t, ((i[n] >> k) & 1) as 0 | 1]); t += h; clk.push([t, 1]); t += h; clk.push([t, 0]); } });
    t += 2 * h; cs.push([t, 1]); t += 20 * h;
  }
  return { clk, mosi, miso, cs };
}
export const levelOf = (w: Wave, t: number) => { let l: 0 | 1 = w[0][1]; for (const [x, v] of w) { if (x <= t) l = v; else break; } return l; };

/** A sigrok session (.sr) written to the published layout: version, metadata (INI), logic-1-N sample chunks. */
export async function sigrokSessionOf(waves: [string, Wave][], rate: number, seconds: number): Promise<Uint8Array> {
  const n = Math.round(rate * seconds); const data = new Uint8Array(n); const idx = waves.map(() => 0); const lvl = waves.map(([, w]) => w[0][1]);
  for (let i = 0; i < n; i++) {
    const t = i / rate; let byte = 0;
    waves.forEach(([, w], c) => { while (idx[c] + 1 < w.length && w[idx[c] + 1][0] <= t) { idx[c]++; lvl[c] = w[idx[c]][1]; } byte |= lvl[c] << c; });
    data[i] = byte;
  }
  const zip = new JSZip(); zip.file('version', '2');
  zip.file('metadata', `[global]\nsigrok version=0.5.2\n\n[device 1]\ncapturefile=logic-1\ntotal probes=${waves.length}\nsamplerate=${rate / 1e6} MHz\ntotal analog=0\n${waves.map(([nm], i) => `probe${i + 1}=${nm}`).join('\n')}\nunitsize=1\n`);
  const third = Math.ceil(n / 3); for (let k = 0; k < 3; k++) zip.file(`logic-1-${k + 1}`, data.subarray(k * third, (k + 1) * third));
  return zip.generateAsync({ type: 'uint8array' });
}
