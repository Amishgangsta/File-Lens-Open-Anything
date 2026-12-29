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
import type { ResourceEntry, ResourcePackageSummary, ResourceTableSummary, ResourceValueKind } from '../types/apkTypes';

const RES_TABLE_TYPE = 0x0002;
const RES_STRING_POOL_TYPE = 0x0001;
const RES_TABLE_PACKAGE_TYPE = 0x0200;
const RES_TABLE_TYPE_TYPE = 0x0201;
const UTF8_FLAG = 0x00000100;
const NO_ENTRY = 0xffffffff;
const FLAG_COMPLEX = 0x0001;

// Res_value dataType constants
const TYPE_NULL = 0x00;
const TYPE_REFERENCE = 0x01;
const TYPE_ATTRIBUTE = 0x02;
const TYPE_STRING = 0x03;
const TYPE_FLOAT = 0x04;
const TYPE_DIMENSION = 0x05;
const TYPE_FRACTION = 0x06;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;
const TYPE_INT_COLOR_ARGB8 = 0x1c;
const TYPE_INT_COLOR_RGB8 = 0x1d;
const TYPE_INT_COLOR_ARGB4 = 0x1e;
const TYPE_INT_COLOR_RGB4 = 0x1f;

const DIMENSION_UNITS = ['px', 'dp', 'sp', 'pt', 'in', 'mm', '?', '?'];

type ChunkHeader = {
  type: number;
  headerSize: number;
  size: number;
};

type PackageData = {
  summary: ResourcePackageSummary;
  typeStrings: string[];
  keyStrings: string[];
  entryKeys: Map<number, number>;
};

function hasBytes(view: DataView, offset: number, length: number): boolean {
  return offset >= 0 && length >= 0 && offset + length <= view.byteLength;
}

function readU16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function readChunkHeader(view: DataView, offset: number): ChunkHeader | null {
  if (!hasBytes(view, offset, 8)) {
    return null;
  }

  const header = {
    type: readU16(view, offset),
    headerSize: readU16(view, offset + 2),
    size: readU32(view, offset + 4)
  };

  if (header.headerSize < 8 || header.size < header.headerSize || !hasBytes(view, offset, header.size)) {
    return null;
  }

  return header;
}

function readUtf8Length(view: DataView, offset: number): { value: number; next: number } | null {
  if (!hasBytes(view, offset, 1)) return null;
  const first = view.getUint8(offset);
  if ((first & 0x80) === 0) return { value: first, next: offset + 1 };
  if (!hasBytes(view, offset + 1, 1)) return null;
  return { value: ((first & 0x7f) << 8) | view.getUint8(offset + 1), next: offset + 2 };
}

function readUtf16Length(view: DataView, offset: number): { value: number; next: number } | null {
  if (!hasBytes(view, offset, 2)) return null;
  const first = readU16(view, offset);
  if ((first & 0x8000) === 0) return { value: first, next: offset + 2 };
  if (!hasBytes(view, offset + 2, 2)) return null;
  return { value: ((first & 0x7fff) << 16) | readU16(view, offset + 2), next: offset + 4 };
}

