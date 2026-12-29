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
 * C# source for one .NET type through ILSpy's command line (ilspycmd), run locally with
 * no shell. Results are saved per file and type so each is decompiled once.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function findIlspy(): string | null {
  for (const p of [join(homedir(), '.dotnet', 'tools', 'ilspycmd'), ...(process.env.PATH ?? '').split(':').map((d) => join(d, 'ilspycmd'))]) if (p && existsSync(p)) return p;
  return null;
}

export const ilspyCacheRoot = () => join(homedir(), 'Documents', 'File Lens', 'ILSpy cache');

/** Top-level type to ask ILSpy for: nested types come with their outer type. */
export function topLevelType(fullName: string): string {
  return fullName.split('+')[0];
}

export function decompileType(opts: { ilspy: string; path: string; sha256: string; typeName: string; cacheRoot?: string; timeoutMs?: number }): Promise<{ type: string; code: string; cached: boolean }> {
  const type = topLevelType(opts.typeName);
  if (!/^[\w.`<>$=|-]{1,400}$/.test(type)) return Promise.reject(new Error('Bad type name.'));
  if (!/^[0-9a-f]{64}$/.test(opts.sha256)) return Promise.reject(new Error('Bad SHA-256.'));
  const dir = join(opts.cacheRoot ?? ilspyCacheRoot(), opts.sha256);
  const file = join(dir, type.replace(/[^\w.-]/g, '_') + '.cs');
  if (existsSync(file)) return Promise.resolve({ type, code: readFileSync(file, 'utf8'), cached: true });
  return new Promise((resolve, reject) => {
    execFile(opts.ilspy, ['-t', type, opts.path], { timeout: opts.timeoutMs ?? 180_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1' } }, (err, stdout, stderr) => {
      if (err) { reject(new Error(`ILSpy failed: ${(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`)); return; }
      if (!stdout.trim()) { reject(new Error(`ILSpy returned nothing for ${type}.`)); return; }
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, stdout);
      resolve({ type, code: stdout, cached: false });
    });
  });
}
