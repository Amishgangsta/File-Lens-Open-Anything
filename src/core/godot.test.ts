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
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { zstdDecompressSync } from 'node:zlib';
import { findPck, parsePck, pckFileBytes } from './godot';
import { gdcHeader, gdcTokens, gdcToText } from './gdscript';
import { identifyFile, identifyFolder, GODOT_FACT } from './triage';
import { ctexToPicture } from './godotTexture';
import { inflate } from 'pako';

const le32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return [...b]; };
const le64 = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return [...b]; };
const md5 = (b: Uint8Array) => [...createHash('md5').update(b).digest()];
const ascii = (s: string) => [...new TextEncoder().encode(s)];

/** A format-3 package (Godot 4.0-4.3 layout) with the given files, as Godot writes it. */
function makePck(files: [string, string][]): Uint8Array {
  const data = files.map(([, t]) => new TextEncoder().encode(t));
  const dirStart = 4 + 4 + 12 + 4 + 8 + 8 + 16 * 4;
  const dirEntries = files.map(([p], i) => { const path = ascii('res://' + p); const pad = (4 - (path.length % 4)) % 4; return { path: [...path, ...new Array(pad).fill(0)], i }; });
  const dirSize = 4 + dirEntries.reduce((n, e) => n + 4 + e.path.length + 8 + 8 + 16 + 4, 0);
  const fileBase = dirStart + dirSize;
  let off = 0;
  const dir: number[] = [...le32(files.length)];
  for (const e of dirEntries) { dir.push(...le32(e.path.length), ...e.path, ...le64(off), ...le64(data[e.i].length), ...md5(data[e.i]), ...le32(0)); off += data[e.i].length; }
  const head = [...ascii('GDPC'), ...le32(3), ...le32(4), ...le32(2), ...le32(1), ...le32(2), ...le64(fileBase), ...le64(dirStart), ...new Array(64).fill(0)];
  return new Uint8Array([...head, ...dir, ...data.flatMap((d) => [...d])]);
}

describe('Godot package (.pck)', () => {
  const pck = makePck([['project.binary', 'settings'], ['.godot/exported/abc/player.scn', 'SCENE'], ['player.tscn.remap', '[remap]\npath="res://.godot/exported/abc/player.scn"\n']]);

  it('reads version, files and MD5, and maps exported files back to project paths', () => {
    const r = parsePck(pck);
    expect(r.godotVersion).toBe('4.2.1');
    expect(r.formatVersion).toBe(3);
    expect(r.files.map((f) => f.path)).toEqual(['project.binary', '.godot/exported/abc/player.scn', 'player.tscn.remap']);
    for (const f of r.files) expect(createHash('md5').update(pckFileBytes(pck, f)).digest('hex')).toBe(f.md5);
    expect(new TextDecoder().decode(pckFileBytes(pck, r.files[1]))).toBe('SCENE');
    expect(r.files[1].original).toBe('player.tscn');
  });

  it('finds a package built into the end of a game program', () => {
    const exe = new Uint8Array([...ascii('\x7fELF program bytes...'), ...pck, ...le64(pck.length), ...ascii('GDPC')]);
    expect(findPck(exe)).toEqual({ start: 21, embedded: true });
    const r = parsePck(exe);
    expect(r.embedded).toBe(true);
    expect(new TextDecoder().decode(pckFileBytes(exe, r.files[0]))).toBe('settings');
  });

  it('says plainly when a file is not a Godot package', () => {
    expect(() => parsePck(new Uint8Array(100))).toThrow(/No Godot package/);
  });
});

/** Builds compiled-GDScript token data (format 101) the way Godot's tokenizer buffer writes it. */
function makeGdc(ids: string[], strings: string[], toks: [string | number, number, number?, number?][]): Uint8Array {
  const KIND: Record<string, number> = { ID: 2, LIT: 3, '=': 28, '+': 22, '(': 77, ')': 78, ':': 84, NEWLINE: 88, INDENT: 89, DEDENT: 90, extends: 59, func: 60, var: 70, return: 48, EOF: 99 };
  const out: number[] = [...le32(ids.length), ...le32(strings.length)];
  const starts = toks.map((t, i) => [i, t[1], t[2]] as const).filter((t) => t[2] !== undefined);
  out.push(...le32(starts.length), ...le32(toks.length));
  for (const s of ids) { out.push(...le32(s.length)); for (const c of s) out.push(...le32((c.codePointAt(0)! ^ 0xb6b6b6b6) >>> 0)); }
  for (const s of strings) { const b = ascii(s); out.push(...le32(4), ...le32(b.length), ...b, ...new Array((4 - (b.length % 4)) % 4).fill(0)); }
  for (const [i, line] of starts) out.push(...le32(i), ...le32(line!));
  for (const [i, , col] of starts) out.push(...le32(i), ...le32(col!));
  for (const [k, line, , idx] of toks) {
    const t = typeof k === 'number' ? k : KIND[k];
    if (idx !== undefined) out.push(...le32((t | 0x80 | (idx << 8)) >>> 0), ...le32(line));
    else out.push(t, ...le32(line));
  }
  return new Uint8Array(out);
}

