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
 * The AI that does File Lens's work: the person's own subscription programs (Claude Code, Codex, Grok Build,
 * Gemini CLI, OpenCode), or the extra slot (OpenRouter or any other address that speaks the Anthropic API, driven
 * through Claude Code with the person's key). Two choices are kept: the AI that tears a target down and
 * inspects it, and the AI that puts it back together (the builder). No spending limits: people use their own
 * subscriptions and accounts as they like.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

export type HarnessId = 'claude' | 'codex' | 'grok' | 'gemini' | 'opencode' | 'extra';
export type AiRole = 'inspect' | 'build';
export interface AiChoice { harness: HarnessId; model?: string }
/** The extra slot: an address that speaks the Anthropic API (OpenRouter by default), a model and a key. */
export interface ExtraSlot { name?: string; baseUrl: string; model?: string; key?: string }

export interface Harness { id: HarnessId; name: string; command: string; plan: string; models: string[]; modelHint: string }
export const HARNESSES: Harness[] = [
  { id: 'claude', name: 'Claude Code', command: 'claude', plan: 'Claude subscription (Pro / Max) or Anthropic key', models: ['opus', 'sonnet', 'haiku', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'], modelHint: 'empty = Claude Code\'s own default' },
  { id: 'codex', name: 'Codex', command: 'codex', plan: 'ChatGPT subscription (Plus / Pro) or OpenAI key', models: [], modelHint: 'empty = the model in ~/.codex/config.toml' },
  { id: 'grok', name: 'Grok Build', command: 'grok', plan: 'SuperGrok or X Premium+ subscription, or xAI key', models: ['grok-build'], modelHint: 'empty = Grok Build\'s default; `grok models` lists them' },
  { id: 'gemini', name: 'Gemini CLI', command: 'gemini', plan: 'Google account (free or Google AI plan) or Gemini key', models: ['auto', 'pro', 'flash', 'flash-lite', 'gemini-3-pro-preview', 'gemini-2.5-pro'], modelHint: 'empty = auto' },
  { id: 'opencode', name: 'OpenCode', command: 'opencode', plan: 'OpenCode Zen / Go subscription or any provider signed in to OpenCode', models: [], modelHint: 'provider/model, e.g. anthropic/claude-sonnet-5-5; empty = OpenCode\'s default' },
  { id: 'extra', name: 'Extra slot (OpenRouter or other)', command: 'claude', plan: 'your key for OpenRouter or any address that speaks the Anthropic API', models: ['anthropic/claude-opus-5-5', 'openai/gpt-5', 'x-ai/grok-4', 'google/gemini-3-pro-preview', 'moonshotai/kimi-k3.1-pro', 'deepseek/deepseek-v4'], modelHint: 'the model name at that address, e.g. anthropic/claude-opus-5-5 on OpenRouter' },
];
export const OPENROUTER = 'https://openrouter.ai/api';
/** Grok Build's reading tools (grok 1.0.106) and its MCP tool search/use; in read mode everything else (writes, commands) is refused. */
const GROK_READ_TOOLS = ['read_file', 'list_dir', 'grep', 'search_tool', 'use_tool'];
export const harnessOf = (id: string): Harness => { const h = HARNESSES.find((x) => x.id === id); if (!h) throw new Error(`Unknown AI ${id} (${HARNESSES.map((x) => x.id).join(', ')}).`); return h; };

// ── What is on this computer ───────────────────────────────────────────────────

const home = () => homedir();
function signedIn(id: HarnessId, env: NodeJS.ProcessEnv, extra?: ExtraSlot): boolean | null {
  const any = (...p: string[]) => p.some((f) => existsSync(join(home(), f)));
  switch (id) {
    case 'claude': if (env.ANTHROPIC_API_KEY || any('.claude/.credentials.json')) return true; try { return /"oauthAccount"/.test(readFileSync(join(home(), '.claude.json'), 'utf8')); } catch { return false; }
    case 'codex': return !!env.OPENAI_API_KEY || any('.codex/auth.json');
    case 'grok': return env.XAI_API_KEY ? true : any('.grok/auth.json', '.grok/credentials.json', '.config/grok/auth.json') ? true : null;
    case 'gemini': return !!(env.GEMINI_API_KEY || env.GOOGLE_API_KEY) || any('.gemini/oauth_creds.json', '.gemini/google_accounts.json');
    case 'opencode': return any('.local/share/opencode/auth.json') ? true : null;
    case 'extra': return !!(extra?.baseUrl && extra?.key);
  }
}
export interface HarnessStatus { id: HarnessId; name: string; plan: string; installed: boolean; version: string | null; signedIn: boolean | null; models: string[]; modelHint: string; note?: string }
/** Every AI File Lens can use, whether its program is installed and signed in. Runs each program's --version (5 s at most). */
export function harnessStatus(env: NodeJS.ProcessEnv = process.env, extra?: ExtraSlot): HarnessStatus[] {
  const version = (cmd: string): string | null => {
    try { const r = spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 5000, env }); return r.status === 0 ? (r.stdout || r.stderr).trim().split('\n')[0].slice(0, 80) : null; } catch { return null; }
  };
  const claudeV = version('claude');
  return HARNESSES.map((h) => {
    const v = h.id === 'extra' || h.id === 'claude' ? claudeV : version(h.command);
    const models = h.id === 'codex' ? codexModels() : h.models;
    return { id: h.id, name: h.name, plan: h.plan, installed: v !== null, version: v, signedIn: v === null ? false : signedIn(h.id, env, extra), models, modelHint: h.modelHint,
      ...(h.id === 'extra' ? { note: v === null ? 'The extra slot runs through Claude Code, which is not installed.' : extra?.baseUrl ? `Address ${extra.baseUrl}` : 'Set an address (OpenRouter by default) and a key.' } : {}) };
  });
}
function codexModels(): string[] {
  try { const m = /^\s*model\s*=\s*"([^"]+)"/m.exec(readFileSync(join(home(), '.codex', 'config.toml'), 'utf8')); return m ? [m[1]] : []; } catch { return []; }
}

