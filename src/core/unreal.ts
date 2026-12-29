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
 * Unreal Engine game packages: .pak files (versions 1 to 11) and IoStore containers (.utoc + .ucas).
 * Written from the published descriptions of both layouts. Files are read in pieces (ReadAt), because
 * these packages are often several gigabytes.
 */

export type ReadAt = (offset: number, length: number) => Uint8Array;
/** Unpacks one compressed block. method is the name the package uses ("Zlib", "Oodle", ...). */
export type Unpack = (method: string, data: Uint8Array, size: number) => Uint8Array;
/** Decrypts whole 16-byte blocks (AES-256, the key the game was built with). */
export type Decrypt = (data: Uint8Array) => Uint8Array;

class R {
  p: number; private v: DataView;
  constructor(public b: Uint8Array, at = 0) { this.p = at; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { return this.b[this.p++]; }
  u16() { const x = this.v.getUint16(this.p, true); this.p += 2; return x; }
  u32() { const x = this.v.getUint32(this.p, true); this.p += 4; return x; }
  i32() { const x = this.v.getInt32(this.p, true); this.p += 4; return x; }
  u64() { const x = this.v.getBigUint64(this.p, true); this.p += 8; if (x > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Number too large: damaged package.'); return Number(x); }
  big() { const x = this.v.getBigUint64(this.p, true); this.p += 8; return x; }
  bytes(n: number) { if (this.p + n > this.b.length) throw new Error('Unexpected end of data: damaged package or wrong key.'); const x = this.b.subarray(this.p, this.p + n); this.p += n; return x; }
  /** Unreal's FString: length with the ending zero; negative length = UTF-16. */
  str(): string {
    const n = this.i32();
    if (n === 0) return '';
    if (n > 0) { if (n > 65536) throw new Error('Bad text length: damaged package or wrong key.'); return new TextDecoder('latin1').decode(this.bytes(n).subarray(0, n - 1)); }
    if (-n > 65536) throw new Error('Bad text length: damaged package or wrong key.');
    const u = this.bytes(-n * 2); return new TextDecoder('utf-16le').decode(u.subarray(0, u.length - 2));
  }
}
const align16 = (n: number) => (n + 15) & ~15;
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

// ---- .pak ------------------------------------------------------------------------------------------------------------
export interface PakBlock { start: number; end: number }
export interface PakEntry {
  path: string; offset: number; size: number; usize: number; method: string; encrypted: boolean;
  blocks: PakBlock[]; blockSize: number; headerSize: number; sha1?: string;
}
export interface Pak {
  version: number; mountPoint: string; methods: string[]; indexEncrypted: boolean; encryptionKeyGuid: string;
  files: PakEntry[]; note?: string;
}

const OLD_METHODS: Record<number, string> = { 0: '', 1: 'Zlib', 2: 'Gzip', 4: 'Custom', 0x10: 'Zlib' };

/** Size of the entry header Unreal writes in front of each file's data. */
function headerSizeOf(version: number, method: string, blocks: number) {
  let n = 8 + 8 + 8 + 4 + 20;
  if (version === 1) n += 8;
  if (version >= 3) { if (method) n += 4 + 16 * blocks; n += 1 + 4; }
  return n;
}

function pakEntry(r: R, version: number, methods: string[], path: string, oldU8Method = false): PakEntry {
  const offset = r.u64(), size = r.u64(), usize = r.u64();
  const m = version >= 8 ? (oldU8Method ? r.u8() : r.u32()) : r.i32();
  const method = version >= 8 ? (m === 0 ? '' : methods[m - 1] ?? `method ${m}`) : (OLD_METHODS[m & 0x17] ?? `flags ${m}`);
  if (version === 1) r.u64();                                       // time stamp
  const sha1 = hex(r.bytes(20));
  const blocks: PakBlock[] = [];
  let encrypted = false, blockSize = 0;
  if (version >= 3) {
    if (method) { const n = r.i32(); if (n < 0 || n > 1e7) throw new Error('Bad block count: damaged package.'); for (let i = 0; i < n; i++) blocks.push({ start: r.u64(), end: r.u64() }); }
    encrypted = (r.u8() & 1) !== 0;
    blockSize = r.u32();
  }
  // Before version 5 block positions count from the start of the file; afterwards from the entry.
  if (version < 5) for (const b of blocks) { b.start -= offset; b.end -= offset; }
  return { path, offset, size, usize, method, encrypted, blocks, blockSize, headerSize: headerSizeOf(version, method, blocks.length), sha1 };
}

/** The packed entry form used since version 10 (Unreal 4.25). */
function encodedEntry(b: Uint8Array, at: number, methods: string[], path: string): PakEntry {
  const r = new R(b, at);
  const v = r.u32();
  const bits = v & 0x3f;
  const blockSize = bits === 0x3f ? r.u32() : bits << 11;
  const count = (v >>> 6) & 0xffff, encrypted = ((v >>> 22) & 1) === 1, m = (v >>> 23) & 0x3f;
  const offset = (v >>> 31) & 1 ? r.u32() : r.u64();
  const usize = (v >>> 30) & 1 ? r.u32() : r.u64();
  const size = m ? ((v >>> 29) & 1 ? r.u32() : r.u64()) : usize;
  const method = m === 0 ? '' : methods[m - 1] ?? `method ${m}`;
  const headerSize = headerSizeOf(11, method, count);
  const blocks: PakBlock[] = [];
  if (count === 1 && !encrypted) blocks.push({ start: headerSize, end: headerSize + size });
  else if (count) { let s = headerSize; for (let i = 0; i < count; i++) { const n = r.u32(); blocks.push({ start: s, end: s + n }); s += encrypted ? align16(n) : n; } }
  return { path, offset, size, usize, method, encrypted, blocks, blockSize, headerSize };
}

/** The biggest file File Lens takes out of a package. */
const FILE_MOST = 2 ** 31 - 1;
/** What a stored byte can become at most. */
const BECOMES: Record<string, number> = { '': 1, zlib: 1032, gzip: 1032, lz4: 255 };
/** The longest way to a file that any system takes, and all names of one package together: more than ten times what the biggest games have. */
const PATH_MOST = 32767, PATHS_MOST = 1 << 30;
/** Folder names count again for each file below them, so a small list can be made to name more than fits into memory. */
function paths() { let all = 0; return (path: string) => { if (path.length > PATH_MOST || (all += path.length) > PATHS_MOST) throw new Error('The list of files has longer names than there can be: damaged package.'); return path; }; }
/** A package that is damaged, or made to do harm, can name any size. So what a file says is compared with what is stored for it, before memory is taken. */
function canBe(name: string, size: number, stored: { method: string; bytes: number }[]) {
  if (size > FILE_MOST) throw new Error(`${name} is bigger than 2 GB, where File Lens stops.`);
  if (!(size >= 0) || size > stored.reduce((n, x) => n + x.bytes * (BECOMES[x.method.toLowerCase()] ?? Infinity), 0)) throw new Error(`${name}: it can not have ${size.toLocaleString('en-US')} bytes, from what is stored for it: damaged package.`);
}

function findFooter(tail: Uint8Array, tailAt: number) {
  for (let i = tail.length - 44; i >= 0; i--) {
    if (tail[i] !== 0xe1 || tail[i + 1] !== 0x12 || tail[i + 2] !== 0x6f || tail[i + 3] !== 0x5a) continue;
    const r = new R(tail, i + 4);
    const version = r.u32();
    if (version < 1 || version > 12) continue;
    const indexOffset = r.u64(), indexSize = r.u64();
    r.p += 20;                                                      // index SHA-1
    if (version === 9) r.p += 1;                                    // "frozen index" flag
    const methods: string[] = [];
    if (version >= 8) for (let k = r.p; k + 32 <= tail.length; k += 32) { const s = new TextDecoder('latin1').decode(tail.subarray(k, k + 32)).replace(/\0.*$/s, ''); if (s) methods.push(s); else break; }
    const indexEncrypted = version >= 6 ? tail[i - 1] === 1 : false;
    const guid = version >= 7 ? hex(tail.subarray(i - 17, i - 1)) : '';
    return { at: tailAt + i, version, indexOffset, indexSize, methods, indexEncrypted, guid };
  }
  return undefined;
}

/** Reads a .pak file's index (every file with its place). decrypt is needed when the index is encrypted. */
export function readPak(readAt: ReadAt, fileSize: number, decrypt?: Decrypt): Pak {
  const tailLen = Math.min(fileSize, 1024);
  const f = findFooter(readAt(fileSize - tailLen, tailLen), fileSize - tailLen);
  if (!f) throw new Error('Not an Unreal .pak file (no pak footer found).');
  const base = { version: f.version, methods: f.methods, indexEncrypted: f.indexEncrypted, encryptionKeyGuid: /^0+$/.test(f.guid) ? '' : f.guid };
  if (f.indexOffset + f.indexSize > fileSize) throw new Error('The .pak index lies outside the file: damaged or cut short.');
  if (f.indexEncrypted && !decrypt) return { ...base, mountPoint: '', files: [], note: 'The file list is encrypted. Give the game\'s AES key (64 hex characters) to read it.' };
  const unlock = (b: Uint8Array) => (f.indexEncrypted ? decrypt!(b) : b);
  const index = unlock(readAt(f.indexOffset, f.indexEncrypted ? align16(f.indexSize) : f.indexSize));
  const r = new R(index);
  const mountPoint = r.str();
  const count = r.i32();
  const files: PakEntry[] = [];
  if (f.version < 10) {
    for (let i = 0; i < count; i++) { const name = r.str(); files.push(pakEntry(r, f.version, f.methods, mountPoint + name)); }
    return { ...base, mountPoint, files };
  }
  r.u64();                                                          // path hash seed
  if (r.u32()) { r.u64(); r.u64(); r.p += 20; }                     // path hash index (not needed)
  let dirAt = -1, dirSize = 0;
  if (r.u32()) { dirAt = r.u64(); dirSize = r.u64(); r.p += 20; }
  const encoded = r.bytes(r.i32()); let blocks = 0;
  const plainCount = r.i32();
  const plain: PakEntry[] = [];
  for (let i = 0; i < plainCount; i++) plain.push(pakEntry(r, f.version, f.methods, ''));
  if (dirAt < 0) return { ...base, mountPoint, files: [], note: `This package keeps no file names (${count} files, found only by name hash).` };
  const d = new R(unlock(readAt(dirAt, f.indexEncrypted ? align16(dirSize) : dirSize)));
  const dirs = d.i32(), pathOf = paths();
  for (let i = 0; i < dirs; i++) {
    const dir = d.str(); const n = d.i32();
    for (let k = 0; k < n; k++) {
      const name = d.str(), loc = d.i32();
      const path = pathOf(mountPoint + (dir === '/' ? '' : dir) + name);
      const e = loc >= 0 ? encodedEntry(encoded, loc, f.methods, path) : { ...plain[-loc - 1], path }; files.push(e);
      if (loc >= 0 && (blocks += e.blocks.length) > encoded.length) throw new Error('The .pak index names more blocks than it has: damaged package.'); // each has 4 bytes there
    }
  }
  return { ...base, mountPoint, files };
}

/** The stored bytes of a file inside the .pak (still compressed, already decrypted). */
function pakStored(readAt: ReadAt, e: PakEntry, decrypt?: Decrypt): Uint8Array[] {
  if (e.encrypted && !decrypt) throw new Error(`${e.path} is encrypted. Give the game's AES key to read it.`);
  const get = (at: number, n: number) => { const b = readAt(e.offset + at, e.encrypted ? align16(n) : n); return (e.encrypted ? decrypt!(b) : b).subarray(0, n); };
  if (e.size > FILE_MOST) throw new Error(`${e.path} is bigger than 2 GB, where File Lens stops.`);
  if (!e.method) return [get(e.headerSize, e.size)];
  // One after the other, as they are written: so all of them together are no more than the package has.
  if (e.blocks.some((b, i) => b.end < b.start || (i > 0 && b.start < e.blocks[i - 1].end))) throw new Error(`${e.path}: its blocks lie over each other: damaged package.`);
  // What the entry says is stored for the whole file is what its blocks have together (encrypted ones are filled up to 16 bytes).
  const all = e.blocks.reduce((n, b) => n + b.end - b.start, 0);
  if (all > e.size + (e.encrypted ? 16 * e.blocks.length : 0)) throw new Error(`${e.path}: its blocks have more in them than is stored for it: damaged package.`);
  return e.blocks.map((b) => get(b.start, b.end - b.start));
}

/** A file's contents, unpacked. */
export function pakFileBytes(readAt: ReadAt, e: PakEntry, unpack: Unpack, decrypt?: Decrypt): Uint8Array {
  const parts = pakStored(readAt, e, decrypt);
  if (!e.method) return parts[0];
  canBe(e.path, e.usize, parts.map((p) => ({ method: e.method, bytes: p.length })));
  let out: Uint8Array | undefined;                                  // taken once the first block is unpacked: a method File Lens can't read gets none
  let o = 0;
  for (const p of parts) {
    const want = parts.length === 1 ? e.usize : Math.min(e.blockSize || e.usize, e.usize - o);
    const u = unpack(e.method, p, want);
    if (u.length !== want) throw new Error(`${e.path}: a block unpacked to ${u.length} bytes, expected ${want}.`);
    out ??= new Uint8Array(e.usize); out.set(u, o); o += want;
  }
  if (o !== e.usize) throw new Error(`${e.path}: unpacked ${o} bytes, expected ${e.usize}.`);
  return out ?? new Uint8Array(0);
}

/**
 * Checks a file against the copy of its entry Unreal keeps in front of the data: same sizes, and the SHA-1 of the
 * stored bytes. Returns undefined when it matches, else what differs. hash computes SHA-1 (hex).
 */
export function pakCheck(readAt: ReadAt, version: number, methods: string[], e: PakEntry, sha1: (parts: Uint8Array[]) => string, decrypt?: Decrypt): string | undefined {
  const h = pakEntry(new R(readAt(e.offset, e.headerSize)), version, methods, e.path);
  if (h.size !== e.size || h.usize !== e.usize || h.method !== e.method) return 'entry copy differs from the index';
  if (e.encrypted && !decrypt) return undefined;
  return sha1(pakStored(readAt, e, decrypt)) === h.sha1 ? undefined : 'SHA-1 does not match';
}

// ---- IoStore (.utoc / .ucas) -----------------------------------------------------------------------------------------
const CHUNK_TYPES_5 = ['Invalid', 'Package data', 'Bulk data', 'Optional bulk data', 'Memory-mapped bulk data', 'Script objects', 'Container header',
  'External file', 'Shader library', 'Shader code', 'Package store entry', 'Derived data', 'Editor derived data'];
const CHUNK_TYPES_4 = ['Invalid', 'Install manifest', 'Package data', 'Bulk data', 'Optional bulk data', 'Memory-mapped bulk data', 'Loader global meta',
  'Loader initial load meta', 'Loader global names', 'Loader global name hashes', 'Container header'];

export interface IoChunk { id: string; type: string; offset: number; length: number; path?: string }
export interface IoBlock { offset: number; csize: number; usize: number; method: string }
export interface IoStore {
  version: number; containerId: string; flags: string[]; blockSize: number; methods: string[]; partitionSize: number; partitions: number;
  mountPoint: string; chunks: IoChunk[]; blocks: IoBlock[]; encryptionKeyGuid: string; note?: string;
}

/** Reads a .utoc table of contents. decrypt is needed for the file names when the container is encrypted. */
export function readUtoc(b: Uint8Array, decrypt?: Decrypt): IoStore {
  if (new TextDecoder('latin1').decode(b.subarray(0, 16)) !== '-==--==--==--==-') throw new Error('Not an IoStore table of contents (.utoc).');
  const r = new R(b, 16);
  const version = r.u8(); r.p += 3;
  const headerSize = r.u32(), entries = r.u32(), blockCount = r.u32(), blockEntrySize = r.u32();
  const methodCount = r.u32(), methodLen = r.u32(), blockSize = r.u32(), dirSize = r.u32();
  const partitions = Math.max(1, r.u32());
  const containerId = r.big().toString(16).padStart(16, '0');
  const guid = hex(r.bytes(16));
  const f = r.u8(); r.p += 3;
  const seeds = version >= 4 ? r.u32() : 0;
  const ps = r.big(); const partitionSize = ps >= 2n ** 52n ? 0 : Number(ps);
  const noHash = version >= 5 ? r.u32() : 0;
  if (blockEntrySize !== 12) throw new Error(`Unexpected block entry size ${blockEntrySize}.`);
  const flags = ['compressed', 'encrypted', 'signed', 'indexed'].filter((_, i) => f & (1 << i));
  r.p = headerSize;
  const ids = r.bytes(entries * 12);
  const ol = r.bytes(entries * 10);
  r.p += seeds * 4 + noHash * 4;                                    // perfect hash table (not needed)
  const bl = r.bytes(blockCount * 12);
  const methods: string[] = [];
  if (methodCount > 255) throw new Error('Too many packing methods: damaged container.'); // a block has one byte to name its own
  for (let i = 0; i < methodCount; i++) methods.push(new TextDecoder('latin1').decode(r.bytes(methodLen)).replace(/\0.*$/s, ''));
  if (f & 4) { const n = r.i32(); r.p += n * 2 + blockCount * 20; }  // signatures
  const be40 = (x: Uint8Array, at: number) => x[at] * 2 ** 32 + ((x[at + 1] << 24) >>> 0) + (x[at + 2] << 16) + (x[at + 3] << 8) + x[at + 4];
  const types = version >= 3 ? CHUNK_TYPES_5 : CHUNK_TYPES_4;
  const chunks: IoChunk[] = [];
  for (let i = 0; i < entries; i++) {
    const t = ids[i * 12 + 11];
    chunks.push({ id: hex(ids.subarray(i * 12, i * 12 + 12)), type: types[t] ?? `type ${t}`, offset: be40(ol, i * 10), length: be40(ol, i * 10 + 5) });
  }
  const blocks: IoBlock[] = [];
  for (let i = 0; i < blockCount; i++) {
    const k = i * 12, m = bl[k + 11];
    blocks.push({ offset: bl[k] + bl[k + 1] * 256 + bl[k + 2] * 65536 + bl[k + 3] * 16777216 + bl[k + 4] * 2 ** 32,
      csize: bl[k + 5] | (bl[k + 6] << 8) | (bl[k + 7] << 16), usize: bl[k + 8] | (bl[k + 9] << 8) | (bl[k + 10] << 16), method: m ? methods[m - 1] ?? `method ${m}` : '' });
  }
  const out: IoStore = { version, containerId, flags, blockSize, methods, partitionSize, partitions, mountPoint: '', chunks, blocks, encryptionKeyGuid: /^0+$/.test(guid) ? '' : guid };
  if ((f & 8) && dirSize) {
    if ((f & 2) && !decrypt) { out.note = 'The file names are encrypted. Give the game\'s AES key (64 hex characters) to read them.'; return out; }
    let di = r.bytes(dirSize);
    if (f & 2) di = decrypt!(di);
    const d = new R(di);
    out.mountPoint = d.str();
    const dn = d.i32(); const dirs: number[][] = [];
    for (let i = 0; i < dn; i++) dirs.push([d.u32(), d.u32(), d.u32(), d.u32()]);
    const fn = d.i32(); const files: number[][] = [];
    for (let i = 0; i < fn; i++) files.push([d.u32(), d.u32(), d.u32()]);
    const sn = d.i32(); const names: string[] = [];
    for (let i = 0; i < sn; i++) names.push(d.str());
    // Every folder and every file is in one place only. One that comes up again would be a loop, or a list made to take for ever.
    const NONE = 0xffffffff, pathOf = paths(), seen = [new Uint8Array(dirs.length), new Uint8Array(files.length)];
    const once = (what: 0 | 1, i: number) => { if (seen[what][i] !== 0) throw new Error('Directory index loops: damaged.'); seen[what][i] = 1; };
    const walk = (di: number, prefix: string, depth: number) => {
      if (depth > 256) throw new Error('Directory index loops: damaged.');
      once(0, di); const [name, child, , file] = dirs[di];
      const here = di === 0 || name === NONE ? prefix : `${prefix}${names[name]}/`;
      for (let x = file; x !== NONE; x = files[x][1]) { once(1, x); const c = chunks[files[x][2]]; if (c) c.path = pathOf(out.mountPoint + here + names[files[x][0]]); }
      for (let c = child; c !== NONE; c = dirs[c][2]) walk(c, here, depth + 1);
    };
    if (dn) walk(0, '', 0);
  }
  return out;
}

/**
 * A chunk's contents. readUcas(partition, offset, length) reads the matching .ucas file (partition 0 is X.ucas,
 * partition n is X_s<n>.ucas).
 */
export function ioChunkBytes(io: IoStore, c: IoChunk, readUcas: (partition: number, offset: number, length: number) => Uint8Array, unpack: Unpack, decrypt?: Decrypt): Uint8Array {
  const encrypted = io.flags.includes('encrypted');
  if (encrypted && !decrypt) throw new Error('This container is encrypted. Give the game\'s AES key to read it.');
  if (!c.length) return new Uint8Array(0);
  const first = Math.floor(c.offset / io.blockSize), last = Math.floor((c.offset + c.length - 1) / io.blockSize);
  if (!(last < io.blocks.length)) throw new Error('Chunk points past the block table: damaged container.');
  canBe(c.path ?? 'A chunk', c.length, io.blocks.slice(first, last + 1).map((b) => ({ method: b.method, bytes: b.csize })));
  let out: Uint8Array | undefined;
  let o = 0;
  for (let i = first; i <= last; i++) {
    const b = io.blocks[i];
    const part = io.partitionSize > 0 ? Math.floor(b.offset / io.partitionSize) : 0;
    const at = b.offset - part * (io.partitionSize > 0 ? io.partitionSize : 0);
    let raw = readUcas(part, at, encrypted ? align16(b.csize) : b.csize);
    if (encrypted) raw = decrypt!(raw);
    raw = raw.subarray(0, b.csize);
    const u = b.method ? unpack(b.method, raw, b.usize) : raw.subarray(0, b.usize);
    if (u.length !== b.usize) throw new Error(`A block unpacked to ${u.length} bytes, expected ${b.usize}.`);
    const from = i === first ? c.offset - i * io.blockSize : 0;
    const take = Math.min(u.length - from, c.length - o);
    out ??= new Uint8Array(c.length); out.set(u.subarray(from, from + take), o); o += Math.max(0, take);
  }
  if (o !== c.length) throw new Error(`${c.path ?? 'A chunk'}: unpacked ${o} bytes, expected ${c.length}.`);
  return out!;
}

/** Engine version written into an Unreal game program ("++UE5+Release-5.1-CL-23901901"). */
export function unrealVersionIn(program: Uint8Array): { version: string; branch: string; changelist?: string } | undefined {
  const pat = new TextEncoder().encode('++UE');
  // The text is stored as UTF-16 in the program; look for both forms.
  const wide = new Uint8Array(pat.length * 2); pat.forEach((x, i) => { wide[i * 2] = x; });
  for (const [p, step] of [[wide, 2], [pat, 1]] as const) {
    let best: { version: string; branch: string; changelist?: string } | undefined;
    for (let i = indexOf(program, p, 0); i >= 0; i = indexOf(program, p, i + 1)) {
      let s = '';
      for (let k = i; k < program.length && program[k] >= 0x20 && program[k] < 0x7f && s.length < 80; k += step) { if (step === 2 && program[k + 1] !== 0) break; s += String.fromCharCode(program[k]); }
      const m = /^\+\+(UE\d)\+Release-(\d+\.\d+)(?:-CL-(\d+))?/.exec(s);
      if (m && (!best || (m[3] && !best.changelist))) best = { version: m[2], branch: s, changelist: m[3] };
    }
    if (best) return best;
  }
  return undefined;
}

function indexOf(h: Uint8Array, n: Uint8Array, from: number) {
  const first = n[0];
  for (let i = h.indexOf(first, from); i >= 0 && i <= h.length - n.length; i = h.indexOf(first, i + 1)) {
    let k = 1; while (k < n.length && h[i + k] === n[k]) k++;
    if (k === n.length) return i;
  }
  return -1;
}
