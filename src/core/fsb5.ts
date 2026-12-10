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
 * FMOD sound banks (FSB5), the way Unity keeps AudioClips (.resource files): list the sounds and turn each into a
 * normal file. PCM -> .wav, MPEG -> .mp3, Vorbis -> .ogg (FMOD leaves out each sound's Vorbis setup header and keeps its
 * CRC-32; the header is found in a table of the headers libvorbis makes). Other codecs are saved as the original bank.
 */
import { inflate } from 'pako';
import { VORBIS_SETUPS_GZ_B64 } from './vorbisSetups';

export const FSB_CODEC: Record<number, string> = { 1: 'PCM 8-bit', 2: 'PCM 16-bit', 3: 'PCM 24-bit', 4: 'PCM 32-bit', 5: 'PCM float', 6: 'GameCube ADPCM',
  7: 'IMA ADPCM', 8: 'PlayStation ADPCM', 9: 'HE-VAG', 10: 'XMA', 11: 'MPEG', 12: 'CELT', 13: 'ATRAC9', 14: 'xWMA', 15: 'Vorbis', 16: 'FMOD ADPCM', 17: 'Opus' };
const RATES: Record<number, number> = { 0: 4000, 1: 8000, 2: 11000, 3: 11025, 4: 16000, 5: 22050, 6: 24000, 7: 32000, 8: 44100, 9: 48000, 10: 96000 };

export type FsbSample = { index: number; name?: string; channels: number; rate: number; samples: number; dataOffset: number; dataSize: number; vorbisCrc?: number };
export type Fsb = { version: number; codec: number; codecName: string; samples: FsbSample[]; dataStart: number };

export function isFsb5(b: Uint8Array) { return b.length >= 64 && b[0] === 0x46 && b[1] === 0x53 && b[2] === 0x42 && b[3] === 0x35; }

export function readFsb5(b: Uint8Array): Fsb {
  if (!isFsb5(b)) throw new Error('Not an FMOD sound bank (FSB5).');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = dv.getUint32(4, true), count = dv.getUint32(8, true), shSize = dv.getUint32(12, true), nameSize = dv.getUint32(16, true), dataSize = dv.getUint32(20, true), codec = dv.getUint32(24, true);
  const headerSize = version === 0 ? 0x40 : 0x3c;
  if (count > 100_000) throw new Error('Damaged FMOD sound bank.');
  const dataStart = headerSize + shSize + nameSize;
  const samples: FsbSample[] = [];
  let p = headerSize;
  for (let i = 0; i < count; i++) {
    const lo = dv.getUint32(p, true), hi = dv.getUint32(p + 4, true); p += 8;
    let next = lo & 1;
    const s: FsbSample = { index: i, rate: RATES[(lo >>> 1) & 15] ?? 44100, channels: ((lo >>> 5) & 1) + 1, dataOffset: (((lo >>> 6) | ((hi & 3) << 26)) >>> 0) * 32, samples: hi >>> 2, dataSize: 0 };
    while (next) {
      const c = dv.getUint32(p, true); p += 4;
      next = c & 1; const size = (c >>> 1) & 0xffffff, type = c >>> 25;
      if (type === 1) s.channels = b[p];
      else if (type === 2) s.rate = dv.getUint32(p, true);
      else if (type === 11) s.vorbisCrc = dv.getUint32(p, true);
      p += size;
    }
    samples.push(s);
  }
  for (let i = 0; i < count; i++) samples[i].dataSize = (i + 1 < count ? samples[i + 1].dataOffset : dataSize) - samples[i].dataOffset;
  if (nameSize) {
    const nt = headerSize + shSize;
    for (let i = 0; i < count; i++) { const at = nt + dv.getUint32(nt + 4 * i, true); let e = at; while (e < b.length && b[e]) e++; samples[i].name = new TextDecoder().decode(b.subarray(at, e)); }
  }
  return { version, codec, codecName: FSB_CODEC[codec] ?? `codec ${codec}`, samples, dataStart };
}

function wav(pcm: Uint8Array, channels: number, rate: number, bits: number, float = false): Uint8Array {
  const out = new Uint8Array(44 + pcm.length), dv = new DataView(out.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, float ? 3 : 1, true); dv.setUint16(22, channels, true); dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * channels * bits / 8, true); dv.setUint16(32, channels * bits / 8, true); dv.setUint16(34, bits, true);
  tag(36, 'data'); dv.setUint32(40, pcm.length, true); out.set(pcm, 44);
  return out;
}

// ---- Vorbis -------------------------------------------------------------------------------------------------------

