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
 * Reading Unity objects' fields: through the file's type tree when it has one, else with fixed layouts per Unity
 * version for the kinds File Lens takes out (Texture2D, AudioClip, Mesh, TextAsset).
 */
import type { TypeNode, UnityObject, UnitySerialized } from './unity';

export class FieldReader {
  v: DataView; p: number;
  constructor(public b: Uint8Array, p: number, public little: boolean) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); this.p = p; }
  need(n: number) { if (n < 0 || this.p + n > this.b.length) throw new Error(`The object runs past the end of the file (at ${this.p}, ${n} bytes).`); }
  u8() { this.need(1); return this.b[this.p++]; }
  i8() { const x = this.u8(); return x > 127 ? x - 256 : x; }
  bool() { return this.u8() !== 0; }
  u16() { this.need(2); const x = this.v.getUint16(this.p, this.little); this.p += 2; return x; }
  i16() { this.need(2); const x = this.v.getInt16(this.p, this.little); this.p += 2; return x; }
  u32() { this.need(4); const x = this.v.getUint32(this.p, this.little); this.p += 4; return x; }
  i32() { this.need(4); const x = this.v.getInt32(this.p, this.little); this.p += 4; return x; }
  i64() { this.need(8); const x = this.v.getBigInt64(this.p, this.little); this.p += 8; return x; }
  u64() { this.need(8); const x = this.v.getBigUint64(this.p, this.little); this.p += 8; return Number(x); }
  f32() { this.need(4); const x = this.v.getFloat32(this.p, this.little); this.p += 4; return x; }
  f64() { this.need(8); const x = this.v.getFloat64(this.p, this.little); this.p += 8; return x; }
  align() { this.p = (this.p + 3) & ~3; }
  bytes(n: number) { this.need(n); const x = this.b.subarray(this.p, this.p + n); this.p += n; return x; }
  /** int length, bytes, align */
  blob() { const n = this.i32(); const x = this.bytes(n); this.align(); return x; }
  str() { return new TextDecoder().decode(this.blob()); }
  count(max = 50_000_000) { const n = this.i32(); if (n < 0 || n > max) throw new Error(`Bad count ${n} at ${this.p - 4}.`); return n; }
}

const PRIM: Record<string, (r: FieldReader) => unknown> = {
  bool: (r) => r.bool(), char: (r) => r.u8(), SInt8: (r) => r.i8(), UInt8: (r) => r.u8(),
  SInt16: (r) => r.i16(), short: (r) => r.i16(), UInt16: (r) => r.u16(), 'unsigned short': (r) => r.u16(),
  SInt32: (r) => r.i32(), int: (r) => r.i32(), UInt32: (r) => r.u32(), 'unsigned int': (r) => r.u32(), Type: (r) => r.i32(),
  SInt64: (r) => r.i64(), 'long long': (r) => r.i64(), UInt64: (r) => r.u64(), 'unsigned long long': (r) => r.u64(), FileSize: (r) => r.u64(),
  float: (r) => r.f32(), double: (r) => r.f64(),
};
const BYTEISH = new Set(['UInt8', 'SInt8', 'char', 'bool']);

/** A field's value as plain data: objects by field name, arrays, numbers, strings; byte arrays as Uint8Array. */
export function readNode(r: FieldReader, n: TypeNode): unknown {
  let v: unknown;
  if (n.isArray || (n.type === 'Array' && n.children.length === 2)) {
    const count = r.count();
    const item = n.children[1];
    if (BYTEISH.has(item.type) && !item.children.length) v = r.bytes(count);
    else { const a: unknown[] = new Array(count); for (let i = 0; i < count; i++) a[i] = readNode(r, item); v = a; }
  } else if (n.type === 'string' && n.children.length <= 1) {
    v = new TextDecoder().decode(r.bytes(r.count()));
    if (n.children[0]?.align || n.align) r.align();
  } else if (n.type === 'TypelessData') {
    v = r.bytes(r.count());
  } else if (PRIM[n.type] && !n.children.length) {
    v = PRIM[n.type](r);
  } else if (n.children.length === 1 && (n.children[0].isArray || n.children[0].type === 'Array')) {
    v = readNode(r, n.children[0]);                         // vector, map, set, staticvector: just the array
    if (n.type === 'map' && Array.isArray(v)) v = v.map((p) => [(p as Record<string, unknown>).first, (p as Record<string, unknown>).second]);
  } else {
    const o: Record<string, unknown> = {};
    for (const c of n.children) o[c.name] = readNode(r, c);
    v = o;
  }
  if (n.align) r.align();
  return v;
}

