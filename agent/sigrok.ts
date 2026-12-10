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
 * sigrok-cli, when installed: its 100+ protocol decoders on a saved logic recording (any stack, e.g. uart, i2c,eeprom24xx,
 * spi,spiflash), their options, and the decoder list. Runs on the file only, in bubblewrap without network.
 * File Lens's own UART, I²C and SPI decoders work without it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const which = (n: string) => ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', 'C:\\Program Files\\sigrok\\sigrok-cli'].map((d) => `${d}/${n}`).find((p) => existsSync(p)) ?? null;
const NOT = 'sigrok-cli is not installed (on Linux: sudo apt install sigrok-cli). File Lens\'s own UART, I²C and SPI decoders work without it.';
function run(args: string[], file?: string) {
  const t = which('sigrok-cli'); if (!t) throw new Error(NOT);
  const argv = existsSync('/usr/bin/bwrap') && process.platform === 'linux'
    ? ['/usr/bin/bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', '/home', ...(file ? ['--ro-bind', dirname(file), dirname(file)] : []), '--setenv', 'HOME', '/tmp', '--unshare-all', '--die-with-parent', t, ...args]
    : [t, ...args];
  const r = spawnSync(argv[0], argv.slice(1), { encoding: 'utf8', timeout: 300_000, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`sigrok-cli: ${(r.stderr || r.error?.message || 'failed').trim().split('\n').slice(-3).join(' ')}`);
  return r.stdout;
}
export function sigrokInfo() { const p = which('sigrok-cli'); return { sigrokCli: p, version: p ? run(['-V']).split('\n')[0].trim() : null, note: p ? undefined : NOT }; }
/** Installed protocol decoders, or one decoder's channels and options. */
export function sigrokDecoders(id = '') {
  if (id) { if (!/^[\w-]+$/.test(id)) throw new Error(`Not a decoder id: ${id}`); return { id, help: run(['-P', id, '--show']) }; }
  const out = run(['-L']); const sec = out.split(/Supported protocol decoders:/)[1]?.split(/\n\S/)[0] ?? '';
  return { decoders: [...sec.matchAll(/^\s+([\w-]+)\s+(.+)$/gm)].map((m) => ({ id: m[1], name: m[2].trim() })) };
}
const STACK = /^[\w-]+(:[\w-]+=[\w.\-/]+)*(,[\w-]+(:[\w-]+=[\w.\-/]+)*)*$/;
/** Decode with a decoder stack, e.g. "uart:rx=D0:baudrate=115200" or "i2c:scl=D1:sda=D2,eeprom24xx". */
export function sigrokDecode(path: string, stack: string, annotations = '') {
  path = resolve(path);
  if (!STACK.test(stack)) throw new Error(`A decoder stack looks like uart:rx=D0:baudrate=115200 or i2c:scl=D1:sda=D2,eeprom24xx: ${stack}`);
  if (annotations && !/^[\w=:,-]+$/.test(annotations)) throw new Error(`Annotations look like uart=rx-data: ${annotations}`);
  const lines = run(['-i', path, '-P', stack, ...(annotations ? ['-A', annotations] : []), '--protocol-decoder-samplenum'], path).split('\n').filter(Boolean);
  return { stack, annotations: annotations || undefined, lines: lines.slice(0, 50_000), total: lines.length, version: sigrokInfo().version };
}
