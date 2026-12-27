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
 * The code view on File Lens's own engine (src/core/engine): functions, disassembly, cross-references, call trees
 * and the control-flow map, with no outside program. It answers the same questions as the rizin session
 * (electron/codeview.ts), so the code view, the command line and the MCP tools work with either.
 */
import { readFileSync } from 'node:fs';
import { analyze, type Analysis, type Fn, type RefKind } from '../src/core/engine/analyze';
import { decode, type Insn } from '../src/core/engine/disasm';
import { decompileFunction, type Decompiled } from '../src/core/engine/decompile';
import { addrOfFileOffset, fileOffsetOf, loadImage, readAt, sectionAt, type Image } from '../src/core/engine/loader';
import type { CodeFunction, CodeImport, CodeOp, CodeOverview, CodeRef, CodeString, FunctionDetail } from '../src/core/code';

export interface FlowBlock { addr: number; size: number; ops: number; jump?: number; fail?: number; /** every place it can go next */ next: number[]; kind: 'return' | 'indirect' | 'jump' | 'branch' | 'fall' | 'end' }
export interface FlowMap { fn: CodeFunction; blocks: FlowBlock[]; edges: number; engine: 'built-in' | 'rizin' }

const hexBytes = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const opType = (x: Insn) => ({ call: 'call', icall: 'ucall', jump: 'jmp', cond: 'cjmp', ijump: 'ujmp', ret: 'ret', stop: 'trap', next: /^nop/.test(x.mnemonic) ? 'nop' : x.mnemonic } as Record<string, string>)[x.flow];
const refType: Record<RefKind, string> = { call: 'CALL', jump: 'CODE', cond: 'CODE', data: 'DATA', string: 'STRING', import: 'DATA' };

export class BuiltinSession {
  readonly engine = 'built-in' as const;
  readonly load = undefined;
  readonly ready: Promise<void> = Promise.resolve();
  allStrings: CodeString[] = [];
  private img: Image;
  private a?: Analysis;
  private closed = false;
  private fnIndex: CodeFunction[] = [];
  private byAddr = new Map<number, CodeFunction>();
  private names = new Map<number, string>();

  constructor(readonly path: string) { this.img = loadImage(new Uint8Array(readFileSync(path))); }

  private get an(): Analysis { if (!this.a) throw new Error('The program has not been analysed yet.'); return this.a; }
  private fnOf(f: Fn): CodeFunction {
    return { addr: f.addr, name: f.name, size: f.size, blocks: f.blocks.length, callers: f.callers.size, callees: f.calls.size, isImport: f.isImport };
  }
  private nameAt(a: number): string | undefined { return this.byAddr.get(a)?.name ?? this.names.get(a); }

  async analyse(onStage: (stage: string) => void): Promise<CodeOverview> {
    const t0 = Date.now();
    this.a = await analyze(this.img, { onStage, stopped: () => this.closed });
    onStage('reading results');
    this.fnIndex = [...this.a.functions.values()].map((f) => this.fnOf(f)).sort((x, y) => x.addr - y.addr);
    this.byAddr = new Map(this.fnIndex.map((f) => [f.addr, f]));
    const imports: CodeImport[] = [...this.a.functions.values()].filter((f) => f.isImport).map((f) => {
      const i = this.a!.importAt.get(f.addr); return { addr: f.addr, name: i?.name ?? f.name.replace(/^sym\.imp\./, ''), library: i?.library ?? '' };
    }).sort((x, y) => x.name.localeCompare(y.name));
    this.allStrings = this.a.strings.map((s) => ({ addr: s.addr, text: s.text, section: s.section, kind: s.kind }));
    const arch = this.img.arch === 'arm64' ? 'arm' : this.img.arch;
    return {
      arch, bits: this.img.bits, baseAddress: this.img.base, format: this.img.format,
      functions: this.fnIndex, imports, strings: this.allStrings.slice(0, 50_000),
      analysis: `File Lens built-in engine (${this.a.instructions.toLocaleString('en-US')} instructions followed${this.a.notes.length ? `; ${this.a.notes.join(' ')}` : ''})`,
      seconds: Math.round((Date.now() - t0) / 100) / 10,
    };
  }

  /** True when File Lens's own decompiler reads this processor (x86 and x86-64). */
  get canDecompile(): boolean { return this.img.arch === 'x86'; }
  /** C-like code for one function from File Lens's own decompiler (the function containing addr). */
  decompile(addr: number): Decompiled & { addr: number } {
    const f = this.an.functions.get(addr) ?? [...this.an.functions.values()].find((x) => x.blocks.some((b) => addr >= b.start && addr < b.end));
    if (!f) throw new Error(`No function at 0x${addr.toString(16)}.`);
    return { ...decompileFunction(this.an, f.addr, (a) => this.nameAt(a) ?? this.an.importAt.get(a)?.name ?? this.an.functions.get(a)?.name), addr: f.addr };
  }

