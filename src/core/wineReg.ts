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
 * Wine's registry files (system.reg = HKEY_LOCAL_MACHINE, user.reg = HKEY_CURRENT_USER, userdef.reg =
 * HKEY_USERS\.Default), read by File Lens itself, and what a program changed between two copies.
 */
export type RegKeys = Map<string, Map<string, string>>;
export const REG_ROOTS: Record<string, string> = { 'system.reg': 'HKEY_LOCAL_MACHINE', 'user.reg': 'HKEY_CURRENT_USER', 'userdef.reg': 'HKEY_USERS\\.Default' };

const unescapeKey = (s: string) => s.replace(/\\\\/g, '\\');
/** Keys and their values (raw text as Wine writes it: "text", dword:0000000a, hex(2):…). */
export function parseWineReg(text: string, root = ''): RegKeys {
  const keys: RegKeys = new Map(); let cur: Map<string, string> | undefined; let pending = '';
  for (const raw of text.split('\n')) {
    let line = raw.replace(/\r$/, '');
    if (pending) { line = pending + line.trimStart(); pending = ''; }
    if (/\\$/.test(line) && !/^\[/.test(line)) { pending = line.slice(0, -1); continue; }
    const k = /^\[(.*)\](?:\s+\d+)?\s*$/.exec(line);
    if (k) { const name = (root ? `${root}\\` : '') + unescapeKey(k[1]); cur = keys.get(name) ?? new Map(); keys.set(name, cur); continue; }
    if (!cur || !line || line.startsWith(';') || line.startsWith('#')) continue;
    const v = /^(@|"((?:[^"\\]|\\.)*)")=(.*)$/.exec(line); if (!v) continue;
    cur.set(v[1] === '@' ? '(Default)' : v[2].replace(/\\(.)/g, '$1'), v[3]);
  }
  return keys;
}
/** Readable value: strings unquoted, dwords as numbers, hex(2) expandable strings decoded, other hex kept. */
export function showValue(raw: string): string {
  const s = /^"((?:[^"\\]|\\.)*)"$/.exec(raw); if (s) return s[1].replace(/\\(.)/g, '$1');
  const d = /^dword:([0-9a-f]{8})$/i.exec(raw); if (d) return `${parseInt(d[1], 16)} (dword)`;
  const h = /^hex\((2|7)\):(.*)$/i.exec(raw);
  if (h) { const b = h[2].split(',').filter(Boolean).map((x) => parseInt(x, 16)); let t = ''; for (let i = 0; i + 1 < b.length; i += 2) t += String.fromCharCode(b[i] | (b[i + 1] << 8)); return t.replace(/\0+$/, '').replace(/\0/g, ' | '); }
  return raw.length > 200 ? `${raw.slice(0, 200)}…` : raw;
}
export interface RegChange { key: string; change: 'key added' | 'key removed' | 'value added' | 'value changed' | 'value removed'; value?: string; before?: string; after?: string }
/**
 * What changed from a to b. Wine's own bookkeeping keys that change on every start are left out unless asked. Also
 * Wine's: the display adapter's driver date (rewritten when Wine's display driver starts late, on a busy machine) and
 * the WineDbg key (made when Wine's own helper processes start the debugger).
 */
export function diffReg(a: RegKeys, b: RegKeys, o: { all?: boolean } = {}): RegChange[] {
  const noise = (k: string) => !o.all && /\\(Software\\Wine\\(Wine\\Config|MSHTML|Mono)|System\\CurrentControlSet\\Control\\Session Manager\\Environment|Software\\Microsoft\\Windows NT\\CurrentVersion\\Perflib|Volatile Environment|Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\(Shell Folders|User Shell Folders)|Software\\Wine\\WineDbg|System\\CurrentControlSet\\Control\\Class\\\{4D36E968-E325-11CE-BFC1-08002BE10318\})(\\|$)/i.test(k);
  const out: RegChange[] = [];
  for (const [k, vb] of b) {
    if (noise(k)) continue; const va = a.get(k);
    if (!va) { out.push({ key: k, change: 'key added' }); for (const [n, v] of vb) out.push({ key: k, change: 'value added', value: n, after: showValue(v) }); continue; }
    for (const [n, v] of vb) { const old = va.get(n); if (old === undefined) out.push({ key: k, change: 'value added', value: n, after: showValue(v) }); else if (old !== v) out.push({ key: k, change: 'value changed', value: n, before: showValue(old), after: showValue(v) }); }
    for (const [n, v] of va) if (!vb.has(n)) out.push({ key: k, change: 'value removed', value: n, before: showValue(v) });
  }
  for (const [k, va] of a) if (!b.has(k) && !noise(k)) { out.push({ key: k, change: 'key removed' }); void va; }
  // Wine registers the computer's own fonts (Z:\usr\share\fonts…) when it finds new ones: its bookkeeping, not the program's.
  const hostFont = (c: RegChange) => /\\(Software\\Microsoft\\Windows( NT)?\\CurrentVersion\\Fonts|Software\\Wine\\Fonts\\External Fonts)$/i.test(c.key) && c.change !== 'key added' && c.change !== 'key removed' && /^"?Z:\\\\?(usr|etc|opt)\\\\?/i.test(c.after ?? c.before ?? '');
  return o.all ? out : out.filter((c) => !hostFont(c));
}
/** A Wine path inside the prefix as Windows shows it (drive_c → C:\); other paths unchanged. */
export function windowsPath(p: string, prefix = '/home/sandbox/.wine'): string {
  if (p.startsWith(`${prefix}/drive_c/`)) return `C:\\${p.slice(prefix.length + 9).replace(/\//g, '\\')}`;
  if (p === `${prefix}/drive_c`) return 'C:\\';
  return p;
}
