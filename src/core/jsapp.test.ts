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
import { buildSync } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnyMap, originalPositionFor as refOriginal, TraceMap } from '@jridgewell/trace-mapping';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildGraph, compareGraphs, explainFunctions, readScript } from './jsapp';
import { compareSourceToMap, restoreSources } from './jsrestore';
import { cleanSourcePath, decodeMappings, mapReference, originalPositionFor, parseSourceMap, summariseMap } from './sourcemap';

/** A small shop app; v2 adds an endpoint, an export and a WebMCP tool, and drops a route. */
const SRC = (v: 1 | 2): Record<string, string> => ({
  'src/main.js': `import { listOrders, cancelOrder${v === 2 ? ', refund' : ''} } from './api.js';\nimport { routes } from './routes.js';\nconst fmt = require('./legacy/format.cjs');\nexport async function start(el) {\n  const orders = await listOrders();\n  el.textContent = fmt.money(orders.length);\n  if (navigator.modelContext) navigator.modelContext.registerTool({ name: 'list_orders', description: 'List my orders', execute: listOrders });\n  ${v === 2 ? "navigator.modelContext?.registerTool({ name: 'refund_order', description: 'Refund one order', execute: refund });" : ''}\n  return { routes, cancelOrder };\n}\nstart(document.body);\n`,
  'src/api.js': `const BASE = import.meta.env.VITE_API_BASE;\nexport async function listOrders() {\n  const r = await fetch('/api/v1/orders', { credentials: 'include' });\n  return r.json();\n}\nexport function cancelOrder(id) {\n  return fetch(\`/api/v1/orders/\${id}/cancel\`, { method: 'POST' });\n}\n${v === 2 ? "export const refund = (id) => fetch('/api/v1/refunds', { method: 'POST', body: JSON.stringify({ id }) });\n" : ''}export const live = () => new WebSocket('wss://push.shop.example/live');\n`,
  'src/routes.js': `export const routes = [{ path: '/', name: 'home' }, { path: '/orders/:id', name: 'order' }${v === 1 ? ", { path: '/old-cart', name: 'cart' }" : ''}];\n`,
  'src/legacy/format.cjs': `/*! money-format v2.1.0 | MIT */\nmodule.exports = { money: function (n) { return '$' + n.toFixed(2); }, version: 'x' };\n`,
});

