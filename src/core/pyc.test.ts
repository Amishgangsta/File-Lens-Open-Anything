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
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { pythonVersionOfMagic, readPyc } from './pyc';

const P = homedir() + '/test-programs/pyc/';

/** A tiny hand-made 3.12 .pyc: module with one function "f(a, b)" that does "import os.path". */
function handMade(): Uint8Array {
  const out: number[] = [];
  const u32 = (x: number) => out.push(x & 255, (x >> 8) & 255, (x >> 16) & 255, (x >>> 24) & 255);
  const s = (t: string) => { out.push(0x7a, t.length); for (const ch of t) out.push(ch.charCodeAt(0)); };          // short ascii
  const bytes = (b: number[]) => { out.push(0x73); u32(b.length); out.push(...b); };
  const tuple = (fill: (() => void)[]) => { out.push(0x29, fill.length); fill.forEach((f) => f()); };
  const code = (args: number, name: string, line: number, bc: number[], consts: (() => void)[], names: string[], locals: string[]) => {
    out.push(0x63); u32(args); u32(0); u32(0); u32(2); u32(0);
    bytes(bc); tuple(consts); tuple(names.map((n) => () => s(n))); tuple(locals.map((n) => () => s(n))); bytes(locals.map(() => 0x20));
    s('x.py'); s(name); s(name); u32(line); bytes([]); bytes([]);
  };
  u32(3531 | (0x0a0d << 16)); u32(0); u32(1700000000); u32(42);
  code(0, '<module>', 1, [0, 0], [() => code(2, 'f', 3, [108, 0, 0, 0], [() => out.push(0x4e)], ['os.path'], ['a', 'b']), () => out.push(0x4e)], ['f'], []);
  return new Uint8Array(out);
}

describe('Python compiled files', () => {
  it('knows the version from the magic number', () => {
    expect([3394, 3413, 3425, 3439, 3495, 3531, 3571, 3627, 62211].map(pythonVersionOfMagic)).toEqual(['3.7', '3.8', '3.9', '3.10', '3.11', '3.12', '3.13', '3.14', '2.7']);
  });

  it('reads a hand-made file: header, nested function, its arguments and import', () => {
    const r = readPyc(handMade());
    expect(r.error).toBeUndefined();
    expect(r.version).toBe('3.12');
    expect(r.source).toEqual({ kind: 'time-and-size', modified: '2023-11-14T22:13:20.000Z', size: 42 });
    expect(r.filename).toBe('x.py');
    expect(r.functions).toEqual([{ qualname: 'f', line: 3, kind: 'function' }]);
    expect(r.module?.children[0].locals).toEqual(['a', 'b']);
    expect(r.imports).toEqual(['os.path']);
  });

  it('says so when the data stops early', () => {
    const b = handMade();
    expect(readPyc(b.subarray(0, 40)).error).toMatch(/ends early/);
  });

  // Python's own standard library as shipped by python.org (3.6 to 3.11) and on R1 (3.12). For 3.12 every code object
  // and import was also compared with Python's own marshal and dis: identical in all 167 files.
  for (const [dir, version, files] of [['py36/lib', '3.6', 169], ['py37/lib', '3.7', 170], ['py39/lib', '3.9', 171], ['py310/lib', '3.10', 168], ['py311/lib', '3.11', 166], ['/usr/lib/python3.12/__pycache__', '3.12', 167]] as const) {
    const d = dir.startsWith('/') ? dir : P + dir;
    it.skipIf(!existsSync(d))(`reads every file of Python ${version}'s standard library`, () => {
      const names = readdirSync(d).filter((f) => f.endsWith('.pyc'));
      const bad = names.map((f) => [f, readPyc(new Uint8Array(readFileSync(d + '/' + f)))] as const).filter(([, r]) => r.error || r.version !== version);
      expect(names.length).toBeGreaterThanOrEqual(files);
      expect(bad.map(([f, r]) => `${f}: ${r.error}`)).toEqual([]);
    });
  }

  it.skipIf(!existsSync(P + 'py39/lib/json/decoder.pyc'))('matches REA on json/decoder.pyc (3.9)', () => {
    const r = readPyc(new Uint8Array(readFileSync(P + 'py39/lib/json/decoder.pyc')));
    expect([r.source, r.codeObjects]).toEqual([{ kind: 'hash', hash: '1eca12cd123b1097', checked: false }, 12]);
    expect(r.imports).toEqual(['re', 'json: scanner', '_json: scanstring']);
    expect(r.functions.find((f) => f.qualname === 'JSONDecoder.raw_decode')?.line).toBe(343);
  });
});