/** An object's fields through its type tree. Throws when the file has none for this type. */
export function readTyped(file: Uint8Array, s: UnitySerialized, o: UnityObject): Record<string, unknown> {
  const t = s.trees[s.version >= 17 ? o.typeIndex : s.trees.findIndex((x) => x)] ;
  if (!t) throw new Error('No type tree for this object.');
  const r = new FieldReader(file, o.offset, !s.bigEndian);
  const v = readNode(r, t) as Record<string, unknown>;
  if (r.p - o.offset !== o.size) throw new Error(`Type tree read ${r.p - o.offset} of ${o.size} bytes of ${o.kind} ${o.pathId}.`);
  return v;
}

export function treeText(n: TypeNode, out: string[] = []): string[] {
  out.push(`${'  '.repeat(n.level)}${n.type} ${n.name}${n.isArray ? ' []' : ''}${n.align ? ' (align)' : ''}`);
  for (const c of n.children) treeText(c, out);
  return out;
}

/** Unity version as numbers, for layout checks ("2020.3.12f1" -> [2020, 3, 12]). */
export function unityVer(s: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.?(\d*)/.exec(s);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : [0, 0, 0];
}
const atLeast = (v: [number, number, number], a: number, b = 0) => v[0] > a || (v[0] === a && v[1] >= b);

/** Where an object's big data lives when it is kept outside the object (.resS, .resource). */
export type StreamRef = { path: string; offset: number; size: number };

export type TextureInfo = { name: string; width: number; height: number; format: number; mipCount: number; imageCount: number; data: Uint8Array; stream?: StreamRef };

function textureFixed(r: FieldReader, v: [number, number, number]): TextureInfo {
  const name = r.str();
  if (atLeast(v, 2023, 1)) r.i32();                       // Unity 6: one 4-byte field here (seen in 6000.0)
  else if (atLeast(v, 2017, 3)) { r.i32(); r.bool(); if (atLeast(v, 2020, 2)) r.bool(); r.align(); }
  const width = r.i32(), height = r.i32(); r.u32();
  if (atLeast(v, 2020, 1)) r.i32();
  const format = r.i32();
  let mipCount = 1;
  if (atLeast(v, 5, 2)) mipCount = r.i32(); else mipCount = r.bool() ? 2 : 1;
  r.bool();                                               // readable
  if (atLeast(v, 2019, 3)) { r.bool(); r.bool(); }        // pre-processed, ignore master texture limit (later: ignore mipmap limit)
  if (!atLeast(v, 5, 5)) r.bool();                        // read allowed
  if (atLeast(v, 2022, 2)) { r.align(); r.str(); }        // mipmap limit group name
  if (atLeast(v, 2018, 2)) r.bool();                      // streaming mipmaps
  r.align();
  if (atLeast(v, 2018, 2)) r.i32();
  const imageCount = r.i32(); r.i32();                    // image count, dimension
  r.i32(); r.i32(); r.f32();                              // filter, aniso, mip bias
  if (atLeast(v, 2017, 1)) { r.i32(); r.i32(); r.i32(); } else r.i32();
  r.i32();                                                // lightmap format
  if (atLeast(v, 3, 5)) r.i32();                          // color space
  if (atLeast(v, 2020, 2)) r.blob();                      // platform blob
  const data = r.blob();
  let stream: StreamRef | undefined;
  if (atLeast(v, 5, 3)) { const offset = atLeast(v, 2020, 1) ? r.u64() : r.u32(); const size = r.u32(); const path = r.str(); if (path) stream = { path, offset, size }; }
  return { name, width, height, format, mipCount, imageCount, data, stream };
}

function rec(x: unknown): Record<string, unknown> { return (x ?? {}) as Record<string, unknown>; }
function streamOf(x: unknown): StreamRef | undefined {
  const s = rec(x); const path = String(s.path ?? s.m_Source ?? '');
  return path ? { path, offset: Number(s.offset ?? s.m_Offset ?? 0), size: Number(s.size ?? s.m_Size ?? 0) } : undefined;
}

/** Reads an object with its type tree when the file has one, else with the fixed layout; either way the read must end
 *  exactly at the object's last byte, so a wrong layout is never trusted. */
