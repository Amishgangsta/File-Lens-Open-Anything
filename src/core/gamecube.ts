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
 * Nintendo GameCube and Wii disc images (.iso / .gcm, including NKit-shrunk ones) and GameCube
 * program files (.dol): the disc header, the banner, every file on the disc (from its file table)
 * and the main program's sections. Works from small reads at known places, so a disc of any size
 * is read without loading it whole. Wii game data is encrypted per partition: only its header is read.
 */

/** Reads `length` bytes at `offset` (fewer at the end of the file). */
export type ReadAt = (offset: number, length: number) => Uint8Array;

const GC_MAGIC = 0xc2339f3d;
const WII_MAGIC = 0x5d1c9ea3;

const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b: Uint8Array, o: number, n: number) => { let s = ''; for (let i = o; i < o + n && i < b.length && b[i]; i++) s += String.fromCharCode(b[i]); return s; };
/** Text in banners is Shift-JIS on Japanese discs and Latin-1 elsewhere; Latin-1 is read here (exact for Western discs). */
const latin1 = (b: Uint8Array, o: number, n: number) => ascii(b, o, n).replace(/[^\x20-\x7e\xa0-\xff\n]/g, '').trim();

export const REGIONS: Record<string, string> = { E: 'USA / North America', P: 'Europe', J: 'Japan', K: 'Korea', D: 'Germany', F: 'France', S: 'Spain', I: 'Italy', U: 'Australia', X: 'Europe (other languages)', Y: 'Europe (other languages)', W: 'Taiwan / Hong Kong' };
/** A few publisher codes, as printed on discs' headers. Unknown codes are shown as they are. */
export const MAKERS: Record<string, string> = { '01': 'Nintendo', '08': 'Capcom', '13': 'Electronic Arts Japan', '18': 'Hudson Soft', '20': 'Destination Software', '41': 'Ubisoft', '4F': 'Eidos', '4Q': 'Disney Interactive', '51': 'Acclaim', '52': 'Activision', '5D': 'Midway', '5G': 'Majesco', '64': 'LucasArts', '69': 'Electronic Arts', '6S': 'TDK Mediactive', '70': 'Atari / Infogrames', '78': 'THQ', '7D': 'Sierra / Vivendi', '7G': 'Rage', '8P': 'Sega', 'A4': 'Konami', 'AF': 'Namco', 'B2': 'Bandai', 'E9': 'Natsume', 'EB': 'Atlus', 'G9': 'D3 Publisher', 'GD': 'Square Enix', 'H4': 'SNK', 'WR': 'Warner Bros.' };

export type DiscHeader = {
  console: 'GameCube' | 'Wii';
  gameId: string; gameCode: string; region: string; makerCode: string; maker: string;
  discNumber: number; version: number; title: string;
  nkit: boolean;
  dolOffset?: number; fstOffset?: number; fstSize?: number;
};

/** The disc header from the first 0x440 bytes, or null when this is not a GameCube or Wii disc. */
export function readDiscHeader(head: Uint8Array): DiscHeader | null {
  if (head.length < 0x440) return null;
  const gc = u32(head, 0x1c) === GC_MAGIC, wii = u32(head, 0x18) === WII_MAGIC;
  if (!gc && !wii) return null;
  const gameId = ascii(head, 0, 6);
  const makerCode = gameId.slice(4, 6);
  return {
    console: wii ? 'Wii' : 'GameCube',
    gameId, gameCode: gameId.slice(0, 4), region: REGIONS[gameId[3]] ?? `code ${gameId[3]}`, makerCode, maker: MAKERS[makerCode] ?? `maker code ${makerCode}`,
    discNumber: head[6] + 1, version: head[7], title: ascii(head, 0x20, 0x3e0).trim(),
    nkit: ascii(head, 0x200, 4) === 'NKIT',
    ...(gc ? { dolOffset: u32(head, 0x420), fstOffset: u32(head, 0x424), fstSize: u32(head, 0x428) } : {}),
  };
}

export type DiscFile = { path: string; offset: number; size: number };

/** Every file in a GameCube file table (FST), with full paths. */
export function parseFst(fst: Uint8Array): DiscFile[] {
  if (fst.length < 12) return [];
  const count = u32(fst, 8);
  if (count < 1 || count * 12 > fst.length) return [];
  const names = count * 12;
  const files: DiscFile[] = [];
  // Directory entries hold the index of the entry after their last child; a stack of (end, path) gives each file its folder.
  const stack: Array<{ end: number; path: string }> = [{ end: count, path: '' }];
  for (let i = 1; i < count; i++) {
    while (stack.length > 1 && i >= stack[stack.length - 1].end) stack.pop();
    const e = i * 12;
    const isDir = fst[e] === 1;
    const nameOff = ((fst[e + 1] << 16) | (fst[e + 2] << 8) | fst[e + 3]) >>> 0;
    const name = ascii(fst, names + nameOff, 255) || `(entry ${i})`;
    const parent = stack[stack.length - 1].path;
    const path = parent ? `${parent}/${name}` : name;
    if (isDir) stack.push({ end: u32(fst, e + 8), path });
    else files.push({ path, offset: u32(fst, e + 4), size: u32(fst, e + 8) });
  }
  return files;
}

