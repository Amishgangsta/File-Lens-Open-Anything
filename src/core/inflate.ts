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
/**
 * Unpacks with a limit. A few kilobytes can be made to unpack to gigabytes, which would take all the memory there is. So nothing is unpacked without a
 * word on how far it may go: as far as the file itself says, where it says so, and otherwise the most that a real one has. Where one file holds many packed
 * parts they share a `Room`, so that many small ones do not add up to the same.
 */
import { Inflate } from 'pako';

export const MB = 1 << 20;
/** What the parts of one file may still unpack to together. */
export interface Room { left: number }
export const room = (most: number): Room => ({ left: most });
export class TooMuch extends Error { constructor(most: number) { super(`It unpacks to more than ${most >= MB ? `${Math.floor(most / MB)} MB` : `${most} bytes`}: damaged, or made to fill the memory.`); this.name = 'TooMuch'; } }

/** Counts what comes out, takes it off the room, and stops at the limit. Others may take from the same room meanwhile, so it is looked at with every piece. */
function collect(limit: number | Room, most = Infinity) {
  const parts: Uint8Array[] = [], of = typeof limit === 'number' ? { left: limit } : limit, end = Math.max(0, Math.min(of.left, most)); let n = 0;
  return {
    add(piece: Uint8Array) { n += piece.length; of.left -= piece.length; if (n > most || of.left < 0) throw new TooMuch(end); parts.push(piece); },
    whole() { if (parts.length === 1) return parts[0]; const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; },
  };
}

/** zlib or gzip, told apart by itself; `raw`: without either's beginning. `most`: for this one, when `limit` is the room of the whole file. */
export function inflateWithin(src: Uint8Array, limit: number | Room, o: { raw?: boolean; most?: number } = {}): Uint8Array {
  const z = new Inflate(o.raw ? { raw: true } : {}), got = collect(limit, o.most);
  z.onData = (piece) => got.add(piece as Uint8Array);
  z.push(src, true); if (z.err) throw new Error(z.msg || 'This is not packed the way it says.');
  return got.whole();
}

/** The same with the unpacker of the browser or of Node, which is faster and does not keep the window waiting. */
export async function streamWithin(src: Uint8Array, format: 'gzip' | 'deflate' | 'deflate-raw', limit: number | Room, o: { most?: number } = {}): Promise<Uint8Array> {
  const reader = new Blob([src as BlobPart]).stream().pipeThrough(new DecompressionStream(format)).getReader(), got = collect(limit, o.most);
  try { for (;;) { const { done, value } = await reader.read(); if (done) return got.whole(); got.add(value); } } catch (e) { void reader.cancel().catch(() => undefined); throw e; }
}
