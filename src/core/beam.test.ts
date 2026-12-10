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
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isBeam, readBeam, showTerm } from './beam';

const B = homedir() + '/test-programs/beam/';
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(d + '/' + f).isDirectory() ? walk(d + '/' + f) : f.endsWith('.beam') ? [d + '/' + f] : []));

/** A hand-made module "m" exporting f/1, calling lists:reverse/1, with a negative (OTP 28 style) atom count. */
function handMade(): Uint8Array {
  const chunks: [string, number[]][] = [];
  const u32 = (x: number) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
  const atoms = ['m', 'f', 'lists', 'reverse'];
  chunks.push(['AtU8', [...u32(-atoms.length >>> 0), ...atoms.flatMap((a) => [a.length << 4, ...[...a].map((c) => c.charCodeAt(0))])]]);
  chunks.push(['ImpT', [...u32(1), ...u32(3), ...u32(4), ...u32(1)]]);
  chunks.push(['ExpT', [...u32(1), ...u32(2), ...u32(1), ...u32(2)]]);
  chunks.push(['Attr', [131, 108, 0, 0, 0, 1, 104, 2, 119, 9, ...[...'behaviour'].map((c) => c.charCodeAt(0)), 108, 0, 0, 0, 1, 119, 10, ...[...'gen_server'].map((c) => c.charCodeAt(0)), 106, 106]]);
  const body = chunks.flatMap(([id, d]) => [...[...id].map((c) => c.charCodeAt(0)), ...u32(d.length), ...d, ...Array((4 - (d.length % 4)) % 4).fill(0)]);
  const all = [...[...'BEAM'].map((c) => c.charCodeAt(0)), ...body];
  return new Uint8Array([...[...'FOR1'].map((c) => c.charCodeAt(0)), ...u32(all.length), ...all]);
}

describe('Erlang/Elixir modules', () => {
  it('reads a hand-made module', () => {
    const b = handMade();
    expect(isBeam(b)).toBe(true);
    const r = readBeam(b);
    expect(r.error).toBeUndefined();
    expect([r.module, r.language, r.atoms]).toEqual(['m', 'Erlang', 4]);
    expect(r.exports).toEqual([{ name: 'f', arity: 1, label: 2 }]);
    expect(r.imports).toEqual([{ module: 'lists', name: 'reverse', arity: 1 }]);
    expect(r.behaviours).toEqual(['gen_server']);
  });

  it('says so when a chunk runs past the end', () => { expect(readBeam(handMade().subarray(0, 40)).error).toMatch(/past the end/); });

  it('shows terms Erlang style', () => { expect(showTerm({ tuple: [{ atom: 'ok' }, [104, 105], { bin: new TextEncoder().encode('x') }] })).toBe('{ok, "hi", <<"x">>}'); });

  // Elixir 1.20.5 built on OTP 28 (compact atom table), Elixir 1.10.4, and rebar3 3.28's Erlang modules. Counts of
  // atoms, exports, imports, lambdas and the Code header agree with REA's inspect_erlang_beam on the two checked below.
  for (const [dir, n] of [['ex28', 447], ['ex110', 410], ['rebar', 178]] as const) {
    it.skipIf(!existsSync(B + dir))(`reads every module in ${dir}`, () => {
      const files = walk(B + dir);
      expect(files.length).toBe(n);
      const bad = files.map((f) => [f, readBeam(new Uint8Array(readFileSync(f)))] as const).filter(([f, r]) => r.error || f.split('/').pop() !== `${r.module}.beam`);
      expect(bad.map(([f, r]) => `${f}: ${r.error}`)).toEqual([]);
    });
  }

  it.skipIf(!existsSync(B + 'ex28/lib/logger/ebin/Elixir.Logger.App.beam'))('matches REA on Elixir.Logger.App (OTP 28)', () => {
    const r = readBeam(new Uint8Array(readFileSync(B + 'ex28/lib/logger/ebin/Elixir.Logger.App.beam')));
    expect([r.atoms, r.exports.length, r.imports.length, r.lambdas, r.chunks.length]).toEqual([97, 8, 35, 1, 15]);
    expect(r.code).toEqual({ instructionSet: 0, opcodeMax: 178, labels: 75, functions: 15 });
    expect([r.language, r.behaviours, r.compilerVersion]).toEqual(['Elixir', ['Elixir.Application'], '9.0']);
    expect(r.docs.find((d) => d.name === 'config_change')?.signature).toBe('config_change(changed, new, removed)');
  });

  it.skipIf(!existsSync(B + 'rebar/bbmustache/ebin/bbmustache.beam'))('matches REA on bbmustache (Erlang)', () => {
    const r = readBeam(new Uint8Array(readFileSync(B + 'rebar/bbmustache/ebin/bbmustache.beam')));
    expect([r.atoms, r.exports.length, r.imports.length, r.lambdas, r.chunks.length]).toEqual([139, 12, 46, 7, 14]);
    expect(r.code).toEqual({ instructionSet: 0, opcodeMax: 182, labels: 261, functions: 51 });
    expect(r.debugInfo).toBe('debug_info_v1, made by erl_abstract_code');
  });
});
