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
 * Where a file's own format says it ends, and the text its format can carry.
 * Used to find data appended after a file's real end (a common way to hide something in a picture
 * or document) and files hidden inside other files.
 */

export type Structure = {
  format: string;
  /** Byte offset where the format says the file ends; undefined if it could not be worked out. */
  end?: number;
  /** Text the format carries (picture comments, text chunks, archive comment). */
  texts: { where: string; text: string }[];
  /** Parts that are not part of the format's standard (e.g. private PNG chunks). */
  unusual: { where: string; what: string }[];
  /** Byte ranges inside the format where small embedded files are normal (EXIF thumbnails). */
  normalEmbedded: [number, number][];
};

const latin = (b: Buffer, s: number, e: number) => b.subarray(s, e).toString('latin1');
const clip = (s: string, n = 200) => (s.length > n ? s.slice(0, n) + `… (${s.length} chars)` : s);
const printable = (s: string) => s.replace(/[^\x20-\x7e\n\t]/g, '·');

const PNG_KNOWN = new Set('IHDR PLTE IDAT IEND tRNS cHRM gAMA iCCP sBIT sRGB tEXt zTXt iTXt bKGD hIST pHYs sPLT tIME eXIf acTL fcTL fdAT cICP mDCv cLLi oFFs pCAL sCAL gIFg gIFx sTER dSIG'.split(' '));

function png(b: Buffer): Structure {
  const s: Structure = { format: 'PNG', texts: [], unusual: [], normalEmbedded: [] };
  let p = 8;
  while (p + 12 <= b.length) {
    const len = b.readUInt32BE(p), type = latin(b, p + 4, p + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || p + 12 + len > b.length) return s;     // broken: end unknown
    const data = b.subarray(p + 8, p + 8 + len);
    if (type === 'tEXt' || type === 'iTXt') {
      const z = data.indexOf(0);
      const key = latin(data, 0, z < 0 ? data.length : z);
      let val = z < 0 ? '' : data.subarray(z + 1).toString(type === 'iTXt' ? 'utf8' : 'latin1');
      // eslint-disable-next-line no-control-regex
      if (type === 'iTXt') val = val.replace(/^[\x00-\x01]\x00[^\x00]*\x00[^\x00]*\x00/, '');
      s.texts.push({ where: `${type} chunk at byte ${p}`, text: `${key}: ${clip(printable(val))}` });
    } else if (type === 'zTXt') {
      const z = data.indexOf(0);
      s.texts.push({ where: `zTXt chunk at byte ${p}`, text: `${latin(data, 0, z)}: (compressed text, ${len - z - 2} bytes)` });
    } else if (type === 'eXIf') {
      s.normalEmbedded.push([p + 8, p + 8 + len]);
    } else if (!PNG_KNOWN.has(type)) {
      s.unusual.push({ where: `byte ${p}`, what: `non-standard chunk "${type}" (${len} bytes)${type[1] === type[1].toLowerCase() ? ', marked private' : ''}` });
    }
    p += 12 + len;
    if (type === 'IEND') { s.end = p; return s; }
  }
  return s;
}

function jpeg(b: Buffer): Structure {
  const s: Structure = { format: 'JPEG', texts: [], unusual: [], normalEmbedded: [] };
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return s;
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; }                                          // fill byte
    if (m === 0xd9) { s.end = p + 2; return s; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
    const len = b.readUInt16BE(p + 2);
    if (len < 2 || p + 2 + len > b.length) return s;
    if (m === 0xfe) s.texts.push({ where: `comment at byte ${p}`, text: clip(printable(b.subarray(p + 4, p + 2 + len).toString('latin1'))) });
    if (m >= 0xe0 && m <= 0xef) s.normalEmbedded.push([p + 4, p + 2 + len]);    // APPn: EXIF (thumbnail), XMP, ICC
    p += 2 + len;
    if (m === 0xda) {                                                           // image data: runs until the next real marker
      while (p + 1 < b.length) {
        if (b[p] === 0xff && b[p + 1] !== 0x00 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7) && b[p + 1] !== 0xff) break;
        p++;
      }
    }
  }
  return s;
}

/** End of a ZIP = end-of-central-directory record + its comment. */
export function zipEnd(b: Buffer): { eocd: number; end: number; comment: string } | undefined {
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) {
      const cl = b.readUInt16LE(i + 20);
      if (i + 22 + cl <= b.length) return { eocd: i, end: i + 22 + cl, comment: b.subarray(i + 22, i + 22 + cl).toString('latin1') };
    }
  }
  return undefined;
}

function zip(b: Buffer): Structure {
  const s: Structure = { format: 'ZIP', texts: [], unusual: [], normalEmbedded: [] };
  const z = zipEnd(b);
  if (z) { s.end = z.end; if (z.comment.trim()) s.texts.push({ where: 'archive comment', text: clip(printable(z.comment)) }); }
  return s;
}

function pdf(b: Buffer): Structure {
  const s: Structure = { format: 'PDF', texts: [], unusual: [], normalEmbedded: [] };
  const i = b.lastIndexOf('%%EOF');
  if (i >= 0) { let e = i + 5; while (e < b.length && (b[e] === 0x0a || b[e] === 0x0d || b[e] === 0x20 || b[e] === 0x00)) e++; s.end = e; }
  const updates = (b.toString('latin1').match(/%%EOF/g) ?? []).length;
  if (updates > 1) s.unusual.push({ where: 'whole file', what: `${updates} revisions (saved ${updates - 1} time(s) after first creation; older versions of the content may still be inside)` });
  return s;
}

