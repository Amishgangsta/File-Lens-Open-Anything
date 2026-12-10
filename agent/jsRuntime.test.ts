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
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listRuntimeTargets, loopbackEndpoint, watchRuntime } from './jsRuntime';

const dir = mkdtempSync(join(tmpdir(), 'fl-jswatch-'));
let child: ChildProcess; let endpoint = '';
beforeAll(async () => {
  writeFileSync(join(dir, 'lib.js'), 'exports.double = (n) => n * 2;\n');
  writeFileSync(join(dir, 'app.js'), `const http = require('node:http'); const lib = require('./lib.js');
const srv = http.createServer((q, r) => r.end('ok')).listen(0, '127.0.0.1', () => {
  let n = 0; setInterval(() => { n++; console.log('tick', lib.double(n)); http.get('http://127.0.0.1:' + srv.address().port + '/api/items/' + n, (r) => r.resume()); }, 150);
});\n`);
  child = spawn(process.execPath, ['--inspect=127.0.0.1:0', '--experimental-network-inspection', join(dir, 'app.js')], { stdio: ['ignore', 'ignore', 'pipe'] });
  endpoint = await new Promise<string>((ok, bad) => { let e = ''; child.stderr!.on('data', (d) => { e += String(d); const m = /ws:\/\/(127\.0\.0\.1:\d+)\//.exec(e); if (m) ok(m[1]); }); setTimeout(() => bad(new Error(`no inspector: ${e}`)), 10000); });
});
afterAll(() => { child?.kill(); rmSync(dir, { recursive: true, force: true }); });

describe('watching a running Node program', () => {
  it('refuses inspectors on other computers', () => {
    expect(loopbackEndpoint(9229)).toBe('127.0.0.1:9229');
    expect(() => loopbackEndpoint('192.168.1.5:9229')).toThrow(/only an inspector on this computer/);
  });
  it('lists the program and watches it: scripts saved, logs, requests, coverage', async () => {
    const l = await listRuntimeTargets(endpoint);
    expect(l.targets[0]).toMatchObject({ type: 'node' }); expect(l.targets[0].url).toMatch(/app\.js$/);
    const w = await watchRuntime(endpoint, { seconds: 1.5, coverage: true, out: join(dir, 'watch') });
    const own = w.scripts.filter((s) => s.url.startsWith('file://'));
    expect(own.map((s) => s.url.split('/').pop()).sort()).toEqual(['app.js', 'lib.js']);
    expect(own.every((s) => s.sha256 && s.file)).toBe(true);
    expect(w.console.filter((c) => c.at >= 0).length).toBeGreaterThanOrEqual(3);
    expect(w.console.every((c) => c.text.startsWith('tick'))).toBe(true);
    expect(w.requests.some((r) => /\/api\/items\/\d+$/.test(r.url) && r.status === 200)).toBe(true);
    expect(w.coverage?.find((c) => c.url.endsWith('lib.js'))?.ran).toBe(1);
    expect(w.folder).toBe(join(dir, 'watch'));
  });
});
