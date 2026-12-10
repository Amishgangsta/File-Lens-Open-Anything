import { describe, expect, it } from 'vitest';
import { cleanRoomRefusal, DEEP_ONLY, guardReadMode, readsInside, type ReadMode } from './readMode';

function fakeIpc() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return { handlers, handle(ch: string, fn: (event: unknown, ...args: unknown[]) => unknown) { handlers.set(ch, fn); } };
}

describe('Deep / Clean room', () => {
  it('in clean room, actions that read inside a target are refused with the reason; outside-only actions run', async () => {
    const ipc = fakeIpc();
    let mode: ReadMode = 'clean';
    guardReadMode(ipc, () => mode);
    ipc.handle('code:decompile', () => 'pseudocode');
    ipc.handle('website:capture', () => 'pictures');
    ipc.handle('device:observe', (_e, req) => `watched${(req as { trace?: boolean }).trace ? ' with tracing' : ''}`);
    expect(() => ipc.handlers.get('code:decompile')!({})).toThrow(/Clean room is on: this decompiles a program's function/);
    expect(ipc.handlers.get('website:capture')!({})).toBe('pictures');
    expect(ipc.handlers.get('device:observe')!({}, { trace: false })).toBe('watched');
    expect(() => ipc.handlers.get('device:observe')!({}, { trace: true })).toThrow(/Clean room/);
    mode = 'deep';
    expect(ipc.handlers.get('code:decompile')!({})).toBe('pseudocode');
    expect(ipc.handlers.get('device:observe')!({}, { trace: true })).toBe('watched with tracing');
  });

  it('every inside-reading action has a plain reason', () => {
    for (const ch of Object.keys(DEEP_ONLY)) { expect(readsInside(ch, [])).toBe(true); expect(cleanRoomRefusal(ch)).toMatch(/^Clean room is on: this .+ so it is not done\. Switch to Deep/); }
    expect(readsInside('website:capture', [])).toBe(false);
  });
});
