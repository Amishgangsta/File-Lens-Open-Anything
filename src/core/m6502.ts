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
 * 6502 code reader and reassembler: follows a cartridge's code from its entry points, separates code
 * from data, and writes ca65 assembly source that assembles back to the same bytes. Used for 6502
 * cartridges (Atari 5200, NES program banks) so a game's program can be read, changed and rebuilt.
 */

type Mode = 'imp' | 'acc' | 'imm' | 'zp' | 'zpx' | 'zpy' | 'abs' | 'abx' | 'aby' | 'ind' | 'izx' | 'izy' | 'rel';
const LEN: Record<Mode, number> = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, abs: 3, abx: 3, aby: 3, ind: 3, izx: 2, izy: 2, rel: 2 };

/** The 151 documented 6502 instructions: opcode → [mnemonic, addressing mode]. */
const OPS: Record<number, [string, Mode]> = {};
const def = (m: string, list: Array<[number, Mode]>) => { for (const [op, mode] of list) OPS[op] = [m, mode]; };
def('adc', [[0x69, 'imm'], [0x65, 'zp'], [0x75, 'zpx'], [0x6d, 'abs'], [0x7d, 'abx'], [0x79, 'aby'], [0x61, 'izx'], [0x71, 'izy']]);
def('and', [[0x29, 'imm'], [0x25, 'zp'], [0x35, 'zpx'], [0x2d, 'abs'], [0x3d, 'abx'], [0x39, 'aby'], [0x21, 'izx'], [0x31, 'izy']]);
def('asl', [[0x0a, 'acc'], [0x06, 'zp'], [0x16, 'zpx'], [0x0e, 'abs'], [0x1e, 'abx']]);
def('bit', [[0x24, 'zp'], [0x2c, 'abs']]);
for (const [m, op] of [['bpl', 0x10], ['bmi', 0x30], ['bvc', 0x50], ['bvs', 0x70], ['bcc', 0x90], ['bcs', 0xb0], ['bne', 0xd0], ['beq', 0xf0]] as const) def(m, [[op, 'rel']]);
def('brk', [[0x00, 'imp']]);
def('cmp', [[0xc9, 'imm'], [0xc5, 'zp'], [0xd5, 'zpx'], [0xcd, 'abs'], [0xdd, 'abx'], [0xd9, 'aby'], [0xc1, 'izx'], [0xd1, 'izy']]);
def('cpx', [[0xe0, 'imm'], [0xe4, 'zp'], [0xec, 'abs']]);
def('cpy', [[0xc0, 'imm'], [0xc4, 'zp'], [0xcc, 'abs']]);
def('dec', [[0xc6, 'zp'], [0xd6, 'zpx'], [0xce, 'abs'], [0xde, 'abx']]);
def('eor', [[0x49, 'imm'], [0x45, 'zp'], [0x55, 'zpx'], [0x4d, 'abs'], [0x5d, 'abx'], [0x59, 'aby'], [0x41, 'izx'], [0x51, 'izy']]);
for (const [m, op] of [['clc', 0x18], ['sec', 0x38], ['cli', 0x58], ['sei', 0x78], ['clv', 0xb8], ['cld', 0xd8], ['sed', 0xf8], ['tax', 0xaa], ['txa', 0x8a], ['dex', 0xca], ['inx', 0xe8], ['tay', 0xa8], ['tya', 0x98], ['dey', 0x88], ['iny', 0xc8], ['txs', 0x9a], ['tsx', 0xba], ['pha', 0x48], ['pla', 0x68], ['php', 0x08], ['plp', 0x28], ['nop', 0xea], ['rti', 0x40], ['rts', 0x60]] as const) def(m, [[op, 'imp']]);
def('inc', [[0xe6, 'zp'], [0xf6, 'zpx'], [0xee, 'abs'], [0xfe, 'abx']]);
def('jmp', [[0x4c, 'abs'], [0x6c, 'ind']]);
def('jsr', [[0x20, 'abs']]);
def('lda', [[0xa9, 'imm'], [0xa5, 'zp'], [0xb5, 'zpx'], [0xad, 'abs'], [0xbd, 'abx'], [0xb9, 'aby'], [0xa1, 'izx'], [0xb1, 'izy']]);
def('ldx', [[0xa2, 'imm'], [0xa6, 'zp'], [0xb6, 'zpy'], [0xae, 'abs'], [0xbe, 'aby']]);
def('ldy', [[0xa0, 'imm'], [0xa4, 'zp'], [0xb4, 'zpx'], [0xac, 'abs'], [0xbc, 'abx']]);
def('lsr', [[0x4a, 'acc'], [0x46, 'zp'], [0x56, 'zpx'], [0x4e, 'abs'], [0x5e, 'abx']]);
def('ora', [[0x09, 'imm'], [0x05, 'zp'], [0x15, 'zpx'], [0x0d, 'abs'], [0x1d, 'abx'], [0x19, 'aby'], [0x01, 'izx'], [0x11, 'izy']]);
def('rol', [[0x2a, 'acc'], [0x26, 'zp'], [0x36, 'zpx'], [0x2e, 'abs'], [0x3e, 'abx']]);
def('ror', [[0x6a, 'acc'], [0x66, 'zp'], [0x76, 'zpx'], [0x6e, 'abs'], [0x7e, 'abx']]);
def('sbc', [[0xe9, 'imm'], [0xe5, 'zp'], [0xf5, 'zpx'], [0xed, 'abs'], [0xfd, 'abx'], [0xf9, 'aby'], [0xe1, 'izx'], [0xf1, 'izy']]);
def('sta', [[0x85, 'zp'], [0x95, 'zpx'], [0x8d, 'abs'], [0x9d, 'abx'], [0x99, 'aby'], [0x81, 'izx'], [0x91, 'izy']]);
def('stx', [[0x86, 'zp'], [0x96, 'zpy'], [0x8e, 'abs']]);
def('sty', [[0x84, 'zp'], [0x94, 'zpx'], [0x8c, 'abs']]);

