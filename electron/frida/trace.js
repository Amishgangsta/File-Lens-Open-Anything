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
/* global send, recv, Process, Interceptor, Memory, ptr, NULL, setInterval, DebugSymbol, rpc, NativeFunction */
/**
 * File Lens trace script. It runs inside the app (through the Frida gadget File Lens adds to a
 * copy of it) and reports what the app does: network, files, commands, code loading, crypto,
 * device data it reads, WebView use and messages to other apps. Events with the same key are
 * counted, not repeated; the first one of each keeps a short Java stack trace.
 * Built into trace.bundle.js by scripts/build-frida-agent.mjs (frida-java-bridge is bundled).
 */
import Java from 'frida-java-bridge';

const events = new Map();
let pending = [];
const t0 = Date.now();
let appPackage = '';
let dataDir = '';

function javaStack() {
  try {
    const st = Java.use('android.util.Log').getStackTraceString(Java.use('java.lang.Exception').$new());
    return st.split('\n').slice(1).map((l) => l.trim().replace(/^at /, ''))
      .filter((l) => l && !l.includes('(Native Method)') && !/^(java\.|javax\.|android\.|androidx\.|com\.android\.|dalvik\.|libcore\.|sun\.|kotlin\.|kotlinx\.)/.test(l))
      .slice(0, 6);
  } catch { return []; }
}

/** kind: network | file | command | code | crypto | data | webview | ipc | reflection */
function report(kind, api, detail, opts = {}) {
  const key = `${kind}|${api}|${detail}`;
  const e = events.get(key);
  if (e) { e.count++; e.last = Date.now() - t0; return; }
  const ev = { kind, api, detail, count: 1, first: Date.now() - t0, last: Date.now() - t0, stack: opts.stack ?? (Java.available && opts.java !== false ? javaStack() : []), caller: opts.caller, value: opts.value };
  events.set(key, ev);
  pending.push(ev);
}

setInterval(() => {
  if (!pending.length && !events.size) return;
  const counts = [...events.values()].filter((e) => e.count > 1).map((e) => [`${e.kind}|${e.api}|${e.detail}`, e.count, e.last]);
  send({ type: 'events', events: pending, counts });
  pending = [];
}, 1000);

const hex = (bytes, max = 32) => {
  if (!bytes) return '';
  const out = [];
  for (let i = 0; i < Math.min(bytes.length, max); i++) out.push(((bytes[i] & 0xff) + 0x100).toString(16).slice(1));
  return out.join('') + (bytes.length > max ? '…' : '');
};
const str = (v) => { try { return v === null || v === undefined ? '' : String(v); } catch { return '?'; } };
/** Java's own toString() for any object (wrappers of interface types do not forward toString). */
const jstr = (o) => { try { return o === null || o === undefined ? '' : String(Java.use('java.lang.String').valueOf.overload('java.lang.Object').call(Java.use('java.lang.String'), o)); } catch { return str(o); } };
let accessFn = null;
/** True if the program file exists and can be run (execve walks PATH; failed tries are not reported). */
const runnable = (p) => { try { if (!accessFn) accessFn = new NativeFunction(Process.getModuleByName('libc.so').getExportByName('access'), 'int', ['pointer', 'int']); return accessFn(Memory.allocUtf8String(p), 1) === 0; } catch { return true; } };
const safe = (fn) => { try { fn(); } catch (e) { const m = String(e && e.message ? e.message : e); if (!/ClassNotFoundException|not found|no such/i.test(m)) report('hook-error', 'install', m.slice(0, 200), { java: false }); } };

function hook(cls, method, fn) {
  safe(() => {
    const C = Java.use(cls);
    if (!C[method]) return;
    for (const ov of C[method].overloads) {
      ov.implementation = function (...args) {
        const ret = ov.apply(this, args);
        try { fn.call(this, args, ret, ov); } catch { /* reporting must never break the app */ }
        return ret;
      };
    }
  });
}
const hookBefore = (cls, method, fn) => safe(() => {
  const C = Java.use(cls);
  if (!C[method]) return;
  for (const ov of C[method].overloads) {
    ov.implementation = function (...args) {
      try { fn.call(this, args, ov); } catch { /* ignore */ }
      return ov.apply(this, args);
    };
  }
});

// ── Native: DNS, connections, files, programs, libraries ────────────────────

