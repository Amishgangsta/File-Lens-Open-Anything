/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON-RPC replies */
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
import { test, vi } from 'vitest';

// Drive images, unpacking and virus scans are slow when the whole suite runs at once.
vi.setConfig({ testTimeout: 300_000 });
import assert from 'node:assert/strict';
import { handle } from '../mcp';
import { registerBuiltins } from '../plugins/index';
registerBuiltins();

test('MCP: initialize, list tools, call a tool, unknown method', async () => {
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) as any;
  assert.equal(init.result.serverInfo.name, 'deeplens');
  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) as any;
  assert.ok(list.result.tools.length >= 10);
  const plugins = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'deeplens_plugins', arguments: {} } }) as any;
  assert.ok(JSON.parse(plugins.result.content[0].text).some((p: any) => p.id === 'secrets-scan'));
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), undefined);
  const bad = await handle({ jsonrpc: '2.0', id: 4, method: 'nope' }) as any;
  assert.equal(bad.error.code, -32601);
});
