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
import { callTree, featureMatcher, pathInTree, rankFeatureFunctions, reverseGraph, shortestCallPath, allShortestCallPaths, within, type CallGraph } from './callPath';

// start(-1) → main(1) → menu(2) → save(3) → write(4);  main → load(5) → read(6);  loop: save → menu
const g: CallGraph = new Map([[-1, [1]], [1, [2, 5]], [2, [3]], [3, [4, 2]], [5, [6]]]);

describe('call paths', () => {
  it('finds the shortest chain, both ways, and says when there is none', () => {
    expect(shortestCallPath(g, -1, [4]).path).toEqual([-1, 1, 2, 3, 4]);
    expect(shortestCallPath(g, 1, [1]).path).toEqual([1]);
    expect(shortestCallPath(g, 4, [1]).path).toBeNull(); // write calls nothing
    expect(shortestCallPath(reverseGraph(g), 4, [1]).path).toEqual([4, 3, 2, 1]); // callers, back to main
    expect(shortestCallPath(g, -1, [4], { maxDepth: 2 })).toMatchObject({ path: null, cut: true });
    const t = callTree(g, -1); expect([pathInTree(t.prev, 6), pathInTree(t.prev, 99), t.cut]).toEqual([[-1, 1, 5, 6], null, false]);
    expect(callTree(g, -1, 2).cut).toBe(true); // stopped with calls still to follow
    expect(shortestCallPath(new Map([[NaN, [1]]]), NaN, [1]).path).toBeNull(); // no endless walk
    expect(reverseGraph(new Map([[1, [9]], [2, [9]], [3, [9, 9]]])).get(9)).toEqual([1, 2, 3]);
    expect([...within(g, 1, 2).entries()].sort((a, b) => a[0] - b[0])).toEqual([[1, 0], [2, 1], [3, 2], [5, 1], [6, 2]]);
  });
  it('ranks the functions a feature uses and finds the one tying them together', () => {
    const hits = [{ kind: 'string' as const, text: 'Save failed', addr: 100 }, { kind: 'string' as const, text: 'Saved to %s', addr: 101 }, { kind: 'import' as const, text: 'fwrite', addr: 4 }, { kind: 'function name' as const, text: 'save_game', addr: 3 }];
    const uses = [{ hit: 0, from: 31, fn: 3 }, { hit: 1, from: 32, fn: 3 }, { hit: 2, from: 61, fn: 6 }, { hit: 0, from: 900 }];
    const r = rankFeatureFunctions(hits, uses, new Map([[2, [3]], [5, [6]], [7, [3, 6]]]), (a) => `f${a}`);
    expect(r.direct.map((d) => [d.name, d.score])).toEqual([['f3', 3], ['f6', 1]]);
    expect(r.joins).toEqual([{ addr: 7, name: 'f7', calls: ['f3', 'f6'] }]);
    expect(rankFeatureFunctions(hits, uses, new Map([[-1, [3, 6]]]), String).joins).toEqual([]); // the program start is not a function tying them // 2 calls only one of them: not a join
  });
  it('matches every word in any order, or an exact phrase in quotes', () => {
    const m = featureMatcher('save FAILED'); expect([m('Save has failed'), m('failed to save'), m('saved'), m('failed')]).toEqual([true, true, false, false]);
    const p = featureMatcher('"cannot index"'); expect([p('Cannot index %s'), p('Cannot set at NaN index')]).toEqual([true, false]);
    expect(featureMatcher('  ')('x')).toBe(false);
  });
});

describe('every shortest chain', () => {
  // 1 calls 2 and 3; both call 4; 4 calls 5; 1 also reaches 5 the long way through 6, 7, 8.
  const g: CallGraph = new Map([[1, [2, 3, 6]], [2, [4]], [3, [4]], [4, [5]], [6, [7]], [7, [8]], [8, [5]]]);
  it('lists every chain of the smallest length, and only those', () => {
    const r = allShortestCallPaths(g, 1, 5);
    expect(r.total).toBe(2); expect(r.paths).toEqual([[1, 2, 4, 5], [1, 3, 4, 5]]);
  });
  it('limits the list but still counts them all; none when unreachable', () => {
    const wide: CallGraph = new Map([[0, [1, 2, 3]], [1, [4, 5]], [2, [4, 5]], [3, [4, 5]], [4, [9]], [5, [9]]]);
    const r = allShortestCallPaths(wide, 0, 9, { maxPaths: 2 }); expect(r.total).toBe(6); expect(r.paths).toHaveLength(2);
    expect(allShortestCallPaths(g, 5, 1).total).toBe(0);
  });
});
