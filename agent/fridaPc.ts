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
 * Frida on PC programs: a persistent session (electron/frida/desktop_runner.py) that starts a Linux program paused
 * under Frida (or attaches to one), loads File Lens's trace script (files, network, commands, code loading,
 * environment; hooks on any function or Code-view address, optionally changing what it returns) and any Frida
 * script, captures the program's output, then ends it.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export interface FridaHook { where: string; replaceReturn?: number }
export interface FridaPcEvent { kind: string; api: string; detail: string; count: number; first: number; last: number; stack: { address: string; codeView?: string; module?: string; symbol?: string }[]; caller?: string; codeView?: string }
export interface FridaPcStatus {
  id: string; alive: boolean; program?: string; args: string[]; pid?: number; mode?: 'spawned' | 'attached';
  state: 'starting' | 'running' | 'ended'; endReason?: string; crash?: string; crashStack?: string[]; exitCode?: number;
  hooks: { where: string; address: string; codeView?: string; changesReturn: boolean }[]; missingHooks: string[];
  events: FridaPcEvent[]; output: string; scripts: string[]; scriptMessages: { script: string; payload: unknown }[]; scriptErrors: string[];
}

/** The program's first load address in the file (page-aligned), so running addresses map to the Code view's. */
export function elfLinkBase(path: string): number {
  try {
    const b = readFileSync(realpathSync(path)); const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.readUInt32BE(0) !== 0x7f454c46) return 0;
    const wide = b[4] === 2, le = b[5] === 1;
    const phoff = wide ? Number(dv.getBigUint64(32, le)) : dv.getUint32(28, le);
    const phent = dv.getUint16(wide ? 54 : 42, le), phnum = dv.getUint16(wide ? 56 : 44, le);
    for (let i = 0; i < phnum; i++) { const o = phoff + i * phent; if (dv.getUint32(o, le) === 1) { const v = wide ? Number(dv.getBigUint64(o + 16, le)) : dv.getUint32(o + 8, le); return v - (v % 4096); } }
  } catch { /* not readable */ }
  return 0;
}

/** Frida on PC programs: hooks "name", "0x1309" (Code-view address) or "name=1" (change what it returns to 1). */
export function parseFridaHooks(h: unknown): FridaHook[] {
  const list = Array.isArray(h) ? h.map(String) : typeof h === 'string' ? h.split(/[,\s]+/) : [];
  return list.filter(Boolean).map((x) => { const m = /^([^=]+)=(-?(?:0x[0-9a-f]+|\d+))$/i.exec(x); return m ? { where: m[1], replaceReturn: Number(m[2]) } : { where: x }; });
}

let counter = 0;
const sessions = new Map<string, FridaPcSession>();

export class FridaPcSession {
  readonly id = `fr${++counter}`;
  private proc?: ChildProcessWithoutNullStreams;
  private waiters: { resolve: (r: Record<string, unknown>) => void; reject: (e: Error) => void }[] = [];
  private ready?: Promise<void>;
  private stopped?: () => void;
  private events = new Map<string, FridaPcEvent>();
  private scriptCount = 0;
  status: FridaPcStatus = { id: this.id, alive: false, args: [], state: 'starting', hooks: [], missingHooks: [], events: [], output: '', scripts: [], scriptMessages: [], scriptErrors: [] };

  constructor(private python: string, private dir: string) { sessions.set(this.id, this); }

