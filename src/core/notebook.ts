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
 * The investigation notebook: what the person is trying to find out, what they found (each
 * finding linked to evidence ids) and what is still open. Saved per target, and exported as
 * a Markdown report.
 */
import { reportWords } from '../locales/reports';
import type { Language } from '../locales/language';
import type { Evidence, TargetRef } from './evidence';
import { FILE_LENS_VERSION, fnv1a64 } from './evidence';

export type Finding = { id: string; text: string; evidenceIds: string[]; at: string };
/** An open question: what would settle it, and once answered, the answer and the evidence behind it. */
export type Question = { id: string; text: string; status: 'open' | 'answered' | 'dropped'; answer?: string; at: string; settle?: string; evidenceIds?: string[] };
/** An idea being tested: the claim, the prediction that would confirm or refute it, evidence for and against. */
export type Idea = { id: string; claim: string; prediction?: string; status: 'testing' | 'confirmed' | 'refuted' | 'dropped'; support: string[]; against: string[]; note?: string; at: string; updated: string };
export type PlanStep = { id: string; text: string; done: boolean; at: string };
export type JournalEntry = { at: string; what: string };

export type Notebook = {
  version: 1;
  targetKey: string;
  brief: string;
  findings: Finding[];
  questions: Question[];
  ideas?: Idea[];
  plan?: PlanStep[];
  /** Where we are, what's next, traps to avoid: rewritten at the end of a session so the next one picks up. */
  handoff?: { text: string; at: string };
  /** Every change, newest last (at most 500). */
  journal?: JournalEntry[];
  /** Name and path of what it is about (for lists). */
  target?: { name: string; path?: string; kind: string };
  /** Another one whenever the notebook is started over, so that a window that still has the old one can tell. */
  generation?: string;
};

export const emptyNotebook = (targetKey: string): Notebook => ({ version: 1, targetKey, brief: '', findings: [], questions: [], ideas: [], plan: [], journal: [] });
/** Nothing was written in it yet. */
export const isEmpty = (n: Notebook) => !n.brief && !n.findings.length && !n.questions.length && !n.ideas?.length && !n.plan?.length && !n.handoff?.text;
/** Add a line to the journal (kept to the newest 500). */
export const logged = (n: Notebook, what: string, at = new Date()): Notebook => ({ ...n, journal: [...(n.journal ?? []), { at: at.toISOString(), what }].slice(-500) });

/**
 * Goes on with an earlier notebook: all that is in it, its history too, under the key of a new one that is still empty. The earlier one is not changed.
 * (A website is known by its first page as it was read. Once that page changes, the next look at the same address starts a new notebook.)
 */
export function goOnFrom(earlier: Notebook, now: Notebook, target: NonNullable<Notebook['target']>): Notebook {
  if (!isEmpty(now)) throw new Error('This notebook has something in it already, so nothing was taken over.');
  return logged({ ...earlier, targetKey: now.targetKey, generation: now.generation, target }, `went on from the earlier notebook ${earlier.targetKey.split('.').pop()!.slice(0, 12)}, which is kept`);
}

const newId = (prefix: string, text: string) => `${prefix}_${fnv1a64(text + Date.now() + Math.random()).slice(0, 8)}`;

/** The notebook that comes after one that was started over; `kept` is where the old one is. */
export const startOver = (targetKey: string, target: Notebook['target'], kept?: string): Notebook =>
  logged({ ...emptyNotebook(targetKey), target, generation: newId('gen', targetKey) }, `notebook started over${kept ? ` (the old one: ${kept})` : ''}`);

export function addFinding(n: Notebook, text: string, evidenceIds: string[], at = new Date()): Notebook {
  const clean = text.trim();
  if (!clean) return n;
  return { ...n, findings: [...n.findings, { id: newId('fnd', clean), text: clean, evidenceIds: [...new Set(evidenceIds)], at: at.toISOString() }] };
}

