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
 * V8 code caches: bytenode .jsc files, Node's vm.Script cached data, Electron/Chromium "Code Cache" entries.
 *
 * Read by File Lens itself:
 *  - the container (raw V8 data, or a Chromium cache entry with the script's URL),
 *  - the header: magic (its low 16 bits are the build's external-reference count), V8 version hash, source length and
 *    whether the source was a function body or an ES module, flags hash, read-only snapshot checksum, payload length,
 *  - which V8 made it: the version hash is recomputed for every V8 version used by a Node or Electron release
 *    (V8's own formula: hash_combine of major, minor, build, patch) and matched,
 *  - the strings stored in the payload, read by their recorded length (not guessed from printable runs),
 *    sorted into URLs, file paths, names and text, plus a secrets scan.
 * The payload is V8's serialized heap and bytecode for one exact V8 build; nothing is run and no source is rebuilt.
 */
import { scanSecrets, type SecretHit } from './secrets';
import V8_VERSIONS from './v8Versions.json';

export type V8String = { offset: number; text: string; twoByte: boolean; kind: 'url' | 'path' | 'name' | 'text' };
export type V8CacheReport = {
  container: 'raw' | 'chromium';
  url?: string;
  v8Offset: number;
  magic: number; externalReferences: number;
  versionHash: number; sourceHash: number; sourceLength: number; wrapped: boolean; module: boolean;
  flagHash: number; readOnlyChecksum?: number; payloadLength: number; checksum: number; headerBytes: number;
  version?: { v8: string; usedBy: string; scheme: string }[];
  strings: V8String[];
  secrets: SecretHit[];
  notes: string[];
};

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const isMagic = (b: Uint8Array, o: number) => b[o + 3] === 0xc0 && b[o + 2] === 0xde;
const SIMPLE_CACHE_MAGIC = [0x30, 0x5c, 0x72, 0xa7, 0x1b, 0x6d, 0xfb, 0xfc];

export function isV8Cache(b: Uint8Array): boolean {
  if (b.length >= 32 && isMagic(b, 0)) return true;
  return b.length > 64 && SIMPLE_CACHE_MAGIC.every((x, i) => b[i] === x) && findV8(b, 24) >= 0;
}

function findV8(b: Uint8Array, from: number): number {
  for (let o = from; o + 32 <= b.length; o += 4) if (isMagic(b, o)) return o;
  return -1;
}

// ---------- which V8 made it ----------
// V8's hash_combine (64-bit) and integer hash (Thomas Wang's 32-bit mix), as in src/base/hashing.h.
const M64 = (1n << 64n) - 1n;
const combine = (seed: bigint, hash: bigint) => {
  const m = 0xc6a4a7935bd1e995n;
  hash = (hash * m) & M64; hash ^= hash >> 47n; hash = (hash * m) & M64;
  seed ^= hash; return (seed * m) & M64;
};
const wang32 = (v: number) => {
  let x = v >>> 0;
  x = (~x + (x << 15)) >>> 0; x = (x ^ (x >>> 12)) >>> 0; x = (x + (x << 2)) >>> 0; x = (x ^ (x >>> 4)) >>> 0;
  x = Math.imul(x, 2057) >>> 0; x = (x ^ (x >>> 16)) >>> 0;
  return BigInt(x);
};
/** Version::Hash(): newer V8 combines major, minor, build, patch in order; older V8 (variadic hash_combine) in reverse. */
export function v8VersionHash(v: number[], order: 'forward' | 'reverse' = 'forward'): number {
  const list = order === 'forward' ? v : [...v].reverse();
  return Number(list.reduce((s, x) => combine(s, wang32(x)), 0n) & 0xffffffffn);
}
let table: Map<number, { v8: string; usedBy: string; scheme: string }[]> | undefined;
function versionTable() {
  if (table) return table;
  table = new Map();
  for (const [v, usedBy] of Object.entries(V8_VERSIONS as Record<string, string>)) {
    const parts = v.split('.').map(Number);
    for (const order of ['forward', 'reverse'] as const) {
      const h = v8VersionHash(parts, order);
      const list = table.get(h) ?? table.set(h, []).get(h)!;
      list.push({ v8: v, usedBy, scheme: order === 'forward' ? 'current formula' : 'older formula (reverse order)' });
    }
  }
  return table;
}

// ---------- strings in the payload ----------
// A string's body is written as raw bytes: its 4-byte hash field (lowest two bits 10 = "hash computed"), its 4-byte
// length, then the characters (one byte each, or two for strings outside Latin-1). The bytes before it (the object
// and raw-data codes) differ between V8 versions, so the hash field and an exact run of text decide.
/** Control characters (other than tab and line breaks), lone surrogates or the replacement character. */
const badChars = (t: string) => { for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || (c >= 0xd800 && c < 0xe000) || c === 0xfffd) return true; } return false; };
/** Two-byte text is accepted when it reads like text: mostly plain characters, or one script (e.g. all CJK). */
function plausibleText(t: string): boolean {
  const chars = [...t];
  if (chars.length < 2) return false;
  // Only common ranges: Latin, Greek, Cyrillic, punctuation and symbols, CJK, Hangul, full-width forms.
  if (!chars.every((c) => { const n = c.charCodeAt(0); return n < 0x250 || (n >= 0x370 && n < 0x530) || (n >= 0x2000 && n < 0x2c00) || (n >= 0x3000 && n < 0xa000) || (n >= 0xac00 && n < 0xd7b0) || (n >= 0xff00 && n < 0xfff0); })) return false;
  const ascii = chars.filter((c) => /[\x20-\x7e]/.test(c)).length;
  if (ascii * 2 >= chars.length && chars.length >= 3) return true;
  // Otherwise every character must come from one script (punctuation and symbols go with any).
  const script = (n: number) => n < 0x250 ? 'latin' : n < 0x530 ? 'greek-cyrillic' : n >= 0x2000 && n < 0x2c00 ? '' : n >= 0xac00 && n < 0xd7b0 ? 'hangul' : 'cjk';
  const scripts = new Set(chars.filter((c) => c.charCodeAt(0) > 0x7f).map((c) => script(c.charCodeAt(0))).filter(Boolean));
  return scripts.size <= 1 && (ascii === 0 || chars.length >= 3);
}

function payloadStrings(p: Uint8Array, base: number): V8String[] {
  const out: V8String[] = [];
  const latin = new TextDecoder('latin1'), utf16 = new TextDecoder('utf-16le');
  for (let i = 0; i + 9 <= p.length; i++) {
    if ((p[i] & 3) !== 2) continue;
    const len = u32(p, i + 4), at = i + 8;
    if (len < 1 || len > 1 << 20) continue;
    let text: string | undefined, twoByte = false;
    let ok = at + len <= p.length;
    for (let k = 0; ok && k < len; k++) { const c = p[at + k]; if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) ok = false; }
    // Short one-byte strings must be plain ASCII (Latin-1 letters in 4 random bytes are more likely noise than text).
    if (ok && len <= 6) for (let k = 0; ok && k < len; k++) if (p[at + k] > 126) ok = false;
    let high = false;
    for (let k = 0; ok && k < len; k++) if (p[at + k] > 126) high = true;
    if (ok && !high) text = latin.decode(p.subarray(at, at + len));
    // Non-ASCII bytes: the same bytes may be a two-byte string; prefer that reading when it is good text.
    if (text === undefined && at + len * 2 <= p.length) {
      const t = utf16.decode(p.subarray(at, at + len * 2));
      if (!badChars(t) && [...t].some((c) => c.charCodeAt(0) > 0xff) && plausibleText(t)) { text = t; twoByte = true; }
    }
    if (text === undefined && ok && high) {
      const t = latin.decode(p.subarray(at, at + len));
      if (![...t].some((c) => c.charCodeAt(0) >= 0x80 && c.charCodeAt(0) < 0xa0)) text = t;
    }
    if (text === undefined || (len <= 2 && !/^[\w$]+$/.test(text))) continue;
    const kind: V8String['kind'] = /^(https?|wss?|file|data):/i.test(text) ? 'url'
      : /^(\.{0,2}\/|[A-Za-z]:\\)[^\s]*$|^[\w@.-]+(\/[\w./@-]+)?\.(m?js|cjs|ts|tsx|jsx|json|node)$/.test(text) ? 'path'
        : /^[A-Za-z_$#][\w$]*$/.test(text) ? 'name' : 'text';
    out.push({ offset: base + at, text, twoByte, kind });
    i = at + (twoByte ? len * 2 : len) - 1;
  }
  return out;
}

export function readV8Cache(b: Uint8Array): V8CacheReport {
  const notes: string[] = [];
  let container: V8CacheReport['container'] = 'raw', url: string | undefined, o = 0;
  if (SIMPLE_CACHE_MAGIC.every((x, i) => b[i] === x)) {
    // Chromium "simple cache" entry: magic, version, key length, key hash, padding, then the key (the URL).
    container = 'chromium';
    const keyLen = u32(b, 12);
    const key = new TextDecoder().decode(b.subarray(24, 24 + keyLen));
    // Code cache keys are "_key<script URL> \n<site>": keep the script URL.
    url = key.replace(/^_key/, '').split(' \n')[0];
    o = findV8(b, 24 + keyLen);
    if (o < 0) throw new Error('This Chromium cache entry holds no V8 code cache (it may hold WebAssembly or another kind of data).');
  } else if (!isMagic(b, 0)) throw new Error('Not a V8 code cache.');
  const magic = u32(b, o);
  const w = (k: number) => u32(b, o + k * 4);
  // Header layouts: newer V8 has 8 words (… flags hash, read-only snapshot checksum, payload length, checksum, padding);
  // older V8 has 6 (… flags hash, payload length, checksum). The payload length must end exactly at the data's end.
  const left = b.length - o;
  let headerBytes = 32, payloadLength = w(5), checksum = w(6), readOnlyChecksum: number | undefined = w(4);
  if (32 + payloadLength > left || (container === 'raw' && 32 + payloadLength !== left)) {
    if (24 + w(4) <= left && (container !== 'raw' || 24 + w(4) === left)) { headerBytes = 24; payloadLength = w(4); checksum = w(5); readOnlyChecksum = undefined; }
    else notes.push('The payload length does not match the file size; the layout may be from a V8 version File Lens has not seen.');
  }
  const sourceHash = w(2);
  const versionHash = w(1);
  const version = versionTable().get(versionHash);
  if (!version) notes.push('The V8 version hash matches no V8 version used by a Node or Electron release (it may be Chrome, a custom build, or a newer release).');
  else if (version.length > 1) notes.push('More than one V8 version gives this hash; all are listed.');
  const payload = b.subarray(o + headerBytes, o + headerBytes + payloadLength);
  const strings = payloadStrings(payload, o + headerBytes);
  const secrets = scanSecrets(strings.map((s) => s.text).join('\n'));
  return {
    container, url, v8Offset: o, magic, externalReferences: magic & 0xffff,
    versionHash, sourceHash, sourceLength: sourceHash & 0x1fffffff, wrapped: !!(sourceHash & (1 << 29)), module: !!(sourceHash & (1 << 30) || sourceHash & (1 << 31)),
    flagHash: w(3), readOnlyChecksum, payloadLength, checksum, headerBytes,
    version, strings, secrets, notes,
  };
}
