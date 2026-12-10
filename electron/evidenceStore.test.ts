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
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILE_LENS_VERSION, makeEvidence } from '../src/core/evidence';
import { compareEvidence, evidenceTargets, exportEvidence, findEvidence, importEvidence, keepEvidence, readEvidence, readExport } from './evidenceStore';

const home = mkdtempSync(join(tmpdir(), 'fl-ev-')); const realHome = process.env.HOME;
beforeAll(() => { process.env.HOME = home; });
afterAll(() => { process.env.HOME = realHome; rmSync(home, { recursive: true, force: true }); });
const t = { name: 'game.exe', kind: 'file' as const, sha256: 'd'.repeat(64) };

describe('kept evidence', () => {
  it('keeps each record once, exports with a fingerprint, refuses edited imports, compares', () => {
    const a = makeEvidence(t, 'code-xrefs', 'save string used in load_game', 'rizin axt'), b = makeEvidence(t, 'observed', '22 bytes at 0x401264', 'rizin px');
    expect(keepEvidence([a, b, a, { junk: 1 }])).toBe(2); expect(keepEvidence([a])).toBe(0);
    expect(readEvidence(t.sha256).map((e) => e.id)).toEqual([a.id, b.id]);
    expect(evidenceTargets()).toEqual([expect.objectContaining({ name: 'game.exe', records: 2 })]);
    expect(findEvidence(b.id)?.observation).toBe('22 bytes at 0x401264');
    const out = join(home, 'ev.json'); exportEvidence([a, b], out, FILE_LENS_VERSION);
    expect(readExport(out, FILE_LENS_VERSION).intact).toBe(true);
    const x = JSON.parse(readFileSync(out, 'utf8')); x.records[1].observation = '23 bytes'; writeFileSync(join(home, 'bad.json'), JSON.stringify(x));
    expect(() => importEvidence(join(home, 'bad.json'), FILE_LENS_VERSION)).toThrow(/changed after export and 1 record/);
    expect(importEvidence(out, FILE_LENS_VERSION)).toMatchObject({ records: 2, added: 0 });
    const c = makeEvidence(t, 'code-xrefs', 'save string used in load_game and save_game', 'rizin axt');
    const d = compareEvidence([a, b], [c, x.records[1]]);
    expect([d.same, d.changed.length, d.onlyA.length, d.onlyB.length]).toEqual([0, 2, 0, 0]);
    expect(d.changed.find((ch) => ch.edited)?.after).toBe('23 bytes');
  });
});
