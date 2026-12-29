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
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { FROM_OUTSIDE, guardReadMode, INSIDE, readsInside, takePutBy, type ReadMode } from './readMode';

type Fn = (event: unknown, ...args: unknown[]) => unknown;
const fakeIpc = () => { const handlers = new Map<string, Fn>(); return { handlers, handle: (ch: string, fn: Fn) => { handlers.set(ch, fn); } }; };
const channelsIn = (file: string, re: RegExp) => [...new Set([...readFileSync(join(__dirname, file), 'utf8').matchAll(re)].map((m) => m[1]))].sort();
const asked = channelsIn('preload.ts', /ipcRenderer\.(?:invoke|send)\('([^']+)'/g), handled = channelsIn('main.ts', /ipcMain\.(?:handle|on)\('([^']+)'/g);
const dir = mkdtempSync(join(tmpdir(), 'fl-clean-')); afterAll(() => rmSync(dir, { recursive: true, force: true }));
const saved = (name: string, capture: object) => { const d = join(dir, name); mkdirSync(d); writeFileSync(join(d, 'capture.json'), JSON.stringify({ startUrl: 'https://example.test/', pages: [], requests: [], scripts: [], cookies: [], ...capture })); return d; };

describe('Deep and Clean room', () => {
  it('has every action the window can ask for on exactly one list, and nothing else', () => {
    const sorted = [...FROM_OUTSIDE, ...Object.keys(INSIDE)];
    expect(asked.length).toBeGreaterThan(160);
    expect(asked.filter((c) => !sorted.includes(c))).toEqual([]); // sort a new action in electron/readMode.ts: what does it read?
    expect(handled.filter((c) => !sorted.includes(c))).toEqual([]);
    expect(sorted.filter((c) => !handled.includes(c))).toEqual([]);
    expect(sorted.filter((c, i) => sorted.indexOf(c) !== i)).toEqual([]);
  });

  it('refuses in Clean room what reads inside, with the reason, and lets the rest through', async () => {
    let mode: ReadMode = 'clean'; const ipc = fakeIpc(); guardReadMode(ipc, () => mode); let ran = 0;
    for (const c of handled) ipc.handle(c, () => { ran++; return { ok: true, result: c }; });
    ipc.handle('some:newAction', () => 'done');
    const call = async (c: string, ...args: unknown[]) => { try { return await ipc.handlers.get(c)!({}, ...args) as { ok: boolean; error?: string }; } catch (e) { return { ok: false, error: (e as Error).message }; } };
    for (const c of Object.keys(INSIDE)) expect((await call(c)).error, c).toMatch(/^Clean room is on: this .+, so it is not done\. Switch to Deep in the title bar to allow it\.$/);
    expect((await call('some:newAction')).error).toMatch(/not on the list/);
    expect((await call('unity:inspect')).error).toContain("reads a Unity game's data"); expect((await call('ai:ask')).ok).toBe(false); expect(ran).toBe(0);
    for (const c of ['website:capture', 'run:record', 'ui:walk', 'notebook:save', 'target:inspectPath', 'builder:start', 'gdb:end']) expect((await call(c)), c).toEqual({ ok: true, result: c });
    expect((await call('device:observe', { trace: false })).ok).toBe(true); expect((await call('device:observe', { trace: true })).error).toMatch(/traces an app/);
    mode = 'deep'; ran = 0;
    for (const c of handled) expect((await call(c)), c).toEqual({ ok: true, result: c });
    expect(ran).toBe(handled.length); expect((await call('some:newAction'))).toBe('done');
  });

  it('uses a saved website capture only when it was made in Clean room', () => {
    const clean = saved('clean', { clean: true }), deep = saved('deep', { clean: false }), old = saved('old', { network: { file: 'network.har', entries: 1, bodies: 1, notSaved: 0 } }), oldClean = saved('old-clean', {});
    for (const c of ['bundle:export', 'ledger:build', 'ledger:forCapture', 'appreport:build']) {
      expect(readsInside(c, [clean]), c).toBeNull(); expect(readsInside(c, [oldClean]), c).toBeNull();
      for (const f of [deep, old, join(dir, 'none'), undefined]) if (f || c !== 'appreport:build') expect(readsInside(c, [f]), c).toMatch(/made in Deep/);
    }
    expect(readsInside('website:compare', [clean, oldClean])).toBeNull(); expect(readsInside('website:compare', [clean, deep])).toMatch(/made in Deep/);
    expect(readsInside('appreport:build', [clean, ['/x/screen.PNG']])).toBeNull(); expect(readsInside('appreport:build', [null, ['/x/screen.png', '/x/site.har']])).toMatch(/chosen files/);
    expect(readsInside('ledger:claim', ['no such ledger'])).toMatch(/ledger/);
    // Somebody else's capture can say what it likes: what is in it decides.
    for (const [i, x] of [{ scripts: [{}] }, { network: {} }, { fonts: [{}] }, { pages: [{ runtime: {} }] }, { pages: [{ inlineScripts: 2 }] }].entries()) expect(readsInside('bundle:export', [saved(`says-${i}`, { clean: true, ...x })]), JSON.stringify(x)).toMatch(/made in Deep/);
  });

  it('checks a build only when it never was in Deep', () => {
    const b = (name: string, request: object) => { const d = join(dir, name); mkdirSync(d); writeFileSync(join(d, 'REQUEST.json'), JSON.stringify(request)); return d; };
    for (const c of ['rebuild:check', 'rebuild:matchRounds']) { expect(readsInside(c, [b(`${c}-clean`, { cleanRoom: true })])).toBeNull(); for (const f of [b(`${c}-deep`, { cleanRoom: false }), b(`${c}-old`, {}), join(dir, 'none')]) expect(readsInside(c, [f])).toMatch(/worked on in Deep/); }
  });

  it('does not give an answer any more once Clean room is on, not even what went wrong', async () => {
    let mode: ReadMode = 'deep'; const ipc = fakeIpc(); guardReadMode(ipc, () => mode); const turned = (answer: () => unknown) => () => { mode = 'clean'; return answer(); };
    const refused = { ok: false, error: expect.stringMatching(/^This .+, and Clean room was turned on before it was done\. So its answer is not shown: start it again in Deep\.$/) };
    ipc.handle('code:function', turned(() => ({ ok: true, result: 'inside' }))); expect(await ipc.handlers.get('code:function')!({})).toEqual(refused);
    mode = 'deep'; ipc.handle('java:source', turned(() => { throw new Error('no class named inside.Secret'); })); expect(await ipc.handlers.get('java:source')!({})).toEqual(refused);
    mode = 'deep'; ipc.handle('target:readRange', turned(() => 'inside')); await expect(ipc.handlers.get('target:readRange')!({})).rejects.toThrow(/^This .+ its answer is not shown/);
    mode = 'deep'; ipc.handle('notebook:save', turned(() => 'saved')); expect(await ipc.handlers.get('notebook:save')!({})).toBe('saved');
  });

  it('looks once more, the way Clean room allows, when a quick look was begun in Deep', async () => {
    let mode: ReadMode = 'deep'; const ipc = fakeIpc(), seen: ReadMode[] = []; guardReadMode(ipc, () => mode);
    for (const c of ['target:inspectPath', 'target:inspectUrl']) {
      mode = 'deep'; seen.length = 0; ipc.handle(c, () => { const now = mode; seen.push(now); mode = 'clean'; return { ok: true, result: now }; });
      expect(await ipc.handlers.get(c)!({}), c).toEqual({ ok: true, result: 'clean' }); expect(seen).toEqual(['deep', 'clean']);
      expect(await ipc.handlers.get(c)!({}), c).toEqual({ ok: true, result: 'clean' }); expect(seen).toEqual(['deep', 'clean', 'clean']);
    }
  });

  it('puts a website scan begun in Deep by until Deep is on again', async () => {
    let mode: ReadMode = 'deep'; const ipc = fakeIpc(); guardReadMode(ipc, () => mode); const scan = () => ipc.handlers.get('website:capture')!({}), held = () => ipc.handlers.get('website:held')!({});
    ipc.handle('website:held', () => takePutBy('website:capture'));
    ipc.handle('website:capture', () => { mode = 'clean'; return { ok: true, result: { scripts: ['inside'] } }; });
    const now = await scan(); expect(now).toMatchObject({ ok: false, later: true }); expect(JSON.stringify(now)).not.toContain('inside');
    expect(await held()).toMatchObject({ ok: false, error: expect.stringMatching(/^Clean room is on/) }); // not lost by asking too early
    mode = 'deep'; expect(await held()).toEqual({ ok: true, result: { scripts: ['inside'] } }); expect(await held()).toEqual({ ok: false, error: 'Nothing is waiting.' });
    // What went wrong in it waits too, and a new scan takes the place of one nobody asked for.
    ipc.handle('website:capture', () => { mode = 'clean'; throw new Error('inside the site'); }); expect(await scan()).toMatchObject({ ok: false, later: true });
    mode = 'deep'; await expect(held()).rejects.toThrow('inside the site');
    ipc.handle('website:capture', () => { mode = 'clean'; return { ok: true, result: 1 }; }); await scan(); ipc.handle('website:capture', () => ({ ok: true, result: 2 }));
    expect(await scan()).toEqual({ ok: true, result: 2 }); mode = 'deep'; expect(await held()).toEqual({ ok: false, error: 'Nothing is waiting.' });
  });

  it('takes the back end out of a survey itself, whoever answers and whatever the survey says about itself', async () => {
    let mode: ReadMode = 'deep'; const ipc = fakeIpc(); guardReadMode(ipc, () => mode); const ask = (c: string) => ipc.handlers.get(c)!({}, 'x', 3);
    const backend = { builtWith: [] as string[], apiCalls: 1, apiGroups: 1, aiProviders: [], aiModels: 0, payments: [], prices: [], packs: [], markdown: '# Back end\n- **Stripe** (scripts/site/secret.js)' };
    const made = { startUrl: 'https://e.ai/', level: 3, at: '', sitemaps: [], totalPages: 1, languages: {}, rows: [], notes: ['one'], backend };
    for (const c of ['survey:run', 'survey:load']) {
      for (const result of [made, { ...made, clean: true }, { ...made, clean: true, backend: { ...backend, markdown: 'x', builtWith: ['Next.js'] } }]) {
        const answer = { ok: true, result }; ipc.handle(c, () => { mode = 'clean'; return answer; }); mode = 'deep'; const got = await ask(c) as { result: typeof made };
        expect([got.result.backend, got.result.notes], c).toEqual([undefined, ['one', expect.stringMatching(/^Clean room is on/)]]); expect(await ask(c)).toEqual(got); // begun in Clean room as well
        ipc.handle(c, () => answer); mode = 'deep'; expect(await ask(c)).toBe(answer); // Deep has all of it
      }
      // What was worked out from the requests alone is kept apart, and only that is shown: by its own name, never by what it looks like.
      const outside = { ...backend, markdown: '# Back end\nPOST /api/pay' }, inClean = { ok: true, result: { ...made, clean: true, backend: outside, backendOutside: outside } }, inDeep = { ok: true, result: { ...made, backendOutside: outside } };
      ipc.handle(c, () => inClean); mode = 'clean'; expect(await ask(c)).toEqual(inClean);
      ipc.handle(c, () => inDeep); expect(await ask(c)).toMatchObject({ ok: true, result: { backend: outside, notes: ['one', expect.stringMatching(/requests alone/)] } }); mode = 'deep'; expect(await ask(c)).toBe(inDeep); mode = 'clean';
      ipc.handle(c, () => ({ ok: false, error: 'no' })); expect(await ask(c)).toEqual({ ok: false, error: 'no' });
    }
  });

  it('keeps the steps of what was begun in Deep to itself while Clean room is on', async () => {
    let mode: ReadMode = 'deep'; const ipc = fakeIpc(); guardReadMode(ipc, () => mode);
    const run = async (channel: string, begun: ReadMode, ...args: unknown[]) => {
      const got: unknown[] = [], sender = { id: 7, isDestroyed() { return this !== sender; }, send(...x: unknown[]) { got.push(x); } }; mode = begun;
      ipc.handle(channel, (e) => { const { sender: to } = e as { sender: typeof sender }; expect([to.id, to.isDestroyed()]).toEqual([7, false]); for (const [m, n] of [['deep', 1], ['clean', 2], ['clean', 3], ['deep', 4]] as const) { mode = m; to.send('step', n); } mode = 'deep'; return { ok: true }; });
      await ipc.handlers.get(channel)!({ sender }, ...args); return got.map((x) => (x as unknown[])[1]);
    };
    for (const c of ['website:capture', 'survey:run', 'code:decompile', 'ai:ask']) expect(await run(c, 'deep'), c).toEqual([1, 4]);
    expect(await run('device:observe', 'deep', { trace: true })).toEqual([1, 4]); expect(await run('device:observe', 'deep', {})).toEqual([1, 2, 3, 4]);
    for (const c of ['website:capture', 'survey:run']) expect(await run(c, 'clean'), c).toEqual([1, 2, 3, 4]); // begun in Clean room: from outside all the way
    expect(await run('engines:install', 'deep')).toEqual([1, 2, 3, 4]);
  });
});
