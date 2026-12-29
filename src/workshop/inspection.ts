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
import { gaps, type WebsiteCapture } from '../core/website';
import { tr } from '../locales/ui';
import { stuffOfName, type HoloData, type HoloPart } from './model';

/** What an inspection is doing right now, told by the inspection itself. The 3D room shows this and nothing else. */
export type Activity = {
  state: 'working' | 'ready' | 'failed';
  label: string;
  path?: string;
  /** Why it stopped, in the inspection's own words. */
  reason?: string;
  capture?: WebsiteCapture;
  frame?: { view: 'desktop' | 'tablet' | 'phone'; data: string };
  /** What this inspection found out about a part, by the part's id. */
  details?: Record<string, string>;
};

/** Puts numbers and names into a translated sentence: fill(tr("{n} files"), { n: 3 }). */
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => (Object.hasOwn(values, key) ? (typeof values[key] === 'number' ? values[key].toLocaleString() : String(values[key])) : all));

/** Where a website scan is. The page that is being worked on is counted as it stands: "page 1 of 3" does not say that one is done. */
export function scanLabel(step: string, s: { stage: string; page?: string; done: number; total: number }): string {
  if (!s.page) return step; // what comes before the first page and after the last one belongs to none
  const n = /^Page (done|failed)$/.test(s.stage) ? s.done : s.done + 1;
  return `${step} · ${fill(tr("page {n} of {total}"), { n, total: Math.max(n, s.total) })}`;
}
/** How a website scan ended. One in which no page worked has nothing to report, whatever else it wrote down; what is missing in one that has is said. */
export function captureResult(c: WebsiteCapture): Pick<Activity, 'state' | 'label' | 'reason' | 'capture'> {
  const lost = c.pages.filter((p) => p.error), n = c.pages.length - lost.length, partial = gaps(c).length;
  if (!n) return { state: 'failed', label: tr("No page could be inspected"), reason: lost[0]?.error, capture: c };
  return { state: 'ready', capture: c, label: [tr("Report ready"), `${n} ${n === 1 ? tr("page") : tr("pages")}`, ...(lost.length ? [fill(tr("{n} could not be inspected"), { n: lost.length })] : []), ...(partial ? [fill(tr("partial results: {n}"), { n: partial })] : [])].join(' · ') };
}

