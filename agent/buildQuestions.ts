// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// Free to use, copy, change and share, including commercially,
// as long as this copyright notice and the MIT license are kept.
// See the LICENSE file.
// ============================================================
/**
 * Questions about a build ("where are the latest files?", "why this engine?"): Claude answers from the build folder
 * with read-only tools (Read, Glob, Grep). No build or round is started and no file is changed. Each question and
 * its answer is kept with the project in .filelens-questions.json (the newest 200). Asking spends AI money, so it
 * needs confirmed: true and has a spending limit (default $0.50).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { parentInstructionFiles } from '../electron/builder';
import { aiModelOptions } from './settingsStore';

export interface Question { id: string; question: string; answer: string; at: string; costUsd: number | null; model: string | null; seconds: number; ok: boolean }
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

export function questionArgs(projectDir: string, question: string, o: { model?: string; budgetUsd?: number } = {}): string[] {
  const args = ['-p', questionPrompt(question), '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', 'Read Glob Grep', '--disallowedTools', 'Bash Edit Write NotebookEdit WebFetch WebSearch',
    '--strict-mcp-config', '--setting-sources', 'project', '--settings', JSON.stringify({ claudeMdExcludes: parentInstructionFiles(projectDir) }), '--max-budget-usd', String(o.budgetUsd ?? 0.5)];
  if (o.model) args.push('--model', o.model);
  return args;
}

/** Ask a question about a build; the answer is saved with the project. */
export async function rebuildQuestionAsk(project: string, question: string, o: { confirmed?: boolean; model?: string; budgetUsd?: number; claudeCommand?: string; timeoutMs?: number } = {}) {
  const d = dirOf(project); const q = question.trim();
  if (q.length < 3) throw new Error('Ask a question (at least a few words).');
  if (!o.confirmed) throw new Error('Asking spends AI money (at most the limit, default $0.50). Set confirmed to true (CLI: --confirmed).');
  const model = o.model ?? (aiModelOptions().model as string | null) ?? undefined; const budget = Math.min(5, Math.max(0.05, o.budgetUsd ?? 0.5));
  const t0 = Date.now();
  const out = await new Promise<{ stdout: string; stderr: string; code: number | null }>((res, rej) => {
    const child = spawn(o.claudeCommand ?? 'claude', questionArgs(d, q, { model, budgetUsd: budget }), { cwd: d, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', (b) => { stdout += b; }); child.stderr.on('data', (b) => { stderr += b; });
    const timer = setTimeout(() => child.kill('SIGTERM'), o.timeoutMs ?? 10 * 60_000);
    child.on('error', (e) => { clearTimeout(timer); rej(new Error(`Could not start Claude Code (${(e as Error).message}). Is it installed and signed in?`)); });
    child.on('close', (code) => { clearTimeout(timer); res({ stdout, stderr, code }); });
  });
  let answer = '', cost: number | null = null, ok = false;
  try { const j = JSON.parse(out.stdout.trim().split('\n').pop() ?? '') as { result?: string; total_cost_usd?: number; is_error?: boolean; subtype?: string };
    answer = j.result ?? ''; cost = typeof j.total_cost_usd === 'number' ? j.total_cost_usd : null; ok = !j.is_error && !!answer;
    if (!answer && j.subtype) answer = `(no answer: ${j.subtype === 'error_max_budget_usd' ? `the $${budget} limit was reached` : j.subtype})`;
  } catch { answer = `(no answer: ${(out.stderr || out.stdout).trim().slice(0, 300) || `Claude Code ended with code ${out.code}`})`; }
  const entry: Question = { id: `q_${randomBytes(4).toString('hex')}`, question: q, answer, at: new Date().toISOString(), costUsd: cost, model: model ?? null, seconds: Math.round((Date.now() - t0) / 100) / 10, ok };
  writeFileSync(file(d), JSON.stringify([...read(d), entry].slice(-200), null, 2));
  return entry;
}

/** The questions asked about a build and their answers, oldest first (the newest 200). */
export function rebuildQuestions(project: string) {
  const d = dirOf(project); const list = read(d);
  return { project: d, count: list.length, spentUsd: Math.round(list.reduce((a, x) => a + (x.costUsd ?? 0), 0) * 100) / 100, questions: list };
}
