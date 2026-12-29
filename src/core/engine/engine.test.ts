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
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from './analyze';
import { classify, decode, engineReady } from './disasm';
import { loadImage, readAt, type Image } from './loader';
import { decompileFunction } from './decompile';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { makeTestExe, TEST_EXE } from '../testWinExe';
import { BuiltinSession } from '../../../electron/builtinCodeview';
import { RizinSession } from '../../../electron/codeview';

const rizinPath = ['/usr/bin/rizin', '/usr/local/bin/rizin'].find((p) => existsSync(p));

/**
 * A hand-made x86-64 program with a known shape:
 *   0x1000 push rbp | 0x1001 cmp edi,0 ; je 0x100d | 0x1006 call 0x1010 ; jmp 0x1001 (loop) | 0x100d pop rbp ; ret
 *   0x1010 lea rdi,[rip → 0x2000 "hello world"] ; ret
 */
function tiny(): Image {
  const code = [0x55, 0x83, 0xff, 0x00, 0x74, 0x07, 0xe8, 0x05, 0x00, 0x00, 0x00, 0xeb, 0xf4, 0x5d, 0xc3, 0x90, 0x48, 0x8d, 0x3d, 0xe9, 0x0f, 0x00, 0x00, 0xc3];
  const file = new Uint8Array(0x110); file.set(code, 0); file.set(Buffer.from('hello world\0', 'latin1'), 0x100);
  return { format: 'elf', arch: 'x86', bits: 64, bigEndian: false, base: 0x1000, entry: 0x1000, file, symbols: [], imports: [], unwindStarts: [],
    sections: [{ name: '.text', addr: 0x1000, size: code.length, fileOffset: 0, fileSize: code.length, read: true, write: false, exec: true },
      { name: '.rodata', addr: 0x2000, size: 12, fileOffset: 0x100, fileSize: 12, read: true, write: false, exec: false }] };
}

describe('built-in engine: x86-64 analysis', () => {
  it('finds both functions, the blocks, the loop and the string reference', async () => {
    const a = await analyze(tiny());
    expect([...a.functions.keys()].sort()).toEqual([0x1000, 0x1010]);
    const f = a.functions.get(0x1000)!;
    expect(f.name).toBe('entry0');
    expect(f.blocks.map((b) => [b.start, b.end])).toEqual([[0x1000, 0x1001], [0x1001, 0x1006], [0x1006, 0x100d], [0x100d, 0x100f]]);
    const byStart = new Map(f.blocks.map((b) => [b.start, b]));
    expect(byStart.get(0x1001)!.succ.sort()).toEqual([0x1006, 0x100d]);
    expect(byStart.get(0x1006)!.succ).toEqual([0x1001]); // the loop back
    expect(byStart.get(0x100d)!.ret).toBe(true);
    expect([...f.calls]).toEqual([0x1010]);
    expect(a.functions.get(0x1010)!.callers.has(0x1000)).toBe(true);
    expect(a.strings.find((s) => s.addr === 0x2000)?.text).toBe('hello world');
    expect(a.xrefsTo.get(0x2000)).toEqual([{ from: 0x1010, to: 0x2000, kind: 'string' }]);
  });
  it('decodes with control-flow kinds and targets', async () => {
    const img = tiny(); await engineReady('x86');
    const ops = decode({ arch: 'x86', bits: 64, bigEndian: false }, readAt(img, 0x1000, 24)!, 0x1000, 20, false);
    expect(ops.map((x) => x.flow)).toEqual(['next', 'next', 'cond', 'call', 'jump', 'next', 'ret', 'next', 'next', 'ret']);
    expect(ops[2]).toMatchObject({ text: 'je 0x100d', target: 0x100d });
    expect(ops[8]).toMatchObject({ mnemonic: 'lea', ref: 0x2000 });
  });
});

