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
 * Comparing saved website captures (and any two screenshots) on disk: the capture comparison plus each page's
 * screenshots pixel by pixel, with difference pictures saved in a new folder.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { compareCaptures, pageKey, type CaptureCompare } from '../src/core/captureCompare';
import { pngFromPixels } from '../src/core/godotTexture';
import { comparePictures, type PictureCompare } from '../src/core/pictureCompare';
import { decodePng } from '../src/core/png';
import type { WebsiteCapture } from '../src/core/website';

export const capturesDir = () => join(homedir(), '.config', 'filelens', 'website-captures');
const comparesDir = () => join(homedir(), '.config', 'filelens', 'compares');

export function listCaptures(d = capturesDir()) { if (!existsSync(d)) return [];
  return readdirSync(d).filter((n) => existsSync(join(d, n, 'capture.json'))).map((n) => {
    try { const c = JSON.parse(readFileSync(join(d, n, 'capture.json'), 'utf8')) as WebsiteCapture; return { name: n, startUrl: c.startUrl, startedAt: c.startedAt, pages: c.pages.length, folder: join(d, n) }; } catch { return { name: n, startUrl: '?', startedAt: '', pages: 0, folder: join(d, n) }; }
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
/** A capture by folder, its capture.json, or its name in File Lens's captures folder. */
export function loadCapture(ref: string): WebsiteCapture {
  let f = isAbsolute(ref) ? ref : existsSync(join(capturesDir(), ref)) ? join(capturesDir(), ref) : resolve(ref);
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'capture.json');
  if (!existsSync(f)) throw new Error(`No website capture at ${ref} (give its folder, its capture.json, or a name from the captures list).`);
  const c = JSON.parse(readFileSync(f, 'utf8')) as WebsiteCapture; c.folder = dirname(f); return c;
}
function newFolder(name: string) { const base = join(comparesDir(), name.replace(/[^\w.-]+/g, '_').slice(0, 120)); let d = base, i = 2; while (existsSync(d)) d = `${base}-${i++}`; mkdirSync(d, { recursive: true }); return d; }

export interface ScreenshotRow { page: string; view: string; kind: 'screenshot' | 'plain (pictures hidden, movement stopped)'; a: string; b: string; report: PictureCompare; diffFile: string }
export function compareSavedCaptures(refA: string, refB: string, o: { tolerance?: number; out?: string } = {}): CaptureCompare & { screenshots: ScreenshotRow[]; folder: string; notes: string[] } {
  const A = loadCapture(refA), B = loadCapture(refB); const r = compareCaptures(A, B);
  const out = o.out ? (mkdirSync(o.out, { recursive: true }), o.out) : newFolder(`${basename(A.folder)}--vs--${basename(B.folder)}`);
  const shots: ScreenshotRow[] = [], notes: string[] = [];
  const pb = new Map(B.pages.map((p) => [pageKey(p.url), p]));
  A.pages.forEach((pa, i) => {
    const q = pb.get(pageKey(pa.url)); if (!q) return;
    for (const sa of pa.screenshots) {
      const sb = q.screenshots.find((s) => s.view === sa.view); if (!sb) continue;
      const pairs: [ScreenshotRow['kind'], string | undefined, string | undefined][] = [['screenshot', sa.file, sb.file], ['plain (pictures hidden, movement stopped)', sa.plainFile, sb.plainFile]];
      for (const [kind, fa, fb] of pairs) {
        if (!fa || !fb) continue; const pA = isAbsolute(fa) ? fa : join(A.folder, fa), pB = isAbsolute(fb) ? fb : join(B.folder, fb);
        if (!existsSync(pA) || !existsSync(pB)) { notes.push(`Screenshot missing: ${!existsSync(pA) ? pA : pB}`); continue; }
        const { report, diff } = comparePictures(decodePng(readFileSync(pA)), decodePng(readFileSync(pB)), { tolerance: o.tolerance });
        const diffFile = join(out, `page-${String(i + 1).padStart(2, '0')}-${sa.view}${kind === 'screenshot' ? '' : '.plain'}.diff.png`);
        if (!report.identical) writeFileSync(diffFile, pngFromPixels(diff.rgba, diff.width, diff.height, 4));
        shots.push({ page: pageKey(pa.url), view: sa.view, kind, a: pA, b: pB, report, diffFile: report.identical ? '' : diffFile });
      }
    }
  });
  const changedShots = shots.filter((s) => !s.report.identical);
  r.summary.push(`Screenshots: ${shots.length} compared, ${shots.length - changedShots.length} identical${changedShots.length ? `; most changed: ${changedShots.sort((x, y) => y.report.changedRatioAll - x.report.changedRatioAll).slice(0, 3).map((s) => `${s.page} ${s.view}${s.kind === 'screenshot' ? '' : ' (plain)'} ${(s.report.changedRatioAll * 100).toFixed(2)}%`).join(', ')}` : ''}.`);
  const res = { ...r, screenshots: shots, folder: out, notes };
  writeFileSync(join(out, 'compare.json'), JSON.stringify(res, null, 1));
  return res;
}
/** Any two PNG pictures. The difference picture is saved (in out, or a new folder in File Lens's compares). */
export function compareScreenshotFiles(a: string, b: string, o: { tolerance?: number; out?: string } = {}) {
  const { report, diff } = comparePictures(decodePng(readFileSync(a)), decodePng(readFileSync(b)), { tolerance: o.tolerance });
  let diffFile = '';
  if (!report.identical) { const d = o.out ? (mkdirSync(o.out, { recursive: true }), o.out) : newFolder(`${basename(a)}--vs--${basename(b)}`); diffFile = join(d, `${basename(a).replace(/\.png$/i, '')}--vs--${basename(b).replace(/\.png$/i, '')}.diff.png`); writeFileSync(diffFile, pngFromPixels(diff.rgba, diff.width, diff.height, 4)); }
  return { a, b, ...report, diffFile };
}
