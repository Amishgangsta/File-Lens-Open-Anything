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
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { decompile, listFunctions, sessionShow } from '../agent/engine';
import { setNames } from './codeNotes';
import { runGhidra, stopGhidra } from './codeview';
import { alone, putInPlace } from './fileLock';

/** Stands in for Ghidra's analyzeHeadless: writes down how it was called, makes a project and answers for every address, or does what `now` says. */
const GHIDRA = `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2), opening = a.includes('-process'), now = fs.existsSync(__dirname + '/now') ? fs.readFileSync(__dirname + '/now', 'utf8') : '';
fs.appendFileSync(__dirname + '/calls', JSON.stringify(a) + '\\n');
if (opening && (now === 'empty' || !fs.existsSync(a[0] + '/program'))) { console.log('ERROR Abort due to error: No program files found within specified project folder: / (HeadlessAnalyzer)'); process.exit(1); }
if (opening && now === 'others') { console.log('INFO  FILELENS_OTHER_PROGRAM theirs (GhidraScript)'); process.exit(0); }
if (now === 'locked') { console.log('ERROR Abort due to error: ghidra.framework.store.LockException: Unable to lock project! /x (HeadlessAnalyzer)'); process.exit(1); }
const file = a[a.indexOf('-import') + 1], lib = __dirname + '/lib.so', at = fs.statSync(lib);
if (now === 'swapped') { fs.writeFileSync(lib, 'b program'); fs.utimesSync(lib, at.atimeMs / 1000, at.mtimeMs / 1000); } // as long as before, and dated the same
if (!opening) { fs.writeFileSync(a[0] + '/p.gpr', ''); fs.writeFileSync(a[0] + '/program', String(process.pid)); fs.mkdirSync(a[0] + '/p.rep/idata/00/~00000000.db', { recursive: true }); fs.writeFileSync(a[0] + '/p.rep/idata/00/~00000000.db/db.1.gbf', 'data'); fs.writeFileSync(a[0] + '/read', fs.readFileSync(file)); fs.writeFileSync(a[0] + '/beside', fs.readdirSync(require('path').dirname(file)).join(' ')); }
const k = a.indexOf('FileLensDecompile.java'), list = fs.readFileSync(a[k + 4].slice(1), 'utf8').split('\\n').map(Number);
const text = JSON.stringify({ ghidraImageBase: '0x100000', totalFunctions: list.length, limit: 1, missing: [], decompiled: list.length, functions: list.map((entry) => ({ entry, name: 'FUN_' + entry.toString(16), code: 'void f(void)\\n{\\n}' })) });
fs.writeFileSync(a[k + 1], now === 'half' ? text.slice(0, 80) : now === 'other' ? '{}' : text);
process.exit(now === 'fails' ? 1 : 0);
`;
const make = (script = GHIDRA) => {
  const dir = mkdtempSync(join(tmpdir(), 'fl-ghidra-')), headless = join(dir, 'analyzeHeadless'), lib = join(dir, 'lib.so'), sha = createHash('sha256').update('a program').digest('hex'), root = join(dir, 'cache'), mine = join(root, sha); writeFileSync(headless, script); chmodSync(headless, 0o755); mkdirSync(mine, { recursive: true }); writeFileSync(lib, 'a program');
  const run = (addr = 0x1000) => runGhidra({ analyzeHeadless: headless, scriptDir: dir, cacheRoot: root, path: lib, sha256: sha, baseAddress: 0, addresses: [addr], limit: 10, onProgress: () => undefined });
  const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : []);
  const put = (f: string, text = '{}') => { mkdirSync(dirname(join(mine, f)), { recursive: true }); writeFileSync(join(mine, f), text); };
  const read = (f: string) => readFileSync(join(mine, 'project', f), 'utf8');
  return { dir, mine, lib, sha, run, put, read, how: () => calls().map((c) => (c.includes('-import') ? 'import' : 'open')), calls, kept: () => readdirSync(mine).sort(), program: () => readFileSync(join(mine, 'project', 'program'), 'utf8'), now: (what: string) => writeFileSync(join(dir, 'now'), what) };
};
const running = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const WHOLE = ['decompiled.json', 'project'];

