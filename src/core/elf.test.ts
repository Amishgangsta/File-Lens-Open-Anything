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
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { inspectElf, elfFindings } from './elf';

// Real files on this machine (checked against readelf); skipped where missing.
const real = (p: string) => (existsSync(p) ? it : it.skip);
const load = (p: string) => inspectElf(new Uint8Array(readFileSync(p)));

describe('Linux programs and libraries (real files)', () => {
  real('/usr/bin/ls')('ls: PIE, full RELRO, NX, canary, needed libraries, build id', () => {
    const r = load('/usr/bin/ls');
    expect(r.type).toBe('position-independent program');
    expect(r.needed).toEqual(['libselinux.so.1', 'libc.so.6']);
    expect(r.hardening).toMatchObject({ pie: true, nx: true, relro: 'full', canary: true, fortify: true });
    expect(r.buildId).toMatch(/^[0-9a-f]{40}$/);
    expect(elfFindings(r).map((f) => f.id)).not.toContain('hardening');
  });
  real('/usr/lib/x86_64-linux-gnu/libz.so.1')('libz: shared library with SONAME and partial RELRO', () => {
    const r = load('/usr/lib/x86_64-linux-gnu/libz.so.1');
    expect(r.soname).toBe('libz.so.1');
    expect(r.hardening.relro).toBe('partial');
    expect(r.imports).toHaveLength(21);
  });
  real('/usr/bin/gh')('gh: Go program without PIE', () => {
    const r = load('/usr/bin/gh');
    expect(r.builtWith).toContain('Go');
    expect(r.hardening.pie).toBe(false);
    expect(elfFindings(r).find((f) => f.id === 'hardening')?.locations).toContain('PIE (random load address)');
  }, 30000); // 45 MB program: about 5 s
  real(`${homedir()}/.cargo/bin/cargo`)('cargo: Rust program', () => {
    expect(load(`${homedir()}/.cargo/bin/cargo`).builtWith).toContain('Rust');
  }, 30000); // 21 MB program: about 2 s alone, longer when the whole suite runs at once
  real('/usr/bin/busybox')('busybox: statically linked', () => {
    const r = load('/usr/bin/busybox');
    expect(r.staticallyLinked).toBe(true);
    expect(r.needed).toEqual([]);
    expect(elfFindings(r).map((f) => f.id)).toContain('static');
  });
});
