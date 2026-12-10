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
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeI2c, decodeUart, readLogic } from '../src/core/logic';
import { i2cWaves, sigrokSessionOf, uartWave } from '../src/core/testSignals';
import { sigrokDecode, sigrokDecoders, sigrokInfo } from './sigrok';

describe('sigrok-cli', () => {
  const have = !!sigrokInfo().sigrokCli;
  it.skipIf(have)('says clearly when it is not installed', () => {
    expect(sigrokInfo().note).toMatch(/not installed/);
    expect(() => sigrokDecoders()).toThrow(/not installed/);
  });
  it('refuses odd stacks before running anything', () => {
    expect(() => sigrokDecode('/tmp/x.sr', 'uart:rx=D0;rm -rf /')).toThrow(/decoder stack looks like/);
    expect(() => sigrokDecode('/tmp/x.sr', 'uart:rx=D0', 'a b')).toThrow(/Annotations/);
    expect(() => sigrokDecoders('../x')).toThrow(/Not a decoder id/);
  });
  it.skipIf(!have)('lists its decoders', () => { expect(sigrokDecoders().decoders?.length ?? 0).toBeGreaterThan(50); });
  it.skipIf(!have)('reads the same bytes as File Lens\'s own UART and I²C decoders', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-sr-'));
    try {
      const i2c = i2cWaves([[0x50, false, [0x00, 0x10, 0xab], true], [0x50, true, [0x42], false]], 0.0035);
      const sr = await sigrokSessionOf([['D0', uartWave('Hello, sigrok!\r\n', 115200, 0.0001)], ['D1', i2c.scl], ['D2', i2c.sda]], 4e6, 0.006);
      const f = join(dir, 'board.sr'); writeFileSync(f, sr);
      const cap = await readLogic(sr, 'board.sr');
      const own = decodeUart(cap, { channel: 'D0' });
      const theirs = sigrokDecode(f, 'uart:rx=D0:baudrate=115200', 'uart=rx-data').lines.map((l) => parseInt(l.split(': ').pop()!, 16));
      expect(String.fromCharCode(...theirs)).toBe(own.text); expect(own.text).toBe('Hello, sigrok!\r\n');
      const ownI2c = decodeI2c(cap, { scl: 'D1', sda: 'D2' }).frames.map((x) => x.text);
      const sI2c = sigrokDecode(f, 'i2c:scl=D1:sda=D2', 'i2c=address-write:address-read:data-write:data-read').lines.map((l) => l.split(': ').slice(1).join(': ')).filter((l) => /^(Address|Data) /.test(l));
      expect(ownI2c).toEqual(['write to 0x50: 00 10 ab', 'read from 0x50: 42']);
      expect(sI2c).toEqual(['Address write: 50', 'Data write: 00', 'Data write: 10', 'Data write: AB', 'Address read: 50', 'Data read: 42']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