describe.skipIf(process.platform === 'win32')('Ghidra runs', () => {
  it('imports a program once and opens the saved analysis after that', async () => {
    const g = make(); await g.run(); expect(g.how()).toEqual(['import']); expect(g.kept()).toEqual(WHOLE);
    const c = await g.run(0x2000); expect(g.calls()[1]).toEqual(expect.arrayContaining(['-process', '-recursive', '-noanalysis', '-readOnly', `sha256=${g.sha}`])); expect(g.calls().map((a) => a.includes('imported'))).toEqual([true, false]); expect(c.functions.map((f) => f.entry)).toEqual([0x1000, 0x2000]); expect(g.kept()).toEqual(WHOLE);
  });
  it('keeps nothing of an import that did not go well to its end, and does it again', async () => {
    for (const what of ['fails', 'half', 'other']) {
      const g = make(); g.now(what); await expect(g.run()).rejects.toThrow(/^Ghidra finished without results \(exit [01]\)/); expect(g.kept(), what).toEqual([]);
      g.now(''); expect((await g.run()).decompiled).toBe(1); expect(g.how()).toEqual(['import', 'import']); expect(g.kept()).toEqual(WHOLE);
    }
  });
  it('leaves what is kept as it is when a later run goes wrong', async () => {
    const g = make(); await g.run(); const was = g.program(); for (const what of ['fails', 'half', 'locked']) { g.now(what); await expect(g.run(0x2000)).rejects.toThrow(what === 'locked' ? /already working on this program in another window or program/ : /without results/); }
    g.now(''); expect((await g.run(0x3000)).functions.map((f) => f.entry)).toEqual([0x1000, 0x3000]); expect(g.program()).toBe(was); expect(g.how()).toEqual(['import', 'open', 'open', 'open', 'open']);
  });
  it('keeps nothing under the fingerprint of a program that is no longer there', async () => {
    const g = make(); writeFileSync(g.lib, 'another one'); await expect(g.run()).rejects.toThrow(/changed or replaced meanwhile/); expect(g.calls()).toEqual([]); expect(g.kept()).toEqual([]);
  });
  it('gives Ghidra a copy of its own, so a program that is swapped meanwhile does not get in', async () => {
    const g = make(); for (const n of ['lib.pdb', 'other.debug', 'lib.txt']) writeFileSync(join(g.dir, n), n); mkdirSync(join(g.dir, 'lib.so.dSYM'));
    g.now('swapped'); await g.run(); expect(g.read('read')).toBe('a program'); expect(readFileSync(g.lib, 'utf8')).toBe('b program'); expect(g.kept()).toEqual(WHOLE);
    expect(g.read('beside').split(' ').sort()).toEqual(['lib.pdb', 'lib.so', 'lib.so.dSYM', 'other.debug']); // what Ghidra looks for beside a program
    expect(['lib.pdb', 'other.debug'].map((n) => readFileSync(join(g.dir, n), 'utf8'))).toEqual(['lib.pdb', 'other.debug']);
  });
  it('leaves the project of another File Lens that was ready first', async () => {
    for (const before of ['nothing', 'cut off', 'empty']) {
      const g = make(); if (before !== 'nothing') g.put('project/p.gpr', before); if (before === 'empty') g.put('decompiled.json');
      // Somebody else has the list of functions at this moment. While this one waits for it, the other one puts its project there and works with it.
      g.put('decompiled.json.lock', '{"half'); const mine = g.run(); while (!g.how().includes('import') || !readdirSync(g.mine).some((n) => n.startsWith('run-') && existsSync(join(g.mine, n, 'decompiled.json')))) await new Promise((r) => setTimeout(r, 20));
      await new Promise((r) => setTimeout(r, 300)); rmSync(join(g.mine, 'project'), { recursive: true, force: true }); g.put('project/p.gpr', 'theirs'); g.put('project/program', 'theirs'); g.put('decompiled.json'); rmSync(join(g.mine, 'decompiled.json.lock'));
      expect((await mine).decompiled, before).toBe(1); expect(g.program(), before).toBe('theirs'); expect(g.kept(), before).toEqual(WHOLE);
    }
  });
  it('does not open or replace a project while another File Lens is at it', async () => {
    const g = make(); await g.run();
    let done = false, free!: () => void, acquired!: () => void;
    const held = new Promise<void>((resolve) => { free = resolve; });
    const ready = new Promise<void>((resolve) => { acquired = resolve; });
    const other = alone(join(g.mine, 'project'), () => { acquired(); return held; }, () => null);
    // Starting the first operation does not guarantee that it has acquired the lock.
    await ready;
    const mine = g.run(0x2000).then(() => { done = true; });
    try {
      await new Promise((r) => setTimeout(r, 500));
      expect(done).toBe(false);
      expect(g.how()).toEqual(['import']);
    } finally {
      free(); await other; await mine;
    }
    expect(g.how()).toEqual(['import', 'open']);
    expect(g.kept()).toEqual(WHOLE);
  });
  it('puts the old folder back when the new one can not take its place', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-place-')), at = (n: string) => join(dir, n); mkdirSync(at('project')); writeFileSync(at('project/x'), 'old');
    expect(() => putInPlace(at('none'), at('project'), at('aside'))).toThrow(/ENOENT/); expect(readFileSync(at('project/x'), 'utf8')).toBe('old');
    mkdirSync(at('new')); putInPlace(at('new'), at('project'), at('aside')); expect(readdirSync(at('project'))).toEqual([]); expect(readFileSync(at('aside/x'), 'utf8')).toBe('old');
  });
  it('takes over what an earlier version kept, and does an import again that was cut off there', async () => {
    const good = make(); good.put('project/p.gpr'); good.put('project/program', 'old'); good.put('decompiled.json'); await good.run(); expect(good.how()).toEqual(['open']); expect(good.program()).toBe('old');
    const cut = make(); cut.put('project/p.gpr'); await cut.run(); expect(cut.how()).toEqual(['open', 'import']); await cut.run(); expect(cut.how()).toEqual(['open', 'import', 'open']); expect(cut.kept()).toEqual(WHOLE);
    const empty = make(); empty.put('project/p.gpr'); empty.put('decompiled.json'); await empty.run(); expect(empty.how()).toEqual(['open', 'import']); await empty.run(); expect(empty.how()).toEqual(['open', 'import', 'open']); expect(empty.kept()).toEqual(WHOLE);
  });
  const DATA = 'project/p.rep/idata/00/~00000000.db/db.7.gbf';
  it('opens a project whose list of functions is missing, with the work somebody did in it by hand', async () => {
    const g = make(); g.put('project/p.gpr'); g.put('project/program', 'names given by hand'); g.put(DATA, 'by hand'); const c = await g.run();
    expect(g.how()).toEqual(['open']); expect(c.decompiled).toBe(1); expect(g.program()).toBe('names given by hand'); expect(g.kept()).toEqual(WHOLE);
  });
  it('never removes a project with programs in it, also when this one is not among them', async () => {
    const g = make(); g.put('project/p.gpr'); g.put('project/program', 'theirs'); g.put(DATA, 'by hand'); g.now('others'); await g.run(); expect(g.how()).toEqual(['open', 'import']);
    const [list, project, before] = g.kept(); expect([list, project, before.slice(0, 17)]).toEqual([...WHOLE, 'project-before-20']); expect(readFileSync(join(g.mine, before, DATA.slice(8)), 'utf8')).toBe('by hand'); expect(g.program()).not.toBe('theirs');
    g.now(''); await g.run(); expect(g.how()).toEqual(['open', 'import', 'open']); expect(g.kept()).toHaveLength(3);
  });
  it('puts the old project back that a File Lens had put aside when it was ended', async () => {
    const g = make(); g.put('project-before-2026-12-27/x', 'older'); g.put('project-before-2026-12-28/p.gpr'); g.put('project-before-2026-12-28/program', 'theirs'); g.put('project-before-2026-12-28/' + DATA.slice(8), 'by hand');
    await g.run(); expect(g.how()).toEqual(['open']); expect(g.program()).toBe('theirs'); expect(g.kept()).toEqual([...WHOLE, 'project-before-2026-12-27']);
  });
  it('tells who works on a project whether the lock is still its own', async () => {
    const what = join(mkdtempSync(join(tmpdir(), 'fl-alone-')), 'project'), seen: boolean[] = [];
    await alone(what, async (ours) => { seen.push(await ours()); writeFileSync(`${what}.lock`, '{"id":"somebody else"}'); seen.push(await ours()); }, () => null); expect(seen).toEqual([true, false]);
  });
  it('removes what a File Lens left behind that was ended in the middle, and nothing of one that still runs', async () => {
    const g = make(), ended = spawnSync('true').pid; g.put(`run-${ended}-abc/addresses.txt`); g.put(`run-${process.ppid}-abc/addresses.txt`); g.put('run-of-mine/notes.txt');
    await g.run(); expect(g.kept()).toEqual([...WHOLE, `run-${process.ppid}-abc`, 'run-of-mine']);
  });
  it('ends Ghidra itself when it is stopped, waits for that, and can start again right away', async () => {
    // Its Java takes a moment to end, as the real one does.
    const g = make(`#!/bin/sh\nif [ -e "$(dirname "$0")/child" ]; then exec "$(dirname "$0")/good" "$@"; fi\nsh -c 'trap "sleep 0.4; exit 143" TERM; echo $$ > "$0"; while :; do sleep 0.05; done' "$(dirname "$0")/child" &\nwait\n`);
    writeFileSync(join(g.dir, 'good'), GHIDRA); chmodSync(join(g.dir, 'good'), 0o755);
    expect(stopGhidra()).toBeNull(); const ended = expect(g.run()).rejects.toThrow('Ghidra was stopped.'); await expect(g.run()).rejects.toThrow('Ghidra is already running.');
    while (!existsSync(join(g.dir, 'child')) || !readFileSync(join(g.dir, 'child'), 'utf8').trim()) await new Promise((r) => setTimeout(r, 20));
    const pid = Number(readFileSync(join(g.dir, 'child'), 'utf8')); expect(running(pid)).toBe(true); void stopGhidra();
    const again = g.run(); await again; expect(running(pid)).toBe(false); await ended; expect(g.kept()).toEqual(WHOLE); expect(stopGhidra()).toBeNull();
  });
});

