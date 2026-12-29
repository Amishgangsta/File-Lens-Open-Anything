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
import { FILE_LENS_VERSION, fnv1a64, makeEvidence, type Evidence } from '../src/core/evidence';
import { compareEvidence, evidenceTargets, exportEvidence, findEvidence, idMatches, importEvidence, keepEvidence, readEvidence, readExport } from './evidenceStore';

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
    expect(readExport(out)).toMatchObject({ intact: true, problem: null });
    const x = JSON.parse(readFileSync(out, 'utf8')); x.records[1].observation = '23 bytes'; writeFileSync(join(home, 'bad.json'), JSON.stringify(x));
    expect(() => importEvidence(join(home, 'bad.json'))).toThrow(/changed after export and 1 record/);
    expect(importEvidence(out)).toMatchObject({ records: 2, added: 0 });
    const c = makeEvidence(t, 'code-xrefs', 'save string used in load_game and save_game', 'rizin axt');
    const d = compareEvidence([a, b], [c, x.records[1]]);
    expect([d.same, d.changed.length, d.onlyA.length, d.onlyB.length]).toEqual([0, 2, 0, 0]);
    expect(d.changed.find((ch) => ch.edited)?.after).toBe('23 bytes');
  });

  /** A record as another version of File Lens wrote it. */
  const by = (version: string, observation: string): Evidence => ({ ...makeEvidence(t, 'triage', observation, 'file header'), tool: `File Lens ${version}`, id: 'ev_' + fnv1a64(JSON.stringify([t.sha256, 'triage', observation, 'file header', version])).slice(0, 12) });
  const put = (name: string, x: unknown) => { writeFileSync(join(home, name), JSON.stringify(x)); return join(home, name); };
  it('checks every record with the version that wrote it, several versions together', () => {
    const all = [by('0.2.0', 'a'), by('0.3.1', 'b'), by('0.4.0-beta.1', 'c'), makeEvidence(t, 'triage', 'd', 'file header')], out = join(home, 'all.json');
    expect(all.every(idMatches)).toBe(true); exportEvidence(all, out, '9.9.9'); // whoever writes the export
    expect(readExport(out)).toMatchObject({ intact: true, problem: null, changedRecords: [] }); expect(importEvidence(out)).toMatchObject({ records: 4, added: 4, fromFileLens: '9.9.9' });
    for (const tool of ['File Lens 0.3.0', 'File Lens 0.2.0 ', 'File Lens', 'Other 0.2.0', undefined]) expect(idMatches({ ...all[0], tool } as Evidence), String(tool)).toBe(false);
    for (const junk of [null, {}, { id: all[0].id, tool: 'File Lens 0.2.0' }]) expect(idMatches(junk as never)).toBe(false);
  });
  it('says whether a record was wrong already or the export was changed', () => {
    const a = by('0.3.1', 'one'), b = by('0.3.1', 'two'), out = join(home, 'say.json');
    exportEvidence([a, { ...b, observation: 'three' }], out, '0.3.2');
    expect(() => importEvidence(out)).toThrow(new RegExp(`^Not imported: 1 record\\(s\\) do not match their ids \\(${b.id}\\), but the fingerprint over all records fits: they were like that when it was made\\.$`));
    exportEvidence([a, b], out, '0.3.2'); const x = JSON.parse(readFileSync(out, 'utf8'));
    expect(() => importEvidence(put('less.json', { ...x, records: [a] }))).toThrow(/^Not imported: the file was changed after export: every record matches its id, but/);
    expect(() => importEvidence(put('later.json', { ...x, records: [a, { ...b, at: '2020-01-01T00:00:00.000Z' }] }))).toThrow(/every record matches its id/);
    expect(() => importEvidence(put('both.json', { ...x, records: [a, null] }))).toThrow(/changed after export and 1 record\(s\) do not match/);
  });
});