export const removeFinding = (n: Notebook, id: string): Notebook => ({ ...n, findings: n.findings.filter((f) => f.id !== id) });

export function addQuestion(n: Notebook, text: string, at = new Date()): Notebook {
  const clean = text.trim();
  if (!clean) return n;
  return { ...n, questions: [...n.questions, { id: newId('q', clean), text: clean, status: 'open', at: at.toISOString() }] };
}

export function answerQuestion(n: Notebook, id: string, answer: string): Notebook {
  return { ...n, questions: n.questions.map((q) => (q.id === id ? { ...q, status: answer.trim() ? 'answered' : 'open', answer: answer.trim() || undefined } : q)) };
}

/** What was there before stays in the journal, unless the new text still holds it. */
const before = (old: string | undefined, now: string | undefined) => (old?.trim() && !now?.includes(old.trim()) ? `; before that: ${old.trim()}` : '');
/** Two texts for the same thing, from different sides: both are kept, unless one holds the other. */
const both = (old: string | undefined, now: string) => (!old || now.includes(old) ? now : old.includes(now) ? old : `${old}\n\n${now}`);

/** The brief while it is being typed. */
export const setBrief = (n: Notebook, brief: string): Notebook => ({ ...n, brief });
/** The brief or handoff was typed: the text from before stays in the journal, unless the new one still holds it. */
export const typed = (n: Notebook, what: 'brief' | 'handoff', old: string, at = new Date()): Notebook => logged(n, `${what} written${before(old, what === 'brief' ? n.brief : n.handoff?.text)}`, at);
/** A new brief in place of the old one. */
export const writeBrief = (n: Notebook, brief: string, at = new Date()): Notebook => logged(setBrief(n, brief), `brief written${before(n.brief, brief)}`, at);

/** A question with what would settle it. */
export function addQuestionFull(n: Notebook, text: string, settle?: string, at = new Date()): Notebook {
  const clean = text.trim(); if (!clean) return n;
  return logged({ ...n, questions: [...n.questions, { id: newId('q', clean), text: clean, status: 'open', at: at.toISOString(), settle: settle?.trim() || undefined }] }, `question: ${clean}`, at);
}
/**
 * Change a question: its text, what would settle it, answer it (with evidence), drop it or open it again. Somebody else may have answered it
 * meanwhile: that answer stays beside a new one and isn't dropped, unless `replace` says so.
 */
export function editQuestion(n: Notebook, id: string, ch: { text?: string; settle?: string; answer?: string; evidenceIds?: string[]; status?: Question['status']; replace?: boolean }, at = new Date()): Notebook {
  const q = n.questions.find((x) => x.id === id); if (!q) throw new Error(`No question ${id}.`);
  const said = ch.answer?.trim();
  if (q.answer && !ch.replace && (said === '' || (ch.status && ch.status !== 'answered'))) throw new Error(`This question has an answer: ${q.answer}. Say "replace" to take it away.`);
  const answer = said === undefined ? q.answer : !said ? undefined : ch.replace ? said : both(q.answer, said);
  const status = ch.status ?? (ch.answer !== undefined ? (answer ? 'answered' : 'open') : q.status);
  const nq: Question = { ...q, text: ch.text?.trim() || q.text, settle: ch.settle !== undefined ? ch.settle.trim() || undefined : q.settle, answer, status, evidenceIds: ch.evidenceIds ? [...new Set([...(q.evidenceIds ?? []), ...ch.evidenceIds])] : q.evidenceIds };
  return logged({ ...n, questions: n.questions.map((x) => (x.id === id ? nq : x)) }, `question ${id} ${status}${answer ? `: ${answer}` : ''}${before(q.answer, answer)}${before(q.text, nq.text)}${before(q.settle, nq.settle)}`, at);
}
/** An idea to test: the claim and, ideally, the prediction that would confirm or refute it. */
export function addIdea(n: Notebook, claim: string, o: { prediction?: string; support?: string[]; against?: string[] } = {}, at = new Date()): Notebook {
  const clean = claim.trim(); if (!clean) return n; const t = at.toISOString();
  return logged({ ...n, ideas: [...(n.ideas ?? []), { id: newId('idea', clean), claim: clean, prediction: o.prediction?.trim() || undefined, status: 'testing', support: [...new Set(o.support ?? [])], against: [...new Set(o.against ?? [])], at: t, updated: t }] }, `idea: ${clean}`, at);
}
/**
 * Update an idea: add evidence for or against, settle it (confirmed / refuted / dropped) or reopen it. What somebody else found out
 * meanwhile stays: a note beside the new one, and a settled idea isn't dropped or reopened, unless `replace` says so.
 */
