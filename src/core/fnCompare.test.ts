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
import { compareFunctionSets, normaliseOp, similarity, type FnPrint } from './fnCompare';

const f = (name: string, addr: number, ops: string[], calls: string[] = []): FnPrint => ({ name, addr, size: ops.length * 4, blocks: 1, ops, calls });
const body = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `mov eax, dword [rbp-0x${(i % 9) + 1}]${i % 3 ? '' : ` ; ${tag}`}`).map((x) => x.replace(/ ;.*/, '')).concat([`add eax, ${tag}`, 'ret']);

describe('function compare', () => {
  it('masks addresses but keeps small numbers and names', () => {
    expect(normaliseOp('call fcn.00401a20')).toBe('call fcn');
    expect(normaliseOp('lea rdi, qword [rip+0x2e5a]')).toBe('lea rdi, qword [rip+A]');
    expect(normaliseOp('mov edx, 0x0040c000')).toBe('mov edx, A');
    expect(normaliseOp('cmp edi, 0x06')).toBe('cmp edi, 0x06');
    expect(normaliseOp('call sub.Test_game_v1_11d3')).toBe('call sub');
    expect(normaliseOp('jne 0x11c0')).toBe('jne A');
  });
  it('finds same, changed, renamed, added and removed', () => {
    const old = [f('main', 0x1000, ['push rbp', 'call fcn.00401000', 'call sym.rank', 'pop rbp', 'ret'], ['sym.rank']), f('sym.bonus', 0x1100, body(12, '3')), f('fcn.00401000', 0x1200, body(20, '7')), f('sym.rank', 0x1300, body(15, '9')), f('sym.imp.puts', 0x1400, ['jmp qword [rip+0x2fe2]'])];
    const neu = [f('main', 0x2000, ['push rbp', 'call fcn.00402000', 'call sym.cheat', 'pop rbp', 'ret'], ['sym.cheat']), f('sym.bonus', 0x2100, body(12, '4')), f('fcn.00402000', 0x2200, body(20, '7')), f('sym.cheat', 0x2300, ['xor edi, 0x5a', 'mov eax, edi', 'ret'])];
    const r = compareFunctionSets(old, neu);
    const st = Object.fromEntries(r.pairs.map((p) => [(p.new ?? p.old)!.name, p.status]));
    expect(st).toEqual({ main: 'changed', 'sym.bonus': 'changed', 'fcn.00402000': 'same code, renamed or moved', 'sym.cheat': 'added', 'sym.rank': 'removed' });
    const main = r.pairs.find((p) => p.new?.name === 'main')!;
    expect(main.diff).toMatchObject({ removed: ['call sym.rank'], added: ['call sym.cheat'], callsAdded: ['sym.cheat'], callsRemoved: ['sym.rank'] });
    expect(r.totals).toMatchObject({ old: 4, new: 4, changed: 2, added: 1, removed: 1, renamedOrMoved: 1 });
  });
  it('pairs unnamed functions by similar code', () => {
    const r = compareFunctionSets([f('fcn.00001000', 1, body(30, '1'))], [f('fcn.00009000', 9, body(30, '2'))]);
    expect(r.pairs[0]).toMatchObject({ status: 'changed', matchedBy: 'similar code' });
    expect(similarity(['a', 'b', 'c'], ['x', 'y', 'z'])).toBe(0);
  });
});
