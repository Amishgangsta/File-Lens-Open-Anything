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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { builderArgs, builderEnv, builderPrompt, builderRules, copyReferences, parentInstructionFiles, parseStreamLine, startBuild, type BuildRequest } from './builder';

const req: BuildRequest = { projectDir: '/tmp/x', appName: 'Studio 73', stack: 'web', briefMarkdown: '# Build brief' };

describe('builder', () => {
  it('runs claude headless, restricted to file tools and npm/node, with no MCP servers', () => {
    const args = builderArgs(req, 'PROMPT');
    expect(args.slice(0, 2)).toEqual(['-p', 'PROMPT']);
    expect(args).toEqual(expect.arrayContaining(['--output-format', 'stream-json', '--permission-mode', 'dontAsk', '--strict-mcp-config', '--setting-sources', 'project']));
    expect(args).not.toContain('--max-budget-usd');
    const tools = args[args.indexOf('--allowedTools') + 1];
    expect(tools).toContain('Bash(npm *)');
    expect(tools).not.toMatch(/Bash\(\*\)|Bash(?!\()|WebFetch|WebSearch/);
  });

  it('keeps CLAUDE.md files from parent folders (and the person\'s own) out of the build', () => {
    const files = parentInstructionFiles('/home/pat/Documents/Builds/app1', '/home/pat');
    expect(files).toEqual(expect.arrayContaining(['/home/pat/.claude/CLAUDE.md', '/home/pat/Documents/CLAUDE.md', '/home/pat/Documents/Builds/.claude/CLAUDE.md', '/CLAUDE.md']));
    expect(files.some((f) => f.startsWith('/home/pat/Documents/Builds/app1/'))).toBe(false);
    const args = builderArgs({ ...req, projectDir: '/home/pat/Documents/Builds/app1' }, 'P');
    expect(JSON.parse(args[args.indexOf('--settings') + 1]).claudeMdExcludes).toContain('/home/pat/Documents/Builds/CLAUDE.md');
    expect(builderPrompt(req)).toMatch(/no `cd`, `&&`, `;` or pipes/);
  });

  it('tells the builder the new name and the no-copying rules', () => {
    const p = builderPrompt(req);
    expect(p).toContain('"Studio 73"');
    expect(p).toContain('Do not copy code from the original');
    expect(p).toContain('FEATURES.md');
  });

  it('turns stream-json lines into activity, tool and result events', () => {
    expect(parseStreamLine(JSON.stringify({ type: 'assistant', message: { content: [
      { type: 'text', text: 'Reading the brief.' },
      { type: 'tool_use', name: 'Bash', input: { command: 'npm run build' } },
    ] } }))).toEqual([{ type: 'activity', text: 'Reading the brief.' }, { type: 'tool', name: 'Bash', detail: 'npm run build' }]);
    expect(parseStreamLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Done', total_cost_usd: 1.5, num_turns: 9, duration_ms: 1000 })))
      .toEqual([{ type: 'result', ok: true, text: 'Done', costUsd: 1.5, turns: 9, durationMs: 1000 }]);
    expect(parseStreamLine('not json')).toEqual([]);
  });

  it('drops Claude Code session variables from the builder environment', () => {
    const env = builderEnv({ PATH: '/bin', HOME: '/home/x', CLAUDECODE: '1', CLAUDE_PID: '9', CLAUDE_CODE_SESSION_ID: 's', ANTHROPIC_API_KEY: 'k' });
    expect(env).toEqual({ PATH: '/bin', HOME: '/home/x' });
  });

  it('gives an AI program only its own sign-in key, never the person\'s other keys', () => {
    const all = { PATH: '/bin', HOME: '/h', LANG: 'en_US.UTF-8', DISPLAY: ':0', OPENAI_API_KEY: 'o', ANTHROPIC_API_KEY: 'a', FAL_KEY: 'f', OPENROUTER_API_KEY: 'r', XAI_API_KEY: 'x', GEMINI_API_KEY: 'g', AWS_SECRET_ACCESS_KEY: 's', GITHUB_TOKEN: 't', DATABASE_URL: 'd', STRIPE_SECRET_KEY: 'p' };
    const base = { PATH: '/bin', HOME: '/h', LANG: 'en_US.UTF-8', DISPLAY: ':0' };
    expect(builderEnv(all, 'codex')).toEqual({ ...base, OPENAI_API_KEY: 'o' });
    expect(builderEnv(all, 'grok')).toEqual({ ...base, XAI_API_KEY: 'x' });
    expect(builderEnv(all, 'gemini')).toEqual({ ...base, GEMINI_API_KEY: 'g' });
    expect(builderEnv(all, 'opencode')).toEqual(base);
    expect(builderEnv(all, 'extra')).toEqual(base);
    expect(builderEnv(all, 'claude')).toEqual({ ...base, ANTHROPIC_API_KEY: 'a' });
    expect(builderEnv({ ...all, CLAUDE_CODE_USE_BEDROCK: '1' }, 'claude')).toMatchObject({ AWS_SECRET_ACCESS_KEY: 's' });
  });

  it('refuses a folder that already has other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-build-'));
    writeFileSync(join(dir, 'something.txt'), 'x');
    expect(() => startBuild({ ...req, projectDir: dir }, () => {}, '/bin/true')).toThrow(/already has files/);
  });

  it('without pictures and models: no MCP server; with them: only File Lens\'s asset server and its three tools', () => {
    expect(builderArgs(req, 'P')).not.toContain('--mcp-config');
    const withAssets: BuildRequest = { ...req, assets: { providers: ['fal.ai'], server: { command: '/usr/bin/electron', args: ['/a/filelens.mjs', 'mcp-assets', '--project', '/tmp/x', '--avoid', 'Old App'], env: { ELECTRON_RUN_AS_NODE: '1', FILELENS_KEYS_FILE: '/private/k.json' } } } };
    const args = builderArgs(withAssets, 'P');
    const cfg = JSON.parse(args[args.indexOf('--mcp-config') + 1]);
    expect(Object.keys(cfg.mcpServers)).toEqual(['filelens_assets']);
    expect(cfg.mcpServers.filelens_assets).toMatchObject({ type: 'stdio', command: '/usr/bin/electron', args: ['/a/filelens.mjs', 'mcp-assets', '--project', '/tmp/x', '--avoid', 'Old App'] });
    expect(args).toContain('--strict-mcp-config');
    const tools = args[args.indexOf('--allowedTools') + 1].split(' ');
    expect(tools.filter((t) => t.startsWith('mcp__'))).toEqual(['mcp__filelens_assets__generate_image', 'mcp__filelens_assets__generate_model', 'mcp__filelens_assets__asset_budget']);
    expect(builderPrompt(withAssets)).toMatch(/asset_budget shows what has been spent/);
    expect(builderPrompt(withAssets)).not.toMatch(/up to \$/);
    expect(builderPrompt(req)).not.toMatch(/generate_image/);
  });

  it('keeps the key file location out of the project folder, sets no asset limit and records which AI built it', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'fl-build-')), 'project');
    await new Promise<void>((resolve) => {
      startBuild({ ...req, projectDir: dir, ai: { harness: 'claude', model: 'opus' }, assets: { providers: ['fal.ai'], server: { command: 'x', args: [], env: { FILELENS_KEYS_FILE: '/private/k.json' } } } }, (e) => { if (e.type === 'exit') resolve(); }, '/bin/true');
    });
    const request = readFileSync(join(dir, 'REQUEST.json'), 'utf8');
    expect(request).not.toContain('/private/k.json');
    expect(JSON.parse(request).assets).toEqual({ providers: ['fal.ai'] });
    expect(JSON.parse(request).ai).toEqual({ harness: 'claude', model: 'opus', name: 'Claude Code' });
    expect(existsSync(join(dir, '.filelens-assets', 'budget.json'))).toBe(false);
  });

  it('Apple builds: SwiftUI with XcodeGen targets AppiOS/AppMac, no npm, and the compile workflow written into the folder', async () => {
    const apple: BuildRequest = { ...req, stack: 'apple' };
    const prompt = builderPrompt(apple);
    expect(prompt).toMatch(/SwiftUI app for iPhone \(iOS 17\) and Mac \(macOS 14\)/);
    expect(prompt).toMatch(/`AppiOS`.*`AppMac`/s);
    const tools = builderArgs(apple, 'P')[builderArgs(apple, 'P').indexOf('--allowedTools') + 1];
    expect(tools).not.toContain('npm');
    if (process.platform !== 'darwin') {
      expect(prompt).toMatch(/cannot compile Swift/);
      expect(tools).not.toContain('xcodebuild');
    }
    const dir = join(mkdtempSync(join(tmpdir(), 'fl-build-')), 'project');
    await new Promise<void>((resolve) => { startBuild({ ...apple, projectDir: dir }, (e) => { if (e.type === 'exit') resolve(); }, '/bin/true'); });
    const wf = readFileSync(join(dir, '.github', 'workflows', 'apple-build.yml'), 'utf8');
    expect(wf).toMatch(/^name: Build the Apple app$/m);
    expect(wf).toMatch(/workflow_dispatch/);
    expect(wf).not.toMatch(/^\s+push:|^\s+pull_request:/m);
    expect(wf).toContain('-scheme AppiOS');
    expect(wf).toContain('-scheme AppMac');
  });

  it('does not continue a build in Clean room that was worked on in Deep: its folder can hold what was read inside', () => {
    const begun = (request?: object) => { const dir = mkdtempSync(join(tmpdir(), 'fl-builder-')); writeFileSync(join(dir, 'BRIEF.md'), '# Build brief'); mkdirSync(join(dir, 'app')); if (request) writeFileSync(join(dir, 'REQUEST.json'), JSON.stringify(request)); return dir; };
    const go = (projectDir: string, cleanRoom: boolean) => { try { startBuild({ ...req, projectDir, cleanRoom, refine: true }, () => undefined, '/bin/true'); return 'started'; } catch (e) { return (e as Error).message; } };
    for (const request of [undefined, {}, { cleanRoom: false }]) expect(go(begun(request), true)).toMatch(/^Clean room is on: this build was worked on in Deep/);
    expect(go(begun({ cleanRoom: false }), false)).toBe('started');
    const dir = begun({ cleanRoom: true, appName: 'Shop' }); expect(go(dir, true)).toBe('started'); expect(go(dir, true)).toBe('started'); // stays in Clean room as long as it was only there
    expect(go(dir, false)).toBe('started'); expect(JSON.parse(readFileSync(join(dir, 'REQUEST.json'), 'utf8'))).toEqual({ appName: 'Shop', cleanRoom: false }); expect(go(dir, true)).toMatch(/worked on in Deep/);
  });

  it('begins no Clean room build in a folder with something left from Deep', () => {
    const left = (request?: object) => { const dir = mkdtempSync(join(tmpdir(), 'fl-builder-')); mkdirSync(join(dir, 'reference')); if (request) writeFileSync(join(dir, 'REQUEST.json'), JSON.stringify(request)); return dir; };
    const go = (projectDir: string, cleanRoom: boolean) => { try { startBuild({ ...req, projectDir, cleanRoom }, () => undefined, '/bin/true'); return 'started'; } catch (e) { return (e as Error).message; } };
    for (const r of [undefined, { cleanRoom: false }]) { expect(go(left(r), true)).toMatch(/^Clean room is on: the folder .+ worked on in Deep/); expect(go(left(r), false)).toBe('started'); }
    expect(go(left({ cleanRoom: true }), true)).toBe('started'); expect(go(mkdtempSync(join(tmpdir(), 'fl-builder-')), true)).toBe('started');
  });

  it('writes the brief, runs the command in the folder and reports its exit', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'fl-build-')), 'project');
    const events: unknown[] = [];
    await new Promise<void>((resolve) => {
      startBuild({ ...req, projectDir: dir }, (e) => { events.push(e); if (e.type === 'exit') resolve(); }, '/bin/true');
    });
    expect(events[0]).toMatchObject({ type: 'started', projectDir: dir });
    expect(events.at(-1)).toEqual({ type: 'exit', code: 0, signal: null });
  });
});

