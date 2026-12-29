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
 * Windows shortcuts (.lnk, MS-SHLLINK): what the shortcut runs, with which arguments, from where,
 * with which icon and window, and on which computer it was made. Shortcuts are a common way to
 * start malware: a "document" icon on a shortcut that runs PowerShell, arguments padded with
 * spaces so the Properties dialog does not show them, or data appended after the shortcut.
 */

export type LnkReport = {
  flags: string[]; attributes: string[];
  created?: string; accessed?: string; modified?: string; targetSize: number;
  showCommand: string; hotkey?: string; iconIndex: number;
  idListPath?: string;
  linkInfo?: { localBasePath?: string; commonPathSuffix?: string; volumeLabel?: string; driveType?: string; driveSerial?: string; netName?: string; deviceName?: string };
  description?: string; relativePath?: string; workingDir?: string; arguments?: string; iconLocation?: string;
  environmentTarget?: string; iconEnvironment?: string; darwinId?: string; knownFolder?: string; specialFolder?: number;
  tracker?: { machineId: string; droidVolume: string; droidFile: string; birthVolume: string; birthFile: string; macAddress?: string };
  extraBlocks: string[];
  /** The best guess at what runs: environment target, LinkInfo path, ID list path or relative path. */
  target: string;
  parsedSize: number; fileSize: number;
  findings: { severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string }[];
  warnings: string[];
};

const LINK_FLAGS = ['HasLinkTargetIDList', 'HasLinkInfo', 'HasName', 'HasRelativePath', 'HasWorkingDir', 'HasArguments', 'HasIconLocation', 'IsUnicode', 'ForceNoLinkInfo', 'HasExpString', 'RunInSeparateProcess', 'Unused1', 'HasDarwinID', 'RunAsUser', 'HasExpIcon', 'NoPidlAlias', 'Unused2', 'RunWithShimLayer', 'ForceNoLinkTrack', 'EnableTargetMetadata', 'DisableLinkPathTracking', 'DisableKnownFolderTracking', 'DisableKnownFolderAlias', 'AllowLinkToLink', 'UnaliasOnSave', 'PreferEnvironmentPath', 'KeepLocalIDListForUNCTarget'];
const ATTRS = ['READONLY', 'HIDDEN', 'SYSTEM', 'Reserved1', 'DIRECTORY', 'ARCHIVE', 'Reserved2', 'NORMAL', 'TEMPORARY', 'SPARSE_FILE', 'REPARSE_POINT', 'COMPRESSED', 'OFFLINE', 'NOT_CONTENT_INDEXED', 'ENCRYPTED'];
const SHOW: Record<number, string> = { 1: 'normal window', 3: 'maximized', 7: 'minimized, not activated' };
const DRIVE_TYPES = ['unknown', 'no root dir', 'removable', 'fixed', 'network', 'CD-ROM', 'RAM disk'];
const KNOWN_ROOTS: Record<string, string> = {
  '20d04fe0-3aea-1069-a2d8-08002b30309d': 'This PC', '450d8fba-ad25-11d0-98a8-0800361b1103': 'Documents', '59031a47-3f72-44a7-89c5-5595fe6b30ee': 'User folder',
  '208d2c60-3aea-1069-a2d7-08002b30309d': 'Network', '871c5380-42a0-1069-a2ea-08002b30309d': 'Internet Explorer', '645ff040-5081-101b-9f08-00aa002f954e': 'Recycle Bin',
  '21ec2020-3aea-1069-a2dd-08002b30309d': 'Control Panel', '26ee0668-a00a-44d7-9371-beb064c98683': 'Control Panel', 'f02c1a0d-be21-4350-88b0-7367fc96ef3c': 'Network',
};

function guid(b: Uint8Array, o: number): string {
  const h = (i: number) => b[o + i].toString(16).padStart(2, '0');
  return `${h(3)}${h(2)}${h(1)}${h(0)}-${h(5)}${h(4)}-${h(7)}${h(6)}-${h(8)}${h(9)}-${[10, 11, 12, 13, 14, 15].map(h).join('')}`;
}
function filetime(dv: DataView, o: number): string | undefined {
  const lo = dv.getUint32(o, true), hi = dv.getUint32(o + 4, true);
  if (!lo && !hi) return undefined;
  const ms = (hi * 2 ** 32 + lo) / 10000 - 11644473600000;
  return Number.isFinite(ms) && ms > 0 && ms < 4102444800000 ? new Date(ms).toISOString() : undefined;
}
const latin1 = new TextDecoder('windows-1252');
const utf16 = new TextDecoder('utf-16le');
function cstr(b: Uint8Array, o: number, max = b.length): string { let e = o; while (e < max && b[e]) e++; return latin1.decode(b.subarray(o, e)); }
function wstr(b: Uint8Array, o: number, max = b.length): string { let e = o; while (e + 1 < max && (b[e] || b[e + 1])) e += 2; return utf16.decode(b.subarray(o, e)); }

