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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crashesIn, decodeAddress, deviceInfo, parseDevices, parseDumpsysPackage, parseLogcat, parsePackageList, parseProcNet, parseProps, parseUiDump } from './androidDevice';

// Real output captured from a Samsung Galaxy S10 (Android 12) over ADB; the serial is replaced.
const data = (f: string) => readFileSync(join(__dirname, 'testdata', 'adb', f), 'utf8');

describe('Android device parsers (real ADB output)', () => {
  it('reads adb devices -l', () => {
    const d = parseDevices(data('devices.txt'));
    expect(d).toEqual([expect.objectContaining({ serial: 'TESTSERIAL01', state: 'device', model: 'SM-G973U1', product: 'beyond1qlteue', device: 'beyond1q' })]);
    expect(parseDevices('List of devices attached\nABC123\tunauthorized usb:1-1 transport_id:3\n')).toEqual([expect.objectContaining({ serial: 'ABC123', state: 'unauthorized' })]);
  });

  it('reads system properties into device details', () => {
    const info = deviceInfo(parseProps(data('getprop-sample.txt')), { suAvailable: false, now: new Date('2026-12-01') });
    expect(info).toMatchObject({ manufacturer: 'samsung', model: 'SM-G973U1', android: '12', sdk: 31, securityPatch: '2023-03-01', bootloaderLocked: true, verifiedBoot: 'green', rooted: false, debuggable: false });
    expect(info.abis).toEqual(['arm64-v8a', 'armeabi-v7a', 'armeabi']);
    expect(info.findings.map((f) => f.title)).toEqual(['Security patch is 3 year(s) old', 'Not rooted']);
  });

  it('reads pm list packages -f -U', () => {
    const apps = parsePackageList(data('packages.txt'));
    expect(apps.map((a) => [a.name, a.uid])).toEqual([['com.lockwitness.app', 10484], ['com.termux', 10003], ['local.phone.models', 10006]]);
    expect(apps[1].apkPath).toMatch(/^\/data\/app\/.*com\.termux-.*\/base\.apk$/);
    expect(parsePackageList('package:/data/app/x/base.apk=com.example.app uid:10200 installer=com.android.vending')[0]).toMatchObject({ name: 'com.example.app', uid: 10200, installer: 'com.android.vending' });
  });

  it('reads dumpsys package (values checked by hand against the same output)', () => {
    const r = parseDumpsysPackage(data('dumpsys-termux.txt'), 'com.termux');
    expect(r).toMatchObject({ uid: 10003, versionName: '0.118.3', versionCode: 1002, minSdk: 24, targetSdk: 28, primaryCpuAbi: 'arm64-v8a', debuggable: false, firstInstall: '2026-11-26 21:05:40', dataDir: '/data/user/0/com.termux' });
    expect(r.splits).toEqual(['base']);
    expect(r.requested).toHaveLength(17);
    expect(r.requested).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(r.granted).toHaveLength(9);
    expect(r.granted).toContain('android.permission.READ_EXTERNAL_STORAGE');
    expect(r.denied).toEqual(['android.permission.ACCESS_MEDIA_LOCATION']);
  });

  it('decodes /proc/net addresses', () => {
    expect(decodeAddress('9432A8C0')).toBe('192.168.50.148');
    expect(decodeAddress('7798FB8E')).toBe('142.251.152.119');
    expect(decodeAddress('0000000000000000FFFF00009432A8C0')).toBe('192.168.50.148');
    expect(decodeAddress('00000000000000000000000001000000')).toBe('::1');
  });

  it('reads the socket tables and finds the app by its user id', () => {
    const text = data('proc-net.txt');
    const parts = text.split(/^== /m).slice(1);
    const all = parts.flatMap((p) => parseProcNet(p, p.slice(0, p.indexOf('\n')).trim() as 'tcp'));
    const chrome = all.filter((s) => s.uid === 10189);
    expect(chrome.length).toBeGreaterThan(2);
    expect(chrome.find((s) => s.remote === '142.251.152.119')).toMatchObject({ proto: 'tcp', remotePort: 443, state: 'ESTABLISHED', local: '192.168.50.148' });
    expect(chrome.some((s) => s.proto === 'udp' && s.remotePort === 443)).toBe(true);
  });

  it('reads a uiautomator dump', () => {
    const ui = parseUiDump(data('ui.xml'));
    expect(ui.package).toBe('com.android.settings');
    expect(ui.texts).toContain('Settings');
    expect(ui.elements.some((e) => e.clickable)).toBe(true);
  });

  it('reads logcat threadtime lines and finds the app\'s crash', () => {
    const log = parseLogcat([
      '12-01 11:02:03.100  4321  4321 I ActivityManager: Start proc 9876:com.example.app/u0a200 for top-activity',
      '12-01 11:02:04.200  9876  9876 E AndroidRuntime: FATAL EXCEPTION: main',
      '12-01 11:02:04.200  9876  9876 E AndroidRuntime: Process: com.example.app, PID: 9876',
      '12-01 11:02:04.200  9876  9876 E AndroidRuntime: java.lang.NullPointerException: boom',
      '12-01 11:02:04.200  9876  9876 E AndroidRuntime: \tat com.example.app.Main.onCreate(Main.java:12)',
      '12-01 11:02:05.000  1111  1122 W Other   : something else',
    ].join('\n'));
    expect(log).toHaveLength(6);
    expect(log[5]).toMatchObject({ pid: 1111, tid: 1122, level: 'W', tag: 'Other', message: 'something else' });
    const crashes = crashesIn(log, 'com.example.app');
    expect(crashes).toHaveLength(1);
    expect(crashes[0]).toContain('NullPointerException');
    expect(crashesIn(log, 'com.other.app')).toHaveLength(0);
  });
});