function viaTreeOrFixed<T>(file: Uint8Array, s: UnitySerialized, o: UnityObject, fromTree: (v: Record<string, unknown>) => T, fixed: (r: FieldReader, v: [number, number, number]) => T): T {
  if (s.trees[o.typeIndex]) return fromTree(readTyped(file, s, o));
  const r = new FieldReader(file, o.offset, !s.bigEndian);
  const out = fixed(r, unityVer(s.unityVersion));
  if (r.p - o.offset !== o.size) throw new Error(`${o.kind} layout of Unity ${s.unityVersion} is not known yet (read ${r.p - o.offset} of ${o.size} bytes).`);
  return out;
}

export function readTexture(file: Uint8Array, s: UnitySerialized, o: UnityObject): TextureInfo {
  return viaTreeOrFixed(file, s, o, (t) => ({
    name: String(t.m_Name), width: Number(t.m_Width), height: Number(t.m_Height), format: Number(t.m_TextureFormat),
    mipCount: Number(t.m_MipCount ?? (t.m_MipMap ? 2 : 1)), imageCount: Number(t.m_ImageCount ?? 1),
    data: (t['image data'] as Uint8Array) ?? new Uint8Array(0), stream: streamOf(t.m_StreamData),
  }), textureFixed);
}

// ---- Sounds and text ---------------------------------------------------------------------------------------------

export type AudioInfo = { name: string; channels: number; rate: number; seconds: number; compression: number; data: Uint8Array; stream?: StreamRef };

function audioFixed(r: FieldReader, v: [number, number, number]): AudioInfo {
  const name = r.str();
  if (!atLeast(v, 5, 0)) throw new Error('AudioClips before Unity 5 are not read yet.');
  r.i32(); const channels = r.i32(), rate = r.i32(); r.i32(); const seconds = r.f32();
  r.bool(); if (atLeast(v, 2017, 1)) r.bool(); r.align();
  r.i32(); r.bool(); r.bool(); r.bool(); r.align();
  const path = r.str(); const offset = r.u64(), size = r.u64();
  const compression = r.i32();
  return { name, channels, rate, seconds, compression, data: new Uint8Array(0), stream: path ? { path, offset, size } : undefined };
}

export function readAudio(file: Uint8Array, s: UnitySerialized, o: UnityObject): AudioInfo {
  return viaTreeOrFixed(file, s, o, (t) => ({
    name: String(t.m_Name), channels: Number(t.m_Channels), rate: Number(t.m_Frequency), seconds: Number(t.m_Length), compression: Number(t.m_CompressionFormat ?? -1),
    data: (t.m_AudioData as Uint8Array) ?? new Uint8Array(0), stream: streamOf(t.m_Resource),
  }), audioFixed);
}

export function readTextAsset(file: Uint8Array, s: UnitySerialized, o: UnityObject): { name: string; data: Uint8Array } {
  return viaTreeOrFixed(file, s, o, (t) => ({ name: String(t.m_Name), data: typeof t.m_Script === 'string' ? new TextEncoder().encode(t.m_Script) : (t.m_Script as Uint8Array) }),
    (r, v) => { const name = r.str(), data = r.blob(); if (!atLeast(v, 2017, 1)) r.str(); return { name, data }; });  // Unity 5 still had an (empty) path name
}

// ---- Meshes -------------------------------------------------------------------------------------------------------

type Packed = { numItems: number; range?: number; start?: number; data: Uint8Array; bitSize: number };
export type SubMesh = { firstByte: number; indexCount: number; topology: number; baseVertex: number; firstVertex: number; vertexCount: number };
export type MeshInfo = {
  name: string; unity: [number, number, number]; subMeshes: SubMesh[]; indexFormat: number; indexBuffer: Uint8Array;
  vertexCount: number; channels: { stream: number; offset: number; format: number; dimension: number }[]; vertexData: Uint8Array; stream?: StreamRef;
  compression: number; compressed?: Record<string, Packed>; uvInfo?: number; aabb: { center: number[]; extent: number[] };
};

