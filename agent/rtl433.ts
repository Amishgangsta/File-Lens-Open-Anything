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
 * rtl_433, when installed: decodes saved radio recordings (I/Q or AM/FM samples) with its 240+ device decoders
 * (weather stations, remotes, tyre sensors, meters...) and user flex decoders, and analyses the pulses. It runs on
 * the file only, in bubblewrap without network.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { IqFormat } from '../src/core/iq';

const which = (n: string) => ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', 'C:\\Program Files\\rtl_433'].map((d) => `${d}/${n}`).find((p) => existsSync(p)) ?? null;

function run(args: string[], file?: string, timeoutMs = 300_000) {
  const t = which('rtl_433'); if (!t) throw new Error('rtl_433 is not installed. File Lens can still read the recording itself (bursts, timings, bits).');
  const argv = existsSync('/usr/bin/bwrap') && process.platform === 'linux'
    ? ['/usr/bin/bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', '/home', ...(file ? ['--ro-bind', dirname(file), dirname(file)] : []), '--setenv', 'HOME', '/tmp', '--unshare-all', '--die-with-parent', t, ...args]
    : [t, ...args];
  return spawnSync(argv[0], argv.slice(1), { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024 });
}

export function rtl433Info() {
  const p = which('rtl_433'); const v = p ? ((x) => `${x.stdout ?? ''}${x.stderr ?? ''}`)(spawnSync(p, ['-V'], { encoding: 'utf8', timeout: 20_000 })).split('\n')[0].replace(/ inputs .*/, '').trim() : null;
  return { rtl433: p, version: v || null, sandbox: existsSync('/usr/bin/bwrap') ? 'bubblewrap, no network' : 'none (bubblewrap not installed)', note: p ? undefined : 'rtl_433 is not installed. File Lens reads I/Q recordings itself; rtl_433 adds its device decoders.' };
}

/** The device protocols rtl_433 knows; off-by-default ones run only when asked for. */
export function rtl433Decoders(query = '') {
  const r = run(['-R', 'help']); const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const all = [...text.matchAll(/^\s*\[(\d+)\](\*)?\s+(.+)$/gm)].map((m) => ({ n: Number(m[1]), name: m[3].trim(), byDefault: !m[2] }));
  const q = query.toLowerCase();
  return { total: all.length, decoders: q ? all.filter((d) => d.name.toLowerCase().includes(q) || String(d.n) === q) : all, version: rtl433Info().version };
}

export interface RadioMessage { time?: number; model: string; protocol?: number; fields: Record<string, unknown> }
const FLEX = /^[\w=,.:;{}[\]+-]{3,400}$/;
/** Decode the recording. decoders: protocol numbers (only those run), 'all' (every one, also the off-by-default), or none (rtl_433's defaults). */
export function rtl433Decode(path: string, o: { format?: IqFormat; rate?: number; centerHz?: number; decoders?: number[] | 'all'; flex?: string[]; analyze?: boolean } = {}) {
  path = resolve(path);
  const pre = [o.format === 'am.s16' ? 'am:s16' : o.format === 'fm.s16' ? 'fm:s16' : o.format, o.rate ? `${Math.round(o.rate)}sps` : '', o.centerHz ? `${Math.round(o.centerHz)}Hz` : ''].filter(Boolean).join(':');
  const args = ['-r', pre ? `${pre}:${path}` : path, '-F', 'json', '-M', 'level', '-M', 'protocol'];
  if (o.decoders === 'all') { for (const d of rtl433Decoders().decoders) args.push('-R', String(d.n)); }
  else if (o.decoders?.length) for (const d of o.decoders) { if (!Number.isInteger(d) || d < 1 || d > 999) throw new Error(`Not a decoder number: ${d}`); args.push('-R', String(d)); }
  for (const f of o.flex ?? []) { if (!FLEX.test(f)) throw new Error(`Flex decoder spec should look like n=name,m=OOK_PWM,s=400,l=1200,r=6000: ${f}`); args.push('-X', f); }
  if (o.analyze) args.push('-A');
  const r = run(args, path);
  if (r.error) throw new Error(`rtl_433: ${r.error.message}`);
  const messages: RadioMessage[] = [];
  for (const line of (r.stdout ?? '').split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    try {
      const j = JSON.parse(line) as Record<string, unknown>; const { time, model, protocol, ...fields } = j;
      const t = typeof time === 'string' ? /^@([\d.]+)s$/.exec(time) : null;
      messages.push({ time: t ? Number(t[1]) : undefined, model: String(model ?? '?'), protocol: typeof protocol === 'number' ? protocol : undefined, fields });
    } catch { /* not a message */ }
  }
  const err = (r.stderr ?? '').split('\n');
  const analysis = o.analyze ? err.filter((l) => !/^rtl_433 version|^Use "-F log"|^Disabling|^Registered|^\s*$/.test(l)).join('\n').trim() : undefined;
  const flexHint = o.analyze ? /-X '([^']+)'/.exec(r.stderr ?? '')?.[1] : undefined;
  if (r.status !== 0 && !messages.length) throw new Error(`rtl_433: ${err.filter(Boolean).slice(-3).join(' ') || `exit ${r.status}`}`);
  return { messages, analysis, flexHint, args: args.map((a) => (a === path || a.endsWith(`:${path}`) ? '<file>' : a)).join(' '), version: rtl433Info().version };
}
