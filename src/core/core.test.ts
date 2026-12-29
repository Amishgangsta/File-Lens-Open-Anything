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
import { identifyFile, readPeHeader } from './triage';
import { makeEvidence } from './evidence';
import { addFinding, addIdea, addQuestion, addQuestionFull, answerQuestion, dropUnsaved, keepUnsaved, loadUnsaved, saveNotebook, typed, editQuestion, writeBrief, emptyNotebook, notebookStatus, notebookToMarkdown, setBrief, updateIdea, updatePlan, writeHandoff } from './notebook';

function fakePe(opts: { dll: boolean; bits: 32 | 64; dotnet: boolean; signed: boolean }): Uint8Array {
  const b = new Uint8Array(1024);
  const v = new DataView(b.buffer);
  b[0] = 0x4d; b[1] = 0x5a; v.setUint32(0x3c, 0x80, true);
  b.set([0x50, 0x45, 0, 0], 0x80);
  const coff = 0x84;
  v.setUint16(coff, opts.bits === 64 ? 0x8664 : 0x14c, true);
  v.setUint16(coff + 2, 5, true);
  v.setUint16(coff + 16, opts.bits === 64 ? 240 : 224, true);
  v.setUint16(coff + 18, opts.dll ? 0x2102 : 0x0102, true);
  const opt = coff + 20;
  v.setUint16(opt, opts.bits === 64 ? 0x20b : 0x10b, true);
  v.setUint16(opt + 68, 3, true);
  const dirs = opt + (opts.bits === 64 ? 112 : 96);
  v.setUint32(dirs - 4, 16, true);
  if (opts.signed) v.setUint32(dirs + 4 * 8 + 4, 1000, true);
  if (opts.dotnet) v.setUint32(dirs + 14 * 8 + 4, 72, true);
  return b;
}

describe('PE identification', () => {
  it('tells programs, DLLs and .NET apart, with 32/64-bit and signature presence', () => {
    expect(identifyFile({ name: 'a.exe', size: 1024, head: fakePe({ dll: false, bits: 64, dotnet: false, signed: true }) }).kind).toBe('pe-exe');
    expect(identifyFile({ name: 'a.dll', size: 1024, head: fakePe({ dll: true, bits: 32, dotnet: false, signed: false }) }).kind).toBe('pe-dll');
    expect(identifyFile({ name: 'a.exe', size: 1024, head: fakePe({ dll: false, bits: 32, dotnet: true, signed: false }) }).kind).toBe('dotnet-exe');
    const h = readPeHeader(fakePe({ dll: false, bits: 64, dotnet: false, signed: true }))!;
    expect(h).toMatchObject({ bits: 64, isDll: false, signed: true, machine: 'x86-64', subsystem: 'Windows console' });
  });
  it('recognises other common formats by their first bytes', () => {
    const id = (bytes: number[], name = 'x') => identifyFile({ name, size: 100, head: new Uint8Array([...bytes, ...new Array(300).fill(0)]) }).kind;
    expect(id([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])).toBe('pdf');
    expect(id([0x1f, 0x8b, 8])).toBe('gzip');
    expect(id([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])).toBe('7z');
    expect(id([0x64, 0x65, 0x78, 0x0a, 0x30, 0x33, 0x35, 0])).toBe('dex');
    expect(id([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52])).toBe('java-class');
    expect(id([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2])).toBe('macho');
    expect(identifyFile({ name: 'e', size: 0, head: new Uint8Array() }).kind).toBe('empty');
    const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    expect(id(ole, 'setup.msi')).toBe('ole-msi');
    expect(id(ole, 'old.doc')).toBe('ole-doc');
    expect(id([0x4d, 0x53, 0x43, 0x46])).toBe('cab');
    expect(id([0x4c, 0, 0, 0, 0x01, 0x14, 0x02, 0x00])).toBe('lnk');
    const iso = new Uint8Array(0x9000); iso.set([0x43, 0x44, 0x30, 0x30, 0x31], 0x8001);
    expect(identifyFile({ name: 'disc.iso', size: iso.length, head: iso }).kind).toBe('iso');
    const zipHead = (flags: number) => new Uint8Array([0x50, 0x4b, 0x03, 0x04, 20, 0, flags, 0, ...new Array(100).fill(0)]);
    expect(identifyFile({ name: 'a.zip', size: 200, head: zipHead(1), zipEntries: ['secret.txt'] }).kind).toBe('encrypted-zip');
    expect(identifyFile({ name: 'a.ipa', size: 200, head: zipHead(0), zipEntries: ['Payload/', 'Payload/My.app/', 'Payload/My.app/Info.plist'] }).kind).toBe('ipa');
  });
});