describe('rebuilding websites and programs', () => {
  it('names what is being rebuilt and points at reference pictures', () => {
    const p = builderPrompt({ projectDir: '/tmp/x', appName: 'Shop Two', stack: 'web', briefMarkdown: '# brief', sourceKind: 'website', references: [{ from: '/a.png', name: 'page-1-desktop.png' }] });
    expect(p).toContain('existing website');
    expect(p).toContain('reference/');
    expect(p).toContain('its own address');
    const apk = builderPrompt({ projectDir: '/tmp/x', appName: 'A', stack: 'web', briefMarkdown: '# brief' });
    expect(apk).toContain('existing Android app');
    expect(apk).not.toContain('reference/');
  });

  it('copies only existing image files, with safe names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-ref-'));
    const png = join(dir, 'shot.png');
    writeFileSync(png, 'png');
    const txt = join(dir, 'notes.txt');
    writeFileSync(txt, 'x');
    const project = join(dir, 'project');
    const copied = copyReferences({ projectDir: project, references: [
      { from: png, name: '../../evil name.png' },
      { from: txt, name: 'notes.png' },
      { from: join(dir, 'missing.png'), name: 'missing.png' },
      { from: 'relative.png', name: 'r.png' },
      { from: png, name: 'script.sh' },
    ] });
    expect(copied).toEqual(['evil_name.png', 'notes.png']);
    expect(readFileSync(join(project, 'reference', 'evil_name.png'), 'utf8')).toBe('png');
    rmSync(dir, { recursive: true, force: true });
  });
  it('tells the builder when permission was given', () => {
    const base = { projectDir: '/tmp/x', appName: 'A', stack: 'web' as const, briefMarkdown: '' };
    expect(builderPrompt({ ...base, permission: true })).toContain('Permission given');
    expect(builderPrompt(base)).not.toContain('Permission given');
  });
  it('rebuilds the look like Craft: placeholders for brand assets unless permission was given', () => {
    const base = { projectDir: '/tmp/x', appName: 'A', stack: 'web' as const, briefMarkdown: '', sourceKind: 'website' };
    const no = builderPrompt(base);
    expect(no).toContain('Rebuild the layout, styling and behaviour yourself from the evidence');
    expect(no).toContain('Do not substitute a design of your own');
    expect(no).toContain('neutral placeholders');
    expect(builderPrompt({ ...base, permission: true })).toContain('Use its logos, brand names and exact words');
  });
  it('tells every builder the original is the design', () => {
    const r = builderRules({ fidelity: 'close' });
    expect(r).toContain('The original is the design');
    expect(r).toContain('frontend-app-builder');
    expect(r).toContain('neutral placeholders');
    expect(builderRules({ fidelity: 'close', permission: true })).toContain('Use its logos, brand names and exact words');
  });
});