function meshFixed(r: FieldReader, v: [number, number, number]): MeshInfo {
  if (!atLeast(v, 5, 0)) throw new Error('Meshes before Unity 5 are not read yet.');
  const name = r.str();
  const subMeshes: SubMesh[] = [];
  for (let i = r.count(); i > 0; i--) {
    const firstByte = r.u32(), indexCount = r.u32(), topology = r.i32();
    const baseVertex = atLeast(v, 2017, 3) ? r.u32() : 0;
    const firstVertex = r.u32(), vertexCount = r.u32(); r.bytes(24);
    subMeshes.push({ firstByte, indexCount, topology, baseVertex, firstVertex, vertexCount });
  }
  // Blend shapes
  r.bytes(40 * r.count());                                       // vertices
  r.bytes(12 * r.count());                                       // shapes
  for (let i = r.count(); i > 0; i--) { r.str(); r.bytes(12); }  // channels
  r.bytes(4 * r.count());                                        // full weights
  r.bytes(64 * r.count());                                       // bind poses
  r.bytes(4 * r.count()); r.u32();                               // bone name hashes, root bone
  if (atLeast(v, 2019, 1)) { r.bytes(24 * r.count()); r.bytes(4 * r.count()); }   // bones AABB, variable bone weights
  const compression = r.u8(); r.bool(); r.bool(); r.bool(); r.align();
  const indexFormat = atLeast(v, 2017, 3) ? r.i32() : 0;
  const indexBuffer = r.blob();
  if (!atLeast(v, 2019, 1)) r.bytes(32 * r.count());             // skin (bone weights)
  if (!atLeast(v, 2018, 1)) r.u32();                             // current channels
  const vertexCount = r.u32();
  const channels: MeshInfo['channels'] = [];
  for (let i = r.count(); i > 0; i--) channels.push({ stream: r.u8(), offset: r.u8(), format: r.u8(), dimension: r.u8() });
  const vertexData = r.blob();
  const pf = (): Packed => { const numItems = r.u32(), range = r.f32(), start = r.f32(), data = r.blob(), bitSize = r.u8(); r.align(); return { numItems, range, start, data, bitSize }; };
  const pi = (): Packed => { const numItems = r.u32(), data = r.blob(), bitSize = r.u8(); r.align(); return { numItems, data, bitSize }; };
  const compressed: Record<string, Packed> = { m_Vertices: pf(), m_UV: pf() };
  if (!atLeast(v, 5, 0)) { pf(); pf(); }
  compressed.m_Normals = pf(); compressed.m_Tangents = pf(); compressed.m_Weights = pi(); compressed.m_NormalSigns = pi(); compressed.m_TangentSigns = pi();
  compressed.m_FloatColors = pf(); compressed.m_BoneIndices = pi(); compressed.m_Triangles = pi();
  const uvInfo = r.u32();
  const f = () => [r.f32(), r.f32(), r.f32()];
  const aabb = { center: f(), extent: f() };
  r.i32();                                                       // usage flags
  if (atLeast(v, 2022, 1)) r.i32();                             // mesh collider cooking options (seen in Unity 6)
  r.blob(); r.blob();                                            // baked collision meshes
  if (atLeast(v, 2018, 2)) { r.f32(); r.f32(); }                 // mesh metrics
  let stream: StreamRef | undefined;
  if (atLeast(v, 2018, 3)) { const offset = atLeast(v, 2020, 1) ? r.u64() : r.u32(); const size = r.u32(); const path = r.str(); if (path) stream = { path, offset, size }; }
  return { name, unity: v, subMeshes, indexFormat, indexBuffer, vertexCount, channels, vertexData, stream, compression, compressed, uvInfo, aabb };
}

export function readMesh(file: Uint8Array, s: UnitySerialized, o: UnityObject): MeshInfo {
  const v = unityVer(s.unityVersion);
  return viaTreeOrFixed(file, s, o, (t) => {
    const vd = rec(t.m_VertexData), cm = rec(t.m_CompressedMesh), box = rec(t.m_LocalAABB);
    const vec = (x: unknown) => { const q = rec(x); return [Number(q.x), Number(q.y), Number(q.z)]; };
    const packed: Record<string, Packed> = {};
    for (const [k, x] of Object.entries(cm)) if (x && typeof x === 'object' && 'm_NumItems' in (x as object)) { const q = rec(x); packed[k] = { numItems: Number(q.m_NumItems), range: q.m_Range as number | undefined, start: q.m_Start as number | undefined, data: q.m_Data as Uint8Array, bitSize: Number(q.m_BitSize) }; }
    return {
      name: String(t.m_Name), unity: v,
      subMeshes: (t.m_SubMeshes as Record<string, number>[]).map((m) => ({ firstByte: m.firstByte, indexCount: m.indexCount, topology: m.topology, baseVertex: m.baseVertex ?? 0, firstVertex: m.firstVertex, vertexCount: m.vertexCount })),
      indexFormat: Number(t.m_IndexFormat ?? 0), indexBuffer: t.m_IndexBuffer as Uint8Array,
      vertexCount: Number(vd.m_VertexCount ?? 0), channels: (vd.m_Channels as MeshInfo['channels']) ?? [], vertexData: (vd.m_DataSize as Uint8Array) ?? new Uint8Array(0),
      stream: streamOf(t.m_StreamData), compression: Number(t.m_MeshCompression ?? 0), compressed: packed, uvInfo: Number(cm.m_UVInfo ?? 0),
      aabb: { center: vec(box.m_Center), extent: vec(box.m_Extent) },
    };
  }, meshFixed);
}

