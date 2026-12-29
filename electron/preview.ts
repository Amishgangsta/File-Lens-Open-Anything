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
 * Live preview of a build while it is being made: runs the copy's own development server (which
 * reloads by itself whenever the builder saves a file) on this computer only, so File Lens can show
 * the copy taking shape next to the original. One preview at a time; stopped when the window goes.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

export type PreviewState = { ok: true; url: string; projectDir: string } | { ok: false; waiting?: string; error?: string };

let current: { child: ChildProcess; url: string; projectDir: string } | null = null;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const a = s.address(); const p = typeof a === 'object' && a ? a.port : 0; s.close(() => resolve(p)); });
  });
}

/** What the copy still needs before it can be previewed, or null when it is ready. */
export function previewNotReady(projectDir: string): string | null {
  const app = join(projectDir, 'app');
  if (!existsSync(join(app, 'package.json'))) return 'The builder has not set up the app yet.';
  if (!existsSync(join(app, 'node_modules'))) return 'Waiting for the builder to install packages.';
  try {
    const pkg = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    if (!pkg.scripts?.dev) return 'The app has no "dev" script to preview with.';
    // The packages folder appears before installing ends: wait for the dev script's own program.
    const tool = pkg.scripts.dev.trim().split(/\s+/)[0];
    if (/^[\w@./-]+$/.test(tool) && !['node', 'npx', 'npm'].includes(tool) && !existsSync(join(app, 'node_modules', '.bin', tool)) && !existsSync(join(app, 'node_modules', '.bin', `${tool}.cmd`))) return `Waiting for the builder to finish installing packages (${tool}).`;
  } catch { return 'package.json is being written.'; }
  return null;
}

export async function startPreview(projectDir: string, npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'): Promise<PreviewState> {
  if (current && current.projectDir === projectDir && current.child.exitCode === null) return { ok: true, url: current.url, projectDir };
  stopPreview();
  const waiting = previewNotReady(projectDir);
  if (waiting) return { ok: false, waiting };
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(npm, ['run', 'dev', '--', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: join(projectDir, 'app'), shell: false, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BROWSER: 'none', FORCE_COLOR: '0' },
  });
  current = { child, url, projectDir };
  let out = '';
  child.stdout!.on('data', (d) => { out = (out + d).slice(-4000); });
  child.stderr!.on('data', (d) => { out = (out + d).slice(-4000); });
  // Ready when the server answers.
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) { current = null; return { ok: false, error: `The preview server stopped: ${out.trim().split('\n').slice(-3).join(' ')}` }; }
    try { const r = await fetch(url, { signal: AbortSignal.timeout(1000) }); if (r.status < 500) return { ok: true, url, projectDir }; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  stopPreview();
  return { ok: false, error: 'The preview server did not answer within 30 seconds.' };
}

export function stopPreview(): void {
  if (!current) return;
  try { current.child.kill('SIGTERM'); } catch { /* gone */ }
  current = null;
}