// ── One job for an AI ──────────────────────────────────────────────────────────

export interface McpServer { command: string; args: string[]; env?: Record<string, string> }
export interface AiJob {
  cwd: string;
  prompt: string;
  /** build: may write files in cwd and run the allowed commands. read: answers only, nothing changed. */
  mode: 'build' | 'read';
  /** Claude Code tool rules for build mode (e.g. Read, Write, Bash(npm *)); other programs get their own sandbox. */
  claudeTools?: string[];
  /** MCP servers the AI may use (File Lens's own tools, the asset server). */
  mcp?: Record<string, McpServer>;
  /** Pictures to show the AI with the prompt (Codex takes them directly; the others read the file). */
  images?: string[];
  /** Extra Claude Code arguments (the builder keeps the person's own CLAUDE.md files out of a build). */
  claudeExtra?: string[];
  /** The whole Claude Code argument list, when the caller already made it (the builder); the model is added. */
  claudeArgs?: string[];
  /** Standing rules for the job, given the way each program reads them best: Claude Code --append-system-prompt, Grok Build --rules,
   *  Codex and OpenCode AGENTS.md, Gemini CLI GEMINI.md (in cwd). They come before the program's own skills and habits. */
  rules?: string;
}
export interface Launch { command: string; args: string[]; env: Record<string, string | undefined>; files: Record<string, string> }