/** Bytes per component of a vertex channel format, and how to read it, by Unity version. */
function vertexFormat(v: [number, number, number], f: number): { size: number; read: (dv: DataView, at: number) => number } {
  const half = (dv: DataView, at: number) => { const h = dv.getUint16(at, true); const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? NaN : s * (1 + m / 1024) * 2 ** (e - 15); };
  const T: Record<string, { size: number; read: (dv: DataView, at: number) => number }> = {
    f32: { size: 4, read: (dv, at) => dv.getFloat32(at, true) }, f16: { size: 2, read: half },
    un8: { size: 1, read: (dv, at) => dv.getUint8(at) / 255 }, sn8: { size: 1, read: (dv, at) => Math.max(-1, dv.getInt8(at) / 127) },
    un16: { size: 2, read: (dv, at) => dv.getUint16(at, true) / 65535 }, sn16: { size: 2, read: (dv, at) => Math.max(-1, dv.getInt16(at, true) / 32767) },
    u8: { size: 1, read: (dv, at) => dv.getUint8(at) }, s8: { size: 1, read: (dv, at) => dv.getInt8(at) },
    u16: { size: 2, read: (dv, at) => dv.getUint16(at, true) }, s16: { size: 2, read: (dv, at) => dv.getInt16(at, true) },
    u32: { size: 4, read: (dv, at) => dv.getUint32(at, true) }, s32: { size: 4, read: (dv, at) => dv.getInt32(at, true) },
  };
  const order = atLeast(v, 2019, 1) ? ['f32', 'f16', 'un8', 'sn8', 'un16', 'sn16', 'u8', 's8', 'u16', 's16', 'u32', 's32']
    : atLeast(v, 2017, 1) ? ['f32', 'f16', 'un8', 'un8', 'sn8', 'un16', 'sn16', 'u8', 's8', 'u16', 's16', 'u32', 's32']
      : ['f32', 'f16', 'un8', 'u8', 'u32'];
  const t = T[order[f]];
  if (!t) throw new Error(`Vertex format ${f} is not known for Unity ${v.join('.')}.`);
  return t;
}

function unpack(p: Packed, count = p.numItems): number[] {
  const out: number[] = []; let bit = 0;
  for (let i = 0; i < count; i++) {
    let x = 0;
    for (let k = 0; k < p.bitSize; k++, bit++) if (p.data[bit >> 3] & (1 << (bit & 7))) x += 2 ** k;
    out.push(x);
  }
  return out;
}
const unpackFloat = (p: Packed) => { const max = 2 ** p.bitSize - 1; return unpack(p).map((x) => (p.start ?? 0) + (x * (p.range ?? 0)) / (max || 1)); };

