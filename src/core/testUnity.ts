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
/** A small Unity data file for tests, byte by byte as Unity writes one. */
export const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
export const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
export const le64 = (n: number) => [...le32(n), 0, 0, 0, 0];
export const be64 = (n: number) => [0, 0, 0, 0, ...be32(n)];
export const ascii = (s: string) => [...new TextEncoder().encode(s)];
export const ustr = (s: string) => { const b = ascii(s); return [...le32(b.length), ...b, ...new Array((4 - (b.length % 4)) % 4).fill(0)]; };

/** A version-22 serialized file with a Texture2D "hero", a MonoScript and the TextAssets you give, as Unity writes one (no type trees). */
export function makeSerialized(texts: [name: string, text: string][] = []): Uint8Array {
  const objData = [ustr('hero'), [...ustr('PlayerMove'), ...le32(0), ...new Array(16).fill(0), ...ustr('PlayerMove'), ...ustr('Game'), ...ustr('Assembly-CSharp.dll')], ...texts.map(([name, text]) => [...ustr(name), ...ustr(text)])], classes = texts.length ? [28, 115, 49] : [28, 115];
  const meta: number[] = [...ascii('2021.3.1f1'), 0, ...le32(19), 0, ...le32(classes.length)];
  for (const cls of classes) meta.push(...le32(cls), 0, 0xff, 0xff, ...new Array(16).fill(0));
  meta.push(...le32(objData.length));
  let off = 0;
  const objs: number[][] = objData.map((d, i) => { const e = [...le64(i + 1), ...le64(off), ...le32(d.length), ...le32(Math.min(i, 2))]; off += d.length; return e; });
  const headerLen = 48;
  for (const e of objs) { while ((headerLen + meta.length) % 4) meta.push(0); meta.push(...e); }
  meta.push(...le32(0), ...le32(0), ...le32(0), 0);
  const dataOffset = Math.ceil((headerLen + meta.length) / 16) * 16;
  const head = [...new Array(8).fill(0), ...be32(22), ...be32(0), 0, 0, 0, 0, ...be32(meta.length), ...be64(0), ...be64(dataOffset), ...be64(0)];
  const out = new Uint8Array(dataOffset + off);
  out.set([...head, ...meta]); let p = dataOffset; for (const d of objData) { out.set(d, p); p += d.length; }
  return out;
}
