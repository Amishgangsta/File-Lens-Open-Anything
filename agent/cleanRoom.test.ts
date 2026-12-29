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
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FROM_OUTSIDE, INSIDE, refusedInCleanRoom, runTool } from './cleanRoom';
import { main } from './cli';
import { identify } from './engine';
import { allTools } from './mcp';

const cfg = mkdtempSync(join(tmpdir(), 'fl-cleanroom-')), file = join(cfg, 'filelens', 'filelens-settings.json'), was = { ...process.env };
const app = join(cfg, 'app.apk'), sorted = () => allTools();
/** A ZIP with one entry, stored. */
const zip = (name: string, text: string) => {
  const n = Buffer.from(name), d = Buffer.from(text), local = Buffer.alloc(30), dir = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt32LE(d.length, 18); local.writeUInt32LE(d.length, 22); local.writeUInt16LE(n.length, 26);
  dir.writeUInt32LE(0x02014b50); dir.writeUInt32LE(d.length, 20); dir.writeUInt32LE(d.length, 24); dir.writeUInt16LE(n.length, 28);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([local, n, d, dir, n, end]);
};
const set = (text: string) => writeFileSync(file, text);
// Evidence is kept in the home folder: these tests must not write into the one of whoever runs them.
beforeAll(() => { Object.assign(process.env, { XDG_CONFIG_HOME: cfg, HOME: cfg, USERPROFILE: cfg }); mkdirSync(join(cfg, 'filelens')); writeFileSync(app, zip('AndroidManifest.xml', 'secret name inside')); });
beforeEach(() => set('{"readMode":"clean"}'));
afterAll(() => { for (const k of ['XDG_CONFIG_HOME', 'HOME', 'USERPROFILE']) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; rmSync(cfg, { recursive: true, force: true }); });

