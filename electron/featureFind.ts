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
 * Feature find and call paths on an open native program (a rizin session and its overview). Shared by the command
 * line / AI tools (agent/engine.ts) and the desktop app's code view (electron/main.ts).
 */
import type { CodeOverview } from '../src/core/code';
import { callTree, featureMatcher, pathInTree, rankFeatureFunctions, reverseGraph, shortestCallPath, allShortestCallPaths, type CallGraph, type FeatureHit, type FeatureUse } from '../src/core/callPath';
import type { CodeSession } from './codeview';

export interface Prog { session: CodeSession; overview: CodeOverview }
const hex = (n: number) => '0x' + n.toString(16);

/** A function, import or address as a short label (lookups built once per program). */
const labelMaps = new WeakMap<CodeOverview, Map<number, string>>();
export function nameAt(e: Prog, a: number): string {
  if (a === -1) return '(program start)';
  let m = labelMaps.get(e.overview);
  if (!m) { m = new Map(); for (const i of e.overview.imports) m.set(i.addr, `${i.name}${i.library ? ` (${i.library})` : ''}`); for (const f of e.overview.functions) m.set(f.addr, f.name); labelMaps.set(e.overview, m); }
  return m.get(a) ?? hex(a);
}
/** Direct-call graph with a made-up node -1 that calls every way in (entry points, main). */
async function graphWithStart(e: Prog) {
  const { calls, entries, exports } = await e.session.callGraph();
  const g: CallGraph = new Map(calls); g.set(-1, entries); return { g, entries, exports: new Set(exports) };
}

/**
 * Feature find: text (a message, a menu word, a file or API name) → the strings, imports and function names that
 * match → the code that uses them → the functions involved, ranked, each with the chain of calls from the program's
 * start that reaches it.
 */
export async function findFeature(e: Prog, query: string, o: { limit?: number } = {}) {
  const match = featureMatcher(query);
  if (!query.trim()) throw new Error('Give the text to look for: a message, a word from a menu, a file or function name.');
  const limit = Math.min(200, Math.max(1, o.limit ?? 40));
  // An import's own name in the import table is not a message: left out of the strings.
  const impNames = new Set(e.overview.imports.map((x) => x.name.replace(/^.*\./, '')));
  const strs = (e.session.allStrings.length ? e.session.allStrings : e.overview.strings).filter((x) => match(x.text) && !impNames.has(x.text)); const imps = e.overview.imports.filter((x) => match(x.name));
  const fns = e.overview.functions.filter((x) => !x.isImport && match(x.name));
  const hits: FeatureHit[] = [...strs.slice(0, 80).map((x) => ({ kind: 'string' as const, text: x.text, addr: x.addr })), ...imps.slice(0, 40).map((x) => ({ kind: 'import' as const, text: x.name, addr: x.addr })), ...fns.slice(0, 80).map((x) => ({ kind: 'function name' as const, text: x.name, addr: x.addr }))];
  const uses: FeatureUse[] = [];
  for (let i = 0; i < hits.length; i++) {
    if (hits[i].kind === 'function name') continue;
    const refs = await e.session.refsTo(hits[i].addr);
    for (const r of refs.slice(0, 300)) { const from = Number(r.from); uses.push({ hit: i, from, fn: e.session.containing(from)?.addr }); }
  }
  const { g, exports } = await graphWithStart(e); const rev = reverseGraph(g);
  const ranked = rankFeatureFunctions(hits, uses, g, (a) => nameAt(e, a));
  // One walk from the program's start serves every function; one walk back from each serves the exported route.
  const tree = callTree(g, -1);
  const routeTo = (a: number) => { const p = pathInTree(tree.prev, a); return p ? p.slice(1).map((x) => nameAt(e, x)) : null; };
  // In a library the ways in are its exported functions: the nearest one that leads here.
  let exportCut = false;
  const fromExport = (a: number) => { if (!exports.size) return null; const r = shortestCallPath(rev, a, exports, { maxDepth: 12 }); if (r.cut) exportCut = true; return r.path ? r.path.reverse().map((x) => nameAt(e, x)) : null; };
  const functions = ranked.direct.slice(0, limit).map((f) => { const fromStart = routeTo(f.addr); return { address: hex(f.addr), name: f.name, uses: f.uses, fromStart, fromExported: fromStart ? null : fromExport(f.addr) }; });
  const notes: string[] = [];
  const unused = hits.filter((h, i) => h.kind !== 'function name' && !uses.some((u) => u.hit === i));
  if (unused.length) notes.push(`${unused.length} matching string(s)/import(s) have no direct reference in the code: they may be reached through a table or a pointer computed at run time (a run with the debugger or Frida shows those).`);
  if (functions.some((f) => !f.fromStart && !f.fromExported)) notes.push(`No chain of direct calls from the program's start was found for some functions: they are probably reached through a pointer (callbacks, virtual methods, a message or event table)${tree.cut || exportCut ? ', or by a chain longer than the search tries (40 calls from the start, 12 from an exported function)' : ''}.`);
  if (strs.length > 80 || imps.length > 40 || fns.length > 80) notes.push(`Many matches (${strs.length} strings, ${imps.length} imports, ${fns.length} function names); only the first were followed. Use more words to narrow it.`);
  const summary = `"${query}": ${strs.length} string(s), ${imps.length} import(s), ${fns.length} function name(s) match; ${ranked.direct.length} function(s) use them${ranked.joins.length ? `, ${ranked.joins.length} function(s) tie two or more of those together` : ''}.`;
  const byHit = (i: number) => [...new Set(uses.filter((u) => u.hit === i).map((u) => (u.fn !== undefined ? nameAt(e, u.fn) : `(outside a function) ${hex(u.from)}`)))];
  const searched = { strings: e.session.allStrings.length || e.overview.strings.length, imports: e.overview.imports.length, functions: e.overview.functions.length };
  return { query, summary, notes, searched,
    strings: hits.flatMap((h, i) => (h.kind === 'string' ? [{ address: hex(h.addr), text: h.text, usedIn: byHit(i) }] : [])),
    imports: hits.flatMap((h, i) => (h.kind === 'import' ? [{ address: hex(h.addr), name: h.text, usedIn: byHit(i) }] : [])),
    functionNames: fns.slice(0, 80).map((f) => ({ address: hex(f.addr), name: f.name })),
    functions, joins: ranked.joins.slice(0, 30).map((j) => ({ address: hex(j.addr), name: j.name, ties: j.calls })) };
}

