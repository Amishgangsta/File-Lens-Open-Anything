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
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rebuildActivity, rebuildNote, rebuildNoteWithdraw, rebuildStart, rebuildStatus, rebuildStop } from './rebuildControl';

// A stand-in for Claude Code: prints a step, a plan and a result in its stream format, then (slow) waits.
const home = mkdtempSync(join(tmpdir(), 'fl-rb-')); const fake = join(home, 'fake-claude'); const realHome = process.env.HOME;
const brief = 'A small shop website: a home page with three products, a cart, and a contact form that sends an email.';
beforeAll(() => {
  process.env.HOME = home;
  writeFileSync(fake, `#!/bin/sh
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Reading BRIEF.md"},{"type":"tool_use","name":"TodoWrite","input":{"todos":[{"content":"Make the pages","status":"in_progress"}]}}]}}'
[ "$FAKE_SLOW" = 1 ] && sleep 30
echo '{"type":"result","subtype":"success","is_error":false,"result":"Built the shop.","total_cost_usd":0.42,"num_turns":7,"duration_ms":90000}'
`); chmodSync(fake, 0o755);
});
afterAll(() => { process.env.HOME = realHome; delete process.env.FAKE_SLOW; rmSync(home, { recursive: true, force: true }); });

describe('the builder from the tools', () => {
  it('needs confirmation and a brief, runs, reports, and gives notes to the next round', async () => {
    const dir = join(home, 'shop');
    await expect(rebuildStart({ projectDir: dir, brief, appName: 'Shop' })).rejects.toThrow(/confirmed: true/);
    await expect(rebuildStart({ projectDir: dir, brief: 'short', appName: 'Shop', confirmed: true })).rejects.toThrow(/brief/);
    const r = await rebuildStart({ projectDir: dir, brief, appName: 'Shop', confirmed: true, wait: true, ai: 'claude', command: fake });
    expect(r.result).toMatchObject({ ok: true, costUsd: 0.42, turns: 7, minutes: 1.5 }); expect(r.running).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, 'REQUEST.json'), 'utf8')).appName).toBe('Shop');
    expect(rebuildActivity(dir).lines.join('\n')).toContain('Reading BRIEF.md');
    rebuildNote(dir, 'Make the cart button green.'); rebuildNote(dir, 'Use the original font.');
    expect(rebuildNoteWithdraw(dir, 'n2').notes.map((n) => n.id)).toEqual(['n1']);
    writeFileSync(join(dir, 'app'), ''); // refine needs an earlier build (app/)
    process.env.FAKE_SLOW = '1';
    const s = await rebuildStart({ projectDir: dir, refine: true, confirmed: true, ai: 'claude', command: fake });
    expect(s.running).toBe(true); expect(s.notesGiven).toBe(1); expect(rebuildStatus(dir).notes[0].used).toBeTruthy();
    expect(() => rebuildNoteWithdraw(dir, 'n1')).toThrow(/already given/);
    await expect(rebuildStart({ projectDir: dir, refine: true, confirmed: true, ai: 'claude', command: fake })).rejects.toThrow(/already running/);
    rebuildStop(dir); for (let i = 0; i < 50 && rebuildStatus(dir).running; i++) await new Promise((res) => setTimeout(res, 100));
    expect(rebuildStatus(dir).running).toBe(false);
  }, 60_000);
});
