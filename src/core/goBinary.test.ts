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
import { goPackageOf, readGoBinary } from './goBinary';

const X = homedir() + '/test-programs/go/x/';
const load = (p: string) => new Uint8Array(readFileSync(p));

describe('Go programs', () => {
  it('names the package of a function', () => {
    expect(goPackageOf('github.com/cli/cli/v2/pkg/cmd.(*Factory).Run')).toBe('github.com/cli/cli/v2/pkg/cmd');
    expect(goPackageOf('main.main')).toBe('main');
    expect(goPackageOf('net/http.(*Client).Do')).toBe('net/http');
    expect(goPackageOf('type..eq.main.T')).toBe('type..');
  });

  it('reads build info inline from a hand-made block (Go 1.18+ layout)', () => {
    const enc = new TextEncoder();
    const mod = '0123456789abcdef' + 'path\tex.com/a/cmd\nmod\tex.com/a\tv1.2.3\th1:x=\ndep\tex.com/b\tv0.1.0\th1:y=\n=>\tex.com/c\tv0.2.0\th1:z=\nbuild\tGOOS=linux\n' + '\n123456789abcdef';
    const v = enc.encode('go1.21.0'), m = enc.encode(mod);
    const b = new Uint8Array(64 + 1 + v.length + 2 + m.length);
    b[16] = 0xff; b.set(enc.encode(' Go buildinf:'), 17);
    b[30] = 8; b[31] = 2;
    let p = 48; b[p++] = v.length; b.set(v, p); p += v.length;
    b[p++] = 0x80 | (m.length & 0x7f); b[p++] = m.length >> 7; b.set(m, p);
    const r = readGoBinary(b);
    expect(r.goVersion).toBe('go1.21.0');
    expect(r.path).toBe('ex.com/a/cmd');
    expect(r.main).toEqual({ path: 'ex.com/a', version: 'v1.2.3', sum: 'h1:x=' });
    expect(r.deps[0].replacedBy).toEqual({ path: 'ex.com/c', version: 'v0.2.0', sum: 'h1:z=' });
    expect(r.settings).toEqual([{ key: 'GOOS', value: 'linux' }]);
  });

  // Real programs: gh 2.106.1 (Go 1.27, Windows x64 and Linux ARM64), fzf 0.30 (Go 1.18, Windows) and 0.27 (Go 1.16,
  // Linux), rclone 1.50 (Go 1.13, Linux 32-bit). All stripped. Module lists checked against REA's Go reader.
  const real = [
    { f: 'bin/gh.exe', go: 'go1.27.4', machine: 'x86-64', table: '1.20', deps: 155, settings: 15, fns: 40889 },
    { f: 'gh_2.106.1_linux_arm64/bin/gh', go: 'go1.27.4', machine: 'ARM64', table: '1.20', deps: 155, settings: 11, fns: 41085 },
    { f: 'fzf.exe', go: 'go1.18', machine: 'x86-64', table: '1.18', deps: 12, settings: 10, fns: 2686 },
    { f: 'fzf-0.27-linux', go: 'go1.16.3', machine: 'x86-64', table: '1.16', deps: 8, settings: 0, fns: 2446 },
    { f: 'rclone-v1.50.0-linux-386/rclone', go: 'go1.13.3', machine: 'x86', table: '1.2', deps: 0, settings: 0, fns: 33576 },
  ];
  for (const t of real) {
    it.skipIf(!existsSync(X + t.f))(`reads ${t.f}`, () => {
      const r = readGoBinary(load(X + t.f));
      expect([r.goVersion, r.machine, r.table?.version, r.deps.length, r.settings.length, r.functions.length]).toEqual([t.go, t.machine, t.table, t.deps, t.settings, t.fns]);
      expect(r.functions.some((f) => f.name === 'main.main')).toBe(true);
      // Every function starts on a 16-byte boundary in Go's x86 and ARM64 output.
      expect(r.functions.filter((f) => !/^go[:.]/.test(f.name) && f.entry % 16).length).toBe(0);
    });
  }

  it.skipIf(!existsSync(X + 'bin/gh.exe'))('sorts gh\'s code into own, dependency and standard library', () => {
    const r = readGoBinary(load(X + 'bin/gh.exe'));
    expect(r.main?.path).toBe('github.com/cli/cli/v2');
    const kindOf = (n: string) => r.packages.find((p) => p.name === n)?.kind;
    expect(kindOf('github.com/cli/cli/v2/pkg/cmd/pr/create')).toBe('own');
    expect(kindOf('net/http')).toBe('standard');
    expect(r.packages.find((p) => p.name.startsWith('github.com/spf13/cobra'))?.kind).toBe('dependency');
    expect(r.files.some((f) => f.endsWith('cmd/gh/main.go'))).toBe(true);
  });
});
