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
 * What a page does while it runs, recorded during a website capture: the event listeners it adds, the WebMCP
 * tools it offers AI agents (recorded, never called), and how much of each script and style sheet it used.
 * The recorder is plain text that the capture puts into each page before the page's own scripts.
 */

/** Runs in the page before its scripts. Keeps only names and counts; calls nothing the page registers. */
export const WATCH_SCRIPT = `(() => {
  if (window.__filelensWatch) return;
  const w = { listeners: {}, tools: [], toolsFrom: 'none', notes: [] }; let n = 0;
  Object.defineProperty(window, '__filelensWatch', { value: w, enumerable: false });
  const describe = (t) => { try {
    if (t === window) return 'window'; if (t === document) return 'document';
    if (t && t.nodeType === 1) { const id = t.id ? '#' + t.id : ''; const cl = typeof t.className === 'string' && t.className.trim() ? '.' + t.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''; const lab = (t.getAttribute('aria-label') || t.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30); return t.tagName.toLowerCase() + id + cl + (lab && !id ? ' "' + lab + '"' : ''); }
    return (t && t.constructor && t.constructor.name) || 'object'; } catch (e) { return 'object'; } };
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    try { if (n < 5000) { const k = type + '\\u0000' + describe(this); const e = w.listeners[k] || (w.listeners[k] = { type: String(type), target: describe(this), count: 0, passive: false, capture: false }); e.count++; n++; if (opts && typeof opts === 'object') { e.passive = e.passive || !!opts.passive; e.capture = e.capture || !!opts.capture; } else if (opts === true) e.capture = true; } } catch (e) {}
    return add.call(this, type, fn, opts);
  };
  const keep = (t, how) => { try { if (!t || typeof t !== 'object') return; const s = t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : null;
    w.tools.push({ name: String(t.name || ''), description: t.description ? String(t.description).slice(0, 500) : undefined, inputs: s && s.properties ? Object.keys(s.properties).slice(0, 40) : [], required: s && Array.isArray(s.required) ? s.required.slice(0, 40).map(String) : [], readOnly: !!(t.annotations && t.annotations.readOnlyHint), how }); } catch (e) {} };
  try {
    const real = navigator.modelContext;
    if (real) { w.toolsFrom = 'browser'; const r = real.registerTool && real.registerTool.bind(real), p = real.provideContext && real.provideContext.bind(real);
      if (r) real.registerTool = (t) => { keep(t, 'registerTool'); return r(t); }; if (p) real.provideContext = (c) => { for (const t of (c && c.tools) || []) keep(t, 'provideContext'); return p(c); }; }
    else { w.toolsFrom = 'File Lens recorder';
      Object.defineProperty(Navigator.prototype, 'modelContext', { configurable: true, get() { return rec; } });
      const rec = { registerTool(t) { keep(t, 'registerTool'); return { unregister() {} }; }, unregisterTool() {}, provideContext(c) { for (const t of (c && c.tools) || []) keep(t, 'provideContext'); }, clearContext() {} }; }
  } catch (e) { w.notes.push('WebMCP recorder could not be set: ' + e); }
})()`;

/** Runs after the page settles: the recorded data plus tools declared in HTML (form toolname="..."). */
export const WATCH_READ_SCRIPT = `(() => {
  const w = window.__filelensWatch || { listeners: {}, tools: [], toolsFrom: 'not recorded', notes: ['The recorder did not run in this page.'] };
  const declared = [...document.querySelectorAll('form[toolname]')].slice(0, 50).map((f) => ({ name: f.getAttribute('toolname'), description: f.getAttribute('tooldescription') || undefined, inputs: [...f.elements].filter((e) => e.name).map((e) => e.name).slice(0, 40), required: [...f.elements].filter((e) => e.name && e.required).map((e) => e.name), readOnly: false, how: 'form toolname' }));
  const inline = [...document.querySelectorAll('[onclick],[onchange],[onsubmit],[oninput],[onkeydown],[onload],[onmouseover]')].slice(0, 500).flatMap((el) => [...el.attributes].filter((a) => /^on/.test(a.name)).map((a) => ({ type: a.name.slice(2), target: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''), count: 1, passive: false, capture: false, inline: true })));
  return { listeners: Object.values(w.listeners).concat(inline), tools: w.tools.concat(declared), toolsFrom: w.toolsFrom, notes: w.notes };
})()`;

export interface PageListener { type: string; target: string; count: number; passive: boolean; capture: boolean; inline?: boolean }
export interface PageTool { name: string; description?: string; inputs: string[]; required: string[]; readOnly: boolean; how: string }
export interface PageRuntime { listeners: PageListener[]; tools: PageTool[]; toolsFrom: string; notes: string[]; coverage?: { scripts: CoverageRow[]; css: CoverageRow[] } }
export interface CoverageRow { url: string; bytes: number; used: number }
/** What stands there when the recorder did not run: then nothing is known of what the page did, not that it did nothing. */
export const NOT_RECORDED: PageRuntime = { listeners: [], tools: [], toolsFrom: 'not recorded', notes: [] };
export const wasRecorded = (r?: PageRuntime): boolean => !!r && r.toolsFrom !== NOT_RECORDED.toolsFrom;

/** Bytes used from V8 precise coverage of one script (function ranges; nested ranges with count 0 are unused). */
export function usedBytes(functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[], length: number): number {
  const mark = new Uint8Array(length);
  const ranges = functions.flatMap((f) => f.ranges).sort((a, b) => (a.startOffset - b.startOffset) || (b.endOffset - a.endOffset));
  for (const r of ranges) mark.fill(r.count > 0 ? 1 : 0, Math.max(0, r.startOffset), Math.min(length, r.endOffset)); // outer first, inner ranges override
  let n = 0; for (let i = 0; i < length; i++) n += mark[i]; return n;
}
/** Bytes of style sheets used, from CSS rule usage (rules are not nested in the report). */
export function usedCss(rules: { styleSheetId: string; startOffset: number; endOffset: number; used: boolean }[]): Map<string, number> {
  const out = new Map<string, number>(); for (const r of rules) if (r.used) out.set(r.styleSheetId, (out.get(r.styleSheetId) ?? 0) + (r.endOffset - r.startOffset)); return out;
}
/** Listeners grouped for showing: by event type, with where they sit. */
export function listenerSummary(ls: PageListener[]) {
  const by = new Map<string, { count: number; targets: string[] }>();
  for (const l of ls) { const e = by.get(l.type) ?? { count: 0, targets: [] }; e.count += l.count; if (!e.targets.includes(l.target) && e.targets.length < 12) e.targets.push(l.target); by.set(l.type, e); }
  return [...by].sort((a, b) => b[1].count - a[1].count).map(([type, v]) => ({ type, ...v }));
}
