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
 * "What is this?" — identifies a file, folder or website from its first bytes, its archive
 * directory or its folder listing, and says in plain English what it is and what File Lens
 * can do with it. Pure functions: the desktop app and the browser build feed them the bytes.
 */

export type TargetKind =
  | 'apk' | 'aab' | 'apk-set' | 'jar' | 'dex' | 'zip'
  | 'pe-exe' | 'pe-dll' | 'dotnet-exe' | 'dotnet-dll'
  | 'elf-exe' | 'elf-shared' | 'elf-object' | 'elf-core' | 'kmod' | 'kernel' | 'dtb' | 'firmware'
  | 'macho' | 'java-class' | 'wasm' | 'pyc' | 'beam' | 'evm' | 'sbpf' | 'v8cache' | 'gpu' | 'model' | 'asar'
  | 'gzip' | 'tar' | '7z' | 'rar' | 'xz' | 'bzip2' | 'zstd'
  | 'pdf' | 'png' | 'jpeg' | 'gif' | 'webp' | 'sqlite' | 'pcap' | 'netrec' | 'radio' | 'logic' | 'ntfs' | 'javascript'
  | 'office-docx' | 'office-xlsx' | 'office-pptx' | 'opendocument' | 'ipa' | 'vsix' | 'nupkg'
  | 'ole-msi' | 'ole-doc' | 'ole' | 'deb' | 'rpm' | 'iso' | 'dmg' | 'disk-image' | 'cab' | 'lnk'
  | 'gc-disc' | 'wii-disc' | 'gc-dol' | 'game-rom' | 'dc-gdi' | 'dc-track' | 'psp-disc'
  | 'video' | 'audio' | 'font' | 'encrypted-zip'
  | 'godot-pck' | 'godot-game' | 'electron-app' | 'dotnet-app' | 'unity-game' | 'unreal-game' | 'unreal-package' | 'node-project' | 'web-project' | 'folder'
  | 'rtf' | 'office-xml'
  | 'website' | 'text' | 'empty' | 'unknown';

export type Fact = { label: string; value: string };

export type Triage = {
  kind: TargetKind;
  /** Short type name, e.g. "Windows program (64-bit)". */
  label: string;
  /** One or two sentences for a person. */
  plainEnglish: string;
  facts: Fact[];
  /** True when File Lens has a full inspector for this kind today. */
  inspector: 'apk' | null;
  nextSteps: string[];
};

/** Stands for everything inside a target while Clean room is on: it wasn't looked at, which is something else than 0 or "none". */
export const NOT_LOOKED_AT: Fact = { label: 'Inside', value: 'not looked at (Clean room)' };
/** Said from the page's source, not from what the server or a visitor shows. */
const FROM_THE_SOURCE = ['Title', 'Script tags', 'Scripts from other sites', 'Technology hints'];
/** Their sentence says something from inside. This one doesn't. */
const SAID_FROM_OUTSIDE: Partial<Record<TargetKind, string>> = {
  'dc-track': 'The data track of a Sega Dreamcast disc.', 'dc-gdi': 'The track list of a Sega Dreamcast GD-ROM disc.',
  website: 'A website. File Lens fetched its first page. Run the full website inspection below for every page, screenshots, network and cookies.',
};
/** Clean room: what kind of target it is and what can be seen from outside (a file's size, a folder's names, a website's answer). */
export function fromOutside(t: Triage, target: 'file' | 'folder' | 'website'): Triage {
  if (t.kind === 'empty') return t;
  const facts = target === 'folder' ? t.facts : [...t.facts.filter((f) => (target === 'file' ? f.label === 'Size' : !FROM_THE_SOURCE.includes(f.label) && f.label !== NOT_LOOKED_AT.label)), NOT_LOOKED_AT];
  return { ...t, plainEnglish: SAID_FROM_OUTSIDE[t.kind] ?? t.plainEnglish, facts, nextSteps: [], inspector: null };
}

export type FileInput = {
  name: string;
  size: number;
  /** The first bytes of the file (64 KiB is plenty). */
  head: Uint8Array;
  /** Entry names when the file is a ZIP archive (from its central directory). */
  zipEntries?: string[];
  /** The last bytes of the file (12 are enough), to see a package appended to a program (Godot). */
  tail?: Uint8Array;
};

export type FolderInput = {
  name: string;
  /** Paths relative to the folder, '/'-separated, folders ending in '/'. */
  entries: string[];
};

// ── Byte helpers ────────────────────────────────────────────────────────────

const u16 = (b: Uint8Array, o: number) => (o + 2 <= b.length ? b[o] | (b[o + 1] << 8) : -1);
const u32 = (b: Uint8Array, o: number) => (o + 4 <= b.length ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : -1);
const u16be = (b: Uint8Array, o: number) => (o + 2 <= b.length ? (b[o] << 8) | b[o + 1] : -1);
const u32be = (b: Uint8Array, o: number) => (o + 4 <= b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : -1);
const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));
const ext = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '');

// ── PE (Windows .exe / .dll) ────────────────────────────────────────────────

const PE_MACHINES: Record<number, string> = {
  0x14c: 'x86 (32-bit)', 0x8664: 'x86-64', 0x1c0: 'ARM', 0x1c4: 'ARM Thumb-2', 0xaa64: 'ARM64', 0x200: 'Itanium',
};
const PE_SUBSYSTEMS: Record<number, string> = {
  1: 'native (driver)', 2: 'Windows GUI', 3: 'Windows console', 9: 'Windows CE', 10: 'EFI application',
  11: 'EFI boot driver', 12: 'EFI runtime driver', 14: 'Xbox', 16: 'Windows boot application',
};

export type PeHeader = {
  machine: string; bits: 32 | 64; isDll: boolean; subsystem: string; dotnet: boolean;
  timestamp: number; sections: number; signed: boolean;
};

// .NET ReadyToRun images XOR the machine field with a value naming the target OS.
const R2R_OS: Record<number, string> = { 0x4644: 'macOS', 0xadc4: 'FreeBSD', 0x7b79: 'Linux', 0x1993: 'NetBSD', 0x1992: 'SunOS' };

function describeMachine(machine: number): string {
  if (PE_MACHINES[machine]) return PE_MACHINES[machine];
  for (const [mask, os] of Object.entries(R2R_OS)) {
    const real = machine ^ Number(mask);
    if (PE_MACHINES[real]) return `${PE_MACHINES[real]} (.NET ReadyToRun, built for ${os})`;
  }
  return `machine 0x${machine.toString(16)}`;
}