describe('built-in engine: other processors', () => {
  it('classifies jumps, calls and returns by processor', () => {
    expect(classify('arm64', 'b.ne', 'x0, #0x4010')).toEqual({ flow: 'cond', target: 0x4010 });
    expect(classify('arm64', 'tbz', 'w0, #3, #0x4020')).toEqual({ flow: 'cond', target: 0x4020 });
    expect(classify('arm64', 'bl', '#0x5000')).toEqual({ flow: 'call', target: 0x5000 });
    expect(classify('arm64', 'ret', '').flow).toBe('ret');
    expect(classify('arm', 'bne', '#0x100').flow).toBe('cond');
    expect(classify('arm', 'pop', '{r4, pc}').flow).toBe('ret');
    expect(classify('arm', 'bx', 'lr').flow).toBe('ret');
    expect(classify('mips', 'jal', '0x400100')).toEqual({ flow: 'call', target: 0x400100, delaySlot: true });
    expect(classify('mips', 'jr', '$ra')).toEqual({ flow: 'ret', delaySlot: true });
    expect(classify('ppc', 'blr', '').flow).toBe('ret');
    expect(classify('ppc', 'bne', 'cr7, 0x1234')).toEqual({ flow: 'cond', target: 0x1234 });
    expect(classify('ppc', 'beqlr', '').flow).toBe('next');
    expect(classify('riscv', 'jal', 'ra, 0x2000')).toEqual({ flow: 'call', target: 0x2000 });
    expect(classify('riscv', 'ret', '').flow).toBe('ret');
    expect(classify('riscv', 'bnez', 'a0, 0x30')).toEqual({ flow: 'cond', target: 0x30 });
  });
  it('reads ahead in short steps without changing an instruction: Thumb conditions and MIPS delay slots across the steps', async () => {
    await engineReady('arm'); await engineReady('mips');
    const show = (x: ReturnType<typeof decode>) => x.map((o) => `${o.addr} ${o.text}`);
    // n plain instructions, then it / itt / ite / itttt / itte with their moves, then bx lr
    const groups = [[0xbf08, 1], [0xbf04, 2], [0xbf0c, 2], [0xbf01, 4], [0xbf06, 3]] as const, thumb = { arch: 'arm', bits: 32, bigEndian: false, thumb: true } as const;
    for (let n = 0; n < 60; n++) for (const [it, moves] of groups) {
      const code = [...Array<number>(n).fill(0x3001), it, ...Array.from({ length: moves }, (_, k) => 0x2100 + k), 0x4770], bytes = Uint8Array.from(code.flatMap((x) => [x & 255, x >> 8]));
      const ops = decode(thumb, bytes, 0x1000, 4096, true); expect(ops.length).toBe(code.length); expect(show(ops)).toEqual(show(decode(thumb, bytes, 0x1000, 4096, false)));
      for (const o of ops.slice(n + 1, -1)) expect(o.mnemonic, `${n} before ${it.toString(16)}`).toMatch(/^mov(eq|ne)$/);
    }
    const mips = { arch: 'mips', bits: 32, bigEndian: true } as const, word = (w: number) => [w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255];
    for (let n = 0; n < 60; n++) { const ops = decode(mips, Uint8Array.from([...Array<number>(n).fill(0x24420001), 0x03e00008, 0x24420002, 0x24420003].flatMap(word)), 0x1000, 4096, true); expect(ops.length).toBe(n + 2); expect(ops[n].flow).toBe('ret'); expect(ops[n + 1].text).toMatch(/2$/); }
  });

  it('decodes ARM64 through the built-in Capstone', async () => {
    await engineReady('arm64');
    const ops = decode({ arch: 'arm64', bits: 64, bigEndian: false }, new Uint8Array([0xfd, 0x7b, 0xbf, 0xa9, 0x02, 0x00, 0x00, 0x94, 0xc0, 0x03, 0x5f, 0xd6]), 0x4000, 10, false);
    expect(ops.map((x) => [x.mnemonic, x.flow, x.target])).toEqual([['stp', 'next', undefined], ['bl', 'call', 0x400c], ['ret', 'ret', undefined]]);
  });
});