export function updateIdea(n: Notebook, id: string, ch: { status?: Idea['status']; support?: string[]; against?: string[]; note?: string; prediction?: string; claim?: string; replace?: boolean }, at = new Date()): Notebook {
  const i = (n.ideas ?? []).find((x) => x.id === id); if (!i) throw new Error(`No idea ${id}.`);
  if ((i.status === 'confirmed' || i.status === 'refuted') && (ch.status === 'dropped' || ch.status === 'testing') && !ch.replace) throw new Error(`This idea is ${i.status}${i.note ? `: ${i.note}` : ''}. Say "replace" to change that.`);
  const note = ch.note === undefined ? i.note : ch.replace ? ch.note.trim() || undefined : ch.note.trim() ? both(i.note, ch.note.trim()) : i.note;
  if (ch.status === 'confirmed' && !(ch.support?.length || i.support.length)) throw new Error('Confirmed needs evidence for it: give the evidence ids that support it.');
  if (ch.status === 'refuted' && !(ch.against?.length || i.against.length)) throw new Error('Refuted needs evidence against it: give the evidence ids that contradict it.');
  const ni: Idea = { ...i, claim: ch.claim?.trim() || i.claim, prediction: ch.prediction !== undefined ? ch.prediction.trim() || undefined : i.prediction, status: ch.status ?? i.status, support: [...new Set([...i.support, ...(ch.support ?? [])])], against: [...new Set([...i.against, ...(ch.against ?? [])])], note, updated: at.toISOString() };
  return logged({ ...n, ideas: (n.ideas ?? []).map((x) => (x.id === id ? ni : x)) }, `idea ${id} ${ni.status}${ch.note ? `: ${ch.note}` : ''}${before(i.note, note)}${before(i.claim, ni.claim)}${before(i.prediction, ni.prediction)}`, at);
}
/** Replace the plan (a step that was in it already stays as it is, ticked or not), or tick / add / remove steps. */
export function updatePlan(n: Notebook, ch: { steps?: string[]; add?: string[]; done?: string[]; undone?: string[]; remove?: string[] }, at = new Date()): Notebook {
  const t = at.toISOString(), old = n.plan ?? []; let plan = ch.steps ? ch.steps.filter((x) => x.trim()).map((x) => old.find((p) => p.text.toLowerCase() === x.trim().toLowerCase()) ?? { id: newId('step', x), text: x.trim(), done: false, at: t }) : [...old];
  plan = [...plan, ...(ch.add ?? []).filter((x) => x.trim()).map((x) => ({ id: newId('step', x), text: x.trim(), done: false, at: t }))];
  const has = (l: string[] | undefined, p: PlanStep) => !!l?.some((x) => x === p.id || x.trim().toLowerCase() === p.text.toLowerCase());
  plan = plan.filter((p) => !has(ch.remove, p)).map((p) => (has(ch.done, p) ? { ...p, done: true } : has(ch.undone, p) ? { ...p, done: false } : p));
  const gone = old.filter((p) => !plan.some((x) => x.id === p.id)).map((p) => `${p.text}${p.done ? ' (done)' : ''}`);
  return logged({ ...n, plan }, `plan: ${plan.filter((p) => p.done).length} of ${plan.length} done${gone.length ? `; no longer in it: ${gone.join(' · ')}` : ''}`, at);
}
/** The handoff while it is being typed. */
export const setHandoff = (n: Notebook, text: string, at = new Date()): Notebook => ({ ...n, handoff: { text, at: at.toISOString() } });
/** A new handoff in place of the old one. */
export const writeHandoff = (n: Notebook, text: string, at = new Date()): Notebook => logged(setHandoff(n, text.trim(), at), `handoff written${before(n.handoff?.text, text)}`, at);
/** Short view: what is open, being tested, next, and the handoff. */
export function notebookStatus(n: Notebook) {
  const ideas = n.ideas ?? [], plan = n.plan ?? [];
  return { brief: n.brief, findings: n.findings.length, openQuestions: n.questions.filter((q) => q.status === 'open').map((q) => ({ id: q.id, text: q.text, settle: q.settle })),
    testing: ideas.filter((i) => i.status === 'testing').map((i) => ({ id: i.id, claim: i.claim, prediction: i.prediction, for: i.support.length, against: i.against.length })),
    settled: ideas.filter((i) => i.status !== 'testing').map((i) => ({ id: i.id, claim: i.claim, status: i.status })),
    next: plan.filter((p) => !p.done).map((p) => ({ id: p.id, text: p.text })), planDone: plan.filter((p) => p.done).length, planSteps: plan.length, handoff: n.handoff, lastChange: n.journal?.[n.journal.length - 1] };
}

