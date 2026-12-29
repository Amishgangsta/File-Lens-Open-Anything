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
import { decodeAndroidManifest } from '../lib/decodeAndroidManifest';

const RES_XML_TYPE = 0x0003;
const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const UTF8_FLAG = 0x00000100;
const NO_INDEX = 0xffffffff;
const TYPE_REFERENCE = 0x01;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;

type AttributeFixture = {
  name: string;
  value: string | number;
  type?: number;
};

type TagFixture = {
  name: string;
  attributes: AttributeFixture[];
};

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

function pushUtf16Length(values: number[], value: number) {
  if (value < 0x8000) {
    pushU16(values, value);
  } else {
    pushU16(values, ((value >> 16) & 0x7fff) | 0x8000);
    pushU16(values, value & 0xffff);
  }
}

function buildStringPool(strings: string[], encoding: 'utf8' | 'utf16' = 'utf8', corruptOffset = false): number[] {
  const stringBytes: number[] = [];
  const offsets: number[] = [];
  const encoder = new TextEncoder();

  for (const value of strings) {
    offsets.push(stringBytes.length);

    if (encoding === 'utf8') {
      const bytes = Array.from(encoder.encode(value));
      pushUtf8Length(stringBytes, value.length);
      pushUtf8Length(stringBytes, bytes.length);
      stringBytes.push(...bytes, 0);
    } else {
      pushUtf16Length(stringBytes, value.length);
      for (let index = 0; index < value.length; index += 1) {
        pushU16(stringBytes, value.charCodeAt(index));
      }
      pushU16(stringBytes, 0);
    }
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
  pushU32(values, encoding === 'utf8' ? UTF8_FLAG : 0);
  pushU32(values, headerSize + offsets.length * 4);
  pushU32(values, 0);
  offsets.forEach((offset, index) => pushU32(values, corruptOffset && index === 0 ? size + 100 : offset));
  values.push(...stringBytes);
  return values;
}

function buildStartTag(strings: string[], tagName: string, attributes: AttributeFixture[]): number[] {
  const headerSize = 36;
  const attributeSize = 20;
  const size = headerSize + attributes.length * attributeSize;
  const values: number[] = [];
  pushU16(values, RES_XML_START_ELEMENT_TYPE);
  pushU16(values, headerSize);
  pushU32(values, size);
  pushU32(values, 0);
  pushU32(values, NO_INDEX);
  pushU32(values, NO_INDEX);
  pushU32(values, strings.indexOf(tagName));
  pushU16(values, 20);
  pushU16(values, attributeSize);
  pushU16(values, attributes.length);
  pushU16(values, 0);
  pushU16(values, 0);
  pushU16(values, 0);

  for (const attribute of attributes) {
    pushU32(values, NO_INDEX);
    pushU32(values, strings.indexOf(attribute.name));

    if (typeof attribute.value === 'string' && (attribute.type ?? TYPE_STRING) === TYPE_STRING) {
      pushU32(values, strings.indexOf(attribute.value));
      pushU16(values, 8);
      values.push(0, TYPE_STRING);
      pushU32(values, strings.indexOf(attribute.value));
    } else {
      pushU32(values, NO_INDEX);
      pushU16(values, 8);
      values.push(0, attribute.type ?? TYPE_INT_DEC);
      pushU32(values, Number(attribute.value));
    }
  }

  return values;
}

function collectStrings(tags: TagFixture[]): string[] {
  const strings = new Set<string>();

  for (const tag of tags) {
    strings.add(tag.name);
    for (const attribute of tag.attributes) {
      strings.add(attribute.name);
      if (typeof attribute.value === 'string' && (attribute.type ?? TYPE_STRING) === TYPE_STRING) {
        strings.add(attribute.value);
      }
    }
  }

  return Array.from(strings);
}

function buildManifestFixture(options: {
  tags?: TagFixture[];
  encoding?: 'utf8' | 'utf16';
  unsupportedChunk?: boolean;
  corruptStringOffset?: boolean;
} = {}): ArrayBuffer {
  const tags =
    options.tags ??
    [
      {
        name: 'manifest',
        attributes: [
          { name: 'package', value: 'com.example.file.lens' },
          { name: 'versionCode', value: 42 },
          { name: 'versionName', value: '1.2.3' }
        ]
      },
      {
        name: 'uses-sdk',
        attributes: [
          { name: 'minSdkVersion', value: 23 },
          { name: 'targetSdkVersion', value: 35 }
        ]
      },
      { name: 'uses-permission', attributes: [{ name: 'name', value: 'android.permission.INTERNET' }] },
      { name: 'uses-permission', attributes: [{ name: 'name', value: 'android.permission.CAMERA' }] }
    ];
  const strings = collectStrings(tags);
  const chunks = [
    buildStringPool(strings, options.encoding, options.corruptStringOffset),
    ...(options.unsupportedChunk ? buildUnsupportedChunk() : []),
    ...tags.map((tag) => buildStartTag(strings, tag.name, tag.attributes))
  ];
  const body = chunks.flat();
  const values: number[] = [];
  pushU16(values, RES_XML_TYPE);
  pushU16(values, 8);
  pushU32(values, 8 + body.length);
  values.push(...body);
  return new Uint8Array(values).buffer;
}

function buildUnsupportedChunk(): number[][] {
  const values: number[] = [];
  pushU16(values, 0x7777);
  pushU16(values, 8);
  pushU32(values, 8);
  return [values];
}

describe('decodeAndroidManifest', () => {
  it('decodes a UTF-8 binary manifest fixture', () => {
    const result = decodeAndroidManifest(buildManifestFixture());

    expect(result.status).toBe('decoded');
    expect(result.packageName).toBe('com.example.file.lens');
    expect(result.versionCode).toBe(42);
    expect(result.versionName).toBe('1.2.3');
    expect(result.minSdkVersion).toBe(23);
    expect(result.targetSdkVersion).toBe(35);
    expect(result.permissions.map((permission) => permission.name)).toEqual([
      'android.permission.INTERNET',
      'android.permission.CAMERA'
    ]);
    expect(result.decodedXmlText).toContain('<manifest');
  });

  it('decodes a UTF-16 string pool', () => {
    const result = decodeAndroidManifest(buildManifestFixture({ encoding: 'utf16' }));

    expect(result.status).toBe('decoded');
    expect(result.packageName).toBe('com.example.file.lens');
    expect(result.permissions[0].name).toBe('android.permission.INTERNET');
  });

  it('allows missing uses-sdk and permissions', () => {
    const result = decodeAndroidManifest(
      buildManifestFixture({
        tags: [{ name: 'manifest', attributes: [{ name: 'package', value: 'com.example.minimal' }] }]
      })
    );

    expect(result.status).toBe('decoded');
    expect(result.packageName).toBe('com.example.minimal');
    expect(result.minSdkVersion).toBeUndefined();
    expect(result.targetSdkVersion).toBeUndefined();
    expect(result.permissions).toEqual([]);
  });

  it('represents resource-reference and hex typed values without crashing', () => {
    const result = decodeAndroidManifest(
      buildManifestFixture({
        tags: [
          {
            name: 'manifest',
            attributes: [
              { name: 'package', value: 'com.example.refs' },
              { name: 'versionCode', value: 0x2a, type: TYPE_INT_HEX },
              { name: 'versionName', value: 0x7f010001, type: TYPE_REFERENCE }
            ]
          },
          { name: 'uses-permission', attributes: [{ name: 'name', value: 0x7f020002, type: TYPE_REFERENCE }] }
        ]
      })
    );

    expect(result.status).toBe('decoded');
    expect(result.versionCode).toBe('0x2a');
    expect(result.versionName).toBe('@0x7f010001');
    expect(result.permissions[0].name).toBe('@0x7f020002');
  });

  it('skips unsupported future chunks with a warning', () => {
    const result = decodeAndroidManifest(buildManifestFixture({ unsupportedChunk: true }));

    expect(result.status).toBe('decoded');
    expect(result.warnings).toContain('Skipped unsupported XML chunk type: 0x7777.');
  });

  it('returns failed for a corrupt string pool offset', () => {
    const result = decodeAndroidManifest(buildManifestFixture({ corruptStringOffset: true }));

    expect(result.status).toBe('failed');
    expect(result.warnings.some((warning) => warning.includes('points outside the string data region'))).toBe(true);
  });

  it('returns failed for empty input', () => {
    expect(decodeAndroidManifest(new ArrayBuffer(0)).status).toBe('failed');
  });

  it('returns failed or unsupported for invalid binary input without throwing', () => {
    const result = decodeAndroidManifest(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer);

    expect(['failed', 'unsupported']).toContain(result.status);
    expect(result.permissions).toEqual([]);
  });

  it('returns failed for malformed chunk size', () => {
    const bytes = new Uint8Array(8);
    bytes[0] = RES_XML_TYPE & 0xff;
    bytes[2] = 8;
    bytes[4] = 7;

    const result = decodeAndroidManifest(bytes.buffer);

    expect(result.status).toBe('failed');
  });

  it('never throws on deterministic random small ArrayBuffers', () => {
    let seed = 12345;
    for (let length = 1; length < 128; length += 1) {
      const bytes = new Uint8Array(length);
      for (let index = 0; index < length; index += 1) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        bytes[index] = seed & 0xff;
      }
      expect(() => decodeAndroidManifest(bytes.buffer)).not.toThrow();
    }
  });

  it('warns when no manifest tag is present', () => {
    const result = decodeAndroidManifest(
      buildManifestFixture({
        tags: [{ name: 'uses-permission', attributes: [{ name: 'name', value: 'android.permission.INTERNET' }] }]
      })
    );

    expect(result.status).toBe('decoded');
    expect(result.packageName).toBeUndefined();
    expect(result.warnings).toContain('Manifest tag was not found in decoded XML.');
  });

  it('extracts activities, services, receivers, and providers', () => {
    const result = decodeAndroidManifest(
      buildManifestFixture({
        tags: [
          { name: 'manifest', attributes: [{ name: 'package', value: 'com.example.components' }] },
          { name: 'application', attributes: [{ name: 'debuggable', value: 'true' }, { name: 'allowBackup', value: 'false' }] },
          { name: 'activity', attributes: [{ name: 'name', value: 'com.example.components.MainActivity' }, { name: 'exported', value: 'true' }] },
          { name: 'activity', attributes: [{ name: 'name', value: 'com.example.components.SettingsActivity' }, { name: 'exported', value: 'false' }] },
          { name: 'service', attributes: [{ name: 'name', value: 'com.example.components.BackgroundService' }] },
          { name: 'receiver', attributes: [{ name: 'name', value: 'com.example.components.BootReceiver' }, { name: 'exported', value: 'true' }, { name: 'permission', value: 'android.permission.RECEIVE_BOOT_COMPLETED' }] },
          { name: 'provider', attributes: [{ name: 'name', value: 'com.example.components.FileProvider' }, { name: 'exported', value: 'false' }] }
        ]
      })
    );

    expect(result.status).toBe('decoded');
    expect(result.components).toHaveLength(5);

    const activity = result.components.find((c) => c.name === 'com.example.components.MainActivity');
    expect(activity?.kind).toBe('activity');
    expect(activity?.exported).toBe(true);

    const settings = result.components.find((c) => c.name === 'com.example.components.SettingsActivity');
    expect(settings?.exported).toBe(false);

    const service = result.components.find((c) => c.name === 'com.example.components.BackgroundService');
    expect(service?.kind).toBe('service');
    expect(service?.exported).toBeUndefined();

    const receiver = result.components.find((c) => c.name === 'com.example.components.BootReceiver');
    expect(receiver?.kind).toBe('receiver');
    expect(receiver?.exported).toBe(true);
    expect(receiver?.permission).toBe('android.permission.RECEIVE_BOOT_COMPLETED');

    const provider = result.components.find((c) => c.name === 'com.example.components.FileProvider');
    expect(provider?.kind).toBe('provider');
    expect(provider?.exported).toBe(false);
  });

  it('extracts application info including debuggable and allowBackup', () => {
    const result = decodeAndroidManifest(
      buildManifestFixture({
        tags: [
          { name: 'manifest', attributes: [{ name: 'package', value: 'com.example.app' }] },
          { name: 'application', attributes: [{ name: 'debuggable', value: 'true' }, { name: 'allowBackup', value: 'false' }, { name: 'label', value: 'My App' }] }
        ]
      })
    );

    expect(result.application?.debuggable).toBe(true);
    expect(result.application?.allowBackup).toBe(false);
    expect(result.application?.label).toBe('My App');
  });

  it('returns empty components array when no components are present', () => {
    const result = decodeAndroidManifest(buildManifestFixture());
    expect(result.components).toEqual([]);
  });
  it('finds the Application class, the launcher activity (also through an alias) and extractNativeLibs', () => {
    const result = decodeAndroidManifest(buildManifestFixture({ tags: [
      { name: 'manifest', attributes: [{ name: 'package', value: 'com.example.app' }] },
      { name: 'application', attributes: [{ name: 'name', value: '.App' }, { name: 'extractNativeLibs', value: 'false' }] },
      { name: 'activity', attributes: [{ name: 'name', value: '.Settings' }] },
      { name: 'action', attributes: [{ name: 'name', value: 'android.intent.action.MAIN' }] },
      { name: 'service', attributes: [{ name: 'name', value: '.Sync' }] },
      { name: 'action', attributes: [{ name: 'name', value: 'android.intent.action.MAIN' }] },
      { name: 'category', attributes: [{ name: 'name', value: 'android.intent.category.LAUNCHER' }] },
      { name: 'activity', attributes: [{ name: 'name', value: 'Main' }] },
      { name: 'activity-alias', attributes: [{ name: 'name', value: '.Launcher' }, { name: 'targetActivity', value: '.Main' }] },
      { name: 'action', attributes: [{ name: 'name', value: 'android.intent.action.MAIN' }] },
      { name: 'category', attributes: [{ name: 'name', value: 'android.intent.category.LAUNCHER' }] },
    ] }));
    expect(result.application).toMatchObject({ name: 'com.example.app.App', launcherActivity: 'com.example.app.Main', extractNativeLibs: false });
  });
});
