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
 * Game cartridge files (ROMs) recognised by their bytes, not their names: which console, which CPU,
 * where the code loads and starts, and what the cartridge's own header says. Used to open the code
 * for the right CPU in the code view.
 */

import { bestLayout, atari5200Layouts, ATARI5200_VECTORS } from './m6502';

export type RomInfo = {
  console: string;
  format: string;
  cpu: string;
  /** rizin architecture name and bits for the code view. */
  arch: string; bits: number;
  /** Where the file's first byte sits in the console's memory, when the file maps simply. */
  base?: number;
  /** Where the code starts (reset/entry address), when the header gives it. */
  entry?: number;
  title?: string;
  facts: Array<{ label: string; value: string }>;
};

const ascii = (b: Uint8Array, o: number, n: number) => { let s = ''; for (let i = o; i < o + n && i < b.length; i++) s += b[i] >= 0x20 && b[i] < 0x7f ? String.fromCharCode(b[i]) : ' '; return s.replace(/\s+/g, ' ').trim(); };
const le16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const be32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const hex = (n: number, w = 4) => `0x${n.toString(16).toUpperCase().padStart(w, '0')}`;

const NINTENDO_LOGO = [0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d];

/**
 * Recognises a cartridge from its bytes. `head` is the start of the file; `tail` the last bytes (for
 * formats whose header is at the end); `size` the whole file's size.
 */