function gif(b: Buffer): Structure {
  const s: Structure = { format: 'GIF', texts: [], unusual: [], normalEmbedded: [] };
  let p = 13;
  const flags = b[10];
  if (flags & 0x80) p += 3 * (1 << ((flags & 7) + 1));
  const subBlocks = (q: number, collect?: string[]) => {
    while (q < b.length) { const n = b[q]; if (n === 0) return q + 1; if (collect) collect.push(latin(b, q + 1, q + 1 + n)); q += n + 1; }
    return -1;
  };
  while (p < b.length) {
    const t = b[p];
    if (t === 0x3b) { s.end = p + 1; return s; }
    if (t === 0x21) {
      const label = b[p + 1];
      const parts: string[] = [];
      const q = subBlocks(p + 2, label === 0xfe ? parts : undefined);
      if (q < 0) return s;
      if (label === 0xfe) s.texts.push({ where: `comment at byte ${p}`, text: clip(printable(parts.join(''))) });
      p = q;
    } else if (t === 0x2c) {
      let q = p + 10;
      const f = b[p + 9];
      if (f & 0x80) q += 3 * (1 << ((f & 7) + 1));
      q = subBlocks(q + 1);
      if (q < 0) return s;
      p = q;
    } else return s;
  }
  return s;
}

export function structureOf(b: Buffer): Structure | undefined {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47) return png(b);
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
  if (b.length >= 6 && latin(b, 0, 4) === 'GIF8') return gif(b);
  if (b.length >= 4 && latin(b, 0, 4) === '%PDF') return pdf(b);
  if (b.length >= 4 && b.readUInt32BE(0) === 0x504b0304) return zip(b);
  return undefined;
}

/** Strict signatures for files found inside other files (few false hits). */
export const EMBEDDED: { name: string; test: (b: Buffer, i: number) => boolean; first: number }[] = [
  { name: 'PNG picture', first: 0x89, test: (b, i) => b.readUInt32BE(i) === 0x89504e47 && b.readUInt32BE(i + 4) === 0x0d0a1a0a },
  { name: 'JPEG picture', first: 0xff, test: (b, i) => b[i + 1] === 0xd8 && b[i + 2] === 0xff && [0xe0, 0xe1, 0xdb, 0xee].includes(b[i + 3]) },
  { name: 'GIF picture', first: 0x47, test: (b, i) => /^GIF8[79]a$/.test(latin(b, i, i + 6)) },
  { name: 'PDF document', first: 0x25, test: (b, i) => /^%PDF-\d\.\d/.test(latin(b, i, i + 8)) },
  { name: 'ZIP archive', first: 0x50, test: (b, i) => b.readUInt32BE(i) === 0x504b0304 && b[i + 4] <= 63 && b[i + 5] === 0 && b.readUInt16LE(i + 26) > 0 && b.readUInt16LE(i + 26) < 512 },
  { name: '7-Zip archive', first: 0x37, test: (b, i) => b.readUInt32BE(i) === 0x377abcaf && b.readUInt16BE(i + 4) === 0x271c },
  { name: 'RAR archive', first: 0x52, test: (b, i) => latin(b, i, i + 6) === 'Rar!\x1a\x07' },
  { name: 'Linux/Unix program (ELF)', first: 0x7f, test: (b, i) => latin(b, i, i + 4) === '\x7fELF' && (b[i + 4] === 1 || b[i + 4] === 2) && (b[i + 5] === 1 || b[i + 5] === 2) && b[i + 6] === 1 },
  { name: 'Windows program (PE)', first: 0x4d, test: (b, i) => { if (b[i + 1] !== 0x5a || i + 64 > b.length) return false; const pe = b.readUInt32LE(i + 60); return pe > 0 && pe < 4096 && i + pe + 4 <= b.length && b.readUInt32BE(i + pe) === 0x50450000; } },
  { name: 'SQLite database', first: 0x53, test: (b, i) => latin(b, i, i + 16) === 'SQLite format 3\x00' },
  { name: 'OLE compound file (old Office)', first: 0xd0, test: (b, i) => b.readUInt32BE(i) === 0xd0cf11e0 && b.readUInt32BE(i + 4) === 0xa1b11ae1 },
];

export function findEmbedded(b: Buffer, from: number, to: number, max = 50): { offset: number; name: string }[] {
  const hits: { offset: number; name: string }[] = [];
  const byFirst = new Map<number, typeof EMBEDDED>();
  for (const e of EMBEDDED) byFirst.set(e.first, [...(byFirst.get(e.first) ?? []), e]);
  const end = Math.min(to, b.length - 16);
  for (let i = from; i < end && hits.length < max; i++) {
    const c = byFirst.get(b[i]);
    if (!c) continue;
    for (const e of c) if (e.test(b, i)) { hits.push({ offset: i, name: e.name }); break; }
  }
  return hits;
}

/** Shannon entropy in bits per byte (0 = all the same byte, 8 = looks random: compressed or encrypted). */
export function entropy(b: Buffer): number {
  if (!b.length) return 0;
  const f = new Array<number>(256).fill(0);
  for (const x of b) f[x]++;
  let h = 0;
  for (const n of f) if (n) { const q = n / b.length; h -= q * Math.log2(q); }
  return h;
}
