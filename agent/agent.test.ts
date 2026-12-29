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
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LS = '/usr/bin/ls';
const hasRizin = (() => { try { execFileSync('rizin', ['-v']); return true; } catch { return false; } })();
const out = mkdtempSync(join(tmpdir(), 'fl-agent-'));
const bin = join(out, 'filelens.mjs');
// A home of its own: what these tests look at is kept there, not in the home of whoever runs them.
const home = join(out, 'home'), env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share') };
mkdirSync(home);

beforeAll(() => { execFileSync('node', [join(__dirname, '..', 'scripts', 'build-agent.mjs'), out]); }, 120_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

function cli(...args: string[]): { code: number; stdout: string; stderr: string } {
  try { return { code: 0, stdout: execFileSync('node', [bin, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 }), stderr: '' }; }
  catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { code: x.status, stdout: x.stdout, stderr: x.stderr }; }
}

describe('command line', () => {
  it('prints help and rejects unknown commands', () => {
    expect(cli('help').stdout).toContain('filelens <command>');
    const bad = cli('nonsense');
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain('Unknown command');
  });

  it.skipIf(!existsSync(LS))('identifies ls as JSON with evidence', () => {
    const r = JSON.parse(cli('identify', LS, '--json').stdout);
    expect(r.kind).toBe('elf-exe');
    expect(r.target.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.evidence[0].id).toMatch(/^ev_[0-9a-f]{12}$/);
  });

  it('reports a missing file as an error with exit code 1', () => {
    const r = cli('program', '/no/such/file');
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Not found');
  });

  it.skipIf(!hasRizin || !existsSync(LS))('finds the getenv call sites in ls', () => {
    const r = JSON.parse(cli('uses', LS, 'getenv', '--json').stdout);
    expect(r.uses.filter((u: { kind: string }) => u.kind === 'CALL')).toHaveLength(15);
  });
});

describe.skipIf(!hasRizin || !existsSync(LS))('MCP server over stdio', () => {
  let p: ChildProcessWithoutNullStreams;
  let buf = '';
  const waiting = new Map<number, (m: Record<string, unknown>) => void>();
  const notes: Record<string, unknown>[] = [];
  let next = 1;
  const call = (method: string, params: Record<string, unknown> = {}) => new Promise<Record<string, unknown>>((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const tool = async (name: string, args: Record<string, unknown>) => {
    const m = await call('tools/call', { name, arguments: args });
    const res = m.result as { content: { text: string }[]; isError: boolean };
    return { isError: res.isError, text: res.content[0].text };
  };

  beforeAll(() => {
    p = spawn('node', [bin, 'mcp'], { env });
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const m = JSON.parse(line);
        if (m.id !== undefined && waiting.has(m.id)) { waiting.get(m.id)!(m); waiting.delete(m.id); } else notes.push(m);
      }
    });
  });
  afterAll(() => p.kill());

  it('initialises and lists File Lens tools', async () => {
    const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect((init.result as { serverInfo: { name: string } }).serverInfo.name).toBe('filelens');
    expect((init.result as { protocolVersion: string }).protocolVersion).toBe('2025-06-18');
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const list = await call('tools/list');
    const names = (list.result as { tools: { name: string; inputSchema: { type: string } }[] }).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['filelens_inspect_electron_app', 'filelens_identify', 'filelens_inspect_program', 'filelens_disassemble', 'filelens_who_uses', 'filelens_decompile']));
    expect(names.every((n) => n.startsWith('filelens_') || n.startsWith('deeplens_'))).toBe(true);
    expect(names).toEqual(expect.arrayContaining(['deeplens_new_case', 'deeplens_add', 'deeplens_verify']));
  });

  it('answers code questions on ls and keeps the analysis between calls', async () => {
    const fns = JSON.parse((await tool('filelens_functions', { path: LS, query: 'main' })).text);
    expect(fns.functions.some((f: { name: string }) => f.name === 'main')).toBe(true);
    const d = JSON.parse((await tool('filelens_disassemble', { path: LS, function: 'main', max_instructions: 50 })).text);
    expect(d.function.address).toBe('0x4da0');
    expect(d.instructions).toHaveLength(50);
    expect(d.evidence[0].operation).toBe('code-function');
    const s = JSON.parse((await tool('filelens_who_uses', { path: LS, what: 'COLUMNS', is_string: true })).text);
    expect(s.uses.map((u: { at: string }) => u.at)).toContain('0x65c9');
  }, 60_000);

  it('returns tool errors as isError results, and unknown methods as protocol errors', async () => {
    const r = await tool('filelens_disassemble', { path: LS, function: 'no_such_function' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('No function or import named');
    const bad = await call('tools/call', { name: 'nope', arguments: {} });
    expect((bad.error as { code: number }).code).toBe(-32602);
    const unknown = await call('resources/list');
    expect((unknown.error as { code: number }).code).toBe(-32601);
  }, 30_000);
});

