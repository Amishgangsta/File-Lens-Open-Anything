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
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { baseDockerfile, chord, exportBuildEnvironment, findSecrets, searchBundle, secretForms, tarMembers, tarWithout } from './buildComputer';

const dir = mkdtempSync(join(tmpdir(), 'fl-bpc-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const verify = (home: string, task: unknown) => JSON.parse(execFileSync('python3', [join(__dirname, 'buildpc', 'verify.py'), home], { input: JSON.stringify(task) }).toString());

describe('build computers (pieces that need no Docker)', () => {
  it('turns W3C key names into one xdotool chord', () => {
    expect(chord(['ctrl+s'])).toBe('ctrl+s'); expect(chord(['Control', 's'])).toBe('ctrl+s'); expect(chord(['Enter'])).toBe('Return');
    expect(chord(['Shift', 'ArrowDown'])).toBe('shift+Down'); expect(chord(['Meta', 'f4'])).toBe('super+F4'); expect(chord(['PageDown'])).toBe('Next');
  });
  it('finds a secret in any of its forms, including inside gzip', () => {
    const s = new Map([['pw', 'hunter2-secret']]);
    for (const f of secretForms('hunter2-secret')) expect(findSecrets(Buffer.concat([Buffer.from('x='), f, Buffer.from(';')]), s)).toEqual(['pw']);
    expect(findSecrets(gzipSync(Buffer.from('token: hunter2-secret')), s)).toEqual(['pw']);
    expect(findSecrets(Buffer.from('nothing here'), s)).toEqual([]);
  });
  it('searches across gzip chunks and members within one allowance', () => {
    const secrets = new Map([['pw', 'hunter2-secret']]);
    const start = Buffer.concat([Buffer.alloc(1024 * 1024 - 3), Buffer.from('hunter2-')]);
    const file = Buffer.concat([gzipSync(start), gzipSync(Buffer.from('secret'))]);
    const all = { left: start.length + 6 };
    expect(findSecrets(file, secrets, { all })).toEqual(['pw']);
    expect(all.left).toBe(0);
    expect(() => findSecrets(file, secrets, { all })).toThrow(/no room/);
  });
  it('never passes a file it could not search to the end', () => {
    const s = new Map([['pw', 'hunter2-secret']]), why: string[] = [], partly = (w: string) => why.push(w);
    const far = gzipSync(Buffer.concat([Buffer.alloc(5000), Buffer.from('hunter2-secret')])), near = gzipSync(Buffer.concat([Buffer.from('hunter2-secret'), Buffer.alloc(5000)]));
    expect(findSecrets(far, s, { most: 1000, partly })).toEqual([]);
    expect(findSecrets(near, s, { most: 1000, partly })).toEqual(['pw']);
    expect(findSecrets(near.subarray(0, near.length - 12), s, { partly })).toEqual(['pw']);
    expect(why).toEqual(['it unpacks to more than 1000 bytes', 'it unpacks to more than 1000 bytes', 'the gzip data is damaged or cut off']);
    // Plain data after the gzip part was searched with the file as it is; the first byte of a next part means it is cut off.
    expect(findSecrets(Buffer.concat([gzipSync(Buffer.from('x')), Buffer.from('plain')]), s)).toEqual([]);
    expect(() => findSecrets(Buffer.concat([gzipSync(Buffer.from('x')), Buffer.from([0x1f])]), s)).toThrow(/damaged or cut off/);
    // Zeros between two gzip parts end some readers, not all: what follows them is searched too.
    expect(findSecrets(Buffer.concat([gzipSync(Buffer.from('x')), Buffer.alloc(9), gzipSync(Buffer.from('hunter2-secret'))]), s)).toEqual(['pw']);
    expect(() => findSecrets(far, s, { most: 1000 })).toThrow(/Not searched to the end/);
    expect(() => searchBundle({ 'a.gz': far }, s, { most: 1000 })).toThrow(/could not be searched for the declared secrets to the end: a\.gz \(it unpacks/);
    // The limit is for all files together.
    expect(() => searchBundle({ 'a.gz': far, 'b.gz': far }, new Map([['other', 'not-there']]), { all: 7000 })).toThrow(/: b\.gz \(/);
    expect(() => searchBundle({ 'a.gz': far }, new Map([['other', 'not-there']]))).not.toThrow();
  });
  it('refuses the export when a typed secret cannot be searched for', async () => {
    const id = '00000000-0000-0000-0000-000000000001', old = { ...process.env }; process.env.FILELENS_BUILD_STATE = join(dir, 'state'); process.env.XDG_CONFIG_HOME = join(dir, 'cfg-home');
    try {
      const secrets = join(dir, 'cfg-home/filelens/build-secrets'); mkdirSync(secrets, { recursive: true }); mkdirSync(join(dir, 'state', id), { recursive: true }); writeFileSync(join(secrets, 'empty'), '\n'); writeFileSync(join(secrets, 'short'), '123\n');
      writeFileSync(join(dir, 'state', id, 'computer.json'), JSON.stringify({ capture: { stopped: 'x', checkpoints: [{ name: 'seed' }] }, consents: [], secretsUsed: ['gone', 'empty', 'short'] }));
      await expect(exportBuildEnvironment(id, { directory: join(dir, 'bundle'), tasks: [{ name: 't', prompt: 'p', checks: [{ kind: 'contains', file: 'a', text: 'b' }] }] }))
        .rejects.toThrow(/^Refused: .*gone: its file .*put it back.*empty: it is empty.*short: it is shorter than 4 bytes/);
    } finally { process.env = old; }
  });
  it('reads and filters tar members (as fl writes them)', () => {
    const h = join(dir, 'home'); mkdirSync(join(h, '.config/app'), { recursive: true }); writeFileSync(join(h, 'notes.txt'), 'list'); writeFileSync(join(h, '.config/app/licence.key'), 'KEY');
    const long = 'a'.repeat(120); writeFileSync(join(h, long), 'long name');
    const t = execFileSync('tar', ['-C', h, '-cf', '-', '.']);
    const m = new Map(tarMembers(t).map((x) => [x.name, x.data.toString()]));
    expect(m.get('notes.txt')).toBe('list'); expect(m.get('.config/app/licence.key')).toBe('KEY'); expect(m.get(long)).toBe('long name');
    const kept = tarWithout(t, new Set(['.config/app/licence.key'])); const names = tarMembers(kept).map((x) => x.name);
    expect(names).toContain('notes.txt'); expect(names).toContain(long); expect(names).not.toContain('.config/app/licence.key');
    const out = join(dir, 'x'); mkdirSync(out); expect(spawnSync('tar', ['-C', out, '-xf', '-'], { input: kept }).status).toBe(0);
  });
  it.skipIf(spawnSync('python3', ['-V']).status !== 0)('checks tasks with the bundle checker (every kind)', () => {
    const h = join(dir, 'h2'); mkdirSync(join(h, 'cfg'), { recursive: true });
    writeFileSync(join(h, 'notes.txt'), 'Shopping list\nmilk\n'); writeFileSync(join(h, 'cfg/s.json'), JSON.stringify({ ui: { theme: 'dark', tabs: [4, 8] } })); writeFileSync(join(h, 'cfg/app.ini'), '[view]\nzoom=150\n'); writeFileSync(join(h, 'cfg/z.txt.gz'), gzipSync(Buffer.from('zipped milk')));
    if (spawnSync('sqlite3', ['-version']).status === 0) execFileSync('sqlite3', [join(h, 'db.sqlite'), 'create table t(a); insert into t values (1),(2);']);
    const task = { checks: [{ kind: 'contains', file: 'notes.txt', text: 'milk' }, { kind: 'not_contains', file: 'notes.txt', text: 'bread' }, { kind: 'exists', file: 'cfg/s.json' }, { kind: 'absent', file: 'gone.txt' },
      { kind: 'json', file: 'cfg/s.json', path: 'ui.tabs[1]', equals: 8 }, { kind: 'ini', file: 'cfg/app.ini', path: 'view.zoom', equals: '150' }, { kind: 'contains', file: 'cfg/z.txt.gz', text: 'zipped' }, { kind: 'equals_text', file: 'notes.txt', equals: 'Shopping list\nmilk' }] };
    const r = verify(h, task); expect(r.results.map((x: { passed: boolean }) => x.passed)).toEqual(task.checks.map(() => true)); expect(r.passed).toBe(true);
    const bad = verify(h, { checks: [{ kind: 'json', file: 'cfg/s.json', path: 'ui.theme', equals: 'light' }, { kind: 'contains', file: '../etc/passwd', text: 'root' }] });
    expect(bad.passed).toBe(false); expect(bad.results[0].actual).toBe('dark'); expect(bad.results[1].error).toMatch(/leaves the home folder/);
    if (spawnSync('sqlite3', ['-version']).status === 0) expect(verify(h, { checks: [{ kind: 'sqlite', file: 'db.sqlite', query: 'select count(*) from t', equals: [[2]] }] }).passed).toBe(true);
  });
  it('base image carries the helper and checker', () => {
    const d = baseDockerfile(); expect(d).toMatch(/^FROM ubuntu:24\.04/); expect(d).toContain('xdotool'); expect(d).toMatch(/base64 -d > \/usr\/local\/bin\/fl/);
    expect(spawnSync('bash', ['-n', join(__dirname, 'buildpc', 'fl.sh')]).status).toBe(0);
  });
});
