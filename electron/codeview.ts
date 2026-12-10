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
 * Code view: functions, disassembly, cross-references and call trees from rizin,
 * and C-like code from Ghidra. File Lens drives both tools locally; nothing leaves
 * the machine. Every command sent to rizin is built here from validated numbers,
 * never from text supplied by the page or the target.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { CodeFunction, CodeImport, CodeOp, CodeRef, CodeString, CodeOverview, FunctionDetail, DecompileCache } from '../src/core/code';
import { BuiltinSession, type FlowBlock, type FlowMap } from './builtinCodeview';
export { BuiltinSession, type FlowBlock, type FlowMap };

export type { CodeFunction, CodeImport, CodeOp, CodeRef, CodeString, CodeOverview, FunctionDetail, DecompileCache };


const ANALYSIS = ['aa', 'aac', 'aar', 'aan'];
const ANALYSIS_LABEL: Record<string, string> = { aa: 'finding functions', aac: 'following calls', aar: 'collecting references', aan: 'naming functions' };

function addrArg(n: unknown): number {
  const v = Number(n);
  if (!Number.isSafeInteger(v) || v < 0) throw new Error('Bad address.');
  return v;
}

export class RizinSession {
  readonly engine = 'rizin' as const;
  private proc: ChildProcessWithoutNullStreams;
  private buf = Buffer.alloc(0);
  private queue: { resolve: (s: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }[] = [];
  private exited = false;
  private fnIndex: CodeFunction[] = [];
  /** Every string rizin found (the overview's list is cut at 50000). */
  allStrings: CodeString[] = [];
  private byAddr = new Map<number, CodeFunction>();
  readonly ready: Promise<void>;

  /**
   * load: for files without a program header (game cartridges): rizin's loader for the format, or the CPU,
   * word size and load address for a plain image; entry: where the code starts (analysed first).
   */
  constructor(readonly path: string, rizinPath = 'rizin', readonly load?: { plugin?: string; arch?: string; bits?: number; base?: number; entry?: number }) {
    const extra = load ? [
      ...(load.plugin ? ['-F', load.plugin] : []), ...(load.arch ? ['-a', load.arch] : []), ...(load.bits ? ['-b', String(load.bits)] : []),
      ...(load.base !== undefined && !load.plugin ? ['-m', `0x${load.base.toString(16)}`] : []),
    ] : [];
    this.proc = spawn(rizinPath, ['-q0', '-e', 'scr.color=0', '-e', 'scr.interactive=false', '-e', 'scr.utf8=false', '-e', 'asm.bytes=false', ...extra, '--', path], { stdio: 'pipe' });
    this.proc.stdout.on('data', (d: Buffer) => {
      this.buf = Buffer.concat([this.buf, d]);
      let i;
      while ((i = this.buf.indexOf(0)) >= 0) {
        const s = this.buf.subarray(0, i).toString('utf8');
        this.buf = this.buf.subarray(i + 1);
        const w = this.queue.shift();
        if (w) { clearTimeout(w.timer); w.resolve(s); }
      }
    });
    this.proc.stderr.on('data', () => { /* rizin prints progress and warnings here */ });
    const fail = (why: string) => {
      this.exited = true;
      for (const w of this.queue.splice(0)) { clearTimeout(w.timer); w.reject(new Error(why)); }
    };
    this.proc.on('error', (e) => fail(`Could not start rizin: ${e.message}`));
    this.proc.on('exit', (code) => fail(`rizin stopped (exit ${code}).`));
    // rizin writes one NUL once the file is loaded.
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('rizin did not load the file within 60 seconds.')), 60_000);
      this.queue.push({ resolve: () => resolve(), reject, timer });
    });
  }

  cmd(c: string, timeoutMs = 60_000): Promise<string> {
    if (this.exited) return Promise.reject(new Error('rizin is not running.'));
    if (/[\n\r]/.test(c)) return Promise.reject(new Error('Bad command.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.close(); reject(new Error(`rizin took longer than ${Math.round(timeoutMs / 1000)} s and was stopped.`)); }, timeoutMs);
      this.queue.push({ resolve, reject, timer });
      this.proc.stdin.write(c + '\n');
    });
  }

  async json<T>(c: string, timeoutMs?: number): Promise<T | null> {
    const s = (await this.cmd(c, timeoutMs)).trim();
    if (!s) return null;
    try { return JSON.parse(s) as T; } catch { return null; }
  }

  async analyse(onStage: (stage: string) => void): Promise<CodeOverview> {
    const t0 = Date.now();
    await this.ready;
    // A plain image has no symbols: the code is followed from its start address first.
    if (this.load?.entry !== undefined) { onStage('following the code from its start address'); await this.cmd(`af @ 0x${this.load.entry.toString(16)}`, 5 * 60_000); }
    for (const a of ANALYSIS) { onStage(ANALYSIS_LABEL[a]); await this.cmd(a, 20 * 60_000); }
    onStage('reading results');
    const info = await this.json<{ bin?: { arch?: string; bits?: number; baddr?: number; bintype?: string } }>('ij');
    const fns = (await this.json<Record<string, unknown>[]>('aflj', 300_000)) ?? [];
    this.fnIndex = fns.map((f) => ({
      addr: Number(f.offset), name: String(f.name), size: Number(f.realsz ?? f.size ?? 0), blocks: Number(f.nbbs ?? 0),
      callers: Number(f.indegree ?? 0), callees: Number(f.outdegree ?? 0), isImport: /^(sym\.imp\.|loc\.imp\.)/.test(String(f.name)),
    })).sort((a, b) => a.addr - b.addr);
    this.byAddr = new Map(this.fnIndex.map((f) => [f.addr, f]));
    // Imports: the PLT stub on Linux, the import table slot on Windows. Code refers to either address.
    const imps = (await this.json<Record<string, unknown>[]>('iij', 120_000)) ?? [];
    const imports: CodeImport[] = imps
      .filter((i) => i.plt !== undefined && Number(i.plt) > 0)
      .map((i) => ({ addr: Number(i.plt), name: String(i.name ?? '?'), library: String(i.libname ?? '') }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const strs = (await this.json<Record<string, unknown>[]>('izj', 300_000)) ?? [];
    // Every string is kept for searching (feature find); the overview lists the first 50000.
    this.allStrings = strs.map((s) => ({ addr: Number(s.vaddr), text: String(s.string ?? ''), section: String(s.section ?? ''), kind: String(s.type ?? '') }));
    const strings = strs.slice(0, 50_000).map((s) => ({ addr: Number(s.vaddr), text: String(s.string ?? ''), section: String(s.section ?? ''), kind: String(s.type ?? '') }));
    return {
      // A plain image (no header): what File Lens told rizin (processor, word size, load address).
      arch: String(info?.bin?.arch || this.load?.arch || '?'), bits: Number(info?.bin?.bits || this.load?.bits || 0),
      baseAddress: this.load?.base !== undefined && !this.load.plugin ? this.load.base : Number.isSafeInteger(Number(info?.bin?.baddr)) && Number(info?.bin?.baddr) >= 0 ? Number(info?.bin?.baddr) : 0,
      format: String((info?.bin?.bintype && info.bin.bintype !== 'any') ? info.bin.bintype : this.load?.plugin ?? (this.load?.arch ? 'plain image' : '?')),
      functions: this.fnIndex, imports, strings, analysis: 'rizin aa, aac, aar, aan', seconds: Math.round((Date.now() - t0) / 100) / 10,
    };
  }

  /**
   * Every function's instructions (text only) and the functions it calls, for comparing builds. Read in batches of
   * 40 functions per rizin command (checked, one by one if the answers do not line up); at most `max` functions (the biggest programs are cut, with a note).
   */
  async functionPrints(max = 60_000, onProgress?: (done: number, total: number) => void): Promise<{ prints: { addr: number; name: string; size: number; blocks: number; ops: string[]; calls: string[] }[]; cut: number }> {
    const fns = (await this.json<Record<string, unknown>[]>('aflj', 300_000)) ?? [];
    const nameAt = new Map(fns.map((f) => [Number(f.offset), String(f.name)]));
    const list = fns.filter((f) => !/^(sym\.imp\.|loc\.imp\.)/.test(String(f.name))).slice(0, max);
    const prints: { addr: number; name: string; size: number; blocks: number; ops: string[]; calls: string[] }[] = [];
    for (let i = 0; i < list.length; i += 40) {
      const part = list.slice(i, i + 40);
      const out = await this.cmd(part.map((f) => `pif @ ${addrArg(f.offset)};echo FLENDMARK7Q`).join(';'), 10 * 60_000);
      let chunks = out.split('FLENDMARK7Q');
      // rizin cuts very long command lines: if the answers do not line up with the functions asked, read one by one.
      if (chunks.length !== part.length + 1) { chunks = []; for (const f of part) chunks.push(await this.cmd(`pif @ ${addrArg(f.offset)}`, 120_000)); }
      part.forEach((f, k) => {
        const ops = (chunks[k] ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
        const refs = Array.isArray(f.callrefs) ? (f.callrefs as { to?: number; addr?: number; type?: string }[]) : [];
        const calls = [...new Set(refs.filter((r) => String(r.type ?? '').toUpperCase() === 'CALL').map((r) => nameAt.get(Number(r.to ?? r.addr)) ?? 'fcn').map((n) => n.replace(/^(fcn|sub)\.[0-9a-f]+$/i, 'fcn')))];
        prints.push({ addr: Number(f.offset), name: String(f.name), size: Number(f.realsz ?? f.size ?? 0), blocks: Number(f.nbbs ?? 0), ops, calls });
      });
      onProgress?.(Math.min(i + 40, list.length), list.length);
    }
    return { prints, cut: Math.max(0, fns.length - list.length - fns.filter((f) => /^(sym\.imp\.|loc\.imp\.)/.test(String(f.name))).length) };
  }

  private graph?: { calls: Map<number, number[]>; entries: number[]; exports: number[] };
  /**
   * Who calls whom (direct calls, from rizin's call references), and where the program starts (entry points, main).
   * Read once and kept. A call to an import counts as a call to the import's address.
   */
  async callGraph(): Promise<{ calls: Map<number, number[]>; entries: number[]; exports: number[] }> {
    if (this.graph) return this.graph;
    const fns = (await this.json<Record<string, unknown>[]>('aflj', 300_000)) ?? [];
    const calls = new Map<number, number[]>();
    for (const f of fns) {
      const refs = Array.isArray(f.callrefs) ? (f.callrefs as { to?: number; addr?: number; type?: string }[]) : [];
      const to = [...new Set(refs.filter((r) => String(r.type ?? '').toUpperCase() === 'CALL').map((r) => Number(r.to ?? r.addr)).filter((n) => Number.isFinite(n)))];
      const at = Number(f.offset); if (to.length && Number.isFinite(at)) calls.set(at, to);
    }
    // An address inside a function (an ARM Thumb address is odd) counts as that function.
    const snap = (n: number) => this.byAddr.has(n) ? n : this.containing(n)?.addr ?? (this.byAddr.has(n & ~1) ? n & ~1 : n);
    const ent = [...((await this.json<Record<string, unknown>[]>('iej')) ?? []).map((e) => Number(e.vaddr)), ...(this.load?.entry !== undefined ? [this.load.entry] : [])].filter((n) => Number.isFinite(n) && n >= 0).map(snap);
    const main = this.fnIndex.find((f) => f.name === 'main' || f.name === 'sym.main' || f.name === 'dbg.main');
    // Exported functions: other programs call these (the ways into a library).
    const exps = ((await this.json<Record<string, unknown>[]>('iEj')) ?? []).filter((x) => String(x.type ?? '').toUpperCase() === 'FUNC').map((x) => Number(x.vaddr)).filter((n) => Number.isFinite(n) && n >= 0).map(snap);
    this.graph = { calls, entries: [...new Set([...(main ? [main.addr] : []), ...ent])], exports: [...new Set(exps)] };
    return this.graph;
  }

  /**
   * Your names (electron/codeNotes.ts): rizin gets them too, so its listings and call targets show them. A name on a
   * function renames it in File Lens's list; another address gets a rizin flag. Names were checked (no command characters).
   */
  async applyNames(names: { addr: number; name: string | null }[]): Promise<void> {
    for (const x of names) {
      if (!x.name || !/^[A-Za-z_][\w.:-]{0,199}$/.test(x.name)) continue;
      const fn = this.byAddr.get(x.addr);
      if (fn) { await this.cmd(`afn ${x.name} @ ${x.addr}`); fn.name = x.name; } else await this.cmd(`f ${x.name} @ ${x.addr}`);
    }
    this.graph = undefined;
  }
  isFunctionStart(addr: number): boolean { return this.byAddr.has(addr); }

  private sectionList?: { name: string; vaddr: number; vsize: number; paddr: number; size: number; perm: string }[];
  /** The program's sections (where each sits in memory and in the file). */
  async sections() {
    if (!this.sectionList) this.sectionList = ((await this.json<Record<string, unknown>[]>('iSj')) ?? []).map((x) => ({ name: String(x.name ?? ''), vaddr: Number(x.vaddr), vsize: Number(x.vsize ?? x.size ?? 0), paddr: Number(x.paddr), size: Number(x.size ?? 0), perm: String(x.perm ?? '') })).filter((x) => Number.isFinite(x.vaddr));
    return this.sectionList;
  }
  /** Where an address is: its section and its place in the file (none for memory the file does not fill, like .bss). */
  async whereIs(addr: number): Promise<{ section?: string; perm?: string; fileOffset: number | null }> {
    const sec = (await this.sections()).find((x) => addr >= x.vaddr && addr < x.vaddr + Math.max(x.vsize, x.size));
    if (!sec) return { fileOffset: null };
    const rel = addr - sec.vaddr; return { section: sec.name, perm: sec.perm, fileOffset: rel < sec.size && sec.paddr >= 0 ? sec.paddr + rel : null };
  }
  /** The address a place in the file is loaded at (null if that part of the file is not loaded). */
  async addressOfOffset(off: number): Promise<number | null> {
    const sec = (await this.sections()).find((x) => off >= x.paddr && off < x.paddr + x.size && x.paddr > 0);
    return sec ? sec.vaddr + (off - sec.paddr) : null;
  }
  /** Bytes at an address (at most 64 KiB). */
  async readBytes(addr: number, length: number): Promise<number[]> {
    const n = Math.max(1, Math.min(65536, Math.floor(length)));
    return (await this.json<number[]>(`pxj ${n} @ ${addr}`)) ?? [];
  }
  /**
   * Find bytes: hex with ?? for any byte (e.g. "6a ?? e8"). Returns the addresses (at most `limit`). The search marks
   * rizin leaves behind are removed.
   */
  async findBytes(pattern: string, limit = 500): Promise<number[]> {
    const parts = pattern.replace(/0x/gi, '').trim().split(/\s+/).flatMap((w) => w.match(/.{1,2}/g) ?? []);
    if (!parts.length || parts.length > 512 || parts.some((b) => !/^([0-9a-f]{2}|\?\?)$/i.test(b))) throw new Error('Give bytes in hex, ?? for any byte, e.g. "6a ?? e8" (at most 512 bytes).');
    const hex = parts.map((b) => (b === '??' ? '00' : b)).join(''), mask = parts.map((b) => (b === '??' ? '00' : 'ff')).join('');
    await this.cmd(`e search.maxhits=${Math.max(1, Math.min(100000, limit))}`);
    const hits = (await this.json<{ address?: number; offset?: number }[]>(`/xj ${hex}:${mask}`, 300_000)) ?? [];
    await this.cmd('f-hit*');
    return hits.map((h) => Number(h.address ?? h.offset)).filter((n) => Number.isFinite(n));
  }
  /**
   * One rizin command, for reading only: anything that could write, open files, run programs or chain commands is
   * refused (rizin's ! runs a shell; w writes; o opens; > and | send output elsewhere; ; and newlines chain).
   */
  async readOnlyCommand(c: string): Promise<string> {
    const t = c.trim();
    if (!t || t.length > 300) throw new Error('Give one rizin command.');
    if (/[!`|><;\n\r$]/.test(t) || /^(w|o|#|=|\.|e\s+cmd|e\s+dir|e\s+file|e\s+http|e\s+scr\.|r\b|T|L|R|H|y|wt|dmh|d|ps\b)/.test(t) || /^e\s+[^=]*=/.test(t)) throw new Error(`"${t}" is not allowed: only commands that read (no !, |, >, ;, writing, opening, running or debugging).`);
    return this.cmd(t, 120_000);
  }

  /** The function that contains an address (nearest start at or below it, within its size). */
  containing(addr: number): CodeFunction | undefined {
    let lo = 0, hi = this.fnIndex.length - 1, best: CodeFunction | undefined;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.fnIndex[mid].addr <= addr) { best = this.fnIndex[mid]; lo = mid + 1; } else hi = mid - 1;
    }
    return best && addr < best.addr + Math.max(best.size, 1) ? best : undefined;
  }

  private label(r: CodeRef, end: 'from' | 'to'): CodeRef {
    const f = end === 'from' ? this.containing(r.from) : this.byAddr.get(r.to) ?? this.containing(r.to);
    return f ? { ...r, fn: f.name, fnAddr: f.addr } : r;
  }

  async xrefsTo(addrIn: number, limit = 2000): Promise<CodeRef[]> {
    const addr = addrArg(addrIn);
    const refs = (await this.json<Record<string, unknown>[]>(`axtj @ ${addr}`)) ?? [];
    const out = refs.slice(0, limit).map((r) => this.label({ from: Number(r.from), to: Number(r.to ?? addr), type: String(r.type ?? '') }, 'from'));
    // The instruction text at each referring address.
    for (const r of out.slice(0, 300)) {
      const op = await this.json<Record<string, unknown>[]>(`pdj 1 @ ${r.from}`);
      if (op?.[0]) r.text = String(op[0].disasm ?? op[0].opcode ?? '');
    }
    return out;
  }

  async functionDetail(addrIn: number, maxOps = 6000): Promise<FunctionDetail> {
    const addr = addrArg(addrIn);
    const fn = this.byAddr.get(addr) ?? this.containing(addr);
    if (!fn) throw new Error(`No function at 0x${addr.toString(16)}.`);
    const pdf = await this.json<{ ops?: Record<string, unknown>[] }>(`pdfj @ ${fn.addr}`, 120_000);
    const raw = pdf?.ops ?? [];
    const ops: CodeOp[] = raw.slice(0, maxOps).map((o) => {
      const jump = o.jump !== undefined ? Number(o.jump) : undefined;
      const tf = jump !== undefined ? this.byAddr.get(jump) : undefined;
      return { addr: Number(o.offset), bytes: String(o.bytes ?? ''), text: String(o.disasm ?? o.opcode ?? '(invalid)'), type: String(o.type ?? ''), jump, target: tf?.name };
    });
    const callers = (await this.xrefsTo(fn.addr, 500)).filter((r) => r.type === 'CALL' || r.type === 'CODE' || (r.type === 'DATA' && r.fnAddr !== undefined));
    const out = (await this.json<Record<string, unknown>[]>(`afxj @ ${fn.addr}`)) ?? [];
    const seen = new Set<number>();
    const callees: CodeRef[] = [];
    for (const r of out) {
      if (String(r.type) !== 'CALL') continue;
      const to = Number(r.to);
      if (seen.has(to)) continue;
      seen.add(to);
      callees.push(this.label({ from: Number(r.from), to, type: 'CALL' }, 'to'));
    }
    return { fn, ops, callers, callees, truncated: raw.length > maxOps };
  }

  /** Addresses that refer to `addr` (for feature finding: no instruction text). */
  async refsTo(addr: number): Promise<{ from: number }[]> {
    return ((await this.json<Record<string, unknown>[]>(`axtj @ ${addrArg(addr)}`)) ?? []).map((r) => ({ from: Number(r.from) }));
  }
  /** The instructions just before and from an address. */
  async opsAround(addrIn: number, before: number, after: number): Promise<{ addr: number; text: string }[]> {
    const addr = addrArg(addrIn); const b = Math.max(0, Math.min(200, Math.floor(before))); const a = Math.max(1, Math.min(400, Math.floor(after)));
    const pre = b ? ((await this.json<Record<string, unknown>[]>(`pdj -${b} @ ${addr}`)) ?? []) : [];
    const post = (await this.json<Record<string, unknown>[]>(`pdj ${a} @ ${addr}`)) ?? [];
    return [...pre.filter((o) => Number(o.offset) < addr), ...post].map((o) => ({ addr: Number(o.offset), text: String(o.disasm ?? o.opcode ?? '(invalid)') }));
  }
  /** The function's control-flow map from rizin's blocks. */
  async flowMap(addrIn: number): Promise<FlowMap> {
    const addr = addrArg(addrIn); const fn = this.byAddr.get(addr) ?? this.containing(addr);
    if (!fn) throw new Error(`No function at 0x${addr.toString(16)}.`);
    const bbs = (await this.json<Record<string, unknown>[]>(`afbj @ ${fn.addr}`, 120_000)) ?? []; let edges = 0;
    const blocks: FlowBlock[] = bbs.map((b): FlowBlock => {
      const jump = b.jump !== undefined ? Number(b.jump) : undefined; const fail = b.fail !== undefined ? Number(b.fail) : undefined;
      const sw = Array.isArray((b.switch_op as { cases?: { jump?: number }[] } | undefined)?.cases) ? (b.switch_op as { cases: { jump?: number }[] }).cases.map((c) => Number(c.jump)) : [];
      const next = [...new Set([...(jump !== undefined ? [jump] : []), ...(fail !== undefined ? [fail] : []), ...sw])]; edges += next.length;
      return { addr: Number(b.addr), size: Number(b.size ?? 0), ops: Number(b.ninstr ?? 0), ...(jump !== undefined ? { jump } : {}), ...(fail !== undefined ? { fail } : {}), next,
        kind: sw.length ? 'indirect' : jump !== undefined && fail !== undefined ? 'branch' : jump !== undefined ? 'jump' : next.length ? 'fall' : 'return' };
    }).sort((x, y) => x.addr - y.addr);
    return { fn, blocks, edges, engine: 'rizin' };
  }

  close() {
    if (!this.exited) { this.exited = true; try { this.proc.stdin.end('q!\n'); } catch { /* gone */ } setTimeout(() => this.proc.kill('SIGKILL'), 2000).unref(); }
  }
}

// ── Choosing the engine ───────────────────────────────────────────────────────

/** A program open for the code tools, on rizin or on File Lens's own engine. */
export type CodeSession = RizinSession | BuiltinSession;
/**
 * Opens a program for the code tools. File Lens's built-in engine needs no outside program; rizin is used when it is
 * installed (or asked for with FILELENS_CODE_ENGINE=rizin). FILELENS_CODE_ENGINE=builtin always uses the built-in
 * engine. Plain images without a program header (game cartridges) need rizin's loaders.
 */
export function openCodeSession(path: string, rizinPath: string | null, load?: ConstructorParameters<typeof RizinSession>[2], prefer = process.env.FILELENS_CODE_ENGINE): CodeSession {
  const want = (prefer ?? '').toLowerCase();
  if (load) { if (!rizinPath) throw new Error('This file has no program header (a cartridge or plain image); reading it needs rizin installed.'); return new RizinSession(path, rizinPath, load); }
  if (want === 'rizin') { if (!rizinPath) throw new Error('rizin was chosen, but it is not installed.'); return new RizinSession(path, rizinPath); }
  // The built-in engine first (ELF and PE programs); rizin for other formats when it is installed.
  try { return new BuiltinSession(path); } catch (e) { if (want === 'builtin' || want === 'built-in' || !rizinPath) throw e; return new RizinSession(path, rizinPath); }
}

// ── Ghidra ──────────────────────────────────────────────────────────────────


export function ghidraScriptDir(appRoot: string): string {
  return join(appRoot, 'electron', 'ghidra');
}

export function readDecompileCache(cacheRoot: string, sha256: string): DecompileCache | null {
  const f = join(cacheRoot, sha256, 'decompiled.json');
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, 'utf8')) as DecompileCache; } catch { return null; }
}

let ghidraRunning: ReturnType<typeof spawn> | null = null;

export function stopGhidra() {
  ghidraRunning?.kill('SIGTERM');
}

/**
 * Imports and analyses the program in a private Ghidra project, then decompiles the
 * given function addresses (rizin's list, so both tools cover the same functions).
 * The result is cached by SHA-256 so it is only paid for once per file.
 */
export function runGhidra(opts: {
  analyzeHeadless: string; scriptDir: string; cacheRoot: string; path: string; sha256: string;
  baseAddress: number; addresses: number[]; limit: number; onProgress: (line: string) => void;
}): Promise<DecompileCache> {
  if (!/^[0-9a-f]{64}$/.test(opts.sha256)) return Promise.reject(new Error('Bad SHA-256.'));
  if (ghidraRunning) return Promise.reject(new Error('Ghidra is already running.'));
  const dir = join(opts.cacheRoot, opts.sha256);
  if (dir.split(/[\\/]/).some((part) => part.startsWith('.'))) return Promise.reject(new Error(`Ghidra cannot keep projects in a folder whose name starts with a dot: ${dir}`));
  mkdirSync(dir, { recursive: true });
  const projectDir = join(dir, 'project');
  const projectExists = existsSync(join(projectDir, 'p.gpr'));
  mkdirSync(projectDir, { recursive: true });
  const addrFile = join(dir, 'addresses.txt');
  writeFileSync(addrFile, opts.addresses.map((a) => '0x' + addrArg(a).toString(16)).join('\n'));
  const outFile = join(dir, 'decompiled.tmp.json');
  rmSync(outFile, { force: true });
  const scriptArgs = [outFile, '0x' + addrArg(opts.baseAddress).toString(16), String(Math.max(1, Math.floor(opts.limit))), '@' + addrFile];
  // The project holds only this program, so -process with no name processes it.
  const cleaned = projectExists
    ? [projectDir, 'p', '-process', '-noanalysis', '-readOnly']
    : [projectDir, 'p', '-import', opts.path, '-overwrite'];
  cleaned.push('-scriptPath', opts.scriptDir, '-postScript', 'FileLensDecompile.java', ...scriptArgs, '-max-cpu', '4');

  return new Promise((resolve, reject) => {
    opts.onProgress(projectExists ? 'Opening the saved Ghidra analysis' : 'Ghidra is importing and analysing the program (this can take minutes)');
    const p = spawn(opts.analyzeHeadless, cleaned, { stdio: ['ignore', 'pipe', 'pipe'] });
    ghidraRunning = p;
    let tail = '';
    const onData = (d: Buffer) => {
      const s = d.toString();
      tail = (tail + s).slice(-4000);
      for (const line of s.split('\n')) {
        const m = /FILELENS_PROGRESS (\d+\/\d+)/.exec(line);
        if (m) opts.onProgress(`Decompiled ${m[1]} functions`);
        else if (/Analysis succeeded|ANALYZING all memory/.test(line)) opts.onProgress('Ghidra is analysing');
        else if (/Execute script/.test(line)) opts.onProgress('Decompiling');
      }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('error', (e) => { ghidraRunning = null; reject(new Error(`Could not start Ghidra: ${e.message}`)); });
    p.on('exit', (code) => {
      ghidraRunning = null;
      if (!existsSync(outFile)) {
        // A failed first import leaves a half-made project; remove it so the next try starts clean.
        if (!projectExists) rmSync(projectDir, { recursive: true, force: true });
        reject(new Error(code === null ? 'Ghidra was stopped.' : `Ghidra finished without results (exit ${code}). ${tail.split('\n').filter((l) => /ERROR|Exception/.test(l)).slice(-3).join(' ')}`));
        return;
      }
      try {
        const raw = JSON.parse(readFileSync(outFile, 'utf8')) as Omit<DecompileCache, 'sha256' | 'created'>;
        // Merge with earlier runs so a one-function request never drops the rest.
        const prev = readDecompileCache(opts.cacheRoot, opts.sha256);
        const byEntry = new Map((prev?.functions ?? []).map((f) => [f.entry, f]));
        for (const f of raw.functions) byEntry.set(f.entry, f);
        const functions = [...byEntry.values()].sort((a, b) => a.entry - b.entry);
        const cache: DecompileCache = {
          sha256: opts.sha256, created: new Date().toISOString(), ghidraImageBase: raw.ghidraImageBase,
          totalFunctions: Math.max(raw.totalFunctions, prev?.totalFunctions ?? 0), limit: raw.limit,
          missing: [...new Set([...(prev?.missing ?? []), ...raw.missing])], functions, decompiled: functions.length,
        };
        writeFileSync(join(dir, 'decompiled.json'), JSON.stringify(cache));
        rmSync(outFile, { force: true });
        resolve(cache);
      } catch (e) { reject(e instanceof Error ? e : new Error(String(e))); }
    });
  });
}