export function readPeHeader(b: Uint8Array): PeHeader | null {
  if (!startsWith(b, [0x4d, 0x5a])) return null;
  const peOff = u32(b, 0x3c);
  if (peOff < 0 || !startsWith(b, [0x50, 0x45, 0, 0], peOff)) return null;
  const coff = peOff + 4;
  const machine = u16(b, coff);
  const sections = u16(b, coff + 2);
  const timestamp = u32(b, coff + 4);
  const optSize = u16(b, coff + 16);
  const characteristics = u16(b, coff + 18);
  const opt = coff + 20;
  const magic = u16(b, opt);
  if (magic !== 0x10b && magic !== 0x20b) return null;
  const bits = magic === 0x20b ? 64 : 32;
  const subsystem = u16(b, opt + 68);
  const dirBase = opt + (bits === 64 ? 112 : 96);
  const numDirs = u32(b, dirBase - 4);
  const dir = (i: number) => (i < numDirs && dirBase + i * 8 + 8 <= opt + optSize ? { rva: u32(b, dirBase + i * 8), size: u32(b, dirBase + i * 8 + 4) } : { rva: 0, size: 0 });
  return {
    machine: describeMachine(machine),
    bits,
    isDll: (characteristics & 0x2000) !== 0,
    subsystem: PE_SUBSYSTEMS[subsystem] ?? `subsystem ${subsystem}`,
    dotnet: dir(14).size > 0,          // CLR runtime header
    timestamp,
    sections,
    signed: dir(4).size > 0,           // certificate table (Authenticode)
  };
}

// ── ELF (Linux and Android programs and libraries) ──────────────────────────

const ELF_MACHINES: Record<number, string> = {
  3: 'x86 (32-bit)', 8: 'MIPS', 20: 'PowerPC', 21: 'PowerPC 64', 40: 'ARM', 62: 'x86-64', 183: 'ARM64 (AArch64)', 243: 'RISC-V',
};

export type ElfHeader = { bits: 32 | 64; machine: string; type: 'executable' | 'shared' | 'relocatable' | 'core' | 'other'; pie: boolean; interpreter?: string };

export function readElfHeader(b: Uint8Array): ElfHeader | null {
  if (!startsWith(b, [0x7f, 0x45, 0x4c, 0x46])) return null;
  const bits = b[4] === 2 ? 64 : 32;
  const little = b[5] !== 2;
  const r16 = (o: number) => (little ? u16(b, o) : u16be(b, o));
  const r32 = (o: number) => (little ? u32(b, o) : u32be(b, o));
  const r64 = (o: number) => r32(little ? o : o + 4) + (little ? r32(o + 4) : r32(o)) * 2 ** 32;
  const eType = r16(16);
  const machine = r16(18);
  const phoff = bits === 64 ? r64(32) : r32(28);
  const phentsize = r16(bits === 64 ? 54 : 42);
  const phnum = r16(bits === 64 ? 56 : 44);
  let interpreter: string | undefined;
  for (let i = 0; i < phnum && phoff + (i + 1) * phentsize <= b.length; i++) {
    const ph = phoff + i * phentsize;
    if (r32(ph) !== 3) continue; // PT_INTERP
    const off = bits === 64 ? r64(ph + 8) : r32(ph + 4);
    const size = bits === 64 ? r64(ph + 32) : r32(ph + 16);
    if (off + size <= b.length) interpreter = ascii(b, off, size).replace(/\0+$/, '');
  }
  const type = eType === 2 ? 'executable' : eType === 3 ? 'shared' : eType === 1 ? 'relocatable' : eType === 4 ? 'core' : 'other';
  return { bits, machine: ELF_MACHINES[machine] ?? `machine ${machine}`, type, pie: eType === 3 && !!interpreter, interpreter };
}

// ── ZIP central directory (used by the desktop app to list entries cheaply) ──

/** Finds the end-of-central-directory record in the last bytes of a ZIP file. */
export function findZipDirectory(tail: Uint8Array, fileSize: number): { offset: number; size: number; count: number } | null {
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      const count = u16(tail, i + 10);
      const size = u32(tail, i + 12);
      const offset = u32(tail, i + 16);
      if (offset + size <= fileSize) return { offset, size, count };
    }
  }
  return null;
}

