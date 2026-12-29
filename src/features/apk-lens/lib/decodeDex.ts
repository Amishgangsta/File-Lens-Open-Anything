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
import type { DexCallSite, DexClass, DexFileSummary, DexMethod } from '../types/apkTypes';
import { INVOKE_KINDS, readCodeItemInsns, scanInstructions } from './dalvikInsn';

const DEX_MAGIC = 'dex\n';
const ENDIAN_CONSTANT = 0x12345678;
const NO_INDEX = 0xffffffff;
const MAX_LIKELY_STRINGS = 20_000;
const MAX_API_KEYS = 20_000;
const MAX_SITES_PER_API = 20;

function hasBytes(view: DataView, offset: number, length: number): boolean {
  return offset >= 0 && length >= 0 && offset + length <= view.byteLength;
}

function readU16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function readUleb128(view: DataView, offset: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (shift < 35) {
    if (!hasBytes(view, pos, 1)) return null;
    const byte = view.getUint8(pos++);
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: result >>> 0, next: pos };
    shift += 7;
  }
  return null;
}

// Safe alternative to String.fromCharCode(...large_array) which throws RangeError
// when the array exceeds V8's function argument limit (~65K).
function charCodesToString(chars: number[]): string {
  const CHUNK = 8192;
  let result = '';
  for (let i = 0; i < chars.length; i += CHUNK) {
    result += String.fromCharCode(...chars.slice(i, i + CHUNK));
  }
  return result;
}

function readMutf8(view: DataView, dataOff: number): string | null {
  // string_data_item: utf16_size (uleb128) then MUTF-8 bytes then null terminator
  const len = readUleb128(view, dataOff);
  if (!len) return null;
  let pos = len.next;
  const chars: number[] = [];
  while (hasBytes(view, pos, 1)) {
    const b = view.getUint8(pos);
    if (b === 0) break;
    if (b < 0x80) {
      chars.push(b);
      pos += 1;
    } else if ((b & 0xe0) === 0xc0) {
      if (!hasBytes(view, pos + 1, 1)) break;
      chars.push(((b & 0x1f) << 6) | (view.getUint8(pos + 1) & 0x3f));
      pos += 2;
    } else if ((b & 0xf0) === 0xe0) {
      if (!hasBytes(view, pos + 2, 1)) break;
      chars.push(((b & 0x0f) << 12) | ((view.getUint8(pos + 1) & 0x3f) << 6) | (view.getUint8(pos + 2) & 0x3f));
      pos += 3;
    } else {
      pos += 1;
    }
  }
  return charCodesToString(chars);
}