export type Insn = { addr: number; op: number; mnemonic: string; mode: Mode; len: number; operand: number; target?: number };

/** Decodes the instruction at `addr`, or null for an undocumented opcode or one that runs past the end. */
export function decode(bytes: Uint8Array, base: number, addr: number): Insn | null {
  const i = addr - base;
  if (i < 0 || i >= bytes.length) return null;
  const d = OPS[bytes[i]];
  if (!d) return null;
  const [mnemonic, mode] = d;
  const len = LEN[mode];
  if (i + len > bytes.length) return null;
  const operand = len === 2 ? bytes[i + 1] : len === 3 ? bytes[i + 1] | (bytes[i + 2] << 8) : 0;
  const target = mode === 'rel' ? (addr + 2 + ((operand << 24) >> 24)) & 0xffff : (mnemonic === 'jmp' && mode === 'abs') || mnemonic === 'jsr' ? operand : undefined;
  return { addr, op: bytes[i], mnemonic, mode, len, operand, target };
}

/** Where each part of the file sits in the console's memory: `addr` is the address used for labels; `mirrors` show the same bytes. */
export type Segment = { fileOffset: number; size: number; addr: number; mirrors: number[] };
export type Layout = { name: string; segments: Segment[] };

export type CodeMap = { layout: Layout; code: Map<number, Insn>; functions: Set<number>; labels: Set<number>; indirectJumps: number[]; stoppedAt: number[] };

/** Maps a memory address to its label address (the segment's `addr` range), or -1 when it is not in the cartridge. */
export function folder(layout: Layout): (a: number) => number {
  return (a: number) => {
    for (const s of layout.segments) for (const m of [s.addr, ...s.mirrors]) if (a >= m && a < m + s.size) return s.addr + (a - m);
    return -1;
  };
}

/** The bytes at a label address. */
function byteAt(file: Uint8Array, layout: Layout, a: number): number {
  for (const s of layout.segments) if (a >= s.addr && a < s.addr + s.size) return file[s.fileOffset + (a - s.addr)];
  return -1;
}

