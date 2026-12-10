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
 * Unity IL2CPP games: global-metadata.dat (metadata versions 27 to 31, Unity 2020.2 and later).
 * It holds every assembly, namespace, class, method, parameter, field and property name of the game's C# code.
 * Types of fields and parameters are stored as indexes into a table inside the game program (GameAssembly);
 * here an index is named when it is a plain class of the game or of .NET, and shown as "type #n" otherwise.
 * Layout as published by Unity's il2cpp headers (il2cpp-metadata.h), checked against section sizes.
 */

import { readIl2CppBinary, type Il2CppBinary } from './il2cppBinary';

export type Il2CppMethod = { name: string; params: { name: string; type: string }[]; returns: string; static: boolean; visibility: string; address?: number };
export type Il2CppType = {
  namespace: string; name: string; fullName: string; assembly: string; kind: 'class' | 'struct' | 'enum' | 'interface';
  parent?: string; fields: { name: string; type: string; static: boolean }[]; methods: Il2CppMethod[]; properties: string[];
};
export type Il2CppMetadata = { version: number; assemblies: { name: string; types: number }[]; types: Il2CppType[]; counts: Record<string, number>;
  /** What the game program added: real type names and method addresses (absent when no program was given). */
  program?: { format: string; bits: number; machine: string; imageBase: number; types: number; methodsWithAddress: number; modules: { name: string; methods: number }[] }; programError?: string };

const SECTIONS = ['stringLiteral', 'stringLiteralData', 'string', 'events', 'properties', 'methods', 'parameterDefaultValues', 'fieldDefaultValues',
  'fieldAndParameterDefaultValueData', 'fieldMarshaledSizes', 'parameters', 'fields', 'genericParameters', 'genericParameterConstraints',
  'genericContainers', 'nestedTypes', 'interfaces', 'vtableMethods', 'interfaceOffsets', 'typeDefinitions', 'images', 'assemblies'] as const;
const VIS = ['compiler', 'private', 'private protected', 'internal', 'protected', 'protected internal', 'public'];
// System types every C# reader knows by their usual short names.
const SHORT: Record<string, string> = { 'System.Void': 'void', 'System.Boolean': 'bool', 'System.Int32': 'int', 'System.Single': 'float', 'System.String': 'string',
  'System.Object': 'object', 'System.Double': 'double', 'System.Int64': 'long', 'System.Byte': 'byte', 'System.UInt32': 'uint', 'System.Int16': 'short',
  'System.UInt16': 'ushort', 'System.UInt64': 'ulong', 'System.SByte': 'sbyte', 'System.Char': 'char' };

export function isIl2CppMetadata(b: Uint8Array): boolean {
  return b.length > 8 && new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true) === 0xfab11baf;
}