export function identifyRom(name: string, size: number, head: Uint8Array, tail?: Uint8Array): RomInfo | null {
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  const end = tail ?? (head.length === size ? head : undefined);

  // NES (iNES / NES 2.0): "NES" 0x1A, then PRG and CHR bank counts.
  if (head[0] === 0x4e && head[1] === 0x45 && head[2] === 0x53 && head[3] === 0x1a) {
    const prg = head[4] * 16384, chr = head[5] * 8192, mapper = (head[6] >> 4) | (head[7] & 0xf0);
    const nes2 = (head[7] & 0x0c) === 0x08;
    const trainer = head[6] & 0x04 ? 512 : 0;
    const prgStart = 16 + trainer;
    // With 16 or 32 KB of program the last bank sits at 0xC000 or 0x8000; the reset vector is its last-but-two bytes.
    const vecAt = prgStart + prg - 4;
    const entry = prg && prg <= 32768 && vecAt + 2 <= head.length ? le16(head, vecAt) : undefined;
    return {
      console: 'Nintendo Entertainment System', format: nes2 ? 'NES 2.0 (iNES)' : 'iNES', cpu: '6502 (Ricoh 2A03)', arch: '6502', bits: 8,
      base: prg <= 32768 ? 0x10000 - prg : undefined, entry,
      facts: [{ label: 'Program (PRG)', value: `${prg / 1024} KB` }, { label: 'Graphics (CHR)', value: chr ? `${chr / 1024} KB` : 'none (graphics in RAM)' }, { label: 'Mapper', value: String(mapper) },
        { label: 'Mirroring', value: head[6] & 0x08 ? 'four-screen' : head[6] & 0x01 ? 'vertical' : 'horizontal' }, { label: 'Battery-backed save', value: head[6] & 0x02 ? 'yes' : 'no' }, ...(trainer ? [{ label: 'Trainer', value: '512 bytes' }] : []),
        ...(entry !== undefined ? [{ label: 'Starts at (reset)', value: hex(entry) }] : [])],
    };
  }

  // Nintendo 64: first word in big-endian (.z64), byte-swapped (.v64) or little-endian (.n64) order.
  const n64 = be32(head, 0);
  if (size >= 0x101000 && (n64 === 0x80371240 || n64 === 0x37804012 || n64 === 0x40123780)) {
    const order = n64 === 0x80371240 ? 'big-endian (.z64)' : n64 === 0x37804012 ? 'byte-swapped (.v64)' : 'little-endian (.n64)';
    const title = n64 === 0x80371240 ? ascii(head, 0x20, 20) : undefined;
    return { console: 'Nintendo 64', format: `N64 ROM, ${order}`, cpu: 'MIPS R4300i', arch: 'mips', bits: 32, title, entry: n64 === 0x80371240 ? be32(head, 0x08) : undefined,
      facts: [{ label: 'Byte order', value: order }, ...(title ? [{ label: 'Title', value: title }, { label: 'Game code', value: ascii(head, 0x3b, 4) }] : [])] };
  }

  // Game Boy Advance: fixed byte 0x96 at 0xB2 and a header checksum over 0xA0–0xBC.
  if (head.length >= 0xc0 && head[0xb2] === 0x96) {
    let sum = 0; for (let i = 0xa0; i <= 0xbc; i++) sum = (sum - head[i]) & 0xff;
    if (((sum - 0x19) & 0xff) === head[0xbd]) {
      return { console: 'Game Boy Advance', format: 'GBA ROM', cpu: 'ARM7TDMI', arch: 'arm', bits: 32, base: 0x08000000, entry: 0x08000000, title: ascii(head, 0xa0, 12),
        facts: [{ label: 'Title', value: ascii(head, 0xa0, 12) }, { label: 'Game code', value: ascii(head, 0xac, 4) }, { label: 'Maker', value: ascii(head, 0xb0, 2) }, { label: 'Header checksum', value: 'correct' }] };
    }
  }

  // Game Boy / Game Boy Color: the Nintendo logo at 0x104.
  if (head.length >= 0x150 && NINTENDO_LOGO.every((v, i) => head[0x104 + i] === v)) {
    const cgb = head[0x143];
    let sum = 0; for (let i = 0x134; i <= 0x14c; i++) sum = (sum - head[i] - 1) & 0xff;
    return { console: cgb === 0xc0 ? 'Game Boy Color (only)' : cgb === 0x80 ? 'Game Boy Color (also plays on Game Boy)' : 'Game Boy', format: 'Game Boy ROM', cpu: 'Sharp SM83', arch: 'gb', bits: 8, base: 0, entry: 0x100,
      title: ascii(head, 0x134, cgb & 0x80 ? 11 : 16),
      facts: [{ label: 'Title', value: ascii(head, 0x134, cgb & 0x80 ? 11 : 16) }, { label: 'Cartridge type', value: hex(head[0x147], 2) }, { label: 'ROM size', value: `${32 << head[0x148]} KB` }, { label: 'Header checksum', value: sum === head[0x14d] ? 'correct' : 'does not match' }] };
  }

  // Sega Genesis / Mega Drive: "SEGA" at 0x100.
  if (head.length >= 0x200 && /^ ?SEGA/.test(ascii(head, 0x100, 16))) {
    const title = ascii(head, 0x150, 48) || ascii(head, 0x120, 48);
    return { console: ascii(head, 0x100, 16).includes('32X') ? 'Sega 32X' : 'Sega Genesis / Mega Drive', format: 'Genesis ROM (binary)', cpu: 'Motorola 68000', arch: 'm68k', bits: 32, base: 0, entry: be32(head, 4), title,
      facts: [{ label: 'System', value: ascii(head, 0x100, 16) }, { label: 'Title (overseas)', value: ascii(head, 0x150, 48) }, { label: 'Title (Japan)', value: ascii(head, 0x120, 48) }, { label: 'Product code', value: ascii(head, 0x180, 14) },
        { label: 'Regions', value: ascii(head, 0x1f0, 3) || 'not given' }, { label: 'Starts at (reset)', value: hex(be32(head, 4), 6) }] };
  }

  // Super Nintendo: internal header at 0x7FC0 (LoROM) or 0xFFC0 (HiROM), after a 512-byte copier header when present.
  for (const copier of size % 1024 === 512 ? [512, 0] : [0, 512]) {
    for (const [off, mode] of [[0x7fc0, 'LoROM'], [0xffc0, 'HiROM']] as const) {
      const h = copier + off;
      if (h + 0x40 > head.length) continue;
      const comp = le16(head, h + 0x1c), sum = le16(head, h + 0x1e);
      if (((comp ^ sum) & 0xffff) !== 0xffff) continue;
      const title = ascii(head, h, 21);
      return { console: 'Super Nintendo', format: `SNES ROM, ${mode}${copier ? ', with a 512-byte copier header' : ''}`, cpu: '65816 (Ricoh 5A22)', arch: 'snes', bits: 16, entry: le16(head, h + 0x3c), title,
        facts: [{ label: 'Title', value: title }, { label: 'Memory map', value: mode }, { label: 'ROM size', value: `${(1 << head[h + 0x17])} KB` }, { label: 'Checksum pair', value: 'consistent' }, { label: 'Starts at (reset)', value: hex(le16(head, h + 0x3c)) }] };
    }
  }

  // Atari 5200: 4–32 KB cartridges in 0x4000–0xBFFF (16 KB and smaller ones appear more than once). The last
  // bytes are fixed: title (20 characters, 0xBFE8), copyright year (0xBFFC–0xBFFD, or 0xFF at 0xBFFD to skip the
  // title screen) and the start address (0xBFFE).
  if ((ext === 'a52' || ext === 'bin') && end && [4096, 8192, 16384, 32768].includes(size) && end.length >= 24) {
    const n = end.length;
    const start = le16(end, n - 2);
    let base = size === 32768 ? 0x4000 : Math.floor(start / size) * size;
    if (ext === 'a52' && start >= 0x4000 && start <= 0xbfff && base >= 0x4000) {
      // How the cartridge is wired decides which bytes sit at each address. A 16 KB cartridge can be one chip
      // (0x4000–0x7FFF) or two 8 KB chips (0x6000–0x9FFF, QIX): when the whole file is here, follow the code from
      // the start address in each wiring and keep the one whose code reads sensibly (the same choice the
      // reassembler makes), so the code view and the facts use the right addresses.
      let loads = `${hex(base)}–${hex(base + size - 1)}${size < 32768 ? ' (also repeated up to 0xBFFF)' : ''}`;
      if (head.length === size) {
        const map = bestLayout(head, atari5200Layouts(size), [start], ATARI5200_VECTORS);
        const segs = [...map.layout.segments].sort((a, b) => a.fileOffset - b.fileOffset);
        if (segs.every((sg, i) => i === 0 || (sg.addr === segs[i - 1].addr + segs[i - 1].size && sg.fileOffset === segs[i - 1].fileOffset + segs[i - 1].size))) {
          base = segs[0].addr;
          loads = `${hex(base)}–${hex(base + size - 1)}; ${map.layout.name} (chosen by following the code from the start address)`;
        }
      }
      // Title and year are in the console's own character codes: the low 6 bits are the character, the top 2 its colour.
      const ch = (v: number) => { const c = v & 0x3f; return c === 0 ? ' ' : c < 0x40 ? String.fromCharCode(c + 0x20) : ' '; };
      const title = Array.from(end.subarray(n - 24, n - 4), ch).join('').replace(/\s+/g, ' ').trim();
      const skip = end[n - 3] === 0xff;
      const year = skip ? '' : `19${ch(end[n - 4])}${ch(end[n - 3])}`.replace(/\s/g, '');
      return { console: 'Atari 5200', format: 'Atari 5200 cartridge', cpu: '6502C (SALLY)', arch: '6502', bits: 8, base, entry: start, ...(title ? { title } : {}),
        facts: [{ label: 'Cartridge size', value: `${size / 1024} KB` }, { label: 'Loads at', value: loads }, { label: 'Starts at', value: hex(start) },
          ...(title ? [{ label: 'Title (start screen)', value: title }] : []), ...(year && /^19\d\d$/.test(year) ? [{ label: 'Copyright year', value: year }] : []),
          { label: 'Title screen', value: skip ? 'skipped (0xFF at 0xBFFD)' : 'shown by the console' }] };
    }
  }
  return null;
}