let dir = '';
const build = (v: 1 | 2) => {
  const root = join(dir, `v${v}`); for (const [p, t] of Object.entries(SRC(v))) { mkdirSync(join(root, p, '..'), { recursive: true }); writeFileSync(join(root, p), t); }
  const r = buildSync({ entryPoints: [join(root, 'src/main.js')], bundle: true, minify: true, sourcemap: 'linked', sourcesContent: true, format: 'esm', write: false, outfile: join(root, 'dist/app.js'), define: { 'import.meta.env.VITE_API_BASE': 'undefined' }, logLevel: 'silent', absWorkingDir: root });
  const js = r.outputFiles.find((f) => f.path.endsWith('.js'))!.text, map = r.outputFiles.find((f) => f.path.endsWith('.map'))!.text;
  return { js, map, root };
};
let v1: ReturnType<typeof build>, v2: ReturnType<typeof build>;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'fl-js-')); v1 = build(1); v2 = build(2); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('source maps (File Lens\'s own reader) against @jridgewell/trace-mapping', () => {
  it('gives the same original position for every generated column of an esbuild bundle', () => {
    const mine = parseSourceMap(v1.map), ref = new TraceMap(v1.map); const lines = v1.js.split('\n'); let checked = 0;
    lines.forEach((ln, i) => { for (let c = 0; c < ln.length; c += 3) { const a = originalPositionFor(mine, i + 1, c), b = refOriginal(ref, { line: i + 1, column: c });
      expect(a ? [a.source, a.line, a.column, a.name ?? null] : [null, null, null, null]).toEqual([b.source === null ? null : b.source.replace(/^.*?(src\/)/, '../src/').replace(/^\.\.\/src/, a?.source?.startsWith('../') ? '../src' : 'src'), b.line, b.column, b.name]); checked++; } });
    expect(checked).toBeGreaterThan(100);
    expect(mine.sources.map((s) => s.path).sort()).toEqual(['src/api.js', 'src/legacy/format.cjs', 'src/main.js', 'src/routes.js']);
    expect(mapReference(v1.js)).toEqual({ url: 'app.js.map' });
  });

  it('flattens an index map with sections the same way', () => {
    const a = JSON.parse(v1.map), b = JSON.parse(v2.map); const firstLines = v1.js.split('\n').length;
    const idx = JSON.stringify({ version: 3, sections: [{ offset: { line: 0, column: 0 }, map: a }, { offset: { line: firstLines, column: 0 }, map: b }] });
    const mine = parseSourceMap(idx), ref = new AnyMap(idx); const all = `${v1.js}\n${v2.js}`.split('\n'); let n = 0;
    all.forEach((ln, i) => { for (let c = 0; c < ln.length; c += 7) { const x = originalPositionFor(mine, i + 1, c), y = refOriginal(ref, { line: i + 1, column: c }); expect([x?.line ?? null, x?.column ?? null, x?.name ?? null]).toEqual([y.line, y.column, y.name]); n++; } });
    expect(n).toBeGreaterThan(50); expect(mine.sections).toBe(2);
    expect(decodeMappings('AAAA;;CAAC,EAAE')).toEqual([[[0, 0, 0, 0]], [], [[1, 0, 0, 1], [3, 0, 0, 3]]]);
  });

  it('cleans source paths so nothing lands outside the output folder', () => {
    expect(['webpack://shop/./src/a.js', 'webpack:///../../etc/passwd', '/abs/x.ts?v=3', 'C:\\work\\y.ts', 'vite:\0plugin', '<x>|y.js'].map((p) => cleanSourcePath(p))).toEqual(['src/a.js', 'etc/passwd', 'abs/x.ts', 'work/y.ts', 'plugin', '_x__y.js']);
    expect(cleanSourcePath('b.js', 'https://cdn.example/assets/')).toBe('cdn.example/assets/b.js');
    const inline = `x;\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(v1.map).toString('base64')}`;
    expect(JSON.parse(mapReference(inline)!.inline!).version).toBe(3);
  });
});

