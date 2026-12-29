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
import { addFinding, addIdea, addQuestionFull, editQuestion, emptyNotebook, logged, removeFinding, setBrief, setHandoff, startOver, updateIdea, updatePlan, writeHandoff, type Notebook } from './notebook';
import { mergeNotebooks, mergeText, sameContents } from './notebookMerge';

const KEY = `filelens.notebook.file.${'a'.repeat(64)}`;
const start = () => addQuestionFull(addFinding(addFinding(setBrief(emptyNotebook(KEY), 'What is it?'), 'first', ['ev_1']), 'second', []), 'Who made it?');
const findings = (n: Notebook) => n.findings.map((f) => f.text);

describe('two sides changing one notebook', () => {
  it('keeps what each side added', () => {
    const base = start(), mine = logged(addFinding(base, 'typed in the window', []), 'finding: typed'), theirs = logged(addFinding(base, 'from the tool', ['ev_2']), 'finding: tool');
    const n = mergeNotebooks(base, mine, theirs);
    expect(findings(n)).toEqual(['first', 'second', 'from the tool', 'typed in the window']);
    expect(n.journal!.map((j) => j.what).sort()).toEqual(['finding: tool', 'finding: typed', 'question: Who made it?']);
    expect(n.findings[2].evidenceIds).toEqual(['ev_2']);
  });

  it('takes out what one side removed, and keeps what the other changed meanwhile', () => {
    const base = start(); const [first, second] = base.findings;
    expect(findings(mergeNotebooks(base, removeFinding(base, first.id), addFinding(base, 'new', [])))).toEqual(['second', 'new']);
    expect(findings(mergeNotebooks(base, addFinding(base, 'new', []), removeFinding(base, second.id)))).toEqual(['first', 'new']);
    const changed = { ...base, findings: base.findings.map((f) => (f.id === first.id ? { ...f, text: 'first, corrected' } : f)) };
    expect(findings(mergeNotebooks(base, removeFinding(base, first.id), changed))).toEqual(['first, corrected', 'second']);
    expect(findings(mergeNotebooks(base, changed, removeFinding(base, first.id)))).toEqual(['second', 'first, corrected']);
  });

  it('an answer counts more than dropping the question', () => {
    const base = start(), id = base.questions[0].id;
    const answered = editQuestion(base, id, { answer: 'A studio in Kyoto', evidenceIds: ['ev_9'] }), dropped = editQuestion(base, id, { status: 'dropped' });
    for (const n of [mergeNotebooks(base, answered, dropped), mergeNotebooks(base, dropped, answered)]) expect(n.questions[0]).toMatchObject({ status: 'answered', answer: 'A studio in Kyoto', evidenceIds: ['ev_9'] });
    const other = editQuestion(base, id, { answer: 'A person', evidenceIds: ['ev_8'] });
    const both = mergeNotebooks(base, answered, other).questions[0];
    expect(both.answer).toBe('A person\n\nA studio in Kyoto'); expect(both.evidenceIds!.sort()).toEqual(['ev_8', 'ev_9']);
  });

  it('puts together what both sides did to one idea and to the plan', () => {
    const base = updatePlan(addIdea(start(), 'the save file is checksummed', { support: ['ev_1'] }), { steps: ['look', 'test', 'write'] });
    const id = base.ideas![0].id, [look, test] = base.plan!;
    const mine = updatePlan(updateIdea(base, id, { support: ['ev_2'] }), { done: [look.id] }), theirs = updatePlan(updateIdea(base, id, { against: ['ev_3'], note: 'odd' }), { remove: [test.id], add: ['ask'] });
    const n = mergeNotebooks(base, mine, theirs);
    expect(n.ideas![0]).toMatchObject({ support: ['ev_1', 'ev_2'], against: ['ev_3'], note: 'odd', status: 'testing' });
    expect(n.plan!.map((p) => [p.text, p.done])).toEqual([['look', true], ['write', false], ['ask', false]]);
  });

  it('keeps both versions of a brief and of a handoff', () => {
    const base = writeHandoff(start(), 'old');
    const n = mergeNotebooks(base, writeHandoff(setBrief(base, 'Mine'), 'my handoff'), writeHandoff(setBrief(base, 'Theirs'), 'their handoff'));
    expect(n.brief).toBe('Theirs\n\nMine'); expect(n.handoff!.text).toBe('their handoff\n\nmy handoff');
    expect(mergeNotebooks(base, setBrief(base, 'Mine'), writeHandoff(base, 'new')).handoff!.text).toBe('new');
    const none = start(); expect(mergeNotebooks(none, setBrief(none, 'x'), writeHandoff(none, 'first one')).handoff!.text).toBe('first one');
  });

  it('a notebook that was started over stays that way, with what is new; late changes to the old one are in its journal', () => {
    const base = addIdea(writeHandoff(start(), 'Where we are'), 'It is packed'), again = addFinding(startOver(KEY, { name: 'x', kind: 'file' }, '/old.json'), 'from the tool', []); const q = base.questions[0].id, idea = base.ideas![0].id;
    const nothing = mergeNotebooks(base, base, again); expect(nothing).toBe(again);
    const mine = updateIdea(editQuestion(setHandoff(setBrief(addQuestionFull(addFinding(base, 'typed just then', []), 'A new one?'), 'What is it!'), 'Where we are now'), q, { answer: '42' }), idea, { note: 'no' });
    const n = mergeNotebooks(base, mine, again);
    expect([findings(n), n.questions.map((x) => x.text), n.brief, n.ideas, n.handoff, n.generation]).toEqual([['from the tool', 'typed just then'], ['A new one?'], '', [], undefined, again.generation]);
    const late = n.journal!.map((x) => x.what).filter((x) => /^written to the old notebook/.test(x)).map((x) => x.replace(/^.*started over: /, ''));
    expect(late).toEqual(['handoff: Where we are now', 'brief: What is it!', 'question "Who made it?": status answered, answer 42', 'idea "It is packed": note no']);
    // What is typed on goes in as usual, and nothing is told twice.
    const next = mergeNotebooks(n, addFinding(n, 'after that', []), n); expect(findings(next)).toEqual(['from the tool', 'typed just then', 'after that']); expect(next.journal).toHaveLength(n.journal!.length);
  });

  it('a new notebook is not one that was started over: the first brief of both sides goes in', () => {
    const none = emptyNotebook(KEY), n = mergeNotebooks(none, setBrief(none, 'typed here'), setBrief(startOver(KEY, { name: 'x', kind: 'file' }), 'by the tool')); expect(n.brief).toBe('by the tool\n\ntyped here');
  });

  it('keeps the newest 500 lines of the journal, in their order', () => {
    const many = (n: Notebook, from: number, count: number) => { for (let i = 0; i < count; i++) n = logged(n, `line ${from + i}`, new Date(1e12 + (from + i) * 1000)); return n; };
    const base = many(emptyNotebook(KEY), 0, 490); const n = mergeNotebooks(base, many(base, 490, 5), many(base, 495, 20));
    expect(n.journal).toHaveLength(500); expect(n.journal!.at(-1)!.what).toBe('line 514'); expect(n.journal!.map((j) => j.at)).toEqual([...n.journal!.map((j) => j.at)].sort());
  });
});

