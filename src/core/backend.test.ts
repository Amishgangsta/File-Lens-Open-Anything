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
import { answersFromHar, backendMarkdown, hidePrivate, jsonShape, mapBackend } from './backend';

const script = [
  'self.TURBOPACK=1;fetch("/api/trpc/x");',
  'let m=[{id:"flux-2-pro",name:"Dreamy",provider:"wavespeed",providerModelPath:"wavespeed-ai/flux-2-pro/text-to-image",coinCost:15,enabled:!1},{id:"vivid-2",name:"Vivid",provider:"self-hosted",providerModelPath:"ZImage",coinCost:5}];',
  'let v={"wan-3.0":{...o,costMultiplier:2.5,route:"mulerouter"}};',
  'let r={monthly:19.99,yearly:119.88,yearlyMonthlyRate:9.99,originalMonthly:39.99};',
  'if(![1e3,5e3,2e4].includes(t))throw Error("No dreamcoin amount selected");',
  'let codes=[301,302,303,307,308];let token=1;',
  'pay({provider:"chargebee",items:[]});pay({provider:"nowpayments"});',
].join('\n');

const input = {
  startUrl: 'https://example.ai/',
  requests: [
    { url: 'https://example.ai/', method: 'GET', type: 'Document', status: 200, pageUrl: 'https://example.ai/' },
    { url: 'https://api.example.ai/api/trpc/profile.get,payment.getPromoInfo?batch=1', method: 'GET', type: 'Fetch', status: 200, mimeType: 'application/json', pageUrl: 'https://example.ai/' },
    { url: 'https://example.ai/api/auth/get-session', method: 'GET', type: 'Fetch', status: 200, mimeType: 'application/json', pageUrl: 'https://example.ai/' },
    { url: 'https://example.ai/images?_rsc=abc', method: 'GET', type: 'Fetch', status: 200, mimeType: 'text/x-component', pageUrl: 'https://example.ai/' },
    { url: 'https://example.ai/api/character/12345/like', method: 'POST', type: 'XHR', status: 200, pageUrl: 'https://example.ai/x' },
    { url: 'https://challenges.cloudflare.com/turnstile/v0/api.js', method: 'GET', type: 'Script', pageUrl: 'https://example.ai/' },
    { url: 'https://my.agego.com/x', method: 'GET', type: 'Document', pageUrl: 'https://example.ai/' },
  ],
  scripts: [{ file: 'scripts/static.example.ai/app.js', text: script }],
  answers: [
    { url: 'https://api.example.ai/api/trpc/profile.get,payment.getPromoInfo?batch=1', method: 'GET', status: 200, body: JSON.stringify([{ result: { data: { json: { id: 'u1', email: 'a@b.co', coins: 40 } } } }, { result: { data: { json: { isActive: true, bonuses: { coinPacks: { 5000: 1000 } } } } } }]) },
  ],
};

describe('back-end map', () => {
  const m = mapBackend(input);
  it('lists API calls, splitting tRPC batches, with answer shapes and private values hidden', () => {
    const names = m.api.map((a) => a.name);
    expect(names).toEqual(expect.arrayContaining(['profile.get', 'payment.getPromoInfo', 'GET /api/auth/get-session', 'POST /api/character/:id/like']));
    expect(names.some((n) => n.includes('_rsc') || n.includes('/images'))).toBe(false);
    const profile = m.api.find((a) => a.name === 'profile.get')!;
    expect(profile.answerShape).toBe('{ id: string, email: string, coins: number }');
    expect(profile.sample).toContain('[hidden]');
    expect(profile.sample).not.toContain('a@b.co');
    expect(m.api.find((a) => a.name === 'payment.getPromoInfo')!.answerShape).toContain('isActive: boolean');
  });
  it('leaves out what an advert or a player in a frame of its own asks for', () => {
    const theirs = { url: 'https://api.example.ai/api/advert/count', method: 'POST', type: 'Fetch', status: 200, pageUrl: 'https://example.ai/' };
    const names = (more: object[]) => mapBackend({ ...input, requests: [...input.requests, ...more] as typeof input.requests }).api.map((a) => a.name);
    expect(names([theirs])).toContain('POST /api/advert/count'); expect(names([{ ...theirs, otherFrame: true }])).toEqual(names([]));
  });
  it('finds AI models with providers, routes and costs', () => {
    expect(m.aiModels.find((x) => x.id === 'flux-2-pro')).toMatchObject({ provider: 'wavespeed', model: 'wavespeed-ai/flux-2-pro/text-to-image', cost: 'coinCost 15', enabled: false });
    expect(m.aiModels.find((x) => x.id === 'wan-3.0')).toMatchObject({ route: 'mulerouter', cost: 'costMultiplier 2.5' });
    expect(m.aiProviders.map((p) => p.name)).toEqual(expect.arrayContaining(['wavespeed', 'self-hosted', 'route: mulerouter']));
  });
  it('finds prices, coin packs and payment companies, not status codes', () => {
    expect(m.prices[0].values).toMatchObject({ monthly: 19.99, yearly: 119.88 });
    expect(m.packs).toEqual([expect.objectContaining({ amounts: [1000, 5000, 20000] })]);
    expect(m.services.filter((s) => s.kind === 'payments').map((s) => s.name)).toEqual(['Chargebee', 'NOWPayments (crypto)']);
    expect(m.services.map((s) => s.name)).toEqual(expect.arrayContaining(['Cloudflare Turnstile', 'AgeGO']));
    expect(m.builtWith.map((b) => b.name)).toEqual(expect.arrayContaining(['Turbopack bundles', 'tRPC API']));
  });
  it('writes Markdown with every part', () => {
    const md = backendMarkdown(m);
    for (const h of ['## Its own servers', '## API calls', '## AI providers and routing', '## Prices', '## Outside companies it uses', '## Not visible from outside']) expect(md).toContain(h);
  });
  it('reads JSON answers from a HAR log for the site only', () => {
    const har = { log: { entries: [
      { request: { method: 'GET', url: 'https://example.ai/api/a' }, response: { status: 200, content: { mimeType: 'application/json', text: Buffer.from('{"a":1}').toString('base64'), encoding: 'base64' } } },
      { request: { method: 'GET', url: 'https://other.com/api/b' }, response: { status: 200, content: { mimeType: 'application/json', text: '{}' } } },
    ] } };
    expect(answersFromHar(har, 'https://example.ai/')).toEqual([{ url: 'https://example.ai/api/a', method: 'GET', status: 200, requestBody: undefined, body: '{"a":1}' }]);
  });
  it('shapes and hides', () => {
    expect(jsonShape({ a: [1], b: { c: 'x' } })).toBe('{ a: number[], b: { c: string } }');
    expect(hidePrivate({ token: 'abc', name: 'Bo' })).toEqual({ token: '[hidden]', name: 'Bo' });
    const signedIn = JSON.stringify(hidePrivate({ user: { name: 'someone', image: 'https://lh3.googleusercontent.com/a/x', createdAt: '2026' }, character: { name: 'Arabella' }, author: { displayName: 'pub', avatar: 'https://x.test/a.png' } }));
    expect(signedIn).not.toMatch(/someone|googleusercontent|"pub"|a\.png/);
    expect(signedIn).toContain('Arabella');
  });
});
