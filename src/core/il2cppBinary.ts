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
 * The IL2CPP game program (GameAssembly.dll on Windows) next to global-metadata.dat: its type table and its method
 * address tables. With them every field and parameter type gets its real name (generics and arrays included) and
 * every method its address in the program, for the Code view.
 * Found the way the program itself uses them: the metadata registration holds two counts equal to the number of
 * classes (field offsets and type sizes); the code registration's modules carry each assembly's name.
 */

type Section = { va: number; vsize: number; off: number; size: number };
export type Il2CppBinary = {
  format: 'PE' | 'ELF';
  bits: 32 | 64;
  machine: string;
  imageBase: number;
  typeName: (typeIndex: number) => string;
  fieldIsStatic: (typeIndex: number) => boolean;
  methodAddress: (assembly: string, token: number) => number | undefined;
  typesCount: number;
  modules: { name: string; methods: number }[];
};

/** A program image: where each part of the file is loaded, pointer size, and the bytes as loaded (relocations applied). */
export type Image = { format: 'PE' | 'ELF'; bits: 32 | 64; machine: string; base: number; secs: Section[]; bytes: Uint8Array };

export function peImage(b: Uint8Array): Image | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 0x40 || v.getUint16(0, true) !== 0x5a4d) return null;
  const pe = v.getUint32(0x3c, true);
  if (pe + 24 > b.length || v.getUint32(pe, true) !== 0x4550) return null;
  const n = v.getUint16(pe + 6, true), opt = v.getUint16(pe + 20, true), magic = v.getUint16(pe + 24, true);
  if (magic !== 0x20b && magic !== 0x10b) return null;
  const bits = magic === 0x20b ? 64 : 32;
  const base = bits === 64 ? Number(v.getBigUint64(pe + 24 + 24, true)) : v.getUint32(pe + 24 + 28, true);
  const m = v.getUint16(pe + 4, true);
  const secs: Section[] = [];
  for (let i = 0; i < n; i++) {
    const o = pe + 24 + opt + i * 40;
    secs.push({ va: base + v.getUint32(o + 12, true), vsize: v.getUint32(o + 8, true), size: v.getUint32(o + 16, true), off: v.getUint32(o + 20, true) });
  }
  return { format: 'PE', bits, machine: { 0x8664: 'x86-64', 0x14c: 'x86', 0xaa64: 'ARM64', 0x1c4: 'ARM' }[m] ?? `machine ${m.toString(16)}`, base, secs, bytes: b };
}

/** ELF shared library (GameAssembly.so on Linux, libil2cpp.so on Android). Pointers in a position-independent library
 *  are filled in when it loads, so the RELA relocations are applied to a copy (REL and RELR keep their value in place). */
