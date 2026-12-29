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
import { describe, expect, it } from 'vitest';
import { decodeDex } from '../lib/decodeDex';

// ---- minimal DEX binary builder ----

function uleb(v: number): number[] {
  const out: number[] = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function mutf8DataItem(s: string): number[] {
  // string_data_item: utf16_size (uleb128) + MUTF-8 bytes + null terminator
  const bytes = Array.from(s).map((c) => c.charCodeAt(0));
  return [...uleb(s.length), ...bytes, 0];
}

function buildDex(options: {
  strings?: string[];
  types?: number[];       // indices into strings[]
  protoReturnTypes?: number[];  // index into types[]
  methodNames?: number[]; // string idx for each method name
  methodClassIdx?: number[]; // type idx of each method's class (default 0)
  classDefs?: Array<{
    classTypeIdx: number;
    superclassIdx?: number;
    accessFlags?: number;
    /** code: the method's instructions as 16-bit code units; omitted = abstract/native. */
    directMethods?: Array<{ methodIdx: number; flags: number; code?: number[] }>;
  }>;
}): ArrayBuffer {
  const {
    strings = [],
    types = [],
    protoReturnTypes = [],
    methodNames = [],
    methodClassIdx = [],
    classDefs = [],
  } = options;

  // 1. Build string data items and string ID offsets
  // Header is 112 bytes; we'll lay things out after the header.
  const headerSize = 112;

  // string_ids section: 4 bytes per string, points to string_data_item
  const stringIdsSize = strings.length;
  const stringIdsOff = headerSize;

  // type_ids section: 4 bytes per type
  const typeIdsSize = types.length;
  const typeIdsOff = stringIdsOff + stringIdsSize * 4;

  // proto_ids section: 12 bytes each (shortyIdx u32, returnTypeIdx u32, parametersOff u32)
  const protoIdsSize = protoReturnTypes.length;
  const protoIdsOff = typeIdsOff + typeIdsSize * 4;

  // method_ids section: 8 bytes each (classIdx u16, protoIdx u16, nameIdx u32)
  const methodIdsSize = methodNames.length;
  const methodIdsOff = protoIdsOff + protoIdsSize * 12;

  // class_defs section: 32 bytes each
  const classDefsSize = classDefs.length;
  const classDefsOff = methodIdsOff + methodIdsSize * 8;

  // string data items
  const stringDataItems: number[][] = strings.map((s) => mutf8DataItem(s));
  const stringDataBaseOff = classDefsOff + classDefsSize * 32;

  // class_data_items after class defs
  // We need to know where class data items are placed
  let classDataOff = stringDataBaseOff;
  for (const d of stringDataItems) classDataOff += d.length;
  // align to 4 (not strictly required but nice)
  while (classDataOff % 4 !== 0) classDataOff++;

  // code_items go before class data so their offsets are known when class data is written.
  // code_item: registers(u16) ins(u16) outs(u16) tries(u16) debug_info_off(u32) insns_size(u32) insns
  const codeItems: Array<{ offset: number; insns: number[] }> = [];
  const codeOffsets = new Map<string, number>();
  let codeCursor = classDataOff;
  classDefs.forEach((def, ci) => {
    (def.directMethods ?? []).forEach((m, mi) => {
      if (!m.code) return;
      while (codeCursor % 4 !== 0) codeCursor++;
      codeOffsets.set(`${ci}:${mi}`, codeCursor);
      codeItems.push({ offset: codeCursor, insns: m.code });
      codeCursor += 16 + m.code.length * 2;
    });
  });

  // Build class data items
  type ClassDataItem = { offset: number; bytes: number[] };
  const classDataItems: ClassDataItem[] = [];
  let cdCursor = codeCursor;
  for (const [ci, def] of classDefs.entries()) {
    if (!def.directMethods || def.directMethods.length === 0) {
      classDataItems.push({ offset: 0, bytes: [] });
      continue;
    }
    const dm = def.directMethods;
    const bytes: number[] = [
      ...uleb(0), // static fields count
      ...uleb(0), // instance fields count
      ...uleb(dm.length), // direct methods count
      ...uleb(0), // virtual methods count
    ];
    let prevIdx = 0;
    dm.forEach((m, mi) => {
      bytes.push(...uleb(m.methodIdx - prevIdx));
      prevIdx = m.methodIdx;
      bytes.push(...uleb(m.flags));
      bytes.push(...uleb(codeOffsets.get(`${ci}:${mi}`) ?? 0)); // 0 = abstract/native
    });
    classDataItems.push({ offset: cdCursor, bytes });
    cdCursor += bytes.length;
  }

  // Total file size
  const fileSize = cdCursor;

  // Build the binary
  const buf = new Uint8Array(fileSize);
  const view = new DataView(buf.buffer);

  // Header: magic "dex\n035\0"
  const magic = [100, 101, 120, 10, 48, 51, 53, 0]; // dex\n035\0
  magic.forEach((b, i) => buf[i] = b);

  // checksum at 8 (4 bytes), signature at 12 (20 bytes) — leave zeroed
  // file_size at 32
  view.setUint32(32, fileSize, true);
  // header_size at 36
  view.setUint32(36, headerSize, true);
  // endian_tag at 40
  view.setUint32(40, 0x12345678, true);
  // link_size 44, link_off 48, map_off 52 — leave 0
  // string_ids_size 56, string_ids_off 60
  view.setUint32(56, stringIdsSize, true);
  view.setUint32(60, stringIdsOff, true);
  // type_ids_size 64, type_ids_off 68
  view.setUint32(64, typeIdsSize, true);
  view.setUint32(68, typeIdsOff, true);
  // proto_ids_size 72, proto_ids_off 76
  view.setUint32(72, protoIdsSize, true);
  view.setUint32(76, protoIdsOff, true);
  // field_ids_size 80, field_ids_off 84 — leave 0
  // method_ids_size 88, method_ids_off 92
  view.setUint32(88, methodIdsSize, true);
  view.setUint32(92, methodIdsOff, true);
  // class_defs_size 96, class_defs_off 100
  view.setUint32(96, classDefsSize, true);
  view.setUint32(100, classDefsOff, true);

  // String data items and string IDs
  let sdOff = stringDataBaseOff;
  for (let i = 0; i < strings.length; i++) {
    view.setUint32(stringIdsOff + i * 4, sdOff, true);
    const d = stringDataItems[i];
    d.forEach((b, j) => buf[sdOff + j] = b);
    sdOff += d.length;
  }

  // Type IDs
  for (let i = 0; i < types.length; i++) {
    view.setUint32(typeIdsOff + i * 4, types[i], true);
  }

  // Proto IDs (shortyIdx=0, returnTypeIdx, parametersOff=0)
  for (let i = 0; i < protoIdsSize; i++) {
    view.setUint32(protoIdsOff + i * 12, 0, true); // shortyIdx
    view.setUint32(protoIdsOff + i * 12 + 4, protoReturnTypes[i], true);
    view.setUint32(protoIdsOff + i * 12 + 8, 0, true); // no parameters
  }

  // Method IDs (classIdx=0, protoIdx=0, nameIdx)
  for (let i = 0; i < methodIdsSize; i++) {
    view.setUint16(methodIdsOff + i * 8, methodClassIdx[i] ?? 0, true); // classIdx
    view.setUint16(methodIdsOff + i * 8 + 2, 0, true); // protoIdx
    view.setUint32(methodIdsOff + i * 8 + 4, methodNames[i], true);
  }

  // Class defs
  const NO_INDEX = 0xffffffff;
  for (let i = 0; i < classDefs.length; i++) {
    const def = classDefs[i];
    const off = classDefsOff + i * 32;
    view.setUint32(off, def.classTypeIdx, true);
    view.setUint32(off + 4, def.accessFlags ?? 0x0001, true); // public
    view.setUint32(off + 8, def.superclassIdx ?? NO_INDEX, true);
    view.setUint32(off + 12, 0, true); // interfacesOff
    view.setUint32(off + 16, NO_INDEX, true); // sourceFileIdx
    view.setUint32(off + 20, 0, true); // annotationsOff
    const cdItem = classDataItems[i];
    view.setUint32(off + 24, cdItem.offset, true); // classDataOff
    view.setUint32(off + 28, 0, true); // staticValuesOff
    if (cdItem.bytes.length > 0) {
      cdItem.bytes.forEach((b, j) => buf[cdItem.offset + j] = b);
    }
  }

  for (const item of codeItems) {
    view.setUint16(item.offset, 2, true); // registers_size
    view.setUint32(item.offset + 12, item.insns.length, true);
    item.insns.forEach((u, j) => view.setUint16(item.offset + 16 + j * 2, u, true));
  }

  return buf.buffer;
}

describe('decodeDex', () => {
  it('rejects empty buffer', () => {
    const result = decodeDex(new ArrayBuffer(0), 'test.dex');
    expect(result.status).toBe('failed');
  });

  it('rejects non-DEX magic', () => {
    const buf = new ArrayBuffer(112);
    const result = decodeDex(buf, 'test.dex');
    expect(result.status).toBe('unsupported');
  });

  it('decodes minimal DEX with no classes', () => {
    const buf = buildDex({});
    const result = decodeDex(buf, 'test.dex');
    expect(result.status).toBe('decoded');
    expect(result.version).toBe('035');
    expect(result.classCount).toBe(0);
    expect(result.classes).toHaveLength(0);
  });

  it('decodes class name from type descriptor', () => {
    // strings: [0]="Lcom/example/Foo;" (class descriptor)
    // types:   [0]->0
    const buf = buildDex({
      strings: ['Lcom/example/Foo;'],
      types: [0],
      classDefs: [{ classTypeIdx: 0 }],
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.status).toBe('decoded');
    expect(result.classes).toHaveLength(1);
    expect(result.classes[0].name).toBe('com.example.Foo');
    expect(result.classes[0].descriptor).toBe('Lcom/example/Foo;');
  });

  it('decodes access flags', () => {
    const buf = buildDex({
      strings: ['Lcom/example/Bar;'],
      types: [0],
      classDefs: [{ classTypeIdx: 0, accessFlags: 0x0011 }], // public final
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.classes[0].accessFlagsLabel).toContain('public');
    expect(result.classes[0].accessFlagsLabel).toContain('final');
  });

  it('decodes direct method names', () => {
    // strings: [0]=class descriptor, [1]="<init>", [2]="void"
    // types: [0]->0 (class), [1]->2 (void return)
    // protos: [0] -> returnTypeIdx=1 (void)
    // methods: [0] -> nameIdx=1 ("<init>"), protoIdx=0
    // classDefs: class with 1 direct method (methodIdx=0)
    const buf = buildDex({
      strings: ['Lcom/example/Baz;', '<init>', 'V'],
      types: [0, 2],        // type[0]=class, type[1]=void
      protoReturnTypes: [1], // proto[0] returns type[1]=void
      methodNames: [1],      // method[0] name = strings[1]="<init>"
      classDefs: [{
        classTypeIdx: 0,
        directMethods: [{ methodIdx: 0, flags: 0x10001 }], // public constructor
      }],
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.status).toBe('decoded');
    expect(result.classes[0].directMethods).toHaveLength(1);
    const m = result.classes[0].directMethods[0];
    expect(m.name).toBe('<init>');
    expect(m.returnType).toBe('void');
    expect(m.accessFlagsLabel).toContain('constructor');
  });

  it('filters out type descriptors from likelyStrings', () => {
    const buf = buildDex({
      strings: ['Lcom/example/Foo;', 'Hello, world!', 'onClick', '[I'],
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.likelyStrings).toContain('Hello, world!');
    expect(result.likelyStrings).not.toContain('Lcom/example/Foo;');
    expect(result.likelyStrings).not.toContain('onClick');
    expect(result.likelyStrings).not.toContain('[I');
  });

  it('tracks string count, type count, method count', () => {
    const buf = buildDex({
      strings: ['Lcom/example/A;', 'run', 'V'],
      types: [0, 2],
      protoReturnTypes: [1],
      methodNames: [1],
      classDefs: [{
        classTypeIdx: 0,
        directMethods: [{ methodIdx: 0, flags: 0x0001 }],
      }],
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.stringCount).toBe(3);
    expect(result.typeCount).toBe(2);
    expect(result.methodCount).toBe(1);
    expect(result.classCount).toBe(1);
  });

  it('handles interface flag in class access flags', () => {
    const buf = buildDex({
      strings: ['Lcom/example/ICallback;'],
      types: [0],
      classDefs: [{ classTypeIdx: 0, accessFlags: 0x0201 }], // public interface
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.classes[0].accessFlagsLabel).toContain('interface');
  });

  it('decodes primitive array type descriptor', () => {
    const buf = buildDex({
      strings: ['[Ljava/lang/String;'],
      types: [0],
      classDefs: [{ classTypeIdx: 0 }],
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.classes[0].name).toBe('java.lang.String[]');
  });

  it('reads class_data_off from offset 24 of class_def_item', () => {
    // static_values_off (offset 28) is 0 here; reading it as class data would find no methods.
    const buf = buildDex({
      strings: ['Lcom/example/Baz;', 'run', 'V'],
      types: [0, 2],
      protoReturnTypes: [1],
      methodNames: [1],
      classDefs: [{ classTypeIdx: 0, directMethods: [{ methodIdx: 0, flags: 0x0001 }] }],
    });
    const view = new DataView(buf);
    const classDefsOff = view.getUint32(100, true);
    expect(view.getUint32(classDefsOff + 28, true)).toBe(0);
    expect(view.getUint32(classDefsOff + 24, true)).not.toBe(0);
    const result = decodeDex(buf, 'classes.dex');
    expect(result.classes[0].directMethods.map((m) => m.name)).toEqual(['run']);
  });

  it('decodes every class, with no 5,000-class cap', () => {
    const count = 5383;
    const strings = Array.from({ length: count }, (_, i) => `Lcom/example/C${String(i).padStart(5, '0')};`);
    const buf = buildDex({
      strings,
      types: strings.map((_, i) => i),
      classDefs: strings.map((_, i) => ({ classTypeIdx: i })),
    });
    const result = decodeDex(buf, 'classes.dex');
    expect(result.classCount).toBe(count);
    expect(result.classes).toHaveLength(count);
    expect(result.warnings).toEqual([]);
  });

  it('records the exact call site of an external API call', () => {
    // strings sorted as in a real DEX is not required by the decoder.
    const strings = ['Lcom/example/A;', 'Landroid/telephony/TelephonyManager;', 'V', 'run', 'getImei'];
    const code = [
      0x0012,         // pc 0: const/4 v0, #0                   (1 unit)
      0x0013, 0x006e, // pc 1: const/16 v0, #0x6e               (2 units; operand looks like invoke-virtual)
      0x106e, 0x0001, 0x0001, // pc 3: invoke-virtual {v1}, method@1 (3 units)
      0x000e,         // pc 6: return-void
    ];
    const buf = buildDex({
      strings,
      types: [0, 1, 2],         // 0 = A, 1 = TelephonyManager, 2 = V
      protoReturnTypes: [2],
      methodNames: [3, 4],      // method 0 = run, method 1 = getImei
      methodClassIdx: [0, 1],
      classDefs: [{ classTypeIdx: 0, directMethods: [{ methodIdx: 0, flags: 0x0001, code }] }],
    });
    const result = decodeDex(buf, 'classes.dex');
    const sites = result.apiCalls['Landroid/telephony/TelephonyManager;->getImei'];
    expect(sites).toHaveLength(1);
    expect(sites[0]).toMatchObject({ callerClass: 'com.example.A', callerMethod: 'run()', instruction: 'invoke-virtual', pc: 3 });
    const codeOffset = result.classes[0].directMethods[0].codeOffset!;
    expect(sites[0].dexOffset).toBe(codeOffset + 16 + 3 * 2);
    // Only the one real invoke: the 0x6e operand of const/16 is not read as an instruction.
    expect(Object.values(result.apiCallCounts).reduce((a, b) => a + b, 0)).toBe(1);
    expect(result.codeScan).toEqual({ methodsWithCode: 1, methodsScanned: 1, incomplete: 0 });
  });

  it('reports fileName in result', () => {
    const buf = buildDex({});
    const result = decodeDex(buf, 'classes2.dex');
    expect(result.fileName).toBe('classes2.dex');
  });
});
