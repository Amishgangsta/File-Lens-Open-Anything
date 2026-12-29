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
import { decodeResourceTable } from '../lib/decodeResourceTable';

const RES_TABLE_TYPE = 0x0002;
const RES_STRING_POOL_TYPE = 0x0001;
const RES_TABLE_PACKAGE_TYPE = 0x0200;
const RES_TABLE_TYPE_TYPE = 0x0201;
const RES_TABLE_TYPE_SPEC_TYPE = 0x0202;
const UTF8_FLAG = 0x00000100;
const NO_ENTRY = 0xffffffff;

function pushU8(values: number[], value: number) {
  values.push(value & 0xff);
}

function pushU16(values: number[], value: number) {
  values.push(value & 0xff, (value >> 8) & 0xff);
}

function pushU32(values: number[], value: number) {
  values.push(value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff);
}

function pushUtf8Length(values: number[], value: number) {
  if (value < 0x80) {
    values.push(value);
  } else {
    values.push(((value >> 8) & 0x7f) | 0x80, value & 0xff);
  }
}

function buildStringPool(strings: string[]): number[] {
  const encoder = new TextEncoder();
  const stringBytes: number[] = [];
  const offsets: number[] = [];

  for (const value of strings) {
    offsets.push(stringBytes.length);
    const bytes = Array.from(encoder.encode(value));
    pushUtf8Length(stringBytes, value.length);
    pushUtf8Length(stringBytes, bytes.length);
    stringBytes.push(...bytes, 0);
  }

  while (stringBytes.length % 4 !== 0) {
    stringBytes.push(0);
  }

  const headerSize = 28;
  const size = headerSize + offsets.length * 4 + stringBytes.length;
  const values: number[] = [];
  pushU16(values, RES_STRING_POOL_TYPE);
  pushU16(values, headerSize);
  pushU32(values, size);
  pushU32(values, strings.length);
  pushU32(values, 0);
  pushU32(values, UTF8_FLAG);
  pushU32(values, headerSize + offsets.length * 4);
  pushU32(values, 0);
  offsets.forEach((offset) => pushU32(values, offset));
  values.push(...stringBytes);
  return values;
}

function buildTypeSpec(typeId: number, entryCount: number): number[] {
  // ResTable_typeSpec: ResChunk_header(8) + id(1) + res0(1) + res1(2) + entryCount(4) + specFlags(4*n)
  const size = 8 + 1 + 1 + 2 + 4 + entryCount * 4;
  const values: number[] = [];
  pushU16(values, RES_TABLE_TYPE_SPEC_TYPE);
  pushU16(values, 8);
  pushU32(values, size);
  pushU8(values, typeId);
  pushU8(values, 0);
  pushU16(values, 0);
  pushU32(values, entryCount);
  for (let i = 0; i < entryCount; i += 1) {
    pushU32(values, 0);
  }
  return values;
}

type EntryFixture = { keyIndex: number; valueType?: number; valueData?: number } | null;

const TYPE_STRING = 0x03;
const TYPE_INT_BOOLEAN = 0x12;
const TYPE_INT_COLOR_ARGB8 = 0x1c;

