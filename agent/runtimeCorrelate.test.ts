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
import { correlate, textsIn } from './runtimeCorrelate';

const none = { onlyA: [] as string[], onlyB: [] as string[] };
describe('code changes next to run changes', () => {
  it('explains run differences by added or removed text, and lists what was not exercised or not explained', () => {
    const r = correlate(
      { added: ['Exported %d notes to %s', 'https://sync.example.com/api/v2', '/etc/notekeeper/backup.cfg'], removed: ['notes-old.txt'], sources: {} },
      { output: [{ op: '+', text: 'Exported 3 notes to /home/u/out.json' }, { op: '+', text: 'Today is Tuesday' }], programs: none, network: none,
        files: { onlyA: ['created /home/u/notes-old.txt'], onlyB: [] }, filesRead: none, differences: [], transcriptA: '', transcriptB: 'Exported 3 notes to /home/u/out.json\nToday is Tuesday' });
    expect(r.explained.map((e) => e.what)).toEqual(['Exported 3 notes to /home/u/out.json', 'created /home/u/notes-old.txt']);
    expect(r.explained[0].codeChange).toMatch(/^added: "Exported %d notes/);
    expect(r.explained[1].codeChange).toMatch(/^removed:/);
    expect(r.unexplained.map((e) => e.what)).toEqual(['Today is Tuesday']);
    expect(r.notExercised).toEqual(['https://sync.example.com/api/v2', '/etc/notekeeper/backup.cfg']);
  });
  it('reads ASCII and UTF-16 text from a program', () => {
    const t = textsIn(Buffer.concat([Buffer.from('\x00\x01Hello world\x00\x00\x00'), Buffer.from('Wide text here', 'utf16le'), Buffer.from([0, 0])]));
    expect(t.has('Hello world')).toBe(true); expect(t.has('Wide text here')).toBe(true);
  });
});