function decodeIn(file: Uint8Array, layout: Layout, addr: number): Insn | null {
  const b0 = byteAt(file, layout, addr);
  const d = OPS[b0];
  if (b0 < 0 || !d) return null;
  const [mnemonic, mode] = d;
  const len = LEN[mode];
  const b1 = len > 1 ? byteAt(file, layout, addr + 1) : 0, b2 = len > 2 ? byteAt(file, layout, addr + 2) : 0;
  if (b1 < 0 || b2 < 0) return null;
  const operand = len === 2 ? b1 : len === 3 ? b1 | (b2 << 8) : 0;
  const target = mode === 'rel' ? (addr + 2 + ((operand << 24) >> 24)) & 0xffff : (mnemonic === 'jmp' && mode === 'abs') || mnemonic === 'jsr' ? operand : undefined;
  return { addr, op: b0, mnemonic, mode, len, operand, target };
}

/** Follows the code from the entry points (recursive descent), in the given memory layout. */
export function traceCode(file: Uint8Array, layout: Layout, entries: number[]): CodeMap {
  const fold = folder(layout);
  const code = new Map<number, Insn>(), functions = new Set<number>(), labels = new Set<number>();
  const indirectJumps: number[] = [], stoppedAt: number[] = [];
  const todo: number[] = [];
  for (const e of entries) { const a = fold(e); if (a >= 0) { functions.add(a); labels.add(a); todo.push(a); } }
  while (todo.length) {
    let pc = todo.pop()!;
    for (;;) {
      if (code.has(pc)) break;
      const ins = decodeIn(file, layout, pc);
      if (!ins) { stoppedAt.push(pc); break; }
      let overlap = false;
      for (let k = 1; k < ins.len; k++) if (code.has(pc + k)) overlap = true;
      if (overlap) { stoppedAt.push(pc); break; }
      code.set(pc, ins);
      if (ins.target !== undefined) {
        const t = fold(ins.target);
        if (t >= 0) { labels.add(t); if (ins.mnemonic === 'jsr') functions.add(t); todo.push(t); }
      }
      if (ins.mnemonic === 'jmp' && ins.mode === 'ind') indirectJumps.push(pc);
      if (['rts', 'rti', 'brk', 'jmp'].includes(ins.mnemonic)) break;
      pc += ins.len;
    }
  }
  return { layout, code, functions, labels, indirectJumps, stoppedAt };
}

/**
 * Addresses the code builds from two immediate values and stores into neighbouring bytes (low byte then high
 * byte, e.g. an interrupt or display-list vector): code reached that way is followed too.
 */
export function storedAddresses(map: CodeMap, vectorSlots?: [number, number]): number[] {
  const out = new Set<number>();
  const slot = (a: number) => !vectorSlots || (a >= vectorSlots[0] && a <= vectorSlots[1]);
  const regs: Record<string, number | undefined> = {};
  const stores = new Map<number, number>();
  for (const ins of [...map.code.values()].sort((a, b) => a.addr - b.addr)) {
    const r = ins.mnemonic[2];
    if (['lda', 'ldx', 'ldy'].includes(ins.mnemonic)) regs[r] = ins.mode === 'imm' ? ins.operand : undefined;
    else if (['sta', 'stx', 'sty'].includes(ins.mnemonic) && (ins.mode === 'zp' || ins.mode === 'abs')) {
      const v = regs[ins.mnemonic[2]];
      if (v !== undefined) stores.set(ins.operand, v);
      const lo = stores.get(ins.operand - 1), hi = stores.get(ins.operand + 1);
      if (v !== undefined && lo !== undefined && slot(ins.operand - 1)) out.add(lo | (v << 8));
      if (v !== undefined && hi !== undefined && slot(ins.operand)) out.add(v | (hi << 8));
    } else if (!['sta', 'stx', 'sty', 'cmp', 'cpx', 'cpy', 'bit', 'nop', 'clc', 'sec', 'cld', 'sei', 'cli'].includes(ins.mnemonic)) {
      if (['tax', 'tay', 'txa', 'tya', 'inx', 'iny', 'dex', 'dey', 'pla', 'adc', 'sbc', 'and', 'ora', 'eor', 'asl', 'lsr', 'rol', 'ror', 'jsr'].includes(ins.mnemonic)) for (const k of Object.keys(regs)) regs[k] = undefined;
    }
    if (['rts', 'rti', 'jmp'].includes(ins.mnemonic)) for (const k of Object.keys(regs)) regs[k] = undefined;
  }
  return [...out];
}