/** A small program (ELF, x86-64) with these functions, 16 bytes apart from 0x1000 on. The one called "data" lies where nothing is run. */
function program(names: string[]) {
  const le = (n: number, size: number) => Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** i) % 256), text = names.flatMap(() => [0x31, 0xc0, 0xc3, ...new Array<number>(13).fill(0xcc)]);
  const put = (list: string[]) => { const at: number[] = [], b = [0]; for (const x of list) { at.push(b.length); b.push(...Buffer.from(x), 0); } return { at, b }; }, str = put(names), sh = put(['.text', '.data', '.symtab', '.strtab', '.shstrtab']);
  const sym = [...new Array<number>(24).fill(0), ...names.flatMap((n, i) => (n === 'data' ? [...le(str.at[i], 4), 0x12, 0, ...le(2, 2), ...le(0x3000, 8), ...le(3, 8)] : [...le(str.at[i], 4), 0x12, 0, ...le(1, 2), ...le(0x1000 + 16 * i, 8), ...le(3, 8)]))];
  const parts = [text, new Array<number>(64).fill(0), sym, str.b, sh.b], at: number[] = []; let end = 0x1000; for (const p of parts) { at.push(end); end = Math.ceil((end + p.length) / 16) * 16; }
  const section = (i: number, type: number, flags: number, addr: number, link = 0, size = 0) => [...le(sh.at[i], 4), ...le(type, 4), ...le(flags, 8), ...le(addr, 8), ...le(at[i], 8), ...le(parts[i].length, 8), ...le(link, 4), ...le(1, 4), ...le(16, 8), ...le(size, 8)];
  const out = Buffer.alloc(end + 6 * 64); parts.forEach((p, i) => out.set(p, at[i])); out.set([0, 0, 0, 0, ...new Array<number>(60).fill(0), ...section(0, 1, 6, 0x1000), ...section(1, 1, 3, 0x3000), ...section(2, 2, 0, 0, 4, 24), ...section(3, 3, 0, 0), ...section(4, 3, 0, 0)], end);
  out.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, ...new Array<number>(9).fill(0), ...le(2, 2), ...le(62, 2), ...le(1, 4), ...le(0x1000, 8), ...le(64, 8), ...le(end, 8), ...le(0, 4), ...le(64, 2), ...le(56, 2), ...le(1, 2), ...le(64, 2), ...le(6, 2), ...le(5, 2), ...le(1, 4), ...le(5, 4), ...le(0, 8), ...le(0, 8), ...le(0, 8), ...le(end, 8), ...le(end, 8), ...le(0x1000, 8)]);
  return out;
}