  private start() {
    if (this.ready) return this.ready;
    this.proc = spawn(this.python, ['-I', join(this.dir, 'desktop_runner.py')], { stdio: 'pipe' });
    let err = '';
    this.proc.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-4000); });
    this.ready = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Frida did not start within 30 seconds.')), 30_000);
      createInterface({ input: this.proc!.stdout }).on('line', (line) => {
        let m: Record<string, unknown>; try { m = JSON.parse(line); } catch { return; }
        switch (m.type) {
          case 'ready': clearTimeout(t); this.status.alive = true; resolve(); break;
          case 'fatal': clearTimeout(t); reject(new Error(String(m.error))); break;
          case 'reply': { const w = this.waiters.shift(); if (w) { if (m.ok) w.resolve(m); else w.reject(new Error(String(m.error))); } break; }
          case 'output': this.status.output = (this.status.output + String(m.data)).slice(-256 * 1024); break;
          case 'detached': this.status.state = 'ended'; this.status.endReason = String(m.reason); if (m.crash) this.status.crash ??= String(m.crash); break;
          case 'script-error': this.status.scriptErrors.push(`${m.script}: ${m.description}${m.stack ? `\n${m.stack}` : ''}`.slice(0, 4000)); break;
          case 'message': this.onMessage(String(m.script), m.payload as Record<string, unknown>); break;
          case 'stopped': this.status.alive = false; this.stopped?.(); break;
        }
      });
      this.proc!.on('exit', () => {
        clearTimeout(t); this.status.alive = false; this.stopped?.();
        for (const w of this.waiters.splice(0)) w.reject(new Error(`Frida stopped. ${err.trim().split('\n').slice(-2).join(' ')}`));
        reject(new Error(`Frida stopped. ${err.trim().split('\n').slice(-3).join(' ')}`));
      });
    });
    return this.ready;
  }

  private onMessage(script: string, p: Record<string, unknown>) {
    if (script === 'trace' && p && typeof p === 'object') {
      if (p.type === 'events') {
        for (const e of (p.events as FridaPcEvent[]) ?? []) this.events.set(`${e.kind}|${e.api}|${e.detail}`, e);
        for (const [k, n, last] of (p.counts as [string, number, number][]) ?? []) { const e = this.events.get(k); if (e) { e.count = n; e.last = last; } }
        this.status.events = [...this.events.values()];
        return;
      }
      if (p.type === 'crash') {
        const at = p.at as { address: string; codeView?: string; module?: string; symbol?: string };
        const fmt = (f: { address: string; codeView?: string; module?: string; symbol?: string }) => `${f.symbol ?? '?'} ${f.codeView ? `(Code view ${f.codeView})` : `${f.address}${f.module ? ` in ${f.module}` : ''}`}`;
        this.status.crash = `${p.kind}${p.memory ? ` (${p.memory})` : ''} at ${fmt(at)}`;
        this.status.crashStack = ((p.stack as typeof at[]) ?? []).map(fmt);
        return;
      }
      if (p.type === 'exit') { this.status.exitCode ??= Number(p.code); return; }
      if (p.type === 'hooked') { this.status.hooks = p.hooks as FridaPcStatus['hooks']; return; }
      if (p.type === 'hook-missing') { this.status.missingHooks.push(`${p.where}${p.error ? ` (${p.error})` : ''}`); return; }
    }
    this.status.scriptMessages.push({ script, payload: p });
    if (this.status.scriptMessages.length > 500) this.status.scriptMessages.splice(0, this.status.scriptMessages.length - 500);
  }

  private async op(o: Record<string, unknown>, timeoutMs = 60_000): Promise<Record<string, unknown>> {
    await this.start();
    if (!this.status.alive) throw new Error('This Frida session has ended.');
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Frida did not answer "${o.op}" within ${timeoutMs / 1000} s.`)), timeoutMs);
      this.waiters.push({ resolve: (r) => { clearTimeout(t); resolve(r); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.proc!.stdin.write(JSON.stringify(o) + '\n');
    });
  }

  private traceSource(program: string | undefined, watch: boolean, hooks: FridaHook[]) {
    const cfg = { linkBase: program ? elfLinkBase(program) : 0, watch, hooks };
    return `const FILELENS = ${JSON.stringify(cfg)};\n` + readFileSync(join(this.dir, 'desktop-trace.js'), 'utf8');
  }

  /** Starts the program paused, loads the trace script, then lets it run. */
  async spawnProgram(program: string, args: string[], o: { watch?: boolean; hooks?: FridaHook[]; cwd?: string } = {}) {
    this.status.program = program; this.status.args = args; this.status.mode = 'spawned';
    const r = await this.op({ op: 'spawn', program, args, cwd: o.cwd });
    this.status.pid = Number(r.pid);
    await this.op({ op: 'load', id: 'trace', source: this.traceSource(program, o.watch !== false, o.hooks ?? []) });
    this.status.scripts.push('trace');
    await this.op({ op: 'resume' });
    this.status.state = 'running';
  }

  /** Attaches to a running process (the system allows this only for File Lens's own child processes unless ptrace is opened up). */
  async attach(pid: number, o: { watch?: boolean; hooks?: FridaHook[] } = {}) {
    this.status.mode = 'attached'; this.status.pid = pid;
    try { await this.op({ op: 'attach', pid }); }
    catch (e) {
      const scope = (() => { try { return readFileSync('/proc/sys/kernel/yama/ptrace_scope', 'utf8').trim(); } catch { return '?'; } })();
      throw new Error(`${e instanceof Error ? e.message : String(e)}${scope !== '0' ? ` (this computer only lets a program be watched by the one that started it: kernel.yama.ptrace_scope = ${scope}. Start the program from File Lens instead.)` : ''}`);
    }
    try { this.status.program = realpathSync(`/proc/${pid}/exe`); } catch { /* not readable */ }
    await this.op({ op: 'load', id: 'trace', source: this.traceSource(this.status.program, o.watch !== false, o.hooks ?? []) });
    this.status.scripts.push('trace'); this.status.state = 'running';
  }

  /** Loads a Frida script (JavaScript) into the program; its send() messages appear in scriptMessages. */
  async loadScript(source: string) {
    const id = `s${++this.scriptCount}`;
    await this.op({ op: 'load', id, source });
    this.status.scripts.push(id); return id;
  }
  async unloadScript(id: string) { await this.op({ op: 'unload', id }); this.status.scripts = this.status.scripts.filter((s) => s !== id); }
  async call(id: string, method: string, args: unknown[] = []) { return (await this.op({ op: 'call', id, method, args })).result; }
  async flush() { if (this.status.state === 'running' && this.status.scripts.includes('trace')) { await this.call('trace', 'flush').catch(() => undefined); await new Promise((r) => setTimeout(r, 100)); } }
  async processes() { return (await this.op({ op: 'processes' })).processes as { pid: number; name: string }[]; }
  async devices() { return (await this.op({ op: 'devices' })).devices as { id: string; name: string; type: string }[]; }

  /** Waits until the program ends or the time is up. */
  async waitEnd(ms: number) { const until = Date.now() + ms; while (Date.now() < until && this.status.state !== 'ended') await new Promise((r) => setTimeout(r, 100)); }

  /** Ends the session: a program Frida started is stopped; an attached one is left running. */
  async end() {
    sessions.delete(this.id);
    await this.flush();
    if (this.proc && this.status.alive) {
      const done = new Promise<void>((r) => { this.stopped = r; });
      this.proc.stdin.write(JSON.stringify({ op: 'stop' }) + '\n');
      await Promise.race([done, new Promise((r) => setTimeout(r, 8000))]);
    }
    try { this.proc?.kill('SIGKILL'); } catch { /* gone */ }
    this.status.alive = false; this.status.state = 'ended'; this.status.endReason ??= 'session ended';
    return this.status;
  }
}

export const fridaPcSessions = {
  get: (id: string) => { const s = sessions.get(id); if (!s) throw new Error(`No Frida session ${id}. Open sessions: ${[...sessions.keys()].join(', ') || 'none'}.`); return s; },
  all: () => [...sessions.values()],
  create: (python: string, dir: string) => new FridaPcSession(python, dir),
  async endAll() { for (const s of [...sessions.values()]) await s.end(); },
};
