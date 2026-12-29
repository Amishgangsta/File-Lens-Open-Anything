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
import type { ApkApplicationInfo, ApkComponent, ApkManifestDecodeResult, ApkPermission } from '../types/apkTypes';

const RES_XML_TYPE = 0x0003;
const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_START_NAMESPACE_TYPE = 0x0100;
const RES_XML_END_NAMESPACE_TYPE = 0x0101;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;
const RES_XML_CDATA_TYPE = 0x0104;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;
const UTF8_FLAG = 0x00000100;
const NO_INDEX = 0xffffffff;
const TYPE_REFERENCE = 0x01;
const TYPE_ATTRIBUTE = 0x02;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;

type ChunkHeader = {
  type: number;
  headerSize: number;
  size: number;
};

type Attribute = {
  namespace?: string;
  name: string;
  value: string | number;
};

type StartTag = {
  name: string;
  attributes: Attribute[];
};

function failed(error: string, warnings: string[] = []): ApkManifestDecodeResult {
  return { status: 'failed', permissions: [], components: [], warnings, error };
}

function unsupported(error: string, warnings: string[] = []): ApkManifestDecodeResult {
  return { status: 'unsupported', permissions: [], components: [], warnings, error };
}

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

  // Every Android resource chunk starts with this 8-byte header. Treat the
  // declared size as untrusted because malformed APKs can point past the file.
  if (header.headerSize < 8 || header.size < header.headerSize || !hasBytes(view, offset, header.size)) {
    return null;
  }

  return header;
}

function readUtf8Length(view: DataView, offset: number): { value: number; next: number } | null {
  if (!hasBytes(view, offset, 1)) {
    return null;
  }

  const first = view.getUint8(offset);
  if ((first & 0x80) === 0) {
    return { value: first, next: offset + 1 };
  }

  if (!hasBytes(view, offset + 1, 1)) {
    return null;
  }

  return { value: ((first & 0x7f) << 8) | view.getUint8(offset + 1), next: offset + 2 };
}

function readUtf16Length(view: DataView, offset: number): { value: number; next: number } | null {
  if (!hasBytes(view, offset, 2)) {
    return null;
  }

  const first = readU16(view, offset);
  if ((first & 0x8000) === 0) {
    return { value: first, next: offset + 2 };
  }

  if (!hasBytes(view, offset + 2, 2)) {
    return null;
  }

  return { value: ((first & 0x7fff) << 16) | readU16(view, offset + 2), next: offset + 4 };
}

