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
 * Android device data read over ADB (without root): connected devices, system properties,
 * installed apps (`pm list packages`), one app's install record (`dumpsys package`), the
 * kernel's socket tables (`/proc/net/tcp*`, which list the owning app's user id), the screen's
 * interface tree (`uiautomator dump`) and log lines (`logcat -v threadtime`).
 * These are pure parsers; electron/adb.ts runs the commands.
 */

export type AdbDevice = { serial: string; state: string; model?: string; product?: string; device?: string; transport?: string; usb?: string };

export function parseDevices(text: string): AdbDevice[] {
  const out: AdbDevice[] = [];
  for (const line of text.split('\n')) {
    const m = /^(\S+)\s+(device|offline|unauthorized|recovery|sideload|bootloader|no permissions[^]*?|authorizing|connecting)(?:\s+(.*))?$/.exec(line.trim());
    if (!m || line.startsWith('List of devices') || line.startsWith('*')) continue;
    const kv = Object.fromEntries((m[3] ?? '').split(/\s+/).filter((x) => x.includes(':')).map((x) => [x.slice(0, x.indexOf(':')), x.slice(x.indexOf(':') + 1)]));
    out.push({ serial: m[1], state: m[2].trim(), model: kv.model?.replace(/_/g, '-'), product: kv.product, device: kv.device, transport: kv.transport_id, usb: kv.usb });
  }
  return out;
}

/** `getprop` output: "[key]: [value]" per line. */
export function parseProps(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/^\[([^\]]+)\]: \[([^\]]*)\]/gm)) out[m[1]] = m[2];
  return out;
}

export type DeviceInfo = {
  manufacturer: string; model: string; android: string; sdk: number; abis: string[]; securityPatch: string; buildType: string; fingerprint: string;
  debuggable: boolean; bootloaderLocked: boolean | null; verifiedBoot: string; encrypted: string; rooted: boolean;
  findings: Array<{ severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string }>;
};

export function deviceInfo(props: Record<string, string>, opts: { suAvailable?: boolean; now?: Date } = {}): DeviceInfo {
  const p = (k: string) => props[k] ?? '';
  const info: DeviceInfo = {
    manufacturer: p('ro.product.manufacturer'), model: p('ro.product.model'), android: p('ro.build.version.release'), sdk: Number(p('ro.build.version.sdk')) || 0,
    abis: p('ro.product.cpu.abilist').split(',').filter(Boolean), securityPatch: p('ro.build.version.security_patch'), buildType: p('ro.build.type'), fingerprint: p('ro.build.fingerprint'),
    debuggable: p('ro.debuggable') === '1', bootloaderLocked: p('ro.boot.flash.locked') === '' ? null : p('ro.boot.flash.locked') === '1',
    verifiedBoot: p('ro.boot.verifiedbootstate'), encrypted: p('ro.crypto.state'), rooted: !!opts.suAvailable, findings: [],
  };
  const now = opts.now ?? new Date();
  if (info.securityPatch) {
    const months = (now.getTime() - new Date(info.securityPatch).getTime()) / (30.4 * 86400000);
    if (months > 12) info.findings.push({ severity: 'medium', title: `Security patch is ${Math.floor(months / 12)} year(s) old`, detail: `Patch level ${info.securityPatch}. Apps tested here run on a phone with known, fixed Android security holes.` });
  }
  if (info.rooted) info.findings.push({ severity: 'info', title: 'Rooted (su is available)', detail: 'Frida server and file access to every app are possible.' });
  else info.findings.push({ severity: 'info', title: 'Not rooted', detail: 'File Lens works through the ADB shell: installed apps, screens, logs and network sockets. Deeper tracing (Frida) needs an app repackaged with the Frida gadget.' });
  if (info.bootloaderLocked === false) info.findings.push({ severity: 'info', title: 'Bootloader unlocked', detail: 'The system can be modified; results may differ from a stock phone.' });
  if (info.verifiedBoot && info.verifiedBoot !== 'green') info.findings.push({ severity: 'info', title: `Verified boot state: ${info.verifiedBoot}`, detail: 'Not "green": the system is not the manufacturer\'s verified image.' });
  if (info.debuggable) info.findings.push({ severity: 'info', title: 'Debuggable system build', detail: 'ro.debuggable=1: every app can be debugged.' });
  return info;
}

export type InstalledApp = { name: string; apkPath?: string; uid?: number; installer?: string; system: boolean };

