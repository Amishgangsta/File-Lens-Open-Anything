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
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PLAINSIGHT_TYPES, plainsightPath, viewInPlainSight } from './plainsight';

const root = mkdtempSync(join(tmpdir(), 'fl-ps-'));
/** A stand-in PlainSight install: launcher + .venv/bin/python, with the given script body. */
function install(name: string, body: string) {
  const d = join(root, name); mkdirSync(join(d, '.venv', 'bin'), { recursive: true }); writeFileSync(join(d, '.venv', 'bin', 'python'), '');
  const bin = join(d, 'plainsight'); writeFileSync(bin, `#!/bin/bash\n${body}\n`); chmodSync(bin, 0o755); return bin;
}
const sample = join(root, 'app.js'); writeFileSync(sample, 'fetch("/api")');
const saved = process.env.PLAINSIGHT_BIN;
afterAll(() => { if (saved === undefined) delete process.env.PLAINSIGHT_BIN; else process.env.PLAINSIGHT_BIN = saved; });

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
  it('skips a dangling PLAINSIGHT_BIN and finds the next install', () => {
    const dangling = join(root, 'dangling'); symlinkSync(join(root, 'gone', 'plainsight'), dangling);
    const real = install('home/PlainSight', 'sleep 1');
    expect(plainsightPath({ PLAINSIGHT_BIN: dangling, PATH: '' }, join(root, 'home'))).toBe(real);
  });
});
