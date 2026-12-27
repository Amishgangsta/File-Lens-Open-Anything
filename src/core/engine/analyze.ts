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
 * File Lens's built-in code analysis: finds the functions of a program (start address, named symbols and exports,
 * unwind tables, every call, and code addresses the program names), follows each one block by block, and records
 * the control-flow map (blocks and the edges between them), calls, references to data and strings, and imports.
 */
import { decode, engineReady, type DecodeMode, type Flow, type Insn } from './disasm';
import { readAt, sectionAt, type Image, type ImageImport } from './loader';

export interface Block { start: number; end: number; succ: number[]; /** jump: taken branch; fall: next block; ijump: unresolved */ edges: { to: number; kind: 'jump' | 'fall' | 'cond' }[]; ops: number; ijump?: boolean; ret?: boolean; /** ends in a switch whose cases were read */ switch?: boolean; /** the switch's case targets in table order (case 0, 1, …) */ cases?: number[] }
export interface Fn {
  addr: number; name: string; blocks: Block[]; size: number; isImport: boolean; thumb?: boolean;
  /** Functions this one calls (and jumps to as a tail call). */
  calls: Set<number>; callers: Set<number>;
  /** Named by the program itself (symbol or export) rather than by File Lens. */
  named: boolean;
}
export type RefKind = 'call' | 'jump' | 'cond' | 'data' | 'string' | 'import';
export interface Xref { from: number; to: number; kind: RefKind }
export interface EngineString { addr: number; text: string; section: string; kind: 'ascii' | 'utf16le' }
export interface Analysis {
  img: Image; mode: DecodeMode; functions: Map<number, Fn>; xrefsTo: Map<number, Xref[]>; xrefsFrom: Map<number, Xref[]>;
  /** Import by the address code reaches it at (PLT stub / thunk, or the IAT / GOT slot). */
  importAt: Map<number, ImageImport>; strings: EngineString[]; instructions: number; seconds: number; notes: string[];
}

const FLOW_ENDS: Flow[] = ['jump', 'ret', 'ijump', 'stop'];
/** Functions that never return: code after a call to one is not followed. */
const NO_RETURN = new Set(['exit', '_exit', '_Exit', 'abort', 'quick_exit', '__stack_chk_fail', '__chk_fail', '__assert_fail', '__assert_rtn', '__cxa_throw', '__cxa_rethrow', '__cxa_bad_cast', '__cxa_bad_typeid',
  '__cxa_call_unexpected', '_Unwind_Resume', 'longjmp', '_longjmp', 'siglongjmp', '__longjmp_chk', 'pthread_exit', 'err', 'errx', 'verr', 'verrx', '__libc_start_main', '__fortify_fail',
  'std::terminate', '_ZSt9terminatev', '_ZSt17__throw_bad_allocv', '_ZSt20__throw_length_errorPKc', '_ZSt24__throw_out_of_range_fmtPKcz', '_ZSt19__throw_logic_errorPKc', '_ZSt20__throw_out_of_rangePKc',
  'ExitProcess', 'ExitThread', 'FatalExit', 'FatalAppExitA', 'FatalAppExitW', 'RaiseFailFastException', '_invalid_parameter_noinfo_noreturn', '__report_rangecheckfailure', '__fastfail', '_CxxThrowException', 'RtlExitUserProcess', 'RtlExitUserThread', 'NtTerminateProcess']);

