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
/**
 * Call paths and features in a native program. A call graph (which function calls which, by direct calls the
 * disassembly shows), the shortest chain of calls from one function to another, and "feature find": from a piece of
 * text (a message, a menu word, a file name, an API name) to the strings, imports and functions that match, the code
 * that uses them, and the chain of calls that leads there from the program's start.
 */

/** Direct calls: function address → addresses it calls. Calls through pointers or tables are not in it. */
export type CallGraph = Map<number, number[]>;

export function reverseGraph(g: CallGraph): CallGraph {
  const r = new Map<number, Set<number>>();
  for (const [from, tos] of g) for (const to of tos) { const l = r.get(to); if (l) l.add(from); else r.set(to, new Set([from])); }
  return new Map([...r].map(([k, v]) => [k, [...v]]));
}

/** One breadth-first walk from `start`: each reached function's caller on a shortest chain. */
export function callTree(g: CallGraph, start: number, maxDepth = 40, maxNodes = 500_000): { prev: Map<number, number>; cut: boolean } {
  const prev = new Map<number, number>([[start, start]]); let frontier = [start], cut = false;
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next: number[] = [];
    for (const f of frontier) for (const t of g.get(f) ?? []) { if (prev.has(t)) continue; prev.set(t, f); next.push(t); if (prev.size >= maxNodes) return { prev, cut: true }; }
    frontier = next;
  }
  if (frontier.some((f) => (g.get(f) ?? []).some((t) => !prev.has(t)))) cut = true;
  return { prev, cut };
}
/** The chain from the tree's start to `goal`, or null. */
export function pathInTree(prev: Map<number, number>, goal: number): number[] | null {
  if (!prev.has(goal)) return null; const path = [goal]; let c = goal;
  for (let i = 0; i <= prev.size; i++) { const p = prev.get(c)!; if (p === c) return path.reverse(); path.push(p); c = p; }
  return null;
}

/**
 * Shortest chain of direct calls from `start` to any of `goals` (breadth first, so the fewest calls). `forward`
 * follows calls (start calls … calls goal); backward follows callers (goal is called … by start's callers). Returns
 * the chain including both ends, or null; `explored` says how many functions were reached, `cut` if the limit stopped it.
 */
export function shortestCallPath(g: CallGraph, start: number, goals: Set<number> | number[], o: { maxDepth?: number; maxNodes?: number } = {}): { path: number[] | null; explored: number; cut: boolean } {
  const goal = goals instanceof Set ? goals : new Set(goals);
  const maxDepth = o.maxDepth ?? 40, maxNodes = o.maxNodes ?? 500_000;
  if (!Number.isFinite(start)) return { path: null, explored: 0, cut: false };
  if (goal.has(start)) return { path: [start], explored: 1, cut: false };
  const prev = new Map<number, number>([[start, start]]); let frontier = [start], depth = 0, cut = false;
  while (frontier.length && depth < maxDepth) {
    const next: number[] = []; depth++;
    for (const f of frontier) for (const t of g.get(f) ?? []) {
      if (prev.has(t)) continue; prev.set(t, f);
      if (goal.has(t)) return { path: pathInTree(prev, t), explored: prev.size, cut: false };
      if (prev.size >= maxNodes) { cut = true; break; }
      next.push(t);
    }
    if (cut) break; frontier = next;
  }
  if (frontier.length && depth >= maxDepth) cut = true;
  return { path: null, explored: prev.size, cut };
}

/**
 * Every shortest chain of direct calls from `start` to `goal` (all chains of the same, smallest number of calls).
 * `total` counts them all (it can be huge); `paths` holds at most `maxPaths`.
 */