describe('Compiled GDScript (.gdc)', () => {
  it('turns tokens back into code on the original lines and indents', () => {
    // extends Node            (line 1)
    //                         (line 2 blank, comment lost)
    // func hello():           (line 3)
    //     var x = "hi" + name (line 4)
    //     return x            (line 5)
    const data = makeGdc(['Node', 'hello', 'x', 'name'], ['hi'], [
      ['extends', 1, 1], ['ID', 1, undefined, 0], ['NEWLINE', 1],
      ['func', 3, 1], ['ID', 3, undefined, 1], ['(', 3], [')', 3], [':', 3], ['NEWLINE', 3], ['INDENT', 4],
      ['var', 4, 5], ['ID', 4, undefined, 2], ['=', 4], ['LIT', 4, undefined, 0], ['+', 4], ['ID', 4, undefined, 3], ['NEWLINE', 4],
      ['return', 5, 5], ['ID', 5, undefined, 2], ['NEWLINE', 5], ['DEDENT', 6], ['EOF', 6],
    ]);
    const t = gdcTokens(101, data);
    expect(t.identifiers).toEqual(['Node', 'hello', 'x', 'name']);
    expect(t.constants).toEqual(['"hi"']);
    expect(gdcToText(t)).toBe('extends Node\n\nfunc hello():\n\tvar x = "hi" + name\n\treturn x\n');
  });

  it('reads the header and refuses what is not compiled GDScript', () => {
    const h = gdcHeader(new Uint8Array([...ascii('GDSC'), ...le32(101), ...le32(0), 1, 2, 3]));
    expect(h.version).toBe(101);
    expect(h.decompressedSize).toBe(0);
    expect(() => gdcHeader(new Uint8Array(20))).toThrow(/GDSC/);
    expect(() => gdcHeader(new Uint8Array([...ascii('GDSC'), ...le32(3), ...le32(0)]))).toThrow(/Godot 3/);
  });

  // Pixelorama (free, open source, Godot 4.7.1). Its real source at tag v1.2.4 sits next to the export.
  const DIR = `${homedir()}/test-games/godot/pixelorama`;
  const PCK = `${DIR}/x/Pixelorama-Linux-64bit/Pixelorama.pck`;
  it.skipIf(!existsSync(PCK) || !existsSync(`${DIR}/src-v1.2.4`))('gives back Pixelorama 1.2.4 scripts line for line', () => {
    const b = new Uint8Array(readFileSync(PCK));
    const r = parsePck(b);
    const f = r.files.find((x) => x.original === 'src/Main.gd')!;
    const h = gdcHeader(pckFileBytes(b, f));
    const text = gdcToText(gdcTokens(h.version, new Uint8Array(zstdDecompressSync(h.body))));
    const src = readFileSync(`${DIR}/src-v1.2.4/src/Main.gd`, 'utf8').split('\n');
    const got = text.split('\n');
    // Every line that starts a statement in the source is on the same line number with the same indent and first word.
    let checked = 0;
    for (let i = 0; i < src.length; i++) {
      const m = /^(\t*)(var|func|const|signal|if|for|return|@onready|extends|class_name|match)\b/.exec(src[i]);
      if (!m) continue;
      expect(got[i]?.startsWith(m[1] + m[2]), `line ${i + 1}: ${src[i]} / ${got[i]}`).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
  });
});

describe('Recognising Godot games', () => {
  it('names a .pck file, a program with a package built in, and a game folder', () => {
    const pck = makePck([['project.binary', 'x']]);
    const a = identifyFile({ name: 'game.pck', size: pck.length, head: pck });
    expect(a.kind).toBe('godot-pck');
    expect(a.facts.find((f) => f.label === 'Godot version')?.value).toBe('4.2.1');
    const elf = new Uint8Array(64); elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]); elf[16] = 2; elf[18] = 0x3e;
    const b = identifyFile({ name: 'game.x86_64', size: 5000, head: elf, tail: new Uint8Array([...le64(100), ...ascii('GDPC')]) });
    expect(b.facts).toContainEqual(GODOT_FACT);
    expect(identifyFile({ name: 'other', size: 5000, head: elf, tail: new Uint8Array(12) }).facts).not.toContainEqual(GODOT_FACT);
    expect(identifyFolder({ name: 'Game', entries: ['Game.pck', 'Game.x86_64'] }).kind).toBe('godot-game');
  });
});

describe('Godot textures (.ctex)', () => {
  const gst2 = (dataFormat: number, w: number, h: number, format: number, body: number[]) => new Uint8Array([
    ...ascii('GST2'), ...le32(1), ...le32(w), ...le32(h), ...le32(0), ...le32(0xffffffff), ...le32(0), ...le32(0), ...le32(0),
    ...le32(dataFormat), w & 0xff, w >> 8, h & 0xff, h >> 8, ...le32(0), ...le32(format), ...body]);

  it('gives back the WebP or PNG stored inside unchanged', () => {
    const webp = [...ascii('RIFF'), ...le32(4), ...ascii('WEBP')];
    const p = ctexToPicture(gst2(2, 3, 2, 5, [...le32(webp.length), ...webp]));
    expect(p.ok && p.type).toBe('webp');
    expect(p.ok && [...p.bytes]).toEqual(webp);
    expect(p.width).toBe(3);
  });

  it('turns raw RGBA pixels into a PNG with the same pixels', () => {
    const px = [255, 0, 0, 255, 0, 255, 0, 128];               // 2x1: red, half-transparent green
    const p = ctexToPicture(gst2(0, 2, 1, 5, px));
    if (!p.ok) throw new Error(p.reason);
    expect([...p.bytes.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
    const v = new DataView(p.bytes.buffer, p.bytes.byteOffset);
    expect([v.getUint32(16), v.getUint32(20), p.bytes[25]]).toEqual([2, 1, 6]);   // width, height, RGBA
    const idatLen = v.getUint32(33);
    const raw = inflate(p.bytes.subarray(41, 41 + idatLen));
    expect([...raw]).toEqual([0, ...px]);                        // filter byte, then the pixels
  });

  it('names graphics-card formats it does not decode', () => {
    const p = ctexToPicture(gst2(0, 4, 4, 17, new Array(8).fill(0)));
    expect(p.ok).toBe(false);
    expect(!p.ok && p.reason).toMatch(/DXT1/);
  });
});