describe('two sides changing one text', () => {
  it('puts changes in different places together', () => {
    expect(mergeText('one two three', 'one 2 three', 'one two three four')).toBe('one 2 three four');
    expect(mergeText('one two three', 'one two three four', 'zero one two three')).toBe('zero one two three four');
    expect(mergeText('ab', 'aXb', 'Yb')).toBe('Yb\n\naXb'); // they touch: which belongs to what can't be told
    expect(mergeText('What the us', 'What the user wants', 'Brief of the tool')).toBe('Brief of the tool\n\nWhat the user wants');
    expect(mergeText('', 'mine', 'theirs')).toBe('theirs\n\nmine');
    expect(mergeText('old', 'old and mine', 'old')).toBe('old and mine');
    expect(mergeText('old', '', 'old, corrected')).toBe('old, corrected');
    expect(mergeText('x', 'x yz', 'x y')).toBe('x yz');
  });

  it('typing on after such a moment repeats nothing', () => {
    // The window sends "a", then "ab", "abc"; a tool wrote its own brief in between.
    let shown = 'a'; let disk = mergeText('', 'a', 'TOOL'); let sent = 'a';
    for (const typed of ['b', 'c', ' d']) { shown += typed; shown = mergeText(sent, shown, disk); disk = shown; sent = shown; }
    expect(shown).toBe('TOOL\n\nabc d');
  });

  it('loses no word of either side, whatever they do', () => {
    let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let i = 0; i < 3000; i++) {
      const base = Array.from({ length: rnd(8) }, (_, k) => `w${k}`).join(' ');
      const add = (word: string) => { const at = rnd(base.length + 1); return base.slice(0, at) + ` ${word} ` + base.slice(at); };
      const m = mergeText(base, add('MINE'), add('THEIRS')); expect(m).toContain('MINE'); expect(m).toContain('THEIRS');
    }
  });
});

it('contents are the same whatever the order of the fields', () => {
  expect(sameContents({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2, d: undefined }], a: 1 })).toBe(true);
  for (const [a, b] of [[{ a: 1 }, { a: 2 }], [[1], [1, 2]], [null, {}], [[], {}], ['1', 1]]) expect(sameContents(a, b)).toBe(false);
});
