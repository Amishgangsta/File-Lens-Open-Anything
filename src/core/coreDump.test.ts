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
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { readCoreDump } from './coreDump';

const DIR = `${homedir()}/test-programs/crash`;
const disk = (p: string) => (existsSync(p) ? new Uint8Array(readFileSync(p)) : undefined);
const load = (name: string) => readCoreDump(new Uint8Array(readFileSync(`${DIR}/${name}`)), { readFile: disk });

describe('crash dumps', () => {
  it('rejects ELF files that are not core dumps', () => {
    expect(() => readCoreDump(new Uint8Array(readFileSync('/usr/bin/true')))).toThrow(/not a core dump/);
  });

  // Made with gdb from ~/test-programs/crash/crashme.c (-O2 -fomit-frame-pointer): a NULL+16 write 4 calls deep, 3 waiting threads.
  it.skipIf(!existsSync(`${DIR}/crashme-x64.core`))('gives the reason, the fault address and every thread\'s call chain like gdb', () => {
    const c = load('crashme-x64.core');
    expect(c.arch).toBe('x86-64');
    expect(c.signal).toMatchObject({ number: 11, name: 'SIGSEGV', reason: 'address not mapped', address: 0x10 });
    expect(c.process.name).toBe('crashme-x64');
    expect(c.threads).toHaveLength(4);
    const chain = c.threads[0].frames.map((f) => f.symbol?.replace(/\+.*/, ''));
    expect(chain.slice(0, 5)).toEqual(['level4', 'level3', 'level2', 'level1', 'main']);
    expect(c.threads[0].frames.slice(1, 5).every((f) => f.how === 'unwind tables')).toBe(true);
    for (const t of c.threads.slice(1)) expect(t.frames.map((f) => f.symbol?.replace(/\+.*/, ''))).toContain('waiter');
    expect(c.summary).toContain('SIGSEGV');
    expect(c.summary).toContain('level4');
  });

  it.skipIf(!existsSync(`${DIR}/crashme-abort.core`))('names who sent an abort and walks through libc', () => {
    const c = load('crashme-abort.core');
    expect(c.signal).toMatchObject({ number: 6, name: 'SIGABRT' });
    expect(c.signal.senderPid).toBe(c.process.pid);
    const names = c.threads[0].frames.map((f) => f.symbol ?? '');
    expect(names.some((n) => /abort/.test(n))).toBe(true);
    expect(names.some((n) => /^main/.test(n))).toBe(true);
  });

  it.skipIf(!existsSync(`${DIR}/bash.core`))('reads code from the files on disk when the dump left it out', () => {
    const c = load('bash.core');
    const without = readCoreDump(new Uint8Array(readFileSync(`${DIR}/bash.core`)));
    expect(c.threads[0].frames.length).toBeGreaterThan(without.threads[0].frames.length);
    expect(c.threads[0].frames.map((f) => f.symbol ?? '').some((n) => /^main/.test(n))).toBe(true);
  });
});