function sockaddr(p) {
  const family = p.readU16();
  if (family === 2) { const port = (p.add(2).readU8() << 8) | p.add(3).readU8(); const a = p.add(4); return `${a.readU8()}.${a.add(1).readU8()}.${a.add(2).readU8()}.${a.add(3).readU8()}:${port}`; }
  if (family === 10) {
    const port = (p.add(2).readU8() << 8) | p.add(3).readU8();
    const b = new Uint8Array(p.add(8).readByteArray(16));
    if (b.slice(0, 10).every((x) => x === 0) && b[10] === 255 && b[11] === 255) return `${b[12]}.${b[13]}.${b[14]}.${b[15]}:${port}`;
    const g = []; for (let i = 0; i < 16; i += 2) g.push(((b[i] << 8) | b[i + 1]).toString(16));
    return `[${g.join(':')}]:${port}`;
  }
  if (family === 1) return `unix:${p.add(2).readUtf8String() || '@' + (p.add(3).readUtf8String() ?? '')}`;
  return null;
}
const callerModule = (ctx) => { try { return Process.findModuleByAddress(ctx.returnAddress)?.name; } catch { return undefined; } };

function nativeHooks() {
  const libc = Process.getModuleByName('libc.so');
  const at = (name, cb) => safe(() => { const f = libc.findExportByName(name); if (f) Interceptor.attach(f, cb); });
  at('getaddrinfo', { onEnter(a) { const h = a[0].isNull() ? '' : a[0].readUtf8String(); if (h && !/^[\d.:]+$/.test(h)) report('network', 'DNS lookup', h, { caller: callerModule(this), java: false }); } });
  at('android_getaddrinfofornet', { onEnter(a) { const h = a[0].isNull() ? '' : a[0].readUtf8String(); if (h && !/^[\d.:]+$/.test(h)) report('network', 'DNS lookup', h, { caller: callerModule(this), java: false }); } });
  at('connect', {
    onEnter(a) { this.addr = a[1].isNull() ? null : sockaddr(a[1]); },
    onLeave() { if (this.addr && !this.addr.startsWith('unix:')) report('network', 'connect', this.addr, { caller: callerModule(this), java: false }); },
  });
  const fileOpen = (pathArg) => ({
    onEnter(a) {
      const p = a[pathArg].isNull() ? '' : a[pathArg].readUtf8String();
      const flags = a[pathArg + 1].toInt32();
      if (!p || /^\/(proc|sys|dev|system|apex|vendor|product|data\/dalvik-cache|data\/app\/)/.test(p) || p.endsWith('.so') || p.endsWith('.dex') && p.includes('/oat/')) return;
      const write = (flags & 3) !== 0 || (flags & 0x40) !== 0;
      const where = dataDir && p.startsWith(dataDir) ? 'app data' : /^\/(storage|sdcard|mnt)/.test(p) ? 'shared storage' : 'other';
      report('file', write ? 'write' : 'read', p, { caller: callerModule(this), java: false, value: where });
    },
  });
  at('open', fileOpen(0));
  at('openat', fileOpen(1));
  at('unlink', { onEnter(a) { const p = a[0].readUtf8String(); if (p && !p.startsWith('/proc')) report('file', 'delete', p, { java: false, value: dataDir && p.startsWith(dataDir) ? 'app data' : /^\/(storage|sdcard|mnt)/.test(p) ? 'shared storage' : 'other' }); } });
  at('rename', { onEnter(a) { report('file', 'rename', `${a[0].readUtf8String()} → ${a[1].readUtf8String()}`, { java: false }); } });
  at('execve', { onEnter(a) {
    const prog = a[0].readUtf8String(); const args = [];
    if (!runnable(prog)) return;
    for (let i = 0; i < 16; i++) { const s = a[1].add(i * Process.pointerSize).readPointer(); if (s.isNull()) break; args.push(s.readUtf8String()); }
    report('command', 'execve', `${prog} ${args.slice(1).join(' ')}`.trim(), { caller: callerModule(this), java: false });
  } });
  safe(() => {
    const dl = Process.findModuleByName('libdl.so');
    const f = dl && dl.findExportByName('android_dlopen_ext');
    if (f) Interceptor.attach(f, { onEnter(a) { const p = a[0].isNull() ? '' : a[0].readUtf8String(); if (p && !/^\/(system|apex|vendor|odm|product)\//.test(p) && !p.includes('frida-gadget')) report('code', 'native library loaded', p, { java: false }); } });
  });
}

// ── Java ─────────────────────────────────────────────────────────────────────

function javaHooks() {
  // Network (the URL as the app asked for it)
  hook('java.net.URL', 'openConnection', function () { report('network', 'URL.openConnection', str(this.toString())); });
  hookBefore('okhttp3.OkHttpClient', 'newCall', function (a) { safe(() => report('network', 'OkHttp request', `${str(a[0].method())} ${str(a[0].url())}`)); });
  hookBefore('android.webkit.WebView', 'loadUrl', function (a) { report('webview', 'loadUrl', str(a[0]).slice(0, 300)); });
  hookBefore('android.webkit.WebView', 'loadDataWithBaseURL', function (a) { report('webview', 'loadDataWithBaseURL', str(a[0])); });
  hookBefore('android.webkit.WebView', 'evaluateJavascript', function (a) { report('webview', 'evaluateJavascript', str(a[0]).slice(0, 200)); });
  hookBefore('android.webkit.WebView', 'addJavascriptInterface', function (a) { report('webview', 'addJavascriptInterface', `${str(a[1])} → ${str(a[0] && a[0].$className)}`); });
  hookBefore('android.webkit.WebSettings', 'setJavaScriptEnabled', function (a) { if (a[0]) report('webview', 'JavaScript enabled', 'true'); });

  // Commands
  hookBefore('java.lang.Runtime', 'exec', function (a) { report('command', 'Runtime.exec', Array.isArray(a[0]) || (a[0] && a[0].length !== undefined && typeof a[0] !== 'string') ? Array.from(a[0]).join(' ') : str(a[0])); });
  hookBefore('java.lang.ProcessBuilder', 'start', function () { report('command', 'ProcessBuilder.start', jstr(this.command())); });

  // Code loading
  for (const cls of ['dalvik.system.DexClassLoader', 'dalvik.system.PathClassLoader', 'dalvik.system.InMemoryDexClassLoader', 'dalvik.system.DelegateLastClassLoader']) {
    hookBefore(cls, '$init', function (a) { report('code', cls.split('.').pop(), cls.includes('InMemory') ? 'dex from memory' : str(a[0])); });
  }
  // System.load/loadLibrary and Class.forName(String) find their class loader from the caller, so
  // replacing them would make the hook the caller. Their inner methods get the loader as an argument.
  hookBefore('java.lang.Runtime', 'load0', function (a) { report('code', 'System.load', str(a[a.length - 1])); });
  hookBefore('java.lang.Runtime', 'loadLibrary0', function (a) { const n = str(a[a.length - 1]); if (n !== 'frida-gadget') report('code', 'System.loadLibrary', n); });

  // Crypto
  hook('javax.crypto.Cipher', 'getInstance', function (a) { report('crypto', 'Cipher', str(a[0])); });
  hookBefore('javax.crypto.Cipher', 'init', function (a) {
    const mode = { 1: 'encrypt', 2: 'decrypt', 3: 'wrap', 4: 'unwrap' }[a[0]] ?? String(a[0]);
    let key = '';
    safe(() => { const enc = a[1] && a[1].getEncoded ? a[1].getEncoded() : null; if (enc) key = `${enc.length * 8}-bit key ${hex(enc)}`; });
    report('crypto', `Cipher.init (${mode})`, `${str(this.getAlgorithm())}${key ? ` · ${key}` : ''}`);
  });
  hookBefore('javax.crypto.spec.SecretKeySpec', '$init', function (a) { safe(() => { const k = a[0]; const alg = a[a.length - 1]; report('crypto', 'SecretKeySpec', `${str(alg)} ${k.length * 8}-bit key ${hex(k)}`); }); });
  hookBefore('javax.crypto.spec.IvParameterSpec', '$init', function (a) { safe(() => report('crypto', 'IvParameterSpec', `IV ${hex(a[0])}`)); });
  hook('java.security.MessageDigest', 'getInstance', function (a) { report('crypto', 'MessageDigest', str(a[0])); });
  hook('javax.crypto.Mac', 'getInstance', function (a) { report('crypto', 'Mac', str(a[0])); });
  hook('java.security.KeyStore', 'getInstance', function (a) { report('crypto', 'KeyStore', str(a[0])); });

  // Device and personal data
  const tm = 'android.telephony.TelephonyManager';
  for (const m of ['getDeviceId', 'getImei', 'getMeid', 'getSubscriberId', 'getLine1Number', 'getSimSerialNumber', 'getNetworkOperatorName', 'getSimOperator', 'getCellLocation', 'getAllCellInfo']) hookBefore(tm, m, function () { report('data', 'phone identity', `TelephonyManager.${m}`); });
  hook('android.provider.Settings$Secure', 'getString', function (a) { if (str(a[1]) === 'android_id') report('data', 'device id', 'Settings.Secure android_id'); });
  for (const m of ['getLastKnownLocation', 'requestLocationUpdates', 'getCurrentLocation', 'requestSingleUpdate']) hookBefore('android.location.LocationManager', m, function () { report('data', 'location', `LocationManager.${m}`); });
  hookBefore('com.google.android.gms.location.FusedLocationProviderClient', 'getLastLocation', function () { report('data', 'location', 'FusedLocationProviderClient.getLastLocation'); });
  hookBefore('android.content.ContentResolver', 'query', function (a) {
    const uri = str(a[0]);
    if (/contacts|sms|mms|call_log|calendar|media|downloads|telephony|browser|user_dictionary/i.test(uri)) report('data', 'content query', uri);
  });
  hookBefore('android.content.ClipboardManager', 'getPrimaryClip', function () { report('data', 'clipboard', 'read'); });
  hookBefore('android.content.ClipboardManager', 'setPrimaryClip', function () { report('data', 'clipboard', 'write'); });
  hookBefore('android.accounts.AccountManager', 'getAccounts', function () { report('data', 'accounts', 'AccountManager.getAccounts'); });
  hookBefore('android.accounts.AccountManager', 'getAccountsByType', function (a) { report('data', 'accounts', `AccountManager.getAccountsByType ${str(a[0])}`); });
  for (const m of ['getInstalledPackages', 'getInstalledApplications']) hookBefore('android.app.ApplicationPackageManager', m, function () { report('data', 'installed apps', `PackageManager.${m}`); });
  hookBefore('android.media.AudioRecord', 'startRecording', function () { report('data', 'microphone', 'AudioRecord.startRecording'); });
  hookBefore('android.media.MediaRecorder', 'start', function () { report('data', 'microphone or camera', 'MediaRecorder.start'); });
  hookBefore('android.hardware.camera2.CameraManager', 'openCamera', function (a) { report('data', 'camera', `CameraManager.openCamera ${str(a[0])}`); });
  hookBefore('android.net.wifi.WifiManager', 'getConnectionInfo', function () { report('data', 'Wi-Fi', 'WifiManager.getConnectionInfo'); });
  hookBefore('android.net.wifi.WifiManager', 'getScanResults', function () { report('data', 'Wi-Fi', 'WifiManager.getScanResults'); });
  hookBefore('android.bluetooth.BluetoothAdapter', 'getBondedDevices', function () { report('data', 'Bluetooth', 'BluetoothAdapter.getBondedDevices'); });
  hookBefore('android.app.admin.DevicePolicyManager', 'lockNow', function () { report('data', 'device admin', 'DevicePolicyManager.lockNow'); });
  hookBefore('android.telephony.SmsManager', 'sendTextMessage', function (a) { report('data', 'SMS sent', `to ${str(a[0])}`); });

  // Messages to other apps and the system
  hookBefore('android.app.ContextImpl', 'sendBroadcast', function (a) { report('ipc', 'sendBroadcast', str(a[0] && a[0].getAction ? a[0].getAction() : a[0])); });
  hookBefore('android.app.ContextImpl', 'startService', function (a) { report('ipc', 'startService', str(a[0] && a[0].getComponent ? a[0].getComponent() : a[0])); });
  hookBefore('android.app.ContextImpl', 'registerReceiver', function (a) { safe(() => { const f = a[1]; const n = f && f.countActions ? f.countActions() : 0; const acts = []; for (let i = 0; i < n; i++) acts.push(str(f.getAction(i))); report('ipc', 'registerReceiver', acts.join(', ') || '?'); }); });
  hookBefore('android.app.Activity', 'startActivity', function (a) { safe(() => { const i = a[0]; report('ipc', 'startActivity', [str(i.getAction()), str(i.getDataString()), str(i.getComponent())].filter((x) => x && x !== 'null').join(' ')); }); });

  // Preferences written (names only; values only for short strings)
  hookBefore('android.app.SharedPreferencesImpl$EditorImpl', 'putString', function (a) { report('file', 'preference', `${str(a[0])} = ${str(a[1]).slice(0, 80)}`, { java: false }); });

  // Reflection by name
  safe(() => {
    const ov = Java.use('java.lang.Class').forName.overload('java.lang.String', 'boolean', 'java.lang.ClassLoader');
    ov.implementation = function (n, init, loader) {
      try { const name = str(n); if (!/^(java|javax|android|androidx|kotlin|kotlinx|dalvik|libcore|sun|com\.android|org\.json|org\.xml|org\.w3c)\./.test(name)) report('reflection', 'Class.forName', name, { java: false }); } catch { /* ignore */ }
      return ov.call(this, n, init, loader);
    };
  });
}

rpc.exports = { summary: () => [...events.values()] };

safe(() => nativeHooks());
if (Java.available) {
  Java.perform(() => {
    safe(() => {
      const app = Java.use('android.app.ActivityThread').currentApplication();
      if (app) { appPackage = str(app.getPackageName()); dataDir = str(app.getApplicationInfo().dataDir.value); }
    });
    if (!dataDir) safe(() => { const ctx = Java.use('android.app.ActivityThread').currentActivityThread(); appPackage = str(ctx.currentPackageName()); dataDir = `/data/user/0/${appPackage}`; });
    javaHooks();
    send({ type: 'ready', package: appPackage, dataDir, android: Java.androidVersion, pid: Process.id, arch: Process.arch });
  });
} else {
  send({ type: 'ready', package: '', dataDir: '', android: null, pid: Process.id, arch: Process.arch, note: 'Java runtime not available' });
}
void recv; void Memory; void ptr; void NULL; void DebugSymbol;