let setups: Map<number, { id: Uint8Array; setup: Uint8Array }> | undefined;
function vorbisSetup(crc: number) {
  if (!setups) {
    setups = new Map();
    const bin = Uint8Array.from(atob(VORBIS_SETUPS_GZ_B64), (c) => c.charCodeAt(0));
    const t = inflate(bin), dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    for (let p = 0; p < t.length;) {
      const c = dv.getUint32(p, true), il = dv.getUint16(p + 4, true), sl = dv.getUint32(p + 6, true); p += 10;
      setups.set(c, { id: t.subarray(p, p + il), setup: t.subarray(p + il, p + il + sl) }); p += il + sl;
    }
  }
  return setups.get(crc);
}

class Bits {
  p = 0;
  constructor(private b: Uint8Array) {}
  get(n: number): number { let v = 0; for (let i = 0; i < n; i++, this.p++) { if ((this.p >> 3) >= this.b.length) throw new Error('Vorbis setup header ends early.'); v += ((this.b[this.p >> 3] >> (this.p & 7)) & 1) * 2 ** i; } return v; }
}
const ilog = (x: number) => { let n = 0; while (x > 0) { n++; x = Math.floor(x / 2); } return n; };

/** Block flag of each Vorbis mode, read from the setup header (needed to count samples per packet). */
export function vorbisModes(setup: Uint8Array, channels: number): boolean[] {
  const r = new Bits(setup);
  if (r.get(8) !== 5) throw new Error('Not a Vorbis setup header.');
  r.get(48);
  const books = r.get(8) + 1;
  for (let k = 0; k < books; k++) {
    if (r.get(24) !== 0x564342) throw new Error('Damaged Vorbis codebook.');
    const dims = r.get(16), entries = r.get(24);
    if (r.get(1)) { r.get(5); for (let cur = 0; cur < entries;) cur += r.get(ilog(entries - cur)); }
    else { const sparse = r.get(1); for (let e = 0; e < entries; e++) if (!sparse || r.get(1)) r.get(5); }
    const lookup = r.get(4);
    if (lookup === 1 || lookup === 2) {
      r.get(32); r.get(32); const vb = r.get(4) + 1; r.get(1);
      let values = entries * dims;
      if (lookup === 1) { let v = Math.floor(entries ** (1 / dims)); while ((v + 1) ** dims <= entries) v++; while (v ** dims > entries) v--; values = v; }
      for (let i = 0; i < values; i++) r.get(vb);
    } else if (lookup) throw new Error('Damaged Vorbis codebook lookup.');
  }
  const times = r.get(6) + 1; for (let i = 0; i < times; i++) r.get(16);
  const floors = r.get(6) + 1;
  for (let i = 0; i < floors; i++) {
    const type = r.get(16);
    if (type === 0) { r.get(8); r.get(16); r.get(16); r.get(6); r.get(8); const n = r.get(4) + 1; for (let j = 0; j < n; j++) r.get(8); }
    else {
      const parts = r.get(5); const cls: number[] = []; let max = -1;
      for (let j = 0; j < parts; j++) { cls.push(r.get(4)); max = Math.max(max, cls[j]); }
      const dimsOf: number[] = [];
      for (let c = 0; c <= max; c++) { dimsOf.push(r.get(3) + 1); const sub = r.get(2); if (sub) r.get(8); for (let j = 0; j < 1 << sub; j++) r.get(8); }
      r.get(2); const rb = r.get(4);
      for (const c of cls) for (let j = 0; j < dimsOf[c]; j++) r.get(rb);
    }
  }
  const residues = r.get(6) + 1;
  for (let i = 0; i < residues; i++) {
    r.get(16); r.get(24); r.get(24); r.get(24); const classes = r.get(6) + 1; r.get(8);
    const cascade: number[] = [];
    for (let j = 0; j < classes; j++) { let lo = r.get(3); if (r.get(1)) lo += r.get(5) * 8; cascade.push(lo); }
    for (const c of cascade) for (let k = 0; k < 8; k++) if (c & (1 << k)) r.get(8);
  }
  const maps = r.get(6) + 1;
  for (let i = 0; i < maps; i++) {
    r.get(16);
    const submaps = r.get(1) ? r.get(4) + 1 : 1;
    if (r.get(1)) { const steps = r.get(8) + 1; for (let j = 0; j < steps; j++) { r.get(ilog(channels - 1)); r.get(ilog(channels - 1)); } }
    r.get(2);
    if (submaps > 1) for (let c = 0; c < channels; c++) r.get(4);
    for (let j = 0; j < submaps; j++) { r.get(8); r.get(8); r.get(8); }
  }
  const modes = r.get(6) + 1, flags: boolean[] = [];
  for (let i = 0; i < modes; i++) { flags.push(r.get(1) === 1); r.get(16); r.get(16); r.get(8); }
  if (r.get(1) !== 1) throw new Error('Vorbis setup header framing bit missing.');
  return flags;
}