/** Traces from the entry points, then again from addresses the code stores as vectors, until nothing new is found. */
export function traceWithVectors(file: Uint8Array, layout: Layout, entries: number[], vectorSlots?: [number, number]): CodeMap & { vectorSeeds: number[] } {
  const fold = folder(layout);
  let seeds = [...entries];
  let map = traceCode(file, layout, seeds);
  const vectorSeeds: number[] = [];
  // A stored address is followed only when tracing from it alone never runs into something that is not code.
  const clean = (a: number) => traceCode(file, layout, [a]).stoppedAt.length === 0;
  for (let round = 0; round < 8; round++) {
    const fresh = storedAddresses(map, vectorSlots).filter((a) => fold(a) >= 0 && !map.code.has(fold(a)) && !seeds.includes(a) && clean(a));
    if (!fresh.length) break;
    vectorSeeds.push(...fresh); seeds = [...seeds, ...fresh];
    map = traceCode(file, layout, seeds);
  }
  return { ...map, vectorSeeds };
}

/** The Atari 5200's interrupt and display vectors in RAM (VIMIRQ … VTIMR4). */
export const ATARI5200_VECTORS: [number, number] = [0x0200, 0x021b];

/** The ways an Atari 5200 cartridge of this size can be wired; the reassembler keeps the one whose code reads sensibly. */
export function atari5200Layouts(size: number): Layout[] {
  if (size === 32768) return [{ name: '32 KB at 0x4000', segments: [{ fileOffset: 0, size, addr: 0x4000, mirrors: [] }] }];
  if (size === 16384) return [
    { name: 'one chip: 16 KB at 0x4000, repeated at 0x8000', segments: [{ fileOffset: 0, size, addr: 0x4000, mirrors: [0x8000] }] },
    { name: 'two chips: first 8 KB at 0x4000 and 0x6000, second 8 KB at 0x8000 and 0xA000', segments: [{ fileOffset: 0, size: 8192, addr: 0x6000, mirrors: [0x4000] }, { fileOffset: 8192, size: 8192, addr: 0x8000, mirrors: [0xa000] }] },
  ];
  const mirrors: number[] = []; for (let m = 0x4000 + size; m < 0xc000; m += size) mirrors.push(m);
  return [{ name: `${size / 1024} KB repeated across 0x4000–0xBFFF`, segments: [{ fileOffset: 0, size, addr: 0xc000 - size, mirrors: mirrors.filter((m) => m !== 0xc000 - size).concat(0xc000 - size === 0x4000 ? [] : [0x4000]) }] }];
}

/** Traces every candidate layout and keeps the one with the most code and fewest dead ends. */
export function bestLayout(file: Uint8Array, layouts: Layout[], entries: number[], vectorSlots?: [number, number]): CodeMap {
  const scored = layouts.map((l) => { const m = traceWithVectors(file, l, entries, vectorSlots); return { m, score: m.code.size - 40 * m.stoppedAt.length }; });
  return scored.sort((a, b) => b.score - a.score)[0].m;
}

const h2 = (n: number) => `$${n.toString(16).toUpperCase().padStart(2, '0')}`;
const h4 = (n: number) => `$${n.toString(16).toUpperCase().padStart(4, '0')}`;
const label = (a: number, fn: boolean) => `${fn ? 'sub' : 'L'}_${a.toString(16).toUpperCase().padStart(4, '0')}`;

export type Reassembly = { source: string; linkerConfig: string; codeBytes: number; dataBytes: number; instructions: number; functions: number; labels: number; indirectJumps: number[]; layout: string };

/**
 * ca65 source for the whole cartridge in its memory layout: traced code as instructions (targets as labels),
 * everything else as data. Operands the original wrote in long form for a short address are kept long (a:),
 * and references through a mirror keep their address (with the label in a comment), so the bytes are the same.
 */