describe('notebook: ideas, questions to settle, plan, handoff, journal', () => {
  it('records and settles ideas only with evidence, and keeps a journal', () => {
    let n = emptyNotebook('filelens.notebook.file.' + 'c'.repeat(64));
    n = addQuestionFull(n, 'Is the save checksummed?', 'change one byte and load it');
    n = addIdea(n, 'The save has a CRC32 at the end', { prediction: 'the last 4 bytes change with any edit' });
    const id = n.ideas![0].id;
    expect(() => updateIdea(n, id, { status: 'confirmed' })).toThrow(/needs evidence for it/);
    expect(() => updateIdea(n, id, { status: 'refuted' })).toThrow(/needs evidence against/);
    n = updateIdea(n, id, { support: ['ev_a', 'ev_a'] }); n = updateIdea(n, id, { status: 'confirmed', note: 'checked on two saves' });
    expect(n.ideas![0]).toMatchObject({ status: 'confirmed', support: ['ev_a'], note: 'checked on two saves' });
    n = editQuestion(n, n.questions[0].id, { answer: 'yes, CRC32', evidenceIds: ['ev_a'] });
    expect(n.questions[0]).toMatchObject({ status: 'answered', answer: 'yes, CRC32', settle: 'change one byte and load it', evidenceIds: ['ev_a'] });
    n = updatePlan(n, { add: ['read the save code', 'patch the check'] }); n = updatePlan(n, { done: ['READ THE SAVE CODE'] });
    expect(n.plan!.map((p) => [p.text, p.done])).toEqual([['read the save code', true], ['patch the check', false]]);
    n = writeHandoff(n, 'Next: patch the check in load_game.');
    const st = notebookStatus(n);
    expect([st.openQuestions.length, st.testing.length, st.settled[0].status, st.next.map((x) => x.text), st.handoff?.text]).toEqual([0, 0, 'confirmed', ['patch the check'], 'Next: patch the check in load_game.']);
    expect(n.journal!.map((j) => j.what.split(':')[0])).toEqual(['question', 'idea', `idea ${id} testing`, `idea ${id} confirmed`, `question ${n.questions[0].id} answered`, 'plan', 'plan', 'handoff written']);
    const md = notebookToMarkdown(n, { kind: 'file', name: 'game.sav', sha256: 'c'.repeat(64) }, { label: 'Save file', plainEnglish: 'A save.' }, []);
    expect(md).toContain('## Ideas tested'); expect(md).toContain('- [x] read the save code'); expect(md).toContain('## Handoff');
  });
});