export const notebookKey = (t: TargetRef) => `filelens.notebook.${t.kind}.${t.sha256}`;

export function loadNotebook(t: TargetRef, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Notebook {
  const key = notebookKey(t);
  try {
    const raw = storage?.getItem(key);
    if (raw) {
      const n = JSON.parse(raw) as Notebook;
      if (n.version === 1 && n.targetKey === key) return n;
    }
  } catch { /* start fresh */ }
  return emptyNotebook(key);
}

export function saveNotebook(n: Notebook, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(n.targetKey, JSON.stringify(n)); } catch { /* storage full or unavailable */ }
}

/** Changes in a window that haven't reached the disk: the notebook with them, and as it was before. Every window has its own record; they get there at the next start. */
export type Unsaved = { id: string; before: Notebook; mine: Notebook; /** The record as it was read. */ record?: string };
export function loadUnsaved(targetKey: string, storage: Storage | undefined = globalThis.localStorage): Unsaved[] {
  const at = `${targetKey}.unsaved.`, good = (n: Notebook | undefined) => n?.version === 1 && n.targetKey === targetKey && Array.isArray(n.findings) && Array.isArray(n.questions);
  return Array.from({ length: storage?.length ?? 0 }, (_, i) => storage!.key(i) ?? '').filter((k) => k.startsWith(at)).flatMap((k) => { try { const record = storage!.getItem(k)!, u = JSON.parse(record) as Unsaved; return good(u.before) && good(u.mine) ? [{ before: u.before, mine: u.mine, id: k.slice(at.length), record }] : []; } catch { return []; } });
}
/** Keep them. When the storage is full, the copies of other notebooks go: those are on the disk. */
export function keepUnsaved(u: Unsaved, storage: Storage | undefined = globalThis.localStorage): boolean {
  const put = () => { try { storage?.setItem(`${u.mine.targetKey}.unsaved.${u.id}`, JSON.stringify({ before: u.before, mine: u.mine })); return true; } catch { return false; } };
  if (put() || !storage) return !!storage;
  for (const k of Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '')) if (/^filelens\.notebook\.[a-z-]+\.[0-9a-f]{64}$/.test(k) && k !== u.mine.targetKey) storage.removeItem(k);
  return put();
}
/** They are on the disk now. With `record`: only when nothing newer was put there since it was read (that window may still be open). */
export function dropUnsaved(targetKey: string, id: string, record?: string, storage: Pick<Storage, 'getItem' | 'removeItem'> | undefined = globalThis.localStorage): void {
  const k = `${targetKey}.unsaved.${id}`; try { if (record === undefined || storage?.getItem(k) === record) storage?.removeItem(k); } catch { /* not available */ }
}

