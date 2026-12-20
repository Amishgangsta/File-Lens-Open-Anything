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

import { expect, it } from 'vitest';
import manifest from '../package.json';
import { makeEvidence } from '../src/core/evidence';
import { harRecorder } from '../electron/harRecorder';
import { PLAINSIGHT_TYPES as desktop } from '../electron/plainsight';
import { PLAINSIGHT_TYPES as renderer } from '../src/core/plainSightTypes';
import { groupTools, allTools } from './mcp';

it('labels new evidence with the package version', () => {
  const row = makeEvidence({ name: 'test', kind: 'file', sha256: 'test' }, 'read', 'ok', 'fixture');
  expect(row.tool).toBe('File Lens ' + manifest.version);
});

it('offers the same recording extensions on both sides of the bridge', () => {
  for (const name of ['shop.har', 'SHOP.HAR', 'shop.js', 'a.json', 'demo.hpp']) {
    expect(desktop.test(name) && renderer.test(name)).toBe(true);
  }
  expect(renderer.test('shop.har.txt')).toBe(false);
});

it('exports group commands and guide commands for CLI help', () => {
  expect(groupTools(false).map(t => t.cli)).toEqual(['toolsets', 'toolset-enable', 'guide', 'guide-search']);
});

it('includes the helper tools in the group inventory', async () => {
  const listing = await groupTools(false)[0].run({}, () => {}) as { report: { groups: {names: string[]}[] } };
  expect(listing.report.groups.flatMap(g => g.names).sort()).toEqual(allTools().map(t => t.name).sort());
});

it('retains each redirect and the final response exactly once', async () => {
  const recorder = harRecorder(async () => { throw new Error('no body'); });
  const hop = (path: string, timestamp: number, status?: number) => recorder.onMessage('Network.requestWillBeSent', {
    requestId: 'same-id', timestamp, wallTime: timestamp, request: { method: 'GET', url: 'https://example.test/' + path },
    redirectResponse: status ? { status, headers: { Location: '/' + path } } : undefined,
  });
  hop('a', 1); hop('b', 2, 301); hop('c', 3, 302);
  recorder.onMessage('Network.responseReceived', { requestId: 'same-id', response: { status: 200 } });
  const result = await recorder.finish('test');
  expect(result.har.log.entries.map((e: {response: {status: number}}) => e.response.status)).toEqual([301, 302, 200]);
  expect(result.entries).toBe(3);
});
