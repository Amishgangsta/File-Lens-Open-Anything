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
 * Reassemble a 6502 game cartridge (Atari 5200): File Lens writes assembly source that rebuilds the same
 * cartridge, assembles it with ca65/ld65 when they are installed, and proves the result by comparing it with
 * the original byte for byte (SHA-256 and every differing byte).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { identifyRom } from '../src/core/roms';
import { ATARI5200_VECTORS, atari5200Layouts, bestLayout, reassemble } from '../src/core/m6502';

export type ReassembleResult = {
  dir: string; layout: string; instructions: number; functions: number; codeBytes: number; dataBytes: number;
  assembled: boolean; identical?: boolean; differingBytes?: number; originalSha256: string; rebuiltSha256?: string; note?: string;
  /** A rebuilt.a52 from an earlier run is in the folder, but this run did not make it. */
  olderRebuilt?: boolean;
};

function run(cmd: string, args: string[], cwd: string): Promise<{ code: number | null; out: string }> {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('error', (e) => ok({ code: null, out: e.message }));
    p.on('close', (code) => ok({ code, out }));
  });
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

export function reassembleFolder(romPath: string): string {
  return join(dirname(romPath), `${basename(romPath).replace(/\.[^.]+$/, '')} (File Lens source)`);
}

export async function reassembleRom(romPath: string): Promise<ReassembleResult> {
  const file = new Uint8Array(readFileSync(romPath));
  const rom = identifyRom(basename(romPath), file.length, file);
  if (!rom || rom.console !== 'Atari 5200' || rom.entry === undefined) throw new Error('Reassembling is available for Atari 5200 cartridges so far.');
  const map = bestLayout(file, atari5200Layouts(file.length), [rom.entry], ATARI5200_VECTORS);
  const title = `${rom.title ?? basename(romPath)} — Atari 5200 cartridge (${basename(romPath)})`;
  const r = reassemble(file, map, title, [`Original SHA-256: ${sha(file)}`]);
  const dir = reassembleFolder(romPath);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'game.s'), r.source);
  writeFileSync(join(dir, 'game.cfg'), r.linkerConfig);
  writeFileSync(join(dir, 'build.sh'), `#!/bin/sh\n# Rebuild the cartridge from the source (needs cc65: ca65 and ld65).\nset -e\ncd "$(dirname "$0")"\nca65 game.s -o game.o\nld65 -C game.cfg game.o -o rebuilt.a52\necho "rebuilt.a52 SHA-256: $(sha256sum rebuilt.a52 | cut -d' ' -f1)"\necho "original    SHA-256: ${sha(file)}"\n`, { mode: 0o755 });
  const result: ReassembleResult = { dir, layout: r.layout, instructions: r.instructions, functions: r.functions, codeBytes: r.codeBytes, dataBytes: r.dataBytes, assembled: false, originalSha256: sha(file) };
  const a = await run('ca65', ['game.s', '-o', 'game.o'], dir);
  const older = () => existsSync(join(dir, 'rebuilt.a52'));
  if (a.code !== 0) { result.olderRebuilt = older(); result.note = a.code === null ? 'ca65 (cc65) is not installed, so the source was written but not assembled.' : `ca65 reported: ${a.out.trim().slice(0, 400)}`; return result; }
  const l = await run('ld65', ['-C', 'game.cfg', 'game.o', '-o', 'rebuilt.a52'], dir);
  if (l.code !== 0 || !existsSync(join(dir, 'rebuilt.a52'))) { result.olderRebuilt = l.code !== 0 && older(); result.note = `ld65 reported: ${l.out.trim().slice(0, 400)}`; return result; }
  const rebuilt = new Uint8Array(readFileSync(join(dir, 'rebuilt.a52')));
  let diff = Math.abs(rebuilt.length - file.length);
  for (let i = 0; i < Math.min(rebuilt.length, file.length); i++) if (rebuilt[i] !== file[i]) diff++;
  Object.assign(result, { assembled: true, rebuiltSha256: sha(rebuilt), identical: diff === 0 && sha(rebuilt) === sha(file), differingBytes: diff });
  return result;
}
