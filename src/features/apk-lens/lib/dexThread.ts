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
import { decodeDex } from './decodeDex';
import type { DexFileSummary } from '../types/apkTypes';

export type ReadDex = (buffer: ArrayBuffer, name: string) => DexFileSummary | Promise<DexFileSummary>;
type Thread = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;
const start = (): Thread => new Worker(new URL('./dexWorker.ts', import.meta.url), { type: 'module' });

/**
 * Reads DEX files away from the window's own thread, so the window (and the 3D room) keeps moving while a big one is
 * decoded. Where there is no second thread, or it breaks, the same decoder does the work right here.
 */
export function dexThread(make: () => Thread = start): { read: ReadDex; end: () => void } {
  let thread: Thread | undefined;
  try { thread = make(); } catch { /* read here */ }
  const end = () => { thread?.terminate(); thread = undefined; };
  return {
    end,
    read: (buffer, name) => {
      const own = thread;
      if (!own) return decodeDex(buffer, name);
      return new Promise((resolve, reject) => {
        const here = () => { end(); try { resolve(decodeDex(buffer, name)); } catch (e) { reject(e); } };
        own.onmessage = (e: MessageEvent<DexFileSummary>) => resolve(e.data);
        own.onerror = (e) => { e.preventDefault?.(); here(); };
        // Copied, not handed over: the window keeps the bytes to show a class's code later.
        try { own.postMessage({ buffer, name }); } catch { here(); }
      });
    },
  };
}
