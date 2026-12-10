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
import { afterAll, describe, expect, it } from 'vitest';
import { questionArgs, rebuildQuestionAsk, rebuildQuestions } from './buildQuestions';

const dir = mkdtempSync(join(tmpdir(), 'fl-q-'));
const fake = join(dir, 'fake-claude.sh');
// A stand-in for Claude Code: records its arguments and answers in Claude's JSON form.
writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args.txt"\necho '{"type":"result","subtype":"success","is_error":false,"result":"The latest files are in app/src (check/run-2).","total_cost_usd":0.031}'\n`); chmodSync(fake, 0o755);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('questions about a build', () => {
  it('gives Claude only read-only tools and no spending limit', () => {
    const a = questionArgs(dir, 'Why Godot?');
    expect(a[a.indexOf('--allowedTools') + 1]).toBe('Read Glob Grep');
    expect(a[a.indexOf('--disallowedTools') + 1]).toMatch(/Bash Edit Write/);
    expect(a).not.toContain('--max-budget-usd');
    expect(a[1]).toMatch(/do not create, change or delete any file[\s\S]*Question: Why Godot\?/);
  });
  it('answers with the chosen AI and keeps the question with the project', async () => {
    const q = await rebuildQuestionAsk(dir, 'Where are the latest files?', { ai: { harness: 'claude' }, command: fake, model: 'claude-sonnet-5-5' });
    expect(q.ok).toBe(true); expect(q.answer).toMatch(/app\/src/); expect(q.costUsd).toBe(0.031); expect(q.ai).toBe('claude');
    expect(readFileSync(join(dir, 'args.txt'), 'utf8')).toMatch(/--model\nclaude-sonnet-5-5/);
    const l = rebuildQuestions(dir); expect(l.count).toBe(1); expect(l.questions[0].question).toBe('Where are the latest files?'); expect(l.spentUsd).toBe(0.03);
  });
});
