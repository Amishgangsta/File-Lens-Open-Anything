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
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { changesSummary } from './engine';

const dir = mkdtempSync(join(tmpdir(), 'fl-changes-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const put = (p: string, t: string) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, t); };

describe('what changed between two versions', () => {
  it('two app folders: the folder, the app\'s files and functions, the new address it calls', async () => {
    const a = join(dir, 'v1'), b = join(dir, 'v2');
    put(join(a, 'src/api.js'), 'export function load(id){return fetch("/api/items/" + id)}\nexport function save(x){return fetch("/api/save", {method:"POST"})}\nexport function list(){return 1}\n');
    put(join(a, 'README.txt'), 'v1');
    put(join(b, 'src/api.js'), 'export function load(id, opts){return fetch("/api/items/" + id)}\nexport function save(x){return fetch("/api/save", {method:"POST"})}\nexport function list(){return 1}\nexport function refund(id){return fetch("/api/refunds")}\n');
    put(join(b, 'README.txt'), 'v1');
    const r = (await changesSummary(a, b)).report;
    const kinds = r.sections.map((x) => x.kind);
    expect(kinds).toContain('folder'); expect(kinds[0]).toBe('javascript app');
    expect(r.sections.find((x) => x.kind === 'folder')!.headline).toBe('1 file(s) changed, 0 added, 0 removed, 1 the same.');
    const app = r.sections[0];
    expect(app.details).toEqual(expect.arrayContaining(['src/api.js: load parameters 1 → 2', 'src/api.js: new function refund', 'now calls /api/refunds']));
  });
  it('says plainly when nothing fits', async () => {
    await expect(changesSummary('no-such-run-1', 'no-such-run-2')).rejects.toThrow();
  });
});
