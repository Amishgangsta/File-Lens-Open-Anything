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
 * Put a program's code changes next to what changed when it ran: each difference between two recorded runs (output,
 * programs started, network, files) is matched to the change in the program that explains it (a new or removed
 * message, address, file name or command), and the code changes the runs never showed are listed as not exercised.
 */
import { basename } from 'node:path';

export interface StaticChange { added: string[]; removed: string[]; sources: Record<string, { added: number; removed: number }> }
export interface RuntimeDiff { output: { op: string; text: string }[]; programs: { onlyA: string[]; onlyB: string[] }; network: { onlyA: string[]; onlyB: string[] }; files: { onlyA: string[]; onlyB: string[] }; filesRead: { onlyA: string[]; onlyB: string[] }; differences: string[]; transcriptB: string; transcriptA: string }

/** Printable text in a file (ASCII and UTF-16LE), at least `min` characters, at most `max` strings. */
export function textsIn(b: Buffer, min = 6, max = 300_000): Set<string> {
  const out = new Set<string>(); let cur = '';
  const push = () => { const t = cur.trim(); if (t.length >= min) out.add(t.length > 300 ? t.slice(0, 300) : t); cur = ''; };
  for (let i = 0; i < b.length && out.size < max; i++) { const c = b[i]; if (c >= 0x20 && c < 0x7f || c === 9) cur += String.fromCharCode(c); else push(); } push();
  for (const start of [0, 1]) { for (let i = start; i + 1 < b.length && out.size < max; i += 2) { const c = b[i]; if (b[i + 1] === 0 && (c >= 0x20 && c < 0x7f)) cur += String.fromCharCode(c); else push(); } push(); }
  return out;
}

/** Text worth matching: not just numbers, hex, symbols or a compiler's mangled names. */
const meaningful = (t: string) => t.length >= 5 && /[A-Za-z]{3}/.test(t) && !/^[0-9a-f]{16,}$/i.test(t) && !/^_Z|^\?\?|^\.[a-z]+$/.test(t) && !/^[A-Z_]{3,}[0-9]*$/.test(t) || /^(https?|wss?):\/\//.test(t);
const looksBehaviour = (t: string) => /^(https?|wss?):\/\/|^\/[\w.-]+\/|^[A-Z]:\\|\.(json|txt|log|cfg|ini|db|sqlite|xml|dat|sav|exe|dll|so)\b|\s\w+\s\w+/.test(t) && t.length <= 200;
/** The pieces of a static string that would show at run time: the whole text, a host, a file name, a format string's fixed parts. */
function needles(t: string): string[] {
  const out = new Set<string>([t]);
  const host = /^(?:https?|wss?):\/\/([^/:?#]+)/.exec(t)?.[1]; if (host) out.add(host);
  if (/[/\\]/.test(t)) { const b = basename(t.replace(/\\/g, '/')); if (b.length >= 5) out.add(b); }
  if (/%[-+ #0]*\d*(?:\.\d+)?[sdifuxXlcp]|\{\d*\}/.test(t)) for (const part of t.split(/%[-+ #0]*\d*(?:\.\d+)?l*[sdifuxXcp]|\{\d*\}/)) if (part.trim().length >= 6) out.add(part.trim());
  return [...out];
}

export function correlate(st: StaticChange, rt: RuntimeDiff, o: { limit?: number } = {}) {
  const limit = Math.min(500, Math.max(10, o.limit ?? 100));
  const added = st.added.filter(meaningful), removed = st.removed.filter(meaningful);
  const index = (list: string[]) => list.flatMap((t) => needles(t).map((n) => ({ n, t }))).sort((a, b) => b.n.length - a.n.length);
  const addIdx = index(added), remIdx = index(removed);
  type Item = { kind: string; change: 'new in B' | 'gone in B'; what: string };
  const items: Item[] = [
    ...rt.output.filter((d) => d.op !== ' ' && d.text.trim()).map((d) => ({ kind: 'output', change: d.op === '+' ? 'new in B' as const : 'gone in B' as const, what: d.text.trim() })),
    ...rt.programs.onlyB.map((w) => ({ kind: 'program started', change: 'new in B' as const, what: w })), ...rt.programs.onlyA.map((w) => ({ kind: 'program started', change: 'gone in B' as const, what: w })),
    ...rt.network.onlyB.map((w) => ({ kind: 'network', change: 'new in B' as const, what: w })), ...rt.network.onlyA.map((w) => ({ kind: 'network', change: 'gone in B' as const, what: w })),
    ...rt.files.onlyB.map((w) => ({ kind: 'file', change: 'new in B' as const, what: w })), ...rt.files.onlyA.map((w) => ({ kind: 'file', change: 'gone in B' as const, what: w })),
    ...rt.filesRead.onlyB.map((w) => ({ kind: 'file read', change: 'new in B' as const, what: w })), ...rt.filesRead.onlyA.map((w) => ({ kind: 'file read', change: 'gone in B' as const, what: w })),
  ];
  const explained: (Item & { because: string; codeChange: string })[] = [], unexplained: Item[] = [];
  for (const it of items) {
    // A new behaviour is explained by text added to the program; a lost one by text removed (or, failing that, the other way round).
    const [first, second] = it.change === 'new in B' ? [addIdx, remIdx] : [remIdx, addIdx];
    const hit = first.find((x) => it.what.includes(x.n)) ?? second.find((x) => it.what.includes(x.n) && x.n.length >= 8);
    if (hit) explained.push({ ...it, because: hit.n, codeChange: `${first.includes(hit) ? (it.change === 'new in B' ? 'added' : 'removed') : (it.change === 'new in B' ? 'removed' : 'added')}: "${hit.t.length > 120 ? `${hit.t.slice(0, 120)}…` : hit.t}"` });
    else unexplained.push(it);
  }
  // Code changes that look like behaviour (addresses, files, messages) but never appear in run B.
  const seenB = `${rt.transcriptB}\n${items.filter((i) => i.change === 'new in B').map((i) => i.what).join('\n')}`;
  const used = new Set(explained.map((e) => e.because));
  const notExercised = added.filter(looksBehaviour).filter((t) => !needles(t).some((n) => used.has(n) || seenB.includes(n))).slice(0, limit);
  const summary = items.length
    ? `${items.length} run difference(s): ${explained.length} explained by a code change, ${unexplained.length} not (input, data, timing or code not seen as text). ${notExercised.length} code change(s) that look like behaviour did not show in run B.`
    : `The two runs did the same things; ${notExercised.length} code change(s) that look like behaviour were not exercised by them.`;
  return { summary, static: { added: st.added.length, removed: st.removed.length, meaningfulAdded: added.length, meaningfulRemoved: removed.length, sources: st.sources }, runDifferences: rt.differences,
    explained: explained.slice(0, limit), unexplained: unexplained.slice(0, limit), notExercised,
    notes: ['Matched by text: a message, address, file name or command that changed in the program and appears in what the run did. Network targets recorded as IP addresses only match if the program holds the address itself.', 'Changes in logic with no text of their own (a different number, a new branch) are not matched; compare functions (filelens_compare_functions) for those.'] };
}
