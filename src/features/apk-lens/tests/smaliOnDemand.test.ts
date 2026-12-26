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
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeDex } from '../lib/decodeDex';
import { registerDexBytes, smaliFor, clearDexBytes } from '../lib/smaliOnDemand';
import { sample } from '../../../core/testSamples';

const APK = sample('cantina-6.40.0.apk');
const hasBaksmali = (() => { try { execFileSync('which', ['baksmali']); return true; } catch { return false; } })();

/** Instruction mnemonics per method from a baksmali .smali file, in file order. */
function baksmaliMethods(text: string): { header: string; ops: string[] }[] {
  const out: { header: string; ops: string[] }[] = [];
  let cur: { header: string; ops: string[] } | null = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('.method ')) { cur = { header: line, ops: [] }; continue; }
    if (line.startsWith('.end method')) { if (cur) out.push(cur); cur = null; continue; }
    if (!cur) continue;
    const m = /^ {4}([a-z][a-z0-9-/]*)(\s|$)/.exec(line);
    if (m && m[1] !== 'nop') cur.ops.push(m[1]);
  }
  return out;
}

describe.skipIf(!existsSync(APK) || !hasBaksmali)('Smali on demand matches baksmali (Cantina classes.dex)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fl-smali-'));
  beforeAll(() => {
    execFileSync('unzip', ['-o', '-q', APK, 'classes.dex', '-d', dir]);
    execFileSync('baksmali', ['d', join(dir, 'classes.dex'), '-o', join(dir, 'bs')], { timeout: 300_000 });
  }, 320_000);
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); clearDexBytes(); });

  it('gives the same instruction sequence for every method of 400 classes', () => {
    const b = readFileSync(join(dir, 'classes.dex'));
    const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    const dex = decodeDex(buf, 'classes.dex');
    registerDexBytes('classes.dex', buf);
    let methods = 0, compared = 0;
    const mismatches: string[] = [];
    for (const cls of dex.classes.slice(0, 400)) {
      const file = join(dir, 'bs', cls.descriptor.slice(1, -1) + '.smali');
      if (!existsSync(file)) continue;
      const theirs = baksmaliMethods(readFileSync(file, 'utf8'));
      const ours = [...cls.directMethods, ...cls.virtualMethods];
      expect(ours.length).toBe(theirs.length);
      ours.forEach((m, i) => {
        methods++;
        expect(theirs[i].header).toContain(` ${m.name}(`);
        if (!m.codeOffset) { expect(theirs[i].ops).toEqual([]); return; }
        const lines = smaliFor('classes.dex', m.codeOffset);
        const mine = lines.map((l) => /^\s+[0-9a-f]+: ([a-z][a-z0-9-/]*)/.exec(l)?.[1]).filter((x): x is string => !!x && x !== 'nop' && !x.endsWith('-payload'));
        compared++;
        if (mine.join(' ') !== theirs[i].ops.join(' ')) mismatches.push(`${cls.descriptor}->${m.name}: ours ${mine.slice(0, 8).join(' ')} | baksmali ${theirs[i].ops.slice(0, 8).join(' ')}`);
      });
    }
    expect(methods).toBeGreaterThan(1000);
    expect(compared).toBeGreaterThan(500);
    expect(mismatches.slice(0, 10)).toEqual([]);
  }, 120_000);
});
