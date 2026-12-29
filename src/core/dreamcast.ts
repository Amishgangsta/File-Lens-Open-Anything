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
 * Sega Dreamcast discs: the .gdi track list (text) and disc tracks (raw 2352-byte or 2048-byte sectors)
 * whose first sector holds the boot header (IP.BIN): title, maker, product number, version, release date,
 * regions and the name of the main program.
 */

export type GdiTrack = { number: number; startSector: number; type: 'audio' | 'data'; sectorSize: number; file: string; offset: number };

/** Reads a .gdi track list, or null when the text is not one. */
export function parseGdi(text: string): GdiTrack[] | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const count = Number(lines[0]);
  if (!Number.isInteger(count) || count < 1 || count > 99 || lines.length < count + 1) return null;
  const tracks: GdiTrack[] = [];
  for (const l of lines.slice(1, count + 1)) {
    const m = /^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(?:"([^"]+)"|(\S+))\s+(-?\d+)$/.exec(l);
    if (!m) return null;
    tracks.push({ number: +m[1], startSector: +m[2], type: m[3] === '4' ? 'data' : 'audio', sectorSize: +m[4], file: m[5] ?? m[6], offset: +m[7] });
  }
  return tracks;
}

export type DreamcastHeader = { title: string; maker: string; product: string; version: string; releaseDate: string; regions: string; bootFile: string; device: string; sectorSize: 2352 | 2048 };

const text = (b: Uint8Array, o: number, n: number) => { let s = ''; for (let i = o; i < o + n && i < b.length; i++) s += b[i] >= 0x20 && b[i] < 0x7f ? String.fromCharCode(b[i]) : ' '; return s.replace(/\s+/g, ' ').trim(); };
const REGION: Record<string, string> = { J: 'Japan', U: 'USA', E: 'Europe' };

/** The boot header from the first sector of a data track (raw 2352-byte sectors or plain 2048-byte ones). */
export function readDreamcastHeader(b: Uint8Array): DreamcastHeader | null {
  for (const [at, size] of [[0x10, 2352], [0, 2048]] as const) {
    if (text(b, at, 16) !== 'SEGA SEGAKATANA') continue;
    if (size === 2352 && !(b[0] === 0 && b.subarray(1, 11).every((v) => v === 0xff) && b[11] === 0)) continue;
    const ip = (o: number, n: number) => text(b, at + o, n);
    const d = ip(0x50, 8);
    return {
      title: ip(0x80, 0x80), maker: ip(0x70, 0x10), product: ip(0x40, 10), version: ip(0x4a, 6),
      releaseDate: /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d,
      regions: [...ip(0x30, 8).replace(/\s/g, '')].map((c) => REGION[c] ?? c).join(', '), bootFile: ip(0x60, 0x10), device: ip(0x20, 0x10), sectorSize: size,
    };
  }
  return null;
}
