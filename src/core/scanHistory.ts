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
 * Scan history for one site: which pages earlier captures (Chrome or Firefox) already scanned, and which pages they
 * found but did not get to, so a new scan can skip the first and start from the second.
 */
import { crawlableLink, madeInCleanRoom } from './website';

export type PastCapture = {
  startUrl: string; clean?: boolean; network?: unknown; scripts?: unknown[]; fonts?: unknown[];
  pages: Array<{ url: string; requestedUrl?: string; error?: string; runtime?: unknown; links?: Array<{ href: string }>; navLinks?: Array<{ href: string }> }>;
  notVisited?: string[];
};

export type ScanHistory = { scans: number; done: string[]; next: string[] };

/** Same page, ignoring a trailing slash and plain #section marks. */
export function pageKey(url: string): string {
  try { const u = new URL(url); if (!/^#!?\//.test(u.hash)) u.hash = ''; return u.toString().replace(/\/$/, ''); } catch { return url; }
}

/** In Deep, a scan made in Clean room doesn't count: nobody looked inside those pages. */
export function scanHistory(captures: PastCapture[], host: string, clean = true): ScanHistory {
  const mine = captures.filter((c) => { try { return new URL(c.startUrl).hostname === host && (clean || !madeInCleanRoom(c)); } catch { return false; } });
  const done = new Map<string, string>();
  for (const c of mine) for (const p of c.pages) if (!p.error) { done.set(pageKey(p.url), p.url); if (p.requestedUrl) done.set(pageKey(p.requestedUrl), p.requestedUrl); }
  const next = new Map<string, string>();
  const add = (href: string, base: string) => { const u = crawlableLink(href, base, host); if (u && !done.has(pageKey(u)) && !next.has(pageKey(u))) next.set(pageKey(u), u); };
  for (const c of mine) {
    for (const u of c.notVisited ?? []) add(u, c.startUrl);
    for (const p of c.pages) for (const l of [...(p.navLinks ?? []), ...(p.links ?? [])]) add(l.href, p.url);
  }
  // Pages that failed before are tried again.
  for (const c of mine) for (const p of c.pages) if (p.error && !done.has(pageKey(p.url))) add(p.url, p.url);
  return { scans: mine.length, done: [...new Set(done.values())], next: [...next.values()] };
}
