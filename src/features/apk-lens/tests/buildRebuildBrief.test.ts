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
import { buildRebuildBrief, parseActivities, rebuildBriefToMarkdown, resolveStringRef } from '../lib/buildRebuildBrief';
import type { ApkReport } from '../types/apkTypes';

const MANIFEST = [
  '<manifest package="com.example.chat">',
  '<application android:label="@com.example.chat:string/app_name">',
  '<activity android:name="com.example.chat.SplashActivity" android:exported="true">',
  '<intent-filter>',
  '<action android:name="android.intent.action.MAIN">',
  '<category android:name="android.intent.category.LAUNCHER">',
  '</intent-filter>',
  '<intent-filter>',
  '<action android:name="android.intent.action.VIEW">',
  '<data android:scheme="https" android:host="chat.example.com" android:pathPrefix="/r">',
  '</intent-filter>',
  '</activity>',
  '<activity android:name="com.example.chat.RoomActivity">',
  '<service android:name="com.example.chat.PushService">',
  '<intent-filter>',
  '<data android:scheme="ignored" android:host="not.an.activity">',
  '</intent-filter>',
  '<activity android:name="com.google.android.gms.common.api.GoogleApiActivity">',
].join('\n');

function report(): ApkReport {
  const entries = [
    { id: 1, typeName: 'string', keyName: 'app_name', value: '"Example Chat"', kind: 'string' as const },
    { id: 2, typeName: 'string', keyName: 'room_title', value: '"Your rooms"', kind: 'string' as const },
    { id: 3, typeName: 'string', keyName: 'abc_action_mode_done', value: '"Done"', kind: 'string' as const },
    { id: 4, typeName: 'color', keyName: 'brand_teal', value: '#00a39d', kind: 'color' as const },
    { id: 5, typeName: 'layout', keyName: 'activity_room', value: '"res/x1.xml"', kind: 'string' as const },
  ];
  const cls = (name: string) => ({ name, descriptor: `L${name.replace(/\./g, '/')};`, accessFlags: 1, accessFlagsLabel: 'public', interfaces: [], directMethods: [], virtualMethods: [] });
  return {
    fileName: 'example.apk', fileSize: 1, generatedAt: '', fileCount: 0, warnings: [], folderGroups: [],
    entries: [{ path: 'res/big.webp', name: 'big.webp', folder: 'res', size: 200_000, compressedSize: 1, category: 'resource', isDirectory: false }],
    manifest: { exists: true, status: 'decoded', note: '', packageName: 'com.example.chat', versionName: '1.2', versionCode: 12, minSdkVersion: 26, targetSdkVersion: 34, decodedXmlText: MANIFEST, decodeWarnings: [], application: { label: '@com.example.chat:string/app_name' }, components: [] },
    permissions: [{ name: 'android.permission.CAMERA' }, { name: 'android.permission.RECORD_AUDIO' }],
    dex: { files: [], totalSize: 0, decodedFiles: [{
      status: 'decoded', warnings: [], fileName: 'classes.dex', version: '035', fileSize: 1, stringCount: 0, typeCount: 0, methodCount: 0, classCount: 3,
      classes: [cls('com.example.chat.room.RoomViewModel'), cls('com.example.chat.room.RoomScreen'), cls('com.bumptech.glide.Glide')],
      likelyStrings: ['https://api.chatapp.io/v1/rooms', 'http://www.w3.org/2000/svg'], referencedTypes: [], stringRefs: {}, typeRefs: {},
      apiCalls: {}, apiCallCounts: {}, codeScan: { methodsWithCode: 0, methodsScanned: 0, incomplete: 0 },
    }] },
    nativeLibraries: { files: [{ path: 'lib/arm64-v8a/libavcodec.so', name: 'libavcodec.so', folder: 'lib/arm64-v8a', size: 1, compressedSize: 1, category: 'native-lib', isDirectory: false }], totalSize: 1, architectures: ['arm64-v8a'], elfFiles: [] },
    resources: { status: 'decoded', warnings: [], packageCount: 1, packages: [{ packageId: 0x7f, packageName: 'com.example.chat', typeCount: 4, keyCount: 5, entryCount: 5, entries }] },
  } as unknown as ApkReport;
}

const section = (id: string) => buildRebuildBrief(report()).sections.find((s) => s.id === id)!;

describe('buildRebuildBrief', () => {
  it('reads activities, the launcher and deep links, ignoring services', () => {
    const acts = parseActivities(MANIFEST);
    expect(acts.map((a) => a.name)).toEqual([
      'com.example.chat.SplashActivity', 'com.example.chat.RoomActivity', 'com.google.android.gms.common.api.GoogleApiActivity',
    ]);
    expect(acts[0]).toMatchObject({ launcher: true, deepLinks: ['https://chat.example.com/r'] });
    expect(acts[1]).toMatchObject({ launcher: false, deepLinks: [] });
  });

  it('resolves the app name through the resource table', () => {
    expect(resolveStringRef(report(), '@com.example.chat:string/app_name')).toBe('Example Chat');
    expect(buildRebuildBrief(report()).appName).toBe('Example Chat');
  });

  it('lists only the app\'s own screens, text and colours', () => {
    expect(section('screens').items.map((i) => i.label)).toEqual(['.SplashActivity', '.RoomActivity', 'activity_room']);
    expect(section('text').items.map((i) => i.label)).toEqual(['Example Chat', 'Your rooms']);
    expect(section('colours').items).toEqual([{ label: '#00a39d', detail: 'brand_teal', source: 'resources.arsc color/brand_teal' }]);
  });

  it('derives features, capabilities, SDKs, servers and native libraries with their sources', () => {
    expect(section('features').items).toEqual([{ label: 'com.example.chat.room', detail: '2 classes', source: 'DEX class names' }]);
    expect(section('capabilities').items.map((i) => i.label)).toEqual(['Takes photos or video with the camera', 'Records audio (voice messages, calls or live audio)']);
    expect(section('sdks').items[0].label).toBe('Glide — image loading');
    expect(section('endpoints').items.map((i) => i.label)).toEqual(['api.chatapp.io']);
    expect(section('native').items[0]).toMatchObject({ label: 'libavcodec.so', detail: 'FFmpeg audio/video processing' });
  });

  it('says first that parts were not read, so that an empty section does not pass for nothing', () => {
    const r = { ...report(), security: { findings: [{ id: 'not-read', locations: ['resources.arsc: not read: too large'] }] } } as unknown as ApkReport;
    expect(buildRebuildBrief(r).unknowns[0]).toMatch(/not read, .*resources\.arsc: not read/);
  });

  it('writes Markdown with the builder rules and sources', () => {
    const md = rebuildBriefToMarkdown(buildRebuildBrief(report()));
    expect(md).toContain('# Build brief: Example Chat');
    expect(md).toContain("Never copy the original's code; write your own.");
    expect(md).toContain('_(source: resources.arsc string/room_title)_');
  });
});
