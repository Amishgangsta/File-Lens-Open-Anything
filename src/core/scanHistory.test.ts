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
import { describe, expect, it } from 'vitest';
import { pageKey, scanHistory } from './scanHistory';

describe('scan history', () => {
  const a = { startUrl: 'https://s.test/', notVisited: ['https://s.test/later'], pages: [
    { url: 'https://s.test/', links: [{ href: '/one' }, { href: '/two' }, { href: 'https://other.test/x' }, { href: '/logout' }] },
    { url: 'https://s.test/one', navLinks: [{ href: '/three#top' }] },
    { url: 'https://s.test/broken', error: 'Timed out' },
  ] };
  const b = { startUrl: 'https://s.test/two', pages: [{ url: 'https://s.test/two/', links: [{ href: '/one' }, { href: '/four' }] }] };
  const other = { startUrl: 'https://other.test/', pages: [{ url: 'https://other.test/' }] };

  it('lists pages already scanned and the ones still to do, across scans, for one site', () => {
    const h = scanHistory([a, b, other], 's.test');
    expect(h.scans).toBe(2);
    expect(h.done.map(pageKey).sort()).toEqual(['https://s.test', 'https://s.test/one', 'https://s.test/two'].sort());
    expect(h.next.map(pageKey).sort()).toEqual(['https://s.test/broken', 'https://s.test/four', 'https://s.test/later', 'https://s.test/three'].sort());
  });

  it('does not count a scan made in Clean room once Deep is on', () => {
    const outside = { ...a, clean: true }, inside = { ...b, clean: false };
    expect(scanHistory([outside, inside], 's.test', true).scans).toBe(2);
    const deep = scanHistory([outside, inside], 's.test', false); expect(deep.scans).toBe(1); expect(deep.done.map(pageKey)).toEqual(['https://s.test/two']); expect(deep.next.map(pageKey)).toContain('https://s.test/one');
    // Captures from before 0.3.2 don't say; what is in them tells.
    expect(scanHistory([{ ...a, scripts: [{}] }, b], 's.test', false).scans).toBe(1);
  });

  it('treats a trailing slash and #section as the same page', () => {
    expect(pageKey('https://s.test/a/#x')).toBe(pageKey('https://s.test/a'));
    expect(pageKey('https://s.test/#/route')).not.toBe(pageKey('https://s.test/'));
  });
});
