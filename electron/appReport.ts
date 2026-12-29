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
/** Desktop side of the application report: reads a saved website scan and/or loose files (HAR, HTML, CSS, pictures,
 *  Chrome Recorder JSON, Playwright traces), builds the report and saves REPORT.md and report.json. */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { basename, extname, join } from 'path';
import { nativeImage } from 'electron';
import { appReportMarkdown, buildAppReport, harRequests, readCss, readHtml, readRecorder, stepsFromTrace, type AppInput, type AppReport, type Request, type Shot, type Step } from '../src/core/appReport';
import { openRecording, readPlaywrightTrace } from '../src/core/netrec';
import { askedByTheSite, gaps, type WebsiteCapture } from '../src/core/website';

const PICTURE = /\.(png|jpe?g|webp|gif|bmp)$/i;
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A time written in a screenshot's name ("Screenshot from 2026-12-18 10-04-33.png", "2026-12-18T10_04_33"). */
export function timeFromName(name: string): number | undefined {
  const m = /(20\d\d)[-_.]?(\d\d)[-_.]?(\d\d)[ T_-]+(\d\d)[-_.:h]?(\d\d)[-_.:m]?(\d\d)/.exec(name);
  if (!m) return undefined;
  const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  return Number.isNaN(t) ? undefined : t;
}

function fromCapture(folder: string, into: AppInput) {
  const c = JSON.parse(readFileSync(join(folder, 'capture.json'), 'utf8')) as J;
  if (!into.name) { try { into.name = new URL(String(c.startUrl)).host; } catch { into.name = basename(folder); } }
  for (const r of askedByTheSite((c.requests ?? []) as J[])) into.requests.push({ method: String(r.method ?? 'GET'), url: String(r.url ?? ''), type: r.type ? String(r.type) : undefined, status: Number(r.status) || undefined, page: r.pageUrl ? String(r.pageUrl) : undefined, source: 'scan' });
  const unknown = gaps(c as WebsiteCapture);
  if (unknown.length) (into.notes ??= []).push(`The scan could not measure everything, so what is missing here may still be there: ${unknown.slice(0, 12).join(' | ')}${unknown.length > 12 ? ` | and ${unknown.length - 12} more` : ''}`);
  let n = into.steps.length;
  for (const p of (c.pages ?? []) as J[]) {
    into.pages!.push({ url: String(p.url), title: p.title, headings: (p.headings ?? []).map((h: J) => (typeof h === 'string' ? h : String(h.text ?? ''))).filter(Boolean),
      buttons: p.buttons ?? [], forms: (p.forms ?? []).map((f: J) => ({ action: String(f.action ?? ''), method: String(f.method ?? 'GET').toUpperCase(), fields: (f.inputs ?? []).filter((i: J) => i.type !== 'hidden').map((i: J) => String(i.name || i.type)) })),
      colours: p.colours, fonts: p.fonts, source: 'scan' });
    into.steps.push({ n: ++n, kind: 'navigate', target: String(p.url), url: String(p.url), result: p.status ? `status ${p.status}` : undefined, source: 'scan' });
    for (const i of (p.interactions ?? []) as J[]) into.steps.push({ n: ++n, kind: 'click', target: `${i.label}${i.near ? ` (${i.near})` : ''}${i.kind && i.kind !== 'button' ? ` (${i.kind})` : ''}`, result: i.to ? `went to ${i.to}` : i.result, url: i.to, appeared: i.appeared, disappeared: i.disappeared, stays: true, source: 'scan (File Lens pressed it)' });
    for (const s of (p.screenshots ?? []) as J[]) {
      const file = existsSync(String(s.file)) ? String(s.file) : join(folder, basename(String(s.file)));
      into.shots.push({ name: basename(file), url: String(p.url), view: s.view, width: s.width, height: s.height, file, source: 'scan' });
    }
  }
}

