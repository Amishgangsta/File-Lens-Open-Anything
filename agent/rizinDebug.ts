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
 * Rizin debugger sessions: the program runs under `rizin -d`, driven over a pipe (-q0: every reply ends in a NUL).
 * The program's own output goes to a file (rz-run profile), so it never mixes with rizin's replies.
 * Rizin works by instruction (no source lines): continue, one instruction, over a call, run to the return address.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { programLoadOffset } from './gdbSession';
import { SIGNAL_NAMES } from '../src/core/coreDump';

export interface RzFrame { level: number; address: string; fileAddress?: string; function?: string; library?: string }
export interface RzStatus {
  id: string; alive: boolean; program: string; args: string[]; pid?: number;
  state: 'not started' | 'stopped' | 'exited' | 'ended';
  stop?: { reason: string; signal?: string; meaning?: string; exitCode?: number; address?: string; fileAddress?: string; function?: string };
  loadOffset?: number; breakpoints: { address: string; fileAddress?: string; where: string }[];
  programOutput: string; recent: string[];
}

const MEANING: Record<string, string> = { SIGSEGV: 'bad memory access', SIGABRT: 'the program aborted itself', SIGFPE: 'arithmetic error (e.g. divide by zero)', SIGILL: 'illegal instruction', SIGBUS: 'bad memory alignment or a missing file page', SIGTRAP: 'trap or stop point', SIGKILL: 'killed', SIGTERM: 'asked to stop' };
const hex = (n: number | bigint) => '0x' + n.toString(16);
let counter = 0;
const sessions = new Map<string, RizinDebugSession>();

