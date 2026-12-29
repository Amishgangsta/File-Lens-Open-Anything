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
import { addFinding, emptyNotebook, removeFinding, setBrief, startOver, type Notebook, type Unsaved } from './notebook';
import { NotebookKeeper, type NotebookDisk } from './notebookKeeper';
import { mergeNotebooks, sameContents } from './notebookMerge';

const KEY = `filelens.notebook.file.${'b'.repeat(64)}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const copy = (n: Notebook) => JSON.parse(JSON.stringify(n)) as Notebook;
const texts = (n: Notebook) => n.findings.map((f) => f.text);

/** A disk that takes its time, and a tool that writes to it. */
class Disk implements NotebookDisk {
  there: Notebook | null = null; saves = 0; broken = ''; delay = () => 1; told: () => void = () => {};
  load = async () => { await wait(this.delay()); if (this.broken) throw new Error(this.broken); const n = this.there && copy(this.there); await wait(this.delay()); return n; };
  save = async (base: Notebook, mine: Notebook) => { const [b, m] = [copy(base), copy(mine)]; await wait(this.delay()); if (this.broken) throw new Error(this.broken); this.saves++; const n = this.there ? mergeNotebooks(b, m, this.there) : m; this.there = copy(n); this.told(); await wait(this.delay()); return copy(n); };
  tool(change: (n: Notebook) => Notebook) { this.there = copy(change(this.there ?? emptyNotebook(KEY))); this.told(); }
}
function open(disk: Disk, local = emptyNotebook(KEY), late: Unsaved[] = []) {
  const w = { shown: local, problem: '', kept: { here: local, before: null as Notebook | null }, arrived: [] as string[], keeper: null as unknown as NotebookKeeper };
  w.keeper = new NotebookKeeper(local, disk, { show: (n) => { w.shown = n; }, problem: (err) => { w.problem = err?.message ?? ''; }, keep: (here, b) => { w.kept = { here, before: b }; }, arrived: (u) => w.arrived.push(u.id) }, late);
  disk.told = () => void w.keeper.look(); return w;
}

describe('the notebook in a window and the one on disk', () => {
  it('a note from a tool shows up by itself, and a note typed then keeps it', async () => {
    const disk = new Disk(), w = open(disk); await w.keeper.look();
    disk.tool((n) => addFinding(n, 'NOTE FROM THE TOOL', [])); await wait(20); expect(texts(w.shown)).toEqual(['NOTE FROM THE TOOL']);
    w.keeper.change(addFinding(w.keeper.now, 'NOTE TYPED IN THE WINDOW', [])); await wait(20);
    expect(texts(disk.there!)).toEqual(['NOTE FROM THE TOOL', 'NOTE TYPED IN THE WINDOW']); expect(texts(w.shown)).toEqual(texts(disk.there!));
  });

  it('nobody has to be told: without the watching nothing is lost either', async () => {
    const disk = new Disk(), w = open(disk); await w.keeper.look(); disk.told = () => {};
    disk.tool((n) => addFinding(n, 'tool', [])); w.keeper.change(addFinding(w.keeper.now, 'window', [])); await wait(20);
    expect(texts(disk.there!)).toEqual(['tool', 'window']); expect(texts(w.shown)).toEqual(['tool', 'window']);
  });

  it('typing fast saves the last state, not every key', async () => {
    const disk = new Disk(); disk.delay = () => 4; const w = open(disk); await w.keeper.look();
    for (let i = 1; i <= 30; i++) { w.keeper.change(setBrief(w.keeper.now, 'x'.repeat(i))); await wait(1); }
    expect(w.shown.brief).toHaveLength(30); await wait(60); expect(disk.there!.brief).toBe('x'.repeat(30)); expect(disk.saves).toBeLessThan(20);
  });

  it('a notebook that is only in this window goes to the disk, an old copy of it does not', async () => {
    const local = addFinding(emptyNotebook(KEY), 'kept in the window', []), disk = new Disk(), w = open(disk, local); await w.keeper.look();
    expect(texts(disk.there!)).toEqual(['kept in the window']);
    const later = new Disk(); later.there = addFinding(emptyNotebook(KEY), 'newer', []); const v = open(later, local); await v.keeper.look();
    expect(texts(v.shown)).toEqual(['newer']); expect(texts(later.there)).toEqual(['newer']); expect(later.saves).toBe(0); expect(texts(w.shown)).toEqual(['kept in the window']);
    const nothing = new Disk(); await open(nothing).keeper.look(); expect(nothing.there).toBeNull();
  });

  it('says why saving fails, keeps what was typed and saves it as soon as that works', async () => {
    const disk = new Disk(), w = open(disk); await w.keeper.look(); disk.broken = 'The notebook is damaged';
    w.keeper.change(addFinding(w.keeper.now, 'typed', [])); await wait(15); expect(w.problem).toBe('The notebook is damaged'); expect(texts(w.shown)).toEqual(['typed']);
    disk.broken = ''; await w.keeper.look(); expect(w.problem).toBe(''); expect(texts(disk.there!)).toEqual(['typed']);
  });

  it('tries again by itself when saving fails', async () => {
    const disk = new Disk(), w = open(disk); await w.keeper.look(); disk.broken = 'busy'; w.keeper.change(addFinding(w.keeper.now, 'typed', [])); await wait(30); expect(w.problem).toBe('busy');
    disk.broken = ''; await expect.poll(() => disk.there && texts(disk.there), { timeout: 3000 }).toEqual(['typed']); expect(w.problem).toBe('');
  });

  it('what never reached the disk is kept with what it was before, and goes there at the next start', async () => {
    const disk = new Disk(); disk.tool((n) => setBrief(addFinding(n, 'old', []), 'What is it')); const w = open(disk); await w.keeper.look(); expect(w.kept.before).toBeNull();
    disk.broken = 'the disk is full'; w.keeper.change(setBrief(addFinding(w.keeper.now, 'typed', []), 'What is it?')); await wait(15); w.keeper.close();
    disk.broken = ''; disk.told = () => {}; disk.tool((n) => addFinding(n, 'tool', []));
    const other = { id: '2', before: emptyNotebook(KEY), mine: addFinding(emptyNotebook(KEY), 'typed in another window', []) }, late = [{ id: '1', before: copy(w.kept.before!), mine: copy(w.kept.here) }, other];
    disk.broken = 'still full'; const next = open(disk, copy(w.kept.before!), late); await next.keeper.look(); expect([next.problem, next.arrived]).toEqual(['still full', []]);
    disk.broken = ''; await next.keeper.look(); expect(next.arrived).toEqual(['1', '2']); expect(texts(disk.there!)).toEqual(['old', 'tool', 'typed', 'typed in another window']); expect(disk.there!.brief).toBe('What is it?');
    expect(next.problem).toBe(''); expect(sameContents(next.shown, disk.there)).toBe(true); next.keeper.change(addFinding(next.keeper.now, 'x', [])); expect(next.kept.before).not.toBeNull(); await wait(15); expect(next.kept.before).toBeNull();
  });

  it('closing the window right after a key saves that key too', async () => {
    const disk = new Disk(); disk.delay = () => 6; const w = open(disk); await w.keeper.look();
    // Like the program: one after the other, in the order they were sent.
    const save = disk.save; let before: Promise<unknown> = Promise.resolve(); disk.save = (b, m) => { const [x, y] = [copy(b), copy(m)], run = before.then(() => save(x, y)); before = run.catch(() => {}); return run; };
    for (const t of ['W', 'Wh', 'Wha', 'What']) { w.keeper.change(setBrief(w.keeper.now, t)); await wait(2); }
    w.keeper.flush(); w.keeper.flush(); w.keeper.close(); await wait(120); expect(disk.there!.brief).toBe('What'); expect(disk.saves).toBeLessThan(5);
  });

  it('a notebook that a tool started over stays that way, with what was typed just then', async () => {
    const disk = new Disk(); disk.tool((n) => setBrief(addFinding(n, 'old', []), 'Old')); const w = open(disk); await w.keeper.look(); disk.told = () => {};
    disk.tool(() => startOver(KEY, { name: 'x', kind: 'file' })); w.keeper.change(setBrief(addFinding(w.keeper.now, 'new', []), 'Old!')); await wait(30);
    expect(texts(disk.there!)).toEqual(['new']); expect(disk.there!.brief).toBe(''); expect(disk.there!.journal!.map((j) => j.what)).toEqual(['notebook started over', 'written to the old notebook just when it was started over: brief: Old!']);
    expect(sameContents(w.shown, disk.there)).toBe(true);
  });

  it('what was typed is saved also when the window shows something else right after', async () => {
    const disk = new Disk(); disk.delay = () => 5; const w = open(disk); await w.keeper.look();
    w.keeper.change(addFinding(w.keeper.now, 'one', [])); w.keeper.change(addFinding(w.keeper.now, 'two', [])); w.keeper.close(); await wait(60); expect(texts(disk.there!)).toEqual(['one', 'two']);
  });

  it('two windows and a tool writing all over each other lose nothing', async () => {
    let seed = 3; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    for (let round = 0; round < 12; round++) {
      const disk = new Disk(); disk.delay = () => rnd(4); const a = open(disk), b = open(disk); disk.told = () => { void a.keeper.look(); void b.keeper.look(); };
      const want = new Set<string>(); let i = 0;
      const add = (who: string) => (n: Notebook) => { const t = `${who}${i++}`; want.add(t); return addFinding(n, t, []); };
      for (let step = 0; step < 40; step++) {
        const who = rnd(4);
        if (who === 0) disk.tool(add('tool'));
        else if (who === 3) { const k = [a, b][rnd(2)].keeper, f = k.now.findings[rnd(k.now.findings.length || 1)]; if (f) { want.delete(f.text); k.change(removeFinding(k.now, f.id)); } }
        else { const k = [a, b][who - 1].keeper; k.change(add(who === 1 ? 'a' : 'b')(k.now)); }
        if (rnd(3)) await wait(rnd(4));
      }
      await wait(60); await a.keeper.look(); await b.keeper.look();
      expect(texts(disk.there!).sort()).toEqual([...want].sort()); for (const w of [a, b]) { expect(sameContents(w.shown, disk.there)).toBe(true); expect(w.problem).toBe(''); }
    }
  });
});
