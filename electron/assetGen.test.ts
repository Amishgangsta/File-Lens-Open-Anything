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
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { generateImage, generateModel, readBudget, setBudgetLimit, outputPath } from './assetGen';
import { assetTools } from '../agent/assetTools';

// A 1x1 PNG and a minimal GLB, served by the stand-in provider below.
function png(): Buffer {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.from([0, 200, 80, 40]))), chunk('IEND', Buffer.alloc(0))]);
}
function glb(): Buffer {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' } }).padEnd(28, ' '));
  const h = Buffer.alloc(20);
  h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + json.length, 8); h.writeUInt32LE(json.length, 12); h.write('JSON', 16);
  return Buffer.concat([h, json]);
}

/** Records requests and answers like the documented APIs (fal queue, OpenAI images, Meshy tasks). */
type Seen = { method: string; url: string; auth?: string; body?: Record<string, unknown> };
let server: Server, base = '', seen: Seen[] = [];
const polls = new Map<string, number>();
beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body });
      const send = (code: number, obj: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const u = req.url!;
      if (u === '/files/out.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png()); return; }
      if (u === '/files/out.glb') { res.writeHead(200, { 'content-type': 'model/gltf-binary' }); res.end(glb()); return; }
      if (req.headers.authorization?.includes('bad-key')) return send(401, { detail: 'Invalid key' });
      // fal.ai queue
      const fal = /^\/fal\/(fal-ai\/nano-banana-pro|tripo3d\/h3\.1\/(text|image)-to-3d)$/.exec(u);
      if (fal && req.method === 'POST') {
        const app = fal[1].split('/').slice(0, 2).join('/');
        const id = `req-${seen.length}`;
        return send(200, { request_id: id, status_url: `${base}/fal/${app}/requests/${id}/status`, response_url: `${base}/fal/${app}/requests/${id}`, cancel_url: `${base}/fal/${app}/requests/${id}/cancel`, queue_position: 0 });
      }
      const st = /^\/fal\/([^/]+\/[^/]+)\/requests\/([^/]+)\/status$/.exec(u);
      if (st) { const n = (polls.get(st[2]) ?? 0) + 1; polls.set(st[2], n); return send(200, n < 2 ? { status: 'IN_QUEUE', queue_position: 1 } : { status: 'COMPLETED', metrics: { inference_time: 1 } }); }
      const result = /^\/fal\/([^/]+\/[^/]+)\/requests\/([^/]+)$/.exec(u);
      if (result) {
        if (result[1] === 'fal-ai/nano-banana-pro') return send(200, { images: [{ url: `${base}/files/out.png`, content_type: 'image/png', width: 1, height: 1 }], description: '' });
        return send(200, { model_mesh: { url: `${base}/files/out.glb`, file_name: 'model.glb' }, model_urls: { glb: { url: `${base}/files/out.glb` } }, task_id: 't1' });
      }
      // OpenAI
      if (u === '/openai/v1/images/generations') return send(200, { created: 1, data: [{ b64_json: png().toString('base64') }], output_format: 'png' });
      // Meshy
      if (u === '/meshy/openapi/v2/text-to-3d' && req.method === 'POST') return send(200, { result: 'task-1' });
      if (u === '/meshy/openapi/v2/text-to-3d/task-1') { const n = (polls.get('meshy') ?? 0) + 1; polls.set('meshy', n); return send(200, n < 2 ? { id: 'task-1', status: 'IN_PROGRESS', progress: 40 } : { id: 'task-1', status: 'SUCCEEDED', progress: 100, model_urls: { glb: `${base}/files/out.glb` }, task_error: null }); }
      send(404, { detail: `no route ${u}` });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  base = `http://127.0.0.1:${port}`;
  process.env.FILELENS_FAL_BASE = `${base}/fal`;
  process.env.FILELENS_OPENAI_BASE = `${base}/openai`;
  process.env.FILELENS_MESHY_BASE = `${base}/meshy`;
});
afterAll(() => { server.close(); delete process.env.FILELENS_FAL_BASE; delete process.env.FILELENS_OPENAI_BASE; delete process.env.FILELENS_MESHY_BASE; });

let project = '';
beforeEach(() => { seen = []; polls.clear(); project = mkdtempSync(join(tmpdir(), 'fl-assets-')); setBudgetLimit(project, 2); });
const o = (keys: Record<string, string>, extra: Record<string, unknown> = {}) => ({ projectDir: project, keys, pollMs: 5, ...extra });