async function fromFile(path: string, into: AppInput) {
  const name = basename(path); const ext = extname(name).toLowerCase();
  if (PICTURE.test(name)) { into.shots.push({ name, file: path, time: timeFromName(name), source: 'files' }); return; }
  if (ext === '.html' || ext === '.htm') {
    const text = readFileSync(path, 'utf8');
    const url = /<!-- saved from url=\(\d+\)(\S+) -->/i.exec(text)?.[1] ?? /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)/i.exec(text)?.[1] ?? /<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)/i.exec(text)?.[1];
    into.html.push({ name, url, facts: readHtml(text) }); return;
  }
  if (ext === '.css') { into.css.push({ name, facts: readCss(readFileSync(path, 'utf8')) }); return; }
  if (ext === '.zip') {
    const zip = await openRecording(readFileSync(path));
    if (!zip.file('trace.trace') && !Object.keys(zip.files).some((f) => f.endsWith('.trace'))) throw new Error(`${name}: not a Playwright trace (no trace.trace inside).`);
    const rec = await readPlaywrightTrace(zip);
    into.notes!.push(...(rec.unread ?? []).map((w) => `${name}: ${w}`));
    for (const e of rec.entries) into.requests.push({ method: e.method, url: e.url, type: e.resourceType, status: e.status, start: e.start, mime: e.resBody?.mime, source: name } satisfies Request);
    into.steps.push(...stepsFromTrace(rec.actions ?? [], name).map((s, i) => ({ ...s, n: into.steps.length + i + 1 })));
    return;
  }
  if (ext === '.har' || ext === '.json') {
    const text = readFileSync(path, 'utf8');
    if (ext === '.har' || /^\s*\{\s*"log"\s*:/.test(text.slice(0, 200))) { const h = harRequests(text, name); into.requests.push(...h.requests); return; }
    const steps: Step[] = readRecorder(text, name);
    into.steps.push(...steps.map((s, i) => ({ ...s, n: into.steps.length + i + 1 })));
    return;
  }
  into.notes!.push(`${name}: not a kind of file the report reads (HAR, HTML, CSS, pictures, Chrome Recorder JSON, Playwright trace .zip).`);
}

/** A small preview of a screenshot for the window (the full picture stays on disk). */
function thumb(file?: string): string | undefined {
  if (!file || !existsSync(file)) return undefined;
  try { const img = nativeImage.createFromPath(file); if (img.isEmpty()) return undefined; const s = img.getSize(); const w = Math.min(420, s.width); const r = img.resize({ width: w, height: Math.min(Math.round(s.height * (w / s.width)), 900), quality: 'good' }); return `data:image/jpeg;base64,${r.toJPEG(70).toString('base64')}`; } catch { return undefined; }
}

export async function makeAppReport(outRoot: string, captureFolder: string | null, files: string[], language: import('../src/locales/language').Language = 'en'): Promise<{ report: AppReport; folder: string; markdown: string; previews: Record<string, string> }> {
  const input: AppInput = { name: '', requests: [], steps: [], shots: [], html: [], css: [], pages: [], notes: [] };
  if (captureFolder) fromCapture(captureFolder, input);
  for (const f of files) {
    if (!existsSync(f) || !statSync(f).isFile()) { input.notes!.push(`${basename(f)}: not found.`); continue; }
    try { await fromFile(f, input); } catch (e) { input.notes!.push(`${basename(f)}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  if (!input.name) { const first = [...input.html.map((h) => h.url), ...input.requests.map((r) => r.url), ...input.steps.map((s) => s.url)].find(Boolean); try { input.name = first ? new URL(first).host : 'application'; } catch { input.name = 'application'; } }
  const report = buildAppReport(input);
  const markdown = appReportMarkdown(report, language);
  const folder = join(outRoot, `${input.name.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '-').slice(0, 60)}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'REPORT.md'), markdown);
  writeFileSync(join(folder, 'report.json'), JSON.stringify({ ...report, sources: { scan: captureFolder, files } }, null, 1));
  const previews: Record<string, string> = {};
  const wanted: Shot[] = [...report.screens.flatMap((s) => s.shots.filter((x) => !x.view || x.view === 'desktop').slice(0, 1)), ...report.timeline.map((t) => t.shot).filter(Boolean) as Shot[]];
  for (const s of wanted.slice(0, 80)) if (s.file && !previews[s.file]) { const t = thumb(s.file); if (t) previews[s.file] = t; }
  return { report, folder, markdown, previews };
}
