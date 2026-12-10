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
 * Wireshark's tshark, when installed: chosen fields from a capture (with display filters, decode-as rules, two-pass),
 * and the protocols and fields it knows. tshark runs with name lookups off and, when bubblewrap is there, without
 * network, so reading a capture never contacts anything.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const which = (n: string) => ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', '/Applications/Wireshark.app/Contents/MacOS', 'C:\\Program Files\\Wireshark'].map((d) => `${d}/${n}`).find((p) => existsSync(p)) ?? null;

export function tsharkInfo() {
  const tshark = which('tshark'), capinfos = which('capinfos');
  const ver = (p: string | null) => (p ? (spawnSync(p, ['-v'], { encoding: 'utf8', timeout: 20_000 }).stdout ?? '').split('\n')[0].trim() || null : null);
  return { tshark, tsharkVersion: ver(tshark), capinfos, capinfosVersion: ver(capinfos), sandbox: existsSync('/usr/bin/bwrap') ? 'bubblewrap, no network' : 'none (bubblewrap not installed)', note: tshark ? undefined : 'tshark is not installed (Wireshark). File Lens reads captures itself; tshark adds its 3,000+ protocol decoders.' };
}

function run(args: string[], file?: string, timeoutMs = 120_000): string {
  const t = which('tshark'); if (!t) throw new Error('tshark is not installed (Wireshark). File Lens can still read the capture itself.');
  const argv = existsSync('/usr/bin/bwrap') && process.platform === 'linux'
    ? ['/usr/bin/bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', '/home', ...(file ? ['--ro-bind', dirname(file), dirname(file)] : []), '--setenv', 'HOME', '/tmp', '--unshare-all', '--die-with-parent', t, ...args]
    : [t, ...args];
  const r = spawnSync(argv[0], argv.slice(1), { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`tshark: ${(r.stderr || r.error?.message || 'failed').trim().split('\n').slice(-3).join(' ')}`);
  return r.stdout;
}

const FIELD = /^[A-Za-z0-9_.-]+$/;
/** Chosen fields of each packet (in packet order), like tshark -T fields. */
export function tsharkFields(path: string, fields: string[], o: { filter?: string; decodeAs?: string[]; twoPass?: boolean; limit?: number } = {}) {
  path = resolve(path);
  const fs = fields.map((f) => f.trim()).filter(Boolean);
  if (!fs.length) throw new Error('Give at least one field, e.g. ip.src, dns.qry.name, tls.handshake.extensions_server_name.');
  for (const f of fs) if (!FIELD.test(f)) throw new Error(`Not a field name: ${f}`);
  const args = ['-n', '-r', path, '-T', 'fields', '-E', 'header=n', '-E', 'separator=/t', '-E', 'occurrence=a', '-E', 'aggregator=/s', '-e', 'frame.number', ...fs.flatMap((f) => ['-e', f])];
  if (o.filter) args.push(...(o.twoPass ? ['-2', '-R', o.filter] : ['-Y', o.filter]));
  else if (o.twoPass) args.push('-2');
  for (const d of o.decodeAs ?? []) { if (!/^[\w.-]+(==|=)[\w.,-]+,[\w.-]+$/.test(d)) throw new Error(`decode-as rule should look like tcp.port==8888,http: ${d}`); args.push('-d', d); }
  const limit = Math.max(1, Math.min(200_000, o.limit ?? 1000));
  args.push('-c', String(limit * 50));
  const lines = run(args, path).split('\n').filter(Boolean);
  const rows = lines.slice(0, limit).map((l) => { const c = l.split('\t'); return { frame: Number(c[0]), values: Object.fromEntries(fs.map((f, i) => [f, (c[i + 1] ?? '') === '' ? [] : c[i + 1].split(' ')])) }; });
  return { fields: fs, filter: o.filter, decodeAs: o.decodeAs ?? [], rows, matched: lines.length, shown: rows.length, tshark: tsharkInfo().tsharkVersion };
}

/** Protocols tshark knows, or the fields of one protocol (or matching a word). */
export function tsharkCatalog(kind: 'protocols' | 'fields', query = '', protocol = '') {
  const q = query.toLowerCase();
  if (kind === 'protocols') {
    const rows = run(['-G', 'protocols']).split('\n').filter(Boolean).map((l) => { const [name, short, filter] = l.split('\t'); return { name, short, filter }; });
    const hit = q ? rows.filter((r) => `${r.name} ${r.short} ${r.filter}`.toLowerCase().includes(q)) : rows;
    return { kind, total: rows.length, shown: Math.min(hit.length, 2000), items: hit.slice(0, 2000) };
  }
  const rows = run(['-G', 'fields']).split('\n').filter((l) => l.startsWith('F\t')).map((l) => { const c = l.split('\t'); return { name: c[1], field: c[2], type: c[3], protocol: c[4], description: c[7] || undefined }; });
  const hit = rows.filter((r) => (!protocol || r.protocol === protocol) && (!q || `${r.name} ${r.field} ${r.description ?? ''}`.toLowerCase().includes(q)));
  return { kind, total: rows.length, shown: Math.min(hit.length, 2000), items: hit.slice(0, 2000) };
}
