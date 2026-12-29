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
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OVERLAY_ID, overlayScript, pictureDataUrl, type OverlayState } from './overlay';

type El = { id: string; alt: string; src: string; style: Record<string, string>; attrs: Record<string, string>; setAttribute(k: string, v: string): void; getAttribute(k: string): string | null };

/** A minimal page: just enough of `document` for the overlay script. */
function fakePage() {
  const children: El[] = [];
  const document = {
    getElementById: (id: string) => children.find((c) => c.id === id) ?? null,
    createElement: (): El => {
      const el: El = {
        id: '', alt: '', src: '', style: {}, attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; if (k === 'src') this.src = v; },
        getAttribute(k) { return k === 'src' ? this.src : this.attrs[k] ?? null; },
      };
      return el;
    },
    documentElement: { appendChild: (el: El) => { children.push(el); } },
    body: null,
  };
  const run = (script: string) => new Function('document', `return ${script}`)(document) as string;
  return { children, run };
}

const on: OverlayState = { mode: 'overlay', opacity: 40, width: 1366 };

describe('overlay of the original over the copy', () => {
  it('asks for the picture the first time, then lays it on top at capture width without catching clicks', () => {
    const page = fakePage();
    expect(page.run(overlayScript(on))).toBe('need-picture');
    expect(page.children).toHaveLength(0);
    expect(page.run(overlayScript(on, 'data:image/png;base64,AAAA'))).toBe('ok');
    const img = page.children[0];
    expect(img.id).toBe(OVERLAY_ID);
    expect(img.src).toBe('data:image/png;base64,AAAA');
    expect(img.style).toMatchObject({ position: 'absolute', top: '0px', left: '0px', width: '1366px', pointerEvents: 'none', opacity: '0.4', mixBlendMode: 'normal', display: 'block' });
    expect(img.attrs['aria-hidden']).toBe('true');
  });

  it('updates in place (no picture resent), blends for difference, hides when off', () => {
    const page = fakePage();
    page.run(overlayScript(on, 'data:image/png;base64,AAAA'));
    expect(page.run(overlayScript({ ...on, opacity: 75 }))).toBe('ok');
    expect(page.children).toHaveLength(1);
    expect(page.children[0].style.opacity).toBe('0.75');
    page.run(overlayScript({ ...on, mode: 'difference' }));
    expect(page.children[0].style).toMatchObject({ opacity: '1', mixBlendMode: 'difference' });
    expect(page.run(overlayScript({ ...on, mode: 'off' }))).toBe('ok');
    expect(page.children[0].style.display).toBe('none');
  });

  it('keeps values in range and never needs a picture just to turn off', () => {
    const page = fakePage();
    expect(page.run(overlayScript({ mode: 'off', opacity: 50, width: 1366 }))).toBe('ok');
    page.run(overlayScript({ mode: 'overlay', opacity: 250, width: 5 }, 'data:x'));
    expect(page.children[0].style).toMatchObject({ opacity: '1', width: '100px' });
  });

  it('reads screenshots from files and data URLs, refusing other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-overlay-'));
    writeFileSync(join(dir, 'p.png'), Buffer.from([137, 80, 78, 71]));
    writeFileSync(join(dir, 'notes.txt'), 'x');
    expect(pictureDataUrl(join(dir, 'p.png'))).toBe('data:image/png;base64,iVBORw==');
    expect(pictureDataUrl(`file://${join(dir, 'p.png')}`)).toBe('data:image/png;base64,iVBORw==');
    expect(pictureDataUrl('data:image/png;base64,AA')).toBe('data:image/png;base64,AA');
    expect(() => pictureDataUrl(join(dir, 'notes.txt'))).toThrow(/Not a picture/);
  });
});
