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
 * GDB debugger sessions (Linux). GDB runs in its machine interface (MI3) with no init files, auto-loaded scripts off,
 * pagination and confirmations off. Each session keeps GDB alive between calls: start a program (paused at its first
 * instruction, at main, or running), stop points by function name, file:line or the Code view's address, step, next,
 * step one instruction, continue, finish, and read registers, memory, the call chain and disassembly. Any GDB command
 * can also be run. Addresses are given both as the running program's and as the file's own (the Code view's), using
 * the load offset read from /proc/<pid>/maps.
 * Running a program runs its code: the app asks first; agent clients approve each tool call.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';

// ── MI output parsing ─────────────────────────────────────────────────────

export type MiValue = string | MiValue[] | { [k: string]: MiValue };
export interface MiRecord { kind: 'result' | 'exec' | 'status' | 'notify' | 'console' | 'target' | 'log' | 'program'; token?: number; class?: string; data?: Record<string, MiValue>; text?: string }

/** Parses one line of GDB/MI output. Lines that are not MI are the program's own output. */
export function parseMiLine(line: string): MiRecord | undefined {
  if (line === '(gdb) ' || line === '(gdb)') return undefined;
  const m = /^(\d*)([\^*+=~@&])(.*)$/.exec(line);
  if (!m) return { kind: 'program', text: line };
  const token = m[1] ? Number(m[1]) : undefined, sym = m[2], rest = m[3];
  if (sym === '~' || sym === '@' || sym === '&') return { kind: sym === '~' ? 'console' : sym === '@' ? 'target' : 'log', text: parseCString(rest, 0)[0] };
  const comma = rest.indexOf(',');
  const cls = comma < 0 ? rest : rest.slice(0, comma);
  const data = comma < 0 ? {} : parseTuple(`{${rest.slice(comma + 1)}}`, 0)[0] as Record<string, MiValue>;
  return { kind: sym === '^' ? 'result' : sym === '*' ? 'exec' : sym === '+' ? 'status' : 'notify', token, class: cls, data };
}
function parseCString(s: string, i: number): [string, number] {
  if (s[i] !== '"') return [s, s.length];
  let out = ''; i++;
  while (i < s.length && s[i] !== '"') {
    if (s[i] === '\\') { const c = s[++i]; if (c === 'n') out += '\n'; else if (c === 't') out += '\t'; else if (c === 'r') out += '\r'; else if (/[0-7]/.test(c)) { const oct = s.slice(i, i + 3); out += String.fromCharCode(parseInt(oct, 8)); i += 2; } else out += c; i++; }
    else out += s[i++];
  }
  return [out, i + 1];
}
function parseValue(s: string, i: number): [MiValue, number] {
  if (s[i] === '"') return parseCString(s, i);
  if (s[i] === '{') return parseTuple(s, i);
  if (s[i] === '[') {
    const arr: MiValue[] = []; i++;
    while (i < s.length && s[i] !== ']') {
      if (s[i] === ',') { i++; continue; }
      const eq = /^[\w-]+=/.exec(s.slice(i, i + 64));
      if (eq) { const [v, j] = parseValue(s, i + eq[0].length); arr.push(v); i = j; } else { const [v, j] = parseValue(s, i); arr.push(v); i = j; }
    }
    return [arr, i + 1];
  }
  const m = /^[^,}\]]*/.exec(s.slice(i))!; return [m[0], i + m[0].length];
}
function parseTuple(s: string, i: number): [Record<string, MiValue>, number] {
  const out: Record<string, MiValue> = {}; i++;
  while (i < s.length && s[i] !== '}') {
    if (s[i] === ',') { i++; continue; }
    const eq = s.indexOf('=', i); const key = s.slice(i, eq);
    const [v, j] = parseValue(s, eq + 1); out[key] = v; i = j;
  }
  return [out, i + 1];
}
const str = (v: MiValue | undefined) => (typeof v === 'string' ? v : undefined);

// ── sessions ──────────────────────────────────────────────────────────────

export interface GdbFrame { level: number; address: string; fileAddress?: string; function?: string; file?: string; line?: number; library?: string }
export interface GdbStatus {
  id: string; alive: boolean; program?: string; args: string[]; pid?: number;
  state: 'not started' | 'running' | 'stopped' | 'exited';
  stop?: { reason: string; signal?: string; meaning?: string; exitCode?: number; breakpoint?: string; frame?: GdbFrame };
  loadOffset?: number; breakpoints: { number: string; where: string; address?: string; hits: number }[];
  programOutput: string; recent: string[];
}

let nextId = 1;
const sessions = new Map<string, GdbSession>();

