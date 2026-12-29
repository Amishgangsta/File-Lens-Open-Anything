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
import { describe, it, expect } from 'vitest';
import { buildWebsiteBrief, briefToMarkdown, describeForm } from './brief';
import type { CapturedPage, WebsiteCapture } from './website';

const page = (over: Partial<CapturedPage>): CapturedPage => ({
  url: 'https://shop.example/', requestedUrl: 'https://shop.example/', depth: 0, status: 200, title: 'Example Shop', headings: [], navLinks: [], links: [], forms: [], buttons: [],
  images: 0, imagesWithoutAlt: 0, text: '', colours: {}, fonts: {}, inlineScripts: 0, inlineScriptBytes: 0, headers: {}, screenshots: [], ...over,
});

describe('describeForm', () => {
  const f = (inputs: Array<[string, string, string?]>) => ({ action: '/x', method: 'post', inputs: inputs.map(([type, name, autocomplete]) => ({ type, name, autocomplete })) });
  it('recognises common forms from their fields', () => {
    expect(describeForm(f([['email', 'email'], ['password', 'pw']]))).toBe('Sign-in form');
    expect(describeForm(f([['email', 'email'], ['password', 'pw', 'new-password'], ['password', 'pw2']]))).toBe('Sign-up form');
    expect(describeForm(f([['text', 'q']]))).toBe('Search');
    expect(describeForm(f([['email', 'newsletter_email'], ['hidden', 'token']]))).toBe('Email sign-up (newsletter)');
    expect(describeForm(f([['text', 'name'], ['textarea', 'message']]))).toBe('Contact or message form');
    expect(describeForm(f([['text', 'a'], ['number', 'b']]))).toBe('Form with 2 field(s)');
  });
});

describe('buildWebsiteBrief', () => {
  const capture: WebsiteCapture = {
    startUrl: 'https://shop.example/', startedAt: '2026-12-01T00:00:00Z', finishedAt: '2026-12-01T00:01:00Z', options: { maxPages: 8, maxDepth: 2 },
    pages: [
      page({ headings: [{ level: 1, text: 'Welcome' }, { level: 2, text: 'Deals' }], navLinks: [{ text: 'Cart', href: 'https://shop.example/cart' }], buttons: ['Add to cart'],
        forms: [{ action: 'https://shop.example/search', method: 'get', inputs: [{ type: 'search', name: 'q' }] }], colours: { background: 'rgb(255, 255, 255)' },
        text: 'Welcome to the shop', screenshots: [{ view: 'desktop', width: 1366, height: 900, file: '/captures/p1-desktop.png' }, { view: 'phone', width: 390, height: 844, file: '/captures/p1-phone.png' }] }),
      page({ url: 'https://shop.example/cart', title: 'Cart', navLinks: [{ text: 'Cart', href: 'https://shop.example/cart' }] }),
      page({ url: 'https://shop.example/broken', title: 'x', error: 'timeout' }),
    ],
    requests: [
      { url: 'https://shop.example/app.js', method: 'GET', type: 'Script', pageUrl: 'https://shop.example/' },
      { url: 'https://www.googletagmanager.com/gtm.js', method: 'GET', type: 'Script', pageUrl: 'https://shop.example/' },
      { url: 'https://fonts.gstatic.com/a.woff2', method: 'GET', type: 'Font', pageUrl: 'https://shop.example/' },
    ],
    scripts: [], cookies: [], folder: '/captures', notVisited: ['https://shop.example/about'],
  };

  it('lists pages, navigation, form features, style, outside services and reference pictures', () => {
    const b = buildWebsiteBrief(capture);
    const sec = (id: string) => b.sections.find((s) => s.id === id)!;
    expect(b.kind).toBe('website');
    expect(sec('pages').items.map((i) => i.label)).toEqual(['Example Shop', 'Cart']);
    expect(sec('pages').items[0].detail).toContain('# Welcome');
    expect(sec('navigation').items).toEqual([{ label: 'Cart', detail: 'goes to /cart', source: 'navigation on page 1' }]);
    expect(sec('features').items[0].label).toBe('Search');
    expect(sec('style').items[0]).toMatchObject({ label: 'Colour: background', detail: 'rgb(255, 255, 255)' });
    const services = sec('services').items;
    expect(services.find((s) => s.label === 'www.googletagmanager.com')?.detail).toMatch(/leave out/);
    expect(services.some((s) => s.label === 'shop.example')).toBe(false);
    expect(b.references.map((r) => r.name)).toEqual(['page-1-desktop.png', 'page-1-phone.png']);
    expect(b.unknowns.join(' ')).toContain('/about');
    const md = briefToMarkdown(b);
    expect(md).toContain('`reference/page-1-desktop.png`');
    expect(md).toContain('## Rules for the builder');
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { inspectPe, programFindings } from './pe';
import { inspectElf, elfFindings } from './elf';
import { buildWindowsProgramBrief, buildLinuxProgramBrief } from './brief';

const SEVENZIP = `${homedir()}/filelens-samples/windows/unpacked/7zip/7zFM.exe`;
describe.skipIf(!existsSync(SEVENZIP))('Windows program brief (7-Zip File Manager)', () => {
  it('lists commands with shortcuts, dialogs with controls, text and abilities', () => {
    const r = inspectPe(new Uint8Array(readFileSync(SEVENZIP)));
    const b = buildWindowsProgramBrief(r, programFindings(r), '7zFM.exe');
    const sec = (id: string) => b.sections.find((s) => s.id === id)!;
    expect(b.kind).toBe('Windows program');
    expect(sec('menus').items).toContainEqual({ label: 'File > Open Inside', detail: 'shortcut Ctrl+PgDn', source: 'menu 71' });
    expect(sec('windows').items.find((i) => i.label === '7-Zip: Browse')?.detail).toMatch(/button: .*OK/);
    expect(sec('text').items.some((i) => i.label === 'Are you sure you want to cancel?')).toBe(true);
    expect(sec('does').items.map((i) => i.label)).toContain('a desktop window interface');
    expect(briefToMarkdown(b)).toContain('## Menus and commands');
  });
});

describe.skipIf(!existsSync('/usr/bin/ls'))('Linux program brief', () => {
  it('describes ls from its libraries and findings', () => {
    const r = inspectElf(new Uint8Array(readFileSync('/usr/bin/ls')));
    const b = buildLinuxProgramBrief(r, elfFindings(r), 'ls');
    expect(b.kind).toBe('Linux program');
    expect(b.unknowns[0]).toMatch(/--help/);
  });
});
