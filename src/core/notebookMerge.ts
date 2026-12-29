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
 * The window, the command line and AI tools write to the same notebook. When two of them changed it since they last read it, this puts
 * both sets of changes together, so that nothing anyone wrote is lost:
 * - An entry that only one side added, changed or removed: that side counts.
 * - Removed on one side, changed on the other: it stays, with the change.
 * - The same text changed on both sides: both changes go in. Where they touch each other, both texts are kept whole.
 * - One side started the notebook over: it stays that way. What the other side wrote since then goes into the new one.
 */
import { isEmpty, logged, type JournalEntry, type Notebook } from './notebook';

/** The same contents. The order of the fields doesn't matter, and a field that is missing is the same as an undefined one. */
export function sameContents(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => sameContents(x[k], y[k]));
}

/** What changed between two texts: the part of `base` from `from` to `to` became `text`. */
function change(base: string, now: string) {
  let from = 0; while (from < base.length && from < now.length && base[from] === now[from]) from++;
  let end = 0; while (end < base.length - from && end < now.length - from && base[base.length - 1 - end] === now[now.length - 1 - end]) end++;
  return { from, to: base.length - end, text: now.slice(from, now.length - end) };
}

/** Both sides started from `base`. */
export function mergeText(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  if (!mine.trim() || !theirs.trim()) return mine.trim() ? mine : theirs; // changed counts more than taken away
  const a = change(base, mine), b = change(base, theirs);
  const [first, then] = a.from < b.from ? [a, b] : [b, a];
  if (first.to < then.from) return base.slice(0, first.from) + first.text + base.slice(first.to, then.from) + then.text + base.slice(then.to);
  return theirs.includes(mine) ? theirs : mine.includes(theirs) ? mine : `${theirs}\n\n${mine}`;
}

/** Lists of ids: what either side added is in, what either side took out is out. */
function mergeIds(base: unknown[], mine: unknown[], theirs: unknown[]): unknown[] {
  return [...new Set([...theirs.filter((x) => mine.includes(x) || !base.includes(x)), ...mine.filter((x) => theirs.includes(x) || !base.includes(x))])];
}

const WEIGHT: Record<string, number> = { open: 0, testing: 0, dropped: 1, answered: 2, confirmed: 2, refuted: 2 };
function mergeField(name: string, base: unknown, mine: unknown, theirs: unknown): unknown {
  if (sameContents(mine, theirs) || sameContents(mine, base)) return theirs;
  if (sameContents(theirs, base)) return mine;
  if (name === 'status') return (WEIGHT[String(theirs)] ?? 0) > (WEIGHT[String(mine)] ?? 0) ? theirs : mine; // an answer counts more than dropping it
  if (name === 'at' || name === 'updated') return String(mine) > String(theirs) ? mine : theirs;
  if (Array.isArray(mine) || Array.isArray(theirs)) return mergeIds((base ?? []) as unknown[], (mine ?? []) as unknown[], (theirs ?? []) as unknown[]);
  if (typeof mine === 'string' || typeof theirs === 'string') return mergeText(String(base ?? ''), String(mine ?? ''), String(theirs ?? '')) || undefined;
  return mine;
}
function mergeFields<T extends object>(base: T | undefined, mine: T, theirs: T): T {
  const b = (base ?? {}) as Record<string, unknown>, m = mine as Record<string, unknown>, t = theirs as Record<string, unknown>;
  return Object.fromEntries([...new Set([...Object.keys(t), ...Object.keys(m)])].map((k) => [k, mergeField(k, b[k], m[k], t[k])])) as T;
}

function mergeEntries<T extends { id: string }>(base: T[] = [], mine: T[] = [], theirs: T[] = []): T[] {
  const old = new Map(base.map((x) => [x.id, x])), here = new Map(mine.map((x) => [x.id, x])), there = new Set(theirs.map((x) => x.id));
  // An entry the other side doesn't have: it took it out, unless the entry is new or was changed on this side.
  const stays = (x: T) => !old.has(x.id) || !sameContents(old.get(x.id), x);
  return [
    ...theirs.flatMap((x) => { const own = here.get(x.id); return own ? [mergeFields(old.get(x.id), own, x)] : stays(x) ? [x] : []; }),
    ...mine.filter((x) => !there.has(x.id) && stays(x)),
  ];
}