describe('evidence and notebook', () => {
  const target = { name: 'app.apk', kind: 'file' as const, sha256: 'ab'.repeat(32), size: 10 };
  it('gives the same observation the same id, and a different one a new id', () => {
    const a = makeEvidence(target, 'triage', 'Kind: APK', 'first bytes', 'observed', new Date(1));
    const b = makeEvidence(target, 'triage', 'Kind: APK', 'first bytes', 'observed', new Date(2));
    const c = makeEvidence(target, 'triage', 'Kind: ZIP', 'first bytes');
    expect(a.id).toBe(b.id);
    expect(a.id).not.toBe(c.id);
    expect(a.id).toMatch(/^ev_[0-9a-f]{12}$/);
  });
  it('records findings with evidence, questions and answers, and writes a report', () => {
    const ev = makeEvidence(target, 'triage', 'Kind: APK', 'first bytes');
    let n = emptyNotebook('k');
    n = setBrief(n, 'Is this app safe?');
    n = addFinding(n, 'It is an Android app', [ev.id, ev.id]);
    n = addFinding(n, '   ', []);
    n = addQuestion(n, 'Who signed it?');
    n = addQuestion(n, 'Does it track location?');
    n = answerQuestion(n, n.questions[1].id, 'No location calls found');
    expect(n.findings).toHaveLength(1);
    expect(n.findings[0].evidenceIds).toEqual([ev.id]);
    const md = notebookToMarkdown(n, target, { label: 'Android app (APK)', plainEnglish: 'An app.' }, [ev]);
    expect(md).toContain('Is this app safe?');
    expect(md).toContain(`evidence \`${ev.id}\`: Kind: APK`);
    expect(md).toContain('- Who signed it?');
    expect(md).toContain('Does it track location? — **No location calls found**');
    expect(md).toContain(`SHA-256:** \`${target.sha256}\``);
  });
  it('two tools that answer the same question one after the other: both answers stay, and dropping it says that it is answered', () => {
    let n = addQuestionFull(emptyNotebook('k'), 'Who made it?', 'a name'); const id = n.questions[0].id, q = () => n.questions[0], last = () => n.journal![n.journal!.length - 1].what;
    n = editQuestion(n, id, { answer: 'Somebody in Oslo' }); n = editQuestion(n, id, { answer: 'The signature says Acme' }); expect([q().status, q().answer]).toEqual(['answered', 'Somebody in Oslo\n\nThe signature says Acme']);
    n = editQuestion(n, id, { answer: 'The signature says Acme' }); expect(q().answer).toBe('Somebody in Oslo\n\nThe signature says Acme');
    for (const ch of [{ status: 'dropped' as const }, { status: 'open' as const }, { answer: '' }, { answer: 'Not needed', status: 'dropped' as const }]) expect(() => editQuestion(n, id, ch)).toThrow(/has an answer: Somebody in Oslo/);
    n = editQuestion(n, id, { answer: 'Acme', replace: true }); expect(q().answer).toBe('Acme'); expect(last()).toMatch(/: Acme; before that: Somebody in Oslo/);
    n = editQuestion(n, id, { status: 'dropped', replace: true }); expect([q().status, q().answer]).toEqual(['dropped', 'Acme']);
    n = editQuestion(n, id, { text: 'Who signed it?' }); expect(last()).toContain('before that: Who made it?');
  });
  it('a settled idea is not dropped by the way, and notes, plan and handoff lose nothing', () => {
    let n = addIdea(emptyNotebook('k'), 'It is packed'); const id = n.ideas![0].id, last = () => n.journal![n.journal!.length - 1].what;
    n = updateIdea(n, id, { status: 'confirmed', support: ['ev_1'], note: 'UPX header' }); expect(() => updateIdea(n, id, { status: 'dropped' })).toThrow(/is confirmed: UPX header/);
    n = updateIdea(n, id, { note: 'entropy 7.9' }); expect(n.ideas![0].note).toBe('UPX header\n\nentropy 7.9'); n = updateIdea(n, id, { note: 'UPX', status: 'testing', replace: true }); expect([n.ideas![0].note, n.ideas![0].status]).toEqual(['UPX', 'testing']); expect(last()).toContain('before that: UPX header');
    n = updatePlan(n, { steps: ['Unpack it', 'Read it'] }); n = updatePlan(n, { done: ['Unpack it'] }); n = updatePlan(n, { steps: ['unpack it', 'Compare it'] });
    expect(n.plan!.map((p) => [p.text, p.done])).toEqual([['Unpack it', true], ['Compare it', false]]); expect(last()).toBe('plan: 1 of 2 done; no longer in it: Read it'); n = updatePlan(n, { remove: ['unpack it'] }); expect(last()).toBe('plan: 0 of 1 done; no longer in it: Unpack it (done)');
    n = writeHandoff(n, 'Unpacked.'); n = writeHandoff(n, 'Read it next.'); expect(last()).toBe('handoff written; before that: Unpacked.'); n = writeBrief(writeBrief(n, 'What is it'), 'What is it, and who made it?'); expect(last()).toBe('brief written');
    const lines = n.journal!.length; n = typed(setBrief(n, 'What is it, and who made it? And when?'), 'brief', n.brief); expect(last()).toBe('brief written'); n = typed(setBrief(n, 'Something else'), 'brief', n.brief); expect(last()).toBe('brief written; before that: What is it, and who made it? And when?'); expect(n.journal).toHaveLength(lines + 2);
  });
  it('changes that never reached the disk are kept per window, also when the storage is full', () => {
    const m = new Map<string, string>(); let room = Infinity; const storage = { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(),
      setItem: (k: string, v: string) => { if ([...m].reduce((s, [a, b]) => s + (a === k ? 0 : b.length), v.length) > room) throw new Error('QuotaExceededError'); m.set(k, v); } } as Storage;
    const key = `filelens.notebook.file.${'e'.repeat(64)}`, other = `filelens.notebook.file.${'f'.repeat(64)}`, before = emptyNotebook(key), mine = setBrief(before, 'typed'); expect(loadUnsaved(key, storage)).toEqual([]);
    saveNotebook(before, storage); saveNotebook(setBrief(emptyNotebook(other), 'x'.repeat(5000)), storage); storage.setItem('settings', 'mine'); expect(keepUnsaved({ id: 'a', before, mine }, storage)).toBe(true); expect(keepUnsaved({ id: 'b', before, mine: setBrief(before, 'other window') }, storage)).toBe(true);
    const [a] = loadUnsaved(key, storage); expect(loadUnsaved(key, storage)).toMatchObject([{ id: 'a', before, mine }, { id: 'b', before, mine: setBrief(before, 'other window') }]);
    keepUnsaved({ id: 'a', before, mine: setBrief(before, 'typed on') }, storage); dropUnsaved(key, 'a', a.record, storage); expect(loadUnsaved(key, storage)).toHaveLength(2); // that window is still open and typed on
    keepUnsaved({ id: 'a', before, mine }, storage); dropUnsaved(key, 'a', a.record, storage); expect(loadUnsaved(key, storage).map((u) => u.id)).toEqual(['b']); keepUnsaved({ id: 'a', before, mine }, storage); expect(loadUnsaved(other, storage)).toEqual([]);
    room = 6000; const long = { id: 'a', before, mine: setBrief(before, 'y'.repeat(2000)) }; expect(keepUnsaved(long, storage)).toBe(true); expect([m.has(other), m.has(key), m.get('settings')]).toEqual([false, true, 'mine']); expect(loadUnsaved(key, storage)).toHaveLength(2);
    room = 10; expect(keepUnsaved(long, storage)).toBe(false); dropUnsaved(key, 'a', undefined, storage); dropUnsaved(key, 'b', undefined, storage); storage.setItem = m.set.bind(m) as Storage['setItem']; storage.setItem(`${key}.unsaved.c`, '{"before":1'); expect(loadUnsaved(key, storage)).toEqual([]);
  });
});