/** A best-effort path from the shell item ID list (root, drive, then folder/file names). */
function idListPath(b: Uint8Array, start: number, end: number): string | undefined {
  const parts: string[] = [];
  let p = start;
  while (p + 2 <= end) {
    const size = b[p] | (b[p + 1] << 8);
    if (size < 2 || p + size > end) break;
    const item = b.subarray(p, p + size);
    const type = item[2];
    if (type === 0x1f && size >= 20) {
      const g = guid(item, 4);
      parts.push(KNOWN_ROOTS[g] ?? `{${g}}`);
    } else if ((type & 0x70) === 0x20 && size > 3) {
      parts.length = 0; // a drive starts the real path
      parts.push(cstr(item, 3, size).replace(/\\$/, ''));
    } else if ((type & 0x70) === 0x30 && size > 14) {
      // File entry: short name, then an extension block (0xBEEF0004) with the long name.
      const shortName = cstr(item, 14, size);
      let longName = '';
      const ext = item.findIndex((_, i) => i > 14 && i + 8 < size && item[i + 4] === 0x04 && item[i + 5] === 0x00 && item[i + 6] === 0xef && item[i + 7] === 0xbe);
      if (ext > 0) {
        const ver = item[ext + 2] | (item[ext + 3] << 8);
        const nameOff = ext + (ver >= 9 ? 46 : ver >= 7 ? 42 : ver >= 3 ? 22 : 18);
        if (nameOff < size) longName = wstr(item, nameOff, size);
      }
      parts.push(longName || shortName);
    } else if (type === 0x61) {
      const s = wstr(item, 46, size) || cstr(item, 8, size);
      if (s) parts.push(s);
    }
    p += size;
  }
  if (!parts.length) return undefined;
  const drive = parts.findIndex((x) => /^[A-Za-z]:$/.test(x));
  return drive >= 0 ? parts.slice(drive).join('\\') : parts.join('\\');
}

export function isLnk(b: Uint8Array): boolean {
  return b.length >= 0x4c && b[0] === 0x4c && b[1] === 0 && b[2] === 0 && b[3] === 0 && b[4] === 0x01 && b[5] === 0x14 && b[6] === 0x02 && b[7] === 0x00;
}