function buildTypeChunk(typeId: number, entries: EntryFixture[]): number[] {
  // ResTable_type: minimal config (ResTable_config size = 32 bytes)
  // headerSize = 8 (chunk header) + 1 + 1 + 2 + 4 + 4 + 32 (config) = 52
  const configSize = 32;
  const headerSize = 52;
  const entryCount = entries.length;

  // Build entry data
  const entryData: number[] = [];
  const entryOffsets: number[] = [];

  for (const entry of entries) {
    if (entry === null) {
      entryOffsets.push(NO_ENTRY);
    } else {
      entryOffsets.push(entryData.length);
      // ResTable_entry: size=8, flags=0, key=keyIndex
      pushU16(entryData, 8);
      pushU16(entryData, 0);
      pushU32(entryData, entry.keyIndex);
      // Res_value: size=8, res0=0, dataType, data
      pushU16(entryData, 8);
      pushU8(entryData, 0);
      pushU8(entryData, entry.valueType ?? 0x03);
      pushU32(entryData, entry.valueData ?? 0);
    }
  }

  const entriesStart = headerSize + entryCount * 4;
  const size = entriesStart + entryData.length;

  const values: number[] = [];
  pushU16(values, RES_TABLE_TYPE_TYPE);
  pushU16(values, headerSize);
  pushU32(values, size);
  pushU8(values, typeId);
  pushU8(values, 0);
  pushU16(values, 0);
  pushU32(values, entryCount);
  pushU32(values, entriesStart);
  // ResTable_config (32 bytes of zeros = default config)
  for (let i = 0; i < configSize; i += 1) {
    values.push(0);
  }
  // Entry offsets
  entryOffsets.forEach((offset) => pushU32(values, offset));
  // Entry data
  values.push(...entryData);
  return values;
}

function buildPackageName(name: string): number[] {
  const chars: number[] = [];
  for (let i = 0; i < 128; i += 1) {
    const ch = i < name.length ? name.charCodeAt(i) : 0;
    pushU16(chars, ch);
  }
  return chars;
}

function buildPackage(options: {
  packageId: number;
  packageName: string;
  typeStrings: string[];
  keyStrings: string[];
  entries: { typeId: number; items: EntryFixture[] }[];
}): number[] {
  const typePool = buildStringPool(options.typeStrings);
  const keyPool = buildStringPool(options.keyStrings);

  const innerChunks: number[] = [];
  for (const typeGroup of options.entries) {
    innerChunks.push(...buildTypeSpec(typeGroup.typeId, typeGroup.items.length));
    innerChunks.push(...buildTypeChunk(typeGroup.typeId, typeGroup.items));
  }

  // Package header is 288 bytes
  const headerSize = 288;
  const typeStringsOffset = headerSize; // immediately after header
  const keyStringsOffset = headerSize + typePool.length;
  const totalSize = headerSize + typePool.length + keyPool.length + innerChunks.length;

  const values: number[] = [];
  pushU16(values, RES_TABLE_PACKAGE_TYPE);
  pushU16(values, headerSize);
  pushU32(values, totalSize);
  pushU32(values, options.packageId);
  values.push(...buildPackageName(options.packageName));
  pushU32(values, typeStringsOffset);
  pushU32(values, options.typeStrings.length);
  pushU32(values, keyStringsOffset);
  pushU32(values, options.keyStrings.length);
  pushU32(values, 0); // typeIdOffset
  values.push(...typePool);
  values.push(...keyPool);
  values.push(...innerChunks);
  return values;
}

function buildResourceTable(packageCount: number, packageData: number[], globalStrings: string[] = []): ArrayBuffer {
  const globalPool = globalStrings.length > 0 ? buildStringPool(globalStrings) : [];
  const headerSize = 12;
  const size = headerSize + globalPool.length + packageData.length;
  const values: number[] = [];
  pushU16(values, RES_TABLE_TYPE);
  pushU16(values, headerSize);
  pushU32(values, size);
  pushU32(values, packageCount);
  values.push(...globalPool);
  values.push(...packageData);
  return new Uint8Array(values).buffer;
}

// A minimal resources.arsc with one package (0x7f), two types, three keys
function buildMinimalFixture(): ArrayBuffer {
  const typeStrings = ['string', 'layout'];
  const keyStrings = ['app_name', 'main_activity_label', 'activity_main'];

  const pkg = buildPackage({
    packageId: 0x7f,
    packageName: 'com.example.app',
    typeStrings,
    keyStrings,
    entries: [
      {
        typeId: 1, // "string" (1-based)
        items: [
          { keyIndex: 0 }, // app_name at entry 0
          { keyIndex: 1 }  // main_activity_label at entry 1
        ]
      },
      {
        typeId: 2, // "layout" (1-based)
        items: [
          { keyIndex: 2 } // activity_main at entry 0
        ]
      }
    ]
  });

  return buildResourceTable(1, pkg);
}

