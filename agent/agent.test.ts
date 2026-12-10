import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LS = '/usr/bin/ls';
const hasRizin = (() => { try { execFileSync('rizin', ['-v']); return true; } catch { return false; } })();
const out = mkdtempSync(join(tmpdir(), 'fl-agent-'));
const bin = join(out, 'filelens.mjs');

beforeAll(() => { execFileSync('node', [join(__dirname, '..', 'scripts', 'build-agent.mjs'), out]); }, 120_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

function cli(...args: string[]): { code: number; stdout: string; stderr: string } {
  try { return { code: 0, stdout: execFileSync('node', [bin, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 }), stderr: '' }; }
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
    p = spawn('node', [bin, 'mcp']);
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