function mergeJournals(base: JournalEntry[] = [], mine: JournalEntry[] = [], theirs: JournalEntry[] = []): JournalEntry[] {
  const line = (j: JournalEntry) => `${j.at} ${j.what}`; const known = new Set([...base, ...theirs].map(line));
  return [...theirs, ...mine.filter((j) => !known.has(line(j)))].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(-500);
}

/** What `mine` has as new since `base` goes into a notebook that was started over meanwhile. Changes to what was in the old one don't fit there any more: they are in its journal. */
function intoTheNewOne(base: Notebook, mine: Notebook, theirs: Notebook): Notebook {
  const late: string[] = [];
  const add = <T extends { id: string }>(name: string, old: T[] = [], now: T[] = [], there: T[] = []): T[] => {
    const known = new Map(old.map((x) => [x.id, x])), have = new Set(there.map((x) => x.id));
    for (const x of now) { const o = known.get(x.id) as Record<string, unknown> | undefined; if (o && !sameContents(o, x)) late.push(`${name} "${String(o.text ?? o.claim)}": ${Object.entries(x).filter(([k, v]) => v !== undefined && !sameContents(v, o[k]) && k !== 'updated').map(([k, v]) => `${k} ${String(v)}`).join(', ')}`); }
    return [...there, ...now.filter((x) => !known.has(x.id) && !have.has(x.id))];
  };
  const text = (name: string, old: string, now: string, there: string) => { if (old.trim() && now !== old) { if (now.trim()) late.push(`${name}: ${now}`); return there; } return mergeText(old.trim() ? now : old, now, there); };
  const handoff = text('handoff', base.handoff?.text ?? '', mine.handoff?.text ?? '', theirs.handoff?.text ?? '');
  const n: Notebook = {
    ...theirs, brief: text('brief', base.brief, mine.brief, theirs.brief), handoff: handoff === (theirs.handoff?.text ?? '') ? theirs.handoff : { text: handoff, at: mine.handoff!.at },
    findings: add('finding', base.findings, mine.findings, theirs.findings), questions: add('question', base.questions, mine.questions, theirs.questions), ideas: add('idea', base.ideas, mine.ideas, theirs.ideas), plan: add('step', base.plan, mine.plan, theirs.plan),
    journal: mergeJournals(base.journal, mine.journal, theirs.journal),
  };
  return late.reduce((x, what) => logged(x, `written to the old notebook just when it was started over: ${what}`), n);
}

/** `mine` and `theirs` both come from `base`. Returns `theirs` itself when there is nothing in `mine` to add. */
export function mergeNotebooks(base: Notebook, mine: Notebook, theirs: Notebook): Notebook {
  if (sameContents(mine, base) || sameContents(mine, theirs)) return theirs;
  if (sameContents(theirs, base)) return mine;
  if (base.generation !== theirs.generation && !isEmpty(base)) return intoTheNewOne(base, mine, theirs);
  return {
    ...theirs,
    brief: mergeText(base.brief, mine.brief, theirs.brief),
    findings: mergeEntries(base.findings, mine.findings, theirs.findings),
    questions: mergeEntries(base.questions, mine.questions, theirs.questions),
    ideas: mergeEntries(base.ideas, mine.ideas, theirs.ideas),
    plan: mergeEntries(base.plan, mine.plan, theirs.plan),
    handoff: mine.handoff && theirs.handoff ? mergeFields(base.handoff, mine.handoff, theirs.handoff) : (mergeField('handoff', base.handoff, mine.handoff, theirs.handoff) as Notebook['handoff']),
    journal: mergeJournals(base.journal, mine.journal, theirs.journal),
    target: mine.target ?? theirs.target,
  };
}