const claudeArgs = (job: AiJob, model?: string): string[] => {
  const mcpTools = Object.keys(job.mcp ?? {}).map((n) => `mcp__${n}__*`);
  const tools = job.mode === 'build' ? [...(job.claudeTools ?? ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'TodoWrite']), ...mcpTools] : ['Read', 'Glob', 'Grep', ...mcpTools];
  return ['-p', job.prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--allowedTools', tools.join(' '),
    ...(job.mode === 'read' ? ['--disallowedTools', 'Bash Edit Write NotebookEdit WebFetch WebSearch'] : []),
    '--strict-mcp-config', ...(job.mcp && Object.keys(job.mcp).length ? ['--mcp-config', JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(job.mcp).map(([n, s]) => [n, { type: 'stdio', ...s, env: s.env ?? {} }])) })] : []),
    '--setting-sources', 'project', ...(job.claudeExtra ?? []), ...(model ? ['--model', model] : [])];
};
const toml = (v: unknown): string => typeof v === 'string' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(toml).join(', ')}]` : `{ ${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${JSON.stringify(k)} = ${toml(x)}`).join(', ')} }`;

/** The command line, environment and settings files (relative to cwd) that run one job on the chosen AI. */
export function launchFor(choice: AiChoice, job: AiJob, extra?: ExtraSlot): Launch {
  const model = choice.model?.trim() || undefined; const mcp = job.mcp ?? {};
  const appendRules = job.rules ? ['--append-system-prompt', job.rules] : [];
  const rulesFile = (name: string): Record<string, string> => (job.rules ? { [name]: `# Rules for this job (written by File Lens)\n\n${job.rules}\n` } : {});
  switch (choice.harness) {
    case 'claude': return { command: 'claude', args: [...(job.claudeArgs ? [...job.claudeArgs, ...(model ? ['--model', model] : [])] : claudeArgs(job, model)), ...appendRules], env: {}, files: {} };
    case 'extra': {
      if (!extra?.baseUrl) throw new Error('The extra slot has no address yet (OpenRouter: https://openrouter.ai/api).');
      if (!extra.key) throw new Error('The extra slot has no key yet.');
      const m = model ?? extra.model; if (!m) throw new Error('Choose a model for the extra slot (e.g. anthropic/claude-opus-5-5).');
      return { command: 'claude', args: [...(job.claudeArgs ? [...job.claudeArgs, '--model', m] : claudeArgs(job, m)), ...appendRules], env: { ANTHROPIC_BASE_URL: extra.baseUrl.replace(/\/+$/, ''), ANTHROPIC_AUTH_TOKEN: extra.key, ANTHROPIC_API_KEY: '', ANTHROPIC_MODEL: m, ANTHROPIC_SMALL_FAST_MODEL: m }, files: {} };
    }
    case 'codex': {
      const args = ['exec', '--json', '--skip-git-repo-check', '-C', job.cwd, '-s', job.mode === 'build' ? 'workspace-write' : 'read-only', '-c', 'approval_policy="never"',
        // a build installs its packages (npm), so the workspace sandbox may use the network
        ...(job.mode === 'build' ? ['-c', 'sandbox_workspace_write.network_access=true'] : [])];
      if (model) args.push('-m', model);
      for (const [n, s] of Object.entries(mcp)) args.push('-c', `mcp_servers.${n}.command=${toml(s.command)}`, '-c', `mcp_servers.${n}.args=${toml(s.args)}`, '-c', `mcp_servers.${n}.default_tools_approval_mode="approve"`, ...(s.env && Object.keys(s.env).length ? ['-c', `mcp_servers.${n}.env=${toml(s.env)}`] : []));
      for (const i of job.images ?? []) args.push('-i', i);
      args.push('--', job.prompt);
      return { command: 'codex', args, env: {}, files: rulesFile('AGENTS.md') };
    }
    case 'grok': {
      const args = ['-p', job.prompt, '--output-format', 'streaming-json', '--cwd', job.cwd, '--no-auto-update', ...(job.mode === 'build' ? ['--always-approve'] : ['--permission-mode', 'dontAsk', ...GROK_READ_TOOLS.flatMap((t) => ['--allow', t])])];
      if (model) args.push('-m', model);
      if (job.rules) args.push('--rules', job.rules);
      return { command: 'grok', args, env: {}, files: Object.keys(mcp).length ? { '.mcp.json': JSON.stringify({ mcpServers: mcp }, null, 2) } : {} };
    }
    case 'gemini': {
      const args = ['-p', job.prompt, '--output-format', 'stream-json', '--approval-mode', job.mode === 'build' ? 'yolo' : 'default'];
      if (model) args.push('-m', model);
      return { command: 'gemini', args, env: {}, files: Object.keys(mcp).length ? { ...rulesFile('GEMINI.md'), '.gemini/settings.json': JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(mcp).map(([n, s]) => [n, { ...s, trust: true }])) }, null, 2) } : rulesFile('GEMINI.md') };
    }
    case 'opencode': {
      const args = ['run', '--format', 'json', ...(model ? ['-m', model] : []), job.prompt];
      return { command: 'opencode', args, env: {}, files: Object.keys(mcp).length ? { ...rulesFile('AGENTS.md'), 'opencode.json': JSON.stringify({ $schema: 'https://opencode.ai/config.json', mcp: { servers: Object.fromEntries(Object.entries(mcp).map(([n, s]) => [n, { type: 'local', command: [s.command, ...s.args], environment: s.env ?? {} }])) } }, null, 2) } : rulesFile('AGENTS.md') };
    }
  }
}
/** Settings files an AI may get in a build folder; a build folder holding only these counts as empty. */
export const AI_FILES = ['.mcp.json', '.gemini', 'opencode.json', 'AGENTS.md', 'GEMINI.md'];

