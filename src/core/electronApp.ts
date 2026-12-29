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
 * Electron desktop apps: the app.asar archive (an index in JSON followed by the files),
 * Electron's "fuses" (security switches baked into the Electron binary), and settings in
 * the app's own JavaScript that weaken Electron's protections.
 */
import { scanScriptSecrets } from './website';

export type AsarEntry = { path: string; size: number; offset: number; unpacked: boolean; executable: boolean };
export type AsarIndex = { dataOffset: number; files: AsarEntry[]; folders: number };

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Bytes needed to read the asar index: call with the first 16 bytes. */
export function asarIndexLength(head: Uint8Array): number {
  if (head.length < 16 || u32(head, 0) !== 4) throw new Error('Not an asar archive.');
  return 16 + u32(head, 12);
}

/** Parses the asar index from the start of the archive. */
export function parseAsarIndex(b: Uint8Array): AsarIndex {
  if (b.length < 16 || u32(b, 0) !== 4) throw new Error('Not an asar archive.');
  const headerSize = u32(b, 4);
  const jsonLen = u32(b, 12);
  if (16 + jsonLen > b.length) throw new Error('The asar index is cut short.');
  const root = JSON.parse(new TextDecoder().decode(b.subarray(16, 16 + jsonLen))) as { files?: Record<string, unknown> };
  const files: AsarEntry[] = [];
  let folders = 0;
  const walk = (node: { files?: Record<string, unknown> }, prefix: string) => {
    for (const [name, raw] of Object.entries(node.files ?? {})) {
      const e = raw as { files?: Record<string, unknown>; size?: number; offset?: string; unpacked?: boolean; executable?: boolean; link?: string };
      const path = `${prefix}/${name}`;
      if (e.files) { folders++; walk(e, path); continue; }
      if (e.link) continue;
      files.push({ path, size: Number(e.size ?? 0), offset: Number(e.offset ?? 0), unpacked: !!e.unpacked, executable: !!e.executable });
    }
  };
  walk(root, '');
  return { dataOffset: 8 + headerSize, files, folders };
}

// ── Fuses ───────────────────────────────────────────────────────────────────