/** A running Linux program's load offset (PIE): its first mapping in /proc/<pid>/maps minus its first load address. */
export function programLoadOffset(program: string, pid: number): number | undefined {
  try {
    const prog = realpathSync(program);
    const maps = readFileSync(`/proc/${pid}/maps`, 'utf8').split('\n');
    const first = maps.map((l) => l.split(/\s+/)).find((p) => p[5] === prog && p[2] === '00000000');
    if (!first) return undefined;
    const start = parseInt(first[0].split('-')[0], 16);
    const b = readFileSync(prog); const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const wide = b[4] === 2, le = b[5] === 1;
    const phoff = wide ? Number(dv.getBigUint64(32, le)) : dv.getUint32(28, le);
    const phent = dv.getUint16(wide ? 54 : 42, le), phnum = dv.getUint16(wide ? 56 : 44, le);
    let firstLoad = 0;
    for (let i = 0; i < phnum; i++) { const o = phoff + i * phent; if (dv.getUint32(o, le) === 1) { firstLoad = wide ? Number(dv.getBigUint64(o + 16, le)) : dv.getUint32(o + 8, le); break; } }
    return start - (firstLoad - (firstLoad % 4096));
  } catch { return undefined; }
}

export class GdbSession {
  readonly id = `gdb-${nextId++}`;
  private proc: ChildProcessWithoutNullStreams;
  private buf = '';
  private token = 1;
  private waiters = new Map<number, (r: MiRecord, console: string) => void>();
  private consoleFor = new Map<number, string>();
  private current?: number;
  private stopWaiters: (() => void)[] = [];
  status: GdbStatus;