/** Reads entry names from a ZIP central directory. */
export function readZipEntryNames(dir: Uint8Array, max = 20000): string[] {
  const names: string[] = [];
  let p = 0;
  while (p + 46 <= dir.length && names.length < max) {
    if (u32(dir, p) !== 0x02014b50) break;
    const nameLen = u16(dir, p + 28);
    const extraLen = u16(dir, p + 30);
    const commentLen = u16(dir, p + 32);
    names.push(new TextDecoder().decode(dir.subarray(p + 46, p + 46 + nameLen)));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

// ── Identification ──────────────────────────────────────────────────────────

/** True when the first local file header has the "encrypted" flag set. */
function zipEncrypted(b: Uint8Array): boolean {
  return u32(b, 0) === 0x04034b50 && (u16(b, 6) & 1) === 1;
}

function looksLikeText(b: Uint8Array): boolean {
  if (b.length === 0) return false;
  // Everything read so far (up to the first 64 KiB), not just the start: data files often begin with something text-like.
  const sample = b.subarray(0, Math.min(b.length, 64 * 1024));
  let bad = 0, high = 0;
  for (const c of sample) {
    if (c === 0 || c < 9 || (c > 13 && c < 32) || c === 0x7f) bad++;
    else if (c >= 0x80) high++;
  }
  if (bad / sample.length >= 0.02) return false;
  if (!high) return true;
  // Bytes above 127: real text is valid UTF-8 (a cut-off character at the very end is allowed),
  // or Latin-1 with only a few accented letters. Filler like 0xFF and machine code fail both.
  try { new TextDecoder('utf-8', { fatal: true }).decode(sample.subarray(0, Math.max(0, sample.length - (sample.length === b.length ? 0 : 3)))); return true; } catch { /* not UTF-8 */ }
  return high / sample.length < 0.05 && !sample.includes(0xff) && !sample.includes(0xfe);
}

import { logicFormat } from './logic';
import { ntfsKind } from './ntfs';
import { formatHz, iqFromName, isIqName } from './iq';
import { webRecordingFormat, type WebFormat } from './netrec';
import { isV8Cache } from './v8cache';
import { isGpuCode } from './gpu';
import { isGguf, isSafetensors } from './model';
import { compressionAt, isKernelConfigText, isKernelImage } from './kernelImage';
import { isDtb, readDeviceTree } from './devicetree';

/** Firmware containers recognised by the bytes at the start of the file. */
function firmwareKindAt(b: Uint8Array): string | undefined {
  const at = (o: number, s: number[]) => s.every((x, k) => b[o + k] === x);
  const str = (o: number, s: string) => [...s].every((c, k) => b[o + k] === c.charCodeAt(0));
  if (at(0, [0x27, 0x05, 0x19, 0x56])) return 'U-Boot uImage';
  if (isDtb(b)) { try { const total = new DataView(b.buffer, b.byteOffset).getUint32(4); if (total <= b.length && readDeviceTree(b.subarray(0, total)).root.children.some((c) => c.name === 'images')) return 'FIT'; } catch { /* not FIT */ } }
  if (str(0, 'HDR0')) return 'TRX';
  if (str(0, 'hsqs') || str(0, 'sqsh')) return 'SquashFS';
  if (str(0, 'UBI#')) return 'UBI';
  if (at(0, [0x85, 0x19]) || at(0, [0x19, 0x85])) return 'JFFS2';
  if (at(0, [0x45, 0x3d, 0xcd, 0x28])) return 'CramFS';
  if (str(0, 'ANDROID!')) return 'Android boot image';
  if (at(0, [0x3a, 0xff, 0x26, 0xed])) return 'Android sparse image';
  if (str(0x1014, 'fwup-ptn ')) return 'TP-Link';
  if (at(16, [0x5a, 0xa5, 0xf0, 0x0f])) return 'SPI flash dump with Intel descriptor';
  if (str(40, '_FVH')) return 'UEFI firmware volume';
  return undefined;
}
import { pythonVersionOfMagic } from './pyc';
import { isPspDisc } from './psp';
import { parseDol, readDiscHeader } from './gamecube';
import { identifyRom } from './roms';
import { parseGdi, readDreamcastHeader } from './dreamcast';

const t = (kind: TargetKind, label: string, plainEnglish: string, facts: Fact[] = [], nextSteps: string[] = [], inspector: Triage['inspector'] = null): Triage =>
  ({ kind, label, plainEnglish, facts, nextSteps, inspector });

/** Shown on a program that carries a Godot game package at its end. */
export const GODOT_FACT: Fact = { label: 'Godot game', value: 'yes: the game package is built into this program' };

const COMING = 'A full inspector for this type is planned; for now File Lens records its identity and hash.';
const OFFICE_NEXT = 'Office inspection below: VBA and Excel 4 macros (with their code), DDE, remote templates and links, embedded objects';

const WEB_REC: Record<WebFormat, string> = { har: 'Web recording (HAR)', mitmproxy: 'Web recording (mitmproxy flows)', saz: 'Web recording (Fiddler .saz)', qlog: 'QUIC / HTTP-3 recording (qlog)', playwright: 'Playwright test trace' };
const webRecTriage = (f: WebFormat, facts: Fact[]) => t('netrec', WEB_REC[f], f === 'playwright'
  ? 'A Playwright trace: the steps a browser test took, their times and errors, the console messages and the network requests with their saved bodies. File Lens reads it itself without replaying anything.'
  : f === 'qlog' ? 'A qlog recording of QUIC connections (HTTP/3): packets, losses, how the connection ended, and the HTTP/3 requests. File Lens reads it itself.'
  : 'Saved web traffic (from a browser, mitmproxy or Fiddler): every request and answer with headers, bodies and timings. File Lens reads it itself without contacting any address in it, and groups the requests into the app\'s API.', facts, ['See the recording below: overview, requests, API surface.']);

const logicTriage = (what: string, facts: Fact[]) => t('logic', `Logic-analyser recording: ${what}`, 'Digital signals recorded with a logic analyser (sigrok/PulseView, Saleae) or a simulator: wires going high and low. File Lens reads every channel, shows the waveforms, guesses which wires are UART, I²C or SPI, and decodes the bytes on them.', facts, ['See the recording below: waveforms, channels, decoders.']);

const NTFS_WHAT = { image: ['NTFS volume image', 'An image of one NTFS partition (Windows). File Lens reads its file table ($MFT) and change journal ($UsnJrnl) straight from it, without mounting it.'], mft: ['NTFS master file table ($MFT)', 'The table of every file and folder on a Windows (NTFS) volume, copied off it: names, sizes, two sets of times, hidden streams, and deleted entries still listed.'], usn: ['NTFS change journal ($UsnJrnl:$J)', 'The journal Windows keeps of every file created, changed, renamed and deleted on an NTFS volume, with times.'] } as const;

export function identifyFile(f: FileInput): Triage {
  const b = f.head;
  const e = ext(f.name);
  const sizeFact: Fact = { label: 'Size', value: `${f.size.toLocaleString()} bytes` };

  if (f.size === 0) return t('empty', 'Empty file', 'This file has no content.', [sizeFact]);
  if (isIqName(f.name)) {
    const iq = iqFromName(f.name);
    return t('radio', /\.sigmf-/i.test(f.name) ? 'Radio recording (SigMF)' : 'Radio recording (I/Q samples)', 'Raw samples from a software-defined radio (rtl_sdr, rtl_433, GQRX, SDR++, SigMF). File Lens reads the signal itself: its bursts, pulse timings and the bits they carry; rtl_433, when installed, decodes known devices (weather stations, remotes, sensors).',
      [sizeFact, ...(iq.format ? [{ label: 'Samples', value: iq.format }] : []), ...(iq.rate ? [{ label: 'Sample rate', value: `${iq.rate.toLocaleString()} /s` }] : []), ...(iq.centerHz ? [{ label: 'Centre', value: formatHz(iq.centerHz) }] : [])], ['See the recording below: signal, bursts, bits, rtl_433.']);
  }
  if (ascii(b, 0, 16) === '-==--==--==--==-') return t('unreal-package', 'Unreal Engine IoStore container (.utoc)', 'The table of contents of an Unreal Engine container; the data is in the .ucas file next to it.', [sizeFact], ['See the Unreal inspection below.']);
  if (e === 'pak' && ascii(b, 0, 4) !== 'PACK') return t('unreal-package', 'Unreal Engine package (.pak)', 'A package of game files, most likely from an Unreal Engine game (its file list is at the end of the file).', [sizeFact], ['See the Unreal inspection below.']);

  // ZIP family
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06])) {
    const names = f.zipEntries ?? [];
    const has = (n: string) => names.includes(n);
    const facts = [sizeFact, { label: 'Archive entries', value: names.length ? names.length.toLocaleString() : 'not listed' }];
    if (has('AndroidManifest.xml') || (e === 'apk' && names.length === 0)) {
      const dex = names.filter((n) => /^classes\d*\.dex$/.test(n)).length;
      const abis = [...new Set(names.filter((n) => n.startsWith('lib/')).map((n) => n.split('/')[1]))].filter(Boolean);
      return t('apk', 'Android app (APK)',
        'An Android app package. File Lens can inspect its manifest, permissions, components, code, resources, signatures and security, and write a build brief.',
        [...facts, { label: 'DEX files', value: String(dex) }, { label: 'Native code for', value: abis.join(', ') || 'none' }],
        ['Open the full APK inspection'], 'apk');
    }
    if (has('base/manifest/AndroidManifest.xml')) return t('aab', 'Android App Bundle (AAB)', 'An Android App Bundle: the format apps are uploaded to Google Play in. It contains the app split into modules.', facts, [COMING]);
    if (names.some((n) => /\.apk$/i.test(n)) && (has('manifest.json') || has('toc.pb') || ['xapk', 'apks', 'apkm'].includes(e))) {
      return t('apk-set', 'Android app set (XAPK/APKS)', 'A bundle of several APK files (a base app plus splits for languages, screen sizes or CPU types).', [...facts, { label: 'APK files inside', value: String(names.filter((n) => /\.apk$/i.test(n)).length) }], ['Extract the APK files and open the base APK']);
    }
    if (has('META-INF/MANIFEST.MF') || names.some((n) => n.endsWith('.class')) || e === 'jar') {
      return t('jar', 'Java archive (JAR)', 'A Java program or library: compiled Java classes packed in a ZIP file.', [...facts, { label: 'Classes', value: String(names.filter((n) => n.endsWith('.class')).length) }], [COMING]);
    }
    if (has('[Content_Types].xml')) {
      if (names.some((n) => n.startsWith('word/'))) return t('office-docx', `Word document (.${['docm', 'dotm', 'dotx'].includes(e) ? e : 'docx'})`, 'A Microsoft Word document (a ZIP of XML files).', facts, [OFFICE_NEXT]);
      if (names.some((n) => n.startsWith('xl/'))) return t('office-xlsx', `Excel workbook (.${['xlsm', 'xlsb', 'xltm', 'xltx', 'xlam'].includes(e) ? e : 'xlsx'})`, 'A Microsoft Excel workbook (a ZIP of XML files). It may contain macros if it is .xlsm.', facts, [OFFICE_NEXT]);
      if (names.some((n) => n.startsWith('ppt/'))) return t('office-pptx', `PowerPoint presentation (.${['pptm', 'ppsm', 'ppsx', 'potm', 'potx'].includes(e) ? e : 'pptx'})`, 'A Microsoft PowerPoint presentation (a ZIP of XML files).', facts, [OFFICE_NEXT]);
      if (has('extension.vsixmanifest')) return t('vsix', 'Visual Studio / VS Code extension (.vsix)', 'An editor extension package.', facts, [COMING]);
    }
    if (has('mimetype') && names.some((n) => n === 'content.xml')) return t('opendocument', 'OpenDocument file (LibreOffice)', 'A LibreOffice / OpenDocument text, spreadsheet or presentation.', facts, [OFFICE_NEXT]);
    if (names.some((n) => /^Payload\/[^/]+\.app\/$/.test(n) || /^Payload\/[^/]+\.app\//.test(n))) return t('ipa', 'iPhone/iPad app (IPA)', 'An iOS app package.', facts, ['Apple targets are parked for now.']);
    if (names.some((n) => n.endsWith('.nuspec'))) return t('nupkg', 'NuGet package (.nupkg)', 'A .NET library package from NuGet.', facts, [COMING]);
    const wz = webRecordingFormat(b, f.name, names); if (wz) return webRecTriage(wz, facts);
    if (logicFormat(b, f.name, names) === 'sr') return logicTriage('sigrok / PulseView session (.sr)', facts);
    if (zipEncrypted(b)) return t('encrypted-zip', 'Password-protected ZIP', 'A ZIP archive whose contents are encrypted. File Lens can list the names but not open the files without the password.', facts);
    return t('zip', 'ZIP archive', 'A ZIP archive. File Lens can list what is inside.', facts, [COMING]);
  }

  if (ascii(b, 0, 4) === 'GDPC') {
    const ver = [8, 12, 16].map((o) => u32(b, o)).join('.');
    return t('godot-pck', 'Godot game package (.pck)', 'The data of a game made with the Godot engine: its scripts, scenes, pictures, sounds and settings in one file.',
      [sizeFact, { label: 'Godot version', value: ver }, { label: 'Package format', value: String(u32(b, 4)) }], ['See the Godot inspection below: every file, the scripts as text, extract.']);
  }
  const godotInside = !!f.tail && f.tail.length >= 12 && ascii(f.tail, f.tail.length - 4, 4) === 'GDPC';
  // Firmware images (containers whose magic is at the start); FIT images are device trees with /images
  const fw = firmwareKindAt(b) ?? (/\.(img|bin|itb|rom|fw)\.(gz|xz|zst|bz2)$/i.test(f.name) && compressionAt(b) ? `${compressionAt(b)}-compressed image` : undefined);
  if (fw) return t('firmware', `Firmware image (${fw})`, 'A firmware image for a device (router, board, phone or PC flash). File Lens maps what is inside: boot headers, kernels, file systems, device trees and compressed parts, and guesses the CPU.', [sizeFact], ['See the firmware map below.']);

  // Flattened device trees (.dtb / overlays .dtbo)
  if (isDtb(b)) {
    const v = new DataView(b.buffer, b.byteOffset).getUint32(20);
    return t('dtb', /\.dtbo$/i.test(f.name) ? 'Device tree overlay (.dtbo)' : 'Device tree (.dtb)', 'A description of a board\'s hardware (CPUs, memory, buses, devices and their pins) that the boot loader hands to the Linux kernel. Overlays change a base tree, for example to add a sensor or a display.', [sizeFact, { label: 'Format version', value: String(v) }], ['See the device tree inspection below.']);
  }

  // Linux kernel images and build configs
  const kName = /^(vmlinuz|vmlinux|bzImage|zImage|Image|uImage-?linux|kernel\d*\.img|config-\d|\.config$|config\.gz$)/i.test(f.name.split('/').pop() ?? '');
  const headText = new TextDecoder().decode(b.subarray(0, 4096));
  if (isKernelImage(b) || isKernelConfigText(headText) || (kName && (compressionAt(b) || (readElfHeader(b)?.type === 'executable')))) {
    const cfg = isKernelConfigText(headText) || /config/i.test(f.name);
    return t('kernel', cfg ? 'Linux kernel build config' : 'Linux kernel image', cfg ? 'The settings a Linux kernel was built with (.config): which drivers and features are built in, built as modules, or left out.' : 'A Linux kernel, the core of the operating system that the boot loader starts. File Lens reads its header, unpacks it, and finds its version, who built it, with which compiler, and its build settings when they are inside.', [sizeFact], [cfg ? 'See the kernel config inspection below.' : 'See the kernel inspection below.']);
  }

  const pe = readPeHeader(b);
  if (pe) {
    const kind: TargetKind = pe.dotnet ? (pe.isDll ? 'dotnet-dll' : 'dotnet-exe') : pe.isDll ? 'pe-dll' : 'pe-exe';
    const what = pe.isDll ? 'library (DLL)' : 'program';
    const label = `${pe.dotnet ? '.NET ' : 'Windows '}${what} (${pe.bits}-bit)`;
    const plain = pe.dotnet
      ? `A .NET ${what} for Windows (it can also run on Linux and macOS with .NET). Its code is .NET bytecode, which can be read back into C# fairly closely.`
      : `A Windows ${what} compiled to machine code for ${pe.machine}.`;
    return t(kind, label, plain, [
      sizeFact,
      { label: 'CPU', value: pe.machine },
      { label: 'Kind', value: pe.isDll ? 'library (DLL)' : `program, ${pe.subsystem}` },
      { label: '.NET', value: pe.dotnet ? 'yes' : 'no' },
      { label: 'Digital signature', value: pe.signed ? 'present (not yet verified)' : 'none' },
      { label: 'Sections', value: String(pe.sections) },
      { label: 'Build timestamp', value: pe.timestamp ? new Date(pe.timestamp * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC (can be faked or a hash)' : 'none' },
      ...(godotInside ? [GODOT_FACT] : []),
    ], ['See the full program inspection below.']);
  }

  // AI model files: GGUF (llama.cpp / Ollama) and safetensors (Hugging Face), and sharded safetensors index files.
  if (isGguf(b) || isSafetensors(b, f.size) || /\.safetensors\.index\.json$/i.test(f.name)) {
    const what = isGguf(b) ? 'AI model (GGUF)' : isSafetensors(b, f.size) ? 'AI model weights (safetensors)' : 'AI model shard index (safetensors)';
    return t('model', what, 'A machine-learning model file. File Lens reads its header only: the architecture, settings, tokenizer and every weight tensor. The weights are not loaded or run.', [sizeFact], ['See the AI model inspection below.']);
  }

  // GPU code on its own: CUBIN (ELF for NVIDIA GPUs), AMDGPU code objects, fat binaries, offload bundles, PTX text.
  if (isGpuCode(b) && !(b[0] === 0x4d && b[1] === 0x5a)) {
    const what = b[18] === 190 && b[19] === 0 ? 'NVIDIA GPU program (CUBIN)' : b[18] === 224 && b[19] === 0 ? 'AMD GPU code object (HSACO)' : (b[0] === 0x50 && b[1] === 0xed) ? 'NVIDIA fat binary' : b[0] === 0x5f || b[0] === 0x43 ? 'Clang offload bundle (HIP)' : 'PTX (NVIDIA GPU assembly)';
    return t('gpu', what, 'Code for a graphics card (CUDA or HIP kernels). File Lens lists the kernels, their parameters and the GPU models it was built for.', [sizeFact], ['See the GPU code inspection below.']);
  }

  // V8 code caches: bytenode .jsc / vm.Script cached data (magic 0xC0DExxxx), or a Chromium "Code Cache" entry.
  if ((b.length >= 32 && b[3] === 0xc0 && b[2] === 0xde && (e === 'jsc' || e === 'cache' || e === 'bin' || f.size === 32 + (b[20] | (b[21] << 8) | (b[22] << 16) | (b[23] << 24)) || f.size === 24 + (b[16] | (b[17] << 8) | (b[18] << 16) | (b[19] << 24))))
    || (startsWith(b, [0x30, 0x5c, 0x72, 0xa7, 0x1b, 0x6d, 0xfb, 0xfc]) && /_key/.test(ascii(b, 24, 4)) && isV8Cache(b)))
    return t('v8cache', 'V8 code cache (compiled JavaScript)', 'JavaScript compiled by the V8 engine (Node, Electron, Chrome), as bytenode .jsc files or browser/Electron cache entries. It holds V8 bytecode, not the source.', [sizeFact], ['See the V8 code cache inspection below.']);

  // BPF programs: Solana on-chain programs (machine BPF 247 or SBF 263) and Linux kernel eBPF objects.
  if (startsWith(b, [0x7f, 0x45, 0x4c, 0x46]) && b[4] === 2 && b[5] === 1 && [247, 263].includes(b[18] | (b[19] << 8))) {
    const kernel = (b[16] | (b[17] << 8)) === 1 && (b[18] | (b[19] << 8)) === 247;
    return kernel
      ? t('sbpf', 'Linux kernel eBPF object', 'Compiled eBPF programs for the Linux kernel (networking, tracing, security hooks), not yet loaded.', [sizeFact], ['See the BPF program inspection below.'])
      : t('sbpf', 'Solana program (sBPF)', 'A program for the Solana blockchain, compiled to Solana BPF bytecode (usually from Rust).', [sizeFact], ['See the BPF program inspection below.']);
  }

  // Linux kernel modules: .ko (ELF relocatable) or compressed .ko.zst / .ko.gz / .ko.xz
  const koName = /\.ko(\.(zst|gz|xz))?$/i.exec(f.name);
  const koElf = readElfHeader(b);
  if (koName && ((koElf && koElf.type === 'relocatable') || startsWith(b, [0x28, 0xb5, 0x2f, 0xfd]) || startsWith(b, [0x1f, 0x8b]) || startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]))) {
    const packed = koName[2] ? ` (${koName[2] === 'zst' ? 'Zstandard' : koName[2] === 'gz' ? 'gzip' : 'xz'}-compressed)` : '';
    return t('kmod', `Linux kernel module${packed}`, 'A driver or extension loaded into the Linux kernel. File Lens reads its module info (author, licence, version magic, parameters, device ids), what it exports to and imports from the kernel, and its signature.', [sizeFact, ...(koElf ? [{ label: 'CPU', value: koElf.machine }] : [])], ['See the kernel module inspection below.']);
  }

  const elf = readElfHeader(b);
  if (elf) {
    const kind: TargetKind = elf.type === 'executable' || elf.pie ? 'elf-exe' : elf.type === 'shared' ? 'elf-shared' : elf.type === 'core' ? 'elf-core' : 'elf-object';
    const label = kind === 'elf-exe' ? `Linux program (${elf.bits}-bit)` : kind === 'elf-shared' ? `Linux shared library (${elf.bits}-bit)` : kind === 'elf-core' ? 'Crash dump (ELF core)' : 'ELF object file';
    const facts: Fact[] = [sizeFact, { label: 'CPU', value: elf.machine }, { label: 'Kind', value: elf.pie ? 'position-independent program' : elf.type }];
    if (elf.interpreter) facts.push({ label: 'Loader', value: elf.interpreter });
    if (godotInside) facts.push(GODOT_FACT);
    if (kind === 'elf-core') return t(kind, label, `A snapshot of a ${elf.machine} program's memory, saved when it crashed or by a debugger. File Lens reads its notes: which program it was, its command line, the signal, and the files it had mapped.`, facts, ['See the crash dump inspection below.']);
    return t(kind, label, `${label.replace(/ \(.*/, '')} compiled to machine code for ${elf.machine}. Used on Linux, Android (in apps' lib/ folders) and many devices.`, facts, ['See the full program inspection below.']);
  }

  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(u32be(b, 0))) {
    return t('macho', 'Apple program or library (Mach-O)', 'A program or library for macOS or iOS.', [sizeFact], ['Apple targets are parked for now.']);
  }
  if (u32be(b, 0) === 0xcafebabe) {
    const major = u16be(b, 6);
    if (major >= 45 && major < 100) {
      return t('java-class', 'Java class file', 'One compiled Java class.', [sizeFact, { label: 'Class file version', value: `${major} (Java ${major - 44})` }], [COMING]);
    }
    return t('macho', 'Apple universal binary (Mach-O fat)', 'A macOS program or library built for several CPU types.', [sizeFact, { label: 'Architectures', value: String(u32be(b, 4)) }], ['Apple targets are parked for now.']);
  }
  if (startsWith(b, [0x64, 0x65, 0x78, 0x0a])) return t('dex', 'Android DEX code', 'Compiled Android code (Dalvik bytecode), normally found inside an APK.', [sizeFact, { label: 'DEX version', value: ascii(b, 4, 3) }], [COMING]);
  if (startsWith(b, [0x00, 0x61, 0x73, 0x6d])) return t('wasm', 'WebAssembly module', 'Compiled code that runs in web browsers and other WebAssembly runtimes.', [sizeFact, { label: 'Version', value: String(u32(b, 4)) }], [COMING]);
  // Ethereum contract bytecode, raw or as hex text: Solidity code starts PUSH1 0x80 PUSH1 0x40 MSTORE (6080604052).
  if (/^(0x)?60(80|60)6040(52|5234)/i.test(ascii(b, 0, 16).trim()) || (b[0] === 0x60 && (b[1] === 0x80 || b[1] === 0x60) && b[2] === 0x60 && b[3] === 0x40 && b[4] === 0x52 && !['png', 'jpg', 'zip'].includes(e)))
    return t('evm', 'Ethereum contract bytecode (EVM)', 'Compiled code for the Ethereum virtual machine, most likely from Solidity.', [sizeFact], ['See the contract inspection below.']);
  if (ascii(b, 0, 4) === 'FOR1' && ascii(b, 8, 4) === 'BEAM') return t('beam', 'Erlang/Elixir compiled module (.beam)', 'Code for the Erlang virtual machine (BEAM), compiled from Erlang or Elixir.', [sizeFact], ['See the BEAM inspection below.']);
  if (e === 'pyc' && b[2] === 0x0d && b[3] === 0x0a) return t('pyc', 'Compiled Python file (.pyc)', 'Python bytecode, compiled from a .py source file.', [sizeFact, { label: 'Magic number', value: String(u16(b, 0)) }, { label: 'Python version', value: pythonVersionOfMagic(u16(b, 0)) ?? 'unknown' }], ['See the Python inspection below.']);
  if (e === 'asar' && u32(b, 0) === 4) return t('asar', 'Electron app archive (.asar)', 'The packed source of an Electron desktop app: its JavaScript, HTML and assets.', [sizeFact], [COMING]);
  if (startsWith(b, [0x1f, 0x8b])) return t('gzip', 'Gzip-compressed file', 'A gzip-compressed file (often a .tar.gz archive).', [sizeFact], [COMING]);
  if (ascii(b, 257, 5) === 'ustar') return t('tar', 'TAR archive', 'A TAR archive of files.', [sizeFact], [COMING]);
  if (startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return t('7z', '7-Zip archive', 'A 7-Zip archive.', [sizeFact], [COMING]);
  if (ascii(b, 0, 4) === 'Rar!') return t('rar', 'RAR archive', 'A RAR archive.', [sizeFact], [COMING]);
  if (startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return t('xz', 'XZ-compressed file', 'An XZ-compressed file.', [sizeFact], [COMING]);
  if (ascii(b, 0, 3) === 'BZh') return t('bzip2', 'Bzip2-compressed file', 'A bzip2-compressed file.', [sizeFact], [COMING]);
  if (startsWith(b, [0x28, 0xb5, 0x2f, 0xfd])) return t('zstd', 'Zstandard-compressed file', 'A Zstandard-compressed file.', [sizeFact], [COMING]);
  if (ascii(b, 0, 5) === '%PDF-') return t('pdf', 'PDF document', 'A PDF document.', [sizeFact, { label: 'PDF version', value: ascii(b, 5, 3) }], [COMING]);
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return t('png', 'PNG image', 'A PNG image.', [sizeFact, { label: 'Dimensions', value: `${u32be(b, 16)} × ${u32be(b, 20)}` }]);
  if (startsWith(b, [0xff, 0xd8, 0xff])) return t('jpeg', 'JPEG image', 'A JPEG photo or image.', [sizeFact]);
  if (ascii(b, 0, 4) === 'GIF8') return t('gif', 'GIF image', 'A GIF image.', [sizeFact]);
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return t('webp', 'WebP image', 'A WebP image.', [sizeFact]);
  if (ascii(b, 0, 16) === 'SQLite format 3\0') return t('sqlite', 'SQLite database', 'A SQLite database file, the kind apps and browsers use to store their data (messages, history, settings). File Lens reads it itself without running SQL: every table and row, the changes still waiting in its -wal file, and deleted rows that have not been overwritten.', [sizeFact, { label: 'Page size', value: String(u32be(b, 16) >>> 16 === 1 ? 65536 : u32be(b, 16) >>> 16) }], ['See the database below: tables and rows, schema, deleted rows.']);
  if ([0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1].includes(u32be(b, 0)) || u32be(b, 0) === 0x0a0d0d0a) {
    const ng = u32be(b, 0) === 0x0a0d0d0a;
    return t('pcap', ng ? 'Network capture (pcapng)' : 'Network capture (pcap)', 'A recording of network traffic, made with Wireshark, tcpdump or a similar tool. File Lens reads it itself: who talked to whom, the names looked up, the sites visited (TLS server names, HTTP requests) and every packet.', [sizeFact], ['See the capture below: summary, conversations, names, sites and packets.']);
  }
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (e === 'msi' || e === 'msp' || e === 'msm') return t('ole-msi', 'Windows Installer package (.msi)', 'A Windows Installer package. It holds the files and the install steps for a Windows program.', [sizeFact], [COMING]);
    if (['doc', 'xls', 'ppt', 'dot', 'xlt', 'pps'].includes(e)) return t('ole-doc', `Old Office document (.${e})`, 'A Microsoft Office document in the pre-2007 format. These can contain macros.', [sizeFact], [OFFICE_NEXT]);
    return t('ole', 'OLE compound file', 'A Microsoft compound file: the container used by .msi installers, old Office documents and some other Windows formats.', [sizeFact], [OFFICE_NEXT]);
  }
  if (ascii(b, 0, 8) === '!<arch>\n') {
    if (ascii(b, 8, 13) === 'debian-binary' || e === 'deb') return t('deb', 'Debian/Ubuntu package (.deb)', 'A Linux software package for Debian, Ubuntu and Mint.', [sizeFact], [COMING]);
    return t('unknown', 'Unix archive (ar)', 'A Unix "ar" archive, used for static libraries (.a) and .deb packages.', [sizeFact]);
  }
  if (startsWith(b, [0xed, 0xab, 0xee, 0xdb])) return t('rpm', 'RPM package (.rpm)', 'A Linux software package for Fedora, Red Hat and openSUSE.', [sizeFact], [COMING]);
  if (ascii(b, 0, 4) === 'MSCF') return t('cab', 'Windows cabinet (.cab)', 'A Windows cabinet archive, often used inside installers and updates.', [sizeFact], [COMING]);
  if (u32(b, 0) === 0x4c && startsWith(b, [0x01, 0x14, 0x02, 0x00], 4)) return t('lnk', 'Windows shortcut (.lnk)', 'A Windows shortcut. It points to a program or file and can carry command-line arguments.', [sizeFact], ['Shortcut inspection below: what it runs, arguments, icon, window, the computer it was made on']);
  const disc = readDiscHeader(b);
  if (disc) {
    const facts: Fact[] = [sizeFact, { label: 'Game', value: disc.title }, { label: 'Game ID', value: disc.gameId }, { label: 'Region', value: disc.region }, { label: 'Publisher', value: disc.maker },
      { label: 'Disc', value: `${disc.discNumber}${disc.version ? `, version ${disc.version}` : ''}` }, ...(disc.nkit ? [{ label: 'Image', value: 'NKit (shrunk; plays in emulators that support NKit)' }] : [])];
    return disc.console === 'GameCube'
      ? t('gc-disc', 'GameCube disc image', 'A Nintendo GameCube game disc. X-ray below lists everything on it: the game\'s program, its data packages, videos, sound and text, and can extract them.', facts, ['X-ray below: every file on the disc, what the game\'s data packages hold, the main program; extract files to a folder'])
      : t('wii-disc', 'Wii disc image', 'A Nintendo Wii game disc. Its game data is encrypted with the console\'s keys; X-ray reads the disc header.', facts, ['X-ray below: the disc header']);
  }
  const dc = readDreamcastHeader(b);
  if (dc) {
    return t('dc-track', 'Sega Dreamcast disc track (game data)', `The data track of a Sega Dreamcast disc (${dc.device || 'GD-ROM'}). Its first sector is the disc's boot header; the game's program is ${dc.bootFile || 'named there'} (Hitachi SH-4 code).`,
      [sizeFact, { label: 'Game', value: dc.title }, { label: 'Publisher', value: dc.maker }, { label: 'Product number', value: dc.product }, { label: 'Version', value: dc.version },
        { label: 'Release date', value: dc.releaseDate }, { label: 'Regions', value: dc.regions }, { label: 'Main program', value: dc.bootFile }, { label: 'Sectors', value: dc.sectorSize === 2352 ? 'raw 2352-byte CD sectors' : '2048-byte sectors' }]);
  }
  if (e === 'gdi') {
    const gdi = parseGdi(new TextDecoder().decode(b));
    if (gdi) {
      const data = gdi.filter((x) => x.type === 'data');
      return t('dc-gdi', 'Sega Dreamcast disc (track list)', `The track list of a Sega Dreamcast GD-ROM disc: ${gdi.length} tracks, each in its own file beside this one. Open the data track (the one starting at sector 45000, usually Track 03) to see the game's boot header.`,
        [sizeFact, { label: 'Tracks', value: `${gdi.length} (${data.length} data, ${gdi.length - data.length} audio)` }, { label: 'Data tracks', value: data.map((x) => `${x.number} (sector ${x.startSector}, ${x.file})`).join('; ') }, { label: 'Sector size', value: `${gdi[0].sectorSize} bytes` }]);
    }
  }
  const rom = identifyRom(f.name, f.size, b);
  if (rom) {
    const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`;
    return t('game-rom', `${rom.console} cartridge`, `${/^[AEIOU]/.test(rom.console) ? 'An' : 'A'} ${rom.console} game cartridge (${rom.format}). Its program is ${rom.cpu} machine code; the code view below opens it for that processor.`,
      [sizeFact, { label: 'Console', value: rom.console }, { label: 'Format', value: rom.format }, { label: 'Processor', value: rom.cpu }, ...(rom.title ? [{ label: 'Title in the header', value: rom.title }] : []),
        ...rom.facts.filter((x) => x.label !== 'Title'), ...(rom.base !== undefined ? [{ label: 'Code loads at', value: hex(rom.base) }] : [])],
      ['Code view below: functions and disassembly for this processor']);
  }
  if (e === 'dol' && parseDol(b)) return t('gc-dol', 'GameCube/Wii program (.dol)', 'The main program of a GameCube or Wii game (PowerPC code).', [sizeFact], ['X-ray below: its code and data sections and entry point']);
  if (isPspDisc(b)) return t('psp-disc', 'PSP game disc (UMD image)', 'A Sony PSP game disc. X-ray below lists everything on it, the game\'s settings, and its music and sound: each track\'s format, length, and how long a replacement can be.', [sizeFact, { label: 'Volume', value: ascii(b, 0x8028, 32).trim() }], ['X-ray below: game settings, every file, the music and sound tracks, how to replace a track'])
  if (ascii(b, 0x8001, 5) === 'CD001' || ascii(b, 0x8801, 5) === 'CD001') return t('iso', 'Disc image (.iso)', 'A CD/DVD/USB disc image.', [sizeFact], [COMING]);
  const nk = ntfsKind(b, f.name); if (nk) return t('ntfs', NTFS_WHAT[nk][0], NTFS_WHAT[nk][1], [sizeFact], ['See the records below: files, deleted entries, and what changed when.']);
  if (e === 'dmg') return t('dmg', 'macOS disk image (.dmg)', 'A macOS disk image, normally holding a Mac app.', [sizeFact], ['Apple targets are parked for now.']);
  if (['img', 'vhd', 'vhdx', 'vmdk', 'qcow2'].includes(e) || ascii(b, 0, 4) === 'QFI\xfb' || ascii(b, 0, 8) === 'conectix') return t('disk-image', 'Disk image', 'An image of a whole disk or partition.', [sizeFact, { label: 'Extension', value: e }], [COMING]);
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4);
    const audio = /^(M4A |M4B |mp42)$/.test(brand) && e === 'm4a';
    return t(audio ? 'audio' : 'video', audio ? 'Audio file (M4A)' : 'Video (MP4/MOV)', audio ? 'An audio file.' : 'A video file.', [sizeFact, { label: 'Brand', value: brand.trim() }]);
  }
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return t('video', 'Video (Matroska/WebM)', 'A video file.', [sizeFact]);
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'AVI ') return t('video', 'Video (AVI)', 'A video file.', [sizeFact]);
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return t('audio', 'Audio (WAV)', 'An audio file.', [sizeFact]);
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && e === 'mp3')) return t('audio', 'Audio (MP3)', 'An audio file.', [sizeFact]);
  if (ascii(b, 0, 4) === 'OggS') return t('audio', 'Audio (Ogg)', 'An audio file.', [sizeFact]);
  if (ascii(b, 0, 4) === 'fLaC') return t('audio', 'Audio (FLAC)', 'An audio file.', [sizeFact]);
  if (startsWith(b, [0x00, 0x01, 0x00, 0x00]) && ['ttf', 'otf'].includes(e)) return t('font', 'Font (TrueType)', 'A font file.', [sizeFact]);
  if (ascii(b, 0, 4) === 'OTTO') return t('font', 'Font (OpenType)', 'A font file.', [sizeFact]);
  if (ascii(b, 0, 4) === 'wOFF' || ascii(b, 0, 4) === 'wOF2') return t('font', 'Web font (WOFF)', 'A web font file.', [sizeFact]);
  if (ascii(b, 0, 5) === '{\\rtf' || ascii(b, 0, 4) === '{\\rt') return t('rtf', 'Rich Text Format document (.rtf)', 'A Rich Text document. RTF can carry embedded objects that run when the document is opened.', [sizeFact], [OFFICE_NEXT]);
  const wf = webRecordingFormat(b, f.name); if (wf) return webRecTriage(wf, [sizeFact]);
  if (/\.(m?js|cjs)$/i.test(f.name) && looksLikeText(b)) return t('javascript', 'JavaScript', 'A script for web pages, Node.js or an Electron app. File Lens reads it without running it: what it was built with, the addresses it talks to, its functions, and its original files when a source map is next to it.', [sizeFact], ['See below: what it does, functions, modules, original files.']);
  if (/\.map$/i.test(f.name) && /^\s*(\)\]\}'[^\n]*\n)?\s*\{[\s\S]*"(version|mappings|sources)"/.test(ascii(b, 0, Math.min(b.length, 4096)))) return t('javascript', 'Source map', 'A source map: the list of original files a bundled script was built from, often with their full text, and where each piece of the bundle came from.', [sizeFact], ['See below: original files and the line finder.']);
  const lf = logicFormat(b, f.name); if (lf) return logicTriage(lf === 'vcd' ? 'Value Change Dump (.vcd)' : 'digital CSV export', [sizeFact]);
  if (looksLikeText(b) && /<\?mso-application\s+progid="(Word|Excel|PowerPoint)\.|<w:wordDocument\b|<pkg:package\b/i.test(ascii(b, 0, Math.min(b.length, 4000)))) return t('office-xml', 'Office XML document (2003 format)', 'A Word or Excel document saved as one XML file. It can contain macros (as an ActiveMime block), DDE and links.', [sizeFact], [OFFICE_NEXT]);
  if (looksLikeText(b)) return t('text', 'Text file', 'A plain text file.', [sizeFact, { label: 'Extension', value: e || 'none' }]);
  if (/\.(bin|img|rom|fw|trx|chk|itb|ubi|dump|flash|spi)$/i.test(f.name)) return t('firmware', 'Binary image (possibly firmware)', 'File Lens does not recognise the start of this file, so it maps what is inside: boot headers, kernels, file systems, device trees and compressed parts.', [sizeFact], ['See the firmware map below.']);
  return t('unknown', 'Unrecognised file', 'File Lens does not recognise this file type yet.', [sizeFact, { label: 'First bytes', value: [...b.subarray(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join(' ') }]);
}

export function identifyFolder(f: FolderInput): Triage {
  const entries = f.entries;
  const lower = entries.map((e) => e.toLowerCase());
  const has = (re: RegExp) => lower.some((e) => re.test(e));
  const count: Fact = { label: 'Items listed', value: entries.length.toLocaleString() };

  if (has(/(^|\/)resources\/app\.asar$/) || has(/(^|\/)resources\/app\/package\.json$/) || has(/(^|\/)resources\/default_app\.asar$/)) {
    return t('electron-app', 'Electron desktop app', 'An installed Electron app: a desktop app built with web technology (JavaScript, HTML, CSS) on top of Chromium and Node.js. Its source is usually in resources/app.asar.',
      [count, { label: 'App code', value: entries.find((e) => /resources\/(app\.asar|app\/package\.json|default_app\.asar)$/i.test(e)) ?? '?' }], [COMING]);
  }
  if (has(/_data\/il2cpp_data\//) || has(/(^|\/)unityplayer\.(dll|so)$/) || has(/_data\/managed\/assembly-csharp\.dll$/) || (lower.includes('globalgamemanagers') && (has(/^il2cpp_data\//) || has(/^managed\//)))) {
    return t('unity-game', 'Unity game', 'A game built with the Unity engine.', [count, { label: 'Code', value: has(/il2cpp/) ? 'IL2CPP (compiled to native code)' : 'Mono (.NET assemblies)' }], ['See the Unity inspection below: version, classes with their methods, scenes and assets.']);
  }
  if (has(/(^|\/)content\/paks\/[^/]+\.(pak|utoc)$/)) {
    return t('unreal-game', 'Unreal Engine game', 'A game built with Unreal Engine. Its levels, models, pictures and settings are in .pak files or IoStore containers (.utoc/.ucas) under <Game>/Content/Paks.',
      [count, { label: 'Packages', value: String(lower.filter((e) => /content\/paks\/[^/]+\.(pak|utoc)$/.test(e)).length) }], ['See the Unreal inspection below: engine version, code modules, every file in the packages, extract.']);
  }
  if (has(/^[^/]+\.pck$/)) {
    return t('godot-game', 'Godot game', 'A game made with the Godot engine. Its scripts, scenes and pictures are in the .pck file next to the program.',
      [count, { label: 'Game package', value: entries.find((e) => /^[^/]+\.pck$/i.test(e)) ?? '?' }], ['See the Godot inspection below: every file, the scripts as text, extract.']);
  }
  if (has(/\.deps\.json$/) && has(/\.dll$/)) {
    return t('dotnet-app', '.NET application', 'A .NET application folder: its program and libraries are .NET assemblies.', [count, { label: '.NET assemblies', value: String(lower.filter((e) => e.endsWith('.dll')).length) }], [COMING]);
  }
  if (lower.includes('package.json') && (lower.includes('index.html') || has(/^(src|public)\/.*\.(html|tsx|jsx|vue|svelte)$/))) {
    return t('web-project', 'Web app project (source)', 'The source code of a web app (has package.json and web pages).', [count], [COMING]);
  }
  if (lower.includes('package.json')) return t('node-project', 'Node.js project (source)', 'A JavaScript/Node.js project folder.', [count], [COMING]);
  const kinds = new Map<string, number>();
  for (const e of lower) { if (e.endsWith('/')) continue; const x = ext(e) || '(none)'; kinds.set(x, (kinds.get(x) ?? 0) + 1); }
  const top = [...kinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(', ');
  return t('folder', 'Folder', 'A folder of files. Open a file inside it to inspect it.', [count, { label: 'File types', value: top || 'none' }]);
}

export type WebsiteInput = {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  /** First part of the HTML, if the response was HTML. */
  html?: string;
  redirects: string[];
  elapsedMs: number;
  /** Fetched in Clean room, without the page's source. */
  clean?: boolean;
};

const SECURITY_HEADERS = ['strict-transport-security', 'content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy'];

export function identifyWebsite(w: WebsiteInput): Triage {
  const h = w.headers;
  const html = w.html ?? '';
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim();
  const scripts = (html.match(/<script\b/gi) ?? []).length;
  const external = [...new Set([...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => { try { return new URL(m[1], w.finalUrl).host; } catch { return ''; } }).filter((x) => x && x !== new URL(w.finalUrl).host))];
  const generator = /<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1];
  const tech = [
    generator,
    /__NEXT_DATA__|\/_next\//.test(html) ? 'Next.js' : '',
    /data-reactroot|react-dom/.test(html) ? 'React' : '',
    /ng-version=/.test(html) ? 'Angular' : '',
    /data-v-[0-9a-f]{6,}|__vue/.test(html) ? 'Vue' : '',
    /wp-content|wp-includes/.test(html) ? 'WordPress' : '',
    /cdn\.shopify\.com/.test(html) ? 'Shopify' : '',
    /static\.wixstatic|wix\.com/.test(html) ? 'Wix' : '',
    /squarespace/.test(html) ? 'Squarespace' : '',
  ].filter(Boolean) as string[];
  const missing = SECURITY_HEADERS.filter((x) => !(x in h));
  const facts: Fact[] = [
    { label: 'Address', value: w.finalUrl },
    { label: 'Status', value: String(w.status) },
    { label: 'Title', value: title ?? '(none)' },
    { label: 'Server', value: h['server'] ?? '(not stated)' },
    { label: 'Content type', value: h['content-type'] ?? '?' },
    { label: 'HTTPS', value: w.finalUrl.startsWith('https:') ? 'yes' : 'NO — traffic is not encrypted' },
    { label: 'Script tags', value: String(scripts) },
    { label: 'Scripts from other sites', value: external.join(', ') || 'none' },
    { label: 'Technology hints', value: [...new Set(tech)].join(', ') || 'none detected' },
    { label: 'Security headers missing', value: missing.join(', ') || 'none' },
    { label: 'Response time', value: `${w.elapsedMs} ms` },
  ];
  if (w.redirects.length) facts.splice(1, 0, { label: 'Redirects', value: w.redirects.join(' → ') });
  const all = t('website', 'Website', `A website${title ? ` titled “${title}”` : ''}. File Lens fetched its first page. Run the full website inspection below for every page, screenshots, scripts, network and cookies.`, facts, ['Run the full website inspection (desktop app).']);
  return w.clean ? fromOutside(all, 'website') : all;
}
