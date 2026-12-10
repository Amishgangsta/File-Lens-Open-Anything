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
/** Android app manifest: identity, SDK levels, permissions, exposed components and risky settings. */
import { readZip, readZipEntry } from './zip-entries';
import { parseAxml, walk, type XmlElement } from '../core/axml';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

const DANGEROUS = /\.(CAMERA|RECORD_AUDIO|ACCESS_FINE_LOCATION|ACCESS_COARSE_LOCATION|ACCESS_BACKGROUND_LOCATION|READ_CONTACTS|READ_SMS|SEND_SMS|READ_CALL_LOG|READ_PHONE_STATE|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|READ_MEDIA_IMAGES|READ_MEDIA_VIDEO|BODY_SENSORS|POST_NOTIFICATIONS|SYSTEM_ALERT_WINDOW|REQUEST_INSTALL_PACKAGES|QUERY_ALL_PACKAGES|MANAGE_EXTERNAL_STORAGE|BIND_DEVICE_ADMIN|FOREGROUND_SERVICE_CAMERA|FOREGROUND_SERVICE_LOCATION|USE_FULL_SCREEN_INTENT)$/;

export type ManifestSummary = { pkg: string; versionName?: string; versionCode?: string; minSdk?: string; targetSdk?: string; permissions: string[]; components: { kind: string; name: string; exported: boolean; why: string; permission?: string }[]; app: Record<string, string> };

export function readManifest(apkPath: string): ManifestSummary {
  const { entries } = readZip(apkPath);
  const e = entries.find((x) => x.name === 'AndroidManifest.xml');
  if (!e) throw new Error('no AndroidManifest.xml in package');
  const root = parseAxml(readZipEntry(apkPath, e));
  const all = [...walk(root)];
  const sdk = all.find((x) => x.name === 'uses-sdk')?.attrs ?? {};
  const app = all.find((x) => x.name === 'application')?.attrs ?? {};
  const pkg = root.attrs.package ?? '?';
  const full = (n: string) => (n.startsWith('.') ? pkg + n : n);
  const targetSdk = Number(sdk.targetSdkVersion ?? 0);
  const components = all.filter((x) => ['activity', 'activity-alias', 'service', 'receiver', 'provider'].includes(x.name)).map((c: XmlElement) => {
    const hasFilter = c.children.some((k) => k.name === 'intent-filter');
    let exported: boolean, why: string;
    if (c.attrs.exported !== undefined) { exported = c.attrs.exported === 'true'; why = 'android:exported set'; }
    else if (c.name === 'provider') { exported = targetSdk < 17; why = 'provider default for target SDK ' + targetSdk; }
    else { exported = hasFilter; why = hasFilter ? 'has an intent filter and no android:exported' : 'no intent filter'; }
    return { kind: c.name, name: full(c.attrs.name ?? '?'), exported, why, permission: c.attrs.permission };
  });
  return {
    pkg, versionName: root.attrs.versionName, versionCode: root.attrs.versionCode, minSdk: sdk.minSdkVersion, targetSdk: sdk.targetSdkVersion,
    permissions: all.filter((x) => x.name === 'uses-permission' || x.name === 'uses-permission-sdk-23').map((x) => x.attrs.name ?? '?'),
    components, app,
  };
}

export const androidManifest: Plugin = {
  id: 'android-manifest',
  name: 'Android manifest',
  version: '0.1.0',
  describes: 'What the app says about itself to Android: its name and version, which permissions it asks for, which parts other apps can reach, and settings that weaken security (debuggable, backups, plain-HTTP traffic).',
  auto: true,
  handles: (t) => /\.(apk|xapk)$/i.test(t.ref.name) || (t.head.length >= 4 && t.head.readUInt32LE(0) === 0x04034b50 && t.head.includes(Buffer.from('AndroidManifest.xml'))),
  async run(t) {
    const m = readManifest(t.casePath);
    const mk = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'android-manifest', e);
    const ev: Evidence[] = [];
    const src = 'AndroidManifest.xml';
    ev.push(mk({ operation: 'app-identity', observation: `Package ${m.pkg}, version ${m.versionName ?? '?'} (code ${m.versionCode ?? '?'}), min SDK ${m.minSdk ?? '?'}, target SDK ${m.targetSdk ?? '?'}`, source: src }));
    for (const p of m.permissions) ev.push(mk({ operation: 'permission', observation: `Asks for ${p}${DANGEROUS.test(p) ? ' (sensitive)' : ''}`, source: src }));
    for (const c of m.components.filter((x) => x.exported)) {
      ev.push(mk({ operation: 'exported-component', observation: `${c.kind} ${c.name} can be started by other apps (${c.why})${c.permission ? `, protected by ${c.permission}` : ', no permission required'}`, source: src, confidence: c.why === 'android:exported set' ? 'observed' : 'derived' }));
    }
    const a = m.app;
    if (a.debuggable === 'true') ev.push(mk({ operation: 'risky-setting', observation: 'android:debuggable="true" — a debugger can attach to this build', source: src }));
    if (a.allowBackup !== 'false') ev.push(mk({ operation: 'risky-setting', observation: `App data can be copied by Android backup (allowBackup ${a.allowBackup ?? 'not set, defaults to true'})`, source: src, confidence: a.allowBackup ? 'observed' : 'derived' }));
    if (a.usesCleartextTraffic === 'true') ev.push(mk({ operation: 'risky-setting', observation: 'usesCleartextTraffic="true" — plain HTTP allowed', source: src }));
    if (a.networkSecurityConfig) ev.push(mk({ operation: 'setting', observation: `Network security config: ${a.networkSecurityConfig}`, source: src }));
    return { evidence: ev, summary: `${m.pkg} ${m.versionName ?? ''}: ${m.permissions.length} permissions, ${m.components.filter((c) => c.exported).length} reachable components` };
  },
};
