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
 * Sony PSP game discs (UMD images, .iso): ISO 9660 file system read in small pieces, the game's PARAM.SFO
 * (title, disc ID, version) and the game's music and sound: every RIFF/WAVE file is read for its codec
 * (ATRAC3plus, ATRAC3, PCM), channels, sample rate, bit rate and length, and for how long a replacement can be
 * at the same bit rate without moving other files on the disc.
 */

export type Read = (offset: number, length: number) => Uint8Array;
export type PspFile = { path: string; offset: number; size: number; sector: number };
export type PspParams = { title?: string; discId?: string; version?: string; category?: string; firmware?: string; [key: string]: string | number | undefined };
export type PspAudio = {
  path: string; size: number; codec: string; codecId: number; channels: number; sampleRate: number; kbps: number;
  seconds: number; roomBytes: number; roomSeconds: number;
};
export type PspDisc = {
  console: 'PSP'; title: string; discId?: string; version?: string; params: PspParams; files: PspFile[];
  kinds: Array<{ ext: string; count: number; bytes: number; what: string }>; audio: PspAudio[]; boot: { encrypted: boolean; plain?: string };
};

const SECTOR = 2048;
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** True when the first 0x8800 bytes are an ISO 9660 volume whose system identifier is "PSP GAME". */
export function isPspDisc(head: Uint8Array): boolean {
  return head.length >= 0x8030 && ascii(head, 0x8001, 5) === 'CD001' && ascii(head, 0x8008, 8) === 'PSP GAME';
}