describe('image and 3D generation (stand-in provider following the documented APIs)', () => {
  it('fal.ai image: queue submit, status polling, result, download; budget charged', async () => {
    const r = await generateImage({ prompt: 'a mossy stone texture, top-down, soft light', saveAs: 'public/textures/stone.png', shape: 'wide' }, o({ fal: 'k1' }));
    expect(r).toMatchObject({ relative: 'public/textures/stone.png', provider: 'fal', costUsd: 0.15, budget: { spentUsd: 0.15, leftUsd: 1.85 } });
    expect(readFileSync(join(project, 'app/public/textures/stone.png')).subarray(1, 4).toString()).toBe('PNG');
    const submit = seen.find((x) => x.method === 'POST')!;
    expect(submit).toMatchObject({ url: '/fal/fal-ai/nano-banana-pro', auth: 'Key k1', body: { prompt: 'a mossy stone texture, top-down, soft light', num_images: 1, aspect_ratio: '16:9', output_format: 'png', resolution: '1K' } });
    expect(seen.filter((x) => x.url.endsWith('/status')).length).toBe(2);
    expect(readBudget(project).log).toEqual([expect.objectContaining({ kind: 'image', provider: 'fal', file: 'public/textures/stone.png', costUsd: 0.15 })]);
  });

  it('OpenAI image: model, size and base64 result', async () => {
    const r = await generateImage({ prompt: 'a calm blue gradient background', saveAs: 'bg.png', shape: 'tall', provider: 'openai' }, o({ openai: 'sk-test' }));
    expect(r.provider).toBe('openai');
    expect(seen[0]).toMatchObject({ url: '/openai/v1/images/generations', auth: 'Bearer sk-test', body: { model: 'gpt-image-2', size: '1024x1536', n: 1, output_format: 'png' } });
  });

  it('fal.ai Tripo model from text and from a project picture; GLB saved', async () => {
    const r = await generateModel({ prompt: 'a small wooden crate with iron corners', saveAs: 'public/models/crate.glb', faces: 900 }, o({ fal: 'k1' }));
    expect(r).toMatchObject({ relative: 'public/models/crate.glb', costUsd: 0.5 });
    expect(readFileSync(join(project, 'app/public/models/crate.glb')).subarray(0, 4).toString()).toBe('glTF');
    expect(seen.find((x) => x.method === 'POST')).toMatchObject({ url: '/fal/tripo3d/h3.1/text-to-3d', body: { prompt: 'a small wooden crate with iron corners', texture: true, pbr: true, face_limit: 900 } });
    seen = [];
    await generateImage({ prompt: 'a red lantern, product shot', saveAs: 'ref/lantern.png' }, o({ fal: 'k1' }));
    seen = [];
    await generateModel({ image: 'app/ref/lantern.png', saveAs: 'lantern.glb', textured: false }, o({ fal: 'k1' }));
    const sub = seen.find((x) => x.method === 'POST')!;
    expect(sub.url).toBe('/fal/tripo3d/h3.1/image-to-3d');
    expect(String(sub.body!.image_url)).toMatch(/^data:image\/png;base64,iVBOR/);
    expect(sub.body).toMatchObject({ texture: false, pbr: false });
    expect(readBudget(project).spentUsd).toBe(0.5 + 0.15 + 0.4);
  });

  it('Meshy model: preview task polled until SUCCEEDED', async () => {
    const r = await generateModel({ prompt: 'a low-poly pine tree', saveAs: 'tree.glb', provider: 'meshy' }, o({ meshy: 'msy' }));
    expect(r.provider).toBe('meshy');
    expect(seen[0]).toMatchObject({ url: '/meshy/openapi/v2/text-to-3d', auth: 'Bearer msy', body: { mode: 'preview', prompt: 'a low-poly pine tree', target_formats: ['glb'] } });
    expect(seen.filter((x) => x.url === '/meshy/openapi/v2/text-to-3d/task-1').length).toBe(2);
  });

  it('refuses over budget, outside app/, the original\'s name, and reports a bad key', async () => {
    setBudgetLimit(project, 0.1);
    await expect(generateImage({ prompt: 'a tree', saveAs: 'a.png' }, o({ fal: 'k' }))).rejects.toThrow(/Over the asset budget/);
    expect(seen).toHaveLength(0);
    setBudgetLimit(project, 5);
    expect(() => outputPath(project, '../escape.png', ['.png'])).toThrow(/inside app/);
    expect(() => outputPath(project, '/etc/x.png', ['.png'])).toThrow(/relative/);
    expect(() => outputPath(project, 'x.jpg', ['.png'])).toThrow(/\.png/);
    await expect(generateImage({ prompt: 'a tree', saveAs: 'a.png' }, o({ fal: 'bad-key' }))).rejects.toThrow(/401\) — check the API key/);
    await expect(generateImage({ prompt: 'a tree', saveAs: 'a.png' }, o({}))).rejects.toThrow(/No image provider key/);
    await expect(generateModel({ prompt: 'a tree', saveAs: 'a.glb' }, o({ openai: 'x' }))).rejects.toThrow(/No 3D provider key/);
    expect(existsSync(join(project, 'app/a.png'))).toBe(false);
    expect(readBudget(project).spentUsd).toBe(0);
  });

  it('the builder\'s tools are fixed to one project', async () => {
    process.env.FAL_KEY = 'k-env';
    try {
      const tools = assetTools({ projectDir: project, avoidNames: ['Acme Paint'] });
      expect(tools.map((t) => t.name)).toEqual(['generate_image', 'generate_model', 'asset_budget']);
      expect(JSON.stringify(tools[0].inputSchema)).not.toContain('"project"');
      const r = await tools[0].run({ prompt: 'a paint bucket icon, flat style', save_as: 'icon.png', project: '/tmp/elsewhere' }, () => {}) as { file: string };
      expect(r.file).toBe(join(project, 'app', 'icon.png'));
      expect(await tools[2].run({}, () => {})).toMatchObject({ limitUsd: 2, spentUsd: 0.15, keys: { fal: true } });
    } finally { delete process.env.FAL_KEY; rmSync(project, { recursive: true, force: true }); }
  });
});
