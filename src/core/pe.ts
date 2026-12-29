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
 * Windows program and library (PE) inspection: headers, hardening, sections and entropy,
 * imports and exports, resources (version info, manifest, icon), overlay, installers and
 * packers, strings, and findings. Pure: works on the file's bytes.
 */
import { readUiText, type PeUiText } from './peResources';
import { dotnetFindings, readDotnetMetadata, type DotnetReport } from './dotnet';
import { readPeHeader } from './triage';
import { scanSecrets } from './secrets';

export type PeSection = { name: string; virtualAddress: number; virtualSize: number; rawOffset: number; rawSize: number; read: boolean; write: boolean; execute: boolean; entropy: number };
export type PeImport = { dll: string; functions: string[]; delayLoad: boolean };
export type PeStrings = { urls: string[]; ips: string[]; domains: string[]; paths: string[]; registry: string[]; emails: string[]; total: number };

export type PeReport = {
  machine: string;
  bits: 32 | 64;
  isDll: boolean;
  subsystem: string;
  dotnet: boolean;
  dotnetRuntime?: string;
  /** .NET metadata: assembly, references, types, P/Invoke, resources, user strings. */
  dotnetMeta?: DotnetReport;
  timestamp: number;
  entryPoint: number;
  imageBase: string;
  linkerVersion: string;
  osVersion: string;
  hardening: { aslr: boolean; highEntropyAslr: boolean; dep: boolean; cfg: boolean; noSeh: boolean; forceIntegrity: boolean; appContainer: boolean };
  sections: PeSection[];
  imports: PeImport[];
  exports: { dllName?: string; count: number; names: string[]; ordinalBase?: number; table?: { ordinal: number; name?: string; rva: number; forwarder?: string }[] };
  version: Record<string, string>;
  manifest?: string;
  requestedExecutionLevel?: string;
  /** Largest icon as a .ico data URL. */
  icon?: string;
  resourceTypes: Record<string, number>;
  /** Menus, dialog boxes and string tables: the program's interface text. */
  ui: PeUiText;
  overlay?: { offset: number; size: number; entropy: number };
  /** Self-extracting archive: its kind and the install script stored with it, when readable. */
  sfx?: { kind: 'WinRAR' | '7-Zip' | 'ZIP'; script: string[]; settings: Record<string, string> };
  /** Installer or packer that built this file, when recognised. */
  builtWith: string[];
  strings: PeStrings;
  secrets: Array<{ label: string; severity: 'high' | 'medium'; match: string }>;
  /** Offsets the signature check needs. */
  signatureLayout: { checksumOffset: number; certDirEntryOffset: number; certTable: { offset: number; size: number } };
  warnings: string[];
};

const u16 = (b: Uint8Array, o: number) => (o + 2 <= b.length ? b[o] | (b[o + 1] << 8) : 0);
const u32 = (b: Uint8Array, o: number) => (o + 4 <= b.length ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : 0);
const u64 = (b: Uint8Array, o: number) => BigInt(u32(b, o)) + (BigInt(u32(b, o + 4)) << 32n);

function cstring(b: Uint8Array, o: number, max = 512): string {
  let e = o;
  while (e < b.length && e - o < max && b[e] !== 0) e++;
  return new TextDecoder('latin1').decode(b.subarray(o, e));
}

