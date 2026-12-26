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
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeTestExe } from '../src/core/testWinExe';
import { explainThis, nameHere, recovering, stopRecovering, tidy, type ExplainOptions } from './explain';

const top = mkdtempSync(join(tmpdir(), 'fl-explain-')); let n = 0, dir = '', root = '';
const saved = process.env.PLAINSIGHT_BIN;
afterAll(() => { if (saved === undefined) delete process.env.PLAINSIGHT_BIN; else process.env.PLAINSIGHT_BIN = saved; rmSync(top, { recursive: true, force: true }); });
/** A stand-in PlainSight that writes down which file it was given. */
function plainsight(version: string) {
  const d = join(dir, `ps-${version}`); mkdirSync(join(d, '.venv', 'bin'), { recursive: true }); writeFileSync(join(d, '.venv', 'bin', 'python'), ''); writeFileSync(join(d, 'VERSION'), `${version}\n`);
  writeFileSync(join(d, 'plainsight'), `#!/bin/bash\necho "$1" > "${join(dir, 'given')}"\n`); chmodSync(join(d, 'plainsight'), 0o755); process.env.PLAINSIGHT_BIN = join(d, 'plainsight');
}
/** A stand-in agent: node running `body` with the arguments the real agent gets. */
const agent = (body: string): ExplainOptions => { const f = join(dir, 'agent.cjs'); writeFileSync(f, `const fs=require('fs'),[,,cmd,file,out]=process.argv;${body}`); return { root, version: '0.3.0', agent: { command: process.execPath, args: [f] } }; };
const works = `if(cmd!=='decompile-folder')process.exit(9);fs.mkdirSync(out);fs.writeFileSync(out+'/0010_main.c','// '+file);fs.writeFileSync(out+'/index.md','SHA-256 '+require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'));`;
const idle = async () => { for (let i = 0; i < 200 && recovering(); i++) await new Promise((r) => setTimeout(r, 25)); };
const state = (folder: string) => (JSON.parse(readFileSync(join(folder, '.code.json'), 'utf8')) as { state: string }).state;
const har = JSON.stringify({ log: { version: '1.2', creator: { name: 't', version: '1' }, entries: [] } });
beforeEach(() => { dir = join(top, String(n++)); root = join(dir, 'explain'); mkdirSync(dir); plainsight('1.4'); });

