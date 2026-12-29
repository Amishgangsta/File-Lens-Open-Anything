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
import { describe, it, expect, afterAll } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RizinSession, runGhidra, readDecompileCache } from './codeview';
import { sha256OfFile } from './targets';

const LS = '/usr/bin/ls';
const TRUE = '/usr/bin/true';
const hasRizin = (() => { try { execFileSync('rizin', ['-v']); return true; } catch { return false; } })();
const hasGhidra = existsSync('/usr/local/bin/analyzeHeadless');

describe.skipIf(!hasRizin || !existsSync(LS))('rizin code view on ls', () => {
  const s = new RizinSession(LS);
  afterAll(() => s.close());

  it('finds functions, main, and the same getenv call sites as objdump', async () => {
    const o = await s.analyse(() => {});
    expect(o.arch).toBe('x86');
    expect(o.bits).toBe(64);
    expect(o.functions.length).toBeGreaterThan(150);
    const main = o.functions.find((f) => f.name === 'main');
    expect(main).toBeDefined();
    // objdump: every "call ... <getenv@plt>" instruction address.
    const dump = execFileSync('objdump', ['-d', '--no-show-raw-insn', LS], { maxBuffer: 64 << 20 }).toString();
    const expected = dump.split('\n').filter((l) => /call\s+\S+ <getenv@plt>/.test(l)).map((l) => parseInt(l.trim().split(':')[0], 16)).sort((a, b) => a - b);
    const getenv = o.imports.find((f) => f.name === 'getenv');
    expect(getenv).toBeDefined();
    const refs = await s.xrefsTo(getenv!.addr);
    const got = refs.filter((r) => r.type === 'CALL').map((r) => r.from).sort((a, b) => a - b);
    expect(got).toEqual(expected);
    expect(refs.every((r) => r.fn)).toBe(true);
  }, 60_000);

  it('disassembles main and lists callers and callees', async () => {
    const o = await s.analyse(() => {});
    const main = o.functions.find((f) => f.name === 'main')!;
    const d = await s.functionDetail(main.addr);
    expect(d.ops.length).toBeGreaterThan(500);
    expect(d.ops[0].addr).toBe(main.addr);
    expect(d.callees.some((c) => c.fn === 'sym.imp.setlocale')).toBe(true);
    expect(d.callers.length).toBeGreaterThanOrEqual(0);
    await expect(s.functionDetail(-1)).rejects.toThrow('Bad address');
  }, 60_000);
});

const PUTTY = `${process.env.HOME}/filelens-samples/windows/putty.exe`;
describe.skipIf(!hasRizin || !existsSync(PUTTY))('rizin code view on PuTTY (Windows)', () => {
  it('lists imports with their table slots and finds the same uses as objdump', async () => {
    const s = new RizinSession(PUTTY);
    const o = await s.analyse(() => {});
    expect(o.format).toBe('pe');
    expect(o.functions.length).toBeGreaterThan(1500);
    const reg = o.imports.find((i) => i.name === 'RegCreateKeyExA');
    expect(reg?.library.toLowerCase()).toBe('advapi32.dll');
    const dump = execFileSync('objdump', ['-d', PUTTY], { maxBuffer: 256 << 20 }).toString();
    const needle = reg!.addr.toString(16);
    const expected = dump.split('\n').filter((l) => l.includes(needle) && /^\s*[0-9a-f]+:/.test(l)).map((l) => parseInt(l.trim().split(':')[0], 16)).sort((a, b) => a - b);
    const refs = await s.xrefsTo(reg!.addr);
    expect(refs.map((r) => r.from).sort((a, b) => a - b)).toEqual(expected);
    expect(expected.length).toBeGreaterThan(0);
    s.close();
  }, 120_000);
});

describe.skipIf(!hasRizin || !hasGhidra || !existsSync(TRUE))('Ghidra decompiles rizin\'s functions', () => {
  const root = mkdtempSync(join(tmpdir(), 'fl-ghidra-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('decompiles every function of true, caches it, and reuses the project', async () => {
    const s = new RizinSession(TRUE);
    const o = await s.analyse(() => {});
    s.close();
    const addrs = o.functions.filter((f) => !f.isImport).map((f) => f.addr);
    const sha = await sha256OfFile(TRUE); // the real one: a run for another file's fingerprint is refused
    const opts = { analyzeHeadless: '/usr/local/bin/analyzeHeadless', scriptDir: join(__dirname, 'ghidra'), cacheRoot: root, path: TRUE, sha256: sha, baseAddress: o.baseAddress, addresses: addrs, limit: 5000, onProgress: () => {} };
    const c = await runGhidra(opts);
    expect(c.missing).toEqual([]);
    expect(c.decompiled).toBe(addrs.length);
    expect(new Set(c.functions.map((f) => f.entry))).toEqual(new Set(addrs));
    expect(c.functions.filter((f) => f.code).length).toBe(addrs.length);
    expect(readDecompileCache(root, sha)?.decompiled).toBe(addrs.length);
    // Second run opens the saved project instead of importing again.
    const c2 = await runGhidra({ ...opts, addresses: addrs.slice(0, 2) });
    expect(c2.decompiled).toBe(addrs.length);
    expect(readDecompileCache(root, sha)?.functions.length).toBe(addrs.length);
    await expect(runGhidra({ ...opts, cacheRoot: join(root, '.hidden') })).rejects.toThrow('starts with a dot');
  }, 400_000);
});
