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
 * Two builds of a native program, function by function: pairs each function of the old build with one of the new
 * (by name, then by identical code, then by similar code), and says which are the same, changed, renamed or moved,
 * removed or added; for each changed one, the instructions and calls that differ. Instructions are compared with
 * addresses masked, so code that only moved still counts as the same.
 */
export interface FnPrint { addr: number; name: string; size: number; blocks: number; ops: string[]; calls: string[] }
export type FnStatus = 'same' | 'same code, renamed or moved' | 'changed' | 'removed' | 'added';
export interface FnPair {
  status: FnStatus; old?: { name: string; addr: number; size: number }; new?: { name: string; addr: number; size: number };
  matchedBy?: 'name' | 'identical code' | 'similar code'; similarity?: number;
  /** changed only in numbers (often source line numbers in error checks that moved when lines were added). */
  numbersOnly?: boolean;
  diff?: { removed: string[]; added: string[]; callsRemoved: string[]; callsAdded: string[]; sizeChange: number; instructionsOld: number; instructionsNew: number };
}

/** An instruction with addresses and large numbers masked; names of imports, strings and named functions kept. */
export function normaliseOp(op: string): string {
  let s = op.toLowerCase().replace(/\s+/g, ' ').trim();
  s = s.replace(/\b(fcn|sub|loc|func|case|switch)\.[0-9a-f]+\b/g, '$1');
  // Automatic names with the address on the end (sub.Test_game_v1_11d3): the address part changes when code moves.
  // Automatic names (sub.<nearby text>_<address>): rizin picks the text itself, so it differs between builds.
  s = s.replace(/\b(sub|fcn|loc)\.[\w.:]*?_[0-9a-f]{3,}\b/g, '$1');
  s = s.replace(/\b(rip|eip|pc)\s*([+-])\s*0x[0-9a-f]+/g, '$1$2A');
  if (/^(call|jmp|j[a-z]{1,3}|b[a-z.]{0,4}|bl[a-z]{0,2}|cb[n]?z|tb[n]?z|loop[a-z]*)\b/.test(s)) s = s.replace(/0x[0-9a-f]+/g, 'A');
  return s.replace(/0x[0-9a-f]{4,}/g, (h) => (parseInt(h, 16) >= 0x1000 ? 'A' : h));
}
const isAuto = (n: string) => /^(fcn|sub|loc|func)[._][0-9a-f]+$/i.test(n) || /^(sub|fcn)\..+_[0-9a-f]{3,}$/i.test(n);
const isImport = (n: string) => /^(sym\.imp\.|loc\.imp\.|imp\.)/.test(n);
/** A short hash of a function's masked instructions (FNV-1a, two halves). */
export function codeHash(ops: string[]): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (const o of ops) { for (let i = 0; i < o.length; i++) { const c = o.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x5bd1e995) >>> 0; } a = Math.imul(a ^ 10, 0x01000193) >>> 0; b = Math.imul(b ^ 10, 0x5bd1e995) >>> 0; }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
/** Similarity of two instruction lists, 0–1 (shared instruction triples). */
export function similarity(x: string[], y: string[]): number {
  if (!x.length && !y.length) return 1;
  const grams = (o: string[]) => { const m = new Map<string, number>(); const k = o.length < 3 ? o.length || 1 : 3; for (let i = 0; i + k <= o.length; i++) { const g = o.slice(i, i + k).join('|'); m.set(g, (m.get(g) ?? 0) + 1); } return m; };
  const A = grams(x), B = grams(y); let inter = 0, total = 0;
  for (const [g, n] of A) { const m = B.get(g) ?? 0; inter += Math.min(n, m); total += Math.max(n, m); }
  for (const [g, m] of B) if (!A.has(g)) total += m;
  const tri = total ? inter / total : 0;
  // Short functions have few triples, so one changed line weighs heavily: also count single instructions in common.
  const ux = new Map<string, number>(); for (const o of x) ux.set(o, (ux.get(o) ?? 0) + 1); let common = 0; for (const o of y) { const n = ux.get(o) ?? 0; if (n) { ux.set(o, n - 1); common++; } }
  const uni = (2 * common) / (x.length + y.length);
  return Math.max(tri, x.length + y.length < 40 ? uni * 0.9 : 0);
}
/** Lines removed and added between two instruction lists (longest common run; plain counts for very long ones). */
export function opDiff(x: string[], y: string[], max = 40): { removed: string[]; added: string[] } {
  if (x.length * y.length > 4_000_000) { const cx = new Map<string, number>(); for (const o of x) cx.set(o, (cx.get(o) ?? 0) + 1); const removed: string[] = [], added: string[] = []; for (const o of y) { const n = cx.get(o) ?? 0; if (n) cx.set(o, n - 1); else added.push(o); } for (const [o, n] of cx) for (let i = 0; i < n; i++) removed.push(o); return { removed: removed.slice(0, max), added: added.slice(0, max) }; }
  const n = x.length, m = y.length; const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const removed: string[] = [], added: string[] = []; let i = 0, j = 0;
  while (i < n && j < m) { if (x[i] === y[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) removed.push(x[i++]); else added.push(y[j++]); }
  while (i < n) removed.push(x[i++]); while (j < m) added.push(y[j++]);
  return { removed: removed.slice(0, max), added: added.slice(0, max) };
}

/** Pair the functions of two builds and describe what changed. */
export function compareFunctionSets(oldFns: FnPrint[], newFns: FnPrint[], o: { minSimilarity?: number } = {}) {
  const minSim = o.minSimilarity ?? 0.5; const notes: string[] = [];
  const prep = (fs: FnPrint[]) => fs.filter((f) => !isImport(f.name)).map((f) => { const ops = f.ops.map(normaliseOp); return { f, ops, hash: codeHash(ops) }; });
  const A = prep(oldFns), B = prep(newFns); const usedA = new Set<number>(), usedB = new Set<number>(); const pairs: FnPair[] = [];
  const brief = (f: FnPrint) => ({ name: f.name, addr: f.addr, size: f.size });
  const pair = (i: number, j: number, by: FnPair['matchedBy']) => {
    usedA.add(i); usedB.add(j); const a = A[i], b = B[j];
    if (a.hash === b.hash) { pairs.push({ status: by === 'name' || a.f.name === b.f.name ? 'same' : 'same code, renamed or moved', old: brief(a.f), new: brief(b.f), matchedBy: by, similarity: 1 }); return; }
    const d = opDiff(a.ops, b.ops); const autoCall = (c: string) => (/^(sub|fcn)\..+_[0-9a-f]{3,}$/i.test(c) || /^(fcn|sub)\.[0-9a-f]+$/i.test(c) ? 'an unnamed function' : c);
    const ca = new Set(a.f.calls.map(autoCall)), cb = new Set(b.f.calls.map(autoCall));
    const noNum = (o: string[]) => o.map((x) => x.replace(/\b0x[0-9a-f]+\b|\b\d+\b/g, 'N')).join('\n');
    const numbersOnly = a.ops.length === b.ops.length && noNum(a.ops) === noNum(b.ops);
    pairs.push({ status: 'changed', ...(numbersOnly ? { numbersOnly: true } : {}), old: brief(a.f), new: brief(b.f), matchedBy: by, similarity: Math.round(similarity(a.ops, b.ops) * 100) / 100,
      diff: { ...d, callsRemoved: [...ca].filter((c) => !cb.has(c)), callsAdded: [...cb].filter((c) => !ca.has(c)), sizeChange: b.f.size - a.f.size, instructionsOld: a.ops.length, instructionsNew: b.ops.length } });
  };
  // 1. Same real name on both sides (automatic names like fcn.00401000 are only addresses, not names).
  const byName = (L: typeof A) => { const m = new Map<string, number[]>(); L.forEach((x, i) => { if (!isAuto(x.f.name)) m.set(x.f.name, [...(m.get(x.f.name) ?? []), i]); }); return m; };
  const nA = byName(A), nB = byName(B);
  for (const [name, is] of nA) { const js = nB.get(name); if (is.length === 1 && js?.length === 1) pair(is[0], js[0], 'name'); }
  // 2. Identical code, found once on each side.
  const byHash = (L: typeof A, used: Set<number>) => { const m = new Map<string, number[]>(); L.forEach((x, i) => { if (!used.has(i) && x.ops.length >= 3) m.set(x.hash, [...(m.get(x.hash) ?? []), i]); }); return m; };
  const hA = byHash(A, usedA), hB = byHash(B, usedB);
  for (const [h, is] of hA) { const js = hB.get(h); if (is.length === 1 && js?.length === 1) pair(is[0], js[0], 'identical code'); }
  // 3. Similar code: best pairs first.
  const restA = A.map((_, i) => i).filter((i) => !usedA.has(i) && A[i].ops.length), restB = B.map((_, j) => j).filter((j) => !usedB.has(j) && B[j].ops.length);
  if (restA.length * restB.length > 6_000_000) notes.push(`${restA.length} old and ${restB.length} new functions were left after matching by name and identical code; too many to compare for similarity, so they are listed as removed and added.`);
  else {
    const cands: { i: number; j: number; s: number }[] = [];
    for (const i of restA) for (const j of restB) { const la = A[i].ops.length, lb = B[j].ops.length; if (Math.min(la, lb) / Math.max(la, lb) < 0.4) continue; const s = similarity(A[i].ops, B[j].ops); if (s >= minSim) cands.push({ i, j, s }); }
    cands.sort((p, q) => q.s - p.s);
    for (const c of cands) if (!usedA.has(c.i) && !usedB.has(c.j)) pair(c.i, c.j, 'similar code');
  }
  A.forEach((x, i) => { if (!usedA.has(i)) pairs.push({ status: 'removed', old: brief(x.f) }); });
  B.forEach((x, j) => { if (!usedB.has(j)) pairs.push({ status: 'added', new: brief(x.f) }); });
  const count = (s: FnStatus) => pairs.filter((p) => p.status === s).length;
  const order: Record<FnStatus, number> = { changed: 0, added: 1, removed: 2, 'same code, renamed or moved': 3, same: 4 };
  pairs.sort((p, q) => order[p.status] - order[q.status] || Number(!!p.numbersOnly) - Number(!!q.numbersOnly) || (q.diff ? q.diff.removed.length + q.diff.added.length : 0) - (p.diff ? p.diff.removed.length + p.diff.added.length : 0));
  const totals = { old: A.length, new: B.length, same: count('same'), renamedOrMoved: count('same code, renamed or moved'), changed: count('changed'), numbersOnly: pairs.filter((p) => p.numbersOnly).length, removed: count('removed'), added: count('added') };
  return { totals, summary: `${totals.changed} changed${totals.numbersOnly ? ` (${totals.numbersOnly} of them only in numbers, often source line numbers that moved)` : ''}, ${totals.added} added, ${totals.removed} removed, ${totals.same + totals.renamedOrMoved} the same (${totals.renamedOrMoved} of them renamed or moved) — ${totals.old} function(s) before, ${totals.new} after.`, pairs, notes };
}
