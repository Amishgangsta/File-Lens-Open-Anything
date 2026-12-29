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
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { restoreApp, roundsMarkdown, runMatchRounds, snapshotApp, type BuildOutcome } from './matchRounds';
import { parseStreamLine } from './builder';

/** Fake build and check: closeness values in order, one per check; a fake clock that moves 1 minute per call. */
function fake(checks: Array<number | null>, opts: { failRound?: number } = {}) {
  let t = 0;
  const log: string[] = [];
  const queue = [...checks];
  return {
    log,
    deps: {
      now: () => (t += 60_000),
      stopped: () => false,
      snapshot: () => log.push('snapshot'),
      restore: () => log.push('restore'),
      check: async () => { log.push('check'); return queue.length ? queue.shift()! : null; },
      improve: async (round: number): Promise<BuildOutcome> => { log.push(`improve ${round}`); return round === opts.failRound ? { ok: false, durationMs: 1000, inputTokens: 10, outputTokens: 1, error: 'boom' } : { ok: true, durationMs: 120_000, inputTokens: 1_000_000, outputTokens: 20_000, costUsd: 1.5 }; },
    },
  };
}

describe('bounded matching rounds', () => {
  it('stops as soon as the target is reached', async () => {
    const f = fake([52, 80, 93]);
    const r = await runMatchRounds({ target: 90, maxRounds: 5 }, f.deps);
    expect(r.rounds.map((x) => x.after)).toEqual([80, 93]);
    expect(r.final).toBe(93);
    expect(r.stoppedBecause).toMatch(/Close enough: 93%/);
    expect(r.inputTokens).toBe(2_000_000);
    expect(r.costUsd).toBe(3);
  });

  it('does nothing when the copy is already close enough', async () => {
    const f = fake([95]);
    const r = await runMatchRounds({ target: 90 }, f.deps);
    expect(r.rounds).toEqual([]);
    expect(f.log).toEqual(['check']);
  });

  it('stops when a round no longer helps', async () => {
    const f = fake([60, 70, 70.4]);
    const r = await runMatchRounds({ target: 95, maxRounds: 5, minGain: 1 }, f.deps);
    expect(r.rounds).toHaveLength(2);
    expect(r.stoppedBecause).toMatch(/Stopped improving: the last round gained 0.4/);
  });

  it('undoes a round that made it worse, and measures the undone copy again', async () => {
    const f = fake([60, 70, 65, 70]);
    const r = await runMatchRounds({ target: 95, maxRounds: 5 }, f.deps);
    expect(r.final).toBe(70);
    expect(r.rounds[1]).toMatchObject({ after: 65, kept: false });
    expect(f.log.slice(-3)).toEqual(['check', 'restore', 'check']);
  });

  it('stops at the round limit', async () => {
    const f = fake([10, 20, 30, 40]);
    const r = await runMatchRounds({ target: 95, maxRounds: 2 }, f.deps);
    expect(r.rounds).toHaveLength(2);
    expect(r.stoppedBecause).toBe('Round limit reached (2).');
    expect(roundsMarkdown(r)).toContain('| 2 | 20% | 30% | yes | 2m 0s |');
  });

  it('undoes a failed builder round', async () => {
    const f = fake([50], { failRound: 1 });
    const r = await runMatchRounds({}, f.deps);
    expect(r.rounds[0].note).toMatch(/builder failed \(boom\); undone/);
    expect(f.log).toContain('restore');
  });

  it('reports when the copy cannot be measured', async () => {
    const r = await runMatchRounds({}, fake([null]).deps);
    expect(r.start).toBeNull();
    expect(r.rounds).toEqual([]);
  });
});

describe('snapshots of the copy', () => {
  it('restores the app files and keeps installed packages', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-rounds-'));
    mkdirSync(join(dir, 'app', 'src'), { recursive: true });
    mkdirSync(join(dir, 'app', 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(dir, 'app', 'src', 'App.tsx'), 'before');
    writeFileSync(join(dir, 'app', 'node_modules', 'x', 'i.js'), 'pkg');
    writeFileSync(join(dir, 'FEATURES.md'), 'features before');
    snapshotApp(dir);
    expect(existsSync(join(dir, '.filelens-snapshot', 'node_modules'))).toBe(false);
    writeFileSync(join(dir, 'app', 'src', 'App.tsx'), 'after');
    writeFileSync(join(dir, 'app', 'src', 'New.tsx'), 'new file');
    writeFileSync(join(dir, 'FEATURES.md'), 'features after');
    restoreApp(dir);
    expect(readFileSync(join(dir, 'app', 'src', 'App.tsx'), 'utf8')).toBe('before');
    expect(existsSync(join(dir, 'app', 'src', 'New.tsx'))).toBe(false);
    expect(readFileSync(join(dir, 'FEATURES.md'), 'utf8')).toBe('features before');
    expect(readFileSync(join(dir, 'app', 'node_modules', 'x', 'i.js'), 'utf8')).toBe('pkg');
  });
});

describe('token counting', () => {
  it('adds up everything the builder read and wrote', () => {
    const line = JSON.stringify({ type: 'result', subtype: 'success', result: 'done', total_cost_usd: 2.5, num_turns: 9, duration_ms: 1000, usage: { input_tokens: 100, cache_creation_input_tokens: 2000, cache_read_input_tokens: 30000, output_tokens: 400 } });
    expect(parseStreamLine(line)[0]).toMatchObject({ type: 'result', ok: true, inputTokens: 32100, outputTokens: 400, costUsd: 2.5 });
  });
});

describe('build progress', () => {
  it('reads the builder\'s plan as steps with ticks', () => {
    const line = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'TodoWrite', input: { todos: [{ content: 'Set up', status: 'completed' }, { content: 'Header', status: 'in_progress' }, { content: 'Cards', status: 'pending' }] } }] } });
    expect(parseStreamLine(line)).toEqual([{ type: 'plan', steps: [{ text: 'Set up', state: 'done' }, { text: 'Header', state: 'doing' }, { text: 'Cards', state: 'todo' }] }]);
  });
});
