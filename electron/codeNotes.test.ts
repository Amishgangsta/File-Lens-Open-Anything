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
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkName, codeNotesDir, listCodeNotes, loadCodeNotes, rizinNameCommands, setBookmark, setComment, setNames } from './codeNotes';

const home = mkdtempSync(join(tmpdir(), 'fl-notes-')); const realHome = process.env.HOME;
beforeAll(() => { process.env.HOME = home; });
afterAll(() => { process.env.HOME = realHome; rmSync(home, { recursive: true, force: true }); });
const SHA = 'a'.repeat(64);

describe('your names, comments and bookmarks', () => {
  it('keeps them per file, takes a name back, refuses clashes and command characters', async () => {
    await setNames(SHA, '/x/game', [{ addr: 0x401000, name: 'load_save', was: 'fcn.00401000' }, { addr: 0x402000, name: 'draw_hud' }]);
    await expect(setNames(SHA, '/x/game', [{ addr: 0x403000, name: 'draw_hud' }])).rejects.toThrow(/already used at 0x402000/);
    for (const bad of ['two words', 'x;q', 'a@b', 'a>b', 'a~b', '1abc', '$x', 'a|b']) expect(() => checkName(bad)).toThrow();
    await setNames(SHA, '/x/game', [{ addr: 0x401000, name: 'load_game' }]); // renamed again: the first "was" is kept
    await setNames(SHA, '/x/game', [{ addr: 0x402000, name: '' }]); // taken back
    await setComment(SHA, '/x/game', 0x401004, 'checks the save header');
    await setComment(SHA, '/x/game', 0x401008, 'size', true);
    await setComment(SHA, '/x/game', 0x401008, '', true); // removed
    expect(await setBookmark(SHA, '/x/game', 0x401010, 'the checksum')).toMatchObject({ address: '0x401010', label: 'the checksum', notes: { file: '/x/game' } });
    const n = loadCodeNotes(SHA);
    expect(n.names).toEqual({ '0x401000': expect.objectContaining({ name: 'load_game', was: 'fcn.00401000' }) });
    expect([n.comments['0x401004'].text, n.inline, n.bookmarks['0x401010'].label]).toEqual(['checks the save header', {}, 'the checksum']);
    expect(rizinNameCommands(n, (a) => a === 0x401000)).toEqual(['afn load_game @ 0x401000']);
    expect(listCodeNotes()).toEqual([expect.objectContaining({ sha256: SHA, file: '/x/game', names: 1, comments: 1, bookmarks: 1 })]);
    expect(loadCodeNotes('b'.repeat(64)).names).toEqual({}); // another file: nothing
  });

  it('programs that write at the same moment lose nothing', async () => {
    const program = join(home, 'writer.mjs'), sha = 'c'.repeat(64);
    await build({ stdin: { resolveDir: import.meta.dirname, loader: 'ts', contents: `import { setBookmark, setComment, setNames } from './codeNotes'; const [sha, who] = process.argv.slice(2);
      for (let i = 0; i < 12; i++) { const addr = Number(who) * 0x1000 + i; await setNames(sha, '/x/p', [{ addr, name: 'n' + addr }]); await setComment(sha, '/x/p', addr, 'c' + addr); await setBookmark(sha, '/x/p', addr, null); }` }, bundle: true, platform: 'node', format: 'esm', outfile: program });
    const ends = [1, 2, 3, 4].map((who) => new Promise((r) => spawn(process.execPath, [program, sha, String(who)], { stdio: 'inherit' }).once('exit', r)));
    for (let i = 0; i < 12; i++) await setComment(sha, '/x/p', i, `window ${i}`);
    expect(await Promise.all(ends)).toEqual([0, 0, 0, 0]); const n = loadCodeNotes(sha); expect([Object.keys(n.names).length, Object.keys(n.comments).length, n.problem]).toEqual([48, 60, undefined]);
  }, 15_000);

  it('a file that cannot be read is left as it is, and the code can still be shown', async () => {
    const sha = 'd'.repeat(64), f = join(codeNotesDir(), `${sha}.json`); await setComment(sha, '/x/p', 1, 'one'); const good = readFileSync(f, 'utf8'), n = JSON.parse(good) as Record<string, unknown>;
    for (const [text, why] of [[good.slice(0, 60), 'are damaged'], ['', 'are damaged'], [JSON.stringify({ ...n, sha256: SHA }), 'are damaged'], [JSON.stringify({ ...n, comments: { '0x1': 'text' } }), 'are damaged'], [JSON.stringify({ ...n, names: undefined }), 'are damaged'], [JSON.stringify({ ...n, version: 2 }), 'written by a newer File Lens']]) {
      writeFileSync(f, text); await expect(setComment(sha, '/x/p', 2, 'two')).rejects.toThrow(why); await expect(setNames(sha, '/x/p', [{ addr: 2, name: 'two' }])).rejects.toThrow(f); await expect(setBookmark(sha, '/x/p', 2, 'two')).rejects.toThrow(why);
      expect(readFileSync(f, 'utf8')).toBe(text); expect(listCodeNotes().find((x) => x.sha256 === sha)?.problem).toContain(why); expect(loadCodeNotes(sha, '/x/p')).toMatchObject({ comments: {}, names: {}, problem: expect.stringContaining(why) });
    }
    writeFileSync(f, good); await expect(setComment(sha, '/x/p', 2, 'x'.repeat(4001))).rejects.toThrow(/4,000 characters; this one has 4,001/); await expect(setBookmark(sha, '/x/p', 2, 'x'.repeat(201))).rejects.toThrow(/200 characters/); await setComment(sha, '/x/p', 2, 'two'); expect(Object.keys(loadCodeNotes(sha).comments)).toEqual(['0x1', '0x2']);
  });
});
