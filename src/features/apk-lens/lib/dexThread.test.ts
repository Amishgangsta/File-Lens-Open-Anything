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
import { dexThread } from './dexThread';
import type { DexFileSummary } from '../types/apkTypes';

type Fake = { posted: { name: string }[]; ended: number; postMessage: (m: { name: string }) => void; terminate: () => void; onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: ErrorEvent) => void) | null };
const fake = (on: (t: Fake, m: { name: string }) => void): Fake => { const t: Fake = { posted: [], ended: 0, onmessage: null, onerror: null, terminate: () => { t.ended++; }, postMessage: (m) => { t.posted.push(m); on(t, m); } }; return t; };
const bad = new TextEncoder().encode('not a dex file').buffer as ArrayBuffer;

describe('reading Android code on a second thread', () => {
  it('gives back what the thread answers, one file at a time, and stops the thread at the end', async () => {
    const t = fake((x, m) => queueMicrotask(() => x.onmessage?.({ data: { fileName: m.name, status: 'decoded' } } as unknown as MessageEvent<DexFileSummary>)));
    const dex = dexThread(() => t as never);
    expect((await dex.read(bad, 'classes.dex')).fileName).toBe('classes.dex'); expect((await dex.read(bad, 'classes2.dex')).fileName).toBe('classes2.dex');
    expect(bad.byteLength).toBeGreaterThan(0); // the window still has the bytes
    dex.end(); expect(t.ended).toBe(1);
  });
  it('does the work in the window when there is no thread or it breaks', async () => {
    const none = dexThread(() => { throw new Error('no threads here'); });
    const here = await none.read(bad, 'classes.dex'); expect(here.status).not.toBe('decoded');
    const t = fake((x) => queueMicrotask(() => x.onerror?.({ preventDefault() {} } as ErrorEvent)));
    const dex = dexThread(() => t as never);
    expect(await dex.read(bad, 'classes.dex')).toEqual(here); expect(t.ended).toBe(1);
    expect(await dex.read(bad, 'classes.dex')).toEqual(here); expect(t.posted).toHaveLength(1); // a broken thread is not asked again
  });
});
