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
import { expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ nativeImage: {}, session: {}, BrowserWindow: class {} }));
import { extractScript } from './website';

/** A page that shows no words and has a script written into it. */
const page = () => {
  const script = { src: '', text: 'const inside = "/secret-route"' }, body = { innerText: '', textContent: script.text, scrollHeight: 10 };
  const hidden = { tagName: 'H1', innerText: '', textContent: script.text, getAttribute: () => null }; // a heading, a link and a button that don't show, with the script in them
  const document = { title: 'Shop', scripts: [script], images: [], forms: [], links: [], body, documentElement: { scrollHeight: 10, getAttribute: () => null }, querySelector: () => null, querySelectorAll: () => [hidden] };
  return { document, location: { href: 'https://example.test/' }, getComputedStyle: () => ({ getPropertyValue: () => '' }) };
};
const read = (clean: boolean) => { const p = page(); return new Function(...Object.keys(p), `return ${extractScript(clean)}`)(...Object.values(p)) as Record<string, unknown>; };

it('asks a page for no script text in Clean room, also not by way of a page without words', () => {
  expect(read(false)).toMatchObject({ inlineScripts: 1, inlineScriptText: 'const inside = "/secret-route"' });
  const clean = read(true); expect(clean).toMatchObject({ title: 'Shop', text: '' }); expect(JSON.stringify(clean)).not.toContain('secret-route');
  for (const k of ['inlineScripts', 'inlineScriptBytes', 'inlineScriptText']) expect(clean).not.toHaveProperty(k);
});