describe('built-in engine: Windows program', () => {
  it('reads the PE, its imports, and every call through the import table', async () => {
    const img = loadImage(makeTestExe());
    expect(img).toMatchObject({ format: 'pe', arch: 'x86', bits: 32 });
    expect(img.imports.map((i) => i.name)).toEqual(expect.arrayContaining(['WriteFile', 'ExitProcess', 'RegSetValueExA']));
    const a = await analyze(img);
    const imported = [...a.functions.values()].filter((f) => f.isImport).map((f) => f.name);
    expect(imported).toEqual(expect.arrayContaining(['sym.imp.kernel32_WriteFile', 'sym.imp.kernel32_ExitProcess', 'sym.imp.advapi32_RegSetValueExA']));
    expect(a.strings.map((s) => s.text)).toContain(TEST_EXE.output);
    expect([...a.functions.values()].filter((f) => !f.isImport).map((f) => f.name)).toEqual(['entry0']);
  });
});

describe('built-in engine: the code view session', () => {
  it('answers the code tools without rizin', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-engine-')); const p = join(dir, 'test.exe'); writeFileSync(p, makeTestExe());
    const s = new BuiltinSession(p); const o = await s.analyse(() => {});
    expect(o.format).toBe('pe'); expect(o.analysis).toMatch(/built-in engine/);
    const start = o.functions.find((f) => f.name === 'entry0')!;
    const d = await s.functionDetail(start.addr);
    expect(d.ops.length).toBeGreaterThan(10);
    expect(d.callees.map((c) => c.fn)).toEqual(expect.arrayContaining(['sym.imp.kernel32_WriteFile']));
    const m = await s.flowMap(start.addr); expect(m.blocks.length).toBeGreaterThan(0); expect(m.engine).toBe('built-in');
    const msg = s.allStrings.find((x) => x.text === TEST_EXE.output)!;
    expect((await s.xrefsTo(msg.addr)).map((r) => r.fnAddr)).toContain(start.addr);
    expect(await s.findBytes('4d 5a')).toEqual([]); // the MZ header is not loaded into a section
    const around = await s.opsAround(d.ops[3].addr, 2, 2); expect(around.map((x) => x.addr)).toEqual(d.ops.slice(1, 5).map((x) => x.addr));
    await expect(s.readOnlyCommand('aflj')).rejects.toThrow(/built-in engine/);
  });
  it.skipIf(!existsSync('/usr/bin/ls'))('reads a real Linux program: functions from the unwind table, imports, main', async () => {
    const s = new BuiltinSession('/usr/bin/ls'); const o = await s.analyse(() => {});
    expect(o.functions.filter((f) => !f.isImport).length).toBeGreaterThan(100);
    expect(o.imports.map((i) => i.name)).toEqual(expect.arrayContaining(['malloc', 'free']));
    expect(o.functions.some((f) => f.name === 'main')).toBe(true);
    const main = o.functions.find((f) => f.name === 'main')!; const m = await s.flowMap(main.addr);
    expect(m.blocks.length).toBeGreaterThan(10);
    expect(m.blocks.some((b) => b.kind === 'indirect' && b.next.length > 5)).toBe(true); // getopt's switch, cases read
  });
  it.skipIf(!existsSync('/usr/bin/ls') || !rizinPath)('draws the same control-flow map as rizin for ls main', async () => {
    const mine = new BuiltinSession('/usr/bin/ls'); await mine.analyse(() => {});
    const rz = new RizinSession('/usr/bin/ls', rizinPath!); await rz.analyse(() => {});
    try {
      const main = (await mine.callGraph()).entries[0];
      const [a, b] = [await mine.flowMap(main), await rz.flowMap(main)];
      expect(a.blocks.map((x) => x.addr)).toEqual(b.blocks.map((x) => x.addr));
      expect(a.edges).toBe(b.edges);
    } finally { rz.close(); }
  }, 300_000);
});