describe.runIf(process.platform === 'linux')('Explain this', () => {
  it('writes the answers, recovers the code beside them and opens PlainSight', async () => {
    const exe = join(dir, 'test.exe'); writeFileSync(exe, makeTestExe());
    const r = await explainThis(exe, agent(works), 1500); const folder = join(r.answers, '..');
    expect(readFileSync(join(dir, 'given'), 'utf8').trim()).toBe(r.answers);
    expect(JSON.parse(readFileSync(r.answers, 'utf8'))).toMatchObject({ format: 'filelens-answers', version: 1, kind: 'program', title: 'test.exe', path: exe });
    expect(statSync(r.answers).mode & 0o077).toBe(0);
    await idle(); expect(state(folder)).toBe('ready'); expect(readFileSync(join(folder, 'code', '0010_main.c'), 'utf8')).toBe(`// ${exe}`);
    // A second time the code is there already, so the agent is not started.
    await explainThis(exe, agent('process.exit(1)'), 1500); expect(recovering()).toBe(0); expect(state(folder)).toBe('ready');
    // The same file under another name leaves one set of answers.
    renameSync(exe, join(dir, 'other.exe')); await explainThis(join(dir, 'other.exe'), agent(works), 1500);
    expect(readdirSync(folder).filter((x) => x.endsWith('.answers.json'))).toEqual(['other.exe.answers.json']);
  });
  it('says when the code could not be recovered, and shows no half of it', async () => {
    const exe = join(dir, 'test.exe'); writeFileSync(exe, makeTestExe());
    const r = await explainThis(exe, agent(`${works}process.exit(3)`), 1500); await idle();
    const folder = join(r.answers, '..'); expect(state(folder)).toBe('failed'); expect(existsSync(join(folder, 'code'))).toBe(false); expect(existsSync(join(folder, '.code-part'))).toBe(false);
  });
  it('gives up the unfinished code when File Lens closes', async () => {
    const exe = join(dir, 'test.exe'); writeFileSync(exe, makeTestExe());
    const r = await explainThis(exe, agent('fs.mkdirSync(out);fs.writeFileSync(out+"/0010_main.c","half");setTimeout(()=>{},60000)'), 1500); const folder = join(r.answers, '..');
    expect(recovering()).toBe(1); expect(state(folder)).toBe('working'); stopRecovering(); expect(recovering()).toBe(0); expect(state(folder)).toBe('stopped');
    expect(existsSync(join(folder, '.code-part'))).toBe(false); expect(existsSync(join(folder, 'code'))).toBe(false);
  });
  it('puts a recording beside its answers and removes both once the original is gone', async () => {
    const f = join(dir, 'x.har'); writeFileSync(f, har);
    const r = await explainThis(f, agent('process.exit(1)'), 1500); const folder = join(r.answers, '..');
    expect(readdirSync(folder).sort()).toEqual(['.source.json', 'x.har', 'x.har.answers.json']); expect(statSync(join(folder, 'x.har')).mode & 0o077).toBe(0); expect(readFileSync(join(folder, 'x.har'), 'utf8')).toBe(har); expect(recovering()).toBe(0);
    mkdirSync(join(root, 'not-ours')); tidy(root); expect(existsSync(folder)).toBe(true);
    rmSync(f); tidy(root); expect(existsSync(folder)).toBe(false); expect(existsSync(join(root, 'not-ours'))).toBe(true);
  });
  it('removes the copy of a recording that was replaced by another one', async () => {
    const f = join(dir, 'x.har'); writeFileSync(f, har); const old = join((await explainThis(f, agent(''), 1500)).answers, '..');
    writeFileSync(f, har.replace('"t"', '"u"')); utimesSync(f, 1, 1); // the same length, another content
    const now = join((await explainThis(f, agent(''), 1500)).answers, '..');
    expect(now).not.toBe(old); expect(existsSync(old)).toBe(false); expect(readFileSync(join(now, 'x.har'), 'utf8')).toContain('"u"');
    utimesSync(f, 2, 2); tidy(root); expect(existsSync(now)).toBe(true); // touched, not changed: stays
  });
  it('keeps its own notes apart from a recording with the same name', async () => {
    for (const n of ['.source.json', 'y.answers.json']) {
      const f = join(dir, n); writeFileSync(f, har.replace('"t"', JSON.stringify(n))); const r = await explainThis(f, agent(''), 1500); const folder = join(r.answers, '..');
      expect(JSON.parse(readFileSync(join(folder, '.source.json'), 'utf8'))).toMatchObject({ path: f });
      expect(readdirSync(folder).filter((x) => !x.startsWith('.')).sort()).toEqual(n === '.source.json' ? ['source.json', 'source.json.answers.json'] : ['y.answers.json.har', 'y.answers.json.har.answers.json']);
      tidy(root); expect(existsSync(folder)).toBe(true);
    }
  });
  it('explains a file whose name is as long as a name may be', async () => {
    for (const n of [`${'n'.repeat(242)}.answers.json`, `${'é'.repeat(125)}.har`, 'x'.repeat(255)]) {
      const f = join(dir, n); writeFileSync(f, har.replace('"t"', JSON.stringify(n.slice(0, 5)))); const r = await explainThis(f, agent(''), 1500);
      expect(JSON.parse(readFileSync(r.answers, 'utf8'))).toMatchObject({ path: f }); expect(nameHere(n).endsWith('.har')).toBe(!n.startsWith('x'));
    }
    expect(nameHere('ordinary.har')).toBe('ordinary.har');
  });
  it('believes only the fingerprint line of recovered code, also when the code was there before', async () => {
    const exe = join(dir, 'test.exe'); writeFileSync(exe, makeTestExe()); const sha = createHash('sha256').update(makeTestExe()).digest('hex'); const other = 'cd'.repeat(32);
    const index = (text: string) => `fs.mkdirSync(out);fs.writeFileSync(out+'/0010_main.c','x');fs.writeFileSync(out+'/index.md',${JSON.stringify(text)});`;
    const r = await explainThis(exe, agent(index(`# ${sha}: C code\n\nSHA-256 ${other}. 1 functions`)), 1500); await idle(); const folder = join(r.answers, '..');
    expect(state(folder)).toBe('failed'); expect(existsSync(join(folder, 'code'))).toBe(false);
    await explainThis(exe, agent(works), 1500); await idle(); expect(state(folder)).toBe('ready');
    writeFileSync(join(folder, 'code', 'index.md'), `SHA-256 ${sha}. x\nSHA-256 ${other.toUpperCase()}. x`); await explainThis(exe, agent(works), 1500); expect(recovering()).toBe(1); await idle();
    expect(readFileSync(join(folder, 'code', 'index.md'), 'utf8')).toBe(`SHA-256 ${sha}`);
  });
  it('does not show code that was recovered from a replaced program', async () => {
    const exe = join(dir, 'test.exe'); writeFileSync(exe, makeTestExe());
    const r = await explainThis(exe, agent(`fs.appendFileSync(file,'x');${works}`), 1500); await idle();
    const folder = join(r.answers, '..'); expect(state(folder)).toBe('failed'); expect(existsSync(join(folder, 'code'))).toBe(false);
  });
  it('never starts the file it was asked to explain', async () => {
    const bin = process.env.PLAINSIGHT_BIN!; const link = join(dir, 'link'); symlinkSync(bin, link);
    await expect(explainThis(link, agent(''))).rejects.toThrow('does not open it with itself'); expect(existsSync(join(dir, 'given'))).toBe(false);
  });
  it('leaves nothing behind when PlainSight does not start', async () => {
    const f = join(dir, 'x.har'), exe = join(dir, 'test.exe'); writeFileSync(f, har); writeFileSync(exe, makeTestExe()); writeFileSync(process.env.PLAINSIGHT_BIN!, '#!/bin/bash\necho "error: Set CHROME_BIN" >&2; exit 2\n');
    for (const x of [f, exe]) await expect(explainThis(x, agent('setTimeout(()=>{},60000)'), 1500)).rejects.toThrow('PlainSight could not open the file: Set CHROME_BIN');
    expect(readdirSync(root)).toEqual([]); expect(recovering()).toBe(0);
  });
  it('explains why it cannot open', async () => {
    const f = join(dir, 'x.har'); writeFileSync(f, har); const o = agent('');
    await expect(explainThis('x.har', o)).rejects.toThrow('not available');
    await expect(explainThis(join(dir, 'gone'), o)).rejects.toThrow('not available');
    plainsight('1.3'); await expect(explainThis(f, o)).rejects.toThrow('"Explain this" needs PlainSight 1.4 or newer. This computer has 1.3.');
    expect(existsSync(root)).toBe(false);
  });
});