// ── What the AI says, as events ───────────────────────────────────────────────

export type AiEvent =
  | { type: 'activity'; text: string }
  | { type: 'tool'; name: string; detail: string }
  | { type: 'plan'; steps: Array<{ text: string; state: 'todo' | 'doing' | 'done' }> }
  | { type: 'result'; ok: boolean; text: string; costUsd?: number; turns?: number; durationMs?: number; inputTokens?: number; outputTokens?: number };

/** Tokens from a result's usage: everything the model read (incl. cached) and wrote. */
export function usageTokens(u: unknown): { inputTokens?: number; outputTokens?: number } {
  if (!u || typeof u !== 'object') return {};
  const x = u as Record<string, unknown>;
  const n = (...k: string[]) => k.reduce((a, key) => a + (typeof x[key] === 'number' ? x[key] as number : 0), 0);
  const inputTokens = n('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'inputTokens', 'input', 'prompt_tokens', 'promptTokenCount');
  const outputTokens = n('output_tokens', 'outputTokens', 'output', 'completion_tokens', 'candidatesTokenCount');
  return inputTokens || outputTokens ? { inputTokens, outputTokens } : {};
}
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const detailOf = (input: unknown) => { const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>; return String(i.command ?? i.cmd ?? i.file_path ?? i.filePath ?? i.path ?? i.target_file ?? i.target_directory ?? i.pattern ?? i.query ?? i.absolute_path ?? '').slice(0, 300); };

function claudeLine(msg: Record<string, unknown>): AiEvent[] {
  const out: AiEvent[] = [];
  if (msg.type === 'assistant') {
    for (const c of ((msg.message as { content?: unknown[] })?.content ?? []) as Array<Record<string, unknown>>) {
      if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) out.push({ type: 'activity', text: c.text.trim() });
      if (c.type === 'tool_use') {
        const input = (c.input ?? {}) as Record<string, unknown>;
        if (c.name === 'TodoWrite' && Array.isArray(input.todos)) { out.push({ type: 'plan', steps: (input.todos as Array<Record<string, unknown>>).map((t) => ({ text: String(t.content ?? t.activeForm ?? ''), state: t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'doing' : 'todo' })) }); continue; }
        out.push({ type: 'tool', name: String(c.name), detail: detailOf(input) });
      }
    }
  } else if (msg.type === 'result') {
    out.push({ type: 'result', ok: msg.subtype === 'success' && msg.is_error !== true, text: String(msg.result ?? msg.subtype ?? ''),
      costUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : undefined, turns: typeof msg.num_turns === 'number' ? msg.num_turns : undefined,
      durationMs: typeof msg.duration_ms === 'number' ? msg.duration_ms : undefined, ...usageTokens(msg.usage) });
  }
  return out;
}
function codexLine(msg: Record<string, unknown>, st: ParseState): AiEvent[] {
  if (msg.type === 'turn.completed') return [{ type: 'result', ok: true, text: st.lastText, ...usageTokens(msg.usage) }];
  if (msg.type === 'turn.failed' || msg.type === 'error') return [{ type: 'result', ok: false, text: str((msg.error as { message?: string })?.message) || str(msg.message) || 'Codex stopped with an error.' }];
  if (msg.type !== 'item.completed' && msg.type !== 'item.started') return [];
  const it = (msg.item ?? {}) as Record<string, unknown>;
  if (msg.type === 'item.started') return it.type === 'command_execution' ? [{ type: 'tool', name: 'Bash', detail: str(it.command).slice(0, 300) }] : [];
  switch (it.type) {
    case 'agent_message': { const t = str(it.text).trim(); if (!t) return []; st.lastText = t; return [{ type: 'activity', text: t }]; }
    case 'file_change': return [{ type: 'tool', name: 'Edit', detail: ((it.changes as Array<{ path?: string }>) ?? []).map((c) => c.path).filter(Boolean).join(', ').slice(0, 300) }];
    case 'mcp_tool_call': return [{ type: 'tool', name: `${str(it.server)}${it.server ? '.' : ''}${str(it.tool)}`, detail: detailOf(it.arguments) }];
    case 'web_search': return [{ type: 'tool', name: 'WebSearch', detail: str(it.query) }];
    case 'todo_list': return [{ type: 'plan', steps: ((it.items as Array<{ text?: string; completed?: boolean }>) ?? []).map((t) => ({ text: String(t.text ?? ''), state: t.completed ? 'done' : 'todo' })) }];
    default: return [];
  }
}
/** Grok Build's streaming-json (seen from grok 1.0.106): {type:'text', data} pieces, tool events, {type:'end', stopReason, usage, num_turns, total_cost_usd}. */
function grokLine(msg: Record<string, unknown>, st: ParseState): AiEvent[] {
  const type = str(msg.type).toLowerCase();
  const flush = (): AiEvent[] => { const t = st.pending.trim(); st.pending = ''; if (!t) return []; st.lastText = t; return [{ type: 'activity', text: t }]; };
  if (type === 'text') { st.pending += str(msg.data) || str(msg.text); return []; }
  if (type === 'end') { const out = flush(); const stop = str(msg.stopReason);
    return [...out, { type: 'result', ok: !/error|fail|refus/i.test(stop), text: st.lastText, ...(typeof msg.num_turns === 'number' ? { turns: msg.num_turns } : {}), ...(typeof msg.total_cost_usd === 'number' ? { costUsd: msg.total_cost_usd } : {}), ...usageTokens(msg.usage) }]; }
  if (type === 'error') return [...flush(), { type: 'result', ok: false, text: str(msg.message) || str(msg.data) || 'Grok Build stopped with an error.' }];
  if (/tool/.test(type) && !/result|output|available|update/.test(type)) {
    const d = (msg.data && typeof msg.data === 'object' ? msg.data : msg) as Record<string, unknown>;
    return [...flush(), { type: 'tool', name: str(d.toolName) || str(d.name) || str(d.tool_name) || str(d.title) || 'tool', detail: detailOf(d.rawInput ?? d.input ?? d.arguments ?? d.args ?? d.parameters) }];
  }
  return [];
}
/** Gemini CLI and OpenCode: their event names differ and are only partly documented, so text, tools and the result are read from the usual places. */
function otherLine(msg: Record<string, unknown>, st: ParseState): AiEvent[] {
  const type = str(msg.type).toLowerCase(); const part = (msg.part ?? {}) as Record<string, unknown>;
  const role = str(msg.role) || str((msg.message as Record<string, unknown>)?.role);
  const flush = (): AiEvent[] => { const t = st.pending.trim(); st.pending = ''; if (!t) return []; st.lastText = t; return [{ type: 'activity', text: t }]; };
  if (/tool/.test(type) && !/result|output/.test(type)) {
    const name = str(msg.tool_name) || str(msg.name) || str(msg.tool) || str(part.tool) || 'tool';
    return [...flush(), { type: 'tool', name, detail: detailOf(msg.parameters ?? msg.input ?? msg.args ?? (part.state as Record<string, unknown>)?.input) }];
  }
  if (type === 'result' || type === 'step_finish' || type === 'done' || type === 'final' || 'response' in msg) {
    const text = str(msg.response) || str(msg.result) || str(msg.text);
    const out = flush(); if (text.trim()) st.lastText = text.trim();
    if (type === 'step_finish') { st.usage = usageTokens((part.tokens ?? msg.tokens) as unknown); return out; }
    const stats = (msg.stats ?? msg.usage ?? {}) as Record<string, unknown>;
    const failed = str(msg.status) === 'error' || msg.is_error === true || !!msg.error;
    return [...out, { type: 'result', ok: !failed, text: st.lastText || str((msg.error as { message?: string })?.message), ...usageTokens(stats.usage ?? stats) }];
  }
  if (role === 'user') return [];
  const text = str(msg.content) || str(msg.text) || str(part.text) || str((msg.message as Record<string, unknown>)?.content) || str(msg.delta);
  if (!text) return [];
  if (msg.delta === true || type === 'delta' || type === 'chunk') { st.pending += text; return []; }
  st.pending += text; return flush();
}
export interface ParseState { harness: HarnessId; lastText: string; pending: string; usage?: { inputTokens?: number; outputTokens?: number }; sawResult: boolean }
export const parseState = (harness: HarnessId): ParseState => ({ harness, lastText: '', pending: '', sawResult: false });
/** One line of the AI program's output as events for the person (what it says, the tools it uses, its plan, the result). */
export function parseLine(st: ParseState, line: string): AiEvent[] {
  let msg: Record<string, unknown>;
  try { msg = JSON.parse(line); } catch { return []; }
  if (!msg || typeof msg !== 'object') return [];
  const ev = st.harness === 'claude' || st.harness === 'extra' ? claudeLine(msg) : st.harness === 'codex' ? codexLine(msg, st) : st.harness === 'grok' ? grokLine(msg, st) : otherLine(msg, st);
  for (const e of ev) { if (e.type === 'activity') st.lastText = e.text; if (e.type === 'result') st.sawResult = true; }
  return ev;
}
/** What is left when the program ends: unsaid text, and a result if the program gave none. */
export function finish(st: ParseState, code: number | null): AiEvent[] {
  const out: AiEvent[] = [];
  if (st.pending.trim()) { st.lastText = st.pending.trim(); out.push({ type: 'activity', text: st.lastText }); st.pending = ''; }
  if (!st.sawResult) out.push({ type: 'result', ok: code === 0, text: st.lastText, ...(st.usage ?? {}) });
  return out;
}

