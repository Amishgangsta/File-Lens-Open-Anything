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
 * Joint Analysis: two AIs (any two of the signed-in ones) analyse the same target and question and agree on one
 * report.
 *   1. Each answers on its own; neither sees the other's answer.
 *   2. Each checks the other's answer against the File Lens evidence and revises its own.
 *   3. The first writes one report: agreed findings, disputed points with both positions, what was not checked.
 *   4. The second approves it or lists objections; objections are printed in the report, never dropped.
 * Both first answers and both reviews are kept beside the report. Only reads: nothing is built or changed.
 * Agreement between two AIs is not proof; every finding must cite File Lens evidence.
 */
import { reportWords } from '../../src/locales/reports';
import { languagePrompt, type Language } from '../../src/locales/language';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { askAi, harnessOf, type AiChoice, type AiEvent, type ExtraSlot, type McpServer } from './harness';
import { askPrompt } from './ask';

export type JointStep = 'first' | 'review' | 'report' | 'approval';
export interface JointAnswer { ok: boolean; answer: string; seconds: number }
type Asker = (choice: AiChoice, prompt: string, cwd: string) => Promise<JointAnswer>;

export interface JointEntry {
  id: string; target: string; question: string; at: string; seconds: number; folder: string;
  ais: [string, string];
  first: [string, string]; reviews: [string, string]; report: string; approved: boolean; objections: string; approvalReply: string;
  ok: boolean;
}

const dataDir = () => join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'filelens', 'joint');
const nameOf = (c: AiChoice, extra?: ExtraSlot) => `${c.harness === 'extra' ? (extra?.name ?? 'Extra slot') : harnessOf(c.harness).name}${c.model ? ` (${c.model})` : ''}`;

export function reviewPrompt(target: string, question: string, mine: string, theirs: string, other: string): string {
  return [
    `Target: ${target}`, `Question: ${question}`, '',
    'You answered this question on your own. Another analyst (' + other + ') answered it separately. Both answers are below.',
    'Check the other answer against the File Lens evidence (use the filelens MCP tools again where needed). Only read: do not build, change, run or delete anything.',
    'Reply in exactly three sections:',
    '## Agree — findings both answers support, each with its evidence id (ev_…) or tool result.',
    '## Disagree — each point where the answers differ: which is right and why, with evidence; or "cannot tell" and what would settle it.',
    '## Revised answer — your answer after this check. Keep direct observations, interpretations and untested possibilities apart.',
    '', '=== Your answer ===', mine, '', `=== ${other}'s answer ===`, theirs,
  ].join('\n');
}

export function reportPrompt(target: string, question: string, a: string, b: string, first: [string, string], reviews: [string, string]): string {
  return [
    `Target: ${target}`, `Question: ${question}`, '',
    `Two analysts (${a} and ${b}) answered this question separately, then each checked the other. Write ONE consolidated report from their work.`,
    'Use exactly these sections:',
    '## Answer — a short plain-words answer to the question.',
    '## Agreed findings — only findings both support, each with its evidence id (ev_…) or tool result.',
    '## Disputed — each point they still disagree on: both positions, the evidence for each, and what would settle it. Write "None" if there are none.',
    '## Not checked — what neither could verify.',
    'Do not add findings neither analyst made. Do not hide a disagreement.',
    '', `=== ${a}: first answer ===`, first[0], '', `=== ${b}: first answer ===`, first[1],
    '', `=== ${a}: review of ${b} ===`, reviews[0], '', `=== ${b}: review of ${a} ===`, reviews[1],
  ].join('\n');
}

export function approvalPrompt(question: string, report: string, myReview: string): string {
  return [
    `Question: ${question}`, '',
    'Below is the consolidated report written from your work and another analyst\'s, and your own review.',
    'If the report states your findings and the disagreements fairly, reply with the single word APPROVED on the first line.',
    'Otherwise reply with OBJECTIONS on the first line, then one line per objection: what is wrong and the evidence.',
    '', '=== Report ===', report, '', '=== Your review ===', myReview,
  ].join('\n');
}

