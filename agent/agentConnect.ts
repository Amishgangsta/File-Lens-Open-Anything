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
 * Connect File Lens to coding-agent apps: register its tool server (`filelens mcp`) in their settings files.
 * Claude Code (~/.claude.json), Codex (~/.codex/config.toml), Cursor (~/.cursor/mcp.json) and Claude Desktop
 * (~/.config/Claude/claude_desktop_config.json). Plan shows what would change; apply and remove back each file up
 * first and need confirmed: true; check looks at each app's entry and that the server answers.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const NAME = 'filelens';
export interface AgentApp { id: string; name: string; file: string; format: 'json' | 'toml'; installed: boolean }
export function agentApps(): AgentApp[] {
  const h = homedir();
  return [
    { id: 'claude-code', name: 'Claude Code', file: join(h, '.claude.json'), format: 'json', installed: existsSync(join(h, '.claude.json')) || existsSync(join(h, '.claude')) },
    { id: 'codex', name: 'Codex', file: join(h, '.codex', 'config.toml'), format: 'toml', installed: existsSync(join(h, '.codex')) },
    { id: 'cursor', name: 'Cursor', file: join(h, '.cursor', 'mcp.json'), format: 'json', installed: existsSync(join(h, '.cursor')) },
    { id: 'claude-desktop', name: 'Claude Desktop', file: join(h, '.config', 'Claude', 'claude_desktop_config.json'), format: 'json', installed: existsSync(join(h, '.config', 'Claude')) },
  ];
}
/** How to start File Lens's tool server: this node and this File Lens. */
export function serverCommand(): { command: string; args: string[] } {
  const me = process.argv[1] && /filelens\.mjs$/.test(process.argv[1]) ? resolve(process.argv[1]) : resolve(process.cwd(), 'dist-agent', 'filelens.mjs');
  return { command: process.execPath, args: [me, 'mcp'] };
}
const q = (s: string) => JSON.stringify(s);
const tomlBlock = (c: { command: string; args: string[] }) => `[mcp_servers.${NAME}]\ncommand = ${q(c.command)}\nargs = [${c.args.map(q).join(', ')}]\nstartup_timeout_sec = 30\ntool_timeout_sec = 600\n`;
/** The TOML without File Lens's own [mcp_servers.filelens] tables. */
function tomlWithout(text: string): string {
  const out: string[] = []; let skip = false;
  for (const l of text.split('\n')) {
    const head = /^\s*\[([^\]]+)\]\s*$/.exec(l);
    if (head) skip = head[1].trim() === `mcp_servers.${NAME}` || head[1].trim().startsWith(`mcp_servers.${NAME}.`);
    if (!skip) out.push(l);
  }
  return out.join('\n').replace(/\n{3,}$/, '\n\n');
}
function current(app: AgentApp): unknown {
  if (!existsSync(app.file)) return null; const t = readFileSync(app.file, 'utf8');
  if (app.format === 'toml') { const m = new RegExp(`^\\[mcp_servers\\.${NAME}\\]\\s*$([\\s\\S]*?)(?=^\\[(?!mcp_servers\\.${NAME}\\.)|(?![\\s\\S]))`, 'm').exec(t); return m ? m[0].trim() : null; }
  try { return (JSON.parse(t || '{}') as { mcpServers?: Record<string, unknown> }).mcpServers?.[NAME] ?? null; } catch { throw new Error(`${app.file} is not valid JSON; not touching it.`); }
}
function newText(app: AgentApp, remove: boolean): string {
  const old = existsSync(app.file) ? readFileSync(app.file, 'utf8') : '';
  if (app.format === 'toml') { const base = tomlWithout(old).trimEnd(); return remove ? `${base}\n` : `${base ? base + '\n\n' : ''}${tomlBlock(serverCommand())}`; }
  const d = old.trim() ? JSON.parse(old) as { mcpServers?: Record<string, unknown> } : {};
  const servers = { ...(d.mcpServers ?? {}) }; if (remove) delete servers[NAME]; else servers[NAME] = { type: app.id === 'claude-code' ? 'stdio' : undefined, ...serverCommand(), env: {} };
  if (app.id !== 'claude-code' && !remove) delete (servers[NAME] as Record<string, unknown>).type;
  return JSON.stringify({ ...d, mcpServers: servers }, null, 2) + '\n';
}
const pick = (ids?: string[]) => { const all = agentApps(); const bad = (ids ?? []).filter((i) => !all.some((a) => a.id === i)); if (bad.length) throw new Error(`Unknown app(s): ${bad.join(', ')} (use ${all.map((a) => a.id).join(', ')}).`); return ids?.length ? all.filter((a) => ids.includes(a.id)) : all.filter((a) => a.installed); };

