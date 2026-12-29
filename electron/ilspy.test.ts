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
import { describe, it, expect, afterAll } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decompileType, findIlspy, topLevelType } from './ilspy';

const NET = '/usr/lib/dotnet/shared/Microsoft.NETCore.App/8.0.34/System.Net.Primitives.dll';
const ilspy = findIlspy();
const cache = mkdtempSync(join(tmpdir(), 'fl-ilspy-'));
afterAll(() => rmSync(cache, { recursive: true, force: true }));

describe('ilspy', () => {
  it('asks for the outer type of a nested type and rejects odd names', async () => {
    expect(topLevelType('Interop+Sys')).toBe('Interop');
    await expect(decompileType({ ilspy: '/bin/false', path: NET, sha256: 'a'.repeat(64), typeName: 'Bad; rm -rf /', cacheRoot: cache })).rejects.toThrow('Bad type name');
  });
  it.skipIf(!ilspy || !existsSync(NET))('decompiles System.Net.Cookie to C# and reuses the saved copy', async () => {
    const opts = { ilspy: ilspy!, path: NET, sha256: 'b'.repeat(64), typeName: 'System.Net.Cookie', cacheRoot: cache };
    const first = await decompileType(opts);
    expect(first.cached).toBe(false);
    expect(first.code).toContain('public sealed class Cookie');
    const again = await decompileType(opts);
    expect(again.cached).toBe(true);
    expect(again.code).toBe(first.code);
  }, 120_000);
});
