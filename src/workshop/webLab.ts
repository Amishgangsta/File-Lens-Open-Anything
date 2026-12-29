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
/** The website part of the 3D room: one captured page as Layers, as Devices, or the whole capture as Files. Only what was recorded. */
import { useEffect, useMemo, useState } from 'react';
import { askedByTheSite, type CapturedPage, type WebsiteCapture } from '../core/website';
import type { LayoutSpec } from '../core/layoutSpec';
import { tr } from '../locales/ui';
import type { Holo } from './holo';
import { address, fill } from './inspection';
import type { HoloData, HoloPart } from './model';

export const MODES = ['Layers', 'Devices', 'Files'] as const;
export type Mode = (typeof MODES)[number];
/** One picture of a page, taken at the width of a device. */
export type View = { view: 'desktop' | 'tablet' | 'phone'; width: number; height: number; file: string; sha256?: string; dataUrl?: string; layoutFile?: string };
export type WebDisplay = {
  mode: Exclude<Mode, 'Files'> | 'Live';
  shots: View[];
  spec?: LayoutSpec;
  /** What each part is, in words, by its id. */
  notes: Record<string, string>;
  resources: { id: string; name: string; count: number; paths: string[] }[];
  /** What this view lacks, and why. */
  lacks?: string;
};
/** How much of a page each device shows before anyone scrolls. */
export const FIRST_SCREEN = { desktop: 900, tablet: 1180, phone: 844 };

/** The pictures a page really has, widest first. */
export function viewsOf(page: CapturedPage): View[] {
  const all: (View | undefined)[] = [page.screenshots.find((s) => s.view === 'desktop'), page.tablet && { view: 'tablet', ...page.tablet }, page.screenshots.find((s) => s.view === 'phone')];
  return all.filter((v): v is View => !!v?.dataUrl?.startsWith('data:image/png;base64,') && v.width > 0 && v.height > 0);
}

/** Is the picture that is shown the one with this fingerprint? The capture says so as well, but only its bytes are certain. */
export async function isPicture(dataUrl: string | undefined, sha256: string | undefined): Promise<boolean> {
  if (!dataUrl || !sha256) return false;
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('') === sha256;
}
/** The saved measurements, if they are really of this page and this very picture: they name its SHA-256. */
export function measured(raw: unknown, page: CapturedPage, shot: View): LayoutSpec | undefined {
  const s = raw as LayoutSpec | null;
  if (!s || !shot.sha256 || s.screenshot !== shot.sha256 || s.url !== page.url || s.viewport?.width !== shot.width || !Number.isFinite(s.viewport.height) || s.viewport.height <= 0 || !Array.isArray(s.elements) || s.elements.length > 5000) return;
  return s.elements.every((b) => b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w >= 0 && b.h >= 0) ? s : undefined;
}
async function readLayout(page: CapturedPage, shot: View) {
  if (!shot.layoutFile || !shot.file.endsWith('.png') || shot.layoutFile !== shot.file.replace(/\.png$/, '.layout.json')) return;
  const got = await window.electron?.targetReadRange(shot.layoutFile, 0, 8 * 1024 * 1024);
  if (!got || got.size > got.bytes.byteLength) return;
  const spec = measured(JSON.parse(new TextDecoder().decode(got.bytes)), page, shot); return spec && await isPicture(shot.dataUrl, shot.sha256) ? spec : undefined;
}

/** Pictures and videos measured on the page's first screen: the three biggest, from left to right. */
export function pictureTiles(spec: LayoutSpec, width: number, height: number): { x1: number; x2: number; y1: number; y2: number }[] {
  const area = (b: { x1: number; x2: number; y1: number; y2: number }) => (b.x2 - b.x1) * (b.y2 - b.y1);
  return spec.elements.filter((b) => b.kind === 'media').map((b) => ({ x1: Math.max(0, b.x), x2: Math.min(b.x + b.w, width), y1: Math.max(0, b.y), y2: Math.min(b.y + b.h, height) }))
    .filter((b) => b.x2 - b.x1 > 20 && b.y2 - b.y1 > 20).sort((a, b) => area(b) - area(a)).slice(0, 3).sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1);
}

