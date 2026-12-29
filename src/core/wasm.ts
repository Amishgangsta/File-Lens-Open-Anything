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
 * WebAssembly modules: imports (what the host must provide), exports (what the module
 * offers), functions, memory, data, custom sections (debug names, producers: language and
 * compiler, source maps) and text in the data segments.
 */
import { scanSecrets } from './secrets';

export type WasmReport = {
  version: number;
  imports: Array<{ module: string; name: string; kind: string }>;
  exports: Array<{ name: string; kind: string }>;
  functions: number;
  codeBytes: number;
  memory?: { min: number; max?: number; imported: boolean };
  dataSegments: number;
  dataBytes: number;
  startFunction: boolean;
  customSections: string[];
  producers: Record<string, string[]>;
  hasDebugNames: boolean;
  sourceMapUrl?: string;
  urls: string[];
  findings: Array<{ id: string; severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string; locations: string[] }>;
};

const KIND = ['function', 'table', 'memory', 'global', 'tag'];

export function inspectWasm(b: Uint8Array): WasmReport {
  if (b.length < 8 || b[0] !== 0 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6d) throw new Error('Not a WebAssembly module.');
  let o = 8;
  const leb = (): number => { let r = 0, shift = 0, x; do { x = b[o++]; r += (x & 0x7f) * 2 ** shift; shift += 7; } while (x & 0x80 && o < b.length); return r; };
  const name = (): string => { const n = leb(); const s = new TextDecoder().decode(b.subarray(o, o + n)); o += n; return s; };
  const limits = () => { const f = b[o++]; const min = leb(); const max = f & 1 ? leb() : undefined; return { min, max }; };
  const skipType = () => { o++; };
  const r: WasmReport = { version: b[4] | (b[5] << 8), imports: [], exports: [], functions: 0, codeBytes: 0, dataSegments: 0, dataBytes: 0, startFunction: false, customSections: [], producers: {}, hasDebugNames: false, urls: [], findings: [] };
  let importedFuncs = 0;
  const dataText: string[] = [];
  while (o < b.length) {
    const id = b[o++];
    const size = leb();
    const end = o + size;
    if (end > b.length) break;
    try {
      if (id === 0) {
        const n = name();
        r.customSections.push(n);
        if (n === 'name') r.hasDebugNames = true;
        if (n === 'sourceMappingURL') r.sourceMapUrl = name();
        if (n === 'producers') {
          const fields = leb();
          for (let i = 0; i < fields; i++) {
            const field = name();
            const count = leb();
            for (let k = 0; k < count; k++) { const tool = name(); const ver = name(); (r.producers[field] ??= []).push(ver ? `${tool} ${ver}` : tool); }
          }
        }
      } else if (id === 2) {
        const n = leb();
        for (let i = 0; i < n; i++) {
          const module = name(), field = name(), kind = b[o++];
          r.imports.push({ module, name: field, kind: KIND[kind] ?? `kind ${kind}` });
          if (kind === 0) { leb(); importedFuncs++; } else if (kind === 1) { skipType(); limits(); } else if (kind === 2) { r.memory = { ...limits(), imported: true }; } else if (kind === 3) { skipType(); o++; } else if (kind === 4) { o++; leb(); }
        }
      } else if (id === 3) r.functions = leb() + importedFuncs * 0;
      else if (id === 5) { const n = leb(); if (n) r.memory = { ...limits(), imported: false }; }
      else if (id === 7) { const n = leb(); for (let i = 0; i < n; i++) { const nm = name(); const kind = b[o++]; leb(); r.exports.push({ name: nm, kind: KIND[kind] ?? `kind ${kind}` }); } }
      else if (id === 8) r.startFunction = true;
      else if (id === 10) r.codeBytes = size;
      else if (id === 11) {
        r.dataSegments = leb();
        r.dataBytes = size;
        dataText.push(new TextDecoder('latin1').decode(b.subarray(o, Math.min(end, o + 8 * 1024 * 1024))));
      }
    } catch { /* a malformed section ends the walk below */ }
    o = end;
  }
  const text = dataText.join('\n');
  r.urls = [...new Set(text.match(/https?:\/\/[\w.-]+(?::\d+)?(?:\/[\w./%?&=+#~-]*)?/g) ?? [])].slice(0, 100);

  const imp = (re: RegExp) => r.imports.filter((i) => re.test(`${i.module}.${i.name}`)).map((i) => `${i.module}.${i.name}`);
  const wasi = imp(/^wasi_/);
  if (wasi.length) r.findings.push({ id: 'wasm-wasi', severity: 'info', title: `Uses WASI system calls (${wasi.length})`, detail: 'The module expects a WASI host: files, clocks, environment and sometimes sockets.', locations: wasi.slice(0, 15) });
  const sockets = imp(/sock_|socket|connect/i);
  if (sockets.length) r.findings.push({ id: 'wasm-network', severity: 'low', title: 'Asks the host for network access', detail: 'Imports socket-like functions.', locations: sockets });
  const evalLike = imp(/eval|Function|emscripten_run_script/i);
  if (evalLike.length) r.findings.push({ id: 'wasm-eval', severity: 'medium', title: 'Can make the host run JavaScript', detail: 'Imports a function that evaluates script text (for example emscripten_run_script).', locations: evalLike });
  if (/cryptonight|coinhive|stratum\+tcp|xmrig|monero/i.test(text)) r.findings.push({ id: 'wasm-miner', severity: 'high', title: 'Looks like a cryptocurrency miner', detail: 'Mining-related words were found in the module\'s data.', locations: (text.match(/cryptonight|coinhive|stratum\+tcp[^\s"]*|xmrig|monero/gi) ?? []).slice(0, 5) });
  for (const s of scanSecrets(text, 10).filter((x) => x.patternId !== 'generic-cred')) r.findings.push({ id: `wasm-secret-${s.patternId}`, severity: s.severity, title: `Embedded secret: ${s.label}`, detail: 'Inside the module\'s data, readable by anyone with the file.', locations: [s.match] });
  if (r.sourceMapUrl) r.findings.push({ id: 'wasm-sourcemap', severity: 'info', title: 'Points to a source map', detail: 'The source map may contain the original source code.', locations: [r.sourceMapUrl] });
  if (r.urls.length) r.findings.push({ id: 'wasm-urls', severity: 'info', title: `Web addresses inside (${r.urls.length})`, detail: 'Addresses found in the data segments.', locations: r.urls.slice(0, 10) });
  return r;
}
