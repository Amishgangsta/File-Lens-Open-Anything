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
 * The one reader of ZIP files (APK, JAR, Office, traces, sessions, bundles). JSZip reads the list of files; the parts are unpacked here, piece by piece and
 * with limits, because a ZIP of a few hundred kilobytes can be made to unpack to all the memory there is. A part is never larger than the list says it is,
 * nor than the most its place allows, and all parts read from one file share one `Room`. A part that is not read is always an error (`NotRead`) that names
 * it: the caller says so in its report and reads the rest.
 */
import JSZip from 'jszip';
import { Inflate } from 'pako';
import { MB, room, type Room } from './inflate';

export type Part = JSZip.JSZipObject;

/** The most files one ZIP may list. The largest real app measured has 10,161; JSZip keeps about a kilobyte for each, so this many is some 200 MB. */
export const ENTRIES_MOST = 200_000;
/** The most the list itself (names, extra fields, comments) may take. Real: about 1 MB for 10,000 files. JSZip makes an object for every field in it. */
export const LIST_MOST = 32 * MB;
/** All the names together as the parts' own headers give them, which is what JSZip keeps: many lines of the list may point to one long name. */
export const NAMES_MOST = 32 * MB;

/** How much packed data goes in at a time, and how many milliseconds of work may pass before the window gets a turn. */
const STEP = 64 * 1024, SLICE = 12;
/** That turn. A message and not a timer: Chromium holds timers back for seconds or a minute in a hidden window. */
const turn = () => new Promise<void>((done) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); done(); }; c.port2.postMessage(0); });

export class NotRead extends Error { constructor(readonly part: string, why: string) { super(`${part}: not read: ${why}`); this.name = 'NotRead'; } }
/** What to say about parts that were not read: the first ones by name, the rest as a number. */
export const named = (why: string[], most = 50) => (why.length > most ? [...why.slice(0, most), `${(why.length - most).toLocaleString('en-US')} more parts were not read.`] : why);
/** A size for a message. */
const size = (n: number) => (n >= MB ? `${Math.ceil(n / MB).toLocaleString('en-US')} MB` : `${n} bytes`);
const DAMAGED = 'it does not unpack to what the file says: damaged, or made up.';

interface Packed { uncompressedSize: number; compressedSize: number; compressedContent: Uint8Array; compression: { magic: string } }
/** Undefined for a part the list calls empty (and for a folder): JSZip keeps nothing of it, and nothing is unpacked. */
const packed = (p: Part) => { const d = (p as unknown as { _data?: Partial<Packed> | null })._data; return d?.compression ? (d as Packed) : undefined; };
/** JSZip reads 2 GB and more as a number below zero. */
const unsigned = (n: number | undefined) => (n === undefined ? 0 : n < 0 ? n + 2 ** 32 : n);
/** What the list says the part unpacks to, and what it takes packed. */
export const claimed = (p: Part) => unsigned(packed(p)?.uncompressedSize);
export const packedSize = (p: Part) => unsigned(packed(p)?.compressedSize);

/**
 * Walks the list of files the way JSZip will, before JSZip builds anything from it: the number of files written in the ZIP can be a lie, so the lines
 * themselves are counted. Where JSZip would give up, this stops; JSZip then says what is wrong.
 */
export function checkList(b: Uint8Array): number {
  const u16 = (at: number) => b[at] | (b[at + 1] << 8);
  /** As JSZip reads numbers: in 32 bits, so what is higher falls off. */
  const int = (at: number, n: number) => { let r = 0; for (let i = at + n - 1; i >= at; i--) r = (r << 8) + b[i]; return r; };
  const is = (at: number, a: number, c: number) => at >= 0 && at + 4 <= b.length && b[at] === 0x50 && b[at + 1] === 0x4b && b[at + 2] === a && b[at + 3] === c;
  const last = (a: number, c: number) => { for (let i = b.length - 4; i >= 0; i--) { i = b.lastIndexOf(0x50, i); if (i < 0 || is(i, a, c)) return i; } return -1; };

  const end = last(5, 6); if (end < 0 || end + 22 > b.length) return 0;
  let records = int(end + 10, 2), cdSize = int(end + 12, 4), cdOffset = int(end + 16, 4), more = 0;
  if (u16(end + 4) === 0xffff || u16(end + 6) === 0xffff || u16(end + 8) === 0xffff || records === 0xffff || cdSize === -1 || cdOffset === -1) {
    const locator = last(6, 7); if (locator < 0 || locator + 20 > b.length) return 0;
    let at = int(locator + 8, 8); if (!is(at, 6, 6)) at = last(6, 6);
    if (at < 0 || at + 56 > b.length) return 0;
    records = int(at + 32, 8); cdSize = int(at + 40, 8); cdOffset = int(at + 48, 8); more = 32 + int(at + 4, 8);
  }
  // Data put in front of the ZIP moves everything by that much.
  const extra = end - (cdOffset + cdSize + more); if (extra < 0 || cdOffset < 0) return 0;
  const start = extra + cdOffset;
  let count = 0, names = 0;
  for (let at = start; at + 46 <= b.length && is(at, 1, 2);) {
    if (++count > ENTRIES_MOST) throw new Error(`This ZIP lists more than ${ENTRIES_MOST.toLocaleString('en-US')} files: File Lens does not read it.`);
    const name = u16(at + 28), fields = u16(at + 30), next = at + 46 + name + fields + u16(at + 32);
    if (next - start > LIST_MOST) throw new Error(`The list of files in this ZIP takes more than ${size(LIST_MOST)}: File Lens does not read it.`);
    let local = int(at + 42, 4);
    if (local === -1) { // ZIP64: the place is in an extra field, after the two sizes if they are there too
      for (let f = at + 46 + name, stop = f + fields; f + 4 < stop && f + 4 <= b.length; f += 4 + u16(f + 2)) if (u16(f) === 1) {
        const skip = (int(at + 24, 4) === -1 ? 8 : 0) + (int(at + 20, 4) === -1 ? 8 : 0);
        local = skip + 8 <= u16(f + 2) && f + 12 + skip <= b.length ? int(f + 4 + skip, 8) : -1;
      }
    }
    const header = extra + local;
    if (local >= 0 && header + 30 <= b.length) names += u16(header + 26);
    if (names > NAMES_MOST) throw new Error(`The names in this ZIP take more than ${size(NAMES_MOST)}: File Lens does not read it.`);
    at = next;
  }
  return count;
}

