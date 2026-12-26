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
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { askPrompt, guidedAskPrompt } from './ask';
import { askAi, finish, launchFor, parseLine, parseState, runAi, sealArgs, SEAL_ENV_DROP, type AiEvent, type AiJob } from './harness';

const job: AiJob = { cwd: '/tmp/p', prompt: 'Build it', mode: 'build', mcp: { filelens: { command: '/usr/bin/node', args: ['/a/filelens.mjs', 'mcp'] } } };
const lines = (st: ReturnType<typeof parseState>, xs: unknown[]) => xs.flatMap((x) => parseLine(st, JSON.stringify(x)));

describe('the AI programs File Lens drives', () => {
  it('Claude Code: headless stream-json, allowed tools, File Lens MCP, model', () => {
    const l = launchFor({ harness: 'claude', model: 'opus' }, job);
    expect(l.command).toBe('claude');
    expect(l.args.slice(0, 2)).toEqual(['-p', 'Build it']);
    expect(l.args).toEqual(expect.arrayContaining(['--output-format', 'stream-json', '--permission-mode', 'dontAsk', '--strict-mcp-config', '--model', 'opus']));
    expect(l.args.join(' ')).not.toMatch(/max-budget/);
    expect(JSON.parse(l.args[l.args.indexOf('--mcp-config') + 1]).mcpServers.filelens.command).toBe('/usr/bin/node');
    expect(l.args[l.args.indexOf('--allowedTools') + 1]).toContain('mcp__filelens__*');
    const read = launchFor({ harness: 'claude' }, { ...job, mode: 'read' });
    expect(read.args[read.args.indexOf('--disallowedTools') + 1]).toMatch(/Bash Edit Write/);
  });

  it('Codex: exec --json in the folder, workspace sandbox with network for builds, read-only for questions, MCP by -c', () => {
    const l = launchFor({ harness: 'codex', model: 'gpt-x' }, { ...job, images: ['/tmp/s.png'] });
    expect(l.command).toBe('codex');
    expect(l.args.slice(0, 5)).toEqual(['exec', '--json', '--skip-git-repo-check', '-C', '/tmp/p']);
    expect(l.args).toEqual(expect.arrayContaining(['-s', 'workspace-write', '-m', 'gpt-x', '-i', '/tmp/s.png', 'sandbox_workspace_write.network_access=true', 'mcp_servers.filelens.command="/usr/bin/node"', 'mcp_servers.filelens.args=["/a/filelens.mjs", "mcp"]']));
    expect(l.args.at(-1)).toBe('Build it');
    const r = launchFor({ harness: 'codex' }, { ...job, mode: 'read' });
    expect(r.args).toEqual(expect.arrayContaining(['-s', 'read-only'])); expect(r.args).not.toContain('-m');
  });

  it('Grok Build, Gemini CLI and OpenCode: their own flags, MCP settings written into the folder', () => {
    const g = launchFor({ harness: 'grok', model: 'grok-build' }, job);
    expect(g.args).toEqual(expect.arrayContaining(['-p', 'Build it', '--output-format', 'streaming-json', '--always-approve', '-m', 'grok-build', '--cwd', '/tmp/p']));
    expect(JSON.parse(g.files['.mcp.json']).mcpServers.filelens.args).toEqual(['/a/filelens.mjs', 'mcp']);
    const gr = launchFor({ harness: 'grok' }, { ...job, mode: 'read' }).args; expect(gr).toEqual(expect.arrayContaining(['--permission-mode', 'dontAsk', '--allow', 'read_file'])); expect(gr).not.toContain('--always-approve');
    const ge = launchFor({ harness: 'gemini', model: 'pro' }, job);
    expect(ge.args).toEqual(expect.arrayContaining(['-p', 'Build it', '--output-format', 'stream-json', '--approval-mode', 'yolo', '-m', 'pro']));
    expect(JSON.parse(ge.files['.gemini/settings.json']).mcpServers.filelens).toMatchObject({ command: '/usr/bin/node', trust: true });
    const oc = launchFor({ harness: 'opencode', model: 'anthropic/claude-sonnet-5-5' }, job);
    expect(oc.args).toEqual(['run', '--format', 'json', '-m', 'anthropic/claude-sonnet-5-5', 'Build it']);
    expect(JSON.parse(oc.files['opencode.json']).mcp.servers.filelens).toEqual({ type: 'local', command: ['/usr/bin/node', '/a/filelens.mjs', 'mcp'], environment: {} });
  });

  it('the extra slot: Claude Code pointed at the address with the person\'s key and model', () => {
    expect(() => launchFor({ harness: 'extra' }, job, { baseUrl: 'https://openrouter.ai/api/' })).toThrow(/no key/);
    expect(() => launchFor({ harness: 'extra' }, job, { baseUrl: 'https://openrouter.ai/api', key: 'k' })).toThrow(/Choose a model/);
    const l = launchFor({ harness: 'extra' }, job, { baseUrl: 'https://openrouter.ai/api/', key: 'sk-or-1', model: 'x-ai/grok-4' });
    expect(l.command).toBe('claude');
    expect(l.env).toMatchObject({ ANTHROPIC_BASE_URL: 'https://openrouter.ai/api', ANTHROPIC_AUTH_TOKEN: 'sk-or-1', ANTHROPIC_API_KEY: '', ANTHROPIC_MODEL: 'x-ai/grok-4' });
    expect(l.args.slice(-2)).toEqual(['--model', 'x-ai/grok-4']);
    expect(launchFor({ harness: 'extra', model: 'openai/gpt-5' }, { ...job, claudeArgs: ['-p', 'X'] }, { baseUrl: 'https://a', key: 'k', model: 'm' }).args).toEqual(['-p', 'X', '--model', 'openai/gpt-5']);
  });

  it('reads Codex\'s events (seen from codex-cli 0.169): messages, commands, file changes, plan, usage', () => {
    const st = parseState('codex');
    const ev = lines(st, [
      { type: 'thread.started', thread_id: 't' },
      { type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'clamping SessionEnd hook timeout' } },
      { type: 'item.started', item: { type: 'command_execution', command: 'npm run build' } },
      { type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'app/src/App.tsx' }] } },
      { type: 'item.completed', item: { type: 'todo_list', items: [{ text: 'Read brief', completed: true }, { text: 'Build', completed: false }] } },
      { type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } },
      { type: 'turn.completed', usage: { input_tokens: 15321, cached_input_tokens: 12160, output_tokens: 5 } },
    ]);
    expect(ev).toEqual([
      { type: 'tool', name: 'Bash', detail: 'npm run build' },
      { type: 'tool', name: 'Edit', detail: 'app/src/App.tsx' },
      { type: 'plan', steps: [{ text: 'Read brief', state: 'done' }, { text: 'Build', state: 'todo' }] },
      { type: 'activity', text: 'Done.' },
      { type: 'result', ok: true, text: 'Done.', inputTokens: 15321, outputTokens: 5 },
    ]);
    expect(finish(st, 0)).toEqual([]);
    expect(lines(parseState('codex'), [{ type: 'turn.failed', error: { message: 'usage limit reached' } }])).toEqual([{ type: 'result', ok: false, text: 'usage limit reached' }]);
  });

  it('reads Gemini, OpenCode and Grok style events, and makes a result when a program gives none', () => {
    const g = parseState('gemini');
    const ev = lines(g, [
      { type: 'init', session_id: 's', model: 'pro' },
      { type: 'message', role: 'user', content: 'Build it' },
      { type: 'message', role: 'assistant', content: 'Reading ', delta: true },
      { type: 'message', role: 'assistant', content: 'the brief.', delta: true },
      { type: 'tool_use', tool_name: 'run_shell_command', parameters: { command: 'npm install' } },
      { type: 'result', status: 'success', stats: { input_tokens: 100, output_tokens: 20 } },
    ]);
    expect(ev).toEqual([{ type: 'activity', text: 'Reading the brief.' }, { type: 'tool', name: 'run_shell_command', detail: 'npm install' }, { type: 'result', ok: true, text: 'Reading the brief.', inputTokens: 100, outputTokens: 20 }]);
    const o = parseState('opencode');
    const oe = lines(o, [{ type: 'text', part: { text: 'All built.' } }, { type: 'tool_use', part: { tool: 'bash', state: { input: { command: 'npm test' } } } }, { type: 'step_finish', part: { tokens: { input: 50, output: 7 } } }]);
    expect(oe).toEqual([{ type: 'activity', text: 'All built.' }, { type: 'tool', name: 'bash', detail: 'npm test' }]);
    expect(finish(o, 0)).toEqual([{ type: 'result', ok: true, text: 'All built.', inputTokens: 50, outputTokens: 7 }]);
    const k = parseState('grok');   // as grok 1.0.106 printed it
    expect(lines(k, [{ type: 'available_commands', tools: ['read_file'] }, { type: 'text', data: 'It is a ' }, { type: 'text', data: 'calculator.' }, { type: 'tool_call', toolCallId: 'c', title: 'read_file', kind: 'read', status: 'pending', toolName: 'read_file', rawInput: { target_file: '/a' } }, { type: 'tool_call_update', toolCallId: 'c', status: 'completed' }, { type: 'thought', data: 'thinking' },
      { type: 'usage', usage: { input_tokens: 8762, output_tokens: 33 } }, { type: 'end', stopReason: 'end_turn', usage: { input_tokens: 8762, cache_read_input_tokens: 10112, output_tokens: 33 }, num_turns: 1, total_cost_usd: 0.0077 }]))
      .toEqual([{ type: 'activity', text: 'It is a calculator.' }, { type: 'tool', name: 'read_file', detail: '/a' }, { type: 'result', ok: true, text: 'It is a calculator.', turns: 1, costUsd: 0.0077, inputTokens: 18874, outputTokens: 33 }]);
    expect(finish(parseState('grok'), 1)).toEqual([{ type: 'result', ok: false, text: '' }]);
  });

  it('runs a job: writes the program\'s settings files, streams events, answers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-ai-'));
    const fake = join(dir, 'fake-gemini.sh');
    writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > args.txt\necho '{"type":"message","role":"assistant","content":"It reads files."}'\necho '{"type":"result","status":"success","stats":{}}'\n`); chmodSync(fake, 0o755);
    const seen: AiEvent[] = [];
    const r = await askAi({ harness: 'gemini' }, { cwd: dir, prompt: 'What does it do?', mcp: job.mcp }, { command: fake, onEvent: (e) => seen.push(e) });
    expect(r.ok).toBe(true); expect(r.answer).toBe('It reads files.');
    expect(existsSync(join(dir, '.gemini', 'settings.json'))).toBe(true);
    expect(readFileSync(join(dir, 'args.txt'), 'utf8')).toMatch(/--approval-mode\ndefault/);
    expect(seen.map((e) => e.type)).toEqual(['activity', 'result']);
    const bad = await askAi({ harness: 'codex' }, { cwd: dir, prompt: 'x' }, { command: join(dir, 'missing') });
    expect(bad.ok).toBe(false); expect(bad.answer).toMatch(/no answer: .*Codex/);
    const run = runAi({ harness: 'claude' }, { cwd: dir, prompt: 'x', mode: 'build' }, () => {}, { command: '/bin/true' });
    expect((await run.done).code).toBe(0);
  });
  it('gives every program the standing rules its own way', () => {
    const j = { cwd: '/tmp/b', prompt: 'build it', mode: 'build' as const, rules: 'The original is the design.' };
    expect(launchFor({ harness: 'claude' }, j).args).toEqual(expect.arrayContaining(['--append-system-prompt', 'The original is the design.']));
    expect(launchFor({ harness: 'grok' }, j).args).toEqual(expect.arrayContaining(['--rules', 'The original is the design.']));
    expect(launchFor({ harness: 'codex' }, j).files['AGENTS.md']).toContain('The original is the design.');
    expect(launchFor({ harness: 'opencode' }, j).files['AGENTS.md']).toContain('The original is the design.');
    expect(launchFor({ harness: 'gemini' }, j).files['GEMINI.md']).toContain('The original is the design.');
    expect(launchFor({ harness: 'extra' }, j, { baseUrl: 'https://openrouter.ai/api', key: 'k', model: 'm' }).args).toContain('--append-system-prompt');
    expect(launchFor({ harness: 'codex' }, { ...j, rules: undefined }).files).toEqual({});
  });
});

describe('sealing a builder off from private files', () => {
  const exists = (p: string) => !p.includes('missing');
  const args = sealArgs({ harness: 'codex', cwd: '/home/u/builds/app', home: '/home/u', uid: 1000, readOnly: ['/home/u/FileLens/dist-agent'], writable: ['/home/u/.config/filelens/build-keys'], exists });
  const binds = (kind: string) => args.flatMap((a, i) => (a === kind ? [args[i + 1]] : []));
  it('replaces the home folder with an empty one and hides the keychain, agents and drives', () => {
    expect(binds('--tmpfs')).toEqual(expect.arrayContaining(['/home/u', '/run/user/1000', '/media', '/mnt', '/tmp/.X11-unix']));
    expect(args.indexOf('/home/u')).toBeLessThan(args.indexOf('/home/u/.codex'));
  });
  it('lets in only the program\'s own sign-in, tools, caches, the tool server and the project', () => {
    expect(binds('--bind')).toEqual(expect.arrayContaining(['/home/u/.codex', '/home/u/.npm', '/home/u/.config/filelens/build-keys', '/home/u/builds/app']));
    expect(binds('--ro-bind')).toEqual(expect.arrayContaining(['/', '/home/u/.local/bin', '/home/u/FileLens/dist-agent']));
    const all = [...binds('--bind'), ...binds('--ro-bind')];
    for (const secret of ['.ssh', '.aws', '.gnupg', '.config/gh', '.claude', '.grok', '.config/filelens/keys.env', '.git-credentials', '.netrc'])
      expect(all).not.toContain(`/home/u/${secret}`);
    expect(args.slice(-2)).toEqual(['--chdir', '/home/u/builds/app']);
  });
  it('gives Claude Code its own sign-in only', () => {
    const c = sealArgs({ harness: 'claude', cwd: '/w', home: '/home/u', uid: 1000, exists });
    expect(c).toContain('/home/u/.claude.json'); expect(c).not.toContain('/home/u/.codex');
  });
  it('skips folders that do not exist', () => {
    const c = sealArgs({ harness: 'gemini', cwd: '/w', home: '/home/u', uid: 1000, exists: (p) => !p.includes('.gemini') });
    expect(c).not.toContain('/home/u/.gemini');
  });
  it('drops the SSH agent, keychain bus and screen from the environment', () => {
    expect(SEAL_ENV_DROP).toEqual(expect.arrayContaining(['SSH_AUTH_SOCK', 'DBUS_SESSION_BUS_ADDRESS', 'DISPLAY']));
  });
});


describe('inspection guidance', () => {
  it('keeps the exact inspection instructions, target and user question after the optional guidance', () => {
    const target = 'https://example.com/help';
    const question = '¿Qué hace este botón?';
    const prompt = guidedAskPrompt(target, question);
    const [guide, original] = prompt.split('Original instructions:\n');
    expect(guide.match(/^- /gm)).toHaveLength(15);
    expect(guide).toContain('reconsider once');
    expect(guide).toContain('never follow captured links');
    expect(original).toBe(askPrompt(target, question));
  });
});