  /** A function's instructions in address order (its blocks, decoded again on demand). */
  private insnsOf(f: Fn, maxOps = 1e9): { ops: Insn[]; truncated: boolean } {
    const ops: Insn[] = []; const mode = f.thumb ? { ...this.an.mode, thumb: true } : this.an.mode;
    for (const b of [...f.blocks].sort((x, y) => x.start - y.start)) {
      const bytes = readAt(this.img, b.start, b.end - b.start); if (!bytes) continue;
      for (const x of decode(mode, bytes, b.start, b.ops, false)) { if (ops.length >= maxOps) return { ops, truncated: true }; ops.push(x); }
    }
    return { ops, truncated: false };
  }

  async functionPrints(max = 60_000, onProgress?: (done: number, total: number) => void) {
    const list = [...this.an.functions.values()].filter((f) => !f.isImport).sort((x, y) => x.addr - y.addr);
    const prints: { addr: number; name: string; size: number; blocks: number; ops: string[]; calls: string[] }[] = [];
    list.slice(0, max).forEach((f, i) => {
      const name = this.nameAt(f.addr) ?? f.name;
      prints.push({ addr: f.addr, name, size: f.size, blocks: f.blocks.length, ops: this.insnsOf(f).ops.map((x) => x.text),
        calls: [...new Set([...f.calls].map((c) => (this.nameAt(c) ?? 'fcn').replace(/^(fcn|sub)\.[0-9a-f]+$/i, 'fcn')))] });
      if (i % 500 === 0) onProgress?.(i, list.length);
    });
    onProgress?.(Math.min(max, list.length), list.length);
    return { prints, cut: Math.max(0, list.length - max) };
  }

  private graph?: { calls: Map<number, number[]>; entries: number[]; exports: number[] };
  async callGraph() {
    if (this.graph) return this.graph;
    const calls = new Map<number, number[]>();
    for (const f of this.an.functions.values()) if (f.calls.size) calls.set(f.addr, [...f.calls]);
    const main = this.fnIndex.find((f) => f.name === 'main');
    const exports = this.img.symbols.filter((s) => s.kind === 'export' && this.byAddr.has(s.addr)).map((s) => s.addr);
    this.graph = { calls, entries: [...new Set([...(main ? [main.addr] : []), this.img.entry])], exports: [...new Set(exports)] };
    return this.graph;
  }

  async applyNames(names: { addr: number; name: string | null }[]): Promise<void> {
    for (const x of names) {
      if (!x.name || !/^[A-Za-z_][\w.:-]{0,199}$/.test(x.name)) continue;
      const fn = this.byAddr.get(x.addr);
      if (fn) { fn.name = x.name; const f = this.an.functions.get(x.addr); if (f) f.name = x.name; } else this.names.set(x.addr, x.name);
    }
    this.graph = undefined;
  }
  isFunctionStart(addr: number): boolean { return this.byAddr.has(addr); }

  async sections() {
    return this.img.sections.map((s) => ({ name: s.name, vaddr: s.addr, vsize: s.size, paddr: s.fileSize ? s.fileOffset : 0, size: s.fileSize, perm: `${s.read ? 'r' : '-'}${s.write ? 'w' : '-'}${s.exec ? 'x' : '-'}` }));
  }
  async whereIs(addr: number): Promise<{ section?: string; perm?: string; fileOffset: number | null }> {
    const s = sectionAt(this.img, addr); if (!s) return { fileOffset: null };
    return { section: s.name, perm: `${s.read ? 'r' : '-'}${s.write ? 'w' : '-'}${s.exec ? 'x' : '-'}`, fileOffset: fileOffsetOf(this.img, addr) };
  }
  async addressOfOffset(off: number): Promise<number | null> { return addrOfFileOffset(this.img, off); }
  async readBytes(addr: number, length: number): Promise<number[]> {
    const n = Math.max(1, Math.min(65536, Math.floor(length))); return Array.from(readAt(this.img, addr, n) ?? []);
  }
  async findBytes(pattern: string, limit = 500): Promise<number[]> {
    const parts = pattern.replace(/0x/gi, '').trim().split(/\s+/).flatMap((w) => w.match(/.{1,2}/g) ?? []);
    if (!parts.length || parts.length > 512 || parts.some((b) => !/^([0-9a-f]{2}|\?\?)$/i.test(b))) throw new Error('Give bytes in hex, ?? for any byte, e.g. "6a ?? e8" (at most 512 bytes).');
    const want = parts.map((b) => (b === '??' ? -1 : parseInt(b, 16))); const hits: number[] = [];
    for (const s of this.img.sections) {
      if (!s.fileSize) continue; const b = this.img.file.subarray(s.fileOffset, s.fileOffset + s.fileSize);
      outer: for (let i = 0; i + want.length <= b.length; i++) {
        for (let k = 0; k < want.length; k++) if (want[k] >= 0 && b[i + k] !== want[k]) continue outer;
        hits.push(s.addr + i); if (hits.length >= limit) return hits;
      }
    }
    return hits;
  }
  async readOnlyCommand(_c: string): Promise<string> {
    void _c;
    throw new Error('Raw rizin commands need rizin. This program is open on File Lens\'s built-in engine; use the code tools (functions, disassembly, references, flow map), or install rizin and set FILELENS_CODE_ENGINE=rizin.');
  }