/**
 * Approved only when the whole reply is the word APPROVED (punctuation, bold or quotes allowed), or APPROVED followed
 * only by a plainly positive phrase ("looks good", "no objections", "LGTM", "agreed"). Anything else counts as
 * objections, so a reservation is never dropped: a wrong "objection" costs less than a wrong approval.
 */
export function readApproval(text: string): { approved: boolean; objections: string } {
  const t = text.trim();
  if (!t) return { approved: false, objections: '(The second AI gave an empty reply.)' };
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const one = lines[0].replace(/[*_`#"\u201c\u201d]/g, '').replace(/^verdict:\s*/i, '').trim().toLowerCase();
  const POSITIVE = /^approved[\s.!:,\u2014-]*(?:(?:looks good|all good|no objections?|lgtm|agreed|fully approved)[\s.!]*)?$/;
  if (lines.length === 1 && POSITIVE.test(one)) return { approved: true, objections: '' };
  return { approved: false, objections: t.replace(/^[*#_`\s]*OBJECTIONS[*#_`:\s]*/i, '').trim() || t };
}

export function jointMarkdown(e: Omit<JointEntry, 'folder' | 'approvalReply'>, language: Language = 'en'): string {
  const { word } = reportWords(language);
  const [a, b] = e.ais;
  return [
    `# ${word('Joint Analysis')}`, '',
    `**${word('Target')}:** ${e.target}  `, `**${word('Question')}:** ${e.question}  `, `**${word('Analysts')}:** ${a} ${word('and')} ${b}  `, `**${word('Date')}:** ${e.at}`, '',
    e.approved ? `${word('Both analysts approved this report.')}` : `**${b} ${word('did not approve this report.')}** ${word('Its objections are listed at the end.')}`, '',
    e.report.trim(), '',
    ...(e.approved ? [] : [`## ${word('Objections from')} ${b}`, '', e.objections.trim(), '']),
    '---', '', word('Agreement between two AIs is not proof. Check each finding against the evidence it cites.'),
    word('Both first answers, both reviews and the approval reply are saved beside this report') + ' (first-1.md, first-2.md, review-1.md, review-2.md, approval.md).', '',
  ].join('\n');
}

/** Runs a Joint Analysis of a target (full path or http(s) address) with two AIs. */
export async function aiJoint(target: string, question: string, o: { language?: Language; choices: [AiChoice, AiChoice]; mcp: McpServer; extra?: ExtraSlot; onStep?: (step: JointStep, ai: string) => void; onEvent?: (ai: number, e: AiEvent) => void; timeoutMs?: number; ask?: Asker }): Promise<JointEntry> {
  const t = target.trim(); const q = question.trim();
  if (!/^https?:\/\//i.test(t)) { if (!isAbsolute(t)) throw new Error('Give the full path of the file or folder, or an http(s) address.'); if (!existsSync(t)) throw new Error(`${t} does not exist.`); }
  if (q.length < 3) throw new Error('Ask a question (at least a few words).');
  const [ca, cb] = o.choices;
  if (ca.harness === cb.harness && (ca.model ?? '') === (cb.model ?? '')) throw new Error('Choose two different AIs (or two different models).');
  const tgt = /^https?:/i.test(t) ? t : resolve(t);
  const id = `j_${randomBytes(4).toString('hex')}`; const folder = join(dataDir(), id); mkdirSync(folder, { recursive: true });
  const a = nameOf(ca, o.extra), b = nameOf(cb, o.extra);
  const send: Asker = o.ask ?? (async (choice, prompt, cwd) => {
    const n = choice === ca ? 0 : 1;
    const r = await askAi(choice, { cwd, prompt, mcp: { filelens: o.mcp } }, { extra: o.extra, timeoutMs: o.timeoutMs, onEvent: (ev) => o.onEvent?.(n, ev) });
    return { ok: r.ok, answer: r.answer, seconds: r.seconds };
  });
  const ask: Asker = (choice, prompt, cwd) => send(choice, prompt + languagePrompt(o.language), cwd);
  const dir = (s: string) => { const d = join(folder, s); mkdirSync(d, { recursive: true }); return d; };
  const t0 = Date.now();
  // A run that fails keeps the answers it already has (they were paid for), with a note; history lists only finished runs.
  try { return await run(); } catch (e) { try { writeFileSync(join(folder, 'NOT-FINISHED.txt'), `Joint Analysis stopped: ${e instanceof Error ? e.message : String(e)}\n`); } catch { /* left */ } throw e; }
  async function run(): Promise<JointEntry> {
  o.onStep?.('first', `${a} and ${b}`);
  const first = await Promise.all([ask(ca, askPrompt(tgt, q), dir('a-first')), ask(cb, askPrompt(tgt, q), dir('b-first'))]);
  writeFileSync(join(folder, 'first-1.md'), `# ${a}: first answer\n\n${first[0].answer}\n`);
  writeFileSync(join(folder, 'first-2.md'), `# ${b}: first answer\n\n${first[1].answer}\n`);
  if (!first[0].ok || !first[1].ok) throw new Error(`${!first[0].ok ? a : b} could not answer: ${(!first[0].ok ? first[0] : first[1]).answer}`);

  o.onStep?.('review', `${a} and ${b}`);
  const reviews = await Promise.all([ask(ca, reviewPrompt(tgt, q, first[0].answer, first[1].answer, b), dir('a-review')), ask(cb, reviewPrompt(tgt, q, first[1].answer, first[0].answer, a), dir('b-review'))]);
  writeFileSync(join(folder, 'review-1.md'), `# ${a}: review of ${b}\n\n${reviews[0].answer}\n`);
  writeFileSync(join(folder, 'review-2.md'), `# ${b}: review of ${a}\n\n${reviews[1].answer}\n`);
  if (!reviews[0].ok || !reviews[1].ok) throw new Error(`${!reviews[0].ok ? a : b} could not review: ${(!reviews[0].ok ? reviews[0] : reviews[1]).answer}`);

  o.onStep?.('report', a);
  const rep = await ask(ca, reportPrompt(tgt, q, a, b, [first[0].answer, first[1].answer], [reviews[0].answer, reviews[1].answer]), dir('a-report'));
  if (!rep.ok) throw new Error(`${a} could not write the report: ${rep.answer}`);

  o.onStep?.('approval', b);
  const ap = await ask(cb, approvalPrompt(q, rep.answer, reviews[1].answer), dir('b-approval'));
  const { approved, objections } = ap.ok ? readApproval(ap.answer) : { approved: false, objections: `(${b} gave no answer: ${ap.answer})` };

  const entry: JointEntry = { id, target: t, question: q, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 100) / 10, folder,
    ais: [a, b], first: [first[0].answer, first[1].answer], reviews: [reviews[0].answer, reviews[1].answer], report: rep.answer, approved, objections, approvalReply: ap.answer, ok: true };
  writeFileSync(join(folder, 'approval.md'), `# ${b}: reply to the report\n\n${ap.answer}\n`);
  writeFileSync(join(folder, 'JOINT.md'), jointMarkdown(entry, o.language));
  writeFileSync(join(folder, 'joint.json'), JSON.stringify(entry, null, 2));
  return entry;
  }
}

/** Earlier Joint Analyses, newest first. */
export function jointHistory(): Array<Pick<JointEntry, 'id' | 'target' | 'question' | 'at' | 'ais' | 'approved' | 'folder'>> {
  const root = dataDir(); if (!existsSync(root)) return [];
  const out = [];
  for (const d of readdirSync(root)) { try { const e = JSON.parse(readFileSync(join(root, d, 'joint.json'), 'utf8')) as JointEntry; out.push({ id: e.id, target: e.target, question: e.question, at: e.at, ais: e.ais, approved: e.approved, folder: e.folder }); } catch { /* not finished */ } }
  return out.sort((x, y) => y.at.localeCompare(x.at)).slice(0, 100);
}