function decodeUtf8(view: DataView, offset: number): string | null {
  const utf16Length = readUtf8Length(view, offset);
  if (!utf16Length) {
    return null;
  }

  const byteLength = readUtf8Length(view, utf16Length.next);
  if (!byteLength || !hasBytes(view, byteLength.next, byteLength.value)) {
    return null;
  }

  const bytes = new Uint8Array(view.buffer, view.byteOffset + byteLength.next, byteLength.value);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function decodeUtf16(view: DataView, offset: number): string | null {
  const length = readUtf16Length(view, offset);
  if (!length || !hasBytes(view, length.next, length.value * 2)) {
    return null;
  }

  const values: number[] = [];
  for (let index = 0; index < length.value; index += 1) {
    values.push(readU16(view, length.next + index * 2));
  }

  return String.fromCharCode(...values);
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
  for (let index = 0; index < stringCount; index += 1) {
    const stringOffset = readU32(view, offsetsStart + index * 4);
    if (stringOffset >= header.size - stringsStart) {
      warnings.push(`String pool entry ${index} points outside the string data region.`);
      return null;
    }
    const absoluteOffset = offset + stringsStart + stringOffset;
    const value = isUtf8 ? decodeUtf8(view, absoluteOffset) : decodeUtf16(view, absoluteOffset);

    if (value === null) {
      warnings.push(`Unable to decode string pool entry ${index}.`);
      strings.push('');
    } else {
      strings.push(value);
    }
  }

  return strings;
}

function stringAt(strings: string[], index: number): string | undefined {
  return index === NO_INDEX ? undefined : strings[index];
}

function readTypedValue(view: DataView, offset: number, strings: string[], resolveRef?: (id: number) => string): string | number {
  // Attribute values are stored as Android typed values. File Lens keeps the
  // representation simple: direct strings and integers are decoded, while
  // resource/attribute references are surfaced as readable placeholders.
  const dataType = view.getUint8(offset + 3);
  const data = readU32(view, offset + 4);

  if (dataType === TYPE_STRING) {
    return stringAt(strings, data) ?? '';
  }

  if (dataType === TYPE_INT_DEC) {
    return data;
  }

  if (dataType === TYPE_INT_HEX) {
    return `0x${data.toString(16)}`;
  }

  if (dataType === TYPE_INT_BOOLEAN) {
    return data === 0 ? 'false' : 'true';
  }

  if (dataType === TYPE_REFERENCE) {
    return resolveRef ? resolveRef(data) : `@0x${data.toString(16)}`;
  }

  if (dataType === TYPE_ATTRIBUTE) {
    return `?0x${data.toString(16)}`;
  }

  return data;
}

function parseStartTag(
  view: DataView,
  offset: number,
  header: ChunkHeader,
  strings: string[],
  warnings: string[],
  resolveRef?: (id: number) => string
): StartTag | null {
  // Start-element chunks are the only XML node type we need for Phase 12.
  // The common header is 16 bytes; the start tag payload follows that.
  if (header.headerSize < 16 || header.size < 36 || !hasBytes(view, offset, 36)) {
    warnings.push('Start tag header is too small.');
    return null;
  }

  const tagName = stringAt(strings, readU32(view, offset + 20));
  const attributeStart = readU16(view, offset + 24);
  const attributeSize = readU16(view, offset + 26);
  const attributeCount = readU16(view, offset + 28);
  const attributesOffset = offset + 16 + attributeStart;

  if (!tagName) {
    warnings.push('Start tag name could not be decoded.');
    return null;
  }

  if (attributeSize < 20 || !hasBytes(view, attributesOffset, attributeCount * attributeSize)) {
    warnings.push(`Attributes for <${tagName}> are out of bounds.`);
    return null;
  }

  const attributes: Attribute[] = [];
  for (let index = 0; index < attributeCount; index += 1) {
    const attributeOffset = attributesOffset + index * attributeSize;
    const namespace = stringAt(strings, readU32(view, attributeOffset));
    const name = stringAt(strings, readU32(view, attributeOffset + 4));
    const rawValue = stringAt(strings, readU32(view, attributeOffset + 8));
    const value = rawValue ?? readTypedValue(view, attributeOffset + 12, strings, resolveRef);

    if (name) {
      attributes.push({ namespace, name, value });
    }
  }

  return { name: tagName, attributes };
}

function getAttribute(attributes: Attribute[], name: string): string | number | undefined {
  return attributes.find((attribute) => attribute.name === name)?.value;
}

function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function tagToXml(tag: StartTag): string {
  const attributes = tag.attributes
    .map((attribute) => `${attribute.namespace ? 'android:' : ''}${attribute.name}="${escapeXml(attribute.value)}"`)
    .join(' ');

  return attributes ? `<${tag.name} ${attributes}>` : `<${tag.name}>`;
}

export function decodeAndroidManifest(buffer: ArrayBuffer, resolveRef?: (id: number) => string): ApkManifestDecodeResult {
  const warnings: string[] = [];

  try {
    if (buffer.byteLength === 0) {
      return failed('AndroidManifest.xml is empty.');
    }

    const view = new DataView(buffer);
    const root = readChunkHeader(view, 0);

    if (!root) {
      return failed('AndroidManifest.xml has an invalid root chunk.');
    }

    if (root.type !== RES_XML_TYPE) {
      return unsupported(`Unsupported manifest root chunk type: 0x${root.type.toString(16)}.`);
    }

    let offset = root.headerSize;
    let strings: string[] | null = null;
    const startTags: StartTag[] = [];

    while (offset < root.size) {
      const header = readChunkHeader(view, offset);
      if (!header) {
        return failed(`Invalid chunk header at offset ${offset}.`, warnings);
      }

      if (header.type === RES_STRING_POOL_TYPE) {
        strings = parseStringPool(view, offset, header, warnings);
        if (!strings) {
          return failed('Unable to decode manifest string pool.', warnings);
        }
      } else if (header.type === RES_XML_START_ELEMENT_TYPE) {
        if (!strings) {
          return failed('Start tag appeared before string pool.', warnings);
        }
        const tag = parseStartTag(view, offset, header, strings, warnings, resolveRef);
        if (tag) {
          startTags.push(tag);
        }
      } else if (
        header.type !== RES_XML_RESOURCE_MAP_TYPE &&
        header.type !== RES_XML_START_NAMESPACE_TYPE &&
        header.type !== RES_XML_END_NAMESPACE_TYPE &&
        header.type !== RES_XML_END_ELEMENT_TYPE &&
        header.type !== RES_XML_CDATA_TYPE
      ) {
        warnings.push(`Skipped unsupported XML chunk type: 0x${header.type.toString(16)}.`);
      }

      offset += header.size;
    }

    if (!strings) {
      return unsupported('Manifest string pool was not found.', warnings);
    }

    const manifestTag = startTags.find((tag) => tag.name === 'manifest');
    const usesSdkTag = startTags.find((tag) => tag.name === 'uses-sdk');
    const applicationTag = startTags.find((tag) => tag.name === 'application');
    const permissionTags = startTags.filter((tag) => tag.name === 'uses-permission');
    const componentTagNames = new Set(['activity', 'service', 'receiver', 'provider']);
    const componentTags = startTags.filter((tag) => componentTagNames.has(tag.name));

    const permissions: ApkPermission[] = permissionTags
      .map((tag) => getAttribute(tag.attributes, 'name'))
      .filter((value): value is string | number => value !== undefined && value !== '')
      .map((value) => ({
        name: String(value),
        source: 'AndroidManifest.xml',
        status: 'decoded'
      }));

    const components: ApkComponent[] = componentTags.reduce<ApkComponent[]>((acc, tag) => {
      const name = String(getAttribute(tag.attributes, 'name') ?? '').trim();
      if (!name) {
        return acc;
      }
      const exportedRaw = getAttribute(tag.attributes, 'exported');
      const permission = getAttribute(tag.attributes, 'permission');
      const component: ApkComponent = {
        kind: tag.name as ApkComponent['kind'],
        name,
        exported: exportedRaw === 'true' ? true : exportedRaw === 'false' ? false : undefined,
        permission: permission != null ? String(permission) : undefined
      };
      acc.push(component);
      return acc;
    }, []);

    let application: ApkApplicationInfo | undefined;
    if (applicationTag) {
      const labelRaw = getAttribute(applicationTag.attributes, 'label');
      const debuggableRaw = getAttribute(applicationTag.attributes, 'debuggable');
      const allowBackupRaw = getAttribute(applicationTag.attributes, 'allowBackup');
      const pkg = manifestTag ? String(getAttribute(manifestTag.attributes, 'package') ?? '') : '';
      const qualify = (n: string) => (n.startsWith('.') ? pkg + n : n.includes('.') ? n : `${pkg}.${n}`);
      const appName = getAttribute(applicationTag.attributes, 'name');
      // Tags are in document order: an intent filter's action/category belong to the last component tag.
      let launcherActivity: string | undefined;
      let current: { name: string; main: boolean; launcher: boolean } | null = null;
      for (const tag of startTags) {
        if (tag.name === 'activity' || tag.name === 'activity-alias') {
          const n = String(getAttribute(tag.attributes, tag.name === 'activity-alias' ? 'targetActivity' : 'name') ?? '');
          current = n ? { name: qualify(n), main: false, launcher: false } : null;
        } else if (componentTagNames.has(tag.name)) current = null;
        else if (current && tag.name === 'action' && String(getAttribute(tag.attributes, 'name')) === 'android.intent.action.MAIN') current.main = true;
        else if (current && tag.name === 'category' && /^android\.intent\.category\.(LAUNCHER|LEANBACK_LAUNCHER)$/.test(String(getAttribute(tag.attributes, 'name')))) current.launcher = true;
        if (current?.main && current.launcher && !launcherActivity) launcherActivity = current.name;
      }
      const extractRaw = getAttribute(applicationTag.attributes, 'extractNativeLibs');
      application = {
        name: appName != null && String(appName) ? qualify(String(appName)) : undefined,
        launcherActivity,
        extractNativeLibs: extractRaw === 'true' ? true : extractRaw === 'false' ? false : undefined,
        label: labelRaw != null ? String(labelRaw) : undefined,
        debuggable: debuggableRaw === 'true' ? true : debuggableRaw === 'false' ? false : undefined,
        allowBackup: allowBackupRaw === 'true' ? true : allowBackupRaw === 'false' ? false : undefined
      };
    }

    const decodedXmlText = startTags.map(tagToXml).join('\n');

    if (!manifestTag) {
      warnings.push('Manifest tag was not found in decoded XML.');
    }

    if (permissionTags.length > permissions.length) {
      warnings.push('One or more uses-permission tags did not contain a decodable name attribute.');
    }

    return {
      status: 'decoded',
      packageName: manifestTag ? String(getAttribute(manifestTag.attributes, 'package') ?? '') || undefined : undefined,
      versionCode: manifestTag ? getAttribute(manifestTag.attributes, 'versionCode') : undefined,
      versionName:
        manifestTag && getAttribute(manifestTag.attributes, 'versionName') !== undefined
          ? String(getAttribute(manifestTag.attributes, 'versionName'))
          : undefined,
      minSdkVersion: usesSdkTag ? getAttribute(usesSdkTag.attributes, 'minSdkVersion') : undefined,
      targetSdkVersion: usesSdkTag ? getAttribute(usesSdkTag.attributes, 'targetSdkVersion') : undefined,
      permissions,
      components,
      application,
      decodedXmlText,
      warnings
    };
  } catch (error) {
    return failed(error instanceof Error ? error.message : 'Unknown manifest decode error.', warnings);
  }
}