describe('Clean room for the tools', () => {
  it('has every tool on exactly one list, and every name on the list belongs to a tool', () => {
    const names = sorted().map((t) => t.name); expect(names.length).toBeGreaterThan(240);
    expect(names.filter((n) => FROM_OUTSIDE.has(n) === INSIDE.test(n))).toEqual([]); // sort a new tool in agent/cleanRoom.ts: what does it read?
    expect([...FROM_OUTSIDE].filter((n) => !names.includes(n) && !/^filelens_(asset_|generate_)/.test(n))).toEqual([]);
  });

  it('runs no tool that reads inside, whoever asks', async () => {
    let ran = 0; const inside = sorted().filter((t) => INSIDE.test(t.name)); expect(inside.length).toBeGreaterThan(130);
    for (const t of inside) await expect(runTool({ ...t, run: () => { ran++; } }, {}), t.name).rejects.toThrow(/^Clean room is on: ".+" reads inside a target.+Only the person switches to Deep/);
    await expect(runTool({ name: 'filelens_brand_new', title: 'Brand new', run: () => { ran++; } }, {})).rejects.toThrow(/not on the list/);
    expect(ran).toBe(0); expect(await runTool({ name: 'filelens_notebook', title: 'Notebook', run: () => 'read' }, {})).toBe('read');
    set('{"readMode":"deep"}'); expect(await runTool({ name: 'filelens_strings', title: 'Strings', run: () => 'read' }, {})).toBe('read');
  });

  it('looks at what is asked where that decides', () => {
    const tool = (name: string) => ({ name: `filelens_${name}`, title: name });
    expect(refusedInCleanRoom(tool('open'), { path: '/x' })).toBeNull(); expect(refusedInCleanRoom(tool('open'), { path: '/x', code: 'true' })).toMatch(/analyses a program's code/);
    expect(refusedInCleanRoom(tool('android_run_and_watch'), {})).toBeNull(); expect(refusedInCleanRoom(tool('android_run_and_watch'), { trace: true })).toMatch(/from the inside/);
    const c = (name: string, capture: object) => { const d = join(cfg, name); mkdirSync(d); writeFileSync(join(d, 'capture.json'), JSON.stringify({ startUrl: 'https://example.test/', pages: [], scripts: [], ...capture })); return d; };
    const clean = c('clean', { clean: true }), deep = c('deep', { clean: false });
    for (const [n, k] of [['website_backend', 'capture'], ['bundle_export', 'capture'], ['ledger_build', 'source']]) { expect(refusedInCleanRoom(tool(n), { [k]: clean })).toBeNull(); expect(refusedInCleanRoom(tool(n), { [k]: deep })).toMatch(/made in Deep/); }
    expect(refusedInCleanRoom(tool('compare_website_captures'), { a: clean, b: deep })).toMatch(/made in Deep/); expect(refusedInCleanRoom(tool('ledger_show'), { ledger: 'none' })).toMatch(/ledger/);
    const l = (name: string, source: object) => { const f = join(cfg, `${name}-ledger`); mkdirSync(f); writeFileSync(join(f, 'ledger.json'), JSON.stringify({ kind: 'filelens-ledger', name, source, expectations: [] })); return f; };
    expect(refusedInCleanRoom(tool('ledger_show'), { ledger: l('a', { kind: 'website capture', ref: join(clean, 'capture.json') }) })).toBeNull();
    expect(refusedInCleanRoom(tool('ledger_show'), { ledger: l('b', { kind: 'website capture', ref: join(deep, 'capture.json') }) })).toMatch(/read inside/);
    expect(refusedInCleanRoom(tool('ledger_show'), { ledger: l('c', { kind: 'javascript app', ref: app }) })).toMatch(/read inside/);
  });

  it('hands out nothing from a build that was worked on in Deep, and gives the builder no file', () => {
    const tool = (name: string) => ({ name: `filelens_${name}`, title: name }), b = (name: string, request?: object) => { const d = join(cfg, name); mkdirSync(d); if (request) writeFileSync(join(d, 'REQUEST.json'), JSON.stringify(request)); return d; };
    const clean = b('build-clean', { cleanRoom: true }), deep = [b('build-deep', { cleanRoom: false }), b('build-old', { appName: 'Shop' }), b('build-none')];
    for (const n of ['rebuild_status', 'rebuild_activity', 'rebuild_question', 'rebuild_questions', 'rebuild_check']) { expect(refusedInCleanRoom(tool(n), { projectDir: clean }), n).toBeNull(); for (const d of deep) expect(refusedInCleanRoom(tool(n), { projectDir: d }), n).toMatch(/worked on in Deep/); }
    expect(refusedInCleanRoom(tool('rebuild_stop'), { projectDir: deep[0] })).toBeNull();
    expect(refusedInCleanRoom(tool('rebuild_start'), { projectDir: clean, brief: 'A shop.' })).toBeNull(); expect(refusedInCleanRoom(tool('rebuild_start'), { projectDir: clean, briefFile: '/x/BRIEF.md' })).toMatch(/takes the brief from a file/);
    for (const n of ['bundle_verify', 'bundle_import']) expect(refusedInCleanRoom(tool(n), { bundle: '/x' }), n).toMatch(/reads inside/);
  });

  it('gives no answer from Deep any more once Clean room is on', async () => {
    const said: string[] = [], strings = (end: () => unknown) => ({ name: 'filelens_strings', title: 'Strings', run: (_a: unknown, say: (m: string) => void) => { say('before'); set('{"readMode":"clean"}'); say('inside'); return end(); } });
    set('{"readMode":"deep"}'); await expect(runTool(strings(() => 'inside'), {}, (m) => said.push(m))).rejects.toThrow(/^Clean room was turned on while "Strings" was running, so its answer is not given\./);
    set('{"readMode":"deep"}'); await expect(runTool(strings(() => { throw new Error('inside'); }), {}, (m) => said.push(m))).rejects.toThrow(/^Clean room was turned on while "Strings" was running, so its answer is not given\./); expect(said).toEqual(['before', 'before']);
    set('{"readMode":"deep"}'); expect(await runTool({ name: 'filelens_notebook', title: 'Notebook', run: () => { set('{"readMode":"clean"}'); return 'yours'; } }, {})).toBe('yours');
  });

  it('is refused on the command line too, and says what a file is without looking inside', async () => {
    const said: string[] = [], log = console.log, err = console.error; console.log = console.error = (...a: unknown[]) => { said.push(a.join(' ')); };
    try { expect(await main(['inspect', app])).not.toBe(0); expect(await main(['strings', app, 'secret'])).toBe(1); expect(await main(['identify', app])).toBe(0); } finally { console.log = log; console.error = err; }
    expect(said.join('\n')).toMatch(/Clean room is on: /); expect(said.join('\n')).toMatch(/Android app \(APK\)/); expect(said.join('\n')).toMatch(/Inside: +not looked at \(Clean room\)/); expect(said.join('\n')).not.toMatch(/Archive entries|DEX files|AndroidManifest|secret/);
    const o = await identify(app); expect(o.triage.kind).toBe('apk'); expect(o.triage.facts.map((f) => f.label)).toEqual(['Size', 'Inside']); expect(o.evidence.map((e) => e.observation)).toEqual(['Identified as: Android app (APK)', expect.stringMatching(/^Size: /)]);
    set('{}'); expect((await identify(app)).triage.facts.find((f) => f.label === 'Archive entries')?.value).toBe('1');
  });
});
