/**
 * Builder step: hands a File Lens build brief to Claude Code (the `claude` CLI) to build a
 * copy of the original (screens, words, layout and features) in a project folder.
 *
 * Safety:
 * - `claude` is started with an argument array (no shell).
 * - It runs inside the project folder with permission mode `dontAsk`: only the tools listed
 *   in BUILDER_ALLOWED_TOOLS run; anything else is refused instead of prompting.
 * - Only File Lens's own asset server (when the person allows pictures and 3D models) is
 *   loaded, and only project settings apply, so the user's own hooks and
 *   tool approvals do not carry into the build.
 * - The run can be stopped, and has a spending cap where the account is billed per use.
 */
import { setBudgetLimit } from './assetGen';
import { APPLE_WORKFLOW } from './apple/workflow';
import { spawn, type ChildProcess } from 'child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { layoutSummary, type LayoutSpec } from '../src/core/layoutSpec';
import { basename, dirname, isAbsolute, join, resolve } from 'path';
import { homedir } from 'os';

import { engineStack, findEngines } from './engines';

export type BuildStack = 'web' | 'apple' | 'rust' | 'godot' | 'unity' | 'unreal';

export const STACKS: Record<'web' | 'apple', { label: string; instructions: string; tools: string[] }> = {
  web: {
    label: 'Web app (React + Vite + TypeScript)',
    instructions: [
      'Build it as a web app in the folder `app/` using React, Vite and TypeScript (npm).',
      'It must run with `npm install` then `npm run dev`, and build with `npm run build`.',
      'Use only local, made-up sample data so every screen works without a server.',
      'Give every screen its own address (a path or a #/route) and use real links (<a href>) for navigation, so each screen can be opened directly and checked.',
      'Shell commands run one at a time from this folder: no `cd`, `&&`, `;` or pipes. Use `npm --prefix app install`,',
      '`npm --prefix app run build` and similar. Only commands starting with npm, npx, node, ls, mkdir or cat are allowed.',
    ].join('\n'),
    tools: ['Bash(npm *)', 'Bash(npx *)', 'Bash(node *)', 'Bash(ls *)', 'Bash(mkdir *)', 'Bash(cat *)'],
  },
  apple: {
    label: 'iPhone and Mac app (SwiftUI)',
    instructions: [
      'Build it as one SwiftUI app for iPhone (iOS 17) and Mac (macOS 14) in the folder `app/`, written in Swift.',
      'Describe the project in `app/project.yml` for XcodeGen, with project name `App` and exactly two application',
      'targets sharing `Sources/`: `AppiOS` (platform iOS, deploymentTarget 17.0) and `AppMac` (platform macOS,',
      'deploymentTarget 14.0), each with a unique bundle identifier under `com.example.`, GENERATE_INFOPLIST_FILE YES and',
      'no signing settings. Use only Apple frameworks (SwiftUI, Foundation, Observation); no packages.',
      'Use only local, made-up sample data so every screen works without a server. Navigate with NavigationStack',
      '(TabView where the original has tabs) and keep platform differences behind #if os(iOS) / #if os(macOS).',
      process.platform === 'darwin'
        ? 'You can generate and compile here: run `xcodegen generate` in app/, then `xcodebuild -project App.xcodeproj -scheme AppMac build CODE_SIGNING_ALLOWED=NO`, and fix every error.'
        : 'This computer cannot compile Swift for Apple. Write code that compiles with Xcode 15 on the first try: check every type, initializer and modifier you use, avoid APIs newer than iOS 17 / macOS 14, and keep the code simple. The workflow in .github/workflows/apple-build.yml compiles it on a Mac later.',
    ].join('\n'),
    tools: ['Bash(ls *)', 'Bash(mkdir *)', 'Bash(cat *)', ...(process.platform === 'darwin' ? ['Bash(xcodegen *)', 'Bash(xcodebuild *)', 'Bash(swift *)'] : [])],
  },
};

/** A build target: the web and Apple stacks, or a game engine / native toolchain found on this computer. */
export function stackFor(id: BuildStack): { label: string; instructions: string; tools: string[] } {
  if (id === 'web' || id === 'apple') return STACKS[id];
  const found = findEngines().find((e) => e.id === id)!;
  return engineStack(id, found);
}