// ── Running a job ─────────────────────────────────────────────────────────────

/** Variables that tie a process to an existing Claude Code session (set when File Lens itself runs inside one). */
/** What any program needs to run: paths, user, language, display, temp folders, proxies, certificates (never keys). */
const ENV_ALLOWED = /^(PATH|PATHEXT|HOME|USER|USERNAME|LOGNAME|SHELL|LANG|LANGUAGE|LC_\w+|TZ|TERM|COLORTERM|TMPDIR|TMP|TEMP|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_\w+|DBUS_SESSION_BUS_ADDRESS|SSH_AUTH_SOCK|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|ALL_PROXY|all_proxy|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|NVM_DIR|NVM_BIN|VOLTA_HOME|BUN_INSTALL|PNPM_HOME|COREPACK_HOME|CARGO_HOME|RUSTUP_HOME|GOPATH|GOROOT|JAVA_HOME|ANDROID_HOME|ANDROID_SDK_ROOT|PYENV_ROOT|VIRTUAL_ENV|CONDA_PREFIX|SYSTEMROOT|SystemRoot|WINDIR|windir|COMSPEC|ComSpec|APPDATA|LOCALAPPDATA|USERPROFILE|HOMEDRIVE|HOMEPATH|PROGRAMDATA|ProgramData|PROGRAMFILES|ProgramFiles|PROGRAMFILES\(X86\)|ProgramFiles\(x86\)|ProgramW6432|CommonProgramFiles|PUBLIC|OS|PROCESSOR_\w+|NUMBER_OF_PROCESSORS|CODEX_HOME|CLAUDE_CONFIG_DIR|GEMINI_CLI_HOME|OPENCODE_CONFIG|OPENCODE_CONFIG_DIR|GROK_HOME|ELECTRON_RUN_AS_NODE)$/;
/** The sign-in a program may use instead of a subscription login: only that program's own key passes. */
const ENV_LOGIN: Partial<Record<AiChoice['harness'], RegExp>> = {
  claude: /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|ANTHROPIC_MODEL|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|AWS_\w+|CLOUD_ML_REGION|ANTHROPIC_VERTEX_PROJECT_ID)$/,
  codex: /^(OPENAI_API_KEY|CODEX_API_KEY|OPENAI_BASE_URL)$/,
  grok: /^(XAI_API_KEY|GROK_API_KEY)$/,
  gemini: /^(GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_CLOUD_PROJECT|GOOGLE_CLOUD_LOCATION|GOOGLE_GENAI_USE_VERTEXAI|GOOGLE_APPLICATION_CREDENTIALS)$/,
};
/**
 * The environment an AI program starts with: only what it needs to run, plus its own sign-in key when it uses one.
 * Every other key the person has set (OPENAI_API_KEY, FAL_KEY, OPENROUTER_API_KEY, cloud and database keys…) stays
 * out, so neither the AI nor the code it writes and installs can read them. Without a harness only the run basics pass.
 */
