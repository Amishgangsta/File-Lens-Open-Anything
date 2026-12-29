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
 * X-ray: rebuild a GameCube/Wii program (.dol) from PowerPC (Gekko) assembly source, byte for byte.
 * Disassembles each code section with GNU objdump (Gekko instructions, raw forms, zero runs kept), writes GNU as
 * source with a label at every branch target, assembles and links it at the original addresses, rebuilds the
 * .dol and compares it with the original word by word. Lines the assembler does not accept back are kept as
 * their original 4 bytes and counted.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDol } from '../src/core/gamecube';

export type PpcRebuildResult = {
  dir: string; sections: number; instructions: number; labels: number; rawWords: number; rejectedByAssembler: number;
  assembled: boolean; identical?: boolean; differingWords?: number; originalSha256: string; rebuiltSha256?: string; note?: string; seconds: number;
};

const TOOLS = { objdump: 'powerpc-linux-gnu-objdump', as: 'powerpc-linux-gnu-as', ld: 'powerpc-linux-gnu-ld', objcopy: 'powerpc-linux-gnu-objcopy' };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

function run(cmd: string, args: string[], cwd: string, keep = 4_000_000): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = []; let size = 0; let err = '';
    p.stdout.on('data', (d: Buffer) => { if (size < 1_000_000_000) { out.push(d); size += d.length; } });
    p.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-keep); });
    p.on('error', (e) => ok({ code: null, out: '', err: e.message }));
    p.on('close', (code) => ok({ code, out: Buffer.concat(out).toString('utf8'), err }));
  });
}

export async function ppcToolsFound(): Promise<boolean> {
  return (await run(TOOLS.as, ['--version'], '/')).code === 0;
}

const BRANCH = /^(b|bl|ba|bla|bc|bcl|bca|bcla)[+-]?$/;