let crcTable: Uint32Array | undefined;
function oggCrc(b: Uint8Array) {
  if (!crcTable) { crcTable = new Uint32Array(256); for (let i = 0; i < 256; i++) { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; crcTable[i] = r >>> 0; } }
  let c = 0; for (const x of b) c = ((c << 8) ^ crcTable[((c >>> 24) ^ x) & 255]) >>> 0;
  return c;
}

class OggWriter {
  pages: Uint8Array[] = []; seq = 0;
  page(packets: Uint8Array[], granule: bigint, flags: number) {
    const lace: number[] = [];
    for (const p of packets) { let n = p.length; while (n >= 255) { lace.push(255); n -= 255; } lace.push(n); }
    const body = packets.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(27 + lace.length + body), dv = new DataView(out.buffer);
    out.set([0x4f, 0x67, 0x67, 0x53, 0, flags]); dv.setBigInt64(6, granule, true); dv.setUint32(14, 0x46534235, true); dv.setUint32(18, this.seq++, true);
    out[26] = lace.length; out.set(lace, 27);
    let at = 27 + lace.length; for (const p of packets) { out.set(p, at); at += p.length; }
    dv.setUint32(22, oggCrc(out), true);
    this.pages.push(out);
  }
  bytes() { const n = this.pages.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let at = 0; for (const p of this.pages) { o.set(p, at); at += p.length; } return o; }
}

function vorbisToOgg(s: FsbSample, data: Uint8Array): Uint8Array {
  const h = s.vorbisCrc === undefined ? undefined : vorbisSetup(s.vorbisCrc);
  if (!h) throw new Error(`This Vorbis sound's setup header (CRC-32 ${s.vorbisCrc?.toString(16)}) is not in File Lens's table.`);
  const id = h.id.slice();
  new DataView(id.buffer).setUint8(11, s.channels); new DataView(id.buffer).setUint32(12, s.rate, true);
  const modes = vorbisModes(h.setup, s.channels);
  const bs = [1 << (id[28] & 15), 1 << (id[28] >> 4)];
  const vendor = new TextEncoder().encode('File Lens (from an FMOD sound bank)');
  const comment = new Uint8Array(7 + 4 + vendor.length + 4 + 1);
  comment.set([3, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]); new DataView(comment.buffer).setUint32(7, vendor.length, true); comment.set(vendor, 11); comment[comment.length - 1] = 1;
  const w = new OggWriter();
  w.page([id], 0n, 2);
  w.page([comment, h.setup], 0n, 0);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const modeBits = ilog(modes.length - 1);
  let granule = 0, prev = -1, pending: Uint8Array[] = [], pendingSize = 0;
  const packets: Uint8Array[] = [];
  for (let p = 0; p + 2 <= data.length;) {
    const n = dv.getUint16(p, true); if (!n) break;
    if (p + 2 + n > data.length) break;
    packets.push(data.subarray(p + 2, p + 2 + n)); p += 2 + n;
  }
  packets.forEach((pk, i) => {
    const mode = modeBits ? (pk[0] >> 1) & ((1 << modeBits) - 1) : 0;
    const cur = bs[modes[mode] ? 1 : 0];
    if (prev >= 0) granule += prev / 4 + cur / 4;
    prev = cur;
    pending.push(pk); pendingSize += pk.length;
    const last = i === packets.length - 1;
    if (pendingSize > 4000 || pending.length > 60 || last) {
      w.page(pending, BigInt(last && s.samples ? Math.min(s.samples, granule) : granule), last ? 4 : 0);
      pending = []; pendingSize = 0;
    }
  });
  return w.bytes();
}

/** One sound as a normal file: { ext, bytes }. Throws when its codec is not converted (use the bank itself then). */
export function fsbSampleFile(b: Uint8Array, f: Fsb, i: number): { ext: string; bytes: Uint8Array } {
  const s = f.samples[i];
  const data = b.subarray(f.dataStart + s.dataOffset, f.dataStart + s.dataOffset + s.dataSize);
  switch (f.codec) {
    case 1: return { ext: 'wav', bytes: wav(data.map((x) => (x + 128) & 255), s.channels, s.rate, 8) };
    case 2: return { ext: 'wav', bytes: wav(data, s.channels, s.rate, 16) };
    case 3: return { ext: 'wav', bytes: wav(data, s.channels, s.rate, 24) };
    case 4: return { ext: 'wav', bytes: wav(data, s.channels, s.rate, 32) };
    case 5: return { ext: 'wav', bytes: wav(data, s.channels, s.rate, 32, true) };
    case 11: return { ext: 'mp3', bytes: data.slice() };
    case 15: return { ext: 'ogg', bytes: vorbisToOgg(s, data) };
    default: throw new Error(`Sounds in ${f.codecName} are not converted yet; the FMOD bank is saved as it is.`);
  }
}
