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
import { compareEndpoints, endpointKey, matchRuntimeCode, scriptPath, summariseWatch, type RuntimeWatch } from './jsRuntime';

const s = (scriptId: string, url: string, sha256?: string) => ({ scriptId, url, length: 10, lines: 1, sha256, at: 0 });
describe('JavaScript while it runs', () => {
  it('turns script addresses into paths', () => {
    expect(scriptPath('file:///home/a/app/main.js')).toBe('home/a/app/main.js');
    expect(scriptPath('https://x.example/assets/app.js?v=3')).toBe('assets/app.js');
    expect(scriptPath('webpack://shop/./src/a.ts')).toBe('./src/a.ts');
  });
  it('matches what ran with the files', () => {
    const r = matchRuntimeCode({ scripts: [s('1', 'file:///p/app.js', 'aaa'), s('2', 'file:///p/lib.js', 'zzz'), s('3', '', 'eee'), s('4', 'node:fs'), s('5', 'https://cdn.example/extra.js', 'fff')] },
      [{ path: 'app.js', sha256: 'aaa' }, { path: 'lib.js', sha256: 'bbb' }, { path: 'unused.js', sha256: 'ccc' }]);
    expect(r.rows.map((x) => x.status)).toEqual(['same code', 'different code', 'not loaded']);
    expect(r.onlyAtRuntime.map((x) => x.url)).toEqual(['https://cdn.example/extra.js']);
    expect(r.totals).toMatchObject({ sameCode: 1, differentCode: 1, notLoaded: 1, onlyAtRuntime: 1, runtimeInternal: 2 });
  });
  it('reads addresses from code and traffic alike', () => {
    expect(endpointKey('`/api/users/${id}/posts`')).toEqual({ template: '/api/users/{x}/posts' });
    expect(endpointKey('/api/users/:id')).toEqual({ template: '/api/users/{x}' });
    expect(endpointKey('https://api.example/v1/items/42?x=1')).toEqual({ host: 'api.example', template: '/v1/items/{x}' });
    expect(endpointKey("'/api/items/'")).toEqual({ template: '/api/items', prefix: true });
    expect(endpointKey('${…}/api/items/${…}')).toEqual({ template: '/api/items/{x}' });
    expect(endpointKey('logo.png')).toBeNull();
  });
  it('compares code addresses with requests made', () => {
    const r = compareEndpoints([{ url: '/api/users/${id}', file: 'a.js', line: 1 }, { url: 'https://api.example/v1/items/', file: 'a.js', line: 2 }, { url: '/api/never', file: 'a.js', line: 3 }, { url: '/api/users/${id}', file: 'b.js', line: 9 }],
      [{ method: 'GET', url: 'http://localhost:3000/api/users/7' }, { url: 'https://api.example/v1/items/9/tags' }, { method: 'POST', url: 'https://other.example/track' }, { url: 'http://localhost:3000/' }, { url: 'http://localhost:3000/app.js' }]);
    expect(r.confirmed.map((c) => c.static)).toEqual(['/api/users/${id}', 'https://api.example/v1/items/']);
    expect(r.staticOnly.map((c) => c.static)).toEqual(['/api/never']);
    expect(r.observedOnly).toEqual([{ request: 'POST other.example/track', count: 1 }]);
    expect(r.totals).toMatchObject({ static: 3, pageAndFileLoads: 2 });
  });
  it('summarises a watch, keeping replayed log lines apart', () => {
    const w: RuntimeWatch = { endpoint: '127.0.0.1:1', target: { id: '1', type: 'node', title: 'app', url: 'file:///app.js' }, started: '', seconds: 2, coverageOn: true, contexts: [], scripts: [s('1', 'file:///app.js'), s('2', 'node:fs')],
      console: [{ type: 'log', text: 'old', at: -1 }, { type: 'log', text: 'new', at: 5 }], earlierConsole: 1, exceptions: [], requests: [], websockets: [], coverage: [{ url: 'file:///app.js', functions: 3, ran: 2, ranNames: [], notRun: [] }], notes: [] };
    expect(summariseWatch(w)).toEqual(['node "app" watched 2 s: 2 script(s) loaded (1 of the program\'s own, 1 built-in), 0 context(s), 1 log line(s) (+1 from before the watch), 0 error(s), 0 request(s), 0 WebSocket(s).', 'Functions that ran: 2 of 3 listed, in 1 script(s).']);
  });
});