describe.skipIf(process.platform === 'win32' || !existsSync(LS))('File Lens told to end in the middle of a Ghidra run', () => {
  const tools = join(out, 'tools'), child = join(tools, 'child'), alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const until = async (what: () => boolean) => { for (let i = 0; i < 400 && !what(); i++) await new Promise((r) => setTimeout(r, 50)); return what(); };
  const ask = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'filelens_decompile', arguments: { path: LS, function: '0x4da0', engine: 'ghidra' } } }) + '\n';
  const with_ = { ...env, PATH: `${tools}:${process.env.PATH}` }, ghidra = async () => { expect(await until(() => existsSync(child) && !!readFileSync(child, 'utf8').trim())).toBe(true); const pid = Number(readFileSync(child, 'utf8')); expect(alive(pid)).toBe(true); return pid; };
  // Stands in for Ghidra: works on and on, in a process of its own.
  beforeAll(() => { mkdirSync(tools); writeFileSync(join(tools, 'analyzeHeadless'), `#!/bin/sh\nsleep 300 &\necho $! > "${child}"\nwait\n`); chmodSync(join(tools, 'analyzeHeadless'), 0o755); });
  it.each(['mcp', 'command line'])('takes Ghidra with it (%s)', async (how) => {
    rmSync(child, { force: true }); const s = how === 'mcp' ? spawn('node', [bin, 'mcp'], { env: with_ }) : spawn('node', [bin, 'decompile', LS, '0x4da0', '--engine', 'ghidra'], { env: with_ });
    const ended = new Promise((r) => s.once('exit', (code) => r(code))); if (how === 'mcp') s.stdin.write(ask);
    const pid = await ghidra(); s.kill('SIGTERM'); expect(await ended).toBe(143); expect(alive(pid)).toBe(false);
  }, 60_000);
  it('ends by itself when the program that started it is gone', async () => {
    rmSync(child, { force: true });
    const starter = spawn('node', ['-e', `const s = require('child_process').spawn('node', [${JSON.stringify(bin)}, 'mcp'], { stdio: ['pipe', 'pipe', 'ignore'] }); s.stdin.write(${JSON.stringify(ask)}); console.log(s.pid);`], { env: with_ });
    let server = 0; starter.stdout.on('data', (d: Buffer) => { server = Number(String(d)); });
    const pid = await ghidra(); expect(alive(server)).toBe(true); starter.kill('SIGKILL');
    expect(await until(() => !alive(pid) && !alive(server))).toBe(true);
  }, 60_000);
  it('still answers when only the questions have ended', async () => {
    const s = spawn('node', [bin, 'mcp'], { env }); let text = ''; s.stdout.on('data', (d: Buffer) => { text += d; });
    const ended = new Promise((r) => s.once('exit', (code) => r(code))); s.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'filelens_functions', arguments: { path: LS } } }) + '\n');
    expect(await ended).toBe(0); expect(JSON.parse(text)).toMatchObject({ id: 7, result: { isError: false } });
  }, 60_000);
});

describe.skipIf(process.platform === 'win32' || !existsSync(LS))('a program that is replaced while it is open', () => {
  it('is read again, and only then', async () => {
    const s = spawn('node', [bin, 'mcp'], { env }), file = join(out, 'program'), lines: string[] = []; let rest = '', id = 0;
    s.stdout.on('data', (d: Buffer) => { rest += d; const all = rest.split('\n'); rest = all.pop()!; lines.push(...all); });
    const put = (bytes: Buffer) => { writeFileSync(file, bytes); return createHash('sha256').update(bytes).digest('hex'); };
    const read = async () => { const me = ++id, t0 = Date.now(); s.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: me, method: 'tools/call', params: { name: 'filelens_disassemble', arguments: { path: file, function: '0x4da0', max_instructions: 5 } } }) + '\n'); for (;;) { const l = lines.map((x) => JSON.parse(x)).find((m) => m.id === me); if (l) return { ...JSON.parse(l.result.content[0].text), ms: Date.now() - t0 }; await new Promise((r) => setTimeout(r, 5)); } };
    const one = readFileSync(LS), other = Buffer.from(one); other[other.length - 1] ^= 1; // the same size, another file
    const sha1 = put(one), a = await read(), again = await read(); expect(a.evidence[0].target.sha256).toBe(sha1); expect(again.evidence[0].target.sha256).toBe(sha1); expect(again.ms).toBeLessThan(a.ms / 2); // kept open
    const sha2 = put(other); expect((await read()).evidence[0].target.sha256).toBe(sha2); expect(sha2).not.toBe(sha1);
    s.stdin.end();
  }, 60_000);
});
