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
 * Android devices over ADB, without root: device details, installed apps, pulling an app's APK
 * files, screenshots, the screen's interface tree, and "run and watch": File Lens starts an app
 * and records its screens, the network sockets it opens (from the kernel's socket tables, which
 * name the owning app), its log lines, crashes, and files changed on shared storage.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { promises as dns } from 'node:dns';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import {
  crashesIn, deviceInfo, parseForeground, parseDevices, parseDumpsysPackage, parseLogcat, parsePackageList, parseProcNet, parseProps, parseUiDump,
  type AdbDevice, type AppRecord, type DeviceInfo, type InstalledApp, type LogLine, type Socket, type UiScreen,
} from '../src/core/androidDevice';
import { startTrace, type TraceEvent, type TraceSession } from './fridaGadget';

export function adbPath(): string | null {
  const dirs = [...(process.env.PATH ?? '').split(delimiter), join(homedir(), 'Android', 'Sdk', 'platform-tools'), '/usr/lib/android-sdk/platform-tools', join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk', 'platform-tools')];
  for (const d of dirs) for (const n of process.platform === 'win32' ? ['adb.exe'] : ['adb']) if (d && existsSync(join(d, n))) return join(d, n);
  return null;
}

function run(args: string[], opts: { timeout?: number; buffer?: boolean } = {}): Promise<string | Buffer> {
  const adb = adbPath();
  if (!adb) return Promise.reject(new Error('ADB (Android platform-tools) was not found. Install it and connect a phone with USB debugging on.'));
  return new Promise((resolve, reject) => {
    execFile(adb, args, { timeout: opts.timeout ?? 30000, maxBuffer: 256 * 1024 * 1024, encoding: opts.buffer ? 'buffer' : 'utf8' }, (err, stdout, stderr) => {
      // A shell command's exit status is often just grep finding nothing; adb's own commands (install, pull…) fail for real.
      const text = String(stdout ?? '');
      if (err && (!args.includes('shell') || !text.length)) reject(new Error(String(stderr || text || err.message).trim().slice(0, 500)));
      else resolve(stdout);
    });
  });
}
const sh = (serial: string, cmd: string, timeout?: number) => run(['-s', serial, 'shell', cmd], { timeout }) as Promise<string>;
/** Package names are checked before they go into a shell command. */
function pkgName(p: string): string { if (!/^[A-Za-z][\w]*(\.[\w]+)+$/.test(p)) throw new Error(`Not a package name: ${p}`); return p; }

export async function listDevices(): Promise<AdbDevice[]> {
  return parseDevices(await run(['devices', '-l']) as string);
}

export async function getDeviceInfo(serial: string): Promise<DeviceInfo & { serial: string; storage?: string }> {
  const [props, su, df] = await Promise.all([sh(serial, 'getprop'), sh(serial, 'command -v su || which su || true'), sh(serial, 'df -h /data 2>/dev/null | tail -1').catch(() => '')]);
  const f = df.trim().split(/\s+/);
  return { serial, ...deviceInfo(parseProps(props), { suAvailable: !!su.trim() }), storage: f.length >= 4 ? `${f[3]} free of ${f[1]}` : undefined };
}

export async function listApps(serial: string, system = false): Promise<InstalledApp[]> {
  return parsePackageList(await sh(serial, `pm list packages -f -U -i ${system ? '-s' : '-3'}`), system);
}

export async function appRecord(serial: string, pkg: string): Promise<AppRecord> {
  return parseDumpsysPackage(await sh(serial, `dumpsys package ${pkgName(pkg)}`), pkg);
}

export function deviceRoot(): string { return join(homedir(), 'Documents', 'File Lens', 'Device apps'); }

/** Copies the app's APK files (base and splits) from the phone. */
export async function pullApp(serial: string, pkg: string, root = deviceRoot()): Promise<{ dir: string; files: string[]; base: string; record: AppRecord }> {
  const record = await appRecord(serial, pkg);
  const paths = (await sh(serial, `pm path ${pkgName(pkg)}`)).split('\n').map((l) => l.replace(/^package:/, '').trim()).filter((l) => l.endsWith('.apk'));
  if (!paths.length) throw new Error(`${pkg} has no APK files on the phone.`);
  const dir = join(root, `${pkg}-${(record.versionName ?? String(record.versionCode ?? 'unknown')).replace(/[^\w.-]/g, '_')}`);
  mkdirSync(dir, { recursive: true });
  const files: string[] = [];
  for (const p of paths) {
    const name = p.split('/').pop()!;
    const dest = join(dir, name);
    await run(['-s', serial, 'pull', p, dest], { timeout: 300000 });
    files.push(dest);
  }
  return { dir, files, base: files.find((f) => f.endsWith('/base.apk') || f.endsWith('\\base.apk')) ?? files[0], record };
}

export async function screenshot(serial: string): Promise<Buffer> {
  return run(['-s', serial, 'exec-out', 'screencap', '-p'], { buffer: true, timeout: 20000 }) as Promise<Buffer>;
}

export async function uiDump(serial: string): Promise<{ xml: string; screen: UiScreen }> {
  const out = await sh(serial, 'uiautomator dump /data/local/tmp/fl-ui.xml >/dev/null 2>&1; cat /data/local/tmp/fl-ui.xml', 30000);
  const xml = out.slice(out.indexOf('<?xml') >= 0 ? out.indexOf('<?xml') : 0);
  return { xml, screen: parseUiDump(xml) };
}

/** The window that has focus, e.g. "com.termux/com.termux.app.TermuxActivity". */
async function focused(serial: string): Promise<string> {
  const out = await sh(serial, "dumpsys activity activities 2>/dev/null | grep -m1 -E 'topResumedActivity|mResumedActivity'; dumpsys window 2>/dev/null | grep -m1 mCurrentFocus");
  return parseForeground(out);
}

async function sockets(serial: string): Promise<Socket[]> {
  const out = await sh(serial, 'for f in tcp tcp6 udp udp6; do echo "== $f"; cat /proc/net/$f 2>/dev/null; done');
  const all: Socket[] = [];
  for (const part of out.split(/^== /m).slice(1)) {
    const proto = part.slice(0, part.indexOf('\n')).trim() as Socket['proto'];
    all.push(...parseProcNet(part, proto));
  }
  return all;
}

async function pidsOf(serial: string, pkg: string): Promise<Map<number, string>> {
  const out = await sh(serial, 'ps -A -o PID,NAME 2>/dev/null');
  const m = new Map<number, string>();
  for (const l of out.split('\n')) { const [pid, name] = l.trim().split(/\s+/); if (name === pkg || name?.startsWith(`${pkg}:`)) m.set(Number(pid), name); }
  return m;
}

export type ObservedScreen = { at: number; window: string; image: string; file: string; ui: UiScreen };
export type ObservedConnection = { proto: string; remote: string; port: number; state: string; firstSeen: number; hostname?: string; note?: string };
export type DeviceRun = {
  serial: string; pkg: string; uid?: number; versionName?: string; seconds: number; explore: number; folder: string;
  windows: string[]; screens: ObservedScreen[]; connections: ObservedConnection[]; listening: string[];
  processes: string[]; logLines: number; appLog: LogLine[]; warnings: LogLine[]; crashes: string[];
  /** Files changed on shared storage during the run: in the app's own folder, and elsewhere (any app may have written those). */
  filesChanged: { own: string[]; elsewhere: string[] };
  notes: string[];
  /** Present when the run was traced with Frida through the traceable copy. */
  trace?: { events: TraceEvent[]; errors: string[]; app?: Record<string, unknown> };
};

export type ObserveRequest = { serial: string; pkg: string; seconds?: number; explore?: number; stopAfter?: boolean; trace?: { script: string; runner: string } };

export function runsRoot(): string { return join(homedir(), 'Documents', 'File Lens', 'Device runs'); }

/** Starts the app and watches it. `explore` > 0 adds that many random taps (Android's monkey tool). */
export async function observeApp(req: ObserveRequest, progress: (msg: string) => void = () => {}): Promise<DeviceRun> {
  const { serial } = req;
  const pkg = pkgName(req.pkg);
  const seconds = Math.max(5, Math.min(300, Math.floor(req.seconds ?? 30)));
  const explore = Math.max(0, Math.min(2000, Math.floor(req.explore ?? 0)));
  const rec = await appRecord(serial, pkg);
  if (!rec.uid) throw new Error(`${pkg} is not installed on the phone.`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const folder = join(runsRoot(), pkg, stamp);
  mkdirSync(folder, { recursive: true });
  const notes: string[] = [];

  const since = (await sh(serial, 'date "+%m-%d %H:%M:%S.000"')).trim();
  await sh(serial, 'touch /data/local/tmp/fl-mark; sleep 1');
  await sh(serial, `am force-stop ${pkg}`);
  progress('Starting the app…');
  let tracer: TraceSession | null = null;
  let forward: number | null = null;
  if (req.trace) {
    if (!(await hasGadget(serial, pkg))) throw new Error(`The installed ${pkg} is not the traceable copy. Install the traceable copy first.`);
    forward = Number((await run(['-s', serial, 'forward', 'tcp:0', 'tcp:27042']) as string).trim());
    if (!forward) throw new Error('Could not forward a port to the phone.');
  }
  const launch = await sh(serial, `monkey -p ${pkg} -c android.intent.category.LAUNCHER 1 2>&1`);
  if (req.trace && forward) {
    progress('Attaching Frida…');
    tracer = await startTrace(forward, req.trace.script, req.trace.runner);
    try { await Promise.race([tracer.attached, new Promise((_, rej) => setTimeout(() => rej(new Error('Frida did not attach within 30 s.')), 30000))]); }
    catch (e) { await tracer.stop().catch(() => undefined); await run(['-s', serial, 'forward', '--remove', `tcp:${forward}`]).catch(() => ''); await sh(serial, `am force-stop ${pkg}`).catch(() => ''); throw e; }
    notes.push('Traced with Frida: the app was started paused and resumed once the trace script was loaded, so its startup is included.');
  }
  if (/No activities found|aborted/i.test(launch)) notes.push('The app has no launcher screen; it was not started by File Lens.');
  const t0 = Date.now();
  if (explore) {
    // Runs alongside the watching loop; --pct-syskeys 0 and --pct-appswitch 0 keep it inside the app.
    void sh(serial, `monkey -p ${pkg} --throttle 600 --pct-syskeys 0 --pct-appswitch 0 --pct-anyevent 0 -s ${Date.now() % 100000} ${explore} >/dev/null 2>&1`, (seconds + 30) * 1000).catch(() => {});
    notes.push(`${explore} random taps and swipes were made inside the app (Android's monkey tool).`);
  }

  const windows: string[] = [];
  const screens: ObservedScreen[] = [];
  const conns = new Map<string, ObservedConnection>();
  const listening = new Set<string>();
  const procs = new Map<number, string>();
  let lastWindow = '', lastTexts = '';
  const capture = async (window: string) => {
    if (screens.length >= 16) return;
    const [png, ui] = await Promise.all([screenshot(serial), uiDump(serial).catch(() => ({ xml: '', screen: { package: '', texts: [], elements: [] } as UiScreen }))]);
    const file = join(folder, `screen-${screens.length + 1}.png`);
    writeFileSync(file, png);
    if (ui.xml) writeFileSync(join(folder, `screen-${screens.length + 1}.xml`), ui.xml);
    screens.push({ at: Math.round((Date.now() - t0) / 100) / 10, window, image: `data:image/png;base64,${png.toString('base64')}`, file, ui: ui.screen });
    lastTexts = ui.screen.texts.join('|');
  };
  await new Promise((r) => setTimeout(r, 2500));
  let lastShot = 0;
  while (Date.now() - t0 < seconds * 1000) {
    const [win, socks, pids] = await Promise.all([focused(serial).catch(() => ''), sockets(serial).catch(() => [] as Socket[]), pidsOf(serial, pkg).catch(() => new Map<number, string>())]);
    for (const [pid, name] of pids) procs.set(pid, name);
    const elapsed = Math.round((Date.now() - t0) / 100) / 10;
    for (const s of socks) {
      if (s.uid !== rec.uid) continue;
      if (req.trace && (s.localPort === 27042 || s.remotePort === 27042)) continue; // Frida's own connection to the gadget
      if (s.state === 'LISTEN' || (s.proto.startsWith('udp') && s.remotePort === 0)) { listening.add(`${s.proto} ${s.local}:${s.localPort}`); continue; }
      if (s.remotePort === 0) continue;
      const key = `${s.proto}|${s.remote}|${s.remotePort}`;
      const c = conns.get(key);
      if (!c) conns.set(key, { proto: s.proto, remote: s.remote, port: s.remotePort, state: s.state, firstSeen: elapsed, note: s.proto.startsWith('udp') && s.remotePort === 443 ? 'QUIC (HTTP/3)' : s.remotePort === 53 ? 'DNS' : s.remotePort === 853 ? 'DNS over TLS' : undefined });
      else if (s.state === 'ESTABLISHED') c.state = s.state;
    }
    if (win && win !== lastWindow) { windows.push(win); lastWindow = win; }
    // A screenshot when the window changes, and every ~8 s if the visible text changed.
    if (win.startsWith(`${pkg}/`) || win.includes(pkg)) {
      const changedWindow = windows[windows.length - 1] === win && screens.every((s) => s.window !== win);
      if (changedWindow || Date.now() - lastShot > 8000) {
        progress(`Recording ${win.split('/').pop()}…`);
        const before = lastTexts;
        await capture(win);
        lastShot = Date.now();
        if (!changedWindow && lastTexts === before && screens.length > 1) { screens.pop(); }
      }
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (!screens.length) await capture(await focused(serial).catch(() => ''));

  let trace: DeviceRun['trace'];
  if (tracer) {
    progress('Collecting the Frida trace…');
    const r = await tracer.stop();
    trace = { events: r.events, errors: r.errors, app: r.ready };
    if (forward) await run(['-s', serial, 'forward', '--remove', `tcp:${forward}`]).catch(() => '');
  }
  progress('Reading the log and shared storage…');
  const log = parseLogcat(await sh(serial, `logcat -d -v threadtime -T '${since}'`, 60000).catch(() => ''));
  const pidSet = new Set(procs.keys());
  const appLog = log.filter((l) => pidSet.has(l.pid));
  const crashes = crashesIn(log, pkg);
  const changed = (await sh(serial, 'find /sdcard/ -newer /data/local/tmp/fl-mark -type f 2>/dev/null | head -500', 60000).catch(() => '')).split('\n').map((l) => l.trim()).filter(Boolean);
  const ownDir = `/Android/data/${pkg}/`, ownMedia = `/Android/media/${pkg}/`;
  const filesChanged = { own: changed.filter((f) => f.includes(ownDir) || f.includes(ownMedia)), elsewhere: changed.filter((f) => !f.includes(ownDir) && !f.includes(ownMedia)) };
  if (req.stopAfter !== false) await sh(serial, `am force-stop ${pkg}`).catch(() => {});
  if (!procs.size) notes.push('No process of the app was seen running.');
  notes.push('Network: sockets are sampled about once a second from the phone\'s kernel tables, so very short connections can be missed; host names are reverse lookups done on this computer and may differ from the name the app asked for.');

  progress('Looking up host names…');
  const connections = [...conns.values()].sort((a, b) => a.firstSeen - b.firstSeen);
  await Promise.all(connections.map(async (c) => {
    if (/^(127\.|::1$|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(c.remote)) return;
    try { c.hostname = (await Promise.race([dns.reverse(c.remote), new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]))[0]; } catch { /* no reverse name */ }
  }));

  const result: DeviceRun = {
    serial, pkg, uid: rec.uid, versionName: rec.versionName, seconds, explore, folder, windows, screens, connections, listening: [...listening],
    processes: [...new Set(procs.values())], logLines: log.length, appLog: appLog.slice(-800), warnings: appLog.filter((l) => l.level === 'W' || l.level === 'E' || l.level === 'F').slice(-200),
    crashes, filesChanged, notes, trace,
  };
  writeFileSync(join(folder, 'run.json'), JSON.stringify({ ...result, screens: result.screens.map(({ image: _i, ...s }) => { void _i; return s; }) }, null, 1));
  return result;
}

export async function installApks(serial: string, files: string[]): Promise<string> {
  const args = files.length > 1 ? ['-s', serial, 'install-multiple', '-r', ...files] : ['-s', serial, 'install', '-r', files[0]];
  const out = await run(args, { timeout: 600000 }) as string;
  if (/Failure \[|failed to install/i.test(out) || !/\bSuccess\b/.test(out)) throw new Error(out.trim().slice(0, 500));
  return out;
}

export async function uninstallApp(serial: string, pkg: string): Promise<string> {
  const out = await run(['-s', serial, 'uninstall', pkgName(pkg)], { timeout: 120000 }) as string;
  if (!/\bSuccess\b/.test(out)) throw new Error(out.trim().slice(0, 500) || 'Removing the app failed.');
  return out;
}

/** True when the installed app contains the Frida gadget (File Lens's traceable copy). */
export async function hasGadget(serial: string, pkg: string): Promise<boolean> {
  const paths = (await sh(serial, `pm path ${pkgName(pkg)}`)).split('\n').map((l) => l.replace(/^package:/, '').trim()).filter((l) => l.endsWith('.apk'));
  for (const p of paths) {
    if (!/^[\w/.~=+-]+$/.test(p)) continue;
    if ((await sh(serial, `unzip -l '${p}' 2>/dev/null | grep -c libfrida-gadget.so`).catch(() => '0')).trim() !== '0') return true;
  }
  return false;
}

/** The phone's apps, and where it keeps each one. Android gives an app a new place whenever it is installed or updated. */
async function appPlaces(serial: string): Promise<Map<string, string>> {
  const found = (await sh(serial, 'pm list packages -f')).split('\n').map((l) => /^package:(.+)=([\w.]+)$/.exec(l.trim()));
  return new Map(found.flatMap((m) => (m ? [[m[2], m[1]]] : [])));
}

/**
 * Installs APK files. When the app is installed with a different signature (the original versus
 * the traceable copy), Android refuses to update it; with `replace` File Lens removes the installed
 * app first, which deletes its data on the phone. `pkg` null: the files were not opened to look for
 * the app's name (Clean room), so only what the phone itself says about it counts.
 */
export async function installReplacing(serial: string, pkg: string | null, files: string[], replace: boolean): Promise<{ package?: string; removedFirst: boolean; output: string }> {
  const before = await appPlaces(serial);
  const put = async (removedFirst: boolean) => {
    const output = await installApks(serial, files); if (pkg) return { package: pkg, removedFirst, output };
    const moved = [...await appPlaces(serial)].filter(([name, place]) => before.get(name) !== place);
    return { package: moved.length === 1 ? moved[0][0] : undefined, removedFirst, output };
  };
  try { return await put(false); } catch (e) {
    const why = String(e); if (!/UPDATE_INCOMPATIBLE|signatures do not match|INSTALL_FAILED_VERSION_DOWNGRADE/i.test(why)) throw e;
    const app = pkg ?? /package ([\w.]+) signatures do not match/i.exec(why)?.[1];
    if (!app) throw new Error(`The phone has this app in a version that has to be removed first, but it doesn't say which app that is. Remove it on the phone, or switch to Deep: then File Lens reads the app's name in the file. (${why.replace(/^Error: /, '').slice(0, 200)})`, { cause: e });
    if (!before.has(app)) throw e;
    if (!replace) throw new Error(`REPLACE_NEEDED: ${app} is installed with a different signature. Installing this copy means removing the installed app first, which deletes its data on the phone.`, { cause: e });
    await uninstallApp(serial, app);
    return put(true);
  }
}