function parseDescriptor(descriptor: string): string {
  if (!descriptor) return '?';
  let dims = 0;
  let i = 0;
  while (descriptor[i] === '[') { dims++; i++; }
  const ch = descriptor[i];
  let base: string;
  if (ch === 'V') base = 'void';
  else if (ch === 'Z') base = 'boolean';
  else if (ch === 'B') base = 'byte';
  else if (ch === 'S') base = 'short';
  else if (ch === 'C') base = 'char';
  else if (ch === 'I') base = 'int';
  else if (ch === 'J') base = 'long';
  else if (ch === 'F') base = 'float';
  else if (ch === 'D') base = 'double';
  else if (ch === 'L') {
    const end = descriptor.indexOf(';', i);
    base = (end >= 0 ? descriptor.slice(i + 1, end) : descriptor.slice(i + 1)).replace(/\//g, '.');
  } else {
    base = descriptor.slice(i) || '?';
  }
  return base + '[]'.repeat(dims);
}

function flagsLabel(flags: number, kind: 'class' | 'method'): string {
  const f: string[] = [];
  if (flags & 0x0001) f.push('public');
  if (flags & 0x0002) f.push('private');
  if (flags & 0x0004) f.push('protected');
  if (flags & 0x0008) f.push('static');
  if (flags & 0x0010) f.push('final');
  if (kind === 'class') {
    if (flags & 0x0200) f.push('interface');
    if (flags & 0x0400) f.push('abstract');
    if (flags & 0x2000) f.push('@interface');
    if (flags & 0x4000) f.push('enum');
    if (flags & 0x1000) f.push('synthetic');
  } else {
    if (flags & 0x0100) f.push('native');
    if (flags & 0x0400) f.push('abstract');
    if (flags & 0x10000) f.push('constructor');
    if (flags & 0x1000) f.push('synthetic');
  }
  return f.join(' ');
}

function isLikelyLiteral(s: string): boolean {
  if (s.length < 2) return false;
  // Type descriptors: L...;  or primitive codes
  if (/^(\[*([VZBSCIJFD]|L[^;]+;))$/.test(s)) return false;
  // Pure Java identifiers (method/field/class simple names)
  if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(s)) return false;
  // Shorty descriptors
  if (/^[VZBSCIJFD]+$/.test(s)) return false;
  return true;
}

/** The DEX string, type, proto, field and method tables (shared by the decoder and the Smali view). */
export function readDexTables(view: DataView, h: { stringIdsSize: number; stringIdsOff: number; typeIdsSize: number; typeIdsOff: number; protoIdsSize: number; protoIdsOff: number; fieldIdsSize: number; fieldIdsOff: number; methodIdsSize: number; methodIdsOff: number }) {
  const { stringIdsSize, stringIdsOff, typeIdsSize, typeIdsOff, protoIdsSize, protoIdsOff, fieldIdsSize, fieldIdsOff, methodIdsSize, methodIdsOff } = h;
  // String pool
  const strings: string[] = [];
  for (let i = 0; i < stringIdsSize; i++) {
    const idOff = stringIdsOff + i * 4;
    if (!hasBytes(view, idOff, 4)) { strings.push(''); continue; }
    strings.push(readMutf8(view, readU32(view, idOff)) ?? '');
  }

  // Type descriptors
  const types: string[] = [];
  for (let i = 0; i < typeIdsSize; i++) {
    const idOff = typeIdsOff + i * 4;
    types.push(hasBytes(view, idOff, 4) ? (strings[readU32(view, idOff)] ?? '?') : '?');
  }

  // Proto pool: shorty(u32), returnType(u32), parametersOff(u32)
  type ProtoData = { returnTypeIdx: number; parametersOff: number };
  const protos: ProtoData[] = [];
  for (let i = 0; i < protoIdsSize; i++) {
    const off = protoIdsOff + i * 12;
    protos.push(hasBytes(view, off, 12)
      ? { returnTypeIdx: readU32(view, off + 4), parametersOff: readU32(view, off + 8) }
      : { returnTypeIdx: 0, parametersOff: 0 });
  }

  // Field ID pool: classIdx(u16), typeIdx(u16), nameIdx(u32)
  type FieldId = { classIdx: number; typeIdx: number; nameIdx: number };
  const fieldIds: FieldId[] = [];
  for (let i = 0; i < fieldIdsSize; i++) {
    const off = fieldIdsOff + i * 8;
    fieldIds.push(hasBytes(view, off, 8)
      ? { classIdx: readU16(view, off), typeIdx: readU16(view, off + 2), nameIdx: readU32(view, off + 4) }
      : { classIdx: 0, typeIdx: 0, nameIdx: 0 });
  }

  // Method ID pool: classIdx(u16), protoIdx(u16), nameIdx(u32)
  type MethodId = { classIdx: number; protoIdx: number; nameIdx: number };
  const methodIds: MethodId[] = [];
  for (let i = 0; i < methodIdsSize; i++) {
    const off = methodIdsOff + i * 8;
    methodIds.push(hasBytes(view, off, 8)
      ? { classIdx: readU16(view, off), protoIdx: readU16(view, off + 2), nameIdx: readU32(view, off + 4) }
      : { classIdx: 0, protoIdx: 0, nameIdx: 0 });
  }

  return { strings, types, protos, fieldIds, methodIds };
}

/** Header offsets of the tables, read from a whole DEX file. */
export function readDexHeaderTables(view: DataView) {
  return readDexTables(view, { stringIdsSize: readU32(view, 56), stringIdsOff: readU32(view, 60), typeIdsSize: readU32(view, 64), typeIdsOff: readU32(view, 68), protoIdsSize: readU32(view, 72), protoIdsOff: readU32(view, 76), fieldIdsSize: readU32(view, 80), fieldIdsOff: readU32(view, 84), methodIdsSize: readU32(view, 88), methodIdsOff: readU32(view, 92) });
}

export function decodeDex(buffer: ArrayBuffer, fileName: string): DexFileSummary {
  const warnings: string[] = [];

  function empty(status: 'failed' | 'unsupported', error: string): DexFileSummary {
    return { status, error, warnings, fileName, version: '', fileSize: buffer.byteLength, stringCount: 0, typeCount: 0, methodCount: 0, classCount: 0, classes: [], likelyStrings: [], referencedTypes: [], stringRefs: {}, typeRefs: {}, apiCalls: {}, apiCallCounts: {}, codeScan: { methodsWithCode: 0, methodsScanned: 0, incomplete: 0 } };
  }

  try {
    if (buffer.byteLength < 112) return empty('failed', 'File too small for a DEX header.');

    const view = new DataView(buffer);
    const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
    if (magic !== DEX_MAGIC) return empty('unsupported', `Not a DEX file (magic: ${JSON.stringify(magic)}).`);

    const version = String.fromCharCode(...new Uint8Array(buffer, 4, 3));
    const endianTag = readU32(view, 40);
    if (endianTag !== ENDIAN_CONSTANT) return empty('failed', `Unsupported endian tag: 0x${endianTag.toString(16)}.`);

    const fileSize = readU32(view, 32);
    const stringIdsSize = readU32(view, 56);
    const stringIdsOff = readU32(view, 60);
    const typeIdsSize = readU32(view, 64);
    const typeIdsOff = readU32(view, 68);
    const protoIdsSize = readU32(view, 72);
    const protoIdsOff = readU32(view, 76);
    const fieldIdsSize = readU32(view, 80);
    const fieldIdsOff = readU32(view, 84);
    const methodIdsSize = readU32(view, 88);
    const methodIdsOff = readU32(view, 92);
    const classDefsSize = readU32(view, 96);
    const classDefsOff = readU32(view, 100);

    const { strings, types, protos, methodIds } = readDexTables(view, { stringIdsSize, stringIdsOff, typeIdsSize, typeIdsOff, protoIdsSize, protoIdsOff, fieldIdsSize, fieldIdsOff, methodIdsSize, methodIdsOff });

    function getParameters(parametersOff: number): string[] {
      if (parametersOff === 0 || !hasBytes(view, parametersOff, 4)) return [];
      const count = readU32(view, parametersOff);
      const params: string[] = [];
      for (let i = 0; i < count; i++) {
        const off = parametersOff + 4 + i * 2;
        if (!hasBytes(view, off, 2)) break;
        params.push(parseDescriptor(types[readU16(view, off)] ?? '?'));
      }
      return params;
    }

    function decodeMethod(methodIdx: number, accessFlags: number, codeItemOff: number): DexMethod {
      const mid = methodIds[methodIdx];
      const name = (mid ? strings[mid.nameIdx] : undefined) ?? `method${methodIdx}`;
      const proto = mid ? protos[mid.protoIdx] : undefined;
      const returnType = proto ? parseDescriptor(types[proto.returnTypeIdx] ?? '?') : '?';
      const parameters = proto ? getParameters(proto.parametersOff) : [];
      return {
        name,
        accessFlags,
        accessFlagsLabel: flagsLabel(accessFlags, 'method'),
        returnType,
        parameters,
        signature: `${name}(${parameters.join(', ')})`,
        smali: undefined,
        codeOffset: codeItemOff,
      };
    }

    // Class definitions (32 bytes each). Every class is decoded.
    const decodedClassCount = classDefsSize;
    const classes: DexClass[] = [];
    for (let i = 0; i < decodedClassCount; i++) {
      const defOff = classDefsOff + i * 32;
      if (!hasBytes(view, defOff, 32)) { warnings.push(`Class def ${i} out of bounds.`); break; }

      const classTypeIdx = readU32(view, defOff);
      const accessFlags = readU32(view, defOff + 4);
      const superclassIdx = readU32(view, defOff + 8);
      const interfacesOff = readU32(view, defOff + 12);
      const sourceFileIdx = readU32(view, defOff + 16);
      // class_def_item: ..., annotations_off(+20), class_data_off(+24), static_values_off(+28)
      const classDataOff = readU32(view, defOff + 24);

      const descriptor = types[classTypeIdx] ?? '?';
      const name = parseDescriptor(descriptor);

      const superDescriptor = superclassIdx !== NO_INDEX ? types[superclassIdx] : undefined;
      const superclass = superDescriptor ? parseDescriptor(superDescriptor) : undefined;
      const sourceFile = sourceFileIdx !== NO_INDEX ? strings[sourceFileIdx] : undefined;

      const interfaces: string[] = [];
      if (interfacesOff !== 0 && hasBytes(view, interfacesOff, 4)) {
        const count = readU32(view, interfacesOff);
        for (let j = 0; j < count; j++) {
          const off = interfacesOff + 4 + j * 2;
          if (!hasBytes(view, off, 2)) break;
          interfaces.push(parseDescriptor(types[readU16(view, off)] ?? '?'));
        }
      }

      const directMethods: DexMethod[] = [];
      const virtualMethods: DexMethod[] = [];

      if (classDataOff !== 0) {
        let pos = classDataOff;

        const sfs = readUleb128(view, pos); if (!sfs) continue; pos = sfs.next;
        const ifs = readUleb128(view, pos); if (!ifs) continue; pos = ifs.next;
        const dms = readUleb128(view, pos); if (!dms) continue; pos = dms.next;
        const vms = readUleb128(view, pos); if (!vms) continue; pos = vms.next;

        // Skip static fields
        for (let j = 0; j < sfs.value; j++) {
          const a = readUleb128(view, pos); if (!a) break; pos = a.next;
          const b = readUleb128(view, pos); if (!b) break; pos = b.next;
        }
        // Skip instance fields
        for (let j = 0; j < ifs.value; j++) {
          const a = readUleb128(view, pos); if (!a) break; pos = a.next;
          const b = readUleb128(view, pos); if (!b) break; pos = b.next;
        }

        let mIdx = 0;
        for (let j = 0; j < dms.value; j++) {
          const diff = readUleb128(view, pos); if (!diff) break; pos = diff.next;
          mIdx += diff.value;
          const flags = readUleb128(view, pos); if (!flags) break; pos = flags.next;
          const codeOff = readUleb128(view, pos); if (!codeOff) break; pos = codeOff.next;
          directMethods.push(decodeMethod(mIdx, flags.value, codeOff.value));
        }

        mIdx = 0;
        for (let j = 0; j < vms.value; j++) {
          const diff = readUleb128(view, pos); if (!diff) break; pos = diff.next;
          mIdx += diff.value;
          const flags = readUleb128(view, pos); if (!flags) break; pos = flags.next;
          const codeOff = readUleb128(view, pos); if (!codeOff) break; pos = codeOff.next;
          virtualMethods.push(decodeMethod(mIdx, flags.value, codeOff.value));
        }
      }

      classes.push({ name, descriptor, accessFlags, accessFlagsLabel: flagsLabel(accessFlags, 'class'), superclass, sourceFile, interfaces, directMethods, virtualMethods });
    }

    const likelyStrings = strings.filter(isLikelyLiteral).slice(0, MAX_LIKELY_STRINGS);

    // ── Cross-reference index ─────────────────────────────────────────────────
    // typeRefs: for each class, record which other types it references via
    // superclass, implemented interfaces, and (indirectly) the method-id pool.
    // Cap: 200 unique types, 20 referencing classes each.
    const MAX_TYPE_REFS = 200;
    const MAX_STRING_REFS = 500;
    const MAX_REFS_PER_KEY = 20;

    const typeRefsMap: Record<string, string[]> = {};

    function addTypeRef(typeDescriptor: string, fromClass: string): void {
      if (!typeDescriptor || typeDescriptor === '?') return;
      if (Object.keys(typeRefsMap).length >= MAX_TYPE_REFS && !(typeDescriptor in typeRefsMap)) return;
      const list = typeRefsMap[typeDescriptor] ?? (typeRefsMap[typeDescriptor] = []);
      if (list.length < MAX_REFS_PER_KEY && !list.includes(fromClass)) list.push(fromClass);
    }

    for (const cls of classes) {
      if (cls.superclass) addTypeRef(cls.descriptor.startsWith('L') ? `L${cls.superclass.replace(/\./g, '/')};` : cls.superclass, cls.name);
      for (const iface of cls.interfaces) addTypeRef(`L${iface.replace(/\./g, '/')};`, cls.name);
    }

    // stringRefs and apiCalls come from one linear scan of every method's code, stepping
    // by each instruction's real width (see dalvikInsn.ts).
    // stringRefs cap: 500 unique strings, 20 classes each.
    const stringRefsMap: Record<string, string[]> = {};

    function addStringRef(str: string, fromClass: string): void {
      if (!str || !isLikelyLiteral(str)) return;
      if (Object.keys(stringRefsMap).length >= MAX_STRING_REFS && !(str in stringRefsMap)) return;
      const list = stringRefsMap[str] ?? (stringRefsMap[str] = []);
      if (list.length < MAX_REFS_PER_KEY && !list.includes(fromClass)) list.push(fromClass);
    }

    const definedDescriptors = new Set(classes.map((c) => c.descriptor));
    const apiCalls: Record<string, DexCallSite[]> = {};
    const apiCallCounts: Record<string, number> = {};
    let apiKeyCount = 0;

    function methodTarget(idx: number): { key: string; full: string; classDescriptor: string } | null {
      const mid = methodIds[idx];
      if (!mid) return null;
      const classDescriptor = types[mid.classIdx] ?? '?';
      const name = strings[mid.nameIdx] ?? '?';
      const proto = protos[mid.protoIdx];
      let protoText = '';
      if (proto) {
        const params: string[] = [];
        if (proto.parametersOff !== 0 && hasBytes(view, proto.parametersOff, 4)) {
          const count = readU32(view, proto.parametersOff);
          for (let i = 0; i < count; i++) {
            const off = proto.parametersOff + 4 + i * 2;
            if (!hasBytes(view, off, 2)) break;
            params.push(types[readU16(view, off)] ?? '?');
          }
        }
        protoText = `(${params.join('')})${types[proto.returnTypeIdx] ?? '?'}`;
      }
      return { key: `${classDescriptor}->${name}`, full: `${classDescriptor}->${name}${protoText}`, classDescriptor };
    }

    let methodsWithCode = 0;
    let methodsScanned = 0;
    let incomplete = 0;
    for (const cls of classes) {
      for (const m of [...cls.directMethods, ...cls.virtualMethods]) {
        const codeOff = m.codeOffset ?? 0;
        if (codeOff === 0) continue;
        methodsWithCode++;
        const insns = readCodeItemInsns(view, codeOff);
        if (!insns) { incomplete++; continue; }
        const scan = scanInstructions(insns);
        methodsScanned++;
        if (!scan.complete) incomplete++;
        for (const cs of scan.constStrings) {
          const str = strings[cs.index];
          if (str !== undefined) addStringRef(str, cls.name);
        }
        for (const inv of scan.invokes) {
          const t = methodTarget(inv.index);
          if (!t || definedDescriptors.has(t.classDescriptor)) continue;
          if (!(t.key in apiCallCounts)) {
            if (apiKeyCount >= MAX_API_KEYS) continue;
            apiKeyCount++;
            apiCallCounts[t.key] = 0;
            apiCalls[t.key] = [];
          }
          apiCallCounts[t.key]++;
          const sites = apiCalls[t.key];
          if (sites.length < MAX_SITES_PER_API) {
            sites.push({
              callerClass: cls.name,
              callerMethod: m.signature,
              target: t.full,
              instruction: INVOKE_KINDS[inv.opcode] ?? 'invoke',
              pc: inv.pc,
              dexOffset: codeOff + 16 + inv.pc * 2,
            });
          }
        }
      }
    }
    if (incomplete > 0) {
      warnings.push(`${incomplete} of ${methodsWithCode} methods with code could not be fully scanned for calls and strings (truncated or malformed code).`);
    }

    return { status: 'decoded', warnings, fileName, version, fileSize, stringCount: stringIdsSize, typeCount: typeIdsSize, methodCount: methodIdsSize, classCount: classDefsSize, classes, likelyStrings, referencedTypes: types, stringRefs: stringRefsMap, typeRefs: typeRefsMap, apiCalls, apiCallCounts, codeScan: { methodsWithCode, methodsScanned, incomplete } };
  } catch (error) {
    return empty('failed', error instanceof Error ? error.message : 'Unknown error decoding DEX.');
  }
}
