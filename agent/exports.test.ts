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
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { exportsOf } from './engine';

const libz = '/usr/lib/x86_64-linux-gnu/libz.so.1';
const k32 = `${homedir()}/.config/filelens/wine-template/home/.wine/drive_c/windows/syswow64/kernel32.dll`;

describe('what a library offers', () => {
  it.skipIf(!existsSync(libz))('lists Linux exports with address, size and kind', async () => {
    const r = await exportsOf(libz, { query: 'inflate' });
    expect(r.report.total).toBeGreaterThan(50);
    const e = (r.report.exports as { name: string; kind: string; size: number }[]).find((x) => x.name === 'inflate');
    expect(e?.kind).toBe('function'); expect(e?.size).toBeGreaterThan(0);
  });
  it.skipIf(!existsSync(k32))('lists Windows exports with ordinals and forwarders', async () => {
    const r = await exportsOf(k32, { query: 'HeapAlloc' });
    const e = (r.report.exports as { name: string; forwardedTo: string | null; ordinal: number }[]).find((x) => x.name === 'HeapAlloc');
    expect(e?.forwardedTo).toMatch(/^NTDLL\./i); expect(e?.ordinal).toBeGreaterThan(0);
    expect(r.report.forwarded).toBeGreaterThan(0);
  });
});