export class Zip {
  /** The turn that is being waited for. */
  private resting?: Promise<void>;
  /** `rested`: when the window last had a turn, as far as this file knows. */
  private constructor(private readonly zip: JSZip, readonly room: Room, private readonly most: number, private readonly work: Room, private rested: number) {}

  /** `all`: the most that is unpacked from this file, all reads of all parts together. */
  static async open(bytes: Uint8Array | ArrayBuffer, all: number): Promise<Zip> {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    // Opening is done in one go: after a long one the first read begins with a turn.
    const began = performance.now();
    checkList(b);
    // The packed bytes that go through the unpacker are counted too: a list whose lines all point to the same data would take hours.
    return new Zip(await JSZip.loadAsync(b), room(all), all, room(Math.max(512 * MB, 4 * b.length)), began);
  }

  get files() { return this.zip.files; }
  file(name: string) { return this.zip.file(name); }

  /** Whether the window has waited long enough. */
  get due() { return performance.now() - this.rested > SLICE; }
  /**
   * A turn for the window when one is due. It goes by time and over all parts together: thousands of small parts hold the window as long as a large one.
   * `bytes` does this itself; a loop that works without it calls this.
   */
  async breathe(): Promise<void> {
    while (this.due) await (this.resting ??= turn().then(() => { this.rested = performance.now(); this.resting = undefined; }));
  }

  /** The whole part. `most`: for this one. */
  async bytes(part: Part, most: number): Promise<Uint8Array> {
    if (this.due) await this.breathe();
    const d = packed(part), n = claimed(part);
    if (!d) return new Uint8Array(0);
    if (n > most) throw new NotRead(part.name, `it says it unpacks to ${size(n)}, and File Lens reads a part like this up to ${size(most)}.`);
    if (n > this.room.left) throw new NotRead(part.name, `File Lens unpacks at most ${size(this.most)} from one file, and this part would pass that.`);
    // Set aside before the first pause, so that parts read at the same moment cannot take the same room.
    this.room.left -= n;
    let got = 0;
    try {
      const src = d.compressedContent;
      if (d.compression.magic === '\0\0') { if (src.length !== n) throw new NotRead(part.name, DAMAGED); got = n; return new Uint8Array(src); }
      const out = new Uint8Array(n), z = new Inflate({ raw: true, chunkSize: STEP }), ended = () => (z as unknown as { ended: boolean }).ended;
      z.onData = (p) => { const piece = p as Uint8Array; if (got + piece.length > n) throw new NotRead(part.name, DAMAGED); out.set(piece, got); got += piece.length; };
      for (let at = 0; at < src.length && !ended(); at += STEP) {
        z.push(this.feed(part, src.subarray(at, at + STEP)), false);
        if (this.due) await this.breathe();
      }
      if (!ended()) z.push(new Uint8Array(0), true);
      if (got !== n) throw new NotRead(part.name, DAMAGED);
      return out;
    } catch (e) {
      this.room.left += n - got; // only what came out is used up
      throw e;
    }
  }

  async text(part: Part, most: number): Promise<string> {
    const b = await this.bytes(part, most);
    // As JSZip made texts: a byte order mark at the beginning is kept.
    try { return new TextDecoder('utf-8', { ignoreBOM: true }).decode(b); } catch { throw new NotRead(part.name, 'it is too long to be read as one text.'); }
  }

  /** The first `n` bytes (fewer when the part is shorter); nothing after them is unpacked. */
  head(part: Part, n: number): Uint8Array {
    const d = packed(part), want = Math.min(n, claimed(part));
    if (!d) return new Uint8Array(0);
    const src = d.compressedContent, out = new Uint8Array(want);
    let got = 0;
    if (d.compression.magic === '\0\0') { got = Math.min(want, src.length); out.set(src.subarray(0, got)); }
    else {
      const z = new Inflate({ raw: true, chunkSize: 1024 }), enough = new Error('enough');
      z.onData = (p) => { const piece = (p as Uint8Array).subarray(0, want - got); out.set(piece, got); got += piece.length; if (got >= want) throw enough; };
      try {
        for (let at = 0; at < src.length && got < want && !(z as unknown as { ended: boolean }).ended; at += 1024) z.push(this.feed(part, src.subarray(at, at + 1024)), false);
      } catch (e) { if (e !== enough) throw e; }
    }
    if (got < want) throw new NotRead(part.name, DAMAGED);
    return out;
  }

  private feed(part: Part, piece: Uint8Array): Uint8Array {
    if ((this.work.left -= piece.length) < 0) throw new NotRead(part.name, 'the list of files points to the same packed data again and again.');
    return piece;
  }
}