  constructor(public gdbPath = 'gdb') {
    this.status = { id: this.id, alive: true, args: [], state: 'not started', breakpoints: [], programOutput: '', recent: [] };
    this.proc = spawn(gdbPath, ['--interpreter=mi3', '-nx', '-nh', '-q', '-iex', 'set auto-load off', '-iex', 'set debuginfod enabled off', '-iex', 'set pagination off', '-iex', 'set confirm off', '-iex', 'set width 0', '-iex', 'set height 0'], { stdio: 'pipe', detached: true });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d: string) => { this.buf += d; let n; while ((n = this.buf.indexOf('\n')) >= 0) { const line = this.buf.slice(0, n).replace(/\r$/, ''); this.buf = this.buf.slice(n + 1); this.onLine(line); } });
    this.proc.stderr.on('data', (d: Buffer) => this.note(`gdb: ${d.toString().trim()}`));
    this.proc.on('exit', () => { this.status.alive = false; for (const w of this.waiters.values()) w({ kind: 'result', class: 'error', data: { msg: 'GDB ended.' } }, ''); this.waiters.clear(); this.wakeStops(); sessions.delete(this.id); });
    sessions.set(this.id, this);
  }
  private note(s: string) { this.status.recent.push(s); if (this.status.recent.length > 200) this.status.recent.splice(0, this.status.recent.length - 200); }
  private wakeStops() { const w = this.stopWaiters; this.stopWaiters = []; for (const f of w) f(); }
  private onLine(line: string) {
    const r = parseMiLine(line); if (!r) return;
    if (r.kind === 'program') { this.status.programOutput = (this.status.programOutput + line + '\n').slice(-65536); return; }
    if (r.kind === 'console' || r.kind === 'log') { if (this.current !== undefined) this.consoleFor.set(this.current, (this.consoleFor.get(this.current) ?? '') + (r.text ?? '')); return; }
    if (r.kind === 'target') { this.status.programOutput = (this.status.programOutput + (r.text ?? '')).slice(-65536); return; }
    if (r.kind === 'exec') {
      if (r.class === 'running') this.status.state = 'running';
      if (r.class === 'stopped') { this.onStopped(r.data ?? {}); this.wakeStops(); }
      return;
    }
    if (r.kind === 'notify') {
      if (r.class === 'thread-group-started') this.status.pid = Number(str(r.data?.pid));
      if (r.class === 'thread-group-exited') { this.status.state = 'exited'; if (str(r.data?.['exit-code']) !== undefined) this.status.stop = { reason: 'exited', exitCode: parseInt(str(r.data?.['exit-code'])!, 8) }; } // the *stopped record that follows wakes the waiters
      if (r.class === 'breakpoint-modified' || r.class === 'breakpoint-created') this.updateBreakpoint(r.data?.bkpt as Record<string, MiValue>);
      if (r.class === 'breakpoint-deleted') this.status.breakpoints = this.status.breakpoints.filter((b) => b.number !== str(r.data?.id));
      return;
    }
    if (r.kind === 'result' && r.token !== undefined) {
      const w = this.waiters.get(r.token); if (w) { this.waiters.delete(r.token); w(r, this.consoleFor.get(r.token) ?? ''); this.consoleFor.delete(r.token); }
    }
  }
  private updateBreakpoint(b?: Record<string, MiValue>) {
    if (!b) return;
    const row = { number: str(b.number) ?? '?', where: str(b['original-location']) ?? str(b.func) ?? str(b.addr) ?? '?', address: str(b.addr), hits: Number(str(b.times) ?? 0) };
    const i = this.status.breakpoints.findIndex((x) => x.number === row.number);
    if (i >= 0) this.status.breakpoints[i] = row; else this.status.breakpoints.push(row);
  }
  private frameOf(f?: Record<string, MiValue>): GdbFrame | undefined {
    if (!f) return undefined;
    const address = str(f.addr) ?? '?';
    return { level: Number(str(f.level) ?? 0), address, fileAddress: this.toFile(address), function: str(f.func), file: str(f.fullname) ?? str(f.file), line: str(f.line) ? Number(str(f.line)) : undefined, library: str(f.from) };
  }
  private onStopped(d: Record<string, MiValue>) {
    const reason = str(d.reason) ?? 'stopped';
    if (reason.startsWith('exited')) { this.status.state = 'exited'; this.status.stop = { reason: reason === 'exited-normally' ? 'exited normally' : reason === 'exited-signalled' ? 'killed by a signal' : 'exited', exitCode: str(d['exit-code']) !== undefined ? parseInt(str(d['exit-code'])!, 8) : reason === 'exited-normally' ? 0 : undefined, signal: str(d['signal-name']) }; return; }
    this.status.state = 'stopped';
    this.status.stop = { reason, signal: str(d['signal-name']), meaning: str(d['signal-meaning']), breakpoint: str(d.bkptno), frame: this.frameOf(d.frame as Record<string, MiValue>) };
    if (this.status.loadOffset === undefined && this.status.pid) this.readLoadOffset();
    if (this.status.stop.frame) this.status.stop.frame.fileAddress = this.toFile(this.status.stop.frame.address);
  }
  /** The program's load offset (PIE): where its first mapping is, minus its first load address. */
  private readLoadOffset() { if (this.status.program && this.status.pid) this.status.loadOffset = programLoadOffset(this.status.program, this.status.pid); }
  /** Running-program address → the file's own address (as the Code view shows it), when it is inside the program. */
  toFile(addr: string): string | undefined {
    if (this.status.loadOffset === undefined || !/^0x/.test(addr)) return undefined;
    const a = parseInt(addr, 16) - this.status.loadOffset; return a >= 0 && a < 0x100000000 ? '0x' + a.toString(16) : undefined;
  }
  fromFile(addr: number) { return '0x' + (addr + (this.status.loadOffset ?? 0)).toString(16); }

  /** Sends one MI command; resolves with its result record and the console text it printed. */
  mi(cmd: string, timeoutMs = 30000): Promise<{ ok: boolean; data: Record<string, MiValue>; console: string; error?: string }> {
    if (!this.status.alive) return Promise.resolve({ ok: false, data: {}, console: '', error: 'GDB is not running.' });
    const t = this.token++;
    this.note(`> ${cmd}`);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waiters.delete(t); resolve({ ok: false, data: {}, console: this.consoleFor.get(t) ?? '', error: `GDB did not answer within ${timeoutMs / 1000} s.` }); }, timeoutMs);
      this.waiters.set(t, (r, console) => { clearTimeout(timer); resolve({ ok: r.class !== 'error', data: r.data ?? {}, console, error: r.class === 'error' ? str(r.data?.msg) : undefined }); });
      this.current = t;
      this.proc.stdin.write(`${t}${cmd}\n`);
    });
  }
  /** Runs one GDB console command (as typed at the gdb prompt). Waits up to waitMs for the program to stop again. */
  async command(cmd: string, waitMs = 5000) {
    const quoted = '"' + cmd.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    const before = this.status.state;
    const r = await this.mi(`-interpreter-exec console ${quoted}`);
    if (r.ok && (this.status.state === 'running' || /^(r|run|c|continue|s|step|n|next|si|stepi|ni|nexti|finish|fin|until|u|advance|start|starti|jump)\b/.test(cmd.trim())) && before !== 'exited') await this.waitStop(waitMs);
    return { ok: r.ok, output: r.console.trimEnd(), error: r.error, status: this.status };
  }
  waitStop(ms: number) { if (this.status.state !== 'running') return Promise.resolve(); return new Promise<void>((res) => { const t = setTimeout(res, ms); this.stopWaiters.push(() => { clearTimeout(t); res(); }); }); }
  async load(program: string, args: string[] = []) {
    if (!existsSync(program)) throw new Error(`No such program: ${program}`);
    this.status.program = program; this.status.args = args;
    const q = (s: string) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    const r = await this.mi(`-file-exec-and-symbols ${q(program)}`); if (!r.ok) throw new Error(r.error);
    if (args.length) await this.mi(`-exec-arguments ${args.map((a) => q(a)).join(' ')}`);
    await this.mi('-gdb-set disable-randomization on');
  }
  /** Starts the program: 'first' stops at its first instruction, 'main' at main, 'run' runs to the first stop point. */
  async start(how: 'first' | 'main' | 'run' = 'main', waitMs = 10000) {
    const r = await this.mi(how === 'first' ? '-exec-run --start' : how === 'main' ? '-exec-run --start' : '-exec-run');
    if (!r.ok) throw new Error(r.error);
    await this.waitStop(waitMs);
    if (how === 'first' && this.status.stop?.frame?.function === 'main') { /* already at main */ }
    if (how === 'main' && this.status.state === 'stopped' && this.status.stop?.frame?.function !== 'main') { await this.mi('-break-insert -t main'); await this.mi('-exec-continue'); await this.waitStop(waitMs); }
    return this.status;
  }
  /** Stop point at a function name, file:line, or the file's own address (number, as in the Code view). */
  async breakAt(where: string | number, temporary = false) {
    const loc = typeof where === 'number' ? `*${this.status.state === 'not started' ? '0x' + where.toString(16) : this.fromFile(where)}` : where;
    const r = await this.mi(`-break-insert ${temporary ? '-t ' : ''}${loc}`);
    if (!r.ok) throw new Error(r.error);
    this.updateBreakpoint(r.data.bkpt as Record<string, MiValue>);
    return this.status.breakpoints;
  }
  async registers() {
    const names = (await this.mi('-data-list-register-names')).data['register-names'] as string[] | undefined;
    const vals = (await this.mi('-data-list-register-values --skip-unavailable x')).data['register-values'] as Record<string, MiValue>[] | undefined;
    return (vals ?? []).map((v) => ({ name: names?.[Number(str(v.number))] ?? str(v.number) ?? '?', value: typeof v.value === 'string' ? v.value : JSON.stringify(v.value) })).filter((r) => r.name);
  }
  async memory(address: string, length: number) {
    const r = await this.mi(`-data-read-memory-bytes ${address} ${Math.min(Math.max(1, length), 65536)}`);
    if (!r.ok) throw new Error(r.error);
    return ((r.data.memory as Record<string, MiValue>[]) ?? []).map((m) => ({ begin: str(m.begin), contents: str(m.contents) ?? '' }));
  }
  async backtrace(max = 64) {
    const r = await this.mi(`-stack-list-frames 0 ${max - 1}`);
    return ((r.data.stack as Record<string, MiValue>[]) ?? []).map((f) => this.frameOf(f)!).filter(Boolean);
  }
  async disassemble(lines = 24) {
    const r = await this.mi('-data-disassemble -a $pc -- 0');
    const ins = ((r.data.asm_insns as Record<string, MiValue>[]) ?? []).map((i) => ({ address: str(i.address) ?? '', fileAddress: this.toFile(str(i.address) ?? ''), function: str(i['func-name']), offset: str(i.offset), text: str(i.inst) ?? '' }));
    const pc = this.status.stop?.frame?.address; const at = ins.findIndex((i) => i.address === pc);
    return at < 0 ? ins.slice(0, lines) : ins.slice(Math.max(0, at - Math.floor(lines / 3)), Math.max(0, at - Math.floor(lines / 3)) + lines);
  }
  /** Ends the session: asks GDB to quit, then stops it and anything it started. */
  async end() {
    if (this.status.alive) { try { await this.mi('-gdb-exit', 3000); } catch { /* ending */ } }
    try { if (this.proc.pid) process.kill(-this.proc.pid, 'SIGKILL'); } catch { /* already gone */ }
    sessions.delete(this.id); this.status.alive = false;
    return this.status;
  }
}

export const gdbSessions = {
  get: (id: string) => { const s = sessions.get(id); if (!s) throw new Error(`No GDB session ${id}. Open sessions: ${[...sessions.keys()].join(', ') || 'none'}.`); return s; },
  all: () => [...sessions.values()],
  async begin(program: string, args: string[] = [], how?: 'first' | 'main' | 'run' | 'no', breakpoints: (string | number)[] = []) {
    const s = new GdbSession();
    try {
      await s.load(program, args);
      for (const b of breakpoints) await s.breakAt(b);
      if (how && how !== 'no') await s.start(how);
      return s;
    } catch (e) { await s.end(); throw e; }
  },
  async endAll() { for (const s of [...sessions.values()]) await s.end(); },
};