export function elfImage(b: Uint8Array): Image | null {
  if (b.length < 64 || b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46 || b[5] !== 1) return null;
  const bits = b[4] === 2 ? 64 : 32;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const P = (o: number) => (bits === 64 ? Number(v.getBigUint64(o, true)) : v.getUint32(o, true));
  const m = v.getUint16(18, true);
  const phoff = P(bits === 64 ? 32 : 28), phentsize = v.getUint16(bits === 64 ? 54 : 42, true), phnum = v.getUint16(bits === 64 ? 56 : 44, true);
  const secs: Section[] = [];
  let dyn: Section | undefined;
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize, type = v.getUint32(o, true);
    const sec = bits === 64
      ? { off: P(o + 8), va: P(o + 16), size: P(o + 32), vsize: P(o + 40) }
      : { off: P(o + 4), va: P(o + 8), size: P(o + 16), vsize: P(o + 20) };
    if (type === 1) secs.push(sec);
    if (type === 2) dyn = sec;
  }
  const off = (va: number) => { for (const s of secs) if (va >= s.va && va < s.va + s.size) return s.off + va - s.va; return undefined; };
  const bytes = b.slice();
  const w = new DataView(bytes.buffer);
  if (dyn) {
    const tags = new Map<number, number>();
    const es = bits === 64 ? 16 : 8;
    for (let o = dyn.off; o + es <= dyn.off + dyn.size; o += es) { const t = P(o); if (t === 0) break; if (!tags.has(t)) tags.set(t, P(o + es / 2)); }
    const symAt = (i: number) => { const st = off(tags.get(6) ?? -1); if (st === undefined) return 0; return bits === 64 ? Number(v.getBigUint64(st + i * 24 + 8, true)) : v.getUint32(st + i * 16 + 4, true); };
    const put = (va: number, x: number) => { const o = off(va); if (o === undefined) return; if (bits === 64) w.setBigUint64(o, BigInt.asUintN(64, BigInt(x)), true); else w.setUint32(o, x >>> 0, true); };
    const get = (va: number) => { const o = off(va); return o === undefined ? 0 : bits === 64 ? Number(w.getBigUint64(o, true)) : w.getUint32(o, true); };
    // RELATIVE, absolute and GOT relocations for x86-64, ARM64, x86, ARM.
    const RELATIVE = new Set([8, 1027, 23]), ABS = new Set([1, 6, 257, 1025, 2, 21, 1, 6]);
    for (const [tab, size, entry, rela] of [[7, 8, 9, true], [17, 18, 19, false], [23, 2, 20, 'plt']] as const) {
      const at = off(tags.get(tab) ?? -1); if (at === undefined) continue;
      const len = tags.get(size) ?? 0;
      const isRela = rela === 'plt' ? tags.get(20) === 7 : rela;
      const ent = isRela ? (bits === 64 ? 24 : 12) : (bits === 64 ? 16 : 8);
      void entry;
      for (let o = at; o + ent <= at + len; o += ent) {
        const where = P(o), info = P(o + ent / (isRela ? 3 : 2));
        const type = bits === 64 ? info % 2 ** 32 : info & 0xff, sym = bits === 64 ? Math.floor(info / 2 ** 32) : info >>> 8;
        const addend = isRela ? (bits === 64 ? Number(v.getBigInt64(o + 16, true)) : v.getInt32(o + 8, true)) : get(where);
        if (RELATIVE.has(type)) { if (isRela) put(where, addend); }
        else if (ABS.has(type) && sym) put(where, symAt(sym) + (isRela ? addend : 0));
      }
    }
  }
  return { format: 'ELF', bits, machine: { 62: 'x86-64', 183: 'ARM64', 3: 'x86', 40: 'ARM' }[m] ?? `machine ${m}`, base: 0, secs, bytes };
}