/** `pm list packages -f -U [-i]`: "package:<path>=<name> uid:<n> installer=<pkg>". */
export function parsePackageList(text: string, system = false): InstalledApp[] {
  const out: InstalledApp[] = [];
  for (const line of text.split('\n')) {
    const m = /^package:(?:(.+\.apk)=)?([\w.]+)(.*)$/.exec(line.trim());
    if (!m) continue;
    const uid = /uid:(\d+)/.exec(m[3])?.[1];
    const installer = /installer=(\S+)/.exec(m[3])?.[1];
    out.push({ name: m[2], apkPath: m[1], uid: uid ? Number(uid) : undefined, installer: installer && installer !== 'null' ? installer : undefined, system });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export type AppRecord = {
  name: string; uid?: number; versionName?: string; versionCode?: number; minSdk?: number; targetSdk?: number;
  codePath?: string; splits: string[]; primaryCpuAbi?: string; flags: string[]; debuggable: boolean; allowBackup: boolean;
  firstInstall?: string; lastUpdate?: string; installer?: string; dataDir?: string;
  requested: string[]; granted: string[]; denied: string[];
};

/** The "Package [name]" block of `dumpsys package <name>` plus the runtime permission states. */
export function parseDumpsysPackage(text: string, name: string): AppRecord {
  const start = text.indexOf(`Package [${name}]`);
  const block = start >= 0 ? text.slice(start, text.indexOf('\n\n', start) > 0 ? text.indexOf('\n\n', start) : undefined) : '';
  const v = (re: RegExp) => re.exec(block)?.[1];
  const flags = (v(/\n\s+flags=\[ ([^\]]*)\]/) ?? '').trim().split(/\s+/).filter(Boolean);
  const listAfter = (title: string): string[] => {
    const at = block.indexOf(`${title}:`);
    if (at < 0) return [];
    const lines = block.slice(at).split('\n').slice(1);
    const indent = /^(\s*)/.exec(lines[0] ?? '')?.[1].length ?? 0;
    const items: string[] = [];
    for (const l of lines) { if (!l.trim() || (/^(\s*)/.exec(l)?.[1].length ?? 0) < indent || /^\s*[\w ]+:$/.test(l)) break; items.push(l.trim()); }
    return items;
  };
  const perms = new Map<string, boolean>();
  for (const m of text.matchAll(/^\s+([\w.]+): granted=(true|false)/gm)) perms.set(m[1], m[2] === 'true');
  return {
    name, uid: Number(v(/userId=(\d+)/)) || undefined, versionName: v(/versionName=(.+)/)?.trim(), versionCode: Number(v(/versionCode=(\d+)/)) || undefined,
    minSdk: Number(v(/minSdk=(\d+)/)) || undefined, targetSdk: Number(v(/targetSdk=(\d+)/)) || undefined,
    codePath: v(/codePath=(.+)/)?.trim(), splits: (v(/splits=\[([^\]]*)\]/) ?? 'base').split(',').map((s) => s.trim()).filter(Boolean),
    primaryCpuAbi: v(/primaryCpuAbi=(\S+)/)?.replace('null', '') || undefined, flags, debuggable: flags.includes('DEBUGGABLE'), allowBackup: flags.includes('ALLOW_BACKUP'),
    firstInstall: v(/firstInstallTime=(.+)/)?.trim(), lastUpdate: v(/lastUpdateTime=(.+)/)?.trim(), installer: v(/installerPackageName=(\S+)/), dataDir: v(/dataDir=(\S+)/),
    requested: listAfter('requested permissions').map((x) => x.replace(/:.*/, '')),
    granted: [...perms].filter(([, g]) => g).map(([k]) => k).sort(),
    denied: [...perms].filter(([, g]) => !g).map(([k]) => k).sort(),
  };
}

export type Socket = { proto: 'tcp' | 'tcp6' | 'udp' | 'udp6'; local: string; localPort: number; remote: string; remotePort: number; state: string; uid: number };
const TCP_STATES: Record<string, string> = { '01': 'ESTABLISHED', '02': 'SYN_SENT', '03': 'SYN_RECV', '04': 'FIN_WAIT1', '05': 'FIN_WAIT2', '06': 'TIME_WAIT', '07': 'CLOSE', '08': 'CLOSE_WAIT', '09': 'LAST_ACK', '0A': 'LISTEN', '0B': 'CLOSING' };

/** /proc/net addresses are hex in host byte order (little-endian 32-bit words). */
export function decodeAddress(hex: string): string {
  if (hex.length === 8) return [6, 4, 2, 0].map((i) => parseInt(hex.slice(i, i + 2), 16)).join('.');
  const bytes: number[] = [];
  for (let w = 0; w < 4; w++) { const word = hex.slice(w * 8, w * 8 + 8); for (const i of [6, 4, 2, 0]) bytes.push(parseInt(word.slice(i, i + 2), 16)); }
  // IPv4-mapped IPv6 (::ffff:a.b.c.d) is shown as plain IPv4.
  if (bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 255 && bytes[11] === 255) return bytes.slice(12).join('.');
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  return groups.join(':').replace(/(^|:)0(:0)+(:|$)/, '::');
}

