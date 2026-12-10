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
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectApply, connectPlan, connectRemove } from './agentConnect';

const home = mkdtempSync(join(tmpdir(), 'fl-conn-')); const realHome = process.env.HOME;
const codexToml = '[mcp_servers.rea]\ncommand = "/usr/bin/node"\nargs = [ "/usr/bin/rea", "mcp" ]\n\n[mcp_servers.rea.env]\nJAVA_HOME = "/x"\n\n[profiles.fast]\nmodel = "m"\n';
beforeAll(() => { process.env.HOME = home; mkdirSync(join(home, '.codex')); writeFileSync(join(home, '.codex', 'config.toml'), codexToml); writeFileSync(join(home, '.claude.json'), JSON.stringify({ numStartups: 5, mcpServers: { rea: { command: 'rea' } } })); });
afterAll(() => { process.env.HOME = realHome; rmSync(home, { recursive: true, force: true }); });

describe('connecting File Lens to agent apps', () => {
  it('plans, needs confirmation, adds once, keeps everything else, and removes cleanly', () => {
    expect(connectPlan().apps.map((a) => [a.id, a.change])).toEqual([['claude-code', 'add a filelens entry'], ['codex', 'add a filelens entry']]);
    expect(() => connectApply(undefined, false)).toThrow(/confirmed: true/);
    expect(() => connectPlan(['nope'])).toThrow(/Unknown app/);
    connectApply(undefined, true);
    const cj = JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8'));
    expect(cj.numStartups).toBe(5); expect(cj.mcpServers.rea).toEqual({ command: 'rea' }); expect(cj.mcpServers.filelens.args.at(-1)).toBe('mcp');
    const t = readFileSync(join(home, '.codex', 'config.toml'), 'utf8');
    expect(t.startsWith(codexToml.trimEnd())).toBe(true); expect(t).toContain('[mcp_servers.filelens]');
    expect(connectPlan().apps.every((a) => a.change === 'nothing to change')).toBe(true);
    expect(readdirSync(join(home, '.codex')).some((f) => f.includes('filelens-backup'))).toBe(true);
    connectRemove(undefined, true);
    expect(readFileSync(join(home, '.codex', 'config.toml'), 'utf8').trim()).toBe(codexToml.trim());
    expect(JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8')).mcpServers).toEqual({ rea: { command: 'rea' } });
  });
});
