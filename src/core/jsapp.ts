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
 * JavaScript applications read without running them: every script parsed (acorn), its imports and exports,
 * functions and the calls in each, network addresses it uses, routes, environment names, libraries named in
 * licence banners, the module tables bundlers leave behind (webpack, esbuild, browserify), and WebMCP tools the
 * page declares. Many scripts together make one application graph that two versions can be compared on.
 */
import { parse } from 'acorn';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
export interface JsFunction { name: string; line: number; start: number; end: number; params: number; calls: string[]; async?: boolean }
export interface JsModule { id: string; path?: string; start: number; end: number; bytes: number; requires: string[] }
export interface JsFile {
  path: string; bytes: number; lines: number; parsed: boolean; error?: string; kind: 'module' | 'script';
  /** Hash of the text (FNV-1a, 52 bits): the same file under another name is found by it. */
  hash?: string;
  imports: { from: string; names: string[]; dynamic?: boolean; require?: boolean }[];
  exports: { esm: string[]; cjs: string[]; moduleExports?: string; reexports: string[] };
  functions: JsFunction[]; endpoints: { url: string; via: string; line: number }[]; routes: string[]; env: string[];
  libraries: { name: string; version?: string }[]; bundler: string[]; modules: JsModule[]; webmcp: { name: string; description?: string; line: number }[];
  sourceMap?: string;
}

function walk(root: N, visit: (n: N, parents: N[]) => void) {
  const stack: [N, N[]][] = [[root, []]];
  while (stack.length) {
    const [n, ps] = stack.pop()!; visit(n, ps); const next = [...ps, n];
    for (const k in n) { if (k === 'loc' || k === 'start' || k === 'end') continue; const v = n[k];
      if (Array.isArray(v)) { for (let i = v.length - 1; i >= 0; i--) if (v[i] && typeof v[i].type === 'string') stack.push([v[i], next]); }
      else if (v && typeof v.type === 'string') stack.push([v, next]); }
  }
}
const nameOf = (n: N): string | undefined => !n ? undefined : n.type === 'Identifier' ? n.name : n.type === 'PrivateIdentifier' ? `#${n.name}` : n.type === 'Literal' ? String(n.value) : n.type === 'MemberExpression' ? (() => { const o = nameOf(n.object), p = n.computed ? (n.property.type === 'Literal' ? String(n.property.value) : undefined) : nameOf(n.property); return o && p ? `${o}.${p}` : p; })() : n.type === 'ThisExpression' ? 'this' : n.type === 'MetaProperty' ? `${n.meta.name}.${n.property.name}` : undefined;
const strOf = (n: N): string | undefined => !n ? undefined : n.type === 'Literal' && typeof n.value === 'string' ? n.value : n.type === 'TemplateLiteral' ? n.quasis.map((q: N) => q.value.cooked ?? q.value.raw).join('${…}') : n.type === 'BinaryExpression' && n.operator === '+' ? (strOf(n.left) ?? '${…}') + (strOf(n.right) ?? '${…}') : undefined;
const isFn = (n: N) => n && (n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'FunctionDeclaration');
const NET: Record<string, string> = { fetch: 'fetch', 'window.fetch': 'fetch', 'axios.get': 'axios', 'axios.post': 'axios', 'axios.put': 'axios', 'axios.delete': 'axios', 'axios.patch': 'axios', axios: 'axios', '$.ajax': 'jQuery', '$.get': 'jQuery', '$.post': 'jQuery', 'jQuery.ajax': 'jQuery', 'navigator.sendBeacon': 'sendBeacon', 'importScripts': 'importScripts' };
const looksUrl = (s: string) => !/^https?:\/\/(www\.w3\.org|purl\.org|ns\.adobe\.com|schemas\.(xmlsoap|microsoft|openxmlformats)\.(org|com))\//i.test(s) && /^(https?:|wss?:)\/\/[\w.-]+/i.test(s) || /^\/(api|graphql|v\d+|rest|rpc|auth|oauth|ws|socket|_next\/data|wp-json)\b/i.test(s);