export function parseLnk(b: Uint8Array): LnkReport {
  if (!isLnk(b)) throw new Error('Not a Windows shortcut (bad header).');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const warnings: string[] = [];
  const flagsN = dv.getUint32(0x14, true), attrsN = dv.getUint32(0x18, true);
  const has = (name: string) => (flagsN & (1 << LINK_FLAGS.indexOf(name))) !== 0;
  const hk = dv.getUint16(0x40, true);
  const r: LnkReport = {
    flags: LINK_FLAGS.filter((_, i) => flagsN & (1 << i)), attributes: ATTRS.filter((_, i) => attrsN & (1 << i)),
    created: filetime(dv, 0x1c), accessed: filetime(dv, 0x24), modified: filetime(dv, 0x2c), targetSize: dv.getUint32(0x34, true),
    iconIndex: dv.getInt32(0x38, true), showCommand: SHOW[dv.getUint32(0x3c, true)] ?? `show command ${dv.getUint32(0x3c, true)}`,
    hotkey: hk ? `${hk >> 8 & 2 ? 'Ctrl+' : ''}${hk >> 8 & 1 ? 'Shift+' : ''}${hk >> 8 & 4 ? 'Alt+' : ''}${String.fromCharCode(hk & 0xff)}` : undefined,
    extraBlocks: [], target: '', parsedSize: 0, fileSize: b.length, findings: [], warnings,
  };
  let p = 0x4c;
  if (has('HasLinkTargetIDList')) {
    const size = dv.getUint16(p, true);
    r.idListPath = idListPath(b, p + 2, Math.min(b.length, p + 2 + size));
    p += 2 + size;
  }
  if (has('HasLinkInfo') && p + 28 <= b.length) {
    const size = dv.getUint32(p, true), hdr = dv.getUint32(p + 4, true), lf = dv.getUint32(p + 8, true);
    const at = (o: number) => p + dv.getUint32(p + o, true);
    const li: NonNullable<LnkReport['linkInfo']> = {};
    if (lf & 1) {
      const v = at(12);
      if (v + 16 <= b.length) {
        li.driveType = DRIVE_TYPES[dv.getUint32(v + 4, true)] ?? 'unknown';
        li.driveSerial = dv.getUint32(v + 8, true).toString(16).toUpperCase().padStart(8, '0');
        const lo = dv.getUint32(v + 12, true);
        li.volumeLabel = lo === 0x14 ? wstr(b, v + dv.getUint32(v + 16, true)) : cstr(b, v + lo);
      }
      li.localBasePath = hdr >= 0x24 && dv.getUint32(p + 28, true) ? wstr(b, at(28)) : cstr(b, at(16));
    }
    if (lf & 2) {
      const c = at(20);
      if (c + 20 <= b.length) {
        li.netName = cstr(b, c + dv.getUint32(c + 8, true));
        const dev = dv.getUint32(c + 12, true);
        if (dv.getUint32(c + 4, true) & 1 && dev) li.deviceName = cstr(b, c + dev);
      }
    }
    li.commonPathSuffix = hdr >= 0x24 && dv.getUint32(p + 32, true) ? wstr(b, p + dv.getUint32(p + 32, true)) : cstr(b, at(24));
    r.linkInfo = li;
    p += size;
  }
  const unicode = has('IsUnicode');
  const str = (): string => {
    const n = dv.getUint16(p, true);
    p += 2;
    const s = unicode ? utf16.decode(b.subarray(p, p + n * 2)) : latin1.decode(b.subarray(p, p + n));
    p += unicode ? n * 2 : n;
    return s;
  };
  try {
    if (has('HasName')) r.description = str();
    if (has('HasRelativePath')) r.relativePath = str();
    if (has('HasWorkingDir')) r.workingDir = str();
    if (has('HasArguments')) r.arguments = str();
    if (has('HasIconLocation')) r.iconLocation = str();
  } catch { warnings.push('The string section is cut short.'); }
  // Extra data blocks until a terminal block (size < 4).
  while (p + 4 <= b.length) {
    const size = dv.getUint32(p, true);
    if (size < 4) { p += 4; break; }
    if (p + size > b.length || size < 8) { warnings.push('An extra data block runs past the end.'); p = b.length; break; }
    const sig = dv.getUint32(p + 4, true);
    const name: Record<number, string> = { 0xa0000001: 'Environment variables', 0xa0000002: 'Console', 0xa0000003: 'Tracker', 0xa0000004: 'Console code page', 0xa0000005: 'Special folder', 0xa0000006: 'Darwin (installer)', 0xa0000007: 'Icon environment', 0xa0000008: 'Shim', 0xa0000009: 'Property store', 0xa000000b: 'Known folder', 0xa000000c: 'Vista ID list' };
    r.extraBlocks.push(name[sig] ?? `0x${sig.toString(16)}`);
    if (sig === 0xa0000001 || sig === 0xa0000007 || sig === 0xa0000006) {
      const s = wstr(b, p + 268, p + 788) || cstr(b, p + 8, p + 268);
      if (sig === 0xa0000001) r.environmentTarget = s; else if (sig === 0xa0000007) r.iconEnvironment = s; else r.darwinId = s;
    } else if (sig === 0xa0000003 && size >= 0x60) {
      const droid = (o: number) => guid(b, p + o);
      // Size, signature, length, version, machine id (16), droid volume+file (2×16), birth volume+file (2×16).
      const fileDroid = droid(0x30);
      const mac = /^[0-9a-f]{8}-[0-9a-f]{4}-1[0-9a-f]{3}-/.test(fileDroid) ? fileDroid.slice(-12).match(/../g)!.join(':') : undefined;
      r.tracker = { machineId: cstr(b, p + 16, p + 32), droidVolume: droid(0x20), droidFile: fileDroid, birthVolume: droid(0x40), birthFile: droid(0x50), macAddress: mac };
    } else if (sig === 0xa000000b) r.knownFolder = guid(b, p + 8);
    else if (sig === 0xa0000005) r.specialFolder = dv.getUint32(p + 8, true);
    p += size;
  }
  r.parsedSize = p;
  const li = r.linkInfo;
  const liPath = li?.localBasePath ? `${li.localBasePath}${li.commonPathSuffix ?? ''}` : li?.netName ? `${li.netName}\\${li.commonPathSuffix ?? ''}`.replace(/\\$/, '') : undefined;
  r.target = r.environmentTarget || liPath || r.idListPath || r.relativePath || '';
  r.findings = lnkFindings(r);
  return r;
}

const RUNNERS = /\\?(cmd|powershell|pwsh|mshta|wscript|cscript|rundll32|regsvr32|msiexec|certutil|bitsadmin|conhost|forfiles|schtasks|curl|wmic|msbuild|installutil|regasm|regsvcs|hh|cmstp|odbcconf|pcalua|scriptrunner|explorer)(\.exe)?$/i;