export const BUILDER_ALLOWED_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'TodoWrite'];

export type BuildRequest = {
  projectDir: string;
  appName: string;
  stack: BuildStack;
  briefMarkdown: string;
  /** Extra wishes from the person, e.g. "simpler", "dark theme". */
  notes?: string;
  maxBudgetUsd?: number;
  model?: string;
  /** What is being rebuilt, in words: "Android app" (default), "website", "Windows program"… */
  sourceKind?: string;
  /** Pictures of the original, copied into reference/ for the builder to look at. */
  references?: Array<{ from: string; name: string }>;
  /** How closely to match the original's look: 'close' (layout, spacing, colours, type) or 'own' design. */
  fidelity?: 'close' | 'own';
  /** Clean room: the builder works only from what File Lens observed from outside. */
  cleanRoom?: boolean;
  /** Improve an existing build in this folder so it matches the original more closely. */
  refine?: boolean;
  /** Lets the builder make original pictures and 3D models with the person's keys, up to budgetUsd. */
  assets?: { budgetUsd: number; providers: string[]; server: { command: string; args: string[]; env: Record<string, string> } };
};

export const ASSET_TOOLS = ['mcp__filelens_assets__generate_image', 'mcp__filelens_assets__generate_model', 'mcp__filelens_assets__asset_budget'];

export function builderPrompt(req: BuildRequest): string {
  const stack = stackFor(req.stack);
  return [
    req.fidelity === 'own' ? `You are building an app called "${req.appName}" in this folder, with the original's pages and features in your own design.` : `You are building "${req.appName}" in this folder: a copy of an existing ${req.sourceKind ?? 'Android app'} that looks and reads the same as the original.`,
    '',
    `Read BRIEF.md first. It is File Lens's inspection of an existing ${req.sourceKind ?? 'Android app'}: what it`,
    'contains and does, each item with where it was found. Build its screens and features so a person',
    'can use the copy on a desktop.',
    req.references?.length ? 'The folder reference/ has screenshots of the original (listed in BRIEF.md). Look at them with the Read tool.' : '',
    'If BRIEF.md has "How it is put together", it is your plan: build the shared frame and the reusable parts once, then each page section by section, in its build order.',
    '',
    'Rules:',
    '- Use the name given above for the project folder and package name. On screen, use the original\'s words exactly.',
    '- Do not copy code from the original: write your own code.',
    '- Where a feature depends on the original\'s servers, make a local stand-in with sample data,',
    '  and say so in FEATURES.md.',
    '- Work only inside this folder.',
    req.cleanRoom ? '- Clean room: work only from BRIEF.md and reference/. Do not visit, download or read the original\'s pages, files, scripts or code yourself.' : '',
    '',
    stack.instructions,
    '',
    lookInstructions(req),
    req.assets ? [
      `You can make pictures (generate_image, PNG) and 3D models (generate_model, GLB) with the person's ${req.assets.providers.join(' / ')} account, up to $${req.assets.budgetUsd.toFixed(2)} in total (asset_budget shows what is left).`,
      'Use them to fill the original\'s picture frames: the same number, size, shape, corners and place as the original\'s pictures; what they show does not matter.',
      'Save them under app/public/. List every generated file in FEATURES.md.',
      '',
    ].join('\n') : '',
    req.stack === 'apple' && process.platform !== 'darwin' ? 'When the app is written, write FEATURES.md: a table with one row per core feature from BRIEF.md' : 'When the app builds, write FEATURES.md: a table with one row per core feature from BRIEF.md',
    '(screens and feature areas), saying Built, Stand-in or Not built, and where it is in the code. For every page of the',
    'original, the first column must give the original\'s address (for example `/ai/image`) and the second your route (for',
    'example `#/ai/image`): File Lens uses that page map to compare each screen with the right original page.',
    req.stack === 'apple' && process.platform !== 'darwin' ? 'Finish by listing the files you wrote and anything you are unsure will compile.' : 'Finish by running the build command and reporting whether it succeeded.',
    req.notes ? `\nThe person also asked: ${req.notes}` : '',
  ].join('\n');
}

