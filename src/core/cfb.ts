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
 * Microsoft Compound File Binary (MS-CFB) reader: the container of old Office documents
 * (.doc/.xls/.ppt), vbaProject.bin, .msi installers and embedded OLE objects.
 * Reads the FAT, mini FAT and directory and returns every stream by its path.
 */

export type CfbEntry = { name: string; path: string; type: 'storage' | 'stream' | 'root' | 'unused'; size: number; clsid: string; children: number[]; start: number };
export type Cfb = { entries: CfbEntry[]; stream: (path: string) => Uint8Array | null; streams: () => string[]; warnings: string[] };

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe, FREESECT = 0xffffffff, NOSTREAM = 0xffffffff;

export function isCfb(b: Uint8Array): boolean {
  return b.length >= 512 && SIGNATURE.every((x, i) => b[i] === x);
}

export function readCfb(b: Uint8Array): Cfb {
  if (!isCfb(b)) throw new Error('Not a compound file (bad signature).');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (o: number) => dv.getUint16(o, true), u32 = (o: number) => dv.getUint32(o, true);
  const warnings: string[] = [];
  const sectorShift = u16(30), miniShift = u16(32);
  const sectorSize = 1 << sectorShift, miniSize = 1 << miniShift;
  if (sectorSize !== 512 && sectorSize !== 4096) throw new Error(`Unexpected sector size ${sectorSize}.`);
  const numFatSectors = u32(44), firstDir = u32(48), miniCutoff = u32(56), firstMiniFat = u32(60), numMiniFat = u32(64), firstDifat = u32(68), numDifat = u32(72);
  const sectorOffset = (s: number) => (s + 1) * sectorSize;
  const maxSector = Math.floor((b.length - sectorSize) / sectorSize);

  // DIFAT: 109 entries in the header, then a chain of DIFAT sectors.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109 && fatSectors.length < numFatSectors; i++) { const s = u32(76 + i * 4); if (s !== FREESECT) fatSectors.push(s); }
  let difat = firstDifat;
  for (let n = 0; n < numDifat && difat !== ENDOFCHAIN && difat !== FREESECT && difat < maxSector; n++) {
    const o = sectorOffset(difat);
    for (let i = 0; i < sectorSize / 4 - 1 && fatSectors.length < numFatSectors; i++) { const s = u32(o + i * 4); if (s !== FREESECT) fatSectors.push(s); }
    difat = u32(o + sectorSize - 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    if (s >= maxSector + 1) { warnings.push(`FAT sector ${s} is past the end of the file.`); continue; }
    const o = sectorOffset(s);
    for (let i = 0; i < sectorSize / 4 && o + i * 4 + 4 <= b.length; i++) fat.push(u32(o + i * 4));
  }

  const chain = (start: number, table: number[], limit: number): number[] => {
    const out: number[] = [];
    const seen = new Set<number>();
    for (let s = start; s !== ENDOFCHAIN && s !== FREESECT && s < table.length && out.length < limit; s = table[s]) {
      if (seen.has(s)) { warnings.push('A sector chain loops; it was cut.'); break; }
      seen.add(s); out.push(s);
    }
    return out;
  };
  const readChain = (start: number, size?: number): Uint8Array => {
    const sectors = chain(start, fat, size !== undefined ? Math.ceil(size / sectorSize) + 1 : 1 << 20);
    const out = new Uint8Array(sectors.length * sectorSize);
    sectors.forEach((s, i) => { const o = sectorOffset(s); out.set(b.subarray(o, Math.min(o + sectorSize, b.length)), i * sectorSize); });
    return size !== undefined ? out.subarray(0, Math.min(size, out.length)) : out;
  };

  const dirBytes = readChain(firstDir);
  const entries: CfbEntry[] = [];
  const raw: { left: number; right: number; child: number }[] = [];
  for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
    const nameLen = dirBytes[o + 64] | (dirBytes[o + 65] << 8);
    const t = dirBytes[o + 66];
    let name = '';
    for (let i = 0; i < Math.max(0, Math.min(nameLen, 64) - 2); i += 2) name += String.fromCharCode(dirBytes[o + i] | (dirBytes[o + i + 1] << 8));
    const ddv = new DataView(dirBytes.buffer, dirBytes.byteOffset + o, 128);
    const clsid = [...dirBytes.subarray(o + 80, o + 96)].map((x) => x.toString(16).padStart(2, '0')).join('');
    // Version 3 files keep only the low 32 bits of the size.
    const size = sectorSize === 512 ? ddv.getUint32(120, true) : ddv.getUint32(120, true) + ddv.getUint32(124, true) * 2 ** 32;
    raw.push({ left: ddv.getUint32(68, true), right: ddv.getUint32(72, true), child: ddv.getUint32(76, true) });
    entries.push({ name, path: '', type: t === 5 ? 'root' : t === 1 ? 'storage' : t === 2 ? 'stream' : 'unused', size, clsid, children: [], start: ddv.getUint32(116, true) });
  }
  // Children of a storage are the red-black tree under its child pointer.
  const visit = (parent: number, node: number, prefix: string, depth: number) => {
    if (node === NOSTREAM || node >= entries.length || depth > 64) return;
    const stack = [node];
    const seen = new Set<number>();
    while (stack.length) {
      const n = stack.pop()!;
      if (n === NOSTREAM || n >= entries.length || seen.has(n)) continue;
      seen.add(n);
      const e = entries[n];
      e.path = prefix ? `${prefix}/${e.name}` : e.name;
      entries[parent].children.push(n);
      stack.push(raw[n].left, raw[n].right);
      if (e.type === 'storage') visit(n, raw[n].child, e.path, depth + 1);
    }
  };
  if (entries.length) { entries[0].path = ''; visit(0, raw[0].child, '', 0); }

  const root = entries[0];
  const miniStream = root ? readChain(root.start, root.size) : new Uint8Array(0);
  const miniFatBytes = numMiniFat ? readChain(firstMiniFat) : new Uint8Array(0);
  const mdv = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
  const miniFat: number[] = [];
  for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) miniFat.push(mdv.getUint32(i, true));

  const byPath = new Map<string, CfbEntry>();
  for (const e of entries) if (e.type === 'stream' && e.path) byPath.set(e.path.toLowerCase(), e);

  return {
    entries, warnings,
    streams: () => [...byPath.values()].map((e) => e.path),
    stream: (path: string) => {
      const e = byPath.get(path.toLowerCase());
      if (!e) return null;
      if (e.size < miniCutoff) {
        const sectors = chain(e.start, miniFat, Math.ceil(e.size / miniSize) + 1);
        const out = new Uint8Array(sectors.length * miniSize);
        sectors.forEach((s, i) => out.set(miniStream.subarray(s * miniSize, s * miniSize + miniSize), i * miniSize));
        return out.subarray(0, e.size);
      }
      return readChain(e.start, e.size);
    },
  };
}