export function cleanEnv(env: NodeJS.ProcessEnv, harness?: AiChoice['harness']): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}; const login = harness ? ENV_LOGIN[harness] : undefined;
  for (const [k, v] of Object.entries(env)) {
    // Amazon keys only when Claude Code signs in through Amazon Bedrock.
    if (k.startsWith('AWS_') && !env.CLAUDE_CODE_USE_BEDROCK) continue;
    if (ENV_ALLOWED.test(k) || login?.test(k)) out[k] = v;
  }
  return out;
}
/** Folders in the home folder each program needs for its own sign-in and settings (read and write). */
const SEAL_LOGIN: Record<HarnessId, string[]> = {
  claude: ['.claude', '.claude.json', '.local/share/claude'],
  extra: ['.claude', '.claude.json', '.local/share/claude'],
  codex: ['.codex'],
  grok: ['.grok'],
  gemini: ['.gemini'],
  opencode: ['.config/opencode', '.local/share/opencode', '.local/state/opencode', '.cache/opencode', '.opencode'],
};
/** Programming tools kept in the home folder: visible, read-only. */
const SEAL_TOOLS = ['.local/bin', '.local/lib', '.gitconfig', '.config/git', '.nvm', '.volta', '.bun', '.deno', '.pyenv', 'go', '.npm-global', '.local/share/pnpm', '.cache/ms-playwright', '.rustup', '.cargo/bin'];
/** Download caches the build may fill (read and write); none of them hold keys. */
const SEAL_CACHES = ['.npm', '.cargo/registry', '.cargo/git', '.cache/node-gyp', '.cache/pip'];
/** Ways out of the seal that are not files: the SSH key agent, the desktop keychain (D-Bus) and the screen. */
export const SEAL_ENV_DROP = ['SSH_AUTH_SOCK', 'DBUS_SESSION_BUS_ADDRESS', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'GPG_AGENT_INFO'];
export interface SealOptions {
  harness: HarnessId; cwd: string; home: string; uid: number;
  /** More paths the job must read (File Lens's own tool server, a chosen program file). */
  readOnly?: string[];
  /** More folders the job must write (the picture tool's one-build key folder). */
  writable?: string[];
  exists?: (p: string) => boolean;
}
/**
 * The bubblewrap arguments that seal a builder off from everything private on the computer. The whole system is
 * visible read-only, but the home folder is replaced by an empty one holding only the program's own sign-in folder,
 * the programming tools and the download caches. SSH and GPG keys, cloud and GitHub logins, browser profiles, the
 * desktop keychain, File Lens's saved keys, other AI programs' logins, documents and other projects are not there to
 * read, so neither the AI nor any package or code it installs can take them. The project folder is the only place
 * outside the caches it may write. The network stays on: the AI needs it.
 */