export function lnkFindings(r: LnkReport): LnkReport['findings'] {
  const f: LnkReport['findings'] = [];
  const target = r.target;
  const args = r.arguments ?? '';
  const runner = RUNNERS.exec(target.replace(/"/g, ''));
  const a = args.trim();
  if (runner) {
    const name = runner[1].toLowerCase();
    // Explorer opening a folder or a shell location, and MSI uninstall shortcuts, are ordinary Start menu entries.
    if (name === 'explorer' && (!a || /^(shell:::?|\/?(e|select|root),|[a-z]:\\|"[a-z]:\\|%\w+%)/i.test(a)) && !/https?:|\.(ps1|vbs|js|hta|bat|cmd)\b/i.test(a)) { /* nothing to report */ }
    else if (name === 'msiexec' && /^\/x\s*\{[0-9a-f-]+\}$/i.test(a)) f.push({ severity: 'info', title: 'Uninstalls a Windows Installer product', detail: `${target} ${a}` });
    else if (a) f.push({ severity: /(^|\s)(\/[ck]|-c|-command|-file|-e|-enc|-encodedcommand|-ec)(\s|$)/i.test(a) || !/^(cmd|powershell|pwsh)$/i.test(runner[1]) ? 'medium' : 'low', title: `Runs ${runner[1]} with arguments`, detail: `${target} ${a.slice(0, 400)}` });
    else f.push({ severity: 'info', title: `Starts ${runner[1]}`, detail: target });
  }
  if (/-e(nc(odedcommand)?)?\s+[A-Za-z0-9+/=]{20,}|FromBase64String|\bIEX\b|Invoke-Expression|DownloadString|DownloadFile|Invoke-WebRequest|Start-BitsTransfer|\bhidden\b|-w(indowstyle)?\s+h/i.test(args)) f.push({ severity: 'high', title: 'Arguments download or run hidden or encoded code', detail: a.slice(0, 400) });
  const urls = args.match(/https?:\/\/[^\s"'<>]+/gi);
  if (urls) f.push({ severity: 'high', title: 'Arguments contain a web address', detail: urls.join(', ') });
  if (/\s{30,}/.test(args) || args.length > 260) f.push({ severity: 'medium', title: 'Very long or space-padded arguments', detail: `${args.length} characters; Windows' Properties dialog shows only the first 260, so the rest is hidden from someone checking the shortcut.` });
  const icon = `${r.iconLocation ?? ''} ${r.iconEnvironment ?? ''}`;
  if (/\.(pdf|docx?|xlsx?|pptx?|txt|jpe?g|png)\b/i.test(icon) && /\.(exe|com|bat|cmd|ps1|vbs|js|hta)$|\\(cmd|powershell|mshta|wscript|cscript|rundll32)(\.exe)?$/i.test(target)) f.push({ severity: 'high', title: 'Document icon on a shortcut that runs a program', detail: `Icon ${icon.trim()}; runs ${target}` });
  if (r.showCommand.startsWith('minimized')) f.push({ severity: runner && a ? 'medium' : 'low', title: 'Starts minimized and in the background', detail: 'The window does not come to the front, so the person may not notice what runs.' });
  if (/^\\\\[^\\]+@(SSL|\d+)|\\DavWWWRoot\\/i.test(target) || r.linkInfo?.netName) f.push({ severity: /@SSL|DavWWWRoot/i.test(target) ? 'high' : 'medium', title: 'Target is on a network share', detail: `${target}${r.linkInfo?.netName ? ` (share ${r.linkInfo.netName})` : ''}` });
  if (r.fileSize > r.parsedSize + 16) f.push({ severity: 'high', title: 'Data appended after the shortcut', detail: `${r.fileSize - r.parsedSize} bytes follow the end of the shortcut. Malware uses this to carry a payload that the shortcut's command extracts.` });
  if (r.flags.includes('RunAsUser')) f.push({ severity: 'low', title: 'Asks to run as administrator', detail: 'RunAsUser flag is set.' });
  if (r.tracker?.machineId) f.push({ severity: 'info', title: `Made on computer "${r.tracker.machineId}"`, detail: `Tracker data${r.tracker.macAddress ? `; network card ${r.tracker.macAddress}` : ''}. Useful to link shortcuts from the same author.` });
  if (r.darwinId) f.push({ severity: 'info', title: 'Windows Installer shortcut', detail: `Starts an installed product (Darwin ID ${r.darwinId}).` });
  return f;
}