/** The shortest chain of direct calls from one function to another ("start" = the program's start). */
export async function findCallPath(e: Prog, from: string, to: string, resolve: (w: string) => Promise<{ addr: number; label: string }>, o: { maxDepth?: number; all?: boolean; maxChains?: number } = {}) {
  const { g } = await graphWithStart(e);
  // "start" means the program's start, unless the program has a function by that name.
  const named = e.overview.functions.some((f) => f.name === from.trim() || f.name.endsWith(`.${from.trim()}`));
  const a = /^(start|program start)$/i.test(from.trim()) && !named ? { addr: -1, label: '(program start)' } : await resolve(from);
  const b = await resolve(to);
  const fwd = shortestCallPath(g, a.addr, [b.addr], { maxDepth: o.maxDepth });
  const back = fwd.path || a.addr === -1 ? null : shortestCallPath(g, b.addr, [a.addr], { maxDepth: o.maxDepth });
  const chain = fwd.path?.map((x) => ({ address: x === -1 ? null : hex(x), name: nameAt(e, x) }));
  // The made-up start node is not a call; nor is it a function.
  const nCalls = fwd.path ? fwd.path.filter((x) => x !== -1).length - 1 : null; const reachable = fwd.explored - (a.addr === -1 ? 1 : 0);
  const notes: string[] = ['Only direct calls are followed: calls through a pointer, a table or a virtual method are not seen by reading the code (watch it run with the debugger or Frida for those).'];
  if (fwd.cut) notes.push('The search stopped at its limit before trying every chain.');
  if (!fwd.path && back?.path) notes.push(`There is no chain from ${a.label} to ${b.label}, but there is one the other way: ${b.label} leads to ${a.label} (${back.path.length - 1} call(s)).`);
  const summary = fwd.path ? `${a.label} reaches ${b.label} in ${Math.max(0, nCalls!)} call(s): ${chain!.map((c) => c.name).join(' → ')}` : `No chain of direct calls from ${a.label} to ${b.label} (${reachable} function(s) reachable from ${a.label}${fwd.cut ? ' before the search limit' : ''}).`;
  // Every shortest chain, when asked: functions that more than one chain goes through are the likely bottlenecks.
  const every = o.all && fwd.path ? allShortestCallPaths(g, a.addr, b.addr, { maxDepth: o.maxDepth, maxPaths: Math.min(200, Math.max(1, o.maxChains ?? 20)) }) : null;
  const chains = every ? every.paths.map((p) => p.map((x) => ({ address: x === -1 ? null : hex(x), name: nameAt(e, x) }))) : undefined;
  const through = every && every.paths.length > 1 ? (() => { const m = new Map<number, number>(); for (const p of every.paths) for (const x of p.slice(1, -1)) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m].filter(([, k]) => k === every.paths.length).map(([x]) => nameAt(e, x)); })() : undefined;
  if (every && every.total > every.paths.length) notes.push(`${every.total.toLocaleString()} shortest chains in all; ${every.paths.length} listed.`);
  return { from: a.label, to: b.label, found: !!fwd.path, ...(every ? { shortestChains: every.total, chains, everyChainGoesThrough: through ?? [] } : {}), calls: nCalls === null ? null : Math.max(0, nCalls), chain: chain ?? [], reverse: back?.path ? back.path.map((x) => nameAt(e, x)) : null, searched: reachable, searchCut: fwd.cut, summary, notes };
}


export type FeatureReport = Awaited<ReturnType<typeof findFeature>>;
export type CallPathReport = Awaited<ReturnType<typeof findCallPath>>;
