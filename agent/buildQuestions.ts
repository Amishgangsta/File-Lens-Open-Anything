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
 * Questions about a build ("where are the latest files?", "why this engine?"): the AI chosen for inspecting answers from
 * the build folder, only reading. No build or round is started and no file is changed. Each question and its answer is
 * kept with the project in .filelens-questions.json (the newest 200).
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { parentInstructionFiles } from '../electron/builder';
import { askAi, type AiChoice } from './ai/harness';
import { aiChoice, extraSlot } from './settingsStore';

export interface Question { id: string; question: string; answer: string; at: string; costUsd: number | null; model: string | null; ai?: string; seconds: number; ok: boolean }
const file = (d: string) => join(d, '.filelens-questions.json');
const read = (d: string): Question[] => { try { return JSON.parse(readFileSync(file(d), 'utf8')) as Question[]; } catch { return []; } };
const dirOf = (p: string) => { if (!isAbsolute(p)) throw new Error('Give the full path of the build folder.'); const d = resolve(p); if (!existsSync(d) || !statSync(d).isDirectory()) throw new Error(`${d} is not a folder.`); return d; };

export function questionPrompt(question: string) {
  return [
    'You are answering a question about an app build in the current folder. Only read: do not create, change or delete any file, and do not start a build.',
    'Useful places: REQUEST.json and BRIEF*.md (what was asked), app/ (the build), check/ and CHECK.json (checks of the build), LEDGER*/ledger files (what is done), .filelens-notes.json (notes for the builder), build-activity.log (what the builder did).',
    'Answer plainly and briefly. Name the files you used (path and line where it helps). If the folder does not show the answer, say so.',
    '', `Question: ${question}`,
  ].join('\n');
}

/** Claude Code's arguments for a question: read-only tools, no MCP servers, none of the person's own CLAUDE.md files. */
export function questionArgs(projectDir: string, question: string, o: { model?: string } = {}): string[] {
  const args = ['-p', questionPrompt(question), '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--allowedTools', 'Read Glob Grep', '--disallowedTools', 'Bash Edit Write NotebookEdit WebFetch WebSearch',
    '--strict-mcp-config', '--setting-sources', 'project', '--settings', JSON.stringify({ claudeMdExcludes: parentInstructionFiles(projectDir) })];
  if (o.model) args.push('--model', o.model);
  return args;
}

/** Ask a question about a build; the answer is saved with the project. */
export async function rebuildQuestionAsk(project: string, question: string, o: { model?: string; ai?: AiChoice; command?: string; timeoutMs?: number } = {}) {
  const d = dirOf(project); const q = question.trim();
  if (q.length < 3) throw new Error('Ask a question (at least a few words).');
  const chosen = o.ai ?? aiChoice('inspect'); const choice: AiChoice = { ...chosen, ...(o.model ? { model: o.model } : {}) };
  const r = await askAi(choice, { cwd: d, prompt: questionPrompt(q), claudeArgs: questionArgs(d, q) }, { extra: choice.harness === 'extra' ? extraSlot() : undefined, timeoutMs: o.timeoutMs ?? 10 * 60_000, ...(o.command ? { command: o.command } : {}) });
  const entry: Question = { id: `q_${randomBytes(4).toString('hex')}`, question: q, answer: r.answer, at: new Date().toISOString(), costUsd: r.costUsd ?? null, model: choice.model ?? null, ai: choice.harness, seconds: r.seconds, ok: r.ok };
  writeFileSync(file(d), JSON.stringify([...read(d), entry].slice(-200), null, 2));
  return entry;
}

/** The questions asked about a build and their answers, oldest first (the newest 200). */
export function rebuildQuestions(project: string) {
  const d = dirOf(project); const list = read(d);
  return { project: d, count: list.length, spentUsd: Math.round(list.reduce((a, x) => a + (x.costUsd ?? 0), 0) * 100) / 100, questions: list };
}
