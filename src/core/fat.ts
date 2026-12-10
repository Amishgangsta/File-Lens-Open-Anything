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
 * FAT12/16/32 file system reader (read-only): lists every file and folder with long names, sizes and times, and
 * reads a file's bytes by following its cluster chain. Used to open up boot partitions inside disk and firmware
 * images (e.g. a Raspberry Pi's boot partition). Pure: works on the partition's bytes.
 */

export interface FatEntry { path: string; dir: boolean; size: number; cluster: number; modified?: string; attrs: number }
export interface FatVolume { type: 'FAT12' | 'FAT16' | 'FAT32'; label: string; clusterSize: number; entries: FatEntry[]; read: (e: FatEntry) => Uint8Array }

export function readFat(b: Uint8Array): FatVolume {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const bps = dv.getUint16(11, true), spc = b[13], reserved = dv.getUint16(14, true), nfats = b[16];
  const rootEntries = dv.getUint16(17, true), total = dv.getUint16(19, true) || dv.getUint32(32, true);
  const fatSize = dv.getUint16(22, true) || dv.getUint32(36, true);
  if (![512, 1024, 2048, 4096].includes(bps) || !spc || (spc & (spc - 1)) || !nfats || !fatSize) throw new Error('Not a FAT boot sector.');
  const rootSectors = Math.ceil((rootEntries * 32) / bps);
  const firstData = reserved + nfats * fatSize + rootSectors;
  const clusters = Math.floor((total - firstData) / spc);
  const type = clusters < 4085 ? 'FAT12' : clusters < 65525 ? 'FAT16' : 'FAT32';
  const fatAt = reserved * bps, cs = spc * bps;
  const next = (c: number): number => {
    if (type === 'FAT32') return dv.getUint32(fatAt + c * 4, true) & 0x0fffffff;
    if (type === 'FAT16') return dv.getUint16(fatAt + c * 2, true);
    const v = dv.getUint16(fatAt + Math.floor(c * 1.5), true); return c & 1 ? v >> 4 : v & 0xfff;
  };
  const eoc = type === 'FAT32' ? 0x0ffffff8 : type === 'FAT16' ? 0xfff8 : 0xff8;
  const chain = (c: number): number[] => { const out: number[] = []; const seen = new Set<number>(); while (c >= 2 && c < eoc && c < clusters + 2 && !seen.has(c)) { seen.add(c); out.push(c); c = next(c); } return out; };
  const clusterBytes = (c: number) => { const o = (firstData + (c - 2) * spc) * bps; return b.subarray(o, Math.min(b.length, o + cs)); };
  const readChain = (c: number, size?: number) => {
    const cl = chain(c); const out = new Uint8Array(size ?? cl.length * cs); let p = 0;
    for (const x of cl) { if (p >= out.length) break; const d = clusterBytes(x).subarray(0, out.length - p); out.set(d, p); p += d.length; }
    return out.subarray(0, p);
  };
  const entries: FatEntry[] = [];
  let label = '';
  const walk = (dir: Uint8Array, prefix: string, depth: number) => {
    let lfn: string[] = [];
    for (let o = 0; o + 32 <= dir.length; o += 32) {
      const first = dir[o]; if (first === 0) break; if (first === 0xe5) { lfn = []; continue; }
      const attr = dir[o + 11];
      if (attr === 0x0f) { // long-name piece: 13 UTF-16 chars
        const d = new DataView(dir.buffer, dir.byteOffset + o); let s = '';
        for (const k of [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30]) { const ch = d.getUint16(k, true); if (ch === 0 || ch === 0xffff) break; s += String.fromCharCode(ch); }
        if (first & 0x40) lfn = []; lfn.unshift(s); continue;
      }
      const raw = new TextDecoder('latin1').decode(dir.subarray(o, o + 11));
      if (attr & 0x08) { if (!label) label = raw.trim(); lfn = []; continue; }
      const nt = dir[o + 12]; // Windows NT flags: 0x08 = base name in lower case, 0x10 = extension in lower case
      const base0 = raw.slice(0, 8).trim(), base = base0.charCodeAt(0) === 5 ? '\u00e5' + base0.slice(1) : base0, ext = raw.slice(8).trim();
      const short = (nt & 0x08 ? base.toLowerCase() : base) + (ext ? '.' + (nt & 0x10 ? ext.toLowerCase() : ext) : '');
      const name = lfn.length ? lfn.join('') : short; lfn = [];
      if (name === '.' || name === '..') continue;
      const d = new DataView(dir.buffer, dir.byteOffset + o);
      const cluster = (type === 'FAT32' ? d.getUint16(20, true) << 16 : 0) | d.getUint16(26, true);
      const t = d.getUint16(22, true), dt = d.getUint16(24, true);
      const modified = dt ? `${1980 + (dt >> 9)}-${String((dt >> 5) & 15).padStart(2, '0')}-${String(dt & 31).padStart(2, '0')} ${String(t >> 11).padStart(2, '0')}:${String((t >> 5) & 63).padStart(2, '0')}` : undefined;
      const e: FatEntry = { path: prefix + name, dir: !!(attr & 0x10), size: d.getUint32(28, true), cluster, modified, attrs: attr };
      entries.push(e);
      if (e.dir && depth < 32 && cluster >= 2) walk(readChain(cluster), e.path + '/', depth + 1);
    }
  };
  const root = type === 'FAT32' ? readChain(dv.getUint32(44, true)) : b.subarray((reserved + nfats * fatSize) * bps, (reserved + nfats * fatSize + rootSectors) * bps);
  walk(root, '', 0);
  return { type, label: label || new TextDecoder('latin1').decode(b.subarray(type === 'FAT32' ? 71 : 43, type === 'FAT32' ? 82 : 54)).trim(), clusterSize: cs, entries, read: (e) => (e.dir ? new Uint8Array(0) : readChain(e.cluster, e.size)) };
}