const gcc = ['/usr/bin/gcc', '/usr/local/bin/gcc'].find((p) => existsSync(p));
const KNOWN_C = `#include <stdio.h>
int add(int a, int b) { return a + b; }
int maxi(int a, int b) { if (a > b) return a; else return b; }
long sum(int n) { long s = 0; for (int i = 0; i < n; i++) s += i * 3; return s; }
int fact(int n) { if (n <= 1) return 1; return n * fact(n - 1); }
const char *name(int k) { switch (k) { case 0: return "zero"; case 1: return "one"; case 2: return "two"; case 3: return "three"; case 4: return "four"; case 5: return "five"; default: return "many"; } }
int find(const char *s, char c) { int i = 0; while (s[i]) { if (s[i] == c) break; i++; } return s[i] ? i : -1; }
void greet(const char *who) { if (who == NULL) { puts("nobody"); return; } printf("hello %s\\n", who); }
int main(int argc, char **argv) { greet(argc > 1 ? argv[1] : NULL); printf("%d %d %ld %d %s %d\\n", add(2, 3), maxi(argc, 4), sum(argc * 10), fact(5), name(argc), find("hello", 'l')); return 0; }
`;

describe('built-in decompiler (x86-64)', () => {
  it('writes a loop and a call from the hand-made program', async () => {
    await engineReady('x86'); const a = await analyze(tiny());
    const d = decompileFunction(a, 0x1000, (x) => a.functions.get(x)?.name);
    expect(d.code).toBe('void entry0(int param_1)\n{\n  while (param_1 != 0) {\n    fcn_00001010();\n  }\n}');
    expect(d.gotos).toBe(0);
  });
  it.skipIf(!gcc)('reads a compiled C program back as if/else, loops, switch and calls (unoptimised and optimised)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-dc-')); writeFileSync(join(dir, 't.c'), KNOWN_C);
    for (const opt of ['-O0', '-O2']) {
      const exe = join(dir, `t${opt}`); execFileSync(gcc!, [opt, '-o', exe, join(dir, 't.c')]);
      const img = loadImage(new Uint8Array(readFileSync(exe))); await engineReady('x86'); const an = await analyze(img);
      const nameAt = (x: number) => an.functions.get(x)?.name ?? an.importAt.get(x)?.name;
      const byName = (n: string) => [...an.functions.values()].find((f) => f.name === n)!;
      const c = (n: string) => decompileFunction(an, byName(n).addr, nameAt).code;
      // The switch: every case with its string, and the range check as default.
      const name = c('name');
      expect(name, opt).toMatch(/switch \((param_1|local_c)\)/);
      for (const [k, v] of [[0, 'zero'], [3, 'three'], [5, 'five']]) expect(name, opt).toMatch(new RegExp(`case ${k}:\\n +return "${v}";`));
      expect(name, opt).toMatch(/default:\n +return "many";/);
      expect(name, opt).toMatch(/^const char \* name\(int param_1\)/);
      // Strings and arguments of calls.
      expect(c('greet'), opt).toContain('puts("nobody")');
      expect(c('main'), opt).toContain('"%d %d %ld %d %s %d\\n"');
      // Loops.
      expect(c('sum'), opt).toMatch(/while \(|do \{/);
      expect(c('fact'), opt).toMatch(opt === '-O0' ? /fact\(/ : /do \{|while \(/);
      // Every function decompiles.
      for (const f of an.functions.values()) if (!f.isImport) expect(() => decompileFunction(an, f.addr, nameAt), `${opt} ${f.name}`).not.toThrow();
    }
  }, 60_000);
  it('decompiles every function of a real program without failing', async () => {
    const p = '/usr/bin/ls'; if (!existsSync(p)) return;
    const img = loadImage(new Uint8Array(readFileSync(p))); if (img.arch !== 'x86') return;
    await engineReady('x86'); const an = await analyze(img); let n = 0;
    for (const f of an.functions.values()) { if (f.isImport) continue; decompileFunction(an, f.addr, (x) => an.functions.get(x)?.name); n++; }
    expect(n).toBeGreaterThan(50);
  }, 120_000);
  it('says plainly when the processor is not x86', async () => {
    const img = { ...tiny(), arch: 'arm64' as const }; const a = { ...(await analyze(tiny())), img };
    expect(() => decompileFunction(a, 0x1000, () => undefined)).toThrow(/reads x86 and x86-64 code; this program is arm64/);
  });
});
