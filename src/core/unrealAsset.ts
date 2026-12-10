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
 * Unreal Engine cooked packages in the classic form (.uasset + .uexp + .ubulk, as kept in .pak files), and the
 * Texture2D objects inside them. Written from the published description of the package layout.
 */

export const PACKAGE_TAG = 0x9e2a83c1;
const PKG_FILTER_EDITOR_ONLY = 0x80000000;

class R {
  p: number; v: DataView;
  constructor(public b: Uint8Array, at = 0) { this.p = at; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  need(n: number) { if (this.p + n > this.b.length || n < 0) throw new Error('Unexpected end of the package data.'); }
  u8() { this.need(1); return this.b[this.p++]; }
  u16() { this.need(2); const x = this.v.getUint16(this.p, true); this.p += 2; return x; }
  i32() { this.need(4); const x = this.v.getInt32(this.p, true); this.p += 4; return x; }
  u32() { this.need(4); const x = this.v.getUint32(this.p, true); this.p += 4; return x; }
  i64() { this.need(8); const x = this.v.getBigInt64(this.p, true); this.p += 8; return Number(x); }
  f32() { this.need(4); const x = this.v.getFloat32(this.p, true); this.p += 4; return x; }
  bytes(n: number) { this.need(n); const x = this.b.subarray(this.p, this.p + n); this.p += n; return x; }
  str(): string {
    const n = this.i32();
    if (n === 0) return '';
    if (n > 0) { if (n > 1 << 20) throw new Error('Bad text length.'); return new TextDecoder('latin1').decode(this.bytes(n).subarray(0, n - 1)); }
    if (-n > 1 << 20) throw new Error('Bad text length.');
    const u = this.bytes(-n * 2); return new TextDecoder('utf-16le').decode(u.subarray(0, u.length - 2));
  }
  arr<T>(f: () => T, max = 1e6): T[] { const n = this.i32(); if (n < 0 || n > max) throw new Error('Bad list length.'); const o: T[] = []; for (let i = 0; i < n; i++) o.push(f()); return o; }
}

export interface UImport { classPackage: string; className: string; outer: number; name: string }
export interface UExport { classIndex: number; superIndex: number; outer: number; name: string; serialSize: number; serialOffset: number; className: string }
export interface UPackage {
  legacyVersion: number; ue4Version: number; ue5Version: number; licensee: number; totalHeaderSize: number; flags: number;
  names: string[]; imports: UImport[]; exports: UExport[]; engine: string; bulkDataStartOffset: number; unversioned: boolean;
}

/** Reads the package header (.uasset). */
export function readPackageSummary(b: Uint8Array): UPackage {
  const r = new R(b);
  if (r.u32() !== PACKAGE_TAG) throw new Error('Not an Unreal package (.uasset).');
  const legacy = r.i32();
  if (legacy >= 0 || legacy < -9) throw new Error(`Unknown package format ${legacy}.`);
  if (legacy !== -4) r.i32();                                       // UE3 version
  const ue4Version = r.i32();
  const ue5Version = legacy <= -8 ? r.i32() : 0;
  const licensee = r.i32();
  if (legacy <= -2) r.arr(() => { r.bytes(16); return r.i32(); });  // custom versions
  const totalHeaderSize = r.i32();
  r.str();                                                          // folder name
  const flags = r.u32();
  const nameCount = r.i32(), nameOffset = r.i32();
  if (ue5Version >= 1008) { r.i32(); r.i32(); }                     // soft object paths
  if (!(flags & PKG_FILTER_EDITOR_ONLY)) r.str();                   // localization id
  r.i32(); r.i32();                                                 // gatherable text
  const exportCount = r.i32(), exportOffset = r.i32();
  const importCount = r.i32(), importOffset = r.i32();
  r.i32();                                                          // depends
  r.i32(); r.i32();                                                 // soft package references
  r.i32();                                                          // searchable names
  r.i32();                                                          // thumbnails
  r.bytes(16);                                                      // package guid
  if (!(flags & PKG_FILTER_EDITOR_ONLY)) r.bytes(16);               // persistent guid
  r.arr(() => { r.i32(); return r.i32(); });                        // generations
  const ver = () => { const a = r.u16(), b2 = r.u16(), c = r.u16(); const cl = r.u32(); const br = r.str(); return `${a}.${b2}.${c}-${cl}${br ? ` ${br}` : ''}`; };
  const engine = ver(); ver();
  r.u32();                                                          // compression flags
  r.arr(() => r.bytes(32));                                         // compressed chunks (always empty)
  r.u32();                                                          // package source
  r.arr(() => r.str());                                             // additional packages to cook
  if (legacy > -7) r.i32();                                         // texture allocations
  r.i32();                                                          // asset registry data
  const bulkDataStartOffset = r.i64();
  const n = new R(b, nameOffset);
  const names: string[] = [];
  for (let i = 0; i < nameCount; i++) { names.push(n.str()); if (ue4Version === 0 || ue4Version >= 504) n.u32(); }
  const fname = (x: R) => { const i = x.i32(), num = x.i32(); const s = names[i]; if (s === undefined) throw new Error('Bad name index.'); return num ? `${s}_${num - 1}` : s; };
  const ir = new R(b, importOffset);
  const imports: UImport[] = [];
  for (let i = 0; i < importCount; i++) {
    imports.push({ classPackage: fname(ir), className: fname(ir), outer: ir.i32(), name: fname(ir) });
    if (ue5Version >= 1003) ir.u32();                               // optional import
  }
  const er = new R(b, exportOffset);
  const exports: UExport[] = [];
  const unversioned = ue4Version === 0;
  for (let i = 0; i < exportCount; i++) {
    const classIndex = er.i32(), superIndex = er.i32();
    if (unversioned || ue4Version >= 508) er.i32();                 // template
    const outer = er.i32(); const name = fname(er);
    er.u32();                                                       // object flags
    const serialSize = er.i64(), serialOffset = er.i64();
    er.i32(); er.i32(); er.i32();                                   // forced export, not for client / server
    if (ue5Version < 1005) er.bytes(16);                            // package guid (gone in UE5)
    if (ue5Version >= 1006) er.u32();                               // is inherited instance
    er.u32();                                                       // package flags
    er.i32(); er.i32();                                             // not always loaded for editor game, is asset
    if (ue5Version >= 1010) er.u32();                               // generate public hash
    er.i32(); er.i32(); er.i32(); er.i32(); er.i32();               // dependency lists
    const className = classIndex < 0 ? imports[-classIndex - 1]?.name ?? '?' : classIndex > 0 ? exports[classIndex - 1]?.name ?? '(this package)' : 'Class';
    exports.push({ classIndex, superIndex, outer, name, serialSize, serialOffset, className });
  }
  return { legacyVersion: legacy, ue4Version, ue5Version, licensee, totalHeaderSize, flags, names, imports, exports, engine, bulkDataStartOffset, unversioned };
}

// ---- objects ---------------------------------------------------------------------------------------------------------

/** Skips the tagged property list in front of every object's own data; returns where it ends. */
function skipProperties(r: R, names: string[]): void {
  const fname = () => { const i = r.i32(); r.i32(); const s = names[i]; if (s === undefined) throw new Error('Bad name index in the properties.'); return s; };
  for (let guard = 0; guard < 100000; guard++) {
    const name = fname();
    if (name === 'None') return;
    const type = fname();
    const size = r.i32(); r.i32();                                  // size, array index
    if (type === 'StructProperty') { fname(); r.bytes(16); }
    else if (type === 'BoolProperty') r.u8();
    else if (type === 'ByteProperty' || type === 'EnumProperty' || type === 'ArrayProperty' || type === 'SetProperty') fname();
    else if (type === 'MapProperty') { fname(); fname(); }
    if (r.u8()) r.bytes(16);                                        // property guid
    r.bytes(size);
  }
  throw new Error('The property list does not end.');
}

/** Unreal pixel format names mapped to the shared decoder's numbers (same numbering as Unity's TextureFormat). */
const PF: Record<string, number> = {
  PF_DXT1: 10, PF_DXT3: 11, PF_DXT5: 12, PF_BC4: 26, PF_BC5: 27, PF_B8G8R8A8: 14, PF_R8G8B8A8: 4, PF_FloatRGBA: 17, PF_A32B32G32R32F: 20,
  PF_R16F: 15, PF_R32_FLOAT: 18, PF_G16R16F: 16, PF_ETC1: 34, PF_ETC2_RGB: 45, PF_ETC2_RGBA: 47, PF_BC7: 25, PF_BC6H: 24, PF_G8: -1, PF_A8: 1,
};

export interface UTexture {
  name: string; width: number; height: number; format: string; mips: number;
  /** Size of the level that was decoded (the largest one whose data is present). */
  levelWidth: number; levelHeight: number; rgba?: Uint8Array; reason?: string;
}

/**
 * Reads the Texture2D objects of a package. files(ext) returns the package's other parts: '.uexp', '.ubulk', '.uptnl'
 * (undefined when missing). decode turns pixels into RGBA (top row first).
 */
export function readTextures(pkg: UPackage, uasset: Uint8Array, files: (ext: string) => Uint8Array | undefined,
  decode: (format: number, w: number, h: number, data: Uint8Array) => Uint8Array): UTexture[] {
  const uexp = files('.uexp');
  const at = (off: number, n: number) => {                          // bytes at a whole-package offset (.uasset then .uexp)
    if (off + n <= uasset.length) return uasset.subarray(off, off + n);
    const o = off - pkg.totalHeaderSize;
    if (!uexp || o < 0 || o + n > uexp.length) throw new Error('Object data lies outside the package.');
    return uexp.subarray(o, o + n);
  };
  const out: UTexture[] = [];
  for (const e of pkg.exports) {
    if (!['Texture2D', 'LightMapTexture2D', 'ShadowMapTexture2D', 'VirtualTexture2D'].includes(e.className)) continue;
    const t: UTexture = { name: e.name, width: 0, height: 0, format: '', mips: 0, levelWidth: 0, levelHeight: 0 };
    out.push(t);
    try {
      const r = new R(at(e.serialOffset, e.serialSize));
      skipProperties(r, pkg.names);
      if (r.u32()) r.bytes(16);                                     // object guid
      r.bytes(2); r.bytes(2);                                       // strip flags (texture, texture 2D)
      if (!r.u32()) { t.reason = 'Not cooked (editor-only data).'; continue; }
      if (e.className === 'LightMapTexture2D') r.u32();
      const fname = () => { const i = r.i32(); r.i32(); return pkg.names[i]; };
      const pf = fname();
      if (!pf || pf === 'None') { t.reason = 'No cooked picture data.'; continue; }
      r.i64();                                                      // skip offset
      t.width = r.i32(); t.height = r.i32();
      const packed = r.u32();
      t.format = r.str();
      if (packed & 0x80000000) { r.u32(); r.u32(); }                // optional data
      r.i32();                                                      // first mip to load
      const levels: { w: number; h: number; data?: Uint8Array; where: string }[] = [];
      const count = r.i32();
      if (count < 0 || count > 32) throw new Error('Bad mip count.');
      for (let i = 0; i < count; i++) {
        r.u32();                                                    // cooked
        const flags = r.u32();
        const big = (flags & 0x2000) !== 0;
        r.p += big ? 8 : 4;                                         // element count
        const size = big ? r.i64() : r.i32();
        let off = r.i64();
        let data: Uint8Array | undefined, where = '';
        if (flags & 0x20) where = 'no data';
        else if (!(flags & 0x1)) { data = r.bytes(size); where = 'inline'; }
        else {
          if (!(flags & 0x10000)) off += pkg.bulkDataStartOffset;
          const ext = flags & 0x800 ? '.uptnl' : flags & 0x100 ? '.ubulk' : '';
          if (flags & 0x2) where = 'compressed bulk data (not read)';
          else if (!ext) { try { data = at(off, size); where = 'end of package'; } catch { where = 'outside the package'; } }
          else {
            const f = files(ext);
            if (f && off + size <= f.length) { data = f.subarray(off, off + size); where = ext; } else where = `${ext} file missing`;
          }
        }
        levels.push({ w: r.i32(), h: r.i32(), data, where }); r.i32();  // size x, y, z
      }
      t.mips = count;
      const best = levels.find((l) => l.data);
      if (!best) { t.reason = `No level has its pixels here (${levels.map((l) => l.where).join(', ')}).`; continue; }
      t.levelWidth = best.w; t.levelHeight = best.h;
      const fmt = PF[t.format];
      if (fmt === undefined) { t.reason = `Pictures in ${t.format} are not decoded yet.`; continue; }
      if (fmt === -1) { const g = new Uint8Array(best.w * best.h * 4); for (let i = 0; i < best.w * best.h; i++) { g[i * 4] = g[i * 4 + 1] = g[i * 4 + 2] = best.data![i]; g[i * 4 + 3] = 255; } t.rgba = g; continue; }
      t.rgba = decode(fmt, best.w, best.h, best.data!);
      if (t.format === 'PF_BC5') {                                  // normal map: rebuild blue from red and green
        const p = t.rgba;
        for (let i = 0; i < p.length; i += 4) { const x = p[i] / 127.5 - 1, y = p[i + 1] / 127.5 - 1; p[i + 2] = Math.round((Math.sqrt(Math.max(0, 1 - x * x - y * y)) + 1) * 127.5); }
      }
    } catch (x) { t.reason = x instanceof Error ? x.message : String(x); }
  }
  return out;
}