/** Reads the type and method tables. metadataTypeCount is the number of classes in global-metadata.dat. */
export function readIl2CppBinary(file: Uint8Array, meta: {
  typeCount: number; typeNameOf: (typeDefIndex: number) => string; genericParamName: (index: number) => string;
}): Il2CppBinary {
  const img = peImage(file) ?? elfImage(file);
  if (!img) throw new Error('Not a Windows program or Linux/Android library, so the IL2CPP tables cannot be read from it.');
  const b = img.bytes, p = img.bits / 8, pair = 2 * p;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const off = (va: number): number | undefined => {
    for (const s of img.secs) if (va >= s.va && va < s.va + Math.max(s.vsize, s.size)) return va - s.va < s.size ? s.off + va - s.va : undefined;
    return undefined;
  };
  const u64 = p === 8 ? (o: number) => Number(v.getBigUint64(o, true)) : (o: number) => v.getUint32(o, true);   // a pointer-sized value
  const dataSecs = img.secs.filter((s) => s.size > 0);

  // Metadata registration: [..., typesCount, types, methodSpecsCount, methodSpecs, N, fieldOffsets, N, typeDefinitionsSizes]
  let reg = -1;
  for (const s of dataSecs) {
    for (let o = s.off; o + 2 * pair <= s.off + s.size && reg < 0; o += p) {
      if (u64(o) === meta.typeCount && u64(o + pair) === meta.typeCount && off(u64(o + p)) !== undefined && off(u64(o + pair + p)) !== undefined && o >= 5 * pair) reg = o - 5 * pair;
    }
    if (reg >= 0) break;
  }
  if (reg < 0) throw new Error('The IL2CPP type table was not found in this program (it may be packed or protected).');
  const typesCount = u64(reg + 3 * pair), typesVa = u64(reg + 3 * pair + p);
  const typesOff = off(typesVa);
  if (typesOff === undefined || typesCount <= 0 || typesCount > 1_000_000) throw new Error('The IL2CPP type table does not look right.');

  const PRIM: Record<number, string> = { 1: 'void', 2: 'bool', 3: 'char', 4: 'sbyte', 5: 'byte', 6: 'short', 7: 'ushort', 8: 'int', 9: 'uint', 10: 'long', 11: 'ulong',
    12: 'float', 13: 'double', 14: 'string', 22: 'System.TypedReference', 24: 'IntPtr', 25: 'UIntPtr', 28: 'object' };
  const typeAt = (va: number, depth = 0): string => {
    const o = off(va);
    if (o === undefined || depth > 8) return '?';
    const data = u64(o), bits = v.getUint32(o + p, true);
    const kind = (bits >>> 16) & 0xff, byref = (bits >>> 30) & 1;
    let s: string;
    if (PRIM[kind]) s = PRIM[kind];
    else if (kind === 0x11 || kind === 0x12) s = meta.typeNameOf(data);                 // value type / class: a class index
    else if (kind === 0x1d) s = `${typeAt(data, depth + 1)}[]`;                           // one-dimensional array
    else if (kind === 0x14) { const a = off(data); s = a === undefined ? '?[,]' : `${typeAt(u64(a), depth + 1)}[${','.repeat(Math.max(0, v.getUint8(a + p) - 1))}]`; }
    else if (kind === 0x0f) s = `${typeAt(data, depth + 1)}*`;
    else if (kind === 0x13 || kind === 0x1e) s = meta.genericParamName(data);           // T, TKey…
    else if (kind === 0x15) {                                                              // List<T> and other generic types
      const g = off(data);
      if (g === undefined) s = '?<>';
      else {
        const base = typeAt(u64(g), depth + 1).replace(/`\d+$/, '');
        const inst = off(u64(g + p));
        const argc = inst === undefined ? 0 : u64(inst), argv = inst === undefined ? undefined : off(u64(inst + p));
        const args = argv === undefined || argc > 32 ? [] : [...Array(argc)].map((_, i) => typeAt(u64(argv + i * p), depth + 1));
        s = `${base}<${args.join(', ')}>`;
      }
    } else s = `?${kind}`;
    return byref ? `ref ${s}` : s;
  };
  const typeVa = (i: number) => (i >= 0 && i < typesCount ? u64(typesOff + i * p) : 0);
  const cache = new Map<number, string>();
  const typeName = (i: number) => { let s = cache.get(i); if (s === undefined) { s = typeVa(i) ? typeAt(typeVa(i)) : `type #${i}`; cache.set(i, s); } return s; };
  const fieldIsStatic = (i: number) => { const o = off(typeVa(i)); return o !== undefined && (v.getUint32(o + p, true) & 0x10) !== 0; };

  // Code registration modules: { moduleName*, methodPointerCount, methodPointers*, ... }, found by their names.
  const modules = new Map<string, { count: number; table: number }>();
  const names = new Map<number, string>();          // VA of a "Name.dll" string -> name
  const dec = new TextDecoder();
  for (const s of dataSecs) {
    const area = b.subarray(s.off, s.off + s.size);
    for (let i = area.indexOf(0x2e); i >= 0; i = area.indexOf(0x2e, i + 1)) {   // find ".dll\0"
      if (area[i + 1] !== 0x64 || area[i + 2] !== 0x6c || area[i + 3] !== 0x6c || area[i + 4] !== 0) continue;
      let st = i; while (st > 0 && area[st - 1] >= 0x20 && area[st - 1] < 0x7f && i - st < 200) st--;
      if (st < i) names.set(s.va + st, dec.decode(area.subarray(st, i + 4)));
    }
  }
  for (const s of dataSecs) {
    for (let o = s.off; o + 3 * p <= s.off + s.size; o += p) {
      const name = names.get(u64(o));
      if (!name || modules.has(name)) continue;
      const count = p === 8 ? u64(o + p) : v.getUint32(o + p, true), table = off(u64(o + 2 * p));
      if (count > 0 && count < 1_000_000 && table !== undefined) modules.set(name, { count, table });
    }
  }
  const methodAddress = (assembly: string, token: number) => {
    const m = modules.get(assembly), row = (token & 0xffffff) - 1;
    if (!m || row < 0 || row >= m.count) return undefined;
    const a = u64(m.table + row * p);
    return a || undefined;                         // 0: no code (abstract, or generic without a shared body)
  };
  return { format: img.format, bits: img.bits, machine: img.machine, imageBase: img.base, typeName, fieldIsStatic, methodAddress, typesCount, modules: [...modules].map(([name, m]) => ({ name, methods: m.count })) };
}