export const FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
const FUSE_NAMES = ['RunAsNode', 'EnableCookieEncryption', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments', 'EnableEmbeddedAsarIntegrityValidation', 'OnlyLoadAppFromAsar', 'LoadBrowserProcessSpecificV8Snapshot', 'GrantFileProtocolExtraPrivileges', 'WasmTrapHandlers'];
export type Fuses = { version: number; fuses: Array<{ name: string; state: 'enabled' | 'disabled' | 'removed' | 'unknown' }> };

/** Reads the fuse wire that follows the sentinel: version byte, count byte, then '0'/'1'/'r' per fuse. */
export function readFusesAt(b: Uint8Array, sentinelAt: number): Fuses {
  const o = sentinelAt + FUSE_SENTINEL.length;
  const version = b[o], count = b[o + 1];
  const fuses: Fuses['fuses'] = [];
  for (let i = 0; i < count && o + 2 + i < b.length; i++) {
    const c = String.fromCharCode(b[o + 2 + i]);
    fuses.push({ name: FUSE_NAMES[i] ?? `Fuse ${i + 1}`, state: c === '1' ? 'enabled' : c === '0' ? 'disabled' : c === 'r' ? 'removed' : 'unknown' });
  }
  return { version, fuses };
}

/** Finds the fuse sentinel in a chunk; returns its offset or -1. */
export function findFuseSentinel(b: Uint8Array): number {
  const s = new TextEncoder().encode(FUSE_SENTINEL);
  outer: for (let i = b.indexOf(s[0]); i >= 0 && i <= b.length - s.length; i = b.indexOf(s[0], i + 1)) {
    for (let k = 1; k < s.length; k++) if (b[i + k] !== s[k]) continue outer;
    return i;
  }
  return -1;
}

// ── The app's own code ──────────────────────────────────────────────────────

export type ElectronFinding = { id: string; severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string; locations: string[] };

const SETTINGS: Array<{ id: string; re: RegExp; severity: ElectronFinding['severity']; title: string; detail: string }> = [
  { id: 'node-integration', re: /nodeIntegration\s*:\s*(!0|true)\b/g, severity: 'high', title: 'Web pages can use Node.js (nodeIntegration: true)', detail: 'Any script running in that window, including one injected through a bug, can read files and start programs.' },
  { id: 'no-context-isolation', re: /contextIsolation\s*:\s*(!1|false)\b/g, severity: 'high', title: 'Context isolation is off (contextIsolation: false)', detail: 'The page\'s scripts share objects with the preload script, so a page can reach the privileged functions the preload holds.' },
  { id: 'no-web-security', re: /webSecurity\s*:\s*(!1|false)\b/g, severity: 'high', title: 'Web security is off (webSecurity: false)', detail: 'The same-origin policy is disabled, so pages can read data from any site.' },
  { id: 'insecure-content', re: /allowRunningInsecureContent\s*:\s*(!0|true)\b/g, severity: 'medium', title: 'Insecure content allowed (allowRunningInsecureContent: true)', detail: 'HTTPS pages may load scripts over plain HTTP, which can be tampered with on the network.' },
  { id: 'no-sandbox', re: /sandbox\s*:\s*(!1|false)\b/g, severity: 'medium', title: 'Renderer sandbox turned off (sandbox: false)', detail: 'The window\'s process runs without Chromium\'s sandbox, so a renderer bug has more reach.' },
  { id: 'remote-module', re: /enableRemoteModule\s*:\s*(!0|true)\b/g, severity: 'medium', title: 'Remote module enabled', detail: 'The old remote module lets pages call main-process objects directly.' },
  { id: 'webview-tag', re: /webviewTag\s*:\s*(!0|true)\b/g, severity: 'low', title: 'The <webview> tag is enabled', detail: 'Embedded web views need their own careful settings.' },
  { id: 'experimental', re: /experimentalFeatures\s*:\s*(!0|true)\b/g, severity: 'low', title: 'Experimental web features enabled', detail: 'Chromium experimental features are switched on.' },
];

/** Values that announce themselves as fake. */
const PLACEHOLDER = /fixture|example|dummy|placeholder|sample|changeme|change-me|your[-_ ]|xxxx|redacted|not-a-real|fake|test[-_]?(key|secret|token)/i;

export type ElectronCodeReport = {
  findings: ElectronFinding[];
  ipcChannels: string[];
  remoteUrls: string[];
  usesOpenExternal: string[];
  hasPermissionHandler: boolean;
  sourceMaps: string[];
  scannedFiles: number;
  scannedBytes: number;
};

/** Looks through the app's JavaScript (not node_modules) for risky settings and its IPC surface. */
export function analyzeElectronCode(files: Array<{ path: string; text: string }>, allPaths: string[]): ElectronCodeReport {
  const findings: ElectronFinding[] = [];
  const hits = new Map<string, string[]>();
  const ipc = new Set<string>(), urls = new Set<string>(), openExt: string[] = [];
  let hasPermissionHandler = false, bytes = 0;
  const secrets: Array<{ text: string; severity: 'high' | 'medium'; placeholder: boolean }> = [];
  for (const f of files) {
    bytes += f.text.length;
    for (const s of SETTINGS) {
      s.re.lastIndex = 0;
      const m = s.re.exec(f.text);
      if (m) hits.set(s.id, [...(hits.get(s.id) ?? []), `${f.path} @ ${m.index}`]);
    }
    for (const m of f.text.matchAll(/ipcMain\.(?:handle|on|once|handleOnce)\(\s*["'`]([^"'`]{1,80})["'`]/g)) ipc.add(m[1]);
    for (const m of f.text.matchAll(/loadURL\(\s*["'`](https?:\/\/[^"'`\s]{3,200})["'`]/g)) urls.add(m[1]);
    if (/shell\.openExternal\(/.test(f.text)) openExt.push(f.path);
    if (/setPermissionRequestHandler\(/.test(f.text)) hasPermissionHandler = true;
    const testFile = /(^|\/)(tests?|__tests__|fixtures?|e2e|spec)(\/|$)|[-_.](tests?|spec|e2e|fixtures?)\.[cm]?js$/i.test(f.path);
    for (const s of scanScriptSecrets(f.text)) {
      const placeholder = testFile || PLACEHOLDER.test(s.match);
      secrets.push({ text: `${s.label}: ${s.match} (${f.path})`, severity: s.severity, placeholder });
    }
  }
  for (const s of SETTINGS) {
    const loc = hits.get(s.id);
    if (loc) findings.push({ id: s.id, severity: s.severity, title: s.title, detail: s.detail, locations: loc.slice(0, 10) });
  }
  if (urls.size) findings.push({ id: 'remote-content', severity: 'medium', title: `Loads web pages from the internet into app windows (${urls.size})`, detail: 'Remote pages run inside the app; with weak settings they can reach the computer.', locations: [...urls].slice(0, 10) });
  if (openExt.length) findings.push({ id: 'open-external', severity: 'info', title: 'Opens links in other programs (shell.openExternal)', detail: 'If the address comes from page content without checks, a page could make the computer open arbitrary programs or files.', locations: openExt.slice(0, 10) });
  if (!hasPermissionHandler && files.length) findings.push({ id: 'no-permission-handler', severity: 'low', title: 'No permission request handler', detail: 'Pages\' requests for camera, microphone, notifications and similar are not filtered by the app.', locations: [] });
  const real = secrets.filter((x) => !x.placeholder), fake = secrets.filter((x) => x.placeholder);
  if (real.length) findings.push({ id: 'secrets', severity: real.some((x) => x.severity === 'high') ? 'high' : 'medium', title: `Secrets in the app's code (${real.length})`, detail: 'These values ship inside the app, so anyone with it can read them. "Possible hardcoded credential" matches are guesses; check each one.', locations: real.map((x) => x.text).slice(0, 20) });
  if (fake.length) findings.push({ id: 'secrets-placeholder', severity: 'info', title: `Credential-like values in test files or placeholders (${fake.length})`, detail: 'These look like test or example values (in test/fixture files, or containing words like fixture, example or dummy), so they are probably not real secrets.', locations: fake.map((x) => x.text).slice(0, 10) });
  const sourceMaps = allPaths.filter((p) => p.endsWith('.map') && !p.includes('/node_modules/'));
  if (sourceMaps.length) findings.push({ id: 'source-maps', severity: 'low', title: `Source maps included (${sourceMaps.length})`, detail: 'Source maps can contain the original, unminified source code.', locations: sourceMaps.slice(0, 10) });
  return { findings, ipcChannels: [...ipc].sort(), remoteUrls: [...urls], usesOpenExternal: openExt, hasPermissionHandler, sourceMaps, scannedFiles: files.length, scannedBytes: bytes };
}

export function fuseFindings(f: Fuses | null): ElectronFinding[] {
  if (!f) return [{ id: 'fuses-missing', severity: 'info', title: 'Electron fuses not found', detail: 'The Electron binary was not found or is older than fuses (Electron 12).', locations: [] }];
  const on = (n: string) => f.fuses.find((x) => x.name === n)?.state === 'enabled';
  const out: ElectronFinding[] = [];
  if (on('RunAsNode')) out.push({ id: 'fuse-run-as-node', severity: 'medium', title: 'Can be run as plain Node.js (RunAsNode fuse on)', detail: 'With ELECTRON_RUN_AS_NODE set, the signed app binary runs any script, which attackers use to hide behind a trusted program.', locations: ['RunAsNode'] });
  if (on('EnableNodeOptionsEnvironmentVariable') || on('EnableNodeCliInspectArguments')) out.push({ id: 'fuse-node-options', severity: 'low', title: 'Node options and debugging switches accepted', detail: 'NODE_OPTIONS or --inspect can inject code or attach a debugger to the app.', locations: ['EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments'].filter(on) });
  if (!on('EnableEmbeddedAsarIntegrityValidation') || !on('OnlyLoadAppFromAsar')) out.push({ id: 'fuse-integrity', severity: 'low', title: 'App code is not integrity-checked', detail: 'The app\'s archive can be edited (or replaced by a folder) and the app will still run the changed code.', locations: ['EnableEmbeddedAsarIntegrityValidation', 'OnlyLoadAppFromAsar'].filter((n) => !on(n)) });
  if (!on('EnableCookieEncryption')) out.push({ id: 'fuse-cookies', severity: 'info', title: 'Cookies are not encrypted on disk', detail: 'Session cookies are stored in plain form in the app\'s profile folder.', locations: ['EnableCookieEncryption'] });
  return out;
}
