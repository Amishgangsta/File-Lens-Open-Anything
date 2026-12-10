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
import { afterAll, describe, expect, it } from 'vitest';
import { analyseIq } from '../src/core/iq';
import { ookCu8, pwm } from '../src/core/testSignals';
import { rtl433Decode, rtl433Decoders, rtl433Info } from './rtl433';

const have = !!rtl433Info().rtl433;
describe.skipIf(!have)('rtl_433 on a recording File Lens also reads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fl-radio-')); const file = join(dir, 'remote_433.92M_250k.cu8');
  const bytes = ookCu8(pwm('a5c3f0', 24)); writeFileSync(file, bytes);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('lists the decoders', () => {
    const d = rtl433Decoders();
    expect(d.total).toBeGreaterThan(200);
    expect(d.decoders.find((x) => x.n === 1)).toMatchObject({ name: expect.stringMatching(/Silvercrest/), byDefault: true });
    expect(d.decoders.some((x) => !x.byDefault)).toBe(true);
    expect(rtl433Decoders('acurite').decoders.length).toBeGreaterThan(3);
  });

  it('decodes with File Lens\'s own flex suggestion and gets the same bits File Lens read', () => {
    const own = analyseIq(bytes, { format: 'cu8', rate: 250000 }).bursts[0];
    const r = rtl433Decode(file, { flex: [own.flex!.replace('n=name', 'n=fl-test')], decoders: [] });
    const m = r.messages.find((x) => x.model === 'fl-test')!;
    expect(m.time).toBeCloseTo(0.02, 3);
    expect(m.fields.codes).toEqual(own.rows);
    expect(Number(m.fields.snr)).toBeGreaterThan(20);
  });

  it('runs its device decoders, and its pulse analysis agrees with File Lens\'s timings', () => {
    const r = rtl433Decode(file, { analyze: true });
    expect(r.messages.length).toBeGreaterThan(0);
    expect(r.analysis).toMatch(/Pulse Width Modulation/);
    expect(r.flexHint).toMatch(/m=OOK_PWM,s=400,l=1200/);
    const own = analyseIq(bytes, { format: 'cu8', rate: 250000 }).bursts[0];
    expect(own.pulseWidths.map((c) => Math.round(c.us / 100) * 100)).toEqual([400, 1200]);
    const name = rtl433Decode(file.replace('remote_433.92M_250k.cu8', 'remote_433.92M_250k.cu8'), { format: 'cu8', rate: 250000, decoders: [86] });
    expect(name.messages.map((x) => x.model)).toEqual(['Smoke-GS558']);
    expect(() => rtl433Decode(file, { flex: ['n=x;rm -rf /'] })).toThrow(/Flex decoder spec/);
  });
});