export function notebookToMarkdown(n: Notebook, target: TargetRef, summary: { label: string; plainEnglish: string }, evidence: Evidence[], at = new Date(), language: Language = 'en'): string {
  const { word } = reportWords(language);
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const out: string[] = [];
  out.push(`# ${word('Investigation')}: ${target.name}`, '');
  out.push(`${word('Report written by File Lens')} ${FILE_LENS_VERSION} ${language === 'en' ? 'on' : language === 'es' ? 'el' : language === 'de' ? 'am' : '·'} ${at.toISOString()}.`, '');
  out.push(`- **${word('Target')}:** ${target.name} (${target.kind})`);
  if (target.path) out.push(`- **${word('Path')}:** ${target.path}`);
  out.push(`- **SHA-256:** \`${target.sha256}\``);
  if (target.size !== undefined) out.push(`- **${word('Size')}:** ${target.size.toLocaleString()} bytes`);
  out.push(`- **${word('What it is')}:** ${summary.label} — ${summary.plainEnglish}`, '');
  out.push('## ' + word('Brief'), '', n.brief.trim() || '_' + word('No brief written.') + '_', '');
  out.push('## ' + word('Findings'), '');
  if (n.findings.length === 0) out.push('_' + word('No findings recorded.') + '_');
  for (const f of n.findings) {
    out.push(`- **${f.text}** (${f.id})`);
    for (const id of f.evidenceIds) {
      const ev = byId.get(id);
      out.push(ev ? `  - ${word('evidence')} \`${id}\`: ${ev.observation} _(${word('source')}: ${ev.source})_` : `  - ${word('evidence')} \`${id}\` (${word('not in this report')})`);
    }
  }
  out.push('', '## ' + word('Open questions'), '');
  const open = n.questions.filter((q) => q.status === 'open');
  const answered = n.questions.filter((q) => q.status === 'answered');
  if (open.length === 0) out.push('_' + word('None.') + '_');
  for (const q of open) out.push(`- ${q.text}${q.settle ? ` — _${word('would be settled by')}: ${q.settle}_` : ''}`);
  if (answered.length) {
    out.push('', '## ' + word('Answered questions'), '');
    for (const q of answered) out.push(`- ${q.text} — **${q.answer}**`);
  }
  const ideas = n.ideas ?? [];
  if (ideas.length) {
    out.push('', '## ' + word('Ideas tested'), '');
    for (const i of ideas) out.push(`- **${i.claim}** — ${i.status}${i.prediction ? `; ${word('prediction')}: ${i.prediction}` : ''}${i.support.length ? `; ${word('for')}: ${i.support.map((x) => `\`${x}\``).join(', ')}` : ''}${i.against.length ? `; ${word('against')}: ${i.against.map((x) => `\`${x}\``).join(', ')}` : ''}${i.note ? ` (${i.note})` : ''}`);
  }
  if (n.plan?.length) { out.push('', '## ' + word('Plan'), ''); for (const p of n.plan) out.push(`- [${p.done ? 'x' : ' '}] ${p.text}`); }
  if (n.handoff?.text) out.push('', '## ' + word('Handoff'), '', `_${n.handoff.at}_`, '', n.handoff.text);
  out.push('', '## ' + word('Evidence'), '', '| ID | ' + ['Observation', 'Source', 'Operation'].map(word).join(' | ') + ' |', '|---|---|---|---|');
  for (const e of evidence) out.push(`| \`${e.id}\` | ${e.observation.replace(/\|/g, '\\|')} | ${e.source.replace(/\|/g, '\\|')} | ${e.operation} |`);
  out.push('');
  return out.join('\n');
}