export function sealArgs(o: SealOptions): string[] {
  const has = o.exists ?? existsSync; const h = o.home;
  const a = ['--die-with-parent', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--bind', '/tmp', '/tmp', '--tmpfs', '/tmp/.X11-unix'];
  if (has('/var/tmp')) a.push('--bind', '/var/tmp', '/var/tmp');
  for (const d of ['/media', '/mnt', '/run/media']) if (has(d)) a.push('--tmpfs', d);
  if (has(`/run/user/${o.uid}`)) a.push('--tmpfs', `/run/user/${o.uid}`);
  a.push('--tmpfs', h);
  const seen = new Set<string>();
  const bind = (kind: '--ro-bind' | '--bind', p: string) => { if (!isAbsolute(p) || seen.has(p) || !has(p)) return; seen.add(p); a.push(kind, p, p); };
  for (const r of SEAL_TOOLS) bind('--ro-bind', join(h, r));
  for (const r of SEAL_CACHES) bind('--bind', join(h, r));
  for (const r of SEAL_LOGIN[o.harness]) bind('--bind', join(h, r));
  for (const p of o.readOnly ?? []) bind('--ro-bind', p);
  for (const p of o.writable ?? []) bind('--bind', p);
  seen.delete(o.cwd); bind('--bind', o.cwd);
  a.push('--chdir', o.cwd);
  return a;
}
let sealWorks: boolean | undefined;
/** Whether builders can be sealed here: Linux with a working bubblewrap. Checked once. */
export function canSeal(): boolean {
  if (sealWorks !== undefined) return sealWorks;
  if (process.platform !== 'linux') return (sealWorks = false);
  try { sealWorks = spawnSync('bwrap', ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', homedir(), 'true'], { timeout: 5000 }).status === 0; } catch { sealWorks = false; }
  return sealWorks;
}
/** Every absolute path a tool server or a chosen program file needs, with symbolic links followed. */
export function sealPaths(paths: string[]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    if (!isAbsolute(p) || !existsSync(p)) continue;
    let real = p; try { real = realpathSync(p); } catch { /* keep p */ }
    for (const q of new Set([p, real])) out.push(dirname(q));
  }
  return [...new Set(out)];
}

export interface RunningAi { child: ChildProcess; stop: () => void; /** True when the job runs sealed off from the computer's private files. */ sealed: boolean; done: Promise<{ code: number | null; signal: string | null; result: Extract<AiEvent, { type: 'result' }> | null; stderr: string }> }
/** Starts the job on the chosen AI. Settings files the program needs are written into cwd first. */
export function runAi(choice: AiChoice, job: AiJob, onEvent: (e: AiEvent) => void, o: { extra?: ExtraSlot; env?: NodeJS.ProcessEnv; command?: string; seal?: { writable?: string[] } } = {}): RunningAi {
  const l = launchFor(choice, job, o.extra);
  for (const [f, text] of Object.entries(l.files)) { const p = join(job.cwd, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
  const env = { ...cleanEnv(o.env ?? process.env, choice.harness), ...l.env } as NodeJS.ProcessEnv;
  // A build is sealed off from the computer's private files wherever bubblewrap works (Linux).
  const sealed = job.mode === 'build' && !!o.seal && canSeal();
  let command = o.command ?? l.command; let args = l.args;
  if (sealed) {
    for (const k of SEAL_ENV_DROP) delete env[k];
    const servers = Object.values(job.mcp ?? {});
    const readOnly = sealPaths([...(isAbsolute(command) ? [command] : []), ...servers.flatMap((m) => [m.command, ...m.args])]);
    args = [...sealArgs({ harness: choice.harness, cwd: job.cwd, home: homedir(), uid: process.getuid?.() ?? 1000, readOnly, writable: o.seal!.writable }), '--', command, ...args];
    command = 'bwrap';
  }
  const child = spawn(command, args, { cwd: job.cwd, shell: false, stdio: ['ignore', 'pipe', 'pipe'], env, detached: process.platform !== 'win32' });
  const st = parseState(choice.harness); let result: Extract<AiEvent, { type: 'result' }> | null = null;
  const emit = (e: AiEvent) => { if (e.type === 'result') result = e; onEvent(e); };
  let buffer = ''; let stderr = '';
  child.stdout!.setEncoding('utf-8');
  child.stdout!.on('data', (chunk: string) => { buffer += chunk; let nl: number; while ((nl = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 1); for (const e of parseLine(st, line)) emit(e); } });
  child.stderr!.setEncoding('utf-8');
  child.stderr!.on('data', (c: string) => { stderr = (stderr + c).slice(-4000); });
  const done = new Promise<{ code: number | null; signal: string | null; result: Extract<AiEvent, { type: 'result' }> | null; stderr: string }>((res) => {
    child.on('error', (err) => { stderr += `\nCould not start ${harnessOf(choice.harness).name} (${o.command ?? l.command}): ${err.message}`; });
    child.on('close', (code, signal) => { if (buffer.trim()) for (const e of parseLine(st, buffer)) emit(e); for (const e of finish(st, code)) emit(e); res({ code, signal, result, stderr: stderr.trim() }); });
  });
  const stop = () => {
    const kill = (sig: NodeJS.Signals) => { try { if (child.pid && process.platform !== 'win32') process.kill(-child.pid, sig); else child.kill(sig); } catch { /* already gone */ } };
    kill('SIGTERM'); setTimeout(() => { if (child.exitCode === null && child.signalCode === null) kill('SIGKILL'); }, 5000).unref();
  };
  return { child, stop, done, sealed };
}
/** Runs a read-only job to the end and gives the answer. */
export async function askAi(choice: AiChoice, job: Omit<AiJob, 'mode'>, o: { extra?: ExtraSlot; env?: NodeJS.ProcessEnv; timeoutMs?: number; onEvent?: (e: AiEvent) => void; command?: string } = {}) {
  const t0 = Date.now();
  const r = runAi(choice, { ...job, mode: 'read' }, o.onEvent ?? (() => {}), o);
  const timer = setTimeout(() => r.stop(), o.timeoutMs ?? 15 * 60_000);
  const end = await r.done; clearTimeout(timer);
  const ok = !!end.result?.ok && !!end.result.text;
  return { ok, answer: end.result?.text || `(no answer: ${end.stderr.split('\n').slice(-3).join(' ').slice(0, 400) || `${harnessOf(choice.harness).name} ended with code ${end.code}`})`, seconds: Math.round((Date.now() - t0) / 100) / 10,
    inputTokens: end.result?.inputTokens, outputTokens: end.result?.outputTokens, costUsd: end.result?.costUsd };
}
