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
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { aiJoint, jointHistory, readApproval } from './joint';
import type { AiChoice } from './harness';

const root = mkdtempSync(join(tmpdir(), 'fl-joint-'));
const target = join(root, 'app.js');
beforeAll(() => { process.env.XDG_DATA_HOME = join(root, 'data'); writeFileSync(target, 'fetch("/api")'); });
const mcp = { command: 'none', args: [] };
const claude: AiChoice = { harness: 'claude' }, grok: AiChoice = { harness: 'grok' };

/** Stand-in AIs: answer by step, and record what each was shown. */
function fake(approval: string) {
  const seen: Array<{ who: string; prompt: string }> = [];
  const ask = async (c: AiChoice, prompt: string) => {
    const who = c.harness; seen.push({ who, prompt });
    if (prompt.startsWith('Tear down')) return { ok: true, answer: `${who}: it calls /api (ev_1)`, seconds: 1 };
    if (prompt.includes('Reply in exactly three sections')) return { ok: true, answer: `## Agree\n${who} agrees /api (ev_1)\n## Disagree\nNone\n## Revised answer\nSame`, seconds: 1 };
    if (prompt.includes('consolidated report from their work')) return { ok: true, answer: '## Answer\nIt calls /api.\n## Agreed findings\n- /api (ev_1)\n## Disputed\nNone\n## Not checked\nRuntime.', seconds: 1 };
    return { ok: true, answer: approval, seconds: 1 };
  };
  return { ask, seen };
}

describe('Joint Analysis', () => {
  it('requests Spanish at each stage and retains the approval protocol and evidence IDs', async () => {
    const f = fake('OBJECTIONS\nFalta ev_2');
    const result = await aiJoint(target, 'Which servers?', { language: 'es', choices: [claude, grok], mcp, ask: f.ask });
    expect(f.seen).toHaveLength(6);
    expect(f.seen.every(x => x.prompt.includes('in Spanish'))).toBe(true);
    expect(result.approved).toBe(false);
    const md = readFileSync(join(result.folder, 'JOINT.md'), 'utf8');
    expect(md).toContain('# Análisis conjunto');
    expect(md).toContain('Falta ev_2');
  });
  it('runs both on their own, cross-checks, writes one report both approved', async () => {
    const f = fake('APPROVED');
    const e = await aiJoint(target, 'What servers does it call?', { choices: [claude, grok], mcp, ask: f.ask });
    expect(e.approved).toBe(true);
    expect(e.ais).toEqual(['Claude Code', 'Grok Build']);
    const firsts = f.seen.filter((s) => s.prompt.startsWith('Tear down'));
    expect(firsts.map((s) => s.who).sort()).toEqual(['claude', 'grok']);
    expect(firsts.every((s) => !s.prompt.includes(': it calls'))).toBe(true); // neither sees the other first
    const claudeReview = f.seen.find((s) => s.who === 'claude' && s.prompt.includes('Reply in exactly three sections'))!;
    expect(claudeReview.prompt).toContain('grok: it calls /api');
    const md = readFileSync(join(e.folder, 'JOINT.md'), 'utf8');
    expect(md).toContain('Both analysts approved this report.');
    expect(md).toContain('## Agreed findings');
    for (const f2 of ['first-1.md', 'first-2.md', 'review-1.md', 'review-2.md', 'approval.md', 'joint.json']) expect(existsSync(join(e.folder, f2))).toBe(true);
    expect(jointHistory()[0].id).toBe(e.id);
  });
  it('prints objections instead of dropping them', async () => {
    const e = await aiJoint(target, 'What servers does it call?', { choices: [claude, grok], mcp, ask: fake('OBJECTIONS\n- The report leaves out the second server (ev_2).').ask });
    expect(e.approved).toBe(false);
    const md = readFileSync(join(e.folder, 'JOINT.md'), 'utf8');
    expect(md).toContain('did not approve this report');
    expect(md).toContain('## Objections from Grok Build');
    expect(md).toContain('second server (ev_2)');
  });
  it('keeps the paid answers of a run that failed, and leaves it out of the history', async () => {
    const before = jointHistory().length;
    const bad = async (c: AiChoice, prompt: string) => (c.harness === 'grok' && prompt.includes('Reply in exactly three sections') ? { ok: false, answer: '(no answer: boom)', seconds: 1 } : fake('APPROVED').ask(c, prompt));
    await expect(aiJoint(target, 'What servers does it call?', { choices: [claude, grok], mcp, ask: bad })).rejects.toThrow('Grok Build could not review');
    const { readdirSync } = await import('node:fs');
    const dirs = readdirSync(join(root, 'data', 'filelens', 'joint')).map((d) => join(root, 'data', 'filelens', 'joint', d));
    const failed = dirs.find((d) => existsSync(join(d, 'NOT-FINISHED.txt')))!;
    expect(readFileSync(join(failed, 'NOT-FINISHED.txt'), 'utf8')).toContain('Grok Build could not review');
    expect(existsSync(join(failed, 'first-1.md')) && existsSync(join(failed, 'review-1.md'))).toBe(true);
    expect(jointHistory().length).toBe(before);
  });
  it('refuses the same AI twice and reads approvals', async () => {
    await expect(aiJoint(target, 'What servers?', { choices: [claude, { harness: 'claude' }], mcp, ask: fake('APPROVED').ask })).rejects.toThrow(/two different/);
    expect(readApproval('**APPROVED**').approved).toBe(true);
    expect(readApproval('OBJECTIONS:\n- x')).toEqual({ approved: false, objections: '- x' });
    for (const ok of ['APPROVED', 'Approved.', 'APPROVED!', '"APPROVED"', 'Verdict: APPROVED', 'APPROVED - looks good', '\n\n**APPROVED**\n']) expect(readApproval(ok).approved, ok).toBe(true);
    for (const no of ['APPROVED with reservations', 'APPROVED. Finding 2 lacks evidence ev_9', 'APPROVED (partially)', 'APPROVED; one issue', 'APPROVED - needs more work', 'APPROVED pending ev_3', 'APPROVED if X is removed', 'Approved, subject to changes', 'APPROVED provided you add ev_4', 'APPROVED: disputed section understates', 'APPROVED only in part', 'APPROVED, section 3 is incorrect', 'APPROVED - cannot confirm ev_2', 'APPROVED Hmm, finding 2 unsupported', 'APPROVED(1 issue)', 'APPROVED looks good but ev_2 is weak', 'Approuvé avec réserves']) expect(readApproval(no).approved, no).toBe(false);
    for (const ok2 of ['APPROVED — looks good.', 'Approved, no objections.', 'APPROVED. LGTM']) expect(readApproval(ok2).approved, ok2).toBe(true);
    for (const no of ['APPROVED\n\nHowever, finding 3 is wrong: no evidence.', 'Approved\n- objection: the Disputed section drops X', 'APPROVED, but the second server is missing', 'Not APPROVED', 'I APPROVED nothing; OBJECTIONS: x', '']) {
      const r = readApproval(no); expect(r.approved, no).toBe(false); expect(r.objections.length, no).toBeGreaterThan(0);
    }
    expect(readApproval('APPROVED\n\nHowever, finding 3 is wrong.').objections).toContain('finding 3 is wrong');
  });
});
