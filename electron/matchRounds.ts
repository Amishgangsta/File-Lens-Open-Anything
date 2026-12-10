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
 * Bounded fix rounds: check the copy against the original, then improve it a few times. Stops as
 * soon as it is close enough, when a round no longer helps, or at the round limit — so a better copy
 * never costs days. A round that makes the copy worse is undone. Time and tokens are counted for
 * every round and in total.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type MatchLimits = {
  /** Stop when layout closeness reaches this (percent). */
  target: number;
  /** At most this many fix rounds. */
  maxRounds: number;
  /** A round that gains less than this many points ends the rounds. */
  minGain: number;
};

export const DEFAULT_LIMITS: MatchLimits = { target: 90, maxRounds: 3, minGain: 1 };

export type BuildOutcome = { ok: boolean; durationMs: number; inputTokens: number; outputTokens: number; costUsd?: number; error?: string };

export type RoundRecord = {
  round: number;
  before: number;
  after: number | null;
  kept: boolean;
  durationMs: number;
  checkMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
  note: string;
};

export type MatchRoundsResult = {
  start: number | null;
  final: number | null;
  rounds: RoundRecord[];
  stoppedBecause: string;
  totalMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  limits: MatchLimits;
};

export type RoundDeps = {
  /** Runs the check; returns layout closeness (percent), or null when the copy could not be measured. */
  check: () => Promise<number | null>;
  /** Runs one improvement pass of the builder. */
  improve: (round: number) => Promise<BuildOutcome>;
  snapshot: () => void;
  restore: () => void;
  stopped: () => boolean;
  now: () => number;
  onProgress?: (text: string, rounds: RoundRecord[]) => void;
};

export function clampLimits(l: Partial<MatchLimits> | undefined): MatchLimits {
  const n = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return { target: n(l?.target, DEFAULT_LIMITS.target, 10, 100), maxRounds: Math.round(n(l?.maxRounds, DEFAULT_LIMITS.maxRounds, 1, 10)), minGain: n(l?.minGain, DEFAULT_LIMITS.minGain, 0, 50) };
}

export async function runMatchRounds(limitsIn: Partial<MatchLimits> | undefined, d: RoundDeps): Promise<MatchRoundsResult> {
  const limits = clampLimits(limitsIn);
  const t0 = d.now();
  const rounds: RoundRecord[] = [];
  const say = (s: string) => d.onProgress?.(s, rounds);
  const done = (start: number | null, final: number | null, why: string): MatchRoundsResult => ({
    start, final, rounds, stoppedBecause: why, totalMs: d.now() - t0, limits,
    inputTokens: rounds.reduce((s, r) => s + r.inputTokens, 0), outputTokens: rounds.reduce((s, r) => s + r.outputTokens, 0),
    costUsd: Math.round(rounds.reduce((s, r) => s + (r.costUsd ?? 0), 0) * 100) / 100,
  });

  say('Checking the copy against the original');
  const start = await d.check();
  if (start === null) return done(null, null, 'The copy could not be built or measured, so there is nothing to compare.');
  if (start >= limits.target) return done(start, start, `Already close enough (${start}% ≥ ${limits.target}%).`);
  let best = start;
  for (let round = 1; round <= limits.maxRounds; round++) {
    if (d.stopped()) return done(start, best, 'Stopped.');
    say(`Round ${round} of ${limits.maxRounds}: improving the copy (now ${best}%)`);
    d.snapshot();
    const b = await d.improve(round);
    const rec: RoundRecord = { round, before: best, after: null, kept: false, durationMs: b.durationMs, checkMs: 0, inputTokens: b.inputTokens, outputTokens: b.outputTokens, costUsd: b.costUsd, note: '' };
    rounds.push(rec);
    if (d.stopped()) { d.restore(); rec.note = 'stopped during the round; undone'; return done(start, best, 'Stopped.'); }
    if (!b.ok) { d.restore(); rec.note = `the builder failed (${b.error ?? 'no result'}); undone`; return done(start, best, 'The builder failed; the copy is as it was before that round.'); }
    say(`Round ${round}: checking`);
    const tc = d.now();
    const after = await d.check();
    rec.checkMs = d.now() - tc;
    rec.after = after;
    if (after === null || after < best) {
      d.restore();
      rec.note = after === null ? 'the copy no longer built or could not be measured; undone' : `got worse (${after}%); undone`;
      // The undone copy must be measured again so the latest check files describe it.
      await d.check();
      return done(start, best, after === null ? 'A round broke the copy; it was undone.' : 'A round made it worse; it was undone and the rounds stopped.');
    }
    rec.kept = true;
    const gain = Math.round((after - best) * 10) / 10;
    rec.note = `+${gain} points`;
    best = after;
    if (best >= limits.target) return done(start, best, `Close enough: ${best}% reached the target of ${limits.target}%.`);
    if (gain < limits.minGain) return done(start, best, `Stopped improving: the last round gained ${gain} point${gain === 1 ? '' : 's'} (less than ${limits.minGain}).`);
  }
  return done(start, best, `Round limit reached (${limits.maxRounds}).`);
}