/** What a file of this name is for, in general. What was found in it is said separately (Activity.details). */
export function explainLayer(name: string, web = false): string {
  const file = name.split('/').pop() ?? '';
  const dex = /^classes(\d*)\.dex$/i.exec(file);
  if (dex) return fill(tr("Android runs the instructions in DEX files, and an app can split its code over several of them. This is code file number {n}. The number is its place in the set, not what it does."), { n: dex[1] || '1' });
  if (/\.har$/i.test(file)) return tr("A HAR file (HTTP Archive) is the record of what the browser asked for and what it got back, with times and sometimes the content. It can hold private things such as cookies, so look through it before you share it.");
  if (/\.dex$/i.test(file)) return tr("A DEX file holds an app’s compiled instructions for Android.");
  if (file === 'AndroidManifest.xml') return tr("The app’s declaration to Android: its parts, the permissions it asks for and what it needs. Asking for a permission does not mean it was given.");
  if (file === 'resources.arsc') return tr("This table links Android’s resource numbers to the texts, pictures and values behind them, for each language and screen size.");
  if (name === 'assets/') return tr("Files the app opens by name. Games often keep their pictures, sound and data here.");
  if (name === 'res/') return tr("Android’s own place for an app’s screens, pictures and icons.");
  if (name === 'lib/') return tr("Compiled libraries, usually one set for each kind of processor.");
  if (name === 'META-INF/') return tr("Information about the package, which can include its signature. That it is there does not prove who made the app.");
  if (name.endsWith('/')) return tr("A folder. This layer stands for everything under this path.");
  if (/\.properties$/i.test(file)) return tr("A settings file with names and values. Libraries often note their version here.");
  if (/\.so$/i.test(file)) return tr("A library with compiled instructions for one kind of processor.");
  if (/\.(ogg|mp3|wav|flac|m4a)$/i.test(file)) return tr("A sound file: a voice, an effect or music. The name alone does not say what you will hear.");
  if (/\.(woff2?|otf|ttf)$/i.test(file)) return tr("A font file: the shapes of letters, numbers and signs.");
  if (/\.(html?|xhtml)$/i.test(file)) return tr("HTML describes what is on a page and how it is built: headings, links, forms.");
  if (/\.xml$/i.test(file)) return tr("XML keeps data, settings or layouts in named tags.");
  if (/\.(pak|pck|bundle)$/i.test(file)) return tr("Games often pack things that load together into a file like this. The name does not say what is inside.");
  if (/\.[cm]?js$/i.test(file)) return tr("JavaScript: instructions that make a page react.");
  if (/\.css$/i.test(file)) return tr("A style sheet: how a page should look.");
  if (/\.map$/i.test(file)) return tr("A source map links a packed script to the files it was made from.");
  if (/\.json$/i.test(file)) return tr("JSON keeps information as names and values, often in lists.");
  if (/\.(png|webp|jpe?g|gif|avif)$/i.test(file)) return web ? tr("A picture. A website capture holds screenshots as well as pictures from the page.") : tr("A picture.");
  return web ? tr("This path was seen during the website inspection. A web address does not show how the server keeps its files.")
    : tr("An item in the file’s layout. Its name alone does not say what it does.");
}

/** The same for one item of a website capture: a page, a saved file or an address the browser asked for. */
export function explainWebItem(id: string, name: string): string {
  if (id.startsWith('page:')) return tr("A page File Lens found on this site. Its address need not be a file on the server.");
  if (id.startsWith('request:')) return `${tr("The browser asked for this address during the capture. That does not mean the answer was saved.")} ${explainLayer(name, true)}`;
  return explainLayer(name, true);
}

/** Everything a website capture really has: its pages, the files it saved and the addresses the browser asked for. */
export function webLayout(capture: WebsiteCapture | null, pages: string[]): HoloData | null {
  const entries = new Map<string, HoloPart>();
  const put = (kind: 'page' | 'file' | 'request', name: string) => { const id = `${kind}:${name}`; entries.set(id, { id, name, unit: 'items', size: 1, stuff: stuffOfName(name) }); };
  const folder = capture?.folder.replaceAll('\\', '/');
  const file = (path?: string) => {
    if (!path) return;
    let name = path.replaceAll('\\', '/');
    if (folder && name.startsWith(`${folder}/`)) name = name.slice(folder.length + 1);
    else if (/^(?:[a-z]:)?\//i.test(name)) name = name.split('/').pop() || name;
    put('file', name);
  };
  file(capture?.network?.file);
  for (const url of pages) { const name = address(url); if (name) put('page', name); }
  for (const script of capture?.scripts ?? []) { file(script.file); file(script.mapFile); }
  for (const font of capture?.fonts ?? []) file(font.file);
  for (const page of capture?.pages ?? []) for (const shot of page.screenshots) for (const f of [shot.file, shot.layoutFile, shot.plainFile, ...(shot.parts ?? [])]) file(f);
  for (const page of capture?.pages ?? []) file(page.tablet?.file);
  for (const request of capture?.requests ?? []) {
    const name = /^https?:/i.test(request.url) ? address(request.url) : '';
    if (name && !entries.has(`page:${name}`)) put('request', name);
  }
  return entries.size ? { kind: 'parts', web: true, parts: [...entries.values()] } : null;
}

/** An address without what may be private in it: no name, password, query or fragment. */
export function address(raw: string): string {
  try { const u = new URL(raw); return u.host + u.pathname; } catch { return ''; }
}