export type DolSection = { kind: 'text' | 'data'; index: number; fileOffset: number; address: number; size: number };
export type DolInfo = { entry: number; sections: DolSection[]; bssAddress: number; bssSize: number; fileSize: number };

/** A GameCube/Wii program (.dol) header: code and data sections, where they load, the entry point. */
export function parseDol(h: Uint8Array): DolInfo | null {
  if (h.length < 0x100) return null;
  const sections: DolSection[] = [];
  let fileSize = 0x100;
  for (let i = 0; i < 18; i++) {
    const off = u32(h, i * 4), addr = u32(h, 0x48 + i * 4), size = u32(h, 0x90 + i * 4);
    if (!size) continue;
    if (off < 0x100 || addr < 0x80000000 || addr > 0x81800000) return null;
    sections.push({ kind: i < 7 ? 'text' : 'data', index: i < 7 ? i : i - 7, fileOffset: off, address: addr, size });
    fileSize = Math.max(fileSize, off + size);
  }
  const entry = u32(h, 0xe0);
  if (!sections.some((s) => s.kind === 'text') || entry < 0x80000000 || entry > 0x81800000) return null;
  return { entry, sections, bssAddress: u32(h, 0xd8), bssSize: u32(h, 0xdc), fileSize };
}

export type Banner = { gameName: string; company: string; fullName: string; fullCompany: string; description: string };

/** The game's own name, publisher and description from opening.bnr (BNR1 or BNR2; the first language). */
export function parseBanner(b: Uint8Array): Banner | null {
  const magic = ascii(b, 0, 4);
  if ((magic !== 'BNR1' && magic !== 'BNR2') || b.length < 0x1960) return null;
  const o = 0x1820;
  return { gameName: latin1(b, o, 0x20), company: latin1(b, o + 0x20, 0x20), fullName: latin1(b, o + 0x40, 0x40), fullCompany: latin1(b, o + 0x80, 0x40), description: latin1(b, o + 0xc0, 0x80) };
}

/** What kinds of files make up the game, by extension, largest share first. */
export function fileKinds(files: DiscFile[]): Array<{ ext: string; count: number; bytes: number; what: string }> {
  const WHAT: Record<string, string> = {
    pak: 'packages of game data (levels, models, textures, sounds; Retro Studios and others)', thp: 'videos (THP)', dsp: 'sound (DSP ADPCM)', adp: 'streamed music (ADP)', afc: 'sound (AFC)',
    hps: 'streamed music (HPS)', ast: 'streamed music (AST)', tpl: 'textures (TPL)', bnr: 'disc banner (name and icon shown by the console)', rel: 'program modules loaded at run time (REL)', rso: 'program modules loaded at run time (RSO)',
    bin: 'binary data', arc: 'archives (U8)', szs: 'compressed archives (Yaz0)', bfn: 'fonts', ini: 'settings', txt: 'text', h4m: 'videos (H4M)', sfd: 'videos (Sofdec)', bmg: 'message text (BMG)', bti: 'textures (BTI)', bmd: '3D models (BMD)', bdl: '3D models (BDL)',
  };
  const m = new Map<string, { count: number; bytes: number }>();
  for (const f of files) { const ext = (/\.([a-z0-9]{1,5})$/i.exec(f.path)?.[1] ?? '(none)').toLowerCase(); const g = m.get(ext) ?? { count: 0, bytes: 0 }; g.count++; g.bytes += f.size; m.set(ext, g); }
  return [...m.entries()].map(([ext, g]) => ({ ext, ...g, what: WHAT[ext] ?? '' })).sort((a, b) => b.bytes - a.bytes);
}

export type DiscReport = {
  header: DiscHeader;
  size: number;
  banner?: Banner;
  program?: DolInfo & { offset: number };
  files: DiscFile[];
  kinds: ReturnType<typeof fileKinds>;
  /** Contents of the game's data packages (Retro Studios .pak), when the game uses them. */
  paks?: ReturnType<typeof readPaks>;
  notes: string[];
};