/** Writes source for `dolBytes` into `dir`, assembles, links, rebuilds and compares. */
export async function rebuildDol(dolBytes: Uint8Array, dir: string, title: string, progress?: (s: string) => void): Promise<PpcRebuildResult> {
  const t0 = Date.now();
  const say = progress ?? (() => {});
  const info = parseDol(dolBytes);
  if (!info) throw new Error('This is not a GameCube/Wii program (.dol).');
  mkdirSync(dir, { recursive: true });
  const work = join(dir, 'work'); mkdirSync(work, { recursive: true });
  const result: PpcRebuildResult = { dir, sections: info.sections.length, instructions: 0, labels: 0, rawWords: 0, rejectedByAssembler: 0, assembled: false, originalSha256: sha(dolBytes), seconds: 0 };
  if (!(await ppcToolsFound())) { result.note = 'The PowerPC tools are not installed (sudo apt install binutils-powerpc-linux-gnu).'; return result; }
  const name = (s: { kind: string; index: number }) => `${s.kind}${s.index}`;
  const texts = info.sections.filter((s) => s.kind === 'text');
  const inText = (a: number) => texts.some((s) => a >= s.address && a < s.address + s.size);
  type Item = { pc: number; word: number; text?: string };
  const items = new Map<string, Item[]>();
  const targets = new Set<number>();
  for (const s of texts) {
    say(`Disassembling ${name(s)} (${Math.round(s.size / 1024)} KB)`);
    const raw = join(work, `${name(s)}.bin`);
    writeFileSync(raw, dolBytes.subarray(s.fileOffset, s.fileOffset + s.size));
    const r = await run(TOOLS.objdump, ['-D', '-z', '-EB', '-b', 'binary', '-m', 'powerpc:750', '-M', 'gekko,raw', `--adjust-vma=0x${s.address.toString(16)}`, raw], work);
    if (r.code !== 0) throw new Error(`objdump failed: ${r.err.slice(0, 300)}`);
    const list: Item[] = [];
    for (const ln of r.out.split('\n')) {
      const m = /^\s*([0-9a-f]+):\s+((?:[0-9a-f]{2} ){4})\s*(.*)$/.exec(ln);
      if (!m) continue;
      const pc = parseInt(m[1], 16), word = parseInt(m[2].replace(/ /g, ''), 16), ins = m[3].trim();
      if (!ins || ins.startsWith('.long')) { list.push({ pc, word }); continue; }
      const sp = ins.indexOf(' ');
      const mn = sp < 0 ? ins : ins.slice(0, sp);
      let ops = sp < 0 ? '' : ins.slice(sp + 1).trim();
      if (BRANCH.test(mn)) {
        const tm = /0x([0-9a-f]+)$/.exec(ops);
        if (tm) { const t = parseInt(tm[1], 16); if (inText(t)) { targets.add(t); ops = ops.slice(0, tm.index) + `L_${t.toString(16).toUpperCase().padStart(8, '0')}`; } }
      }
      list.push({ pc, word, text: `${mn} ${ops}`.trim() });
    }
    items.set(name(s), list);
  }
  say('Writing the source');
  const src: string[] = [`# ${title}`, '# Rebuilt by File Lens: GNU as (PowerPC Gekko) source that assembles back to the same program, byte for byte.', `# Original SHA-256: ${result.originalSha256}`, ''];
  for (const s of info.sections) {
    src.push(`.section .${name(s)}, "awx"`);
    if (s.kind === 'data') {
      const b = dolBytes.subarray(s.fileOffset, s.fileOffset + s.size);
      for (let k = 0; k < b.length; k += 16) src.push(`\t.byte ${Array.from(b.subarray(k, k + 16), (x) => `0x${x.toString(16).padStart(2, '0')}`).join(',')}`);
      continue;
    }
    for (const it of items.get(name(s)) ?? []) {
      if (targets.has(it.pc)) src.push(`L_${it.pc.toString(16).toUpperCase().padStart(8, '0')}:`);
      const w = it.word.toString(16).padStart(8, '0');
      if (it.text) { src.push(`\t${it.text}\t# ${it.pc.toString(16)} ${w}`); result.instructions++; } else { src.push(`\t.4byte 0x${w}`); result.rawWords++; }
    }
  }
  result.labels = targets.size;
  const lines = src;
  const ld = ['SECTIONS {', ...info.sections.map((s) => `  .${name(s)} 0x${s.address.toString(16)} : { *(.${name(s)}) }`), '}', ''].join('\n');
  writeFileSync(join(dir, 'main.ld'), ld);
  say('Assembling');
  for (let round = 0; round < 3; round++) {
    writeFileSync(join(dir, 'main.s'), lines.join('\n') + '\n');
    const a = await run(TOOLS.as, ['-mgekko', '-mregnames', '-o', join(work, 'main.o'), 'main.s'], dir);
    if (a.code === 0) { result.assembled = true; break; }
    const bad = [...a.err.matchAll(/main\.s:(\d+): Error/g)].map((m) => +m[1]);
    if (!bad.length) { result.note = `The assembler stopped: ${a.err.slice(0, 300)}`; return result; }
    for (const n of bad) {
      const m = /# ([0-9a-f]+) ([0-9a-f]{8})$/.exec(lines[n - 1] ?? '');
      if (m) { lines[n - 1] = `\t.4byte 0x${m[2]}\t# ${m[1]} kept as data: the assembler does not accept the disassembler's form`; result.rejectedByAssembler++; result.instructions--; }
    }
  }
  if (!result.assembled) { result.note = 'The source did not assemble after three rounds.'; return result; }
  say('Linking at the original addresses');
  const l = await run(TOOLS.ld, ['-T', 'main.ld', '-o', join(work, 'main.elf'), join(work, 'main.o')], dir);
  if (l.code !== 0) { result.assembled = false; result.note = `The linker stopped: ${l.err.slice(0, 300)}`; return result; }
  say('Rebuilding the program and comparing');
  const out = new Uint8Array(dolBytes.length);
  out.set(dolBytes.subarray(0, 0x100));
  let differing = 0;
  for (const s of info.sections) {
    const binPath = join(work, `${name(s)}.out`);
    await run(TOOLS.objcopy, ['-O', 'binary', '-j', `.${name(s)}`, join(work, 'main.elf'), binPath], work);
    const b = existsSync(binPath) ? new Uint8Array(readFileSync(binPath)) : new Uint8Array(0);
    out.set(b.subarray(0, s.size), s.fileOffset);
    if (b.length !== s.size) differing += Math.ceil(Math.abs(b.length - s.size) / 4);
    for (let k = 0; k < Math.min(b.length, s.size); k += 4) {
      const o = s.fileOffset + k;
      if (b[k] !== dolBytes[o] || b[k + 1] !== dolBytes[o + 1] || b[k + 2] !== dolBytes[o + 2] || b[k + 3] !== dolBytes[o + 3]) differing++;
    }
  }
  writeFileSync(join(dir, 'rebuilt.dol'), out);
  writeFileSync(join(dir, 'build.sh'), `#!/bin/sh\n# Rebuild the program from main.s (needs: sudo apt install binutils-powerpc-linux-gnu).\nset -e\ncd "$(dirname "$0")"\nmkdir -p work\n${TOOLS.as} -mgekko -mregnames -o work/main.o main.s\n${TOOLS.ld} -T main.ld -o work/main.elf work/main.o\necho "Linked. File Lens's X-ray rebuilds the .dol from these sections and compares it with the original."\n`, { mode: 0o755 });
  Object.assign(result, { differingWords: differing, rebuiltSha256: sha(out), identical: differing === 0 && sha(out) === result.originalSha256, seconds: Math.round((Date.now() - t0) / 1000) });
  return result;
}