export function allShortestCallPaths(g: CallGraph, start: number, goal: number, o: { maxDepth?: number; maxNodes?: number; maxPaths?: number } = {}): { paths: number[][]; total: number; explored: number; cut: boolean } {
  const maxDepth = o.maxDepth ?? 40, maxNodes = o.maxNodes ?? 500_000, maxPaths = o.maxPaths ?? 20;
  if (!Number.isFinite(start)) return { paths: [], total: 0, explored: 0, cut: false };
  if (start === goal) return { paths: [[start]], total: 1, explored: 1, cut: false };
  // Breadth-first by whole levels, keeping every parent one level closer to the start.
  const dist = new Map<number, number>([[start, 0]]); const parents = new Map<number, number[]>(); let frontier = [start], depth = 0, cut = false, found = false;
  while (frontier.length && depth < maxDepth && !found) {
    depth++; const next: number[] = [];
    for (const f of frontier) for (const t of g.get(f) ?? []) {
      const d = dist.get(t);
      if (d === undefined) { dist.set(t, depth); parents.set(t, [f]); next.push(t); if (t === goal) found = true; if (dist.size >= maxNodes) cut = true; }
      else if (d === depth && !parents.get(t)!.includes(f)) parents.get(t)!.push(f);
    }
    if (cut) break; frontier = next;
  }
  if (!found) return { paths: [], total: 0, explored: dist.size, cut: cut || (frontier.length > 0 && depth >= maxDepth) };
  // Count every chain (number of ways to reach each node), then list the first maxPaths.
  const ways = new Map<number, number>([[start, 1]]);
  const count = (n: number): number => { const w = ways.get(n); if (w !== undefined) return w; const v = Math.min(Number.MAX_SAFE_INTEGER, (parents.get(n) ?? []).reduce((a, p) => a + count(p), 0)); ways.set(n, v); return v; };
  const total = count(goal); const paths: number[][] = [];
  const walk = (n: number, tail: number[]) => { if (paths.length >= maxPaths) return; if (n === start) { paths.push([start, ...tail]); return; } for (const p of parents.get(n) ?? []) walk(p, [n, ...tail]); };
  walk(goal, []);
  return { paths, total, explored: dist.size, cut: false };
}

/** Every function within `depth` calls of `start` (callees with g, callers with reverseGraph(g)), with its distance. */
export function within(g: CallGraph, start: number, depth: number, maxNodes = 5000): Map<number, number> {
  const dist = new Map<number, number>([[start, 0]]); let frontier = [start];
  for (let d = 1; d <= depth && frontier.length; d++) {
    const next: number[] = [];
    for (const f of frontier) for (const t of g.get(f) ?? []) { if (dist.has(t)) continue; dist.set(t, d); next.push(t); if (dist.size >= maxNodes) return dist; }
    frontier = next;
  }
  return dist;
}

export interface FeatureHit { kind: 'string' | 'import' | 'function name'; text: string; addr: number }
export interface FeatureUse { hit: number; from: number; fn?: number }
/**
 * Rank the functions a feature touches: a function that uses a matching string or import, or whose name matches, is
 * "direct"; the more different hits it uses, the higher. Functions that call two or more direct ones are "joins"
 * (often the feature's own code: the place that ties its parts together).
 */
export function rankFeatureFunctions(hits: FeatureHit[], uses: FeatureUse[], g: CallGraph, nameOf: (a: number) => string) {
  const direct = new Map<number, Set<number>>();
  for (const u of uses) if (u.fn !== undefined) { const s = direct.get(u.fn) ?? new Set<number>(); s.add(u.hit); direct.set(u.fn, s); }
  hits.forEach((h, i) => { if (h.kind === 'function name') { const s = direct.get(h.addr) ?? new Set<number>(); s.add(i); direct.set(h.addr, s); } });
  const rev = reverseGraph(g); const joins = new Map<number, number[]>();
  for (const fn of direct.keys()) for (const caller of rev.get(fn) ?? []) { if (caller < 0 || direct.has(caller)) continue; /* -1 is the made-up program start, not a function */ const l = joins.get(caller) ?? []; if (!l.includes(fn)) l.push(fn); joins.set(caller, l); }
  const ranked = [...direct.entries()].map(([fn, hs]) => ({ addr: fn, name: nameOf(fn), uses: [...hs].map((i) => `${hits[i].kind} "${hits[i].text.slice(0, 80)}"`), score: hs.size }))
    .sort((a, b) => b.score - a.score || a.addr - b.addr);
  const joined = [...joins.entries()].filter(([, l]) => l.length >= 2).map(([fn, l]) => ({ addr: fn, name: nameOf(fn), calls: l.map(nameOf) })).sort((a, b) => b.calls.length - a.calls.length || a.addr - b.addr);
  return { direct: ranked, joins: joined };
}

/** Case-insensitive match of a feature's text; several words must all appear (in any order); "in quotes" = that exact phrase. */
export function featureMatcher(query: string): (s: string) => boolean {
  const words: string[] = []; const q = query.toLowerCase().replace(/"([^"]+)"/g, (_m, ph: string) => { words.push(ph); return ' '; });
  words.push(...q.split(/\s+/).filter(Boolean));
  if (!words.length) return () => false;
  return (s: string) => { const t = s.toLowerCase(); return words.every((w) => t.includes(w)); };
}