/** program: the game program (GameAssembly.dll), optional; with it types are named fully and methods get addresses. */
export function readIl2CppMetadata(b: Uint8Array, program?: Uint8Array): Il2CppMetadata {
  if (!isIl2CppMetadata(b)) throw new Error('Not IL2CPP metadata (global-metadata.dat starts with AF 1B B1 FA).');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = v.getInt32(4, true);
  if (version < 27 || version > 31) throw new Error(`IL2CPP metadata version ${version} is not read yet (read: 27 to 31, Unity 2020.2 and later).`);
  const sec = Object.fromEntries(SECTIONS.map((n, i) => [n, { off: v.getUint32(8 + i * 8, true), size: v.getUint32(12 + i * 8, true) }])) as Record<typeof SECTIONS[number], { off: number; size: number }>;
  const strings = sec.string;
  const dec = new TextDecoder();
  const str = (i: number) => { const s = strings.off + i; let e = s; while (e < b.length && b[e]) e++; return dec.decode(b.subarray(s, e)); };
  const methodSize = version >= 31 ? 36 : 32;
  const TYPE = 88, FIELD = 12, PARAM = 12, PROP = 20, IMAGE = 40;
  for (const [n, size] of [['typeDefinitions', TYPE], ['methods', methodSize], ['fields', FIELD], ['parameters', PARAM], ['properties', PROP], ['images', IMAGE]] as const) {
    if (sec[n].size % size) throw new Error(`IL2CPP metadata version ${version}: the ${n} table is not a whole number of ${size}-byte entries; this layout is not known.`);
  }
  const i32 = (o: number) => v.getInt32(o, true), u16 = (o: number) => v.getUint16(o, true);

  const typeCount = sec.typeDefinitions.size / TYPE;
  const raw = [...Array(typeCount)].map((_, t) => {
    const o = sec.typeDefinitions.off + t * TYPE;
    return { name: str(i32(o)), ns: str(i32(o + 4)), byval: i32(o + 8), declaring: i32(o + 12), parent: i32(o + 16), flags: i32(o + 28),
      fieldStart: i32(o + 32), methodStart: i32(o + 36), propertyStart: i32(o + 44),
      methodCount: u16(o + 64), propertyCount: u16(o + 66), fieldCount: u16(o + 68) };
  });
  // Type index -> name, for the game's own classes and .NET's (nested ones as Outer.Inner).
  const byIndex = new Map<number, number>();
  raw.forEach((t, i) => byIndex.set(t.byval, i));
  const full = (i: number, depth = 0): string => {
    const t = raw[i];
    const outer = t.declaring >= 0 && depth < 10 ? byIndex.get(t.declaring) : undefined;
    return outer !== undefined ? `${full(outer, depth + 1)}.${t.name}` : t.ns ? `${t.ns}.${t.name}` : t.name;
  };
  const fullNames = raw.map((_, i) => full(i));
  const shortName = (i: number) => { const f = fullNames[i]; return SHORT[f] ?? f; };
  let bin: Il2CppBinary | undefined, programError: string | undefined;
  if (program) {
    const gp = { off: v.getUint32(8 + 12 * 8, true), size: v.getUint32(12 + 12 * 8, true) };   // genericParameters: 16-byte entries
    try {
      bin = readIl2CppBinary(program, { typeCount, typeNameOf: (i) => (i >= 0 && i < typeCount ? shortName(i) : `class #${i}`),
        genericParamName: (i) => (i >= 0 && i * 16 < gp.size ? str(i32(gp.off + i * 16 + 4)) : 'T') });
    } catch (e) { programError = e instanceof Error ? e.message : String(e); }
  }
  const typeName = (idx: number) => { if (bin) return bin.typeName(idx); const i = byIndex.get(idx); return i === undefined ? `type #${idx}` : shortName(i); };

  const assemblies: Il2CppMetadata['assemblies'] = [];
  const asmOf = new Array<string>(typeCount).fill('');
  for (let k = 0; k < sec.images.size / IMAGE; k++) {
    const o = sec.images.off + k * IMAGE;
    const name = str(i32(o)), start = i32(o + 8), count = i32(o + 12);
    assemblies.push({ name, types: count });
    for (let t = start; t < start + count && t < typeCount; t++) asmOf[t] = name;
  }
  const types: Il2CppType[] = raw.map((t, i) => {
    const parentName = t.parent >= 0 ? typeName(t.parent) : undefined;
    const kind: Il2CppType['kind'] = (t.flags & 0x20) ? 'interface' : parentName === 'System.Enum' ? 'enum' : parentName === 'System.ValueType' ? 'struct' : 'class';
    const fields = [...Array(t.fieldCount)].map((_, k) => {
      const o = sec.fields.off + (t.fieldStart + k) * FIELD;
      return { name: str(i32(o)), type: typeName(i32(o + 4)), static: bin ? bin.fieldIsStatic(i32(o + 4)) : false };
    });
    const methods = [...Array(t.methodCount)].map((_, k) => {
      const o = sec.methods.off + (t.methodStart + k) * methodSize;
      const tail = o + methodSize - 8;                 // flags, iflags, slot, parameterCount
      const flags = u16(tail), pc = u16(tail + 6);
      const pStart = i32(o + (version >= 31 ? 16 : 12));
      const params = [...Array(pc)].map((_, p) => { const q = sec.parameters.off + (pStart + p) * PARAM; return { name: str(i32(q)), type: typeName(i32(q + 8)) }; });
      const token = i32(o + (version >= 31 ? 24 : 20));
      return { name: str(i32(o)), params, returns: typeName(i32(o + 8)), static: (flags & 0x10) !== 0, visibility: VIS[flags & 7], address: bin?.methodAddress(asmOf[i], token) };
    });
    const properties = [...Array(t.propertyCount)].map((_, k) => str(i32(sec.properties.off + (t.propertyStart + k) * PROP)));
    return { namespace: t.ns, name: t.name, fullName: fullNames[i], assembly: asmOf[i], kind, parent: parentName, fields, methods, properties };
  });
  const counts = { assemblies: assemblies.length, types: typeCount, methods: sec.methods.size / methodSize, fields: sec.fields.size / FIELD, properties: sec.properties.size / PROP };
  const programInfo = bin && { format: bin.format, bits: bin.bits, machine: bin.machine, imageBase: bin.imageBase, types: bin.typesCount, modules: bin.modules,
    methodsWithAddress: types.reduce((n, t) => n + t.methods.filter((m) => m.address).length, 0) };
  return { version, assemblies, types, counts, program: programInfo, programError };
}

/** A type as C#-like text (signatures only: the code itself is machine code in the game program). */
export function il2cppTypeText(t: Il2CppType): string {
  const lines = [`// ${t.assembly}`, `${t.namespace ? `namespace ${t.namespace}\n` : ''}${t.kind} ${t.name}${t.parent && !['object', 'System.ValueType', 'System.Enum'].includes(t.parent) ? ` : ${t.parent}` : ''}`, '{'];
  for (const f of t.fields) lines.push(`\t${f.static ? 'static ' : ''}${f.type} ${f.name};`);
  if (t.fields.length && (t.properties.length || t.methods.length)) lines.push('');
  for (const p of t.properties) lines.push(`\t// property ${p}`);
  if (t.properties.length && t.methods.length) lines.push('');
  for (const m of t.methods) lines.push(`\t${m.visibility} ${m.static ? 'static ' : ''}${m.returns} ${m.name}(${m.params.map((p) => `${p.type} ${p.name}`).join(', ')});${m.address ? ` // 0x${m.address.toString(16)}` : ''}`);
  lines.push('}');
  return lines.join('\n');
}