/** CLAUDE.md files Claude Code would pick up from the folders above the project, and the person's own. */
export function parentInstructionFiles(projectDir: string, home = homedir()): string[] {
  const out = new Set<string>([join(home, '.claude', 'CLAUDE.md'), join(home, 'CLAUDE.md')]);
  let dir = dirname(resolve(projectDir));
  for (;;) {
    for (const f of ['CLAUDE.md', 'CLAUDE.local.md', join('.claude', 'CLAUDE.md')]) out.add(join(dir, f));
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return [...out];
}

/** How closely the look should follow the original. */
export function lookInstructions(req: Pick<BuildRequest, 'fidelity' | 'references'>): string {
  if (req.fidelity === 'own') return 'Use your own design within a similar feel: the page structure and navigation must match, the look may differ.\n';
  if (!req.references?.length) return 'Match the original\'s screens as closely as BRIEF.md describes them: the same screens, sections, order, words, colours and fonts. Write your own code; pictures keep the original\'s frames (number, size, shape, place).\n';
  return [
    'Match the original\'s layout pixel for pixel. reference/page-N-desktop.layout.md and page-N-phone.layout.md list every',
    'section, picture frame, text box and control of each page with its exact x, y, width, height, font, size, weight, line',
    'height, colour and corner radius (the .layout.json next to them has every element). Build each screen so every box lands',
    'at those values at 1366px wide (desktop) and 390px wide (phone): same container widths, paddings, gaps and heights.',
    'Draw every picture or video frame as a box of exactly that size, position and corner radius, with a large X from corner',
    'to corner and its size written in the middle (for example "640 × 360") — or, when pictures are provided, put one in each',
    'frame, filling it. Every text box gets the original\'s exact words ("words" column / "text" in .layout.json), in the same',
    'font, size, weight and line height, so each line breaks where the original\'s does (" / " marks the breaks; "breaks" in',
    '.layout.json). Buttons, menus and inputs keep their exact labels. Use the screenshots in reference/ to see how it looks; they are the',
    'target for every screen: the same layout grid and section order, widths, spacing, font sizes and weights, corner radius,',
    'button and input shapes, icon positions, and the same colours (read the exact colours from the screenshots; the',
    '"Colours and fonts" section of BRIEF.md lists the main ones).',
    'Text, line by line: each .layout.md has "Every line of text as drawn" — every line with its words, x, y, width, font,',
    'size, weight, colour and letter spacing. Reproduce every line exactly: the same words on the same line, at the same place,',
    'in the same type and colour. Lines marked hidden sit in something closed (a folded answer, a menu) and must break the same',
    'way when opened. Text written in capitals on screen may be styled as capitals (text-transform), as long as it draws the same.',
    'Fonts: reference/font-* are the original\'s web font files (the file name gives family, weight and style; BRIEF.md lists',
    'them). Load each with @font-face under that exact family name, weight and style, and use the original\'s font stack. Only',
    'when no file is given for a family, pick the closest free font.',
    'Detail: reference/page-N-desktop.part-K.png and -phone.part-K.png are the screenshots in sections, top to bottom, at full',
    'size; read them all, since a whole long page is shrunk when read in one piece.',
    'Each .layout.md ends with "Layout rules observed": follow them so the copy behaves like the original, not only',
    'looks like it at one width — change layout at the same window widths, use the same rows/grids (columns, gaps, wrapping),',
    'the same content width, palette, type scale, corner radii, spacing steps and shadows, and the same motion (durations,',
    'delays, easing), including rows that move by themselves: the same mechanism, distance, timing and return to the start.',
    'Write your own code for all of it.',
    'Pictures: same number, size, shape, corners and place as the original\'s; what is in them does not matter.',
    'Never copy the original\'s code.',
    '',
  ].join('\n');
}

/** The prompt for improving an existing build so it matches the original more closely. */
export function refinePrompt(req: BuildRequest, checkDir: string | null): string {
  return [
    `This folder has a working build of "${req.appName}", a copy of the original built from BRIEF.md. Make it match the original's look`,
    'much more closely, screen by screen, without breaking any feature.',
    '',
    'Start with LAYOUT-DIFF.md if it exists. File Lens measured the original and this build three ways and lists, for each page:',
    '- Text, line by line: every line that is missing, extra, has different words or line breaks, is out of place, or has a',
    '  different font, size, weight, colour or letter spacing, with the exact fix. Make every line identical.',
    '- Pixels (pictures hidden on both): where the page differs, worst regions first, each with a side-by-side picture',
    '  (original | copy) in check/differences/. Read every one of those pictures and remove what differs (backgrounds,',
    '  gradients, glows, borders, icons, shapes, spacing, type).',
    '- Boxes: what is out of place and the exact fix ("move 585px up", "make 40px wider", "set font-size 40px").',
    '- Movement: rows that move by themselves (carousels) and how the original\'s move: mechanism (scrolls itself or slides),',
    '  distance, timing and return to the start. Make them move exactly the same way.',
    'The page result is the lowest of the three, so fix all three. Then compare, with the Read tool:',
    '- the original: reference/page-N-desktop.part-K.png and page-N-phone.part-K.png, in sections at full size (BRIEF.md says which page each one is);',
    checkDir
      ? `- this build: ${checkDir}/page-NN-desktop.part-K.png and -phone.part-K.png (sections, top to bottom), taken by File Lens's build check (capture.json in that folder gives the address of each).`
      : '- this build: there are no screenshots of it yet; read the code of each screen instead.',
    '',
    'For each original page, write down the differences (layout, section order, sizes, spacing, colours, fonts, corner radius,',
    'buttons, icons, image areas, header and footer) in LOOK.md, then change the code to remove them. Work through every',
    'page that has a reference screenshot, starting with the first.',
    '',
    lookInstructions({ fidelity: 'close', references: [{ from: '', name: 'reference' }] }),
    'Rules: keep the original\'s exact words; pictures stay in their frames; never copy the original\'s code; keep every feature',
    'in FEATURES.md working; work only inside this folder.',
    req.cleanRoom ? 'Clean room: work only from BRIEF.md, LAYOUT-DIFF.md and the pictures File Lens made; do not visit, download or read the original\'s pages, files, scripts or code yourself.' : '',
    stackFor(req.stack).instructions.split('\n').filter((l) => /Shell commands|Only commands|npm --prefix/.test(l)).join('\n'),
    'Finish by running the build command, and say in LOOK.md which differences remain.',
  ].filter((l) => l !== undefined).join('\n');
}

/** The newest screenshots File Lens's build check took of this build (check/<run>/), if any. */
export function latestCheckDir(projectDir: string): string | null {
  const dir = join(projectDir, 'check');
  if (!existsSync(dir)) return null;
  const runs = readdirSync(dir).filter((n) => existsSync(join(dir, n, 'capture.json'))).sort();
  return runs.length ? `check/${runs[runs.length - 1]}` : null;
}

export function builderArgs(req: BuildRequest, prompt = builderPrompt(req)): string[] {
  const args = [
    '-p', prompt,
    '--output-format', 'stream-json',
    '--verbose',
    '--permission-mode', 'dontAsk',
    '--allowedTools', [...BUILDER_ALLOWED_TOOLS, ...stackFor(req.stack).tools, ...(req.assets ? ASSET_TOOLS : [])].join(' '),
    '--strict-mcp-config',
    ...(req.assets ? ['--mcp-config', JSON.stringify({ mcpServers: { filelens_assets: { type: 'stdio', ...req.assets.server } } })] : []),
    '--setting-sources', 'project',
    // Claude Code also reads CLAUDE.md files from every parent folder (for a build under the home
    // folder that includes the person's own ~/.claude/CLAUDE.md); none of them belong in a build.
    '--settings', JSON.stringify({ claudeMdExcludes: parentInstructionFiles(req.projectDir) }),
  ];
  if (req.maxBudgetUsd && req.maxBudgetUsd > 0) args.push('--max-budget-usd', String(req.maxBudgetUsd));
  if (req.model) args.push('--model', req.model);
  return args;
}

export type BuilderEvent =
  | { type: 'started'; projectDir: string; pid: number | undefined }
  | { type: 'activity'; text: string }
  | { type: 'tool'; name: string; detail: string }
  | { type: 'plan'; steps: Array<{ text: string; state: 'todo' | 'doing' | 'done' }> }
  | { type: 'result'; ok: boolean; text: string; costUsd?: number; turns?: number; durationMs?: number; inputTokens?: number; outputTokens?: number }
  | { type: 'exit'; code: number | null; signal: string | null }
  | { type: 'error'; message: string };

/** Tokens from a result's usage: everything the model read (incl. cached) and wrote. */
export function usageTokens(u: unknown): { inputTokens?: number; outputTokens?: number } {
  if (!u || typeof u !== 'object') return {};
  const x = u as Record<string, unknown>;
  const n = (k: string) => (typeof x[k] === 'number' ? x[k] as number : 0);
  return { inputTokens: n('input_tokens') + n('cache_creation_input_tokens') + n('cache_read_input_tokens'), outputTokens: n('output_tokens') };
}

/** Turns one line of `claude --output-format stream-json` into events for the UI. */
export function parseStreamLine(line: string): BuilderEvent[] {
  let msg: Record<string, unknown>;
  try { msg = JSON.parse(line); } catch { return []; }
  const out: BuilderEvent[] = [];
  if (msg.type === 'assistant') {
    const content = ((msg.message as { content?: unknown[] })?.content ?? []) as Array<Record<string, unknown>>;
    for (const c of content) {
      if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) out.push({ type: 'activity', text: c.text.trim() });
      if (c.type === 'tool_use') {
        const input = (c.input ?? {}) as Record<string, unknown>;
        // The builder's own to-do list is its plan: shown as steps with ticks.
        if (c.name === 'TodoWrite' && Array.isArray(input.todos)) {
          out.push({ type: 'plan', steps: (input.todos as Array<Record<string, unknown>>).map((t) => ({ text: String(t.content ?? t.activeForm ?? ''), state: t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'doing' : 'todo' })) });
          continue;
        }
        const detail = String(input.command ?? input.file_path ?? input.pattern ?? input.path ?? '').slice(0, 300);
        out.push({ type: 'tool', name: String(c.name), detail });
      }
    }
  } else if (msg.type === 'result') {
    out.push({
      type: 'result',
      ok: msg.subtype === 'success' && msg.is_error !== true,
      text: String(msg.result ?? msg.subtype ?? ''),
      costUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : undefined,
      turns: typeof msg.num_turns === 'number' ? msg.num_turns : undefined,
      durationMs: typeof msg.duration_ms === 'number' ? msg.duration_ms : undefined,
      ...usageTokens(msg.usage),
    });
  }
  return out;
}