export function reassemble(file: Uint8Array, map: CodeMap, title: string, notes: string[] = []): Reassembly {
  const fold = folder(map.layout);
  const inside = new Set<number>();
  for (const ins of map.code.values()) for (let k = 1; k < ins.len; k++) inside.add(ins.addr + k);
  const placed = (a: number) => map.labels.has(a) && !inside.has(a);
  const name = (a: number) => label(a, map.functions.has(a));
  const ref = (t: number): { text: string; note?: string } => {
    const c = fold(t);
    if (c >= 0 && placed(c)) return c === t ? { text: name(c) } : { text: h4(t), note: `= ${name(c)} (through a mirror)` };
    return { text: h4(t) };
  };
  const operand = (ins: Insn): { text: string; note?: string } => {
    const o = ins.operand;
    switch (ins.mode) {
      case 'imp': return { text: '' };
      case 'acc': return { text: 'a' };
      case 'imm': return { text: `#${h2(o)}` };
      case 'zp': return { text: h2(o) };
      case 'zpx': return { text: `${h2(o)},x` };
      case 'zpy': return { text: `${h2(o)},y` };
      case 'abs': return ins.target !== undefined ? ref(ins.target) : { text: o < 0x100 ? `a:${h4(o)}` : h4(o) };
      case 'abx': return { text: `${o < 0x100 ? 'a:' : ''}${h4(o)},x` };
      case 'aby': return { text: `${o < 0x100 ? 'a:' : ''}${h4(o)},y` };
      case 'ind': return { text: `(${h4(o)})` };
      case 'izx': return { text: `(${h2(o)},x)` };
      case 'izy': return { text: `(${h2(o)}),y` };
      case 'rel': return ref(ins.target!);
    }
  };
  const out: string[] = [
    `; ${title}`,
    '; Reassembled by File Lens from the original cartridge. Assemble with:',
    ';   ca65 game.s -o game.o && ld65 -C game.cfg game.o -o game.bin',
    '; The result is the same cartridge, byte for byte (File Lens checks its SHA-256).',
    `; Memory layout: ${map.layout.name}.`,
    ...notes.map((n) => `; ${n}`),
    '',
    '.setcpu "6502"',
  ];
  let codeBytes = 0, dataBytes = 0;
  // Parts that follow each other both in the file and in memory are written as one section, so code may run
  // (and branch) from one into the next, as it does on the console.
  const merged: Segment[] = [];
  for (const sg of map.layout.segments) {
    const last = merged[merged.length - 1];
    if (last && last.addr + last.size === sg.addr && last.fileOffset + last.size === sg.fileOffset) merged[merged.length - 1] = { ...last, size: last.size + sg.size, mirrors: [...last.mirrors, ...sg.mirrors] };
    else merged.push({ ...sg });
  }
  merged.forEach((seg, si) => {
    out.push('', `.segment "ROM${si}"                       ; file ${h4(seg.fileOffset)}–${h4(seg.fileOffset + seg.size - 1)}, at ${h4(seg.addr)}${seg.mirrors.length ? ` (also ${seg.mirrors.map(h4).join(', ')})` : ''}`, '');
    let run: number[] = [], runAt = seg.addr;
    const flush = () => { for (let i = 0; i < run.length; i += 16) out.push(`        .byte ${run.slice(i, i + 16).map(h2).join(',')}`.padEnd(90) + `; ${h4(runAt + i)}`); run = []; };
    for (let a = seg.addr; a < seg.addr + seg.size;) {
      const ins = map.code.get(a);
      if (ins) {
        flush();
        if (placed(a)) out.push(map.functions.has(a) ? `\n${name(a)}:` : `${name(a)}:`);
        const op = operand(ins);
        out.push(`        ${ins.mnemonic} ${op.text}`.trimEnd().padEnd(40) + `; ${h4(a)}${op.note ? `  ${op.note}` : ''}`);
        codeBytes += ins.len; a += ins.len;
      } else {
        if (placed(a)) { flush(); out.push(`${name(a)}:`); }
        if (!run.length) runAt = a;
        run.push(file[seg.fileOffset + (a - seg.addr)]); dataBytes++; a++;
      }
    }
    flush();
  });
  const cfg = ['MEMORY {', ...merged.map((s, i) => `  ROM${i}: start = ${h4(s.addr)}, size = ${h4(s.size)}, fill = yes, fillval = $FF, file = %O;`), '}', 'SEGMENTS {', ...merged.map((_, i) => `  ROM${i}: load = ROM${i}, type = ro;`), '}', ''].join('\n');
  return { source: out.join('\n') + '\n', linkerConfig: cfg, codeBytes, dataBytes, instructions: map.code.size, functions: map.functions.size, labels: map.labels.size, indirectJumps: map.indirectJumps, layout: map.layout.name };
}