function decodeUtf8(view: DataView, offset: number): string | null {
  const utf16Length = readUtf8Length(view, offset);
  if (!utf16Length) return null;
  const byteLength = readUtf8Length(view, utf16Length.next);
  if (!byteLength || !hasBytes(view, byteLength.next, byteLength.value)) return null;
  const bytes = new Uint8Array(view.buffer, view.byteOffset + byteLength.next, byteLength.value);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function decodeUtf16(view: DataView, offset: number): string | null {
  const length = readUtf16Length(view, offset);
  if (!length || !hasBytes(view, length.next, length.value * 2)) return null;
  const CHUNK = 8192;
  let result = '';
  for (let i = 0; i < length.value; i += CHUNK) {
    const end = Math.min(i + CHUNK, length.value);
    const codes: number[] = [];
    for (let j = i; j < end; j++) codes.push(readU16(view, length.next + j * 2));
    result += String.fromCharCode(...codes);
  }
  return result;
}

function parseStringPool(view: DataView, offset: number, header: ChunkHeader, warnings: string[]): string[] | null {
  if (header.headerSize < 28 || !hasBytes(view, offset, header.headerSize)) {
    warnings.push('String pool header is too small.');
    return null;
  }

  const stringCount = readU32(view, offset + 8);
  const flags = readU32(view, offset + 16);
  const stringsStart = readU32(view, offset + 20);
  const isUtf8 = (flags & UTF8_FLAG) !== 0;
  const offsetsStart = offset + header.headerSize;

  if (!hasBytes(view, offsetsStart, stringCount * 4) || stringsStart >= header.size) {
    warnings.push('String pool offsets are out of bounds.');
    return null;
  }

  const strings: string[] = [];
  let skipped = 0;
  for (let i = 0; i < stringCount; i += 1) {
    const stringOffset = readU32(view, offsetsStart + i * 4);
    if (stringOffset >= header.size - stringsStart) {
      strings.push('');
      skipped++;
      continue;
    }
    const absoluteOffset = offset + stringsStart + stringOffset;
    const value = isUtf8 ? decodeUtf8(view, absoluteOffset) : decodeUtf16(view, absoluteOffset);
    strings.push(value ?? '');
  }
  if (skipped > 0) warnings.push(`String pool: ${skipped} out-of-bounds entries skipped.`);

  return strings;
}

function formatResValue(valueType: number, valueData: number, globalStrings: string[]): { value: string; kind: ResourceValueKind } {
  switch (valueType) {
    case TYPE_NULL:
      return { value: '(null)', kind: 'other' };
    case TYPE_REFERENCE:
      return { value: `@0x${valueData.toString(16).padStart(8, '0')}`, kind: 'reference' };
    case TYPE_ATTRIBUTE:
      return { value: `?0x${valueData.toString(16).padStart(8, '0')}`, kind: 'reference' };
    case TYPE_STRING: {
      const s = globalStrings[valueData];
      return { value: s != null ? `"${s}"` : `(string #${valueData})`, kind: 'string' };
    }
    case TYPE_FLOAT: {
      const buf = new ArrayBuffer(4);
      new DataView(buf).setUint32(0, valueData, true);
      const f = new DataView(buf).getFloat32(0, true);
      return { value: String(f), kind: 'float' };
    }
    case TYPE_DIMENSION: {
      const unit = DIMENSION_UNITS[valueData & 0xf];
      const mantissa = (valueData >> 8) | 0;
      const exp = (valueData >> 4) & 0xf;
      const magnitude = mantissa * Math.pow(10, exp - 3);
      return { value: `${magnitude.toFixed(3)}${unit}`, kind: 'dimension' };
    }
    case TYPE_FRACTION: {
      const pct = ((valueData >> 8) | 0) * Math.pow(10, ((valueData >> 4) & 0xf) - 3);
      return { value: `${(pct * 100).toFixed(1)}%`, kind: 'other' };
    }
    case TYPE_INT_DEC:
      return { value: String(valueData | 0), kind: 'integer' };
    case TYPE_INT_HEX:
      return { value: `0x${valueData.toString(16)}`, kind: 'integer' };
    case TYPE_INT_BOOLEAN:
      return { value: valueData !== 0 ? 'true' : 'false', kind: 'boolean' };
    case TYPE_INT_COLOR_ARGB8: {
      const a = (valueData >>> 24) & 0xff;
      const r = (valueData >>> 16) & 0xff;
      const g = (valueData >>> 8) & 0xff;
      const b = valueData & 0xff;
      return {
        value: a === 0xff
          ? `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
          : `#${valueData.toString(16).padStart(8, '0')}`,
        kind: 'color'
      };
    }
    case TYPE_INT_COLOR_RGB8: {
      const r = (valueData >>> 16) & 0xff;
      const g = (valueData >>> 8) & 0xff;
      const b = valueData & 0xff;
      return { value: `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`, kind: 'color' };
    }
    case TYPE_INT_COLOR_ARGB4:
    case TYPE_INT_COLOR_RGB4:
      return { value: `#${valueData.toString(16).padStart(4, '0')}`, kind: 'color' };
    default:
      return { value: `0x${valueData.toString(16)}`, kind: 'other' };
  }
}

function parseTypeChunk(
  view: DataView,
  chunkOffset: number,
  header: ChunkHeader,
  entryKeys: Map<number, number>,
  globalStrings: string[],
  typeStrings: string[],
  keyStrings: string[],
  packageId: number,
  entries: ResourceEntry[],
  seenIds: Set<number>
): void {
  if (header.headerSize < 52 || !hasBytes(view, chunkOffset, header.headerSize)) {
    return;
  }

  const typeId = view.getUint8(chunkOffset + 8);
  const entryCount = readU32(view, chunkOffset + 12);
  const entriesStart = readU32(view, chunkOffset + 16);
  const typeName = typeStrings[typeId - 1] ?? `type${typeId}`;

  const offsetsBase = chunkOffset + header.headerSize;
  const dataBase = chunkOffset + entriesStart;

  for (let i = 0; i < entryCount; i += 1) {
    if (!hasBytes(view, offsetsBase + i * 4, 4)) break;
    const entryOffset = readU32(view, offsetsBase + i * 4);
    if (entryOffset === NO_ENTRY) continue;

    const entryBase = dataBase + entryOffset;
    if (!hasBytes(view, entryBase, 8)) continue;

    const entryFlags = readU16(view, entryBase + 2);
    const keyIndex = readU32(view, entryBase + 4);
    const compositeKey = (typeId << 16) | i;

    // Record key for resolver (first config wins)
    if (!entryKeys.has(compositeKey)) {
      entryKeys.set(compositeKey, keyIndex);
    }

    // Skip complex (bag) entries — they have a different layout
    if (entryFlags & FLAG_COMPLEX) continue;

    // Res_value starts at entryBase + 8
    if (!hasBytes(view, entryBase + 8, 8)) continue;
    const valueType = view.getUint8(entryBase + 11);
    const valueData = readU32(view, entryBase + 12);

    // Only decode values the first time we see this (typeId, entryIndex) combination
    // so we don't duplicate entries across multiple configs (landscape, night, etc.)
    const resourceId = (packageId << 24) | (typeId << 16) | i;
    if (seenIds.has(resourceId)) continue;
    seenIds.add(resourceId);

    const keyName = keyStrings[keyIndex] ?? `key${keyIndex}`;
    const { value, kind } = formatResValue(valueType, valueData, globalStrings);

    entries.push({
      id: resourceId,
      typeName,
      keyName,
      value,
      kind
    });
  }
}

function parsePackageChunk(view: DataView, packageOffset: number, header: ChunkHeader, globalStrings: string[], warnings: string[]): PackageData | null {
  if (header.headerSize < 288 || !hasBytes(view, packageOffset, header.headerSize)) {
    warnings.push('ResTable_package header too small.');
    return null;
  }

  const packageId = readU32(view, packageOffset + 8);

  let packageName = '';
  for (let i = 0; i < 128; i += 1) {
    const ch = readU16(view, packageOffset + 12 + i * 2);
    if (ch === 0) break;
    packageName += String.fromCharCode(ch);
  }

  const typeStringsOffset = readU32(view, packageOffset + 268);
  const keyStringsOffset = readU32(view, packageOffset + 276);

  let typeStrings: string[] = [];
  if (typeStringsOffset > 0 && typeStringsOffset < header.size) {
    const typePoolHeader = readChunkHeader(view, packageOffset + typeStringsOffset);
    if (typePoolHeader && typePoolHeader.type === RES_STRING_POOL_TYPE) {
      typeStrings = parseStringPool(view, packageOffset + typeStringsOffset, typePoolHeader, warnings) ?? [];
    }
  }

  let keyStrings: string[] = [];
  if (keyStringsOffset > 0 && keyStringsOffset < header.size) {
    const keyPoolHeader = readChunkHeader(view, packageOffset + keyStringsOffset);
    if (keyPoolHeader && keyPoolHeader.type === RES_STRING_POOL_TYPE) {
      keyStrings = parseStringPool(view, packageOffset + keyStringsOffset, keyPoolHeader, warnings) ?? [];
    }
  }

  const entryKeys = new Map<number, number>();
  const entries: ResourceEntry[] = [];
  const seenIds = new Set<number>();
  let innerOffset = header.headerSize;

  while (innerOffset < header.size) {
    const innerHeader = readChunkHeader(view, packageOffset + innerOffset);
    if (!innerHeader) break;

    if (innerHeader.type === RES_TABLE_TYPE_TYPE) {
      parseTypeChunk(view, packageOffset + innerOffset, innerHeader, entryKeys, globalStrings, typeStrings, keyStrings, packageId, entries, seenIds);
    }

    innerOffset += innerHeader.size;
  }

  return {
    summary: {
      packageId,
      packageName,
      typeCount: typeStrings.length,
      keyCount: keyStrings.length,
      entryCount: entries.length,
      entries
    },
    typeStrings,
    keyStrings,
    entryKeys
  };
}

export type ResourceResolver = (id: number) => string;

export function decodeResourceTable(buffer: ArrayBuffer): { summary: ResourceTableSummary; resolveRef: ResourceResolver } {
  const warnings: string[] = [];

  function makeResult(summary: ResourceTableSummary, packages: PackageData[]): { summary: ResourceTableSummary; resolveRef: ResourceResolver } {
    return { summary, resolveRef: (id: number) => resolveResourceId(packages, id) };
  }

  try {
    if (buffer.byteLength === 0) {
      return makeResult({ status: 'failed', error: 'resources.arsc is empty.', warnings, packageCount: 0, packages: [] }, []);
    }

    const view = new DataView(buffer);
    const root = readChunkHeader(view, 0);

    if (!root) {
      return makeResult({ status: 'failed', error: 'resources.arsc has an invalid root chunk.', warnings, packageCount: 0, packages: [] }, []);
    }

    if (root.type !== RES_TABLE_TYPE) {
      return makeResult(
        { status: 'unsupported', error: `Unsupported root chunk type: 0x${root.type.toString(16)}.`, warnings, packageCount: 0, packages: [] },
        []
      );
    }

    if (root.headerSize < 12) {
      return makeResult({ status: 'failed', error: 'ResTable header too small.', warnings, packageCount: 0, packages: [] }, []);
    }

    const packageCount = readU32(view, 8);
    let offset = root.headerSize;
    let globalStrings: string[] = [];
    const packages: PackageData[] = [];

    while (offset < root.size) {
      const header = readChunkHeader(view, offset);
      if (!header) {
        warnings.push(`Invalid chunk header at offset ${offset}.`);
        break;
      }

      if (header.type === RES_STRING_POOL_TYPE) {
        globalStrings = parseStringPool(view, offset, header, warnings) ?? [];
      } else if (header.type === RES_TABLE_PACKAGE_TYPE) {
        const pkg = parsePackageChunk(view, offset, header, globalStrings, warnings);
        if (pkg) packages.push(pkg);
      } else {
        warnings.push(`Skipped unsupported chunk type: 0x${header.type.toString(16)}.`);
      }

      offset += header.size;
    }

    return makeResult(
      { status: 'decoded', warnings, packageCount, packages: packages.map((p) => p.summary) },
      packages
    );
  } catch (error) {
    return makeResult(
      { status: 'failed', error: error instanceof Error ? error.message : 'Unknown error decoding resources.arsc.', warnings, packageCount: 0, packages: [] },
      []
    );
  }
}

function resolveResourceId(packages: PackageData[], id: number): string {
  const packageId = (id >>> 24) & 0xff;
  const typeId = (id >>> 16) & 0xff;
  const entryIndex = id & 0xffff;

  const pkg = packages.find((p) => p.summary.packageId === packageId);
  if (!pkg) return `@0x${id.toString(16).padStart(8, '0')}`;

  const typeName = pkg.typeStrings[typeId - 1] ?? `type${typeId.toString(16)}`;
  const keyIndex = pkg.entryKeys.get((typeId << 16) | entryIndex);
  const entryName = keyIndex !== undefined ? (pkg.keyStrings[keyIndex] ?? `entry${entryIndex.toString(16)}`) : `entry${entryIndex.toString(16)}`;
  const pkgLabel = pkg.summary.packageName || `0x${packageId.toString(16).padStart(2, '0')}`;

  return `@${pkgLabel}:${typeName}/${entryName}`;
}
