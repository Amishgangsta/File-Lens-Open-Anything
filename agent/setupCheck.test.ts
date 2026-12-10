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
import { HELPERS, setupApply, setupDoctor, setupPlan } from './setupCheck';

describe('setup check', () => {
  it('lists every helper with what needs it and how to install it', () => {
    const d = setupDoctor({ versions: false });
    expect(d.of).toBe(HELPERS.length); expect(new Set(HELPERS.map((h) => h.id)).size).toBe(HELPERS.length);
    for (const h of HELPERS) expect(h.apt || h.other, h.id).toBeTruthy();
    for (const r of d.helpers) if (!r.found) expect(r.install || r.other, r.id).toBeTruthy();
    expect(d.helpers.find((r) => r.id === 'bwrap')?.essential).toBe(true);
  });
  it('plans without running anything, and will not install unless confirmed', () => {
    const p = setupPlan(['no-such-helper']); expect(p.missing).toEqual([]); expect(p.commands).toEqual([]);
    expect(() => setupApply(undefined, false)).toThrow(/confirmed: true/);
  });
});