/** Every file on an ISO 9660 disc, with its start sector, byte offset and size. */
export function listIsoFiles(read: Read): PspFile[] {
  const pvd = read(16 * SECTOR, SECTOR);
  if (ascii(pvd, 1, 5) !== 'CD001') throw new Error('No ISO 9660 volume descriptor.');
  const out: PspFile[] = [];
  const seen = new Set<number>();
  const walk = (sector: number, size: number, prefix: string, depth: number) => {
    if (seen.has(sector) || depth > 32) return;
    seen.add(sector);
    const d = read(sector * SECTOR, size);
    let o = 0;
    while (o < d.length) {
      const n = d[o];
      if (n === 0) { o = (Math.floor(o / SECTOR) + 1) * SECTOR; continue; }
      const lba = u32(d, o + 2), len = u32(d, o + 10), flags = d[o + 25], nl = d[o + 32];
      const raw = d.subarray(o + 33, o + 33 + nl);
      if (!(nl === 1 && (raw[0] === 0 || raw[0] === 1))) {
        const name = ascii(raw, 0, nl).replace(/;\d+$/, '');
        if (flags & 2) walk(lba, len, `${prefix}${name}/`, depth + 1);
        else out.push({ path: prefix + name, offset: lba * SECTOR, size: len, sector: lba });
      }
      o += n;
    }
  };
  walk(u32(pvd, 156 + 2), u32(pvd, 156 + 10), '', 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** PARAM.SFO: the game's title, disc ID, version and other settings. */
export function parseSfo(b: Uint8Array): PspParams | undefined {
  if (ascii(b, 0, 4) !== '\0PSF') return undefined;
  const keys = u32(b, 8), data = u32(b, 12), count = u32(b, 16);
  const p: PspParams = {};
  for (let i = 0; i < count; i++) {
    const e = 20 + i * 16;
    const key = readZ(b, keys + u16(b, e)), fmt = u16(b, e + 2), len = u32(b, e + 4), at = data + u32(b, e + 12);
    p[key] = fmt === 0x0404 ? u32(b, at) : new TextDecoder().decode(b.subarray(at, at + len)).replace(/\0+$/, '');
  }
  return {
    ...p, title: p.TITLE as string | undefined, discId: p.DISC_ID as string | undefined,
    version: p.DISC_VERSION as string | undefined, category: p.CATEGORY as string | undefined, firmware: p.PSP_SYSTEM_VER as string | undefined,
  };
}
const readZ = (b: Uint8Array, o: number) => { let e = o; while (e < b.length && b[e]) e++; return ascii(b, o, e - o); };

const ATRAC3PLUS_GUID = 'bfaa23e958cb7144a119fffa01e4ce62';
/** A RIFF/WAVE header: codec, channels, rate, bit rate and length. */
export function parseWaveHeader(b: Uint8Array, size: number): Omit<PspAudio, 'path' | 'roomBytes' | 'roomSeconds'> | undefined {
  if (ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WAVE') return undefined;
  let o = 12, fmt: { tag: number; ch: number; rate: number; bps: number; guid?: string } | undefined, dataSize = 0;
  while (o + 8 <= b.length) {
    const id = ascii(b, o, 4), len = u32(b, o + 4);
    if (id === 'fmt ') {
      const tag = u16(b, o + 8);
      fmt = { tag, ch: u16(b, o + 10), rate: u32(b, o + 12), bps: u32(b, o + 16) };
      if (tag === 0xfffe && len >= 40) fmt.guid = [...b.subarray(o + 8 + 24, o + 8 + 40)].map((x) => x.toString(16).padStart(2, '0')).join('');
    }
    if (id === 'data') { dataSize = Math.min(len, size - (o + 8)); break; }
    o += 8 + len + (len & 1);
  }
  if (!fmt) return undefined;
  const codec = fmt.guid === ATRAC3PLUS_GUID ? 'ATRAC3plus' : fmt.tag === 0x0270 ? 'ATRAC3' : fmt.tag === 1 ? 'PCM' : fmt.tag === 0xfffe ? 'WAVE extensible (unknown codec)' : `codec 0x${fmt.tag.toString(16)}`;
  const data = dataSize || size - o;
  return { size, codec, codecId: fmt.tag, channels: fmt.ch, sampleRate: fmt.rate, kbps: Math.floor((fmt.bps * 8) / 1000), seconds: fmt.bps ? data / fmt.bps : 0 };
}

const WHAT: Record<string, string> = {
  aud: 'music or sound (RIFF/WAVE, ATRAC)', at3: 'music (ATRAC3/ATRAC3plus)', viv: 'EA archive (BIG)', big: 'EA archive (BIG)', pmf: 'video (PSP movie format)',
  prx: 'program module (PSP)', bin: 'binary data or program', sfo: 'game settings (title, ID, version)', png: 'picture (PNG)', abk: 'sound bank (EA)',
  pad: 'controller settings', ppf: 'game data', ini: 'settings text', dat: 'data', at9: 'music (ATRAC9)', vag: 'sound (Sony ADPCM)',
};

/** Reads a PSP disc image: settings, every file, what kinds of files there are, and every music/sound file's format. */
export function readPspDisc(read: Read, discSize: number): PspDisc {
  const files = listIsoFiles(read);
  const sfoFile = files.find((f) => f.path.toUpperCase() === 'PSP_GAME/PARAM.SFO');
  const params = (sfoFile && parseSfo(read(sfoFile.offset, Math.min(sfoFile.size, 64 * 1024)))) || {};
  const kinds = new Map<string, { count: number; bytes: number }>();
  for (const f of files) {
    const ext = (f.path.match(/\.([^./]+)$/)?.[1] ?? '(none)').toLowerCase();
    const k = kinds.get(ext) ?? { count: 0, bytes: 0 }; k.count++; k.bytes += f.size; kinds.set(ext, k);
  }
  // Room for a replacement: the sectors up to the next file on the disc.
  const starts = [...new Set(files.map((f) => f.sector))].sort((a, b) => a - b);
  const room = (f: PspFile) => {
    const next = starts.find((s) => s > f.sector);
    return (next !== undefined ? next * SECTOR : discSize) - f.offset;
  };
  const audio: PspAudio[] = [];
  for (const f of files) {
    if (!/\.(aud|at3|wav|at9)$/i.test(f.path) || f.size < 64) continue;
    const w = parseWaveHeader(read(f.offset, 256), f.size);
    if (!w) continue;
    const roomBytes = room(f);
    audio.push({ path: f.path, ...w, roomBytes, roomSeconds: w.kbps ? (roomBytes * 8) / (w.kbps * 1000) : 0 });
  }
  const boot = files.find((f) => f.path.toUpperCase() === 'PSP_GAME/SYSDIR/EBOOT.BIN');
  const plain = files.find((f) => f.path.toUpperCase() === 'PSP_GAME/SYSDIR/BOOT.BIN');
  const bootHead = boot ? ascii(read(boot.offset, 4), 0, 4) : '';
  const plainHead = plain && plain.size > 4 ? ascii(read(plain.offset, 4), 0, 4) : '';
  return {
    console: 'PSP', title: (params.title as string) || 'PSP game', discId: params.discId, version: params.version, params, files,
    kinds: [...kinds.entries()].map(([ext, k]) => ({ ext, ...k, what: WHAT[ext] ?? '' })).sort((a, b) => b.bytes - a.bytes),
    audio, boot: { encrypted: bootHead === '~PSP', plain: plainHead === '\x7fELF' ? plain!.path : undefined },
  };
}