describe('decodeResourceTable', () => {
  it('returns failed for empty buffer', () => {
    const { summary } = decodeResourceTable(new ArrayBuffer(0));
    expect(summary.status).toBe('failed');
    expect(summary.error).toContain('empty');
  });

  it('returns failed for invalid root chunk', () => {
    const buf = new Uint8Array([0x00, 0x00, 0x08, 0x00, 0x08, 0x00, 0x00, 0x00]).buffer;
    const { summary } = decodeResourceTable(buf);
    expect(summary.status).toBe('unsupported');
  });

  it('returns unsupported for wrong root chunk type', () => {
    const values: number[] = [];
    pushU16(values, 0x0003); // RES_XML_TYPE, not RES_TABLE_TYPE
    pushU16(values, 12);
    pushU32(values, 12);
    pushU32(values, 0);
    const { summary } = decodeResourceTable(new Uint8Array(values).buffer);
    expect(summary.status).toBe('unsupported');
  });

  it('decodes a minimal fixture with one package', () => {
    const { summary } = decodeResourceTable(buildMinimalFixture());
    expect(summary.status).toBe('decoded');
    expect(summary.packageCount).toBe(1);
    expect(summary.packages).toHaveLength(1);
    expect(summary.packages[0].packageId).toBe(0x7f);
    expect(summary.packages[0].packageName).toBe('com.example.app');
    expect(summary.packages[0].typeCount).toBe(2);
    expect(summary.packages[0].keyCount).toBe(3);
    expect(summary.packages[0].entryCount).toBe(3); // 2 string + 1 layout
  });

  it('resolveRef returns human-readable name for a known resource ID', () => {
    const { resolveRef } = decodeResourceTable(buildMinimalFixture());
    // 0x7f 01 0000 = package 0x7f, type 1 (string), entry 0 (app_name)
    expect(resolveRef(0x7f010000)).toBe('@com.example.app:string/app_name');
    // 0x7f 01 0001 = package 0x7f, type 1 (string), entry 1 (main_activity_label)
    expect(resolveRef(0x7f010001)).toBe('@com.example.app:string/main_activity_label');
    // 0x7f 02 0000 = package 0x7f, type 2 (layout), entry 0 (activity_main)
    expect(resolveRef(0x7f020000)).toBe('@com.example.app:layout/activity_main');
  });

  it('resolveRef returns raw hex for unknown package', () => {
    const { resolveRef } = decodeResourceTable(buildMinimalFixture());
    expect(resolveRef(0x01040000)).toBe('@0x01040000');
  });

  it('resolveRef handles NO_ENTRY gaps correctly', () => {
    const typeStrings = ['string'];
    const keyStrings = ['only_second'];

    const pkg = buildPackage({
      packageId: 0x7f,
      packageName: 'com.example.app',
      typeStrings,
      keyStrings,
      entries: [
        {
          typeId: 1,
          items: [
            null, // entry 0 is missing
            { keyIndex: 0 } // entry 1 exists
          ]
        }
      ]
    });

    const buf = buildResourceTable(1, pkg);
    const { resolveRef } = decodeResourceTable(buf);
    expect(resolveRef(0x7f010000)).toContain('entry'); // unknown entry, falls back to generic
    expect(resolveRef(0x7f010001)).toBe('@com.example.app:string/only_second');
  });

  it('warnings array is empty for a valid fixture', () => {
    const { summary } = decodeResourceTable(buildMinimalFixture());
    expect(summary.warnings).toHaveLength(0);
  });

  it('decodes string values from the global string pool', () => {
    const globalStrings = ['Lock Witness', 'Settings'];
    const typeStrings = ['string'];
    const keyStrings = ['app_name', 'settings_title'];

    const pkg = buildPackage({
      packageId: 0x7f,
      packageName: 'com.example.app',
      typeStrings,
      keyStrings,
      entries: [
        {
          typeId: 1,
          items: [
            { keyIndex: 0, valueType: TYPE_STRING, valueData: 0 }, // app_name -> globalStrings[0]
            { keyIndex: 1, valueType: TYPE_STRING, valueData: 1 }  // settings_title -> globalStrings[1]
          ]
        }
      ]
    });

    const buf = buildResourceTable(1, pkg, globalStrings);
    const { summary } = decodeResourceTable(buf);
    const entries = summary.packages[0].entries;

    const appName = entries.find((e) => e.keyName === 'app_name');
    expect(appName?.value).toBe('"Lock Witness"');
    expect(appName?.kind).toBe('string');

    const settings = entries.find((e) => e.keyName === 'settings_title');
    expect(settings?.value).toBe('"Settings"');
  });

  it('decodes boolean values', () => {
    const pkg = buildPackage({
      packageId: 0x7f,
      packageName: 'com.example.app',
      typeStrings: ['bool'],
      keyStrings: ['is_enabled'],
      entries: [{ typeId: 1, items: [{ keyIndex: 0, valueType: TYPE_INT_BOOLEAN, valueData: 1 }] }]
    });
    const { summary } = decodeResourceTable(buildResourceTable(1, pkg));
    const entry = summary.packages[0].entries[0];
    expect(entry.value).toBe('true');
    expect(entry.kind).toBe('boolean');
  });

  it('decodes ARGB color values', () => {
    const pkg = buildPackage({
      packageId: 0x7f,
      packageName: 'com.example.app',
      typeStrings: ['color'],
      keyStrings: ['primary'],
      entries: [{ typeId: 1, items: [{ keyIndex: 0, valueType: TYPE_INT_COLOR_ARGB8, valueData: 0xff1a2b3c }] }]
    });
    const { summary } = decodeResourceTable(buildResourceTable(1, pkg));
    const entry = summary.packages[0].entries[0];
    expect(entry.value).toBe('#1a2b3c');
    expect(entry.kind).toBe('color');
  });

  it('deduplicates entries across multiple configs (same resource ID appears once)', () => {
    // Two ResTable_type chunks for the same typeId (landscape + portrait configs)
    const typeStrings = ['string'];
    const keyStrings = ['app_name'];
    const globalStrings = ['Default Name', 'Landscape Name'];

    const typeChunk1 = buildTypeChunk(1, [{ keyIndex: 0, valueType: TYPE_STRING, valueData: 0 }]);
    const typeChunk2 = buildTypeChunk(1, [{ keyIndex: 0, valueType: TYPE_STRING, valueData: 1 }]);
    const typeSpec1 = buildTypeSpec(1, 1);
    const typePool = buildStringPool(typeStrings);
    const keyPool = buildStringPool(keyStrings);

    const headerSize = 288;
    const typeStringsOffset = headerSize;
    const keyStringsOffset = headerSize + typePool.length;
    const innerChunks = [...typeSpec1, ...typeChunk1, ...typeChunk2];
    const totalSize = headerSize + typePool.length + keyPool.length + innerChunks.length;

    const pkgValues: number[] = [];
    pushU16(pkgValues, 0x0200);
    pushU16(pkgValues, headerSize);
    pushU32(pkgValues, totalSize);
    pushU32(pkgValues, 0x7f);
    pkgValues.push(...buildPackageName('com.example.app'));
    pushU32(pkgValues, typeStringsOffset);
    pushU32(pkgValues, typeStrings.length);
    pushU32(pkgValues, keyStringsOffset);
    pushU32(pkgValues, keyStrings.length);
    pushU32(pkgValues, 0);
    pkgValues.push(...typePool, ...keyPool, ...innerChunks);

    const buf = buildResourceTable(1, pkgValues, globalStrings);
    const { summary } = decodeResourceTable(buf);
    expect(summary.packages[0].entries).toHaveLength(1); // not duplicated
    expect(summary.packages[0].entries[0].value).toBe('"Default Name"'); // first config wins
  });
});