/** One /proc/net/{tcp,tcp6,udp,udp6} table. */
export function parseProcNet(text: string, proto: Socket['proto']): Socket[] {
  const out: Socket[] = [];
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 8 || !/^\d+:$/.test(f[0])) continue;
    const [la, lp] = f[1].split(':'), [ra, rp] = f[2].split(':');
    out.push({ proto, local: decodeAddress(la), localPort: parseInt(lp, 16), remote: decodeAddress(ra), remotePort: parseInt(rp, 16), state: proto.startsWith('tcp') ? TCP_STATES[f[3]] ?? f[3] : f[3] === '01' ? 'ESTABLISHED' : 'OPEN', uid: Number(f[7]) });
  }
  return out;
}

export type UiElement = { text: string; desc: string; id: string; cls: string; clickable: boolean; editable: boolean; password: boolean; bounds: string };
export type UiScreen = { package: string; texts: string[]; elements: UiElement[] };

/** `uiautomator dump` XML: the visible elements with their text, description and id. */
export function parseUiDump(xml: string): UiScreen {
  const elements: UiElement[] = [];
  const pkgCount = new Map<string, number>();
  const unesc = (s: string) => s.replace(/&#10;/g, ' ').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const m of xml.matchAll(/<node\b([^>]*?)\/?>/g)) {
    const a = (k: string) => unesc(new RegExp(`\\b${k}="([^"]*)"`).exec(m[1])?.[1] ?? '');
    const pkg = a('package');
    pkgCount.set(pkg, (pkgCount.get(pkg) ?? 0) + 1);
    const el: UiElement = { text: a('text'), desc: a('content-desc'), id: a('resource-id'), cls: a('class').replace(/^android\.(widget|view)\./, ''), clickable: a('clickable') === 'true', editable: /EditText/.test(a('class')), password: a('password') === 'true', bounds: a('bounds') };
    if (el.text || el.desc || el.clickable || el.editable) elements.push(el);
  }
  const pkg = [...pkgCount].sort((x, y) => y[1] - x[1])[0]?.[0] ?? '';
  return { package: pkg, texts: [...new Set(elements.map((e) => e.text || e.desc).filter(Boolean))], elements };
}

export type LogLine = { time: string; pid: number; tid: number; level: string; tag: string; message: string };

/** `logcat -v threadtime`: "MM-DD HH:MM:SS.mmm  PID  TID L Tag: message". */
export function parseLogcat(text: string): LogLine[] {
  const out: LogLine[] = [];
  for (const line of text.split('\n')) {
    const m = /^(\d\d-\d\d \d\d:\d\d:\d\d\.\d+)\s+(\d+)\s+(\d+)\s+([VDIWEF])\s+(.*?)\s*: (.*)$/.exec(line);
    if (m) out.push({ time: m[1], pid: Number(m[2]), tid: Number(m[3]), level: m[4], tag: m[5], message: m[6] });
    else if (out.length && line && !line.startsWith('---------')) out[out.length - 1].message += `\n${line}`;
  }
  return out;
}

/** Crashes and "app not responding" reports for one package in log lines. */
export function crashesIn(lines: LogLine[], pkg: string): string[] {
  const out: string[] = [];
  lines.forEach((l, i) => {
    if (l.tag === 'AndroidRuntime' && /FATAL EXCEPTION/.test(l.message)) {
      const block = lines.slice(i, i + 12).filter((x) => x.tag === 'AndroidRuntime' && x.pid === l.pid).map((x) => x.message).join('\n');
      if (block.includes(pkg)) out.push(block);
    }
    if (l.tag === 'ActivityManager' && /ANR in/.test(l.message) && l.message.includes(pkg)) out.push(l.message);
    if (l.tag === 'DEBUG' && /Fatal signal|Abort message|>>> /.test(l.message) && l.message.includes(pkg)) out.push(l.message);
  });
  return out;
}

/**
 * The activity in front, e.g. "com.termux/com.termux.app.TermuxActivity", from `dumpsys activity
 * activities` (topResumedActivity / mResumedActivity) or, failing that, `dumpsys window` (mCurrentFocus,
 * which is null while no window has focus, e.g. during transitions or in some Compose apps).
 */
export function parseForeground(text: string): string {
  const rec = /(?:topResumedActivity|mResumedActivity|mFocusedApp)[=:]\s*ActivityRecord\{\S+ u\d+ (\S+\/\S+)/.exec(text)?.[1];
  if (rec) return rec;
  return /mCurrentFocus=Window\{\S+ \S+ (\S+\/\S+)\}/.exec(text)?.[1] ?? '';
}