export type RunningBuild = { child: ChildProcess; projectDir: string; /** Stop the build and everything it started. */ stop: () => void };

/**
 * The environment for the builder. Variables that tie a process to an existing Claude Code
 * session (set when File Lens itself was started from Claude Code) are removed, so the build
 * runs as its own session.
 */
export function builderEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {
    if (k === 'CLAUDECODE' || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT' || k.startsWith('CLAUDE_CODE_')) continue;
    out[k] = v;
  }
  return out;
}

/**
 * Starts a build. Writes BRIEF.md and REQUEST.json into the project folder, then runs
 * `claude`. Every event also goes to build-activity.log in the project folder.
 */
/** Copies reference pictures, layout measurements and font files into <project>/reference/. Only files that exist are copied. */
export function copyReferences(req: Pick<BuildRequest, 'projectDir' | 'references'>): string[] {
  const done: string[] = [];
  if (!req.references?.length) return done;
  const dir = join(req.projectDir, 'reference');
  mkdirSync(dir, { recursive: true });
  for (const r of req.references.slice(0, 400)) {
    const name = basename(String(r.name)).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!/\.(png|jpe?g|webp|woff2?|ttf|otf)$|\.layout\.json$/i.test(name) || !isAbsolute(String(r.from)) || !existsSync(r.from) || !statSync(r.from).isFile()) continue;
    copyFileSync(r.from, join(dir, name));
    done.push(name);
    // A readable summary next to each layout file, for the builder.
    if (name.endsWith('.layout.json')) {
      try {
        const spec = JSON.parse(readFileSync(r.from, 'utf8')) as LayoutSpec;
        writeFileSync(join(dir, name.replace(/\.json$/, '.md')), layoutSummary(spec, name.replace(/\.layout\.json$/, '')));
      } catch { /* not a layout file */ }
    }
  }
  return done;
}

