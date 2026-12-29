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
 * Check step for a rebuilt app: does it build, what does FEATURES.md say was built, and
 * what does it look like (screenshots taken by File Lens's own browser capture, so they can
 * be put next to the original's). Runs only inside the chosen project folder.
 */
import { withoutPictures } from '../src/core/website';
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { readdirSync } from 'node:fs';
import { compareLayouts, differencesMarkdown, layoutSignature, routeMap, signatureLikeness, type LayoutComparison } from '../src/core/layoutDiff';
import { movingRowText, type LayoutSpec } from '../src/core/layoutSpec';
import { compareTextLines, textLinesMarkdown } from '../src/core/textLines';
import { comparePixels, pixelsMarkdown, type PixelBand, type RawImage } from '../src/core/pixelDiff';

/** Reading and cutting screenshots (Electron's nativeImage in the app; a stand-in in tests). */
export type ImageTools = { load: (file: string) => RawImage | null; sideBySide: (a: string, b: string, band: PixelBand, out: string) => boolean };

export type FeatureRow = { feature: string; status: 'built' | 'stand-in' | 'not built' | 'other'; statusText: string; where: string };
export type StepResult = { ok: boolean; command: string; code: number | null; seconds: number; tail: string };
export type CheckResult = {
  projectDir: string;
  appDir: string;
  checkedAt: string;
  features: FeatureRow[];
  featureCounts: Record<FeatureRow['status'], number>;
  install?: StepResult;
  build?: StepResult;
  outputDir?: string;
  capture?: import('../src/core/website').WebsiteCapture;
  /** Element-by-element layout comparison with the original's measured pages (reference/*.layout.json). */
  layout?: { average: number; pages: LayoutPageResult[] };
  problems: string[];
};
export type LayoutPageResult = {
  original: string; originalUrl?: string; view: 'desktop' | 'phone'; copyUrl?: string; copyFile?: string; pairedBy: 'page map' | 'likeness';
  /** Boxes: share in place (position and size), graded closeness, style differences among those in place. */
  score: number; closeness: number; compared: number; within: number; styleDifferences?: number;
  differences: LayoutComparison['differences']; extraCount: number;
  /** Every line of text: share identical (words, breaks, place, type, colour). */
  text?: { score: number; identical: number; total: number; differences: number };
  /** Pixels with pictures hidden: share different, and its score (100 − 10 × percent). */
  pixels?: { percent: number; score: number; bands: PixelBand[] };
  /** Moving rows that do not move like the original's. */
  movement?: { faults: number };
  /** The page's result: the lowest of box closeness, text and pixel scores that were measured. */
  match: number;
};

/** Pairs each measured original page with the copy's most similar screen and compares them element by element. */
export function compareWithOriginal(projectDir: string, capture: NonNullable<CheckResult['capture']>, images?: ImageTools): { average: number; pages: LayoutPageResult[]; markdown: string } | null {
  const ref = join(projectDir, 'reference');
  if (!existsSync(ref)) return null;
  const originals = readdirSync(ref).filter((n) => /^page-\d+-(desktop|phone)\.layout\.json$/.test(n)).sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)) || a.localeCompare(b));
  if (!originals.length) return null;
  const copies: { url: string; file: string; plainFile?: string; view: 'desktop' | 'phone'; spec: LayoutSpec; sig: Float64Array }[] = [];
  for (const p of capture.pages) for (const s of p.screenshots) {
    if (!s.layoutFile || !existsSync(s.layoutFile)) continue;
    try { const spec = JSON.parse(readFileSync(s.layoutFile, 'utf8')) as LayoutSpec; copies.push({ url: p.url, file: s.file, plainFile: s.plainFile, view: s.view, spec, sig: layoutSignature(spec) }); } catch { /* skip */ }
  }
  if (!copies.length) return null;
  const featuresFile = join(projectDir, 'FEATURES.md');
  const routes = existsSync(featuresFile) ? routeMap(readFileSync(featuresFile, 'utf8')) : new Map<string, string>();
  const pages: LayoutPageResult[] = [];
  const md: string[] = ['# Differences from the original', '', 'Measured by File Lens: each original page next to the copy\'s most similar screen, three ways: every element\'s box, every line of text as drawn, and every pixel with pictures hidden. Positions are x, y from the top-left of the page in CSS pixels; sizes are width×height. Fix text and pixel differences as well as boxes: a page is only as good as its weakest of the three.', ''];
  for (const name of originals) {
    let spec: LayoutSpec;
    try { spec = JSON.parse(readFileSync(join(ref, name), 'utf8')) as LayoutSpec; } catch { continue; }
    const view = name.includes('-phone') ? 'phone' : 'desktop';
    const sameView = copies.filter((c) => c.view === view);
    // The builder's page map (FEATURES.md) decides first; otherwise the most alike screen.
    const origPath = (() => { try { return new URL(spec.url).pathname.replace(/\/$/, '') || '/'; } catch { return ''; } })();
    const mapped = routes.get(origPath);
    const routeOf = (u: string) => { try { const x = new URL(u); return (x.hash.replace(/^#/, '').split('?')[0] || x.pathname).replace(/\/$/, '') || '/'; } catch { return ''; } };
    const byMap = mapped ? sameView.find((c) => routeOf(c.url) === mapped) : undefined;
    const sig = layoutSignature(spec);
    const best = byMap ? { c: byMap } : sameView.map((c) => ({ c, like: signatureLikeness(sig, c.sig) })).sort((a, b) => b.like - a.like)[0];
    if (!best) continue;
    const cmp = compareLayouts(spec, best.c.spec);
    const base = name.replace('.layout.json', '');
    const page: LayoutPageResult = { original: base, originalUrl: spec.url, view, copyUrl: best.c.url, copyFile: best.c.file, pairedBy: byMap ? 'page map' : 'likeness', score: cmp.score, closeness: cmp.closeness, compared: cmp.compared, within: cmp.within, styleDifferences: cmp.styleDifferences, differences: cmp.differences.slice(0, 80), extraCount: cmp.extra.length, match: cmp.closeness };
    md.push(`## ${base} (original) vs ${best.c.url.replace(/^https?:\/\/[^/]+/, '') || '/'} (copy)`, '');
    const parts: string[] = [differencesMarkdown(base, cmp, 40)];
    if (spec.textLines?.length && best.c.spec.textLines) {
      const t = compareTextLines(spec.textLines, best.c.spec.textLines);
      page.text = { score: t.score, identical: t.identical, total: t.total, differences: t.differences.length };
      parts.unshift(textLinesMarkdown(t, 100));
    } else if (spec.textLines?.length) parts.unshift('### Text\n\n- Not compared: the lines of text could not be measured on the copy.');
    else if (spec.missed?.includes('textLines')) parts.unshift('### Text\n\n- Not compared: the lines of text could not be measured on the original.');
    const origPlain = join(ref, `${base}.plain.png`);
    if (images && best.c.plainFile && existsSync(origPlain) && existsSync(best.c.plainFile)) {
      const a = images.load(origPlain), b = images.load(best.c.plainFile);
      if (a && b) {
        const px = comparePixels(a, b);
        page.pixels = { percent: px.percent, score: px.score, bands: px.bands.slice(0, 20) };
        const crops: Array<{ band: PixelBand; file: string }> = [];
        mkdirSync(join(projectDir, 'check', 'differences'), { recursive: true });
        for (const band of px.bands.slice(0, 8)) {
          const rel = `check/differences/${base}-y${band.y0}.png`;
          if (images.sideBySide(origPlain, best.c.plainFile, band, join(projectDir, rel))) crops.push({ band, file: rel });
        }
        parts.splice(1, 0, pixelsMarkdown(px, crops));
      }
    }
    if (images && !page.pixels && (existsSync(origPlain) || best.c.plainFile)) parts.push(`### Pixels\n\n- Not compared: there is no usable picture without images of ${existsSync(origPlain) ? 'the copy' : 'the original'}.`);
    // Rows that move by themselves: the copy's nearest row must move the same way.
    const om = spec.movingRows ?? [], cm = best.c.spec.movingRows ?? [], unknown = [spec.missed?.includes('movingRows') ? 'the original' : '', best.c.spec.missed?.includes('movingRows') ? 'the copy' : ''].filter(Boolean);
    if (unknown.length) parts.push(`### Movement (rows that move by themselves)\n\n- Not compared: it could not be measured on ${unknown.join(' and ')}.`);
    else if (om.length || cm.length) {
      const faults: string[] = [];
      for (const o of om) {
        const c = cm.slice().sort((p, q) => Math.abs(p.y - o.y) - Math.abs(q.y - o.y))[0];
        if (!c || Math.abs(c.y - o.y) > 300) { faults.push(`- The original's ${movingRowText(o)}. The copy has no row there that moves by itself.`); continue; }
        const diffs: string[] = [];
        if (c.mechanism !== o.mechanism) diffs.push(o.mechanism === 'scrolls' ? 'it must scroll itself (change its scroll position), not slide an inner strip' : 'it must slide its inner strip, not scroll');
        const near = (xs: number[], v: number) => xs.some((x) => Math.abs(x - v) <= 6);
        if (o.restPositions?.length && c.restPositions?.length) {
          if (o.restPositions.length !== c.restPositions.length || o.restPositions.some((v) => !near(c.restPositions!, v)) || (c.stops ?? []).some((v) => !near(o.restPositions!, v)))
            diffs.push(`it must rest with the first card moved left by ${o.restPositions.map((s) => `${s}px`).join(', ')} (now ${c.restPositions.map((s) => `${s}px`).join(', ')}${c.stops?.length ? `; seen resting at ${c.stops.map((s) => `${s}px`).join(', ')}` : ''})`);
        } else if (Math.abs(c.stepPx - o.stepPx) > 4) diffs.push(`each move must go ${o.stepPx}px (now ${c.stepPx}px)`);
        if (o.everyMs && Math.abs(c.everyMs - o.everyMs) > 150) diffs.push(`it must move every ${o.everyMs}ms (now ${c.everyMs}ms)`);
        if (Math.abs(c.stepMs - o.stepMs) > 200) diffs.push(`each move must take about ${o.stepMs}ms (now ${c.stepMs}ms)`);
        if (c.backToStart !== o.backToStart) diffs.push(o.backToStart ? 'it must return to the start after the last move' : 'it must not jump back to the start');
        if (c.direction !== o.direction) diffs.push(`its content must move ${o.direction}`);
        if (diffs.length) faults.push(`- The row at x ${o.x}, y ${o.y}: ${diffs.join('; ')}. (Original: ${movingRowText(o)}.)`);
      }
      for (const c of cm) if (!om.some((o) => Math.abs(c.y - o.y) <= 300)) faults.push(`- The copy's ${movingRowText(c)}; the original has no such moving row.`);
      if (faults.length) parts.push(['### Movement (rows that move by themselves)', '', ...faults].join('\n'));
      page.movement = { faults: faults.length };
    }
    const moveFaults = page.movement?.faults ?? 0;
    page.match = Math.max(0, Math.round((Math.min(cmp.closeness, page.text?.score ?? 100, page.pixels?.score ?? 100) - 2 * moveFaults) * 10) / 10);
    md.push(`Result for this page: ${page.match}% (the lowest of: boxes ${cmp.closeness}%${page.text ? `, text lines ${page.text.score}%` : ''}${page.pixels ? `, pixels ${page.pixels.score}` : ''}${moveFaults ? `; minus 2 points for each of ${moveFaults} moving row(s) that do not move like the original's` : ''}).`, '', ...parts.flatMap((p) => [p, '']));
    pages.push(page);
  }
  const average = pages.length ? Math.round((pages.reduce((s, p) => s + p.match, 0) / pages.length) * 10) / 10 : 0;
  return { average, pages, markdown: md.join('\n') };
}

/** Reads the builder's FEATURES.md table: one row per feature with Built / Stand-in / Not built. */
export function parseFeatures(md: string): FeatureRow[] {
  const rows: FeatureRow[] = [];
  let header: string[] | null = null;
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('|')) { header = null; continue; }
    const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    if (!header) { header = cells.map((c) => c.toLowerCase()); continue; }
    const statusCol = header.findIndex((h) => /status|state|built/.test(h));
    const featureCol = header.findIndex((h) => /feature|screen|area|item|name/.test(h));
    const whereCol = header.findIndex((h) => /where|file|code|location/.test(h));
    const st = cells[statusCol >= 0 ? statusCol : 1] ?? '';
    const s = st.toLowerCase().replace(/\*|_|`/g, '');
    const status: FeatureRow['status'] = /not built|missing|no\b|skipped/.test(s) ? 'not built' : /stand-in|stand in|stub|mock|placeholder|partial/.test(s) ? 'stand-in' : /built|done|yes|✅|complete/.test(s) ? 'built' : 'other';
    rows.push({ feature: (cells[featureCol >= 0 ? featureCol : 0] ?? '').replace(/\*\*/g, ''), status, statusText: st, where: whereCol >= 0 ? cells[whereCol] ?? '' : '' });
  }
  return rows;
}

function run(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<StepResult> {
  const t0 = Date.now();
  return new Promise((done) => {
    const p = spawn(cmd, args, { cwd, shell: false, env: { ...process.env, CI: '1', npm_config_audit: 'false', npm_config_fund: 'false' } });
    let out = '';
    const keep = (d: Buffer) => { out = (out + d.toString()).slice(-6000); };
    p.stdout.on('data', keep);
    p.stderr.on('data', keep);
    const timer = setTimeout(() => { out += `\nStopped after ${Math.round(timeoutMs / 1000)} s.`; p.kill('SIGTERM'); }, timeoutMs);
    p.on('error', (e) => { clearTimeout(timer); done({ ok: false, command: [cmd, ...args].join(' '), code: null, seconds: (Date.now() - t0) / 1000, tail: e.message }); });
    p.on('close', (code) => { clearTimeout(timer); done({ ok: code === 0, command: [cmd, ...args].join(' '), code, seconds: Math.round((Date.now() - t0) / 100) / 10, tail: out.split('\n').slice(-25).join('\n') }); });
  });
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain' };

/** Serves a built web app on 127.0.0.1 only, with single-page-app fallback to index.html. */
export function serveStatic(root: string): Promise<{ server: Server; url: string }> {
  const base = resolve(root);
  const server = createServer((req, res) => {
    let rel = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = normalize(join(base, rel));
    if (file !== base && !file.startsWith(base + sep)) { res.writeHead(403).end(); return; }
    if (!existsSync(file) || !statSync(file).isFile()) file = join(base, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      ok({ server, url: `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}/` });
    });
  });
}

export function findAppDir(projectDir: string): string {
  for (const d of [join(projectDir, 'app'), projectDir]) if (existsSync(join(d, 'package.json'))) return d;
  return projectDir;
}

export async function checkBuild(
  projectDir: string,
  opts: { npm?: string; capture?: (url: string, outRoot: string) => Promise<CheckResult['capture']>; onProgress?: (s: string) => void; images?: ImageTools } = {},
): Promise<CheckResult> {
  const say = opts.onProgress ?? (() => {});
  const npm = opts.npm ?? 'npm';
  const appDir = findAppDir(projectDir);
  const problems: string[] = [];
  const featuresFile = join(projectDir, 'FEATURES.md');
  const features = existsSync(featuresFile) ? parseFeatures(readFileSync(featuresFile, 'utf8')) : [];
  if (!existsSync(featuresFile)) problems.push('There is no FEATURES.md, so the builder did not report what it built.');
  const featureCounts = { built: 0, 'stand-in': 0, 'not built': 0, other: 0 } as CheckResult['featureCounts'];
  for (const f of features) featureCounts[f.status]++;
  const result: CheckResult = { projectDir, appDir, checkedAt: new Date().toISOString(), features, featureCounts, problems };

  if (!existsSync(join(appDir, 'package.json'))) {
    problems.push('No package.json was found, so there is nothing to build.');
  } else {
    if (!existsSync(join(appDir, 'node_modules'))) {
      say('Installing packages (npm install)');
      result.install = await run(npm, ['install', '--no-audit', '--no-fund'], appDir, 10 * 60_000);
      if (!result.install.ok) problems.push('npm install failed.');
    }
    if (!result.install || result.install.ok) {
      say('Building (npm run build)');
      result.build = await run(npm, ['run', 'build'], appDir, 5 * 60_000);
      if (!result.build.ok) problems.push('npm run build failed.');
    }
    const out = ['dist', 'build', 'out'].map((d) => join(appDir, d)).find((d) => existsSync(join(d, 'index.html')));
    if (result.build?.ok && !out) problems.push('The build finished but no index.html was found in dist/, build/ or out/.');
    result.outputDir = out;
    if (out && result.build?.ok && opts.capture) {
      say('Opening the built app and taking screenshots');
      const { server, url } = await serveStatic(out);
      try {
        result.capture = await opts.capture(url, join(projectDir, 'check'));
        if (result.capture) {
          say('Comparing the layout with the original');
          const lay = compareWithOriginal(projectDir, result.capture, opts.images);
          if (lay) { result.layout = { average: lay.average, pages: lay.pages }; writeFileSync(join(projectDir, 'LAYOUT-DIFF.md'), lay.markdown); }
        }
      }
      catch (e) { problems.push(`Screenshots failed: ${e instanceof Error ? e.message : String(e)}`); }
      finally { server.close(); }
    }
  }
  const forDisk = result.capture ? { ...result, capture: { ...result.capture, pages: withoutPictures(result.capture.pages) } } : result;
  writeFileSync(join(projectDir, 'CHECK.json'), JSON.stringify(forDisk, null, 2));
  return result;
}