const BASH = '/bin/bash', was = { PATH: process.env.PATH, HOME: process.env.HOME };
describe.skipIf(!existsSync(BASH) || process.platform !== 'linux')('one function for Ghidra', () => {
  afterEach(() => { process.env.PATH = was.PATH; process.env.HOME = was.HOME; });
  it('takes a name from the program itself, without working through the whole program first', async () => {
    const g = make(), say: string[] = []; process.env.PATH = `${g.dir}:${was.PATH}`; process.env.HOME = g.dir;
    const a = await decompile(BASH, 'add_alias', (s) => say.push(s), 'ghidra') as { function: { address: string; name: string; ghidraName: string }; code: string };
    expect(a.function.name).toBe('add_alias'); expect(a.function.ghidraName).toBe(`FUN_${a.function.address.slice(2)}`); expect(a.code).toContain('void f(void)'); expect(g.calls()).toHaveLength(1);
    expect((await sessionShow()).report.codeAnalyses).toBe(0);
    expect((await decompile(BASH, a.function.address, undefined, 'ghidra') as typeof a).function).toEqual(a.function); expect(g.calls()).toHaveLength(1); // kept from the first time
    expect(say).toEqual(['Ghidra is importing and analysing the program (this can take minutes)']);
  });
  it('means the same function by a name before and after the whole program was read', async () => {
    const g = make(); process.env.PATH = `${g.dir}:${was.PATH}`; process.env.HOME = g.dir;
    const bytes = program(['main', 'open', 'close', 'a.step', 'b.step', 'c.only', 'load', 'data']), sha = createHash('sha256').update(bytes).digest('hex'), file = (n: string) => { const f = join(g.dir, n); writeFileSync(f, bytes); return f; };
    await setNames(sha, file('notes'), [{ addr: 0x1000, name: 'close' }, { addr: 0x1060, name: 'fetch' }]); // two are called "close" now, and "load" is called "fetch"
    const ask = async (f: string, name: string) => { try { const { function: x } = await decompile(f, name, undefined, 'ghidra') as { function: { address: string; name: string } }; return `${x.name} at ${x.address}`; } catch (e) { return (e as Error).message.split('.')[0]; } };
    const names = ['open', 'close', 'step', 'only', 'fetch', 'load', 'main', '0x1010'], before: string[] = [], quick: string[] = [];
    for (const [i, name] of names.entries()) { const had = (await sessionShow()).report.codeAnalyses; before.push(await ask(file(`p${i}`), name)); if ((await sessionShow()).report.codeAnalyses === had) quick.push(name); }
    expect(before).toEqual(['open at 0x1010', 'close at 0x1000', 'a.step at 0x1030', 'c.only at 0x1050', 'fetch at 0x1060', 'No function or import named "load"', 'No function or import named "main"', 'open at 0x1010']);
    expect(quick).toEqual(['open', 'only', 'fetch', '0x1010']); // the others can't be told from the table alone
    const read = file('read'); await listFunctions(read); const after: string[] = []; for (const name of names) after.push(await ask(read, name)); expect(after).toEqual(before);
    expect(await ask(file('d'), 'data')).toBe('No function or import named "data"'); // a name for data is not taken for a function
  });
});
