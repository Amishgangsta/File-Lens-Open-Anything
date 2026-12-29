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
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PLAINSIGHT_TYPES, atLeast, plainsightPath, plainsightVersion, viewInPlainSight } from './plainsight';

const root = mkdtempSync(join(tmpdir(), 'fl-ps-'));
// The shared temporary folder also gets folders from explain.test.ts, which can run at the same time: these tests count, so they use their own.
const shared = process.env.TMPDIR; process.env.TMPDIR = root;
/** A stand-in PlainSight install: launcher + .venv/bin/python, with the given script body. */
function install(name: string, body: string) {
  const d = join(root, name); mkdirSync(join(d, '.venv', 'bin'), { recursive: true }); writeFileSync(join(d, '.venv', 'bin', 'python'), '');
  const bin = join(d, 'plainsight'); writeFileSync(bin, `#!/bin/bash\n${body}\n`); chmodSync(bin, 0o755); return bin;
}
const sample = join(root, 'app.js'); writeFileSync(sample, 'fetch("/api")');
const saved = process.env.PLAINSIGHT_BIN;
afterAll(() => { if (saved === undefined) delete process.env.PLAINSIGHT_BIN; else process.env.PLAINSIGHT_BIN = saved; if (shared === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = shared; });

describe('View in PlainSight', () => {
  it('offers only the file types PlainSight reads', () => {
    for (const f of ['a.cpp', 'a.cc', 'a.cxx', 'a.c++', 'a.h', 'a.hpp', 'a.hh', 'a.hxx', 'a.ipp', 'a.inl', 'a.tpp', 'a.js', 'a.JSON', 'a.har', 'a.HAR']) expect(PLAINSIGHT_TYPES.test(f)).toBe(true);
    for (const f of ['a.c', 'a.ino', 'a.mjs', 'a.cjs', 'a.jsx', 'a.txt', 'a.json.bak', 'a.har.bak']) expect(PLAINSIGHT_TYPES.test(f)).toBe(false);
  });
  it('finds PlainSight through a symlink, as its launcher does', () => {
    const bin = install('real', 'sleep 5');
    const link = join(root, 'bin', 'plainsight'); mkdirSync(join(root, 'bin')); symlinkSync(bin, link);
    expect(plainsightPath({ PLAINSIGHT_BIN: link, PATH: '' }, '/nonexistent')).toBe(link);
    expect(plainsightPath({ PATH: join(root, 'bin') }, '/nonexistent')).toBe(join(root, 'bin', 'plainsight'));
    expect(plainsightPath({ PATH: '' }, '/nonexistent')).toBeNull();
  });
  it.runIf(process.platform === 'linux')('opens a file and reports a PlainSight that stops at once', async () => {
    const temps = () => readdirSync(tmpdir()).filter((d) => d.startsWith('filelens-plainsight-')).length;
    const before = temps();
    process.env.PLAINSIGHT_BIN = install('good', 'sleep 5; echo late >&2');
    expect(await viewInPlainSight(sample, 500)).toMatchObject({ opened: sample });
    process.env.PLAINSIGHT_BIN = install('quick', 'exit 0');
    expect(await viewInPlainSight(sample, 500)).toMatchObject({ opened: sample });
    process.env.PLAINSIGHT_BIN = install('bad', 'echo "plainsight: error: Set CHROME_BIN to a Chrome executable." >&2; exit 2');
    await expect(viewInPlainSight(sample, 1500)).rejects.toThrow('PlainSight could not open the file: Set CHROME_BIN to a Chrome executable.');
    await expect(viewInPlainSight('-h.js', 200)).rejects.toThrow('not available');
    await expect(viewInPlainSight(join(root, 'nothing.js'), 200)).rejects.toThrow('not available');
    await expect(viewInPlainSight('relative/app.js', 200)).rejects.toThrow('not available');
    expect(temps()).toBe(before); // nothing left behind
  });
  it('opens the newest PlainSight, however it was installed', () => {
    const home = join(root, 'many'); const old = install('many/R-programs/PlainSight', ''); writeFileSync(join(home, 'R-programs', 'PlainSight', 'VERSION'), '1.2\n');
    expect(plainsightPath({ PATH: '' }, home)).toBe(old); expect(plainsightVersion(old)).toBe('1.2');
    // The installed package: a program with its reader beside it, reached through a link on the PATH.
    const app = join(root, 'opt', 'PlainSight'); mkdirSync(join(app, 'resources', 'reader'), { recursive: true }); writeFileSync(join(app, 'plainsight'), '', { mode: 0o755 }); writeFileSync(join(app, 'resources', 'reader', 'VERSION'), '1.4\n');
    const usr = join(root, 'usr-bin'); mkdirSync(usr); symlinkSync(join(app, 'plainsight'), join(usr, 'plainsight'));
    expect(plainsightPath({ PATH: usr }, home)).toBe(join(usr, 'plainsight')); expect(plainsightVersion(join(usr, 'plainsight'))).toBe('1.4');
    // An AppImage counts once it may be started.
    const image = join(home, 'Applications', 'PlainSight-1.10.0-x86_64.AppImage'); mkdirSync(join(home, 'Applications')); writeFileSync(image, ''); chmodSync(image, 0o644);
    expect(plainsightPath({ PATH: usr }, home)).toBe(join(usr, 'plainsight'));
    chmodSync(image, 0o755); expect(plainsightPath({ PATH: usr }, home)).toBe(image); expect(plainsightVersion(image)).toBe('1.10.0');
    // A copy named on purpose is used as it is.
    expect(plainsightPath({ PLAINSIGHT_BIN: old, PATH: usr }, home)).toBe(old);
  });
  it('passes over a newer copy that may not be started', () => {
    const home = join(root, 'blocked'); const older = install('blocked/R-programs/PlainSight', ''); writeFileSync(join(home, 'R-programs', 'PlainSight', 'VERSION'), '1.4');
    const newer = install('blocked/PlainSight', ''); writeFileSync(join(home, 'PlainSight', 'VERSION'), '1.5'); expect(plainsightPath({ PATH: '' }, home)).toBe(newer);
    chmodSync(newer, 0o644); expect(plainsightPath({ PATH: '' }, home)).toBe(older);
  });
  it('never starts a program from Downloads or the desktop because of its name', () => {
    const home = join(root, 'lookalike');
    for (const d of ['Downloads', 'Desktop']) { mkdirSync(join(home, d), { recursive: true }); const f = join(home, d, 'PlainSight-999.0-x86_64.AppImage'); writeFileSync(f, ''); chmodSync(f, 0o755); }
    expect(plainsightPath({ PATH: '' }, home)).toBeNull();
  });
  it.runIf(process.platform === 'linux')('never starts the file that is being examined, also through links', async () => {
    const ran = join(root, 'ran'); const bin = install('self', `echo x > "${ran}"`); const js = join(root, 'self.js'), hard = join(root, 'hard.js'); symlinkSync(bin, js); linkSync(bin, hard); process.env.PLAINSIGHT_BIN = bin;
    for (const f of [js, hard]) await expect(viewInPlainSight(f, 500)).rejects.toThrow('does not open it with itself');
    expect(existsSync(ran)).toBe(false);
  });
  it('compares versions number by number', () => {
    expect([['1.10', '1.4'], ['1.4', '1.4.0'], ['2', '1.9.9'], ['1.4.1', '1.4']].map(([a, b]) => atLeast(a, b))).toEqual([true, true, true, true]);
    expect([['1.3.9', '1.4'], ['0', '1']].map(([a, b]) => atLeast(a, b))).toEqual([false, false]);
  });
  it('skips a dangling PLAINSIGHT_BIN and finds the next install', () => {
    const dangling = join(root, 'dangling'); symlinkSync(join(root, 'gone', 'plainsight'), dangling);
    const real = install('home/PlainSight', 'sleep 1');
    expect(plainsightPath({ PLAINSIGHT_BIN: dangling, PATH: '' }, join(root, 'home'))).toBe(real);
  });
});
