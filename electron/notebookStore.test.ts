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
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addFinding, emptyNotebook, logged, setBrief } from '../src/core/notebook';
import { bornAt, changeFile, stillWriting } from './fileLock';
import { addToNotebook, changeNotebook, earlierNotebooks, goOnWith, listNotebooks, notebooksDir, readNotebook, resetNotebook, setAside, watchNotebooks } from './notebookStore';

const home = mkdtempSync(join(tmpdir(), 'fl-nb-')); const realHome = process.env.HOME;
const KEY = `filelens.notebook.file.${'c'.repeat(64)}`, TARGET = { name: 'game.exe', kind: 'file' }, NAME = `file.${'c'.repeat(64)}.json`;
const file = () => join(notebooksDir(), NAME), lock = () => `${file()}.lock`, writer = join(home, 'writer.mjs');
const add = (text: string) => changeNotebook(KEY, (n) => addFinding({ ...(n ?? emptyNotebook(KEY)), target: TARGET }, text, []));
const texts = () => readNotebook(KEY)!.findings.map((f) => f.text), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeAll(async () => {
  process.env.HOME = home;
  // Another program that adds notes; with "hold" it stops for a while in the middle of writing one, or for good.
  await build({ stdin: { resolveDir: import.meta.dirname, loader: 'ts', contents: `import { addFinding, emptyNotebook } from '../src/core/notebook'; import { changeNotebook } from './notebookStore';
    const [key, who, count, hold] = process.argv.slice(2); for (let i = 0; i < Number(count); i++) await changeNotebook(key, (n) => { if (hold) { process.stdout.write('has it'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(hold)); } return addFinding(n ?? emptyNotebook(key), who + ' ' + i, []); });` }, bundle: true, platform: 'node', format: 'esm', outfile: writer });
});
beforeEach(() => { rmSync(join(home, '.config'), { recursive: true, force: true }); });
afterAll(() => { process.env.HOME = realHome; rmSync(home, { recursive: true, force: true }); });
const start = (...args: string[]) => spawn(process.execPath, [writer, KEY, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
const has = (p: ChildProcess) => new Promise((r) => p.stdout!.once('data', r)), ended = (p: ChildProcess) => new Promise((r) => p.once('exit', r));

describe('notebooks on disk', () => {
  it('programs that write at the same moment lose nothing', async () => {
    const PROGRAMS = 6, EACH = 25; let running = PROGRAMS;
    const ends = Array.from({ length: PROGRAMS }, async (_, k) => { const code = await ended(start(`program ${k}`, String(EACH))); running--; expect(code).toBe(0); });
    // This process is the window: it only knows what it had from its last save.
    let had = emptyNotebook(KEY), i = 0;
    while (running) { had = await addToNotebook(had, addFinding(had, `window ${i++}`, [])); await wait(1); }
    await Promise.all(ends);
    const want = [...Array.from({ length: PROGRAMS }, (_, k) => Array.from({ length: EACH }, (_x, n) => `program ${k} ${n}`)).flat(), ...Array.from({ length: i }, (_, n) => `window ${n}`)];
    expect(i).toBeGreaterThan(3); expect(texts().sort()).toEqual(want.sort()); expect(readdirSync(notebooksDir())).toEqual([NAME]);
  }, 20_000);

  it('a program that is held up while it writes keeps its turn: nobody goes over it, and it goes over nobody', async () => {
    const slow = start('slow', '1', '2500'); await has(slow); const t = performance.now(); let done = false; const mine = add('waited').then(() => { done = true; });
    await wait(1500); expect(done).toBe(false); await Promise.all([mine, ended(slow)]); expect(performance.now() - t).toBeGreaterThan(2000); expect(texts()).toEqual(['slow 0', 'waited']);
  });

  it('a lock of a program that was ended is taken away at once, by one of all who want it', async () => {
    await add('one'); const dead = start('never', '1', '60000'); await has(dead); expect(existsSync(lock())).toBe(true); dead.kill('SIGKILL'); await ended(dead); expect(existsSync(lock())).toBe(true);
    const left = readFileSync(lock(), 'utf8'); writeFileSync(`${lock()}.clear`, left); // and somebody else ended while taking it away
    const t = performance.now(); await Promise.all([ended(start('a', '5')), ended(start('b', '5')), ended(start('c', '5')), add('two')]);
    expect(performance.now() - t).toBeLessThan(3000); expect(texts()).toHaveLength(17); expect(readdirSync(notebooksDir())).toEqual([NAME]);
  });

  it('a number that another program has by now does not count as the one that made the lock', async () => {
    await add('one'); const dead = start('never', '1', '60000'); await has(dead); const by = JSON.parse(readFileSync(lock(), 'utf8')) as { pid: number }; dead.kill('SIGKILL'); await ended(dead);
    if (process.platform !== 'linux') return;
    writeFileSync(lock(), JSON.stringify({ ...by, pid: process.pid })); await add('two'); expect(texts()).toEqual(['one', 'two']);
  });

  // Only Linux says by itself when a program was started. Elsewhere the lock has no such mark, and the system is asked.
  it('a program that runs keeps its lock without that mark too, however long nothing moves', async () => {
    await add('one'); const slow = start('slow', '1', '60000'); await has(slow); const by = JSON.parse(readFileSync(lock(), 'utf8')) as { started?: string; born: number };
    writeFileSync(lock(), JSON.stringify({ ...by, started: undefined })); spawnSync('touch', ['-d', '10 minutes ago', lock()]); let done = false; const mine = add('two').then(() => { done = true; });
    await wait(8000); expect(done).toBe(false); expect(existsSync(lock())).toBe(true); slow.kill('SIGKILL'); await ended(slow); await mine; expect(texts()).toEqual(['one', 'two']);
  }, 15_000);
  it('but not when another program has its number by now', async () => {
    await add('one'); const slow = start('slow', '1', '60000'); await has(slow); const by = JSON.parse(readFileSync(lock(), 'utf8')) as { pid: number; born: number };
    const told = (await bornAt(by.pid))!; expect(Math.abs(told - by.born)).toBeLessThan(3000); expect(await bornAt(2 ** 22 + 1)).toBeNull();
    writeFileSync(lock(), JSON.stringify({ ...by, started: undefined, born: by.born - 3_600_000 })); const t = performance.now(); await add('two'); expect(performance.now() - t).toBeGreaterThan(1900); expect(texts()).toEqual(['one', 'two']); slow.kill('SIGKILL'); await ended(slow);
  }, 15_000);

  it('who loses the lock while writing cannot finish any more', async () => {
    await add('one'); const slow = start('slow', '1', '1500'); await has(slow); const by = JSON.parse(readFileSync(lock(), 'utf8')) as { id: string };
    // Somebody else took it away and has it now: what the slow one is about to put in place is gone, and it has to begin again.
    writeFileSync(lock(), JSON.stringify({ pid: process.pid, here: 'x', id: 'other' })); writeFileSync(file(), JSON.stringify(addFinding(readNotebook(KEY)!, 'by the new one', [])));
    await wait(1700); expect(texts()).toEqual(['one', 'by the new one']); expect(readdirSync(notebooksDir()).filter((f) => f.includes(by.id))).toEqual([]); rmSync(lock()); await ended(slow); expect(texts()).toEqual(['one', 'by the new one', 'slow 0']);
  }, 10_000);

  it('a lock whose maker cannot be asked for stays for a minute', async () => {
    await add('one'); writeFileSync(lock(), '{"pid":12,"started":"5","here":"another computer","id":"x"}'); let done = false; const mine = add('two').then(() => { done = true; });
    await wait(700); expect(done).toBe(false); rmSync(lock()); await mine; expect(texts()).toEqual(['one', 'two']);
    writeFileSync(lock(), ''); spawnSync('touch', ['-d', '2 minutes ago', lock()]); const t = performance.now(); await add('three'); expect(performance.now() - t).toBeGreaterThan(4500); expect(texts()).toHaveLength(3);
  }, 15_000);

  it('a lock that is gone while writing is noticed, and the change is made to what is there then', async () => {
    await add('one'); let calls = 0; const other = JSON.stringify(addFinding(readNotebook(KEY)!, 'written by somebody else meanwhile', []));
    await changeNotebook(KEY, (n) => { if (!calls++) { rmSync(lock()); writeFileSync(file(), other); } return addFinding(n!, 'two', []); });
    expect(calls).toBe(2); expect(texts()).toEqual(['one', 'written by somebody else meanwhile', 'two']);
  });

  it('changes of one program are made in the order they came in', async () => {
    const all = [add('1')]; expect(stillWriting()).not.toBeNull(); for (let i = 2; i < 9; i++) all.push(add(String(i))); await stillWriting(); expect(texts()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    await Promise.all(all); expect(stillWriting()).toBeNull(); await expect(changeFile(join(home, 'x', 'y.json'), () => { throw new Error('no'); })).rejects.toThrow('no'); expect(readdirSync(join(home, 'x'))).toEqual([]);
  });

  it('never writes over a notebook it cannot read; it can be put aside or started over, and is kept', async () => {
    const good = emptyNotebook(KEY);
    for (const [text, why] of [['{"version":1,"targetKey":"filelens.no', 'is damaged'], ['', 'is damaged'], [' \n', 'is damaged'], ['null', 'is damaged'], [JSON.stringify({ ...good, findings: undefined }), 'is damaged'], [JSON.stringify({ ...good, questions: [{ text: 'no id' }] }), 'is damaged'], ['{"version":2,"findings":["from the future"]}', 'was written by a newer File Lens']]) {
      mkdirSync(notebooksDir(), { recursive: true }); writeFileSync(file(), text);
      expect(() => readNotebook(KEY)).toThrow(why); await expect(add('new')).rejects.toThrow(why); await expect(addToNotebook(good, setBrief(good, 'x'))).rejects.toThrow(why);
      expect(readFileSync(file(), 'utf8')).toBe(text); expect(readdirSync(notebooksDir())).toEqual([NAME]); expect(listNotebooks()).toEqual([expect.objectContaining({ key: KEY, problem: expect.stringContaining(why) })]);
      if (why === 'is damaged') { const aside = await setAside(KEY); expect(readFileSync(aside!, 'utf8')).toBe(text); expect(readNotebook(KEY)).toBeNull(); expect(await setAside(KEY)).toBeNull(); rmSync(aside!); writeFileSync(file(), text); } else await expect(setAside(KEY)).rejects.toThrow(why);
      const { kept } = await resetNotebook(KEY, TARGET); expect(readFileSync(kept!, 'utf8')).toBe(text); await add('new'); expect(texts()).toEqual(['new']); rmSync(kept!); rmSync(file());
    }
    await add('fine'); expect(await setAside(KEY)).toBeNull(); expect(texts()).toEqual(['fine']);
  });

  it('a window that still shows the old notebook does not bring it back after starting over', async () => {
    const had = await add('old'); const { kept } = await resetNotebook(KEY, TARGET); expect(JSON.parse(readFileSync(kept!, 'utf8')).findings).toHaveLength(1);
    await addToNotebook(had, addFinding(had, 'typed just then', [])); expect(texts()).toEqual(['typed just then']);
    expect(listNotebooks()).toEqual([expect.objectContaining({ target: 'game.exe', findings: 1 })]);
  });

  it('says which notebook was written, and does not write what is there already', async () => {
    const seen: string[] = []; const off = watchNotebooks((key) => seen.push(key));
    try {
      await add('one'); await expect.poll(() => seen.length).toBeGreaterThan(0); expect(new Set(seen)).toEqual(new Set([KEY]));
      await wait(50); seen.length = 0; const n = readNotebook(KEY)!; await addToNotebook(n, n); await changeNotebook(KEY, (x) => x!);
      await wait(100); expect(seen).toEqual([]);
    } finally { off(); }
  });

  it('a wrong key is refused', () => { for (const bad of ['x', `filelens.notebook.../${'c'.repeat(64)}`, 'filelens.notebook.file.zz']) expect(() => readNotebook(bad)).toThrow('Not a notebook key.'); });

  it('offers the notes about the same website address after its page has changed, and goes on with them only when asked', async () => {
    const web = (c: string) => `filelens.notebook.website.${c.repeat(64)}`, page = (path: string) => ({ name: path, path, kind: 'website' }), url = 'https://shop.example/';
    const put = (key: string, path: string, text: string) => changeNotebook(key, (n) => ({ ...(text ? logged(addFinding(n ?? emptyNotebook(key), text, ['ev_1']), `finding: ${text}`) : n ?? emptyNotebook(key)), target: page(path) }));
    await put(web('a'), url, 'the oldest'); await wait(5); await put(web('b'), `${url}#top`, 'the newest'); await put(web('c'), 'https://shop.example/other', 'another page'); await put(web('d'), url, ''); await add('a file');
    const now = web('e'), before = readFileSync(join(notebooksDir(), `website.${'b'.repeat(64)}.json`), 'utf8');
    expect(earlierNotebooks(now, url).map((n) => n.key)).toEqual([web('b'), web('a')]); expect(earlierNotebooks(web('b'), url).map((n) => n.key)).toEqual([web('a')]);
    expect(earlierNotebooks(KEY, url)).toEqual([]); expect(earlierNotebooks(now, 'no address')).toEqual([]);
    await expect(goOnWith(now, web('c'), page(url))).rejects.toThrow(/no such earlier notebook/); expect(readNotebook(now)).toBeNull();
    const mine = await goOnWith(now, web('b'), page(url)); expect(mine).toMatchObject({ targetKey: now, target: page(url) }); expect(readNotebook(now)).toEqual(mine);
    expect(mine.findings.map((f) => [f.text, f.evidenceIds])).toEqual([['the newest', ['ev_1']]]); expect(mine.journal!.map((j) => j.what)).toEqual(['finding: the newest', `went on from the earlier notebook ${'b'.repeat(12)}, which is kept`]);
    expect(readFileSync(join(notebooksDir(), `website.${'b'.repeat(64)}.json`), 'utf8')).toBe(before);
    await expect(goOnWith(now, web('a'), page(url))).rejects.toThrow(/has something in it already/); expect(readNotebook(now)).toEqual(mine);
  });
});