export class RizinDebugSession {
  readonly id = `rz${++counter}`;
  private proc?: ChildProcessWithoutNullStreams;
  private buf = Buffer.alloc(0); private err = '';
  private queue: { resolve: (s: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }[] = [];
  private dir = mkdtempSync(join(tmpdir(), 'filelens-rzdbg-'));
  private outFile = join(this.dir, 'program-output.txt');
  status: RzStatus;
  private passing?: string;

  constructor(program: string, args: string[] = []) {
    this.status = { id: this.id, alive: false, program, args, state: 'not started', breakpoints: [], programOutput: '', recent: [] };
    sessions.set(this.id, this);
  }

  /** Starts rizin with the program loaded and stopped at its very first instruction (the loader's). */
  async load() {
    if (this.status.args.some((a) => /[\n\r]/.test(a))) throw new Error('An argument has a line break.');
    // rz-run profile: the program's input is empty, its output goes to a file, and its arguments.
    const profile = [`stdin=/dev/null`, `stdout=${this.outFile}`, `stderr=${this.outFile}`, ...this.status.args.map((a, i) => `arg${i + 1}=${a}`)];
    const prof = join(this.dir, 'run.rz-run'); writeFileSync(prof, profile.join('\n') + '\n');
    this.proc = spawn('rizin', ['-q0', '-e', 'scr.color=0', '-e', 'scr.interactive=false', '-e', 'scr.utf8=false', '-e', 'asm.bytes=false', '-r', prof, '-d', '--', this.status.program], { stdio: 'pipe', detached: true });
    this.proc.stdout.on('data', (d: Buffer) => {
      this.buf = Buffer.concat([this.buf, d]);
      let i;
      while ((i = this.buf.indexOf(0)) >= 0) {
        const s = this.buf.subarray(0, i).toString('utf8'); this.buf = this.buf.subarray(i + 1);
        const w = this.queue.shift(); if (w) { clearTimeout(w.timer); w.resolve(s); }
      }
    });
    this.proc.stderr.on('data', (d: Buffer) => { this.err += d.toString('utf8'); });
    const fail = (why: string) => { this.status.alive = false; for (const w of this.queue.splice(0)) { clearTimeout(w.timer); w.reject(new Error(why)); } };
    this.proc.on('error', (e) => fail(`Could not start rizin: ${e.message}`));
    this.proc.on('exit', (code) => fail(`rizin stopped (exit ${code}).`));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('rizin did not start the program within 60 seconds.')), 60_000);
      this.queue.push({ resolve: () => resolve(), reject, timer });
    });
    this.status.alive = true;
    const m = /Process with PID (\d+) started/.exec(this.err);
    if (!m) throw new Error(`rizin could not start the program. ${this.err.trim().split('\n').slice(-3).join(' ')}`);
    this.status.pid = Number(m[1]);
    this.status.loadOffset = programLoadOffset(this.status.program, this.status.pid);
    await this.refresh('started', true);
  }

  /** One rizin command; the reply. */
  cmd(c: string, timeoutMs = 30_000): Promise<string> {
    if (!this.status.alive || !this.proc) return Promise.reject(new Error('This debugger session has ended.'));
    if (/[\n\r\0]/.test(c)) return Promise.reject(new Error('A command must be one line.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error(`rizin did not answer within ${Math.round(timeoutMs / 1000)} s. The program may be waiting; End the session to stop it.`)); }, timeoutMs);
      this.queue.push({ resolve, reject, timer });
      this.proc!.stdin.write(c + '\n');
    });
  }

  /** Any rizin command, as typed (its messages included). */
  async command(c: string, timeoutMs = 30_000) {
    const before = this.err.length;
    const output = await this.cmd(c, timeoutMs);
    await new Promise((r) => setTimeout(r, 30));
    const messages = this.err.slice(before).trim();
    if (/^(d[cs]|dk|dcu|dso)/.test(c.trim())) await this.refresh(c);
    return { output, messages };
  }

  /** Running-program address → the file's own address (as the Code view shows it), when it is inside the program. */
  toFile(a: number | string): string | undefined {
    const n = typeof a === 'string' ? parseInt(a, 16) : a;
    if (this.status.loadOffset === undefined || !Number.isFinite(n)) return undefined;
    const f = n - this.status.loadOffset; return f >= 0 && f < 0x100000000 ? hex(f) : undefined;
  }
  fromFile(a: number) { return hex(a + (this.status.loadOffset ?? 0)); }

  private async refresh(why: string, first = false) {
    await new Promise((r) => setTimeout(r, 30));
    const info = JSON.parse((await this.cmd('dij')).trim() || '{}') as { type?: string; signal?: string; signum?: number };
    const errNow = this.err;
    this.status.recent = errNow.split('\n').filter(Boolean).slice(-12);
    try { this.status.programOutput = readFileSync(this.outFile, 'utf8').slice(-64 * 1024); } catch { /* none yet */ }
    if (info.type === 'exit-pid' || info.type === 'dead') {
      // "exited with status=0x100" is the raw wait status (exit code in the second byte); "terminated with status N" is already the code
      const raw = [...errNow.matchAll(/Process exited with status=(0x[0-9a-f]+)/gi)].pop(), term = [...errNow.matchAll(/Process terminated with status (\d+)/gi)].pop();
      const code = raw ? [raw[0], String((Number(raw[1]) >> 8) & 0xff)] : term;
      const killed = [...errNow.matchAll(/killed by signal (\d+)/gi)].pop();
      this.status.state = 'exited';
      const sigEnd = this.passing ?? (killed ? SIGNAL_NAMES[Number(killed[1])] : undefined);
      this.status.stop = sigEnd ? { reason: 'killed by a signal', signal: sigEnd, meaning: MEANING[sigEnd] } : killed ? { reason: 'killed by a signal', signal: SIGNAL_NAMES[Number(killed[1])] ?? `signal ${killed[1]}`, meaning: MEANING[SIGNAL_NAMES[Number(killed[1])] ?? ''] }
        : { reason: 'exited normally', exitCode: code ? Number(code[1]) : undefined };
      return;
    }
    const regs = await this.pcSp();
    const fn = (await this.backtrace(1))[0]?.function;
    const sig = info.signal && info.signal !== 'none' ? info.signal : undefined;
    const atBp = this.status.breakpoints.some((b) => parseInt(b.address, 16) === regs.pc);
    this.status.state = 'stopped';
    this.status.stop = {
      reason: first ? 'at the first instruction' : atBp ? 'breakpoint-hit' : sig && sig !== 'SIGTRAP' ? 'signal-received' : /^ds|^dso/.test(why) ? 'end-stepping-range' : /^dcu/.test(why) ? 'location-reached' : 'stopped',
      signal: sig && sig !== 'SIGTRAP' ? sig : undefined, meaning: sig && sig !== 'SIGTRAP' ? MEANING[sig] : undefined,
      address: hex(regs.pc), fileAddress: this.toFile(regs.pc), function: fn,
    };
  }

  private async pcSp() {
    const s = (await this.cmd('drj PC SP')).trim();
    const o = Object.assign({}, ...(JSON.parse(`[${s}]`) as Record<string, number>[])) as Record<string, number>;
    const [pc, sp] = Object.values(o); return { pc: Number(pc), sp: Number(sp) };
  }
  /** Stop point at a name (function, import) or at a Code-view address. */
  async breakAt(where: string | number) {
    const tries = typeof where === 'number' ? [this.fromFile(where)] : /^0x[0-9a-f]+$/i.test(where) ? [this.fromFile(parseInt(where, 16))] : [where, `sym.${where}`, `sym.imp.${where}`];
    for (const t of tries) {
      if (/[\s;|`>@]/.test(t)) throw new Error(`Not a name or address: ${t}`);
      const before = await this.list();
      await this.cmd(`db @ ${t}`);
      const after = await this.list();
      const added = after.find((a) => !before.includes(a));
      if (added !== undefined) {
        const b = { address: hex(added), fileAddress: this.toFile(added), where: typeof where === 'number' ? hex(where) : where };
        this.status.breakpoints.push(b); return b;
      }
      // already a stop point there
      const at = Number((await this.cmd(`?vi ${t}`)).trim());
      if (at > 0 && before.includes(at)) return this.status.breakpoints.find((b) => parseInt(b.address, 16) === at);
    }
    throw new Error(`No function or address "${typeof where === 'number' ? hex(where) : where}" in the running program. Library functions are known once the libraries have loaded (stop at main first).`);
  }
  private async list() { return ((JSON.parse((await this.cmd('dblj')).trim() || '[]') as { addr: number }[]).map((b) => Number(b.addr))); }

  async start(how: 'first' | 'main' | 'run') {
    if (how === 'first') return;
    if (how === 'main') {
      const had = this.status.breakpoints.length;
      const b = await this.breakAt('main').catch(() => undefined);
      await this.command('dc', 120_000);
      // the stop point at main was only for starting
      if (b && this.status.breakpoints.length > had && !this.status.breakpoints.slice(0, had).some((x) => x.address === b.address)) { await this.cmd(`db- @ ${b.address}`); this.status.breakpoints = this.status.breakpoints.filter((x) => x !== b); }
      return;
    }
    await this.command('dc', 120_000);
  }

  /** continue / stepi (one instruction) / over (one instruction, calls run through) / finish (run to the return address). */
  async action(a: 'continue' | 'stepi' | 'over' | 'finish') {
    if (this.status.state !== 'stopped') throw new Error(`The program is ${this.status.state}.`);
    if (a === 'continue') {
      // after a crash signal, continuing delivers it (as the program would see it without a debugger)
      const sig = this.status.stop?.signal; const num = sig ? Object.entries(SIGNAL_NAMES).find(([, n]) => n === sig)?.[0] : undefined;
      if (!num) return this.command('dc', 120_000);
      // rizin 0.9 keeps stopping at the same crash; "skip" lets the signal end the program
      this.passing = sig;
      await this.cmd(`dko ${num} skip`);
      return this.command('dc', 120_000);
    }
    if (a === 'stepi') return this.command('ds');
    if (a === 'over') return this.command('dso');
    const bt = await this.backtrace(2);
    if (!bt[1]) throw new Error('No caller to return to.');
    return this.command(`dcu ${bt[1].address}`, 120_000);
  }

  async registers() {
    return (await this.cmd('dr')).split('\n').map((l) => /^(\S+)\s*=\s*(0x[0-9a-f]+)/i.exec(l.trim())).filter((m): m is RegExpExecArray => !!m).map((m) => ({ name: m[1], value: m[2] }));
  }
  async backtrace(max = 32): Promise<RzFrame[]> {
    const fr = JSON.parse((await this.cmd('dbtj')).trim() || '[]') as { idx: number; pc: number; desc?: string }[];
    const out: RzFrame[] = fr.slice(0, max).map((f) => ({ level: f.idx, address: hex(f.pc), fileAddress: this.toFile(f.pc), function: f.desc && !/^section\./.test(f.desc) ? f.desc.split(' ')[0].replace(/^sym\./, '') : undefined }));
    // frames outside the program: name the library they are in
    if (out.some((f) => !f.function)) {
      const maps = JSON.parse((await this.cmd('dmj')).trim() || '[]') as { addr: number; addr_end: number; file?: string; name?: string }[];
      for (const f of out) if (!f.function) { const pc = parseInt(f.address, 16); const m = maps.find((x) => pc >= x.addr && pc < x.addr_end); if (m) f.library = m.file || m.name; }
    }
    return out;
  }
  async disassemble(count = 20, at?: number) {
    const where = at !== undefined ? hex(at) : this.status.stop?.address;
    if (!where) return [];
    const ops = JSON.parse((await this.cmd(`pdj ${Math.min(200, count)} @ ${where}`)).trim() || '[]') as { offset: number; disasm?: string; opcode?: string }[];
    return ops.map((o) => ({ address: hex(o.offset), fileAddress: this.toFile(o.offset), text: o.disasm ?? o.opcode ?? '' }));
  }
  async memory(address: string, length = 64) {
    if (!/^0x[0-9a-f]+$/i.test(address)) throw new Error('Address must be 0x…');
    const n = Math.min(4096, Math.max(1, length));
    return [{ begin: address, contents: (await this.cmd(`p8 ${n} @ ${address}`)).trim() }];
  }
  async maps() {
    return (JSON.parse((await this.cmd('dmj')).trim() || '[]') as { name: string; addr: number; addr_end: number; perm: string; file?: string }[])
      .map((m) => ({ start: hex(m.addr), end: hex(m.addr_end), perm: m.perm, name: m.name }));
  }

  /** Stops the program and rizin, and removes the session's files. */
  async end() {
    sessions.delete(this.id);
    if (this.status.alive) { try { await this.cmd('dk 9', 5000); } catch { /* gone */ } try { this.proc?.stdin.write('q!\n'); } catch { /* gone */ } }
    await new Promise((r) => setTimeout(r, 200));
    if (this.proc?.pid) { try { process.kill(-this.proc.pid, 'SIGKILL'); } catch { /* already ended */ } }
    if (this.status.pid) { try { process.kill(this.status.pid, 'SIGKILL'); } catch { /* already ended */ } }
    this.status.alive = false; if (this.status.state !== 'exited') this.status.state = 'ended';
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export const rizinDebugSessions = {
  get: (id: string) => { const s = sessions.get(id); if (!s) throw new Error(`No Rizin debugger session ${id}. Open sessions: ${[...sessions.keys()].join(', ') || 'none'}.`); return s; },
  all: () => [...sessions.values()],
  async begin(program: string, args: string[] = [], how: 'first' | 'main' | 'run' | 'no' = 'main', breakpoints: (string | number)[] = []) {
    const s = new RizinDebugSession(program, args);
    try {
      await s.load();
      if (how === 'main') await s.start('main');
      for (const b of breakpoints) await s.breakAt(b);
      if (how === 'run') await s.start('run');
      return s;
    } catch (e) { await s.end(); throw e; }
  },
  async endAll() { for (const s of [...sessions.values()]) await s.end(); },
};
