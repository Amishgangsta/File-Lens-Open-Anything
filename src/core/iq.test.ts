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
import { describe, expect, it } from 'vitest';
import { analyseIq, clusters, formatHz, iqFromName, iqFromSigmf } from './iq';
import { ookCu8, ppm, pwm } from './testSignals';

describe('radio recordings (own reader)', () => {
  it('reads format, rate and centre from names and SigMF', () => {
    expect(iqFromName('g001_433.92M_250k.cu8')).toMatchObject({ format: 'cu8', rate: 250000, centerHz: 433.92e6 });
    expect(iqFromName('capture_868.3MHz_1024ksps.cs16')).toMatchObject({ format: 'cs16', rate: 1024000, centerHz: 868.3e6 });
    expect(iqFromName('x_2Msps.cf32')).toMatchObject({ format: 'cf32', rate: 2e6 });
    expect(iqFromName('gqrx_20261205_120000_433920000_1800000_fc.raw')).toMatchObject({ format: 'cf32', rate: 1.8e6, centerHz: 433.92e6 });
    expect(iqFromName('rec.am.s16')).toMatchObject({ format: 'am.s16' });
    expect(iqFromSigmf(JSON.stringify({ global: { 'core:datatype': 'ci16_le', 'core:sample_rate': 2e6, 'core:description': 'garage' }, captures: [{ 'core:frequency': 315e6 }] }))).toMatchObject({ format: 'cs16', rate: 2e6, centerHz: 315e6, notes: ['description: garage'] });
    expect(formatHz(433.92e6)).toBe('433.920 MHz');
    expect(clusters([400, 410, 1200, 1190, 395]).map((c) => [c.us, c.count])).toEqual([[400, 3], [1200, 2]]);
  });

  it('finds a PWM burst, its timings and its bits', () => {
    const r = analyseIq(ookCu8(pwm('a5c3f0', 24)), { format: 'cu8', rate: 250000 });
    expect(r.seconds).toBeCloseTo(0.1642, 3); expect(r.snrDb).toBeGreaterThan(20);
    expect(r.bursts.length).toBe(1);
    const b = r.bursts[0];
    expect(b.pulses).toBe(72); expect(b.start).toBeCloseTo(0.02, 3);
    expect(b.pulseWidths.map((c) => [c.count])).toEqual([[36], [36]]);
    b.pulseWidths.forEach((c, i) => expect(Math.abs(c.us - [400, 1200][i])).toBeLessThan(40));
    expect(b.coding).toBe('PWM'); expect(b.rows).toEqual(['{24}a5c3f0', '{24}a5c3f0', '{24}a5c3f0']);
    expect(b.flex).toMatch(/^n=name,m=OOK_PWM,s=\d+,l=\d+,g=\d+,r=\d+$/);
  });

  it('finds a PPM burst and its bits; quiet files have no bursts', () => {
    const r = analyseIq(ookCu8(ppm('3c9', 12)), { format: 'cu8', rate: 250000 });
    expect(r.bursts[0].coding).toBe('PPM'); expect(r.bursts[0].rows).toEqual(['{12}3c9', '{12}3c9']);
    const q = analyseIq(ookCu8([[50000, false]]), { format: 'cu8', rate: 250000 });
    expect(q.bursts).toEqual([]); expect(q.notes[0]).toMatch(/No clear on\/off signal/);
  });
});