export function startBuild(
  req: BuildRequest,
  onEvent: (e: BuilderEvent) => void,
  claudeCommand = 'claude',
): RunningBuild {
  if (req.refine) {
    if (!existsSync(join(req.projectDir, 'BRIEF.md')) || !existsSync(join(req.projectDir, 'app'))) throw new Error(`${req.projectDir} has no earlier build (BRIEF.md and app/) to improve.`);
  } else if (existsSync(req.projectDir) && readdirSync(req.projectDir).some((n) => !['BRIEF.md', 'REQUEST.json', 'build-activity.log', 'reference', '.filelens-assets', '.github'].includes(n))) {
    throw new Error(`The folder ${req.projectDir} already has files in it. Choose an empty or new folder.`);
  }
  mkdirSync(req.projectDir, { recursive: true });
  if (!req.refine) writeFileSync(join(req.projectDir, 'BRIEF.md'), req.briefMarkdown);
  copyReferences(req);
  if (req.assets) setBudgetLimit(req.projectDir, req.assets.budgetUsd);
  if (req.stack === 'apple') {
    mkdirSync(join(req.projectDir, '.github', 'workflows'), { recursive: true });
    writeFileSync(join(req.projectDir, '.github', 'workflows', 'apple-build.yml'), APPLE_WORKFLOW);
  }
  const { briefMarkdown: _omit, assets, ...requestRecord } = req;
  void _omit;
  // The generation server's command line and key file location stay out of the project folder.
  if (!req.refine) writeFileSync(join(req.projectDir, 'REQUEST.json'), JSON.stringify({ ...requestRecord, assets: assets ? { budgetUsd: assets.budgetUsd, providers: assets.providers } : undefined, startedAt: new Date().toISOString() }, null, 2));
  const logFile = join(req.projectDir, 'build-activity.log');
  const emit = (e: BuilderEvent) => {
    try { appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n'); } catch { /* keep going */ }
    onEvent(e);
  };

  const child = spawn(claudeCommand, req.refine ? builderArgs(req, refinePrompt(req, latestCheckDir(req.projectDir))) : builderArgs(req), {
    cwd: req.projectDir,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: builderEnv(process.env),
    // its own process group, so stopping the build also stops what it started (npm, dev servers, tests)
    detached: process.platform !== 'win32',
  });
  emit({ type: 'started', projectDir: req.projectDir, pid: child.pid });

  let buffer = '';
  child.stdout!.setEncoding('utf-8');
  child.stdout!.on('data', (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      for (const e of parseStreamLine(line)) emit(e);
    }
  });
  let stderr = '';
  child.stderr!.setEncoding('utf-8');
  child.stderr!.on('data', (c: string) => { stderr = (stderr + c).slice(-4000); });
  child.on('error', (err) => emit({ type: 'error', message: `Could not start Claude Code (${claudeCommand}): ${err.message}` }));
  child.on('close', (code, signal) => {
    if (buffer.trim()) for (const e of parseStreamLine(buffer)) emit(e);
    if (code !== 0 && stderr.trim()) emit({ type: 'error', message: stderr.trim().split('\n').slice(-5).join('\n') });
    emit({ type: 'exit', code, signal });
  });
  const stop = () => {
    const kill = (sig: NodeJS.Signals) => { try { if (child.pid && process.platform !== 'win32') process.kill(-child.pid, sig); else child.kill(sig); } catch { /* already gone */ } };
    kill('SIGTERM'); setTimeout(() => { if (child.exitCode === null && child.signalCode === null) kill('SIGKILL'); }, 5000).unref();
  };
  return { child, projectDir: req.projectDir, stop };
}