/** esbuild's minified CommonJS wrapper: var t=(o,e)=>()=>(e||o((e={exports:{}}).exports,e),e.exports) */
const CJS_HELPER = /([\w$]+)=\(([\w$]+),([\w$]+)\)=>\(\)=>\(\3\|\|\2\(\(\3=\{exports:\{\}\}\)\.exports,\3\),\3\.exports\)/;
// Since 0.28 the helper resets its cache and rethrows on failed initialization.
const CJS_RETRY_HELPER = /(?<![\w$])([\w$]+)=\(([\w$]+),([\w$]+)\)=>\(\)=>\{try\{return \3\|\|\2\(\(\3=\{exports:\{\}\}\)\.exports,\3\),\3\.exports\}catch\(([\w$]+)\)\{throw \3=0,\4\}\}/;
function commonJsHelper(text: string) {
  return CJS_HELPER.exec(text)?.[1] ?? CJS_RETRY_HELPER.exec(text)?.[1];
}


/** Parse one script. Never runs it. */
/** FNV-1a over the text, two 26-bit halves (fast, no crypto needed in the browser). */
export function textHash(t: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ t.length;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 16777619) >>> 0; b = Math.imul(b ^ c, 2246822519) >>> 0; }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
export function readScript(path: string, text: string): JsFile {
  const f: JsFile = { path, bytes: text.length, lines: text.split('\n').length, hash: textHash(text), parsed: false, kind: 'script', imports: [], exports: { esm: [], cjs: [], reexports: [] }, functions: [], endpoints: [], routes: [], env: [], libraries: [], bundler: [], modules: [], webmcp: [] };
  for (const m of text.matchAll(/\/\*[!*]?[\s*]*(?:@license\s+)?([A-Za-z@][\w.@/-]{1,60})\s+v?(\d+\.\d+\.\d+(?:-[\w.]+)?)/g)) if (!f.libraries.some((l) => l.name === m[1])) f.libraries.push({ name: m[1], version: m[2] });
  const sm = /\/[/*][#@]\s*sourceMappingURL=([^\s'"*]+)/.exec(text.slice(-2000)); if (sm) f.sourceMap = sm[1].startsWith('data:') ? '(inline)' : sm[1];
  if (/__webpack_require__|webpackChunk|__webpack_modules__/.test(text)) f.bundler.push('webpack');
  if (/\b__commonJS\(|\b__esm\(|\b__toESM\(/.test(text) || commonJsHelper(text)) f.bundler.push('esbuild');
  if (/\bparcelRequire\w*/.test(text)) f.bundler.push('parcel');
  if (/^\(function\(\)\{function r\(e,n,t\)|^require=\(function|function e\(t,n,r\)\{function s\(o,u\)/.test(text.slice(0, 300))) f.bundler.push('browserify');
  if (/\/@vite\/client|__vite__|import\.meta\.hot|__VITE_PRELOAD__|vite\/modulepreload-polyfill/.test(text)) f.bundler.push('vite');
  if (/System\.register\(/.test(text)) f.bundler.push('SystemJS');
  if (/\bdefine\(\s*(?:"[^"]*"\s*,\s*)?\[/.test(text)) f.bundler.push('AMD');
  let ast: N;
  for (const sourceType of ['module', 'script'] as const) { try { ast = parse(text, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: sourceType === 'script', locations: true }); f.kind = sourceType; f.parsed = true; break; } catch (e) { f.error = (e as Error).message; } }
  if (!f.parsed) return f; f.error = undefined;
  const fnAt = new Map<N, JsFunction>(); const env = new Set<string>(); const routes = new Set<string>();
  const fnName = (n: N, p: N): string => n.id?.name ?? (p?.type === 'VariableDeclarator' ? nameOf(p.id) : p?.type === 'Property' || p?.type === 'MethodDefinition' || p?.type === 'PropertyDefinition' ? nameOf(p.key) : p?.type === 'AssignmentExpression' ? nameOf(p.left) : undefined) ?? '(anonymous)';
  walk(ast, (n, ps) => {
    const p = ps[ps.length - 1];
    switch (n.type) {
      case 'ImportDeclaration': f.imports.push({ from: n.source.value, names: n.specifiers.map((s: N) => s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : nameOf(s.imported)) }); break;
      case 'ImportExpression': { const s = strOf(n.source); if (s) f.imports.push({ from: s, names: [], dynamic: true }); break; }
      case 'ExportNamedDeclaration':
        if (n.source) { f.exports.reexports.push(n.source.value); f.imports.push({ from: n.source.value, names: n.specifiers.map((s: N) => nameOf(s.local)) }); }
        if (n.declaration) { const d = n.declaration; if (d.id) f.exports.esm.push(d.id.name); else for (const v of d.declarations ?? []) if (v.id.type === 'Identifier') f.exports.esm.push(v.id.name); }
        for (const s of n.specifiers) f.exports.esm.push(nameOf(s.exported)!); break;
      case 'ExportDefaultDeclaration': f.exports.esm.push('default'); break;
      case 'ExportAllDeclaration': f.exports.reexports.push(n.source.value); f.imports.push({ from: n.source.value, names: ['*'] }); if (n.exported) f.exports.esm.push(nameOf(n.exported)!); break;
      case 'CallExpression': {
        const callee = nameOf(n.callee);
        if (callee === 'require' && n.arguments.length === 1) { const s = strOf(n.arguments[0]); if (s) f.imports.push({ from: s, names: [], require: true }); }
        if (callee && /(^|\.)registerTool$/.test(callee) && /modelContext/.test(callee) && n.arguments[0]?.type === 'ObjectExpression') { const o = n.arguments[0]; const g = (k: string) => strOf(o.properties.find((x: N) => nameOf(x.key) === k)?.value); const nm = g('name'); if (nm) f.webmcp.push({ name: nm, description: g('description'), line: n.loc.start.line }); }
        if (callee && /modelContext\.provideContext$/.test(callee)) { const tools = n.arguments[0]?.properties?.find((x: N) => nameOf(x.key) === 'tools')?.value; for (const t of tools?.elements ?? []) if (t?.type === 'ObjectExpression') { const g = (k: string) => strOf(t.properties.find((x: N) => nameOf(x.key) === k)?.value); const nm = g('name'); if (nm) f.webmcp.push({ name: nm, description: g('description'), line: t.loc.start.line }); } }
        const via = callee && (NET[callee] ?? (/\.(get|post|put|patch|delete|request)$/.test(callee) && /axios|http|api|client/i.test(callee) ? 'http client' : /\.open$/.test(callee) && n.arguments.length >= 2 ? 'XMLHttpRequest' : undefined));
        if (via) { const arg = via === 'XMLHttpRequest' ? n.arguments[1] : n.arguments[0]; const u = strOf(arg) ?? (arg?.type === 'ObjectExpression' ? strOf(arg.properties.find((x: N) => nameOf(x.key) === 'url')?.value) : undefined); if (u && (via !== 'XMLHttpRequest' || /^(\/|https?:)/.test(u))) f.endpoints.push({ url: u, via, line: n.loc.start.line }); }
        let fp = ps.length - 1; while (fp >= 0 && !isFn(ps[fp])) fp--;
        if (callee && fp >= 0) { const fn = fnAt.get(ps[fp]); if (fn && !fn.calls.includes(callee) && fn.calls.length < 200) fn.calls.push(callee); }
        break;
      }
      case 'NewExpression': { const c = nameOf(n.callee); if (c === 'WebSocket' || c === 'EventSource' || c === 'Worker' || c === 'SharedWorker') { const u = strOf(n.arguments[0]); if (u) f.endpoints.push({ url: u, via: c, line: n.loc.start.line }); } break; }
      case 'MemberExpression': { const s = nameOf(n); const m = s && /^(?:process\.env|import\.meta\.env)\.([A-Za-z_]\w*)$/.exec(s); if (m) env.add(m[1]); if (s === 'module.exports' && p?.type === 'AssignmentExpression' && p.left === n) f.exports.moduleExports = p.right.type === 'ObjectExpression' ? 'object' : isFn(p.right) ? 'function' : p.right.type === 'ClassExpression' ? 'class' : p.right.type === 'Identifier' ? `the value ${p.right.name}` : 'other';
        if (s && /^(module\.)?exports\.\w+$/.test(s) && p?.type === 'AssignmentExpression' && p.left === n) f.exports.cjs.push(s.split('.').pop()!); break; }
      case 'Property': { const k = nameOf(n.key); const v = strOf(n.value); if (k === 'path' && v && /^\/[\w/:*.-]*$/.test(v)) routes.add(v); if ((k === 'url' || k === 'baseURL' || k === 'endpoint') && v && looksUrl(v)) f.endpoints.push({ url: v, via: k, line: n.loc.start.line });
        if (p?.type === 'ObjectExpression' && ps[ps.length - 2]?.type === 'AssignmentExpression' && nameOf(ps[ps.length - 2].left) === 'module.exports' && k) f.exports.cjs.push(k); break; }
      case 'Literal': if (typeof n.value === 'string' && looksUrl(n.value) && n.value.length < 300 && !(p?.type === 'CallExpression' || p?.type === 'NewExpression' || p?.type === 'Property' || p?.type === 'ImportDeclaration' || p?.type === 'ExportNamedDeclaration' || p?.type === 'ExportAllDeclaration' || p?.type === 'ImportExpression')) f.endpoints.push({ url: n.value, via: 'string', line: n.loc.start.line }); break;
    }
    if (isFn(n) || n.type === 'ClassMethod') { const fn: JsFunction = { name: fnName(n, p), line: n.loc.start.line, start: n.start, end: n.end, params: n.params.length, calls: [], async: n.async || undefined }; fnAt.set(n, fn); f.functions.push(fn); }
  });
  f.env = [...env].sort(); f.routes = [...routes].sort();
  const seen = new Set<string>(); f.endpoints = f.endpoints.filter((e) => { const k = `${e.via} ${e.url}`; if (seen.has(k)) return false; seen.add(k); return true; });
  f.modules = moduleTable(ast, text);
  f.functions.sort((a, b) => a.start - b.start);
  return f;
}

/** Module tables bundlers leave: webpack ({id: function(module, exports, require)}), esbuild (__commonJS({"path"(){}})), browserify ({id: [function(require,module,exports){}, {deps}]}). */
function moduleTable(ast: N, text: string): JsModule[] {
  const out: JsModule[] = [];
  const reqs = (fn: N) => { const r: string[] = []; walk(fn.body, (n) => { if (n.type === 'CallExpression' && n.arguments.length === 1) { const c = nameOf(n.callee); const a = n.arguments[0]; if (c && (c === 'require' || /^(__webpack_require__|[a-z]|__require)$/.test(c)) && (a.type === 'Literal')) { const v = String(a.value); if (!r.includes(v)) r.push(v); } } }); return r; };
  const helper = commonJsHelper(text); let anon = 0;
  walk(ast, (n, ps) => {
    if (helper && n.type === 'CallExpression' && nameOf(n.callee) === helper && n.arguments.length === 1 && isFn(n.arguments[0])) { const fn = n.arguments[0]; const v = ps[ps.length - 1]?.type === 'VariableDeclarator' ? nameOf(ps[ps.length - 1].id) : undefined; out.push({ id: `cjs ${++anon}${v ? ` (${v})` : ''}`, start: fn.start, end: fn.end, bytes: fn.end - fn.start, requires: reqs(fn) }); return; }
    if (n.type === 'CallExpression' && /^__(commonJS|esm)$/.test(nameOf(n.callee) ?? '') && n.arguments[0]?.type === 'ObjectExpression') {
      for (const pr of n.arguments[0].properties) { const k = nameOf(pr.key); const fn = pr.value; if (k && (isFn(fn) || pr.method)) out.push({ id: k, path: k, start: pr.start, end: pr.end, bytes: pr.end - pr.start, requires: reqs(isFn(fn) ? fn : pr.value) }); }
      return;
    }
    if (n.type !== 'ObjectExpression' && n.type !== 'ArrayExpression') return;
    const items = n.type === 'ObjectExpression' ? n.properties.map((pr: N) => [nameOf(pr.key), pr.value]) : n.elements.map((e: N, i: number) => [String(i), e]);
    const fns = items.filter(([, v]: [string, N]) => v && (isFn(v) && v.params.length >= 1 && v.params.length <= 3 || v.type === 'ArrayExpression' && isFn(v.elements[0]) && v.elements[1]?.type === 'ObjectExpression'));
    if (fns.length < 2 || fns.length < items.filter(([, v]: [string, N]) => v).length * 0.9) return;
    const outer = ps.find((x) => x.type === 'ObjectExpression' && out.some((m) => m.start >= x.start && m.end <= x.end)); if (outer) return;
    const browserify = fns[0][1].type === 'ArrayExpression';
    const first = browserify ? fns[0][1].elements[0] : fns[0][1];
    const pnames = first.params.map((x: N) => x.name ?? '');
    const isWebpack = /__webpack_require__|webpackChunk|__webpack_modules__/.test(text) && (pnames.length >= 2 || n.type === 'ArrayExpression');
    if (!browserify && !isWebpack) return;
    for (const [k, v] of fns) { const fn = browserify ? v.elements[0] : v; const deps = browserify ? v.elements[1].properties.map((x: N) => nameOf(x.key)) : reqs(fn);
      const before = text.slice(Math.max(0, v.start - 400), v.start).split(/[,{](?=\s*(?:\/\*|\d|"|'))/).pop() ?? '';
      const hint = [...before.matchAll(/!\*{3}\s+([^\s*]+)\s+\*{3}!|\/\*!?\s+([.@\w/-]+\.[cm]?[jt]sx?)\s*\*\//g)].map((m) => m[1] ?? m[2]).pop();
      out.push({ id: k, path: hint ?? (/^\.?\.?\/|\.[jt]sx?$/.test(k) ? k : undefined), start: v.start, end: v.end, bytes: v.end - v.start, requires: deps }); }
  });
  return out.sort((a, b) => a.start - b.start);
}

export interface JsGraph { files: JsFile[]; totals: { files: number; parsed: number; bytes: number; functions: number; modules: number; endpoints: number }; endpoints: { url: string; via: string; file: string; line: number }[]; libraries: { name: string; version?: string; file: string }[]; bundlers: string[]; routes: string[]; env: string[]; packages: string[]; webmcp: { name: string; description?: string; file: string; line: number }[]; notes: string[] }
/** Many scripts as one application graph. */
export function buildGraph(files: { path: string; text: string }[]): JsGraph {
  const js = files.map((f) => readScript(f.path, f.text)); const notes: string[] = [];
  const bad = js.filter((f) => !f.parsed); if (bad.length) notes.push(`${bad.length} file(s) could not be parsed as JavaScript (JSX, TypeScript or broken): ${bad.slice(0, 5).map((f) => f.path).join(', ')}`);
  const pk = new Set<string>(); for (const f of js) for (const i of f.imports) if (!/^[./]/.test(i.from) && !/^(https?:|node:|data:)/.test(i.from)) pk.add(i.from.startsWith('@') ? i.from.split('/').slice(0, 2).join('/') : i.from.split('/')[0]);
  return { files: js, totals: { files: js.length, parsed: js.length - bad.length, bytes: js.reduce((n, f) => n + f.bytes, 0), functions: js.reduce((n, f) => n + f.functions.length, 0), modules: js.reduce((n, f) => n + f.modules.length, 0), endpoints: js.reduce((n, f) => n + f.endpoints.length, 0) },
    endpoints: js.flatMap((f) => f.endpoints.map((e) => ({ ...e, file: f.path }))), libraries: js.flatMap((f) => f.libraries.map((l) => ({ ...l, file: f.path }))), bundlers: [...new Set(js.flatMap((f) => f.bundler))],
    routes: [...new Set(js.flatMap((f) => f.routes))].sort(), env: [...new Set(js.flatMap((f) => f.env))].sort(), packages: [...pk].sort(), webmcp: js.flatMap((f) => f.webmcp.map((w) => ({ ...w, file: f.path }))), notes };
}

/** Functions matching a name, with who they call and who calls them (same-name matching across files). */
export function explainFunctions(g: JsGraph, query: string) {
  const q = query.toLowerCase(); const all = g.files.flatMap((f) => f.functions.map((fn) => ({ ...fn, file: f.path })));
  const hits = all.filter((fn) => fn.name.toLowerCase().includes(q)).slice(0, 50);
  return hits.map((fn) => { const short = fn.name.split('.').pop()!; return { ...fn, callers: all.filter((o) => o.calls.some((c) => c === fn.name || c.split('.').pop() === short)).slice(0, 50).map((o) => ({ name: o.name, file: o.file, line: o.line })) }; });
}

const modKey = (f: JsFile) => f.path.replace(/\.[0-9a-f]{6,}(?=\.[cm]?js$)/i, '').replace(/[-.][0-9a-f]{8,}(?=\.[cm]?js$)/i, '');
/** Two versions of an application: files, exports per module, endpoints, libraries, routes, WebMCP tools. */
export function compareGraphs(a: JsGraph, b: JsGraph) {
  const ma = new Map(a.files.map((f) => [modKey(f), f])), mb = new Map(b.files.map((f) => [modKey(f), f]));
  const set = <T,>(xs: T[]) => new Set(xs.map(String));
  const diff = (x: Set<string>, y: Set<string>) => ({ added: [...y].filter((v) => !x.has(v)).sort(), removed: [...x].filter((v) => !y.has(v)).sort() });
  // Files gone from one place and new in another: the same text (moved), or the same make-up (renamed, edited too).
  const gone = [...ma.keys()].filter((k) => !mb.has(k)), fresh = new Set([...mb.keys()].filter((k) => !ma.has(k)));
  const moved: { from: string; to: string }[] = [], renamed: { from: string; to: string; alike: number }[] = [];
  const byHash = new Map<string, string[]>(); for (const k of fresh) { const h = mb.get(k)!.hash; if (h) byHash.set(h, [...(byHash.get(h) ?? []), k]); }
  for (const k of gone) { const h = ma.get(k)!.hash; const to = h ? byHash.get(h)?.find((x) => fresh.has(x)) : undefined; if (to) { moved.push({ from: k, to }); fresh.delete(to); } }
  const shape = (f: JsFile) => new Set([...f.exports.esm, ...f.exports.cjs, ...f.functions.map((fn) => fn.name)].filter((n) => n && !/^(<anonymous>|anonymous|\(anonymous\))$/.test(n)));
  for (const k of gone) {
    if (moved.some((m) => m.from === k)) continue; const sa = shape(ma.get(k)!); if (sa.size < 3) continue;
    let best: { to: string; alike: number } | undefined;
    for (const t of fresh) { const sb = shape(mb.get(t)!); if (sb.size < 3) continue; const inter = [...sa].filter((x) => sb.has(x)).length; const alike = inter / (sa.size + sb.size - inter); if (alike >= 0.6 && (!best || alike > best.alike)) best = { to: t, alike }; }
    if (best) { renamed.push({ from: k, to: best.to, alike: Math.round(best.alike * 100) / 100 }); fresh.delete(best.to); }
  }
  const paired: [string, JsFile, JsFile][] = [...[...ma].filter(([k]) => mb.has(k)).map(([k, f]) => [k, f, mb.get(k)!] as [string, JsFile, JsFile]), ...moved.map((m) => [m.to, ma.get(m.from)!, mb.get(m.to)!] as [string, JsFile, JsFile]), ...renamed.map((m) => [m.to, ma.get(m.from)!, mb.get(m.to)!] as [string, JsFile, JsFile])];
  const exportsChanged: { file: string; added: string[]; removed: string[]; moduleExports?: [string | undefined, string | undefined] }[] = [];
  for (const [k, fa, fb] of paired) { const d = diff(set([...fa.exports.esm, ...fa.exports.cjs]), set([...fb.exports.esm, ...fb.exports.cjs])); const me = fa.exports.moduleExports !== fb.exports.moduleExports ? [fa.exports.moduleExports, fb.exports.moduleExports] as [string | undefined, string | undefined] : undefined; if (d.added.length || d.removed.length || me) exportsChanged.push({ file: k, ...d, moduleExports: me }); }
  // Functions by name in each pair of files: added, removed, changed (parameters, what it calls, or size by more than a fifth).
  const fnChanges: { file: string; added: string[]; removed: string[]; changed: { name: string; how: string[] }[] }[] = [];
  const named = (f: JsFile) => { const m = new Map<string, JsFunction>(); for (const fn of f.functions) if (fn.name && !/anonymous/.test(fn.name) && !m.has(fn.name)) m.set(fn.name, fn); return m; };
  for (const [k, fa, fb] of paired) {
    if (fa.hash && fa.hash === fb.hash) continue; const x = named(fa), y = named(fb);
    const added = [...y.keys()].filter((n) => !x.has(n)).sort(), removed = [...x.keys()].filter((n) => !y.has(n)).sort(); const changed: { name: string; how: string[] }[] = [];
    for (const [n, f1] of x) { const f2 = y.get(n); if (!f2) continue; const how: string[] = [];
      if (f1.params !== f2.params) how.push(`parameters ${f1.params} → ${f2.params}`);
      const c = diff(new Set(f1.calls), new Set(f2.calls)); if (c.added.length) how.push(`now calls ${c.added.slice(0, 6).join(', ')}`); if (c.removed.length) how.push(`no longer calls ${c.removed.slice(0, 6).join(', ')}`);
      const s1 = f1.end - f1.start, s2 = f2.end - f2.start; if (Math.abs(s2 - s1) > Math.max(40, s1 * 0.2)) how.push(`size ${s1} → ${s2} characters`);
      if (!!f1.async !== !!f2.async) how.push(f2.async ? 'now async' : 'no longer async');
      if (how.length) changed.push({ name: n, how }); }
    if (added.length || removed.length || changed.length) fnChanges.push({ file: k, added, removed, changed });
  }
  const libs = (g: JsGraph) => new Map(g.libraries.map((l) => [l.name, l.version]));
  const la = libs(a), lb = libs(b);
  const files = { added: [...fresh].sort(), removed: gone.filter((k) => !moved.some((m) => m.from === k) && !renamed.some((m) => m.from === k)).sort() };
  const changedFiles = paired.filter(([, fa, fb]) => (fa.hash && fb.hash ? fa.hash !== fb.hash : fa.bytes !== fb.bytes)).map(([k, fa, fb]) => ({ file: k, bytes: [fa.bytes, fb.bytes] }));
  const r = { files, moved, renamed, changedFiles, unchangedFiles: paired.length - changedFiles.length,
    exports: exportsChanged, functionChanges: fnChanges, endpoints: diff(set(a.endpoints.map((e) => e.url)), set(b.endpoints.map((e) => e.url))), routes: diff(set(a.routes), set(b.routes)), env: diff(set(a.env), set(b.env)), packages: diff(set(a.packages), set(b.packages)),
    libraries: [...new Set([...la.keys(), ...lb.keys()])].filter((n) => la.get(n) !== lb.get(n)).map((name) => ({ name, from: la.has(name) ? la.get(name) ?? '?' : undefined, to: lb.has(name) ? lb.get(name) ?? '?' : undefined })),
    webmcp: diff(set(a.webmcp.map((w) => w.name)), set(b.webmcp.map((w) => w.name))),
    functions: { before: a.totals.functions, after: b.totals.functions } };
  return { ...r, summary: summariseGraphChanges(r) };
}
/** One line of what changed between two versions of an app. */
function summariseGraphChanges(r: { files: { added: string[]; removed: string[] }; moved: unknown[]; renamed: unknown[]; changedFiles: unknown[]; unchangedFiles: number; functionChanges: { added: string[]; removed: string[]; changed: unknown[] }[]; endpoints: { added: string[]; removed: string[] }; routes: { added: string[]; removed: string[] }; libraries: unknown[]; webmcp: { added: string[]; removed: string[] }; env: { added: string[]; removed: string[] } }): string {
  const n = (x: number, w: string) => (x ? `${x} ${w}` : ''); const fa = r.functionChanges.reduce((t, f) => t + f.added.length, 0), fr = r.functionChanges.reduce((t, f) => t + f.removed.length, 0), fc = r.functionChanges.reduce((t, f) => t + f.changed.length, 0);
  const parts = [
    [n(r.changedFiles.length, 'file(s) changed'), n(r.files.added.length, 'added'), n(r.files.removed.length, 'removed'), n(r.moved.length, 'moved'), n(r.renamed.length, 'renamed'), `${r.unchangedFiles} unchanged`].filter(Boolean).join(', '),
    fa + fr + fc ? `functions: ${[n(fc, 'changed'), n(fa, 'new'), n(fr, 'gone')].filter(Boolean).join(', ')}` : '',
    r.endpoints.added.length + r.endpoints.removed.length ? `addresses it calls: +${r.endpoints.added.length} −${r.endpoints.removed.length}` : '',
    r.routes.added.length + r.routes.removed.length ? `routes: +${r.routes.added.length} −${r.routes.removed.length}` : '',
    r.env.added.length + r.env.removed.length ? `settings: +${r.env.added.length} −${r.env.removed.length}` : '',
    r.libraries.length ? `${r.libraries.length} librar${r.libraries.length === 1 ? 'y' : 'ies'} changed version` : '',
    r.webmcp.added.length + r.webmcp.removed.length ? `AI agent tools: +${r.webmcp.added.length} −${r.webmcp.removed.length}` : ''].filter(Boolean);
  return parts.join('; ') + '.';
}