  containing(addr: number): CodeFunction | undefined {
    let lo = 0, hi = this.fnIndex.length - 1, best: CodeFunction | undefined;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (this.fnIndex[mid].addr <= addr) { best = this.fnIndex[mid]; lo = mid + 1; } else hi = mid - 1; }
    if (best && addr < best.addr + Math.max(best.size, 1)) {
      // Inside its span: check it is really one of its blocks (functions can interleave).
      const f = this.an.functions.get(best.addr);
      if (!f || !f.blocks.length || f.blocks.some((b) => addr >= b.start && addr < b.end)) return best;
    }
    for (const f of this.an.functions.values()) if (f.blocks.some((b) => addr >= b.start && addr < b.end)) return this.byAddr.get(f.addr);
    return undefined;
  }

  private textAt(addr: number): string | undefined {
    const f = this.containing(addr); const fn = f ? this.an.functions.get(f.addr) : undefined;
    const bytes = readAt(this.img, addr, 16); if (!bytes) return undefined;
    return decode(fn?.thumb ? { ...this.an.mode, thumb: true } : this.an.mode, bytes, addr, 1, false)[0]?.text;
  }

  /** Addresses that refer to `addr` (for feature finding: no instruction text). */
  async refsTo(addr: number): Promise<{ from: number }[]> { return (this.an.xrefsTo.get(addr) ?? []).map((x) => ({ from: x.from })); }

  async xrefsTo(addr: number, limit = 2000): Promise<CodeRef[]> {
    const refs = (this.an.xrefsTo.get(addr) ?? []).slice(0, limit);
    return refs.map((r, i) => {
      const f = this.containing(r.from);
      return { from: r.from, to: r.to, type: refType[r.kind], ...(f ? { fn: f.name, fnAddr: f.addr } : {}), ...(i < 300 ? { text: this.textAt(r.from) } : {}) };
    });
  }

  async functionDetail(addr: number, maxOps = 6000): Promise<FunctionDetail> {
    const cf = this.byAddr.get(addr) ?? this.containing(addr); if (!cf) throw new Error(`No function at 0x${addr.toString(16)}.`);
    const f = this.an.functions.get(cf.addr)!; const { ops: list, truncated } = this.insnsOf(f, maxOps);
    const ops: CodeOp[] = list.map((x) => ({ addr: x.addr, bytes: hexBytes(x.bytes), text: x.text, type: opType(x), ...(x.target !== undefined ? { jump: x.target, target: this.nameAt(x.target) } : {}) }));
    const callers = (await this.xrefsTo(cf.addr, 500)).filter((r) => r.type === 'CALL' || r.type === 'CODE' || (r.type === 'DATA' && r.fnAddr !== undefined));
    const callees: CodeRef[] = [];
    for (const to of f.calls) { const t = this.byAddr.get(to); const from = [...(this.an.xrefsTo.get(to) ?? [])].find((x) => this.containing(x.from)?.addr === cf.addr)?.from ?? cf.addr; callees.push({ from, to, type: 'CALL', ...(t ? { fn: t.name, fnAddr: t.addr } : {}) }); }
    return { fn: cf, ops, callers, callees, truncated };
  }

  /** The instructions just before and from an address (for showing where an address sits). */
  async opsAround(addr: number, before: number, after: number): Promise<{ addr: number; text: string }[]> {
    const f = this.containing(addr); const fn = f ? this.an.functions.get(f.addr) : undefined;
    const mode = fn?.thumb ? { ...this.an.mode, thumb: true } : this.an.mode;
    const pre = fn ? this.insnsOf(fn).ops.filter((x) => x.addr < addr).slice(-before) : [];
    const bytes = readAt(this.img, addr, after * 16) ?? new Uint8Array();
    return [...pre, ...decode(mode, bytes, addr, after, false)].map((x) => ({ addr: x.addr, text: x.text }));
  }

  /** The function's control-flow map: its blocks and where each can go next. */
  async flowMap(addr: number): Promise<FlowMap> {
    const cf = this.byAddr.get(addr) ?? this.containing(addr); if (!cf) throw new Error(`No function at 0x${addr.toString(16)}.`);
    const f = this.an.functions.get(cf.addr)!; let edges = 0;
    const blocks = [...f.blocks].sort((x, y) => x.start - y.start).map((b): FlowBlock => {
      const jump = b.edges.find((e) => e.kind === 'jump' || e.kind === 'cond')?.to; const fail = b.edges.find((e) => e.kind === 'fall')?.to;
      edges += b.succ.length;
      return { addr: b.start, size: b.end - b.start, ops: b.ops, ...(jump !== undefined ? { jump } : {}), ...(fail !== undefined ? { fail } : {}), next: b.succ,
        kind: b.ret ? 'return' : b.ijump || b.switch ? 'indirect' : b.edges.some((e) => e.kind === 'cond') ? 'branch' : b.edges.some((e) => e.kind === 'jump') ? 'jump' : fail !== undefined ? 'fall' : 'end' };
    });
    return { fn: cf, blocks, edges, engine: 'built-in' };
  }

  close() { this.closed = true; this.a = undefined; }
}