// ── Snapshots of the copy's own files (not installed packages or build output) ──

const SKIP = new Set(['node_modules', 'dist', 'build', 'out', '.vite', '.cache', '.turbo', '.next']);

export function snapshotApp(projectDir: string): void {
  const app = join(projectDir, 'app');
  const snap = join(projectDir, '.filelens-snapshot');
  rmSync(snap, { recursive: true, force: true });
  if (!existsSync(app)) return;
  mkdirSync(snap, { recursive: true });
  for (const name of readdirSync(app)) {
    if (SKIP.has(name)) continue;
    cpSync(join(app, name), join(snap, name), { recursive: true });
  }
  for (const f of ['FEATURES.md']) if (existsSync(join(projectDir, f))) cpSync(join(projectDir, f), join(snap, `..${f}`));
}

export function restoreApp(projectDir: string): void {
  const app = join(projectDir, 'app');
  const snap = join(projectDir, '.filelens-snapshot');
  if (!existsSync(snap)) return;
  mkdirSync(app, { recursive: true });
  for (const name of readdirSync(app)) if (!SKIP.has(name)) rmSync(join(app, name), { recursive: true, force: true });
  for (const name of readdirSync(snap)) {
    if (name.startsWith('..')) { cpSync(join(snap, name), join(projectDir, name.slice(2))); continue; }
    cpSync(join(snap, name), join(app, name), { recursive: true });
  }
}

export function roundsMarkdown(r: MatchRoundsResult): string {
  const mins = (ms: number) => `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
  const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
  const out = ['# Matching rounds', '', `- Layout accuracy: ${r.start ?? '?'}% → ${r.final ?? '?'}% (target ${r.limits.target}%, at most ${r.limits.maxRounds} rounds)`,
    `- Stopped because: ${r.stoppedBecause}`, `- Time: ${mins(r.totalMs)}; tokens: ${k(r.inputTokens)} in, ${k(r.outputTokens)} out${r.costUsd ? `; about $${r.costUsd}` : ''}`, '',
    '| Round | Before | After | Kept | Builder time | Check time | Tokens in | Tokens out | Note |', '|---|---|---|---|---|---|---|---|---|'];
  for (const x of r.rounds) out.push(`| ${x.round} | ${x.before}% | ${x.after ?? '—'}${x.after !== null ? '%' : ''} | ${x.kept ? 'yes' : 'no'} | ${mins(x.durationMs)} | ${mins(x.checkMs)} | ${k(x.inputTokens)} | ${k(x.outputTokens)} | ${x.note} |`);
  return out.join('\n') + '\n';
}

export function writeRoundsReport(projectDir: string, r: MatchRoundsResult): void {
  writeFileSync(join(projectDir, 'MATCH-ROUNDS.md'), roundsMarkdown(r));
  writeFileSync(join(projectDir, 'MATCH-ROUNDS.json'), JSON.stringify(r, null, 2));
}
