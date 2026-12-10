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
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { listenerSummary, usedBytes, usedCss, WATCH_SCRIPT } from './webRuntime';

/** A tiny page world: Node's own EventTarget, a Navigator without modelContext, two elements. */
function world() {
  class Navigator {} class El extends EventTarget { nodeType = 1; constructor(public tagName: string, public id = '', public className = '', public textContent = '') { super(); } getAttribute() { return null; } }
  const g = Object.assign(new EventTarget(), { EventTarget, Navigator, navigator: new Navigator(), Object, String, Array, document: new EventTarget() }) as unknown as Record<string, unknown>;
  g.window = g; return { g, El };
}

describe('the page recorder (WATCH_SCRIPT)', () => {
  it('counts listeners by type and place, records WebMCP tools and never calls them', () => {
    const { g, El } = world(); runInNewContext(WATCH_SCRIPT, g);
    let called = 0; const btn = new El('BUTTON', 'buy', 'btn primary', ' Buy now ');
    runInNewContext(`
      btn.addEventListener('click', () => {}); btn.addEventListener('click', () => {}, { passive: true });
      window.addEventListener('scroll', () => {}, true); document.addEventListener('keydown', () => {});
      navigator.modelContext.registerTool({ name: 'add_to_cart', description: 'Add an item', inputSchema: { type: 'object', properties: { sku: {}, qty: {} }, required: ['sku'] }, annotations: { readOnlyHint: false }, execute: () => { hit(); } });
      navigator.modelContext.provideContext({ tools: [{ name: 'search', description: 'Find items', execute: () => { hit(); } }] });
    `, Object.assign(g, { btn, hit: () => called++ }));
    const w = (g.window as { __filelensWatch: { listeners: Record<string, unknown>; tools: unknown[]; toolsFrom: string } }).__filelensWatch;
    expect(Object.values(w.listeners)).toEqual([
      { type: 'click', target: 'button#buy.btn.primary', count: 2, passive: true, capture: false },
      { type: 'scroll', target: 'window', count: 1, passive: false, capture: true },
      { type: 'keydown', target: 'document', count: 1, passive: false, capture: false }]);
    expect(w.tools).toEqual([{ name: 'add_to_cart', description: 'Add an item', inputs: ['sku', 'qty'], required: ['sku'], readOnly: false, how: 'registerTool' }, { name: 'search', description: 'Find items', inputs: [], required: [], readOnly: false, how: 'provideContext' }]);
    expect(w.toolsFrom).toBe('File Lens recorder'); expect(called).toBe(0);
    expect(listenerSummary(Object.values(w.listeners) as never)[0]).toEqual({ type: 'click', count: 2, targets: ['button#buy.btn.primary'] });
  });
  it('wraps a browser\'s own modelContext instead of replacing it', () => {
    const { g } = world(); const seen: string[] = []; (g.navigator as Record<string, unknown>).modelContext = { registerTool: (t: { name: string }) => seen.push(t.name) };
    runInNewContext(WATCH_SCRIPT, g); runInNewContext(`navigator.modelContext.registerTool({ name: 'x' })`, g);
    expect(seen).toEqual(['x']); expect((g.window as { __filelensWatch: { toolsFrom: string; tools: { name: string }[] } }).__filelensWatch).toMatchObject({ toolsFrom: 'browser', tools: [{ name: 'x' }] });
  });
});

describe('coverage arithmetic', () => {
  it('counts used bytes like Chrome: nested ranges with count 0 are unused', () => {
    // script of 100 bytes: top level 0-100 ran; function 10-50 never ran, but 20-30 inside it is a nested block (count 0 too); function 60-90 ran, its block 70-80 did not
    expect(usedBytes([{ ranges: [{ startOffset: 0, endOffset: 100, count: 1 }] }, { ranges: [{ startOffset: 10, endOffset: 50, count: 0 }] }, { ranges: [{ startOffset: 60, endOffset: 90, count: 3 }, { startOffset: 70, endOffset: 80, count: 0 }] }], 100)).toBe(100 - 40 - 10);
    expect([...usedCss([{ styleSheetId: 'a', startOffset: 0, endOffset: 20, used: true }, { styleSheetId: 'a', startOffset: 20, endOffset: 50, used: false }, { styleSheetId: 'b', startOffset: 0, endOffset: 5, used: true }])]).toEqual([['a', 20], ['b', 5]]);
  });
});
