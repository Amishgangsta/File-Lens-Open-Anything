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
 * Godot games: the .pck package (separate, or built into the end of the game's program).
 * Formats 1 (Godot 3) to 4 (Godot 4.7). Lists every file with its size and MD5, checks each MD5,
 * maps exported files back to the project's own paths (.remap / .import), and sorts the contents.
 * Nothing is run. Encrypted packages are named as such; their file list cannot be read without the key.
 */

export type GodotFile = { path: string; offset: number; size: number; md5: string; encrypted: boolean; original?: string };
export type GodotPack = {
  pckStart: number;
  embedded: boolean;
  formatVersion: number;
  godotVersion: string;
  flags: number;
  directoryEncrypted: boolean;
  files: GodotFile[];
  kinds: { kind: string; count: number; bytes: number }[];
};

const MAGIC = 0x43504447; // "GDPC"

/** Where the package starts: 0 for a .pck file, or the start of a package built into a game program. */
export function findPck(b: Uint8Array): { start: number; embedded: boolean } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 4 && v.getUint32(0, true) === MAGIC) return { start: 0, embedded: false };
  if (b.length >= 12 && v.getUint32(b.length - 4, true) === MAGIC) {
    const size = Number(v.getBigUint64(b.length - 12, true));
    const start = b.length - 12 - size;
    if (start >= 0 && v.getUint32(start, true) === MAGIC) return { start, embedded: true };
  }
  return null;
}

export const GODOT_KIND: Record<string, string> = {
  gdc: 'GDScript (compiled)', gd: 'GDScript (source)', gde: 'GDScript (encrypted)', cs: 'C# script', remap: 'Path map', import: 'Import settings',
  ctex: 'Texture', stex: 'Texture (Godot 3)', tex: 'Texture', image: 'Image', png: 'Picture', jpg: 'Picture', webp: 'Picture', svg: 'Picture', ico: 'Icon',
  scn: 'Scene (binary)', tscn: 'Scene (text)', res: 'Resource (binary)', tres: 'Resource (text)', mesh: 'Mesh', material: 'Material',
  oggvorbisstr: 'Music (Ogg)', oggstr: 'Music (Ogg)', mp3str: 'Music (MP3)', sample: 'Sound', wav: 'Sound', ogg: 'Music (Ogg)',
  gdshader: 'Shader', gdshaderinc: 'Shader include', shader: 'Shader', po: 'Translation', translation: 'Translation', fontdata: 'Font', ttf: 'Font', otf: 'Font',
  cfg: 'Settings', godot: 'Project settings', binary: 'Project settings (binary)', json: 'Data', txt: 'Text',
};

export function parsePck(b: Uint8Array): GodotPack {
  const at = findPck(b);
  if (!at) throw new Error('No Godot package (GDPC) at the start or the end of this file.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const s = at.start;
  const formatVersion = v.getUint32(s + 4, true);
  const godotVersion = [8, 12, 16].map((o) => v.getUint32(s + o, true)).join('.');
  if (formatVersion < 1 || formatVersion > 4) throw new Error(`Godot package format ${formatVersion} is not known (known: 1 to 4).`);
  let flags = 0, fileBase = 0, p: number;
  if (formatVersion === 1) p = s + 20 + 64;
  else {
    flags = v.getUint32(s + 20, true);
    fileBase = Number(v.getBigUint64(s + 24, true));
    if (formatVersion >= 3) p = s + Number(v.getBigUint64(s + 32, true));
    else p = s + 32 + 64;
  }
  const relBase = formatVersion >= 3 || (flags & 2) !== 0; // offsets measured from the package start
  if (relBase) fileBase += s;
  const directoryEncrypted = (flags & 1) !== 0;
  const files: GodotFile[] = [];
  if (!directoryEncrypted) {
    const count = v.getUint32(p, true); p += 4;
    if (count > 2_000_000) throw new Error(`Godot package lists ${count} files, which is not believable; the file may be damaged.`);
    const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const len = v.getUint32(p, true); p += 4;
      const path = dec.decode(b.subarray(p, p + len)).replace(/\0+$/, ''); p += len;
      const off = Number(v.getBigUint64(p, true)), size = Number(v.getBigUint64(p + 8, true)); p += 16;
      const md5 = [...b.subarray(p, p + 16)].map((x) => x.toString(16).padStart(2, '0')).join(''); p += 16;
      let fflags = 0;
      if (formatVersion >= 2) { fflags = v.getUint32(p, true); p += 4; }
      files.push({ path: path.replace(/^res:\/\//, ''), offset: (formatVersion === 1 ? s : fileBase) + off, size, md5, encrypted: (fflags & 1) !== 0 });
    }
  }
  // Exported files carry a .remap or .import note naming the project's own file.
  const byPath = new Map(files.map((f) => [f.path, f]));
  const text = (f: GodotFile) => new TextDecoder().decode(b.subarray(f.offset, f.offset + Math.min(f.size, 64 * 1024)));
  for (const f of files) {
    if (f.encrypted || !/\.(remap|import)$/.test(f.path)) continue;
    const m = /^\s*path(?:\.[\w]+)?="res:\/\/([^"]+)"/m.exec(text(f));
    const target = m && byPath.get(m[1]);
    if (target && !target.original) target.original = f.path.replace(/\.(remap|import)$/, '');
  }
  const kinds = new Map<string, { count: number; bytes: number }>();
  for (const f of files) {
    const ext = /\.([A-Za-z0-9]+)$/.exec(f.path)?.[1].toLowerCase() ?? '';
    const k = GODOT_KIND[ext] ?? (ext ? `.${ext}` : 'no extension');
    const e = kinds.get(k) ?? { count: 0, bytes: 0 };
    e.count++; e.bytes += f.size; kinds.set(k, e);
  }
  return {
    pckStart: s, embedded: at.embedded, formatVersion, godotVersion, flags, directoryEncrypted, files,
    kinds: [...kinds].map(([kind, x]) => ({ kind, ...x })).sort((a, c) => c.bytes - a.bytes),
  };
}

/** The bytes of one file inside the package. */
export function pckFileBytes(b: Uint8Array, f: GodotFile): Uint8Array {
  return b.subarray(f.offset, f.offset + f.size);
}