describe('JavaScript application graph', () => {
  it('reads endpoints, routes, exports, env names, WebMCP tools, libraries and esbuild modules from the sources and the bundle', () => {
    const g = buildGraph(Object.entries(SRC(1)).map(([path, text]) => ({ path, text })));
    expect(g.totals.parsed).toBe(4);
    expect(g.endpoints.map((e) => `${e.via} ${e.url}`).sort()).toEqual(['WebSocket wss://push.shop.example/live', 'fetch /api/v1/orders', 'fetch /api/v1/orders/${…}/cancel']);
    expect(g.routes).toEqual(['/', '/old-cart', '/orders/:id']);
    expect(g.env).toEqual(['VITE_API_BASE']);
    expect(g.webmcp).toMatchObject([{ name: 'list_orders', description: 'List my orders', file: 'src/main.js' }]);
    expect(g.libraries).toMatchObject([{ name: 'money-format', version: '2.1.0' }]);
    const api = g.files.find((f) => f.path === 'src/api.js')!; expect(api.exports.esm).toEqual(['listOrders', 'cancelOrder', 'live']);
    expect(g.files.find((f) => f.path.endsWith('format.cjs'))!.exports).toMatchObject({ cjs: ['money', 'version'], moduleExports: 'object' });
    expect(explainFunctions(g, 'listOrders')[0]).toMatchObject({ name: 'listOrders', calls: ['fetch', 'r.json'], callers: [{ name: 'start', file: 'src/main.js', line: 4 }] });
    expect(explainFunctions(g, 'start')[0].calls).toEqual(expect.arrayContaining(['listOrders', 'fmt.money', 'navigator.modelContext.registerTool']));
    const bundle = readScript('app.js', v1.js);
    expect(bundle.bundler).toContain('esbuild'); expect(bundle.modules.map((m) => m.id)).toEqual([expect.stringMatching(/^cjs 1 \(\w+\)$/)]); // minified: no path left (the source map has it)
    const unmin = buildSync({ stdin: { contents: SRC(1)['src/main.js'], resolveDir: join(v1.root, 'src'), sourcefile: 'src/main.js' }, bundle: true, format: 'esm', write: false, logLevel: 'silent', define: { 'import.meta.env.VITE_API_BASE': 'undefined' } }).outputFiles[0].text;
    expect(readScript('dev.js', unmin).modules.map((m) => m.path)).toEqual([expect.stringMatching(/legacy\/format\.cjs$/)]);
    expect(bundle.endpoints.map((e) => e.url)).toEqual(['/api/v1/orders', '/api/v1/orders/${…}/cancel']); // live() was tree-shaken away
    expect(bundle.webmcp.map((w) => w.name)).toEqual(['list_orders']); expect(bundle.sourceMap).toBe('app.js.map');
  });

  it('splits webpack 5 and browserify module tables (written to their published runtime layouts)', () => {
    const wp = `(self.webpackChunkshop=self.webpackChunkshop||[]).push([[179],{\n/*!*********************!*\\\n  !*** ./src/cart.js ***!\n  \\*********************/\n742:(e,t,n)=>{"use strict";n.r(t);var r=n(301);t.default=()=>fetch("/api/cart")},\n/*! ./src/util.js */\n301:(e,t,n)=>{e.exports={sum:(a,b)=>a+b}}}]);\nvar __webpack_require__;`;
    const w = readScript('179.js', wp);
    expect(w.bundler).toContain('webpack'); expect(w.modules.map((m) => [m.id, m.path, m.requires])).toEqual([['742', './src/cart.js', ['301']], ['301', './src/util.js', []]]);
    const bf = `(function(){function r(e,n,t){return e}return r})()({1:[function(require,module,exports){var u=require("./u");fetch("/api/x")},{"./u":2}],2:[function(require,module,exports){module.exports=1},{}]},{},[1]);`;
    const b = readScript('bundle.js', bf);
    expect(b.modules.map((m) => [m.id, m.requires])).toEqual([['1', ['./u']], ['2', []]]);
  });

  it('compares two versions: endpoints, exports, routes, WebMCP tools', () => {
    const c = compareGraphs(buildGraph([{ path: 'app.js', text: v1.js }]), buildGraph([{ path: 'app.js', text: v2.js }]));
    expect(c.endpoints).toEqual({ added: ['/api/v1/refunds'], removed: [] });
    expect(c.routes).toEqual({ added: [], removed: ['/old-cart'] });
    expect(c.webmcp).toEqual({ added: ['refund_order'], removed: [] });
    const s = compareGraphs(buildGraph(Object.entries(SRC(1)).map(([path, text]) => ({ path, text }))), buildGraph(Object.entries(SRC(2)).map(([path, text]) => ({ path, text }))));
    expect(s.exports).toEqual([{ file: 'src/api.js', added: ['refund'], removed: [] }]);
  });
});