export type RelRebuildResult = { file: string; codeSections: number; instructions: number; labels: number; rawWords: number; identical: boolean; differingBytes: number; note?: string };

/**
 * A GameCube program module (.rel) rebuilt from source: its code sections disassembled (addresses are places in
 * the file, as the module is relocated when loaded), everything else (header, data, relocation tables) kept as
 * bytes, assembled and linked at 0 and compared with the original byte for byte.
 */
export async function rebuildRel(rel: Uint8Array, dir: string, file: string): Promise<RelRebuildResult> {
  const u32 = (o: number) => ((rel[o] << 24) | (rel[o + 1] << 16) | (rel[o + 2] << 8) | rel[o + 3]) >>> 0;
  const nsec = u32(0x0c), secOff = u32(0x10);
  const result: RelRebuildResult = { file, codeSections: 0, instructions: 0, labels: 0, rawWords: 0, identical: false, differingBytes: 0 };
  if (nsec < 1 || nsec > 64 || secOff + nsec * 8 > rel.length) { result.note = 'Not a GameCube program module (.rel).'; return result; }
  const code: Array<{ start: number; size: number }> = [];
  for (let i = 0; i < nsec; i++) {
    const o = u32(secOff + i * 8), size = u32(secOff + i * 8 + 4);
    if (o & 1 && size && (o & ~1) + size <= rel.length) code.push({ start: o & ~1, size });
  }
  code.sort((a, b) => a.start - b.start);
  result.codeSections = code.length;
  mkdirSync(dir, { recursive: true });
  const work = join(dir, 'work'); mkdirSync(work, { recursive: true });
  const base = file.replace(/\.rel$/i, '');
  const targets = new Set<number>();
  const decoded = new Map<number, { word: number; text?: string }>();
  for (const c of code) {
    const raw = join(work, `${base}.code.bin`);
    writeFileSync(raw, rel.subarray(c.start, c.start + c.size));
    const r = await run(TOOLS.objdump, ['-D', '-z', '-EB', '-b', 'binary', '-m', 'powerpc:750', '-M', 'gekko,raw', `--adjust-vma=0x${c.start.toString(16)}`, raw], work);
    if (r.code !== 0) { result.note = `objdump failed: ${r.err.slice(0, 200)}`; return result; }
    for (const ln of r.out.split('\n')) {
      const m = /^\s*([0-9a-f]+):\s+((?:[0-9a-f]{2} ){4})\s*(.*)$/.exec(ln);
      if (!m) continue;
      const pc = parseInt(m[1], 16), word = parseInt(m[2].replace(/ /g, ''), 16), ins = m[3].trim();
      if (!ins || ins.startsWith('.long')) { decoded.set(pc, { word }); continue; }
      const sp = ins.indexOf(' ');
      const mn = sp < 0 ? ins : ins.slice(0, sp);
      let ops = sp < 0 ? '' : ins.slice(sp + 1).trim();
      if (BRANCH.test(mn)) {
        const tm = /0x([0-9a-f]+)$/.exec(ops);
        if (tm) { const t = parseInt(tm[1], 16); if (code.some((s) => t >= s.start && t < s.start + s.size)) { targets.add(t); ops = ops.slice(0, tm.index) + `L_${t.toString(16).toUpperCase().padStart(8, '0')}`; } }
      }
      decoded.set(pc, { word, text: `${mn} ${ops}`.trim() });
    }
  }
  const lines: string[] = [`# ${file}: GameCube program module rebuilt by File Lens (byte for byte)`, '.section .module, "awx"'];
  const bytes = (a: number, b: number) => { for (let k = a; k < b; k += 16) lines.push(`\t.byte ${Array.from(rel.subarray(k, Math.min(b, k + 16)), (x) => `0x${x.toString(16).padStart(2, '0')}`).join(',')}`); };
  let at = 0;
  for (const c of code) {
    if (c.start > at) bytes(at, c.start);
    for (let pc = c.start; pc < c.start + c.size; pc += 4) {
      const d = decoded.get(pc);
      if (targets.has(pc)) lines.push(`L_${pc.toString(16).toUpperCase().padStart(8, '0')}:`);
      if (!d) { bytes(pc, Math.min(pc + 4, c.start + c.size)); continue; }
      const w = d.word.toString(16).padStart(8, '0');
      if (d.text) { lines.push(`\t${d.text}\t# ${pc.toString(16)} ${w}`); result.instructions++; } else { lines.push(`\t.4byte 0x${w}`); result.rawWords++; }
    }
    at = c.start + c.size;
  }
  if (at < rel.length) bytes(at, rel.length);
  result.labels = targets.size;
  const src = join(dir, `${base}.s`);
  let ok = false;
  for (let round = 0; round < 3 && !ok; round++) {
    writeFileSync(src, lines.join('\n') + '\n');
    const a = await run(TOOLS.as, ['-mgekko', '-mregnames', '-o', join(work, `${base}.o`), src], dir);
    if (a.code === 0) { ok = true; break; }
    const bad = [...a.err.matchAll(/\.s:(\d+): Error/g)].map((m) => +m[1]);
    if (!bad.length) { result.note = `The assembler stopped: ${a.err.slice(0, 200)}`; return result; }
    for (const n of bad) { const m = /# ([0-9a-f]+) ([0-9a-f]{8})$/.exec(lines[n - 1] ?? ''); if (m) { lines[n - 1] = `\t.4byte 0x${m[2]}\t# ${m[1]} kept as data`; result.rawWords++; result.instructions--; } }
  }
  if (!ok) { result.note = 'The source did not assemble.'; return result; }
  await run(TOOLS.ld, ['-Ttext=0', '--section-start=.module=0', '-o', join(work, `${base}.elf`), join(work, `${base}.o`)], dir);
  await run(TOOLS.objcopy, ['-O', 'binary', '-j', '.module', join(work, `${base}.elf`), join(dir, `${base}.rebuilt.rel`)], dir);
  const out = existsSync(join(dir, `${base}.rebuilt.rel`)) ? new Uint8Array(readFileSync(join(dir, `${base}.rebuilt.rel`))) : new Uint8Array(0);
  let diff = Math.abs(out.length - rel.length);
  for (let i = 0; i < Math.min(out.length, rel.length); i++) if (out[i] !== rel[i]) diff++;
  result.differingBytes = diff; result.identical = diff === 0;
  return result;
}