/** Reads a whole GameCube disc's description: header, banner, file list, main program. */
export function readDisc(read: ReadAt, size: number): DiscReport | null {
  const header = readDiscHeader(read(0, 0x440));
  if (!header) return null;
  const notes: string[] = [];
  if (header.nkit) notes.push('NKit image: the disc was shrunk (unused filler removed). Files and the program are read from it as they are; NKit\'s tools turn it back into the full disc.');
  if (header.console === 'Wii') {
    notes.push('Wii game data is encrypted per partition with the console\'s keys; only the disc header is read.');
    return { header, size, files: [], kinds: [], notes };
  }
  let files: DiscFile[] = [];
  if (header.fstOffset && header.fstSize && header.fstSize < 64 * 1024 * 1024 && header.fstOffset + header.fstSize <= size) files = parseFst(read(header.fstOffset, header.fstSize));
  else notes.push('The file table could not be read (its place in the header is outside the image).');
  let program: DiscReport['program'];
  if (header.dolOffset && header.dolOffset + 0x100 <= size) {
    const d = parseDol(read(header.dolOffset, 0x100));
    if (d) program = { ...d, offset: header.dolOffset };
    else notes.push('The main program\'s header did not read as a GameCube program.');
  }
  const bnr = files.find((f) => /(^|\/)opening\.bnr$/i.test(f.path));
  const banner = bnr && bnr.offset + Math.min(bnr.size, 0x1960) <= size ? parseBanner(read(bnr.offset, Math.min(bnr.size, 0x1960))) ?? undefined : undefined;
  const paks = readPaks(read, files);
  return { header, size, banner, program, files, kinds: fileKinds(files), ...(paks.length ? { paks } : {}), notes };
}

/** What the four-letter resource types in Retro Studios packages (Metroid Prime 1–2) hold. */
export const RETRO_TYPES: Record<string, string> = {
  MREA: 'level areas', MLVL: 'worlds (level layouts)', CMDL: '3D models', CSKR: 'model skins', CINF: 'skeletons', ANCS: 'animated characters', ANIM: 'animations', EVNT: 'animation events',
  TXTR: 'textures', PART: 'particle effects', SWHC: 'swoosh effects', ELSC: 'electric effects', WPSC: 'weapon effects', CRSC: 'collision effects', DPSC: 'decal effects', DCLN: 'collision meshes',
  STRG: 'text (strings)', FONT: 'fonts', FRME: 'interface screens', SCAN: 'scan data', CAUD: 'sound effects', CSMP: 'sound samples', AGSC: 'sound groups', ATBL: 'sound tables', CTWK: 'tuning values',
  SAVW: 'save-game layout', MAPA: 'area maps', MAPW: 'world maps', MAPU: 'universe map', PATH: 'AI paths', AFSM: 'AI state machines', FSM2: 'AI state machines', DUMB: 'plain data', HINT: 'hints', RULE: 'rules', DGRP: 'dependency groups', CRSM: 'sound effects (collision)', CSPP: 'spatial data',
};

export type PakContents = { version: string; named: Array<{ type: string; id: string; name: string }>; resources: number; byType: Array<{ type: string; what: string; count: number; bytes: number; compressed: number }> };

/** The index of a Retro Studios package (.pak, Metroid Prime 1–2 layout): what it holds by type. */
export function parseRetroPak(b: Uint8Array): PakContents | null {
  if (b.length < 16 || u32(b, 0) !== 0x00030005) return null;
  let o = 8;
  const namedCount = u32(b, o); o += 4;
  if (namedCount > 100000) return null;
  const named: PakContents['named'] = [];
  for (let i = 0; i < namedCount; i++) {
    if (o + 12 > b.length) return null;
    const type = ascii(b, o, 4), id = u32(b, o + 4).toString(16).padStart(8, '0'), len = u32(b, o + 8);
    if (len > 1024 || o + 12 + len > b.length) return null;
    named.push({ type, id, name: ascii(b, o + 12, len) }); o += 12 + len;
  }
  const count = u32(b, o); o += 4;
  if (count > 1000000 || o + count * 20 > b.length) return null;
  const by = new Map<string, { count: number; bytes: number; compressed: number }>();
  for (let i = 0; i < count; i++, o += 20) {
    const type = ascii(b, o + 4, 4);
    const g = by.get(type) ?? { count: 0, bytes: 0, compressed: 0 };
    g.count++; g.bytes += u32(b, o + 12); if (u32(b, o)) g.compressed++;
    by.set(type, g);
  }
  return { version: '3.5 (Metroid Prime 1–2)', named, resources: count, byType: [...by.entries()].map(([type, g]) => ({ type, what: RETRO_TYPES[type] ?? '', ...g })).sort((a, b2) => b2.count - a.count) };
}

/** Reads each Retro package's index from the disc (the index sits at the start of the package). */
export function readPaks(read: ReadAt, files: DiscFile[], max = 60): Array<{ path: string; size: number; contents: PakContents }> {
  const out: Array<{ path: string; size: number; contents: PakContents }> = [];
  for (const f of files.filter((x) => /\.pak$/i.test(x.path)).slice(0, max)) {
    let contents: PakContents | null = null;
    for (const len of [256 * 1024, 4 * 1024 * 1024]) { contents = parseRetroPak(read(f.offset, Math.min(len, f.size))); if (contents) break; }
    if (contents) out.push({ path: f.path, size: f.size, contents });
  }
  return out;
}