describe('comparing app versions: moved, renamed, functions', () => {
  it('finds a moved file, a renamed one, and what changed inside functions', () => {
    const util = 'export function fmt(a){return a}\nexport function pad(a,b){return a+b}\nexport function trim(a){return a}\n';
    const cart = 'export function add(item){save(item)}\nexport function total(items){return sum(items)}\nexport function clear(){}\nfunction sum(x){return 0}\n';
    const cart2 = 'export function add(item, qty){save(item); log(qty)}\nexport function total(items){return sum(items)}\nexport function clear(){}\nexport function discount(){}\nfunction sum(x){return 0}\n';
    const before = buildGraph([{ path: 'src/util.js', text: util }, { path: 'src/cart.js', text: cart }, { path: 'src/old.js', text: 'export function gone(){}' }, { path: 'src/same.js', text: 'export const x = 1;' }]);
    const after = buildGraph([{ path: 'lib/helpers/util.js', text: util }, { path: 'src/basket.js', text: cart2 }, { path: 'src/same.js', text: 'export const x = 1;' }, { path: 'src/new.js', text: 'export function hello(){}' }]);
    const c = compareGraphs(before, after);
    expect(c.moved).toEqual([{ from: 'src/util.js', to: 'lib/helpers/util.js' }]);
    expect(c.renamed.map((r) => [r.from, r.to])).toEqual([['src/cart.js', 'src/basket.js']]);
    expect(c.files).toEqual({ added: ['src/new.js'], removed: ['src/old.js'] });
    expect(c.unchangedFiles).toBe(2); // same.js, and util.js only moved
    const fc = c.functionChanges.find((f) => f.file === 'src/basket.js')!;
    expect(fc.added).toEqual(['discount']);
    expect(fc.changed).toEqual([{ name: 'add', how: ['parameters 1 → 2', 'now calls log'] }]);
    expect(c.exports).toEqual([{ file: 'src/basket.js', added: ['discount'], removed: [] }]);
    expect(c.summary).toBe('1 file(s) changed, 1 added, 1 removed, 1 moved, 1 renamed, 2 unchanged; functions: 1 changed, 1 new.');
  });
});

describe('restoring readable files', () => {
  it('writes back every original file from the source map, byte for byte, and checks a source tree against it', () => {
    const r = restoreSources([{ path: 'dist/app.js', text: v1.js }], [{ path: 'dist/app.js.map', text: v1.map }]);
    expect(r.files.map((f) => f.path).sort()).toEqual(['sources/src/api.js', 'sources/src/legacy/format.cjs', 'sources/src/main.js', 'sources/src/routes.js']);
    for (const f of r.files) expect(f.text).toBe(SRC(1)[f.path.slice(8)]);
    const cmp = compareSourceToMap(Object.entries(SRC(2)).map(([path, text]) => ({ path, text })), parseSourceMap(v1.map));
    expect(cmp).toMatchObject({ same: 1, changed: 3, notInSource: 0, notShipped: [] });
    expect(cmp.rows.find((x) => x.shipped.endsWith('routes.js'))).toMatchObject({ status: 'changed', changedLines: 1 });
    expect(summariseMap(parseSourceMap(v1.map))).toMatchObject({ sources: 4, ownFiles: 4, withText: 4, packages: [] });
  });
  it('splits a bundle without a map into one file per module', () => {
    const r = restoreSources([{ path: 'app.js', text: v1.js.replace(/\/\/# sourceMappingURL=.*$/m, '') }]);
    expect(r.files.map((f) => [f.path, f.from])).toEqual([['scripts/app.js', 'script']]);
    const wp = `(self.webpackChunkshop=self.webpackChunkshop||[]).push([[1],{10:(e,t,n)=>{t.a=1},11:(e,t,n)=>{t.b=n(10)}}]);var __webpack_require__;`;
    expect(restoreSources([{ path: 'chunk.js', text: wp }]).files.map((f) => f.path)).toEqual(['modules/chunk/10.js', 'modules/chunk/11.js']);
  });
});

it('still identifies a minified CommonJS module from esbuild 0.27.7', () => {
  const old = 'var h=(o,e)=>()=>(e||o((e={exports:{}}).exports,e),e.exports);var p=h((s,l)=>{l.exports={hello:1}});export default p();';
  const result = readScript('old.js', old);
  expect(result.bundler).toContain('esbuild');
  expect(result.modules.map((m) => m.id)).toEqual(['cjs 1 (p)']);
});

it('does not mistake an unrelated error handler for an esbuild wrapper', () => {
  const other = 'var p=(o,e)=>()=>{try{return e||o((e={exports:{}}).exports,e),e.exports}catch(h){throw e=0,e}};';
  expect(readScript('other.js', other).bundler).not.toContain('esbuild');
});