/** Positions, normals, UVs and triangles of a mesh (vertex data from the object or from its .resS). */
export function meshGeometry(m: MeshInfo, streamBytes?: Uint8Array) {
  let pos: number[][] = [], nrm: number[][] = [], uv: number[][] = [];
  let tris: number[][] = [];
  if (m.compression && m.compressed?.m_Vertices?.numItems) {
    const c = m.compressed;
    const vf = unpackFloat(c.m_Vertices); for (let i = 0; i + 2 < vf.length; i += 3) pos.push([vf[i], vf[i + 1], vf[i + 2]]);
    if (c.m_UV?.numItems) { const u = unpackFloat(c.m_UV); for (let i = 0; i < pos.length && 2 * i + 1 < u.length; i++) uv.push([u[2 * i], u[2 * i + 1]]); }
    if (c.m_Normals?.numItems) {
      const n = unpackFloat(c.m_Normals), sg = unpack(c.m_NormalSigns);
      for (let i = 0; 2 * i + 1 < n.length; i++) { const x = n[2 * i], y = n[2 * i + 1]; const z = Math.sqrt(Math.max(0, 1 - x * x - y * y)) * (sg[i] ? 1 : -1); nrm.push([x, y, z]); }
    }
    const t = unpack(c.m_Triangles);
    let at = 0;
    for (const s of m.subMeshes) { const list: number[] = t.slice(at, at + s.indexCount); at += s.indexCount; tris.push(list); }
  } else {
    const data = m.vertexData.length ? m.vertexData : streamBytes;
    if (!data || !m.vertexCount) throw new Error('The mesh has no vertex data.');
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const modern = atLeast(m.unity, 2018, 1);
    const slot = (k: 'pos' | 'nrm' | 'uv') => (k === 'pos' ? 0 : k === 'nrm' ? 1 : modern ? 4 : 3);
    // Stream starts: each stream is vertexCount * stride, next stream aligned to 16.
    const streams = new Map<number, number>();
    for (const c of m.channels) if (c.dimension & 15) streams.set(c.stream, Math.max(streams.get(c.stream) ?? 0, c.offset + vertexFormat(m.unity, c.format).size * (c.dimension & 15)));
    const start = new Map<number, number>(); let off = 0;
    for (const s of [...streams.keys()].sort((a, b) => a - b)) { start.set(s, off); off += streams.get(s)! * m.vertexCount; off = (off + 15) & ~15; }
    const read = (ci: number, want: number) => {
      const c = m.channels[ci]; const out: number[][] = [];
      if (!c || !(c.dimension & 15)) return out;
      const f = vertexFormat(m.unity, c.format), stride = streams.get(c.stream)!, base = start.get(c.stream)!;
      const dims = Math.min(want, c.dimension & 15);
      for (let i = 0; i < m.vertexCount; i++) { const at = base + i * stride + c.offset; const v: number[] = []; for (let k = 0; k < dims; k++) v.push(f.read(dv, at + k * f.size)); out.push(v); }
      return out;
    };
    pos = read(slot('pos'), 3); nrm = read(slot('nrm'), 3); uv = read(slot('uv'), 2);
    const ib = new DataView(m.indexBuffer.buffer, m.indexBuffer.byteOffset, m.indexBuffer.byteLength);
    const isz = m.indexFormat === 1 ? 4 : 2;
    for (const s of m.subMeshes) {
      const list: number[] = [];
      for (let i = 0; i < s.indexCount; i++) { const at = s.firstByte + i * isz; list.push((isz === 4 ? ib.getUint32(at, true) : ib.getUint16(at, true)) + s.baseVertex); }
      tris.push(list);
    }
  }
  // Triangles: lists of 3; strips (old topology 1) unrolled; quads split.
  tris = m.subMeshes.map((s, k) => {
    const l = tris[k] ?? [];
    if (s.topology === 0) return l;
    const out: number[] = [];
    if (s.topology === 1) for (let i = 0; i + 2 < l.length; i++) { const [a, b, c] = i & 1 ? [l[i + 1], l[i], l[i + 2]] : [l[i], l[i + 1], l[i + 2]]; if (a !== b && b !== c && a !== c) out.push(a, b, c); }
    if (s.topology === 2) for (let i = 0; i + 3 < l.length; i += 4) out.push(l[i], l[i + 1], l[i + 2], l[i], l[i + 2], l[i + 3]);
    return out;
  });
  return { pos, nrm, uv, tris };
}

/** Wavefront .obj text (Unity is left-handed: x is mirrored and faces reversed, as Unity's own exporters do). */
export function meshToObj(m: MeshInfo, g: ReturnType<typeof meshGeometry>): string {
  const L: string[] = [`# ${m.name}, from a Unity game (File Lens)`, `o ${m.name.replace(/\s+/g, '_') || 'mesh'}`];
  for (const p of g.pos) L.push(`v ${-p[0]} ${p[1]} ${p[2]}`);
  for (const t of g.uv) L.push(`vt ${t[0]} ${t[1]}`);
  for (const n of g.nrm) L.push(`vn ${-n[0]} ${n[1]} ${n[2]}`);
  const ref = (i: number) => { const k = i + 1; return g.uv.length && g.nrm.length ? `${k}/${k}/${k}` : g.uv.length ? `${k}/${k}` : g.nrm.length ? `${k}//${k}` : `${k}`; };
  g.tris.forEach((l, s) => { L.push(`g submesh_${s}`); for (let i = 0; i + 2 < l.length; i += 3) L.push(`f ${ref(l[i + 2])} ${ref(l[i + 1])} ${ref(l[i])}`); });
  return L.join('\n') + '\n';
}
