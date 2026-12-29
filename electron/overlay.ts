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
 * Overlay of the original over the copy: the original's full-page screenshot is laid on top of the
 * copy's live preview (inside File Lens's preview frame), at the capture width, scrolling with the page.
 * A transparency slider (or "difference" blending) shows where the two differ.
 *
 * It is injected from the main process into the preview frame, so it works for any copy without
 * changes to the copy's code. The picture never catches clicks, so the copy stays usable underneath.
 */
import { readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import type { WebContents, WebFrameMain } from 'electron';

export type OverlayState = { mode: 'off' | 'overlay' | 'difference'; opacity: number; width: number };

export const OVERLAY_ID = '__filelens_original_overlay';

/**
 * Script run inside the copy's page. Returns 'need-picture' when the picture is not there yet
 * (first time, or the page reloaded) and no picture was sent with this call.
 */
export function overlayScript(state: OverlayState, picture?: string): string {
  const s = { mode: state.mode, opacity: Math.max(0, Math.min(100, Math.round(state.opacity))), width: Math.max(100, Math.round(state.width)) };
  return `(() => {
  const id = ${JSON.stringify(OVERLAY_ID)};
  const s = ${JSON.stringify(s)};
  const pic = ${picture ? JSON.stringify(picture) : 'null'};
  let img = document.getElementById(id);
  if (s.mode === 'off') { if (img) img.style.display = 'none'; return 'ok'; }
  if (!img) {
    if (!pic) return 'need-picture';
    img = document.createElement('img');
    img.id = id;
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.src = pic;
    (document.documentElement || document.body).appendChild(img);
  } else if (pic && img.getAttribute('src') !== pic) img.src = pic;
  Object.assign(img.style, {
    position: 'absolute', top: '0px', left: '0px', width: s.width + 'px', height: 'auto', maxWidth: 'none',
    margin: '0', padding: '0', border: '0', zIndex: '2147483647', pointerEvents: 'none', display: 'block',
    opacity: s.mode === 'difference' ? '1' : String(s.opacity / 100),
    mixBlendMode: s.mode === 'difference' ? 'difference' : 'normal',
  });
  return 'ok';
})()`;
}

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/** The original screenshot as a data URL (file paths, file:// URLs and data URLs accepted). */
export function pictureDataUrl(source: string): string {
  if (source.startsWith('data:')) return source;
  const path = source.startsWith('file://') ? decodeURIComponent(new URL(source).pathname) : source;
  const type = MIME[extname(path).toLowerCase()];
  if (!type) throw new Error(`Not a picture File Lens can lay over the copy: ${path}`);
  if (statSync(path).size > 60 * 1024 * 1024) throw new Error('The original screenshot is too large to lay over the copy (over 60 MB).');
  return `data:${type};base64,${readFileSync(path).toString('base64')}`;
}

/** The preview frame inside File Lens's window, found by the preview's address. */
export function findFrame(wc: WebContents, url: string): WebFrameMain | undefined {
  const origin = new URL(url).origin;
  return wc.mainFrame.framesInSubtree.find((f) => f !== wc.mainFrame && f.url.startsWith(origin));
}

const cache = new Map<string, string>();
/** The last overlay asked for in each window, re-applied whenever the copy reloads. */
const last = new WeakMap<WebContents, { previewUrl: string; state: OverlayState; original?: string }>();

function watchReloads(wc: WebContents): void {
  if (last.has(wc)) return;
  wc.on('did-frame-finish-load', (_e, isMainFrame) => {
    const l = last.get(wc);
    if (isMainFrame || !l || l.state.mode === 'off') return;
    void applyOnce(wc, l.previewUrl, l.state, l.original);
  });
}

/** Lays the original over the copy (or updates/hides it), and again each time the copy reloads. */
export async function applyOverlay(wc: WebContents, previewUrl: string, state: OverlayState, original?: string): Promise<{ ok: boolean; error?: string }> {
  watchReloads(wc);
  last.set(wc, { previewUrl, state, original });
  return applyOnce(wc, previewUrl, state, original);
}

/** Sends the picture only when the page lacks it. */
async function applyOnce(wc: WebContents, previewUrl: string, state: OverlayState, original?: string): Promise<{ ok: boolean; error?: string }> {
  const frame = findFrame(wc, previewUrl);
  if (!frame) return { ok: false, error: 'The copy is not showing yet.' };
  try {
    const first = await frame.executeJavaScript(overlayScript(state));
    if (first !== 'need-picture') return { ok: true };
    if (!original) return { ok: false, error: 'No original screenshot to lay over the copy.' };
    let pic = cache.get(original);
    if (!pic) { pic = pictureDataUrl(original); cache.clear(); cache.set(original, pic); }
    await frame.executeJavaScript(overlayScript(state, pic));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