function utf16z(b: Uint8Array, o: number, max = 1024): string {
  let s = '';
  for (let i = o; i + 1 < b.length && s.length < max; i += 2) {
    const c = u16(b, i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

export function entropy(b: Uint8Array): number {
  if (b.length === 0) return 0;
  const counts = new Uint32Array(256);
  for (let i = 0; i < b.length; i++) counts[b[i]]++;
  let e = 0;
  for (const c of counts) if (c) { const p = c / b.length; e -= p * Math.log2(p); }
  return Math.round(e * 100) / 100;
}

const RESOURCE_TYPES: Record<number, string> = {
  1: 'cursor', 2: 'bitmap', 3: 'icon', 4: 'menu', 5: 'dialog', 6: 'string table', 7: 'font directory', 8: 'font', 9: 'accelerators',
  10: 'raw data (RCDATA)', 11: 'message table', 12: 'cursor group', 14: 'icon group', 16: 'version info', 17: 'dialog include',
  19: 'plug and play', 20: 'VxD', 21: 'animated cursor', 22: 'animated icon', 23: 'HTML', 24: 'manifest',
};

type ResLeaf = { type: number | string; id: number | string; rva: number; size: number };

const SFX_KEYS = /^(Path|Setup|Presetup|Silent|Overwrite|TempMode|SavePath|Title|Text|License|Shortcut|Delete|Update|RunProgram|ExecuteFile|ExecuteParameters|InstallPath|GUIMode|Directory|BeginPrompt|ExtractTitle|AutoInstall)\s*=\s*(.*)$/i;

function scriptLines(text: string): { script: string[]; settings: Record<string, string> } {
  const script = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 80);
  const settings: Record<string, string> = {};
  for (const l of script) {
    const m = SFX_KEYS.exec(l);
    if (m) settings[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return { script, settings };
}

/** Recognises a self-extracting archive in the overlay and reads its install script. */
export function readSfx(o: Uint8Array): PeReport['sfx'] {
  const head = new TextDecoder('latin1').decode(o.subarray(0, Math.min(o.length, 64 * 1024)));
  if (head.startsWith('Rar!\x1a\x07')) {
    // RAR5 keeps the archive comment (the SFX script) in a "CMT" service header, usually stored as plain text.
    let script: string[] = [], settings: Record<string, string> = {};
    const at = head.indexOf('CMT');
    if (at >= 0 && at < 4096) {
      // Plain text runs until the first byte that is not printable or a line break/tab.
      const rest = head.slice(at + 3);
      let end = 0;
      while (end < rest.length) {
        const c = rest.charCodeAt(end);
        if (!(c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127) || c >= 160)) break;
        end++;
      }
      const text = rest.slice(0, end);
      if (text.trim()) ({ script, settings } = scriptLines(text));
    }
    return { kind: 'WinRAR', script, settings };
  }
  const cfgStart = head.indexOf(';!@Install@!UTF-8!');
  if (cfgStart >= 0 || head.startsWith('7z\xbc\xaf\x27\x1c')) {
    let script: string[] = [], settings: Record<string, string> = {};
    if (cfgStart >= 0) {
      const end = head.indexOf(';!@InstallEnd@!', cfgStart);
      const bytes = o.subarray(cfgStart + 18, end > 0 ? end : Math.min(o.length, cfgStart + 8192));
      ({ script, settings } = scriptLines(new TextDecoder('utf-8').decode(bytes)));
    }
    return { kind: '7-Zip', script, settings };
  }
  if (head.startsWith('PK\x03\x04')) return { kind: 'ZIP', script: [], settings: {} };
  return undefined;
}

export function inspectPe(file: Uint8Array): PeReport {
  const h = readPeHeader(file);
  if (!h) throw new Error('Not a Windows PE file.');
  const warnings: string[] = [];
  const peOff = u32(file, 0x3c);
  const coff = peOff + 4;
  const nSections = u16(file, coff + 2);
  const optSize = u16(file, coff + 16);
  const opt = coff + 20;
  const is64 = h.bits === 64;
  const dllChar = u16(file, opt + 70);
  const dirBase = opt + (is64 ? 112 : 96);
  const numDirs = Math.min(u32(file, dirBase - 4), 16);
  const dir = (i: number) => (i < numDirs ? { rva: u32(file, dirBase + i * 8), size: u32(file, dirBase + i * 8 + 4) } : { rva: 0, size: 0 });

  // Sections
  const secBase = opt + optSize;
  const sections: PeSection[] = [];
  for (let i = 0; i < nSections && i < 96; i++) {
    const s = secBase + i * 40;
    const ch = u32(file, s + 36);
    const rawOffset = u32(file, s + 20);
    const rawSize = u32(file, s + 16);
    sections.push({
      name: cstring(file, s, 8), virtualSize: u32(file, s + 8), virtualAddress: u32(file, s + 12), rawSize, rawOffset,
      read: !!(ch & 0x40000000), write: !!(ch & 0x80000000), execute: !!(ch & 0x20000000),
      entropy: entropy(file.subarray(rawOffset, Math.min(file.length, rawOffset + rawSize))),
    });
  }
  const rvaToOff = (rva: number): number => {
    for (const s of sections) {
      const span = Math.max(s.virtualSize, s.rawSize);
      if (rva >= s.virtualAddress && rva < s.virtualAddress + span) {
        const off = s.rawOffset + (rva - s.virtualAddress);
        return off < file.length ? off : -1;
      }
    }
    return rva < file.length && rva < (sections[0]?.rawOffset ?? 0x400) ? rva : -1;
  };

  // Imports
  const imports: PeImport[] = [];
  const readThunks = (thunkRva: number): string[] => {
    const names: string[] = [];
    let t = rvaToOff(thunkRva);
    if (t < 0) return names;
    for (let k = 0; k < 20000; k++, t += is64 ? 8 : 4) {
      if (is64) {
        const v = u64(file, t);
        if (v === 0n) break;
        if (v & (1n << 63n)) names.push(`#${Number(v & 0xffffn)}`);
        else { const o = rvaToOff(Number(v & 0x7fffffffn)); if (o >= 0) names.push(cstring(file, o + 2)); }
      } else {
        const v = u32(file, t);
        if (v === 0) break;
        if (v & 0x80000000) names.push(`#${v & 0xffff}`);
        else { const o = rvaToOff(v); if (o >= 0) names.push(cstring(file, o + 2)); }
      }
    }
    return names;
  };
  const imp = dir(1);
  if (imp.rva) {
    let d = rvaToOff(imp.rva);
    for (let k = 0; d >= 0 && k < 2000; k++, d += 20) {
      const ilt = u32(file, d), nameRva = u32(file, d + 12), iat = u32(file, d + 16);
      if (!ilt && !nameRva && !iat) break;
      const nameOff = rvaToOff(nameRva);
      imports.push({ dll: nameOff >= 0 ? cstring(file, nameOff) : '?', functions: readThunks(ilt || iat), delayLoad: false });
    }
  }
  const delay = dir(13);
  if (delay.rva) {
    let d = rvaToOff(delay.rva);
    for (let k = 0; d >= 0 && k < 2000; k++, d += 32) {
      const attrs = u32(file, d);
      let nameRva = u32(file, d + 4), intRva = u32(file, d + 16);
      if (!nameRva && !intRva) break;
      if (!(attrs & 1)) {
        // Old Visual C++ 6 format: these fields are virtual addresses, not RVAs.
        const base = is64 ? Number(u64(file, opt + 24)) : u32(file, opt + 28);
        nameRva -= base; intRva -= base;
      }
      const nameOff = rvaToOff(nameRva);
      imports.push({ dll: nameOff >= 0 ? cstring(file, nameOff) : '?', functions: readThunks(intRva), delayLoad: true });
    }
  }

  // Exports
  const exports: PeReport['exports'] = { count: 0, names: [] };
  const exp = dir(0);
  if (exp.rva) {
    const e = rvaToOff(exp.rva);
    if (e >= 0) {
      const nameOff = rvaToOff(u32(file, e + 12));
      exports.dllName = nameOff >= 0 ? cstring(file, nameOff) : undefined;
      exports.count = u32(file, e + 20);
      const nNames = Math.min(u32(file, e + 24), 5000);
      const namesOff = rvaToOff(u32(file, e + 32));
      for (let i = 0; namesOff >= 0 && i < nNames; i++) {
        const o = rvaToOff(u32(file, namesOff + i * 4));
        if (o >= 0) exports.names.push(cstring(file, o));
      }
      // Every exported function by ordinal: its address, its name (if it has one) or where it is forwarded to.
      exports.ordinalBase = u32(file, e + 16);
      const nFuncs = Math.min(exports.count, 65536), funcsOff = rvaToOff(u32(file, e + 28)), ordsOff = rvaToOff(u32(file, e + 36));
      const nameOf = new Map<number, string>();
      for (let i = 0; ordsOff >= 0 && i < Math.min(nNames, exports.names.length); i++) nameOf.set(file[ordsOff + i * 2] | (file[ordsOff + i * 2 + 1] << 8), exports.names[i]);
      const table: NonNullable<PeReport['exports']['table']> = [];
      for (let i = 0; funcsOff >= 0 && i < nFuncs && funcsOff + i * 4 + 4 <= file.length; i++) {
        const rva = u32(file, funcsOff + i * 4); if (!rva) continue;
        const fwd = rva >= exp.rva && rva < exp.rva + exp.size ? (() => { const o = rvaToOff(rva); return o >= 0 ? cstring(file, o) : undefined; })() : undefined;
        table.push({ ordinal: exports.ordinalBase + i, name: nameOf.get(i), rva, ...(fwd ? { forwarder: fwd } : {}) });
      }
      exports.table = table;
    }
  }

  // Resources
  const resourceTypes: Record<string, number> = {};
  const leaves: ResLeaf[] = [];
  const res = dir(2);
  const resBase = res.rva ? rvaToOff(res.rva) : -1;
  if (resBase >= 0) {
    const walk = (off: number, level: number, path: Array<number | string>) => {
      if (level > 2 || leaves.length > 5000) return;
      const named = u16(file, off + 12), ids = u16(file, off + 14);
      for (let i = 0; i < named + ids && i < 2000; i++) {
        const ent = off + 16 + i * 8;
        const nameField = u32(file, ent), dataField = u32(file, ent + 4);
        const key: number | string = nameField & 0x80000000 ? (() => { const so = resBase + (nameField & 0x7fffffff); return utf16z(file, so + 2, u16(file, so)); })() : nameField;
        if (dataField & 0x80000000) walk(resBase + (dataField & 0x7fffffff), level + 1, [...path, key]);
        else {
          const de = resBase + dataField;
          leaves.push({ type: path[0] ?? key, id: path[1] ?? key, rva: u32(file, de), size: u32(file, de + 4) });
        }
      }
    };
    try { walk(resBase, 0, []); } catch { warnings.push('The resource table could not be fully read.'); }
    for (const l of leaves) { const name = typeof l.type === 'number' ? RESOURCE_TYPES[l.type] ?? `type ${l.type}` : l.type; resourceTypes[name] = (resourceTypes[name] ?? 0) + 1; }
  }
  const leafBytes = (l: ResLeaf) => { const o = rvaToOff(l.rva); return o >= 0 ? file.subarray(o, Math.min(file.length, o + l.size)) : new Uint8Array(); };
  const ui = readUiText(leaves, (l) => leafBytes(l as ResLeaf));

  // Version info: StringFileInfo key/value pairs
  const version: Record<string, string> = {};
  const vi = leaves.find((l) => l.type === 16);
  if (vi) {
    const b = leafBytes(vi);
    const keys = ['CompanyName', 'FileDescription', 'FileVersion', 'InternalName', 'LegalCopyright', 'OriginalFilename', 'ProductName', 'ProductVersion', 'Comments', 'LegalTrademarks', 'PrivateBuild', 'SpecialBuild'];
    for (const key of keys) {
      const needle = [...key].flatMap((c) => [c.charCodeAt(0), 0]);
      for (let i = 0; i + needle.length < b.length; i += 2) {
        if (needle.every((v, j) => b[i + j] === v) && b[i + needle.length] === 0 && b[i + needle.length + 1] === 0) {
          let p = i + needle.length + 2;
          while (p % 4 !== 0) p++;
          const value = utf16z(b, p, 300).trim();
          if (value) version[key] = value;
          break;
        }
      }
    }
  }

  // Manifest
  let manifest: string | undefined;
  let requestedExecutionLevel: string | undefined;
  const man = leaves.find((l) => l.type === 24);
  if (man) {
    manifest = new TextDecoder().decode(leafBytes(man)).replace(/^\uFEFF/, '').slice(0, 20000);
    requestedExecutionLevel = /requestedExecutionLevel[^>]*level=["']([^"']+)["']/i.exec(manifest)?.[1];
  }

  // Icon: the largest image in the first icon group, rebuilt as a .ico file
  let icon: string | undefined;
  const group = leaves.find((l) => l.type === 14);
  if (group) {
    try {
      const g = leafBytes(group);
      const count = u16(g, 4);
      let best = -1, bestArea = -1;
      for (let i = 0; i < count; i++) {
        const e = 6 + i * 14;
        const w = g[e] || 256, hgt = g[e + 1] || 256;
        if (w * hgt > bestArea) { bestArea = w * hgt; best = i; }
      }
      if (best >= 0) {
        const e = 6 + best * 14;
        const id = u16(g, e + 12);
        const img = leaves.find((l) => l.type === 3 && l.id === id);
        if (img) {
          const data = leafBytes(img);
          const ico = new Uint8Array(6 + 16 + data.length);
          ico.set([0, 0, 1, 0, 1, 0], 0);
          ico.set(g.subarray(e, e + 12), 6);
          new DataView(ico.buffer).setUint32(6 + 12, 22, true);
          ico.set(data, 22);
          let bin = '';
          for (let i = 0; i < ico.length; i += 8192) bin += String.fromCharCode(...ico.subarray(i, i + 8192));
          icon = `data:image/x-icon;base64,${btoa(bin)}`;
        }
      }
    } catch { warnings.push('The icon could not be read.'); }
  }

  // Overlay: data after the last section (installers keep their payload here)
  const certTable = { offset: dir(4).rva, size: dir(4).size };
  const endOfSections = Math.max(0, ...sections.map((s) => s.rawOffset + s.rawSize));
  const overlayEnd = certTable.size && certTable.offset >= endOfSections ? certTable.offset : file.length;
  const overlay = overlayEnd - endOfSections > 512
    ? { offset: endOfSections, size: overlayEnd - endOfSections, entropy: entropy(file.subarray(endOfSections, Math.min(overlayEnd, endOfSections + 8 * 1024 * 1024))) }
    : undefined;

  // .NET runtime version from the metadata root
  let dotnetRuntime: string | undefined;
  let dotnetMeta: DotnetReport | undefined;
  if (h.dotnet) {
    const cli = rvaToOff(dir(14).rva);
    if (cli >= 0) {
      const md = rvaToOff(u32(file, cli + 8));
      if (md >= 0 && u32(file, md) === 0x424a5342) {
        dotnetRuntime = cstring(file, md + 16, u32(file, md + 12));
        try { dotnetMeta = readDotnetMetadata(file, md); } catch (e) { warnings.push(`The .NET metadata could not be fully read: ${e instanceof Error ? e.message : String(e)}`); }
      }
    }
  }

  // What built it
  const ascii = new TextDecoder('latin1').decode(file.subarray(0, Math.min(file.length, 64 * 1024 * 1024)));
  const secNames = sections.map((s) => s.name);
  const builtWith: string[] = [];
  const add = (cond: boolean, name: string) => { if (cond && !builtWith.includes(name)) builtWith.push(name); };
  add(secNames.some((n) => /^UPX\d$/.test(n)), 'UPX packer');
  add(secNames.some((n) => /^\.?aspack|\.adata$/.test(n)), 'ASPack packer');
  add(secNames.some((n) => /^\.?themida|^\.winlice/.test(n)), 'Themida/WinLicense protector');
  add(secNames.some((n) => /^\.vmp\d/.test(n)), 'VMProtect protector');
  add(secNames.some((n) => /^\.enigma/.test(n)), 'Enigma protector');
  add(secNames.some((n) => /^MPRESS/.test(n)), 'MPRESS packer');
  add(secNames.includes('.ndata') || /Nullsoft\.NSIS|NullsoftInst/.test(ascii), 'NSIS installer');
  add(/Inno Setup Setup Data|InnoSetupLdrWindow/.test(ascii), 'Inno Setup installer');
  add(secNames.includes('.wixburn'), 'WiX Burn bootstrapper');
  add(/InstallShield/.test(ascii) && /ISSetup|InstallShield Setup/.test(ascii), 'InstallShield');
  const sfx = overlay ? readSfx(file.subarray(overlay.offset, Math.min(file.length, overlay.offset + 1024 * 1024))) : undefined;
  if (sfx) add(true, `${sfx.kind} self-extracting archive`);
  add(ascii.slice(Math.max(0, ascii.length - 4096)).includes('MEI\x0c\x0b\x0a\x0b\x0e') || /pyi-windows-manifest-filename|_MEIPASS/.test(ascii), 'PyInstaller (Python)');
  add(/AU3!EA06|AutoIt v3/.test(ascii), 'AutoIt script');
  add(/Go build ID: "|runtime\.gopanic/.test(ascii), 'Go');
  add(/\/rustc\/[0-9a-f]{40}|rust_panic/.test(ascii), 'Rust');
  add(/Embarcadero Delphi|Borland Delphi|\bTForm\d?\b.*SysUtils/.test(ascii) || secNames.includes('CODE') && secNames.includes('DATA'), 'Delphi');
  add(/electron\.asar|Electron\/\d/.test(ascii), 'Electron');
  add(/Qt5Core|Qt6Core|QWidget/.test(ascii), 'Qt');
  add(h.dotnet, '.NET');
  add(/\.NET single-file bundle|DOTNET_BUNDLE_EXTRACT_BASE_DIR/.test(ascii), '.NET single-file bundle');

  // Strings (ASCII and UTF-16) → indicators
  const strings = extractIndicators(file);
  const secrets = scanSecrets(strings.sample, 30)
    .filter((s) => s.patternId !== 'generic-cred')
    .map((s) => ({ label: s.label, severity: s.severity, match: s.match }));

  return {
    machine: h.machine, bits: h.bits, isDll: h.isDll, subsystem: h.subsystem, dotnet: h.dotnet, dotnetRuntime, dotnetMeta,
    timestamp: h.timestamp, entryPoint: u32(file, opt + 16),
    imageBase: is64 ? `0x${u64(file, opt + 24).toString(16)}` : `0x${u32(file, opt + 28).toString(16)}`,
    linkerVersion: `${file[opt + 2]}.${file[opt + 3]}`, osVersion: `${u16(file, opt + 40)}.${u16(file, opt + 42)}`,
    hardening: { aslr: !!(dllChar & 0x40), highEntropyAslr: !!(dllChar & 0x20), dep: !!(dllChar & 0x100), cfg: !!(dllChar & 0x4000), noSeh: !!(dllChar & 0x400), forceIntegrity: !!(dllChar & 0x80), appContainer: !!(dllChar & 0x1000) },
    sections, imports, exports, version, manifest, requestedExecutionLevel, icon, resourceTypes, ui, overlay, sfx, builtWith,
    strings: strings.indicators, secrets,
    signatureLayout: { checksumOffset: opt + 64, certDirEntryOffset: dirBase + 4 * 8, certTable },
    warnings,
  };
}

/** Pulls printable strings and picks out addresses, paths, registry keys and so on. */
export function extractIndicators(file: Uint8Array, maxBytes = 64 * 1024 * 1024): { indicators: PeStrings; sample: string } {
  const limit = Math.min(file.length, maxBytes);
  // One latin1 decode, then regex scans: far faster than building strings byte by byte.
  const text = new TextDecoder('latin1').decode(file.subarray(0, limit));
  const found: string[] = text.match(/[\x20-\x7e]{6,2000}/g) ?? [];
  // UTF-16LE text: printable bytes each followed by a zero byte.
  // eslint-disable-next-line no-control-regex
  for (const m of text.match(/(?:[\x20-\x7e]\x00){6,2000}/g) ?? []) found.push(m.replace(/\x00/g, ''));
  const uniq = (a: string[]) => [...new Set(a)];
  const all = found.join('\n');
  const urls = uniq(all.match(/\bhttps?:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s"'<>{}|\\^`]*)?/gi) ?? []).filter((u) => !/(schemas\.microsoft\.com|www\.w3\.org|schemas\.xmlsoap\.org|ns\.adobe\.com)/i.test(u));
  // Dotted numbers in programs are mostly version numbers ("8.9.9.1"); keep ones that look like real addresses.
  const ips = uniq((all.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g) ?? []).filter((ip) => {
    const o = ip.split('.').map(Number);
    if (o[0] === 0 || o[0] === 255 || ip === '127.0.0.1') return false;
    return o[0] >= 10 && o.filter((x) => x >= 30).length >= 2;
  }));
  const domains = uniq(urls.map((u) => { try { return new URL(u).hostname; } catch { return ''; } }).filter(Boolean));
  const paths = uniq(all.match(/\b[a-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\\/:*?"<>|\r\n]*/gi) ?? []).filter((p) => p.length < 260);
  const registry = uniq(all.match(/\b(?:HKEY_[A-Z_]+|HKLM|HKCU|HKCR|SOFTWARE\\)[\\A-Za-z0-9 _.-]{4,}/g) ?? []);
  const emails = uniq(all.match(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi) ?? []);
  return {
    indicators: { urls: urls.slice(0, 300), ips: ips.slice(0, 200), domains: domains.slice(0, 200), paths: paths.slice(0, 200), registry: registry.slice(0, 200), emails: emails.slice(0, 100), total: found.length },
    sample: all.slice(0, 20 * 1024 * 1024),
  };
}

// ── Capabilities from imports and findings ──────────────────────────────────

export type ProgramFinding = { id: string; severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string; locations: string[] };

const CAPABILITIES: Array<{ id: string; title: string; severity: ProgramFinding['severity']; detail: string; all?: string[][]; any?: string[] }> = [
  { id: 'cap-injection', title: 'Can write code into other running programs', severity: 'high', detail: 'It imports the functions used to allocate memory in another process, write to it and start a thread there. Debuggers, game overlays and security tools do this, and so does malware.', all: [['VirtualAllocEx'], ['WriteProcessMemory'], ['CreateRemoteThread', 'CreateRemoteThreadEx', 'NtCreateThreadEx', 'QueueUserAPC']] },
  // GetKeyboardState is not here: it only reads the calling program's own keyboard state.
  { id: 'cap-keyboard', title: 'Can watch keyboard input beyond its own window', severity: 'medium', detail: 'It imports a function that can hook or poll the keyboard outside its own window (Windows hooks, GetAsyncKeyState or raw input). Hotkey tools, games and accessibility software use these; so do keyloggers.', any: ['SetWindowsHookExA', 'SetWindowsHookExW', 'GetAsyncKeyState', 'RegisterRawInputDevices'] },
  { id: 'cap-download', title: 'Can download files from the internet', severity: 'medium', detail: 'It imports functions that fetch files or web pages.', any: ['URLDownloadToFileA', 'URLDownloadToFileW', 'InternetOpenUrlA', 'InternetOpenUrlW', 'WinHttpOpen', 'HttpSendRequestA', 'HttpSendRequestW'] },
  { id: 'cap-network', title: 'Uses the network directly (sockets)', severity: 'info', detail: 'It imports Windows sockets.', any: ['WSAStartup', 'connect', 'socket', 'getaddrinfo'] },
  { id: 'cap-run', title: 'Can start other programs', severity: 'info', detail: 'It imports functions that run programs or open files with their default program.', any: ['CreateProcessA', 'CreateProcessW', 'ShellExecuteA', 'ShellExecuteW', 'ShellExecuteExW', 'WinExec'] },
  { id: 'cap-service', title: 'Can install or control Windows services', severity: 'medium', detail: 'It imports the Service Control Manager functions that create or change services (programs that start with Windows).', any: ['CreateServiceA', 'CreateServiceW', 'ChangeServiceConfigA', 'ChangeServiceConfigW'] },
  { id: 'cap-registry', title: 'Writes to the Windows registry', severity: 'info', detail: 'It imports functions that create or change registry values.', any: ['RegSetValueExA', 'RegSetValueExW', 'RegCreateKeyExA', 'RegCreateKeyExW'] },
  // Imports cannot tell screen capture from normal drawing: every Windows program draws with
  // GetDC + BitBlt (PuTTY imports GetDesktopWindow too, to place dialogs). So this is information only.
  { id: 'cap-screen', title: 'Has the functions screen capture uses (also used for normal drawing)', severity: 'info', detail: 'It imports a desktop or window device-context function together with a pixel-copy function. Screen-capture tools use this pair, but so does any program that draws its own window; the imports alone cannot tell which. Check the code or watch it run to know.', all: [['GetDesktopWindow', 'GetWindowDC', 'CreateDCA', 'CreateDCW'], ['BitBlt', 'StretchBlt', 'PrintWindow']] },
  { id: 'cap-clipboard', title: 'Reads the clipboard', severity: 'low', detail: 'It imports functions that read clipboard contents.', any: ['GetClipboardData'] },
  { id: 'cap-crypto', title: 'Uses encryption', severity: 'info', detail: 'It imports Windows cryptography functions.', any: ['CryptEncrypt', 'CryptDecrypt', 'BCryptEncrypt', 'BCryptDecrypt', 'CryptProtectData', 'CryptUnprotectData'] },
  { id: 'cap-antidebug', title: 'Checks whether it is being debugged', severity: 'low', detail: 'It imports functions that detect a debugger. Copy protection uses this; so does malware that hides from analysis.', any: ['IsDebuggerPresent', 'CheckRemoteDebuggerPresent', 'NtQueryInformationProcess'] },
  { id: 'cap-privilege', title: 'Adjusts its own privileges', severity: 'low', detail: 'It imports functions that enable extra privileges (for example debug or shutdown rights).', any: ['AdjustTokenPrivileges'] },
  { id: 'cap-dynamic', title: 'Loads code at run time', severity: 'info', detail: 'It loads libraries and looks up functions while running, so its imports do not show everything it may call.', all: [['LoadLibraryA', 'LoadLibraryW', 'LoadLibraryExA', 'LoadLibraryExW'], ['GetProcAddress']] },
];

export function programFindings(r: PeReport, signature?: { present: boolean; fileHashMatches: boolean | null; signatureValid: boolean | null; signer?: { subject: string } }): ProgramFinding[] {
  const out: ProgramFinding[] = [];
  const fns = new Map<string, string>();
  for (const i of r.imports) for (const f of i.functions) fns.set(f, i.dll);
  // .NET programs reach Windows through P/Invoke rather than the import table.
  for (const p of r.dotnetMeta?.pinvoke ?? []) if (!fns.has(p.function)) fns.set(p.function, `${p.library} (P/Invoke)`);
  const has = (n: string) => fns.has(n);
  const where = (names: string[]) => names.filter(has).map((n) => `${fns.get(n)}!${n}`);

  if (signature) {
    if (!signature.present) out.push({ id: 'unsigned', severity: 'medium', title: 'Not digitally signed', detail: 'There is no Authenticode signature, so nothing shows who published it or that it is unchanged.', locations: [] });
    else if (signature.fileHashMatches === false) out.push({ id: 'signature-tampered', severity: 'high', title: 'Changed after it was signed', detail: 'The file\'s hash does not match the signed hash. Someone modified the program after signing; do not trust the signature.', locations: [] });
    else if (signature.signatureValid === false) out.push({ id: 'signature-invalid', severity: 'high', title: 'Signature does not verify', detail: 'The signature is present but the signer\'s key does not verify it.', locations: [] });
    else if (signature.signatureValid && signature.fileHashMatches) out.push({ id: 'signed', severity: 'info', title: `Signed by ${signature.signer?.subject ?? 'unknown'}`, detail: 'The signature verifies and the file is unchanged since signing. File Lens did not check the certificate chain to a trusted root or revocation.', locations: [] });
  }

  const packers = r.builtWith.filter((b) => /packer|protector/i.test(b));
  if (packers.length) out.push({ id: 'packed', severity: 'medium', title: `Packed or protected (${packers.join(', ')})`, detail: 'The real code is compressed or encrypted and only unpacked when it runs, which hides it from inspection.', locations: packers });
  const hot = r.sections.filter((s) => s.entropy >= 7.2 && s.rawSize > 4096);
  if (hot.length && !packers.length) out.push({ id: 'high-entropy', severity: 'low', title: 'Sections with near-random contents', detail: 'Very high entropy usually means compressed or encrypted data: packed code, or embedded archives and images.', locations: hot.map((s) => `${s.name || '(no name)'}: entropy ${s.entropy}`) });
  const wx = r.sections.filter((s) => s.write && s.execute);
  if (wx.length) out.push({ id: 'wx-sections', severity: 'medium', title: 'Sections that are both writable and executable', detail: 'Code that can rewrite itself. Packers and some protections do this; normal compilers do not.', locations: wx.map((s) => s.name || '(no name)') });

  const missing = [!r.hardening.aslr && 'ASLR (random load address)', !r.hardening.dep && 'DEP/NX (non-executable data)', !r.hardening.cfg && 'Control Flow Guard', r.bits === 64 && !r.hardening.highEntropyAslr && 'high-entropy ASLR'].filter(Boolean) as string[];
  if (missing.length && !r.dotnet) out.push({ id: 'hardening', severity: missing.some((m) => m.startsWith('ASLR') || m.startsWith('DEP')) ? 'low' : 'info', title: `Missing exploit protections (${missing.length})`, detail: 'These Windows protections make bugs in the program harder to exploit. Missing ones are common in older or non-Microsoft compilers.', locations: missing });

  if (r.requestedExecutionLevel && /requireAdministrator|highestAvailable/i.test(r.requestedExecutionLevel)) out.push({ id: 'admin', severity: 'low', title: `Asks for administrator rights (${r.requestedExecutionLevel})`, detail: 'Windows shows a User Account Control prompt when it starts. Installers normally do this.', locations: ['manifest'] });

  for (const c of CAPABILITIES) {
    const ok = c.all ? c.all.every((group) => group.some(has)) : (c.any ?? []).some(has);
    if (ok) out.push({ id: c.id, severity: c.severity, title: c.title, detail: c.detail, locations: where(c.all ? c.all.flat() : c.any ?? []) });
  }

  if (r.dotnetMeta) out.push(...dotnetFindings(r.dotnetMeta));
  if (r.sfx) {
    const st = r.sfx.settings;
    const silent = /^(1|2)$/.test(st.Silent ?? '') || /^(1|2)$/.test(st.GUIMode ?? '');
    const runs = st.Setup ?? st.RunProgram ?? st.ExecuteFile ?? st.Presetup;
    const where = st.Path ?? st.InstallPath ?? st.Directory;
    const parts = [
      silent ? 'It unpacks without showing any window or asking anything.' : 'It shows its own window when it unpacks.',
      where ? `It unpacks into ${where}.` : '',
      st.Overwrite === '1' ? 'It overwrites existing files there without asking.' : '',
      runs ? `After unpacking it runs: ${runs}.` : '',
      r.sfx.script.length === 0 ? 'Its install settings could not be read (they may be compressed).' : '',
    ].filter(Boolean);
    out.push({
      id: 'sfx', severity: silent ? 'medium' : 'info',
      title: silent ? `Silent ${r.sfx.kind} self-extracting archive` : `${r.sfx.kind} self-extracting archive`,
      detail: `The program is an archive that unpacks itself. ${parts.join(' ')}`,
      locations: r.sfx.script.slice(0, 15),
    });
  }
  if (r.overlay && r.overlay.size > 64 * 1024) out.push({ id: 'overlay', severity: 'info', title: `Extra data after the program (${(r.overlay.size / 1024 / 1024).toFixed(1)} MB)`, detail: `Data appended after the last section (entropy ${r.overlay.entropy}). Installers and self-extracting archives keep their payload here.`, locations: [`file offset 0x${r.overlay.offset.toString(16)}`] });
  for (const s of r.secrets) out.push({ id: `secret-${s.label}-${s.match}`, severity: s.severity, title: `Embedded secret: ${s.label}`, detail: 'This value is inside the program file, so anyone with the file can read it.', locations: [s.match] });
  const ts = r.timestamp ? new Date(r.timestamp * 1000) : null;
  if (ts && ts.getTime() > Date.now() + 86400000) out.push({ id: 'future-timestamp', severity: 'info', title: 'Build timestamp is in the future', detail: 'The timestamp is a hash (reproducible builds) or was faked.', locations: [ts.toISOString()] });
  if (r.strings.urls.length) out.push({ id: 'urls', severity: 'info', title: `Web addresses inside (${r.strings.urls.length})`, detail: 'Addresses found in the program\'s text. They show services it may contact (or just documentation links).', locations: r.strings.urls.slice(0, 15) });

  const order = { high: 0, medium: 1, low: 2, info: 3 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
