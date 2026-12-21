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
 * Tear down and inspect with AI: the AI chosen for inspecting gets every File Lens tool (the same MCP server agents
 * use) and answers a question about a file, folder, program, app or website in plain words, citing File Lens
 * evidence. It only reads: nothing is built or changed. Each question and answer is kept (the newest 200).
 */
import { languagePrompt, type Language } from '../../src/locales/language';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { askAi, harnessOf, type AiChoice, type AiEvent, type ExtraSlot, type McpServer } from './harness';

export function askPrompt(target: string, question: string): string {
  return [
    `Tear down and inspect this target with the File Lens tools (the filelens MCP server): ${target}`,
    'Start with filelens_open on it; the other File Lens tools cover code, strings, resources, network, layout, games and forensics.',
    'Use as many File Lens tools as the question needs. Only read: do not build, change, run or delete anything.',
    'Answer in plain words. For every claim, cite the File Lens evidence id (ev_…) or the tool result it came from, and say what you could not check.',
    '', `Question: ${question}`,
  ].join('\n');
}

export interface AskEntry { id: string; target: string; question: string; answer: string; ai: string; model: string | null; at: string; seconds: number; ok: boolean; inputTokens?: number; outputTokens?: number }
const dataDir = () => join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'filelens', 'ask');
const historyFile = () => join(dataDir(), 'history.json');
export function askHistory(): AskEntry[] { try { return JSON.parse(readFileSync(historyFile(), 'utf8')) as AskEntry[]; } catch { return []; } }

/** Ask the inspecting AI about a target (full path or http(s) address). */
export async function aiAsk(target: string, question: string, o: { language?: Language; choice: AiChoice; mcp: McpServer; extra?: ExtraSlot; onEvent?: (e: AiEvent) => void; timeoutMs?: number }): Promise<AskEntry> {
  const t = target.trim(); const q = question.trim();
  if (!/^https?:\/\//i.test(t)) { if (!isAbsolute(t)) throw new Error('Give the full path of the file or folder, or an http(s) address.'); if (!existsSync(t)) throw new Error(`${t} does not exist.`); }
  if (q.length < 3) throw new Error('Ask a question (at least a few words).');
  const id = `a_${randomBytes(4).toString('hex')}`; const cwd = join(dataDir(), id); mkdirSync(cwd, { recursive: true });
  const r = await askAi(o.choice, { cwd, prompt: askPrompt(/^https?:/i.test(t) ? t : resolve(t), q) + languagePrompt(o.language), mcp: { filelens: o.mcp } }, { extra: o.extra, onEvent: o.onEvent, timeoutMs: o.timeoutMs });
  const entry: AskEntry = { id, target: t, question: q, answer: r.answer, ai: o.choice.harness === 'extra' ? (o.extra?.name ?? 'Extra slot') : harnessOf(o.choice.harness).name, model: o.choice.model ?? (o.choice.harness === 'extra' ? o.extra?.model ?? null : null),
    at: new Date().toISOString(), seconds: r.seconds, ok: r.ok, ...(r.inputTokens !== undefined ? { inputTokens: r.inputTokens, outputTokens: r.outputTokens } : {}) };
  mkdirSync(dataDir(), { recursive: true }); writeFileSync(historyFile(), JSON.stringify([...askHistory(), entry].slice(-200), null, 2));
  return entry;
}