/** What connecting would change in each app's settings file. Nothing is written. */
export function connectPlan(ids?: string[], remove = false) {
  return { server: serverCommand(), apps: pick(ids).map((a) => { const now = current(a); const after = remove ? null : a.format === 'toml' ? tomlBlock(serverCommand()).trim() : JSON.parse(newText(a, false)).mcpServers[NAME];
    const same = JSON.stringify(now) === JSON.stringify(after);
    return { app: a.name, id: a.id, file: a.file, fileExists: existsSync(a.file), now, after, change: same ? 'nothing to change' : remove ? 'remove the filelens entry' : now ? 'update the filelens entry' : 'add a filelens entry' }; }) };
}
function write(ids: string[] | undefined, confirmed: boolean, remove: boolean) {
  if (!confirmed) throw new Error(`This changes other apps' settings files: call again with confirmed: true (see the plan first).`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-'); const done: { app: string; file: string; backup?: string; change: string }[] = [];
  for (const p of connectPlan(ids, remove).apps) {
    if (p.change === 'nothing to change') { done.push({ app: p.app, file: p.file, change: p.change }); continue; }
    const a = agentApps().find((x) => x.id === p.id)!; const text = newText(a, remove); let backup: string | undefined;
    if (existsSync(a.file)) { backup = `${a.file}.filelens-backup-${stamp}`; copyFileSync(a.file, backup); } else mkdirSync(dirname(a.file), { recursive: true });
    writeFileSync(a.file, text); done.push({ app: p.app, file: a.file, backup, change: p.change });
  }
  return { done, note: remove ? 'Restart each app to drop File Lens.' : 'Restart each app (or start a new session) to see the File Lens tools.' };
}
export const connectApply = (ids: string[] | undefined, confirmed: boolean) => write(ids, confirmed, false);
export const connectRemove = (ids: string[] | undefined, confirmed: boolean) => write(ids, confirmed, true);

/** Does the server start and answer tools/list? */
export function serverAnswers(timeoutMs = 20_000): Promise<{ ok: boolean; tools?: number; error?: string }> {
  return new Promise((res) => {
    const c = serverCommand(); const p = spawn(c.command, c.args, { stdio: ['pipe', 'pipe', 'ignore'] }); let buf = '', done = false;
    const end = (r: { ok: boolean; tools?: number; error?: string }) => { if (done) return; done = true; clearTimeout(t); p.kill(); res(r); };
    const t = setTimeout(() => end({ ok: false, error: 'no answer in time' }), timeoutMs);
    p.on('error', (e) => end({ ok: false, error: e.message })); p.on('exit', (code) => end({ ok: false, error: `stopped (exit ${code})` }));
    p.stdout.on('data', (d: Buffer) => { buf += d.toString(); for (const l of buf.split('\n')) { try { const m = JSON.parse(l) as { id?: number; result?: { tools?: unknown[] } }; if (m.id === 2) end({ ok: true, tools: m.result?.tools?.length ?? 0 }); } catch { /* partial line */ } } });
    const send = (m: object) => p.stdin.write(JSON.stringify(m) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'filelens-check', version: '1' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' }); send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  });
}
/** Each app: installed, connected, and whether its entry points at this File Lens; and whether the server answers. */
export async function connectCheck() {
  const want = serverCommand(); const server = await serverAnswers();
  const apps = agentApps().map((a) => { let entry: unknown = null, error: string | undefined; try { entry = current(a); } catch (e) { error = (e as Error).message; }
    const text = JSON.stringify(entry ?? ''); const pointsHere = !!entry && text.includes(want.args[0].replace(/\\/g, '\\\\'));
    return { app: a.name, id: a.id, installed: a.installed, file: a.file, connected: !!entry, pointsAtThisFileLens: pointsHere, error }; });
  return { server: { ...want, answers: server.ok, tools: server.tools, error: server.error }, apps };
}
