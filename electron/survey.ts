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
 * Runs a website survey (see src/core/survey.ts) in a private, throw-away browser session:
 * level 1 reads robots.txt, the sitemaps and the home page's links; level 2 opens one example of each kind of page
 * and records what it loads; level 3 reads the scripts those pages loaded for the back end; level 4 opens a second
 * example of each group to check the design is shared, and counts each page's controls. Nothing is pressed or sent.
 */
import { BrowserWindow, session } from 'electron';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { groupPages, linksInHtml, outlineSimilarity, parseSitemap, sitemapsInRobots, surveyMarkdown, type Survey, type SurveyBackend, type SurveyLevel, type SurveyRow } from '../src/core/survey';
import { backendMarkdown, mapBackend, type BackendRequest } from '../src/core/backend';
import { KINDS, whoseRequest } from './requestList';
import { askedByTheSite } from '../src/core/website';

export type SurveyProgress = { stage: string; done: number; total: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_SITEMAPS = 80, MAX_PAGES = 100_000, MAX_ROWS_OPENED = 80;

const OUTLINE_SCRIPT = `(() => {
  const out = []; const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 24; };
  const walk = (el, d) => { for (const c of el.children) { if (!vis(c)) continue; const t = c.tagName.toLowerCase(); if (['script','style','noscript','template'].includes(t)) continue;
    const role = c.getAttribute('role'); out.push(d + ':' + (['header','nav','main','footer','aside','section','article','form','h1','h2','h3','ul','ol','img','video','button'].includes(t) ? t : role || 'div') + ':' + Math.min(9, c.children.length)); if (d < 4) walk(c, d + 1); } };
  walk(document.body, 0);
  const controls = [...document.querySelectorAll('button, [role=button], [role=tab], [role=switch], [role=menuitem], input[type=checkbox], input[type=radio], select, summary, [aria-expanded]')].filter(vis).length;
  return { outline: out.slice(0, 400), controls, title: document.title };
})()`;

export async function runSurvey(url: string, level: SurveyLevel, outRoot: string, onProgress: (p: SurveyProgress) => void, clean = false): Promise<Survey> {
  const start = new URL(url); const startUrl = start.toString();
  const ses = session.fromPartition(`filelens-survey-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const get = async (u: string, ms = 20000): Promise<string | undefined> => {
    try { const r = await Promise.race([ses.fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' } }), sleep(ms).then(() => undefined)]); return r && r.ok ? await r.text() : undefined; } catch { return undefined; }
  };
  const notes: string[] = [];
  try {
    // Level 1: the page list
    onProgress({ stage: 'Reading robots.txt', done: 0, total: 1 });
    const robots = await get(new URL('/robots.txt', start).toString());
    const queue = [...new Set([...(robots ? sitemapsInRobots(robots) : []), new URL('/sitemap.xml', start).toString()])];
    const sitemaps: string[] = []; const pages = new Set<string>();
    while (queue.length && sitemaps.length < MAX_SITEMAPS && pages.size < MAX_PAGES) {
      const sm = queue.shift()!; onProgress({ stage: `Reading the page list: ${sm}`, done: sitemaps.length, total: sitemaps.length + queue.length + 1 });
      const xml = await get(sm); if (!xml || !/<(urlset|sitemapindex)/i.test(xml)) continue;
      sitemaps.push(sm); const p = parseSitemap(xml);
      for (const x of p.pages) pages.add(x); for (const x of p.sitemaps) if (!sitemaps.includes(x) && !queue.includes(x)) queue.push(x);
      await sleep(150);
    }
    if (queue.length) notes.push(`${queue.length} more sitemap file(s) not read (limit ${MAX_SITEMAPS}).`);
    onProgress({ stage: 'Reading the home page links', done: 0, total: 1 });
    const home = await get(startUrl);
    const homeLinks = home ? linksInHtml(home, startUrl) : [];
    for (const l of homeLinks) pages.add(l);
    pages.add(startUrl);
    if (!sitemaps.length) {
      notes.push('The site has no sitemap: pages were found by following links (two levels), so pages reached only by pressing buttons are missing until the full inspection.');
      for (const [i, l] of homeLinks.slice(0, 40).entries()) { onProgress({ stage: `Following links: ${l}`, done: i, total: Math.min(40, homeLinks.length) }); const h = await get(l); if (h) for (const x of linksInHtml(h, l)) pages.add(x); await sleep(150); }
    }
    const g = groupPages([...pages], startUrl);
    const survey: Survey = { startUrl, level, at: new Date().toISOString(), sitemaps, totalPages: g.total, languages: g.languages, rows: g.rows, notes, ...(clean ? { clean } : {}) };
    if (g.rows.some((r) => r.signIn)) notes.push('Rows marked "probably" need signing in; they are not ticked. The full inspection sees them only after you sign in.');

    // Level 2 and up: open an example of each kind of page
    if (level >= 2) {
      const allRequests: BackendRequest[] = []; const scriptUrls = new Set<string>();
      const win = new BrowserWindow({ show: false, width: 1366, height: 900, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true, backgroundThrottling: false, disableDialogs: true } }); // a box the page puts up would wait for ever for its answer
      win.webContents.setAudioMuted(true);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      let current = ''; let pageReqs: Array<BackendRequest & { bytes: number }> = [];
      const pageId = win.webContents.id;
      ses.webRequest.onCompleted((d) => {
        if (win.isDestroyed() || d.webContentsId !== pageId) return; // what File Lens reads for itself is not the site's
        const { otherFrame } = whoseRequest(d, win.webContents.mainFrame.processId);
        const len = Number(Object.entries(d.responseHeaders ?? {}).find(([k]) => k.toLowerCase() === 'content-length')?.[1]?.[0] ?? 0) || 0;
        const type = KINDS[d.resourceType] ?? 'Other';
        const mime = Object.entries(d.responseHeaders ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1]?.[0];
        const r = { url: d.url, method: d.method, type: type === 'Other' && /json/i.test(mime ?? '') ? 'Fetch' : type, status: d.statusCode, mimeType: mime, pageUrl: current, bytes: len, ...(otherFrame ? { otherFrame } : {}) };
        pageReqs.push(r); allRequests.push(r); if (type === 'Script' && !otherFrame) scriptUrls.add(d.url);
      });
      const open = async (u: string) => {
        current = u; pageReqs = [];
        await Promise.race([win.loadURL(u).catch(() => undefined), sleep(30000)]); await sleep(3500);
        // A busy page may never answer: give it 10 seconds.
        try { return await Promise.race([win.webContents.executeJavaScript(OUTLINE_SCRIPT, true) as Promise<{ outline: string[]; controls: number; title: string }>, sleep(10000).then(() => undefined)]); } catch { return undefined; }
      };
      const rows = survey.rows.slice(0, MAX_ROWS_OPENED);
      if (survey.rows.length > MAX_ROWS_OPENED) notes.push(`Only the first ${MAX_ROWS_OPENED} kinds of page were opened.`);
      try {
        for (const [i, row] of rows.entries()) {
          onProgress({ stage: `Opening ${new URL(row.examples[0]).pathname}`, done: i, total: rows.length });
          const o = await open(row.examples[0]);
          const own = askedByTheSite(pageReqs); row.requests = own.length; row.bytes = own.reduce((n, r) => n + r.bytes, 0);
          if (!o) { row.error = 'did not answer in time'; continue; }
          row.title = o.title;
          const m = mapBackend({ startUrl, requests: pageReqs, scripts: [] });
          row.companies = m.services.map((s) => s.name);
          if (level >= 3) row.apiCalls = m.api.length;
          if (level >= 4) {
            row.controls = o.controls;
            if (row.kind === 'group' && row.examples[1]) {
              onProgress({ stage: `Design check: ${new URL(row.examples[1]).pathname}`, done: i, total: rows.length });
              const o2 = await open(row.examples[1]);
              if (o2) row.sameDesign = outlineSimilarity(o.outline, o2.outline) >= 0.6;
              if (row.sameDesign === false) { row.examples = row.all.length <= 6 ? row.all : [...new Set([...row.examples, ...row.all.filter((_, k) => k % Math.ceil(row.all.length / 6) === 0)])].slice(0, 6); }
            }
          }
        }
      } finally { win.destroy(); }
      // Level 3: the back end, from everything the opened pages loaded and their scripts
      if (level >= 3) {
        const scripts: Array<{ file: string; text: string }> = []; let total = 0; let i = 0;
        if (clean) notes.push('Clean room: the scripts were not read; the back end is worked out from the requests alone.');
        for (const s of clean ? [] : scriptUrls) {
          if (total > 120 * 1024 * 1024) break;
          onProgress({ stage: `Reading scripts for the back end`, done: ++i, total: scriptUrls.size });
          const t = await get(s, 15000); if (!t) continue; total += t.length;
          let file = s; try { const x = new URL(s); file = `scripts/${x.hostname}${x.pathname}`; } catch { /* keep the address */ }
          scripts.push({ file, text: t });
        }
        // Once from the requests alone, for Clean room, and once with what the scripts say.
        const short = (from: typeof scripts): SurveyBackend => {
          const m = mapBackend({ startUrl, requests: allRequests, scripts: from });
          return {
            builtWith: m.builtWith.map((b) => b.name), apiCalls: m.api.length, apiGroups: new Set(m.api.map((a) => a.group)).size,
            aiProviders: m.aiProviders.map((p) => p.name), aiModels: m.aiModels.length, payments: m.services.filter((s) => s.kind === 'payments').map((s) => s.name),
            prices: m.prices.map((p) => Object.entries(p.values).filter(([k]) => /monthly|yearly|price|amount/i.test(k) && !/percent/i.test(k)).map(([k, v]) => `${k} ${v}`).join(', ')),
            packs: m.packs.map((p) => `${p.label} ${p.amounts.join('/')}`), markdown: backendMarkdown(m),
          };
        };
        survey.backendOutside = short([]); survey.backend = clean ? survey.backendOutside : short(scripts);
      }
    }
    // Saved, to reopen later and to start a full inspection from
    const folder = join(outRoot, `${start.hostname}-${survey.at.replace(/[:.]/g, '-')}`); mkdirSync(folder, { recursive: true });
    survey.folder = folder;
    writeFileSync(join(folder, 'survey.json'), JSON.stringify(survey, null, 1));
    writeFileSync(join(folder, 'SURVEY.md'), surveyMarkdown(survey));
    onProgress({ stage: 'Done', done: 1, total: 1 });
    return survey;
  } finally {
    await ses.clearStorageData().catch(() => undefined);
  }
}

export function listSurveys(root: string): Array<{ folder: string; startUrl: string; level: SurveyLevel; at: string; totalPages: number }> {
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((n) => { try { const s = JSON.parse(readFileSync(join(root, n, 'survey.json'), 'utf8')) as Survey; return [{ folder: join(root, n), startUrl: s.startUrl, level: s.level, at: s.at, totalPages: s.totalPages }]; } catch { return []; } }).sort((a, b) => b.at.localeCompare(a.at));
}
export function loadSurvey(folder: string): Survey { return JSON.parse(readFileSync(join(folder, 'survey.json'), 'utf8')) as Survey; }
export type { SurveyRow };