export function project(capture: WebsiteCapture, page: CapturedPage, mode: Exclude<Mode, 'Files'>, spec?: LayoutSpec): HoloData | null {
  const shots = viewsOf(page); if (!shots.length) return null;
  const display: WebDisplay = { mode, shots: mode === 'Devices' ? shots : [shots[0]], spec, notes: {}, resources: [] }; const parts: HoloPart[] = [];
  const add = (id: string, name: string, note: string) => { parts.push({ id, name, stuff: 'data', size: 1, unit: 'items' }); display.notes[id] = note; };
  for (const shot of display.shots) add(shot.view, `${shot.view === 'phone' ? tr("Phone") : shot.view === 'tablet' ? tr("Tablet") : tr("Desktop")} · ${shot.width} px`,
    `${fill(tr("{page} as the browser drew it, {n} pixels wide. This is the top of the page."), { page: address(page.url), n: String(shot.width) })}${mode === 'Layers' && !spec ? ` ${tr("Its layout was not measured, so there are no outlines.")}` : ''}`);
  if (mode === 'Devices') { if (page.tabletError) display.lacks = `${tr("No tablet picture:")} ${page.tabletError}`; return { kind: 'parts', web: true, parts, display }; }
  if (spec) {
    if (pictureTiles(spec, shots[0].width, Math.min(shots[0].height, spec.viewport.height)).length) add('media', tr("Pictures on the page"), tr("The biggest pictures or videos at the top of the page, cut out of the screenshot where they were measured. Text on top of them is in the picture too."));
    add('layout', tr("Measured layout"), `${fill(tr("Each outline is the measured place and size of one element. File Lens measured {n} elements on this page."), { n: spec.elements.length })}${spec.truncated ? ` ${tr("The page has more than that.")}` : ''}`);
  }
  const rows = askedByTheSite(capture.requests).filter((r) => r.pageUrl === page.url || r.pageUrl === page.requestedUrl);
  const groups: [string, string, string, (type: string) => boolean][] = [
    ['Document', 'HTML', tr("The page itself. The same file can be asked for more than once."), (t) => t === 'Document'],
    ['Stylesheet', 'CSS', tr("Style sheets: spacing, colours, letters and how the page fits a phone."), (t) => t === 'Stylesheet'],
    ['Script', 'JavaScript', tr("Scripts make a page react. That one was loaded does not show which parts of it ran."), (t) => t === 'Script'],
    ['Assets', tr("Pictures and fonts"), tr("Pictures, fonts, sound and video of this page."), (t) => ['Image', 'Font', 'Media'].includes(t)],
    ['Network', tr("Recorded requests"), tr("What File Lens recorded the browser asking for on this page, also what failed."), () => true],
  ];
  for (const [id, name, note, mine] of groups) {
    const got = rows.filter((r) => mine(r.type)); if (!got.length) continue;
    display.resources.push({ id, name, count: got.length, paths: [...new Set(got.map((r) => address(r.url)).filter(Boolean))] });
    add(id, `${name} · ${got.length}`, note);
  }
  return { kind: 'parts', web: true, parts, display };
}

const empty = (mode: 'Live' | 'Layers'): HoloData => ({ kind: 'parts', web: true, parts: [], display: { mode, shots: [], notes: {}, resources: [] } });
const live = empty('Live'), reading = empty('Layers');
/** Which view and which page is open. A new capture starts at its first page again. */
export function useWebLab(source?: Holo) {
  const capture = source?.activity?.capture;
  const [choice, choose] = useState<{ capture?: WebsiteCapture; mode: Mode; index: number }>({ mode: 'Layers', index: 0 });
  const { mode, index } = choice.capture === capture ? choice : { mode: 'Layers' as Mode, index: 0 };
  const pages = useMemo(() => capture?.pages.filter((p) => viewsOf(p).length) ?? [], [capture]);
  const page = pages.at(index);
  const [layout, setLayout] = useState<{ page: CapturedPage; spec?: LayoutSpec }>();
  useEffect(() => {
    if (!page) return; let wanted = true;
    void readLayout(page, viewsOf(page)[0]).catch(() => undefined).then((spec) => { if (wanted) setLayout({ page, spec }); });
    return () => { wanted = false; };
  }, [page]);
  const read = layout?.page === page, spec = read ? layout?.spec : undefined, streaming = source?.activity?.state === 'working' && !!source.activity.frame;
  const web = source?.data.kind === 'parts' && source.data.web;
  const data = useMemo(() => {
    if (!web) return undefined; if (streaming) return live; if (!page || !capture || mode === 'Files') return undefined;
    return mode === 'Layers' && !read ? reading : project(capture, page, mode, spec) ?? undefined; // never the last page's outlines on the next one
  }, [web, streaming, capture, page, mode, read, spec]);
  return { data, mode, setMode: (m: Mode) => choose({ capture, mode: m, index }), pages, index, setIndex: (i: number) => choose({ capture, mode, index: i }), page };
}