export async function analyze(img: Image, opts: { maxInstructions?: number; onStage?: (s: string) => void; stopped?: () => boolean } = {}): Promise<Analysis> {
  const t0 = Date.now(); await engineReady(img.arch);
  const maxInsns = opts.maxInstructions ?? 8_000_000; const notes: string[] = [];
  const baseMode: DecodeMode = { arch: img.arch, bits: img.bits, bigEndian: img.bigEndian };
  const isCode = (a: number) => !!sectionAt(img, a)?.exec;
  const importBySlot = new Map(img.imports.map((i) => [i.slot, i]));
  const importAt = new Map<number, ImageImport>(importBySlot);
  const functions = new Map<number, Fn>(); const xrefsTo = new Map<number, Xref[]>(); const xrefsFrom = new Map<number, Xref[]>();
  const addRef = (from: number, to: number, kind: RefKind) => {
    const x = { from, to, kind };
    let b0 = xrefsFrom.get(from); if (b0?.some((y) => y.to === to && y.kind === kind)) return; // the same reference read twice
    let a = xrefsTo.get(to); if (!a) xrefsTo.set(to, (a = [])); if (a.length < 50_000) a.push(x);
    if (!b0) xrefsFrom.set(from, (b0 = [])); b0.push(x);
  };
  const names = new Map<number, string>(); const named = new Set<number>();
  for (const s of img.symbols) if (s.kind !== 'object' && !names.has(s.addr)) { names.set(s.addr, s.name); named.add(s.addr); }

  // Seeds: start address, named functions and exports, unwind-table starts. Code addresses found later join the queue.
  const queue: number[] = []; const queued = new Set<number>();
  const seed = (a: number) => { if (!queued.has(a) && isCode(a)) { queued.add(a); queue.push(a); } };
  seed(img.entry); for (const s of img.symbols) if (s.kind !== 'object') seed(s.addr); for (const a of img.unwindStarts) seed(a);
  // .init_array / .fini_array: constructors and destructors.
  for (const sec of img.sections) if (/init_array|fini_array|\.ctors|\.dtors/.test(sec.name)) {
    const b = readAt(img, sec.addr, sec.size); if (!b) continue; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const w = img.bits / 8;
    for (let o = 0; o + w <= b.length; o += w) seed(w === 8 ? Number(dv.getBigUint64(o, !img.bigEndian)) : dv.getUint32(o, !img.bigEndian));
  }

  const noReturnSlots = new Set(img.imports.filter((i) => NO_RETURN.has(i.name)).map((i) => i.slot));
  const noReturnAt = new Set(img.symbols.filter((x) => NO_RETURN.has(x.name)).map((x) => x.addr));
  // A call target that is an import stub (PLT entry or thunk), found by reading its first few instructions.
  const stubCache = new Map<number, ImageImport | null>();
  const stubImport = (t: number): ImageImport | undefined => {
    if (importAt.has(t)) return importAt.get(t);
    if (!stubCache.has(t)) {
      const b = readAt(img, t, 24); let found: ImageImport | null = null;
      if (b) {
        const run = decode(baseMode, b, t, 5, true); const adrp = run.find((x) => x.mnemonic === 'adrp'); const ldr = run.find((x) => /\[x16, #(0x[0-9a-f]+|\d+)\]/.test(x.text));
        for (const x of run) if (x.flow === 'ijump') {
          const slot = x.ref ?? (adrp?.ref !== undefined && ldr ? adrp.ref + Number(/#(0x[0-9a-f]+|\d+)\]/.exec(ldr.text)![1]) : undefined);
          if (slot !== undefined) found = importBySlot.get(slot) ?? null;
        }
      }
      stubCache.set(t, found);
    }
    return stubCache.get(t) ?? undefined;
  };
  const neverReturns = (x: Insn) => (x.flow === 'call' && x.target !== undefined && (noReturnAt.has(x.target) || NO_RETURN.has(stubImport(x.target)?.name ?? '')))
    || (x.flow === 'icall' && x.ref !== undefined && noReturnSlots.has(x.ref));
  // Text kept inside a code section is not code (its address is handed to a function, not called).
  const looksLikeText = (a: number) => {
    const b = readAt(img, a, 6); if (!b || b.length < 4) return false; let n = 0;
    if (b[0] === 0 && b[1] === 0) return true; // zero-filled data (a variable), not code
    for (const c of b) { if (c === 0) break; if ((c >= 0x20 && c < 0x7f) || c === 9 || c === 10 || c === 13) n++; else return false; }
    return n >= 4;
  };
  let total = 0; let lastReport = 0;
  const owner = new Map<number, number>(); // instruction address → function that claimed it first
  opts.onStage?.('finding functions');
  let breath = Date.now();
  while (queue.length && total < maxInsns) {
    // The desktop app does this work beside its window: stop for a moment many times a second so clicks and typing get through.
    if (Date.now() - breath > 12) { await new Promise((r) => setTimeout(r, 0)); breath = Date.now(); if (opts.stopped?.()) throw new Error('Another file was opened.'); }
    const start = queue.shift()!; if (functions.has(start)) continue;
    const thumb = img.arch === 'arm' && !!img.thumb?.has(start);
    const mode: DecodeMode = thumb ? { ...baseMode, thumb: true } : baseMode;
    const insns = new Map<number, Insn>(); const leaders = new Set<number>([start]); const work = [start]; const seen = new Set<number>();
    // Bytes already covered by an instruction of this function (a jump into the middle of one is not followed).
    const covered = new Map<number, number>(); const order: Insn[] = [];
    const inside = (a: number) => { for (let k = 1; k < 16; k++) { const s0 = covered.get(a - k); if (s0 !== undefined) return s0 > k; } return false; };
    const calls = new Set<number>();
    while (work.length && insns.size < 250_000) {
      const at = work.pop()!; if (seen.has(at) || !isCode(at)) continue; seen.add(at);
      if (at !== start && functions.has(at)) continue; // ran into another function: that is a tail
      const bytes = readAt(img, at, 4096); if (!bytes || !bytes.length) continue;
      const run = decode(mode, bytes, at, 1024, true);
      for (let i = 0; i < run.length; i++) {
        const x = run[i];
        if (insns.has(x.addr)) break; // joined code already followed
        if (inside(x.addr)) break; // overlaps an instruction already read: not real code
        if (x.addr !== start && (functions.has(x.addr) || (owner.has(x.addr) && owner.get(x.addr) !== start && names.has(x.addr)))) break;
        insns.set(x.addr, x); covered.set(x.addr, x.size); order.push(x); total++;
        // A switch: read its jump table and follow every case.
        if (x.flow === 'ijump' && img.arch === 'x86' && !(x.ref !== undefined && importBySlot.has(x.ref))) {
          const cases = switchCases(img, x, order); if (cases.length) { x.cases = cases; for (const c of new Set(cases)) { leaders.add(c); work.push(c); addRef(x.addr, c, 'jump'); } }
        }
        // Imports: called or jumped to through their slot.
        if (x.ref !== undefined && importBySlot.has(x.ref)) {
          // Called or jumped through the slot: a call to the import; read otherwise (its address taken).
          addRef(x.addr, x.ref, x.flow === 'icall' || x.flow === 'ijump' ? 'call' : 'import');
          if (x.flow === 'icall' || x.flow === 'ijump') calls.add(x.ref);
        } else if (x.ref !== undefined && sectionAt(img, x.ref)) {
          addRef(x.addr, x.ref, 'data');
          // A code address the program computes (lea, mov/push of an address, adr) is a function it hands on; a load
          // from a constant pool inside the code is not.
          if (isCode(x.ref) && x.flow === 'next' && /^(lea|mov|movabs|push|adr|add)$/.test(x.mnemonic) && !looksLikeText(x.ref)) seed(img.arch === 'arm' ? x.ref & ~1 : x.ref);
        }
        if (x.target !== undefined && isCode(x.target)) {
          if (x.flow === 'call') {
            addRef(x.addr, x.target, 'call'); calls.add(x.target);
            // ARM: bl keeps the instruction set, blx switches between ARM and Thumb.
            if (img.arch === 'arm' && thumb !== (x.mnemonic === 'blx')) (img.thumb ??= new Set()).add(x.target);
            seed(x.target);
          }
          else if (x.flow === 'jump' && (functions.has(x.target) || names.has(x.target)) && x.target !== start) { addRef(x.addr, x.target, 'jump'); calls.add(x.target); seed(x.target); }
          else if (x.flow === 'jump' || x.flow === 'cond') { addRef(x.addr, x.target, x.flow === 'cond' ? 'cond' : 'jump'); leaders.add(x.target); work.push(x.target); }
        }
        const next = x.addr + x.size;
        const delayed = x.delaySlot ? run[i + 1] : undefined;
        if (x.flow === 'cond') { const fall = delayed ? delayed.addr + delayed.size : next; leaders.add(fall); work.push(fall); if (delayed) { insns.set(delayed.addr, delayed); total++; } break; }
        if (neverReturns(x)) { x.flow = 'stop'; break; }
        if (FLOW_ENDS.includes(x.flow)) { if (delayed) { insns.set(delayed.addr, delayed); total++; } break; }
        if (i === run.length - 1) work.push(next);
      }
    }
    if (!insns.size) continue;
    for (const a of insns.keys()) if (!owner.has(a)) owner.set(a, start);
    const blocks = buildBlocks(insns, leaders);
    const lo = Math.min(...insns.keys()); const hiIns = [...insns.values()].reduce((m, x) => Math.max(m, x.addr + x.size), lo);
    // An import stub (PLT entry, thunk): a lone indirect jump through an import slot.
    // ARM64 PLT stub: adrp x16, page; ldr x17, [x16, #off]; … br x17 (the slot is page + off).
    if (img.arch === 'arm64' && insns.size <= 6) {
      const list = [...insns.values()].sort((a, b) => a.addr - b.addr);
      const adrp = list.find((x) => x.mnemonic === 'adrp'); const ldr = list.find((x) => x.mnemonic === 'ldr' && /\[x16, #(0x[0-9a-f]+|\d+)\]/.test(x.text));
      const br = list.find((x) => x.flow === 'ijump');
      if (adrp?.ref !== undefined && ldr && br) { const slot = adrp.ref + Number(/#(0x[0-9a-f]+|\d+)\]/.exec(ldr.text)![1]); if (importBySlot.has(slot)) { br.ref = slot; addRef(br.addr, slot, 'call'); } }
    }
    const first = insns.get(start)!; const stubImport = first.flow === 'ijump' && first.ref !== undefined ? importBySlot.get(first.ref) : undefined;
    const viaJmp = !stubImport && insns.size <= 4 && blocks.length === 1 ? [...insns.values()].find((x) => x.flow === 'ijump' && x.ref !== undefined && importBySlot.has(x.ref)) : undefined;
    const imp = stubImport ?? (viaJmp ? importBySlot.get(viaJmp.ref!) : undefined);
    if (imp) importAt.set(start, imp);
    functions.set(start, {
      addr: start, name: names.get(start) ?? (imp ? `sym.imp.${imp.name}` : start === img.entry ? 'entry0' : `fcn.${start.toString(16).padStart(8, '0')}`),
      blocks, size: hiIns - lo, isImport: !!imp, thumb: thumb || undefined, calls, callers: new Set(), named: named.has(start),
    });
    if (opts.onStage && total - lastReport > 200_000) { lastReport = total; opts.onStage(`finding functions (${functions.size.toLocaleString('en-US')} so far)`); }
  }
  if (total >= maxInsns) notes.push(`Stopped after ${maxInsns.toLocaleString('en-US')} instructions; the rest of the program was not followed.`);

  // Imports reached directly through their slot (Windows `call [slot]`) appear as import entries of their own.
  for (const [slot, imp] of importBySlot) if (!functions.has(slot) && xrefsTo.get(slot)?.length) {
    functions.set(slot, { addr: slot, name: `sym.imp.${imp.library ? imp.library.replace(/\.dll$/i, '') + '_' : ''}${imp.name}`, blocks: [], size: 0, isImport: true, calls: new Set(), callers: new Set(), named: true });
  }
  for (const f of functions.values()) for (const c of f.calls) functions.get(c)?.callers.add(f.addr);
  // Call targets inside a function that was never started on its own (rare): they stay references only.

  findMain(img, functions, xrefsFrom, importAt);
  opts.onStage?.('collecting strings');
  // Text inside a code section (small programs keep data there too) counts where no function's code is.
  const covered: [number, number][] = [];
  for (const f of functions.values()) for (const b of f.blocks) covered.push([b.start, b.end]);
  const strings = findStrings(img, 400_000, covered);
  const strAt = new Set(strings.map((s) => s.addr));
  for (const [to, list] of xrefsTo) if (strAt.has(to)) for (const x of list) if (x.kind === 'data') x.kind = 'string';
  return { img, mode: baseMode, functions, xrefsTo, xrefsFrom, importAt, strings, instructions: total, seconds: (Date.now() - t0) / 1000, notes };
}

function buildBlocks(insns: Map<number, Insn>, leaders: Set<number>): Block[] {
  const addrs = [...insns.keys()].sort((a, b) => a - b); const blocks: Block[] = []; let cur: Block | null = null;
  for (let i = 0; i < addrs.length; i++) {
    const x = insns.get(addrs[i])!;
    const startNew = !cur || leaders.has(x.addr) || cur.end !== x.addr;
    if (startNew) {
      if (cur && cur.end === x.addr && !cur.edges.length && !cur.ret && !cur.ijump) cur.edges.push({ to: x.addr, kind: 'fall' });
      cur = { start: x.addr, end: x.addr, succ: [], edges: [], ops: 0 }; blocks.push(cur);
    }
    cur!.end = x.addr + x.size; cur!.ops++;
    const inDelay = i > 0 && insns.get(addrs[i - 1])?.delaySlot;
    const ctl = inDelay ? insns.get(addrs[i - 1])! : x;
    if (x.delaySlot) continue; // the block ends after its delay slot
    if (ctl.flow === 'cond') { if (ctl.target !== undefined && insns.has(ctl.target)) cur!.edges.push({ to: ctl.target, kind: 'cond' }); cur!.edges.push({ to: x.addr + x.size, kind: 'fall' }); cur = null; }
    else if (ctl.flow === 'jump') { if (ctl.target !== undefined && insns.has(ctl.target)) cur!.edges.push({ to: ctl.target, kind: 'jump' }); cur = null; }
    else if (ctl.flow === 'ret' || ctl.flow === 'stop') { cur!.ret = ctl.flow === 'ret'; cur = null; }
    else if (ctl.flow === 'ijump') { if (ctl.cases?.length) { cur!.cases = ctl.cases; for (const c of new Set(ctl.cases)) cur!.edges.push({ to: c, kind: 'jump' }); } else cur!.ijump = true; cur!.switch = !!ctl.cases?.length; cur = null; }
  }
  for (const b of blocks) { b.edges = b.edges.filter((e) => insns.has(e.to)); b.succ = [...new Set(b.edges.map((e) => e.to))]; }
  return blocks;
}

/** Linux programs start main through __libc_start_main: the code address handed to it is main. */
function findMain(img: Image, functions: Map<number, Fn>, xrefsFrom: Map<number, Xref[]>, importAt: Map<number, ImageImport>) {
  if ([...functions.values()].some((f) => f.name === 'main')) return;
  const entry = functions.get(img.entry); if (!entry) return;
  const libcStart = [...importAt].filter(([, i]) => i.name === '__libc_start_main').map(([a]) => a); if (!libcStart.length) return;
  const refs = [...xrefsFrom.entries()].filter(([a]) => a >= entry.addr && a < entry.addr + Math.max(entry.size, 1)).sort((a, b) => a[0] - b[0]).flatMap(([, x]) => x);
  let candidate: number | undefined;
  for (const r of refs) {
    if (r.kind === 'data' && functions.has(r.to)) candidate = r.to;
    if ((r.kind === 'import' || r.kind === 'call') && libcStart.includes(r.to)) break;
  }
  const f = candidate !== undefined ? functions.get(candidate) : undefined;
  if (f && !f.named) f.name = 'main';
}

/** Printable text (4+ characters) in the program's data: plain and UTF-16. */
export function findStrings(img: Image, max = 400_000, code: [number, number][] = []): EngineString[] {
  const out: EngineString[] = [];
  const sorted = [...code].sort((a, b) => a[0] - b[0]);
  const inCode = (a: number) => { let lo = 0, hi = sorted.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (sorted[m][1] <= a) lo = m + 1; else if (sorted[m][0] > a) hi = m - 1; else return true; } return false; };
  const printable = (c: number) => (c >= 0x20 && c < 0x7f) || c === 9 || c === 10 || c === 13;
  for (const s of img.sections) {
    if (!s.fileSize || (s.exec && !sorted.length)) continue;
    const before = out.length;
    const b = img.file.subarray(s.fileOffset, s.fileOffset + s.fileSize);
    let i = 0;
    while (i < b.length && out.length < max) {
      if (printable(b[i])) {
        let j = i; while (j < b.length && printable(b[j])) j++;
        if (j - i >= 4 && (j === b.length || b[j] === 0)) out.push({ addr: s.addr + i, text: String.fromCharCode(...b.subarray(i, Math.min(j, i + 2000))), section: s.name, kind: 'ascii' });
        if (j - i >= 4 || b[j] !== 0) { i = j + 1; continue; }
      }
      if (i + 8 < b.length && printable(b[i]) && b[i + 1] === 0 && printable(b[i + 2]) && b[i + 3] === 0) {
        let j = i; let t = ''; while (j + 1 < b.length && printable(b[j]) && b[j + 1] === 0 && t.length < 2000) { t += String.fromCharCode(b[j]); j += 2; }
        if (t.length >= 4) { out.push({ addr: s.addr + i, text: t, section: s.name, kind: 'utf16le' }); i = j + 2; continue; }
      }
      i++;
    }
    // In a code section, only text outside the code that was followed.
    if (s.exec) { const keep = out.splice(before).filter((x) => !inCode(x.addr) && x.text.length >= 6); out.push(...keep); }
  }
  return out;
}

/**
 * The cases of an x86 switch, read from its jump table. Two common shapes:
 *   position-independent: lea T,[rip+table]; movsxd r,[T+i*4]; add r,T; jmp r   (entries are offsets from the table)
 *   absolute: jmp [i*4/8 + table]   (entries are addresses)
 * The number of cases comes from the bounds check before it (cmp i, N; ja default); without one, entries are read
 * while they point into code (at most 512).
 */
function switchCases(img: Image, jmp: Insn, order: Insn[]): number[] {
  const back = order.slice(-24, -1).reverse();
  let bound: number | undefined;
  for (const x of back) {
    const m = /^cmp [^,]+,(0x[0-9a-f]+|\d+)$/.exec(x.text);
    if (m) { const nextIsJa = order[order.indexOf(x) + 1]; const n = Number(m[1]); bound = /^ja\b/.test(nextIsJa?.text ?? '') ? n + 1 : /^jae\b/.test(nextIsJa?.text ?? '') ? n : n + 1; break; }
  }
  const limit = Math.min(bound ?? 512, 4096); const exec = (a: number) => !!sectionAt(img, a)?.exec;
  const out: number[] = [];
  if (jmp.table && jmp.flow === 'ijump' && /\[/.test(jmp.text)) {
    const w = jmp.table.scale === 8 ? 8 : 4; const b = readAt(img, jmp.table.addr, limit * w); if (!b) return [];
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 0; i + w <= b.length && i / w < limit; i += w) { const t = w === 8 ? Number(dv.getBigUint64(i, true)) : dv.getUint32(i, true); if (!exec(t)) { if (bound === undefined) break; continue; } out.push(t); }
  } else if (/^(?:notrack )?jmp (\w+)$/.test(jmp.text) && back.some((x) => x.mnemonic === 'mov' && x.table !== undefined && x.text.startsWith(`mov ${/^(?:notrack )?jmp (\w+)$/.exec(jmp.text)![1]},`))) {
    // mov r,[i*8+TABLE] ; jmp r — an absolute table loaded into a register first (unoptimised code).
    const ld = back.find((x) => x.mnemonic === 'mov' && x.table !== undefined && x.text.startsWith(`mov ${/^(?:notrack )?jmp (\w+)$/.exec(jmp.text)![1]},`))!;
    const w = ld.table!.scale === 8 ? 8 : 4; const b = readAt(img, ld.table!.addr, limit * w); if (!b) return [];
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 0; i + w <= b.length && i / w < limit; i += w) { const t = w === 8 ? Number(dv.getBigUint64(i, true)) : dv.getUint32(i, true); if (!exec(t)) { if (bound === undefined) break; continue; } out.push(t); }
  } else {
    // movsxd r,[BASE+i*4] ; add r,BASE ; jmp r — BASE was set by lea BASE,[rip+table], perhaps long before.
    const load = back.find((x) => /^movsxd \w+,(?:dword ptr )?\[(\w+)\+\w+\*4\]$/.test(x.text));
    const reg = load && back.some((x) => /^add /.test(x.text)) ? /\[(\w+)\+/.exec(load.text)![1] : undefined;
    const lea = reg ? [...order].reverse().find((x) => x.mnemonic === 'lea' && x.ref !== undefined && new RegExp(`^lea ${reg},`).test(x.text)) : undefined;
    const b = lea?.ref !== undefined ? readAt(img, lea.ref, limit * 4) : undefined;
    if (b && lea?.ref !== undefined) {
      const base = lea.ref; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      for (let i = 0; i + 4 <= b.length && i / 4 < limit; i += 4) { const t = base + dv.getInt32(i, true); if (!exec(t)) { if (bound === undefined) break; continue; } out.push(t); }
    }
  }
  if (!out.length) {
    // lea T,[rip+table] ; … ; add r,T ; jmp r — entries are offsets from the table (unoptimised position-independent code).
    const jr = /^(?:notrack )?jmp (\w+)$/.exec(jmp.text)?.[1];
    const add = jr ? back.find((x) => new RegExp(`^add ${jr},(\\w+)$`).test(x.text)) : undefined;
    const other = add ? new RegExp(`^add ${jr},(\\w+)$`).exec(add.text)![1] : undefined;
    const lea = other ? order.slice(0, order.indexOf(add!)).reverse().find((x) => x.mnemonic === 'lea' && x.ref !== undefined && x.text.startsWith(`lea ${other},`)) : undefined;
    if (lea?.ref !== undefined && back.some((x) => /^(movsxd|mov) \w+,(?:dword ptr )?\[\w+\+\w+(\*\d)?\]$/.test(x.text))) {
      const base = lea.ref; const b = readAt(img, base, limit * 4);
      if (b) { const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let i = 0; i + 4 <= b.length && i / 4 < limit; i += 4) { const t = base + dv.getInt32(i, true); if (!exec(t)) { if (bound === undefined) break; continue; } out.push(t); } }
    }
  }
  return out; // in table order (a target can appear for several cases)
}
