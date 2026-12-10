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
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkName, listCodeNotes, loadCodeNotes, rizinNameCommands, setBookmark, setComment, setNames } from './codeNotes';

const home = mkdtempSync(join(tmpdir(), 'fl-notes-')); const realHome = process.env.HOME;
beforeAll(() => { process.env.HOME = home; });
afterAll(() => { process.env.HOME = realHome; rmSync(home, { recursive: true, force: true }); });
const SHA = 'a'.repeat(64);

describe('your names, comments and bookmarks', () => {
  it('keeps them per file, takes a name back, refuses clashes and command characters', () => {
    setNames(SHA, '/x/game', [{ addr: 0x401000, name: 'load_save', was: 'fcn.00401000' }, { addr: 0x402000, name: 'draw_hud' }]);
    expect(() => setNames(SHA, '/x/game', [{ addr: 0x403000, name: 'draw_hud' }])).toThrow(/already used at 0x402000/);
    for (const bad of ['two words', 'x;q', 'a@b', 'a>b', 'a~b', '1abc', '$x', 'a|b']) expect(() => checkName(bad)).toThrow();
    setNames(SHA, '/x/game', [{ addr: 0x401000, name: 'load_game' }]); // renamed again: the first "was" is kept
    setNames(SHA, '/x/game', [{ addr: 0x402000, name: '' }]); // taken back
    setComment(SHA, '/x/game', 0x401004, 'checks the save header');
    setComment(SHA, '/x/game', 0x401008, 'size', true);
    setComment(SHA, '/x/game', 0x401008, '', true); // removed
    setBookmark(SHA, '/x/game', 0x401010, 'the checksum');
    const n = loadCodeNotes(SHA);
    expect(n.names).toEqual({ '0x401000': expect.objectContaining({ name: 'load_game', was: 'fcn.00401000' }) });
    expect([n.comments['0x401004'].text, n.inline, n.bookmarks['0x401010'].label]).toEqual(['checks the save header', {}, 'the checksum']);
    expect(rizinNameCommands(n, (a) => a === 0x401000)).toEqual(['afn load_game @ 0x401000']);
    expect(listCodeNotes()).toEqual([expect.objectContaining({ sha256: SHA, file: '/x/game', names: 1, comments: 1, bookmarks: 1 })]);
    expect(loadCodeNotes('b'.repeat(64)).names).toEqual({}); // another file: nothing
  });
});
