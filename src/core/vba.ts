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
 * VBA macros (MS-OVBA): finds VBA projects in compound files, decompresses the module source
 * and flags what the code does. The keyword families follow the ones olevba reports
 * (auto-run entry points, suspicious calls, indicators) so results can be compared with it.
 */
import { isCfb, readCfb, type Cfb } from './cfb';
import { MB, room, type Room } from './inflate';

// Compressed macro source can unpack to some 700 times its size, so a small document could fill the memory. Real modules are far under 4 MB and the source of
// a whole document under 16 MB; all of it is kept and searched line by line.
const MODULE_MOST = 4 * MB, SOURCE_MOST = 16 * MB;
export const sourceRoom = () => room(SOURCE_MOST);
class TooLong extends Error {}

/** MS-OVBA 2.4.1 decompression of a CompressedContainer. `all`: the room left for all the source of one document. */
export function decompressVba(data: Uint8Array, start = 0, all: Room = sourceRoom()): Uint8Array {
  if (data[start] !== 0x01) throw new Error('Not a VBA compressed container (signature byte is not 1).');
  const most = Math.min(MODULE_MOST, all.left);
  let out = new Uint8Array(Math.min(64 * 1024, most)), n = 0;
  const put = (v: number) => {
    if (n === out.length) {
      if (n >= most) { all.left -= n; throw new TooLong(most < MODULE_MOST ? `the macro source of this document is more than ${SOURCE_MOST / MB} MB together` : `it unpacks to more than ${MODULE_MOST / MB} MB`); }
      const more = new Uint8Array(Math.min(most, 2 * n)); more.set(out); out = more;
    }
    out[n++] = v;
  };
  let p = start + 1;
  while (p + 2 <= data.length) {
    const header = data[p] | (data[p + 1] << 8);
    const chunkSize = (header & 0x0fff) + 3;
    const compressed = (header & 0x8000) !== 0;
    const chunkEnd = Math.min(data.length, p + chunkSize);
    p += 2;
    const chunkStart = n;
    if (!compressed) {
      for (let i = 0; i < 4096 && p < data.length; i++) put(data[p++]);
      continue;
    }
    while (p < chunkEnd) {
      const flags = data[p++];
      for (let bit = 0; bit < 8 && p < chunkEnd; bit++) {
        if ((flags & (1 << bit)) === 0) { put(data[p++]); continue; }
        if (p + 2 > chunkEnd) { p = chunkEnd; break; }
        const token = data[p] | (data[p + 1] << 8);
        p += 2;
        const difference = n - chunkStart;
        let bitCount = 4;
        while ((1 << bitCount) < difference) bitCount++;
        bitCount = Math.max(bitCount, 4);
        const lengthMask = 0xffff >> bitCount;
        const offset = (token >> (16 - bitCount)) + 1;
        const length = (token & lengthMask) + 3;
        const from = n - offset;
        if (from < 0) throw new Error('Corrupt VBA compression (copy before start).');
        for (let i = 0; i < length; i++) put(out[from + i]);
      }
    }
    p = chunkEnd;
  }
  all.left -= n;
  return out.slice(0, n);
}

const CODEPAGES: Record<number, string> = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 10000: 'macintosh', 65001: 'utf-8' };
function decoder(codepage: number): { decode: (b: Uint8Array) => string } {
  try { return new TextDecoder(CODEPAGES[codepage] ?? 'windows-1252'); } catch { return new TextDecoder('windows-1252'); }
}

export type VbaModule = { name: string; stream: string; type: 'module' | 'class' | 'form' | 'document'; code: string; filename: string };
export type VbaProject = { path: string; codepage: number; name?: string; modules: VbaModule[]; warnings: string[];
  /** Source that was not unpacked (named from `path` on), each with the reason: its macros are not looked at. */
  unread?: string[] };

/** Reads the project's dir stream and every module's source. `root` is the storage holding VBA/ (e.g. "Macros"). */
export function readVbaProject(cfb: Cfb, root: string, all: Room = sourceRoom()): VbaProject {
  const prefix = root ? `${root}/` : '';
  const warnings: string[] = [], unread: string[] = [];
  const dirRaw = cfb.stream(`${prefix}VBA/dir`);
  if (!dirRaw) throw new Error('No VBA/dir stream.');
  const dir = decompressVba(dirRaw, 0, all);
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  let codepage = 1252;
  let projectName: string | undefined;
  type Pending = { name?: string; nameUnicode?: string; stream?: string; offset?: number; type?: 'module' | 'class' };
  const pending: Pending[] = [];
  let cur: Pending | null = null;
  let p = 0;
  while (p + 6 <= dir.length) {
    const id = dv.getUint16(p, true);
    // PROJECTVERSION's size field says 4 but 6 bytes of data follow it.
    if (id === 0x0009) { p += 2 + 4 + 6; continue; }
    const size = dv.getUint32(p + 2, true);
    const d = dir.subarray(p + 6, p + 6 + size);
    p += 6 + size;
    const text = () => decoder(codepage).decode(d);
    switch (id) {
      case 0x0003: codepage = d[0] | (d[1] << 8); break;
      case 0x0004: projectName = text(); break;
      case 0x0019: cur = { name: text() }; pending.push(cur); break;
      case 0x0047: if (cur) cur.nameUnicode = new TextDecoder('utf-16le').decode(d); break;
      case 0x001a: if (cur) cur.stream = text(); break;
      case 0x0031: if (cur) cur.offset = new DataView(d.buffer, d.byteOffset, 4).getUint32(0, true); break;
      case 0x0021: if (cur) cur.type = 'module'; break;
      case 0x0022: if (cur) cur.type = 'class'; break;
      case 0x002b: cur = null; break;
      default: break;
    }
    if (id === 0x0010) break; // end of the dir stream
  }
  // A class module with a designer storage of the same name at the project root is a form.
  const designers = new Set(cfb.entries.filter((e) => e.type === 'storage' && e.path.toLowerCase().startsWith(prefix.toLowerCase()) && e.path.split('/').length === prefix.split('/').length).map((e) => e.name.toLowerCase()));
  const modules: VbaModule[] = [];
  for (const m of pending) {
    const name = m.nameUnicode || m.name || '?';
    const streamName = m.stream ?? name;
    const raw = cfb.stream(`${prefix}VBA/${streamName}`);
    if (!raw) { warnings.push(`Module ${name}: stream VBA/${streamName} is missing.`); continue; }
    let code = '';
    try { code = decoder(codepage).decode(decompressVba(raw, m.offset ?? 0, all)); }
    catch (e) { if (e instanceof TooLong) unread.push(`VBA/${streamName}: not read: ${e.message}.`); else warnings.push(`Module ${name}: ${(e as Error).message}`); }
    const type = m.type === 'module' ? 'module' : designers.has(streamName.toLowerCase()) ? 'form' : 'class';
    modules.push({ name, stream: `${prefix}VBA/${streamName}`, type, code, filename: `${name}.${type === 'module' ? 'bas' : type === 'form' ? 'frm' : 'cls'}` });
  }
  return { path: root, codepage, name: projectName, modules, warnings, ...(unread.length ? { unread } : {}) };
}

/** Every VBA project inside a compound file (a storage that holds VBA/dir). */
export function findVbaProjects(cfb: Cfb, all: Room = sourceRoom()): VbaProject[] {
  const roots = cfb.streams().filter((s) => /(^|\/)VBA\/dir$/i.test(s)).map((s) => s.replace(/\/?VBA\/dir$/i, ''));
  const out: VbaProject[] = [];
  for (const r of roots) {
    try { out.push(readVbaProject(cfb, r, all)); }
    catch (e) { const why = (e as Error).message; out.push({ path: r, codepage: 0, modules: [], warnings: [why], ...(e instanceof TooLong ? { unread: [`VBA/dir: not read: ${why}.`] } : {}) }); }
  }
  return out;
}

/** VBA projects in any bytes that are a compound file (vbaProject.bin, .doc, .xls, embedded storages). */
export function vbaFromBytes(b: Uint8Array, all?: Room): VbaProject[] {
  return isCfb(b) ? findVbaProjects(readCfb(b), all) : [];
}

// ── Analysis ────────────────────────────────────────────────────────────────

export type MacroFlag = { kind: 'autoexec' | 'suspicious' | 'ioc' | 'obfuscation'; keyword: string; description: string; module: string; line: number; text: string };

const AUTOEXEC: [RegExp, string][] = [
  [/\b(AutoExec|AutoOpen|Auto_Open|AutoClose|Auto_Close|AutoNew|AutoExit|DocumentOpen|Document_Open|Document_Close|DocumentBeforeClose|Document_BeforeClose|Document_New|NewDocument|DocumentChange|Workbook_Open|Workbook_Activate|Workbook_Close|Workbook_BeforeClose|Workbook_Deactivate|Auto_Activate|Presentation_Open|AutoMacro)\b/i, 'Runs when the file is opened, created or closed'],
  [/\b\w+_(Click|DblClick|Change|GotFocus|LostFocus|MouseMove|MouseDown|MouseUp|KeyDown|KeyUp|KeyPress|BeforeNavigate2|DocumentComplete|NavigateComplete2|ProgressChange|Initialize|Layout|Painted|Resize|Activate|Deactivate|Enter|Exit|Scroll|Zoom|Timer|OnConnecting|BeforeDropOrPaste|Error)\b/i, 'Runs when an ActiveX control or form event fires (some fire without any click when the file opens)'],
];
const SUSPICIOUS: [RegExp, string][] = [
  [/\bShell\s*\(|\bShell\s+["\w]|\bWScript\.Shell\b|\bShellExecute(A|W|Ex)?\b|\bShell\.Application\b/i, 'Runs a program or command'],
  [/\bCreateObject\s*\(/i, 'Creates a COM object (often used to reach the shell, the network or the file system)'],
  [/\bGetObject\s*\(/i, 'Gets a COM object (e.g. winmgmts: for WMI)'],
  [/\bwinmgmts\b|\bWin32_Process\b/i, 'Uses WMI, which can start processes'],
  [/\bCallByName\b/i, 'Calls a method by its name (hides what is called)'],
  [/\b(URLDownloadToFile(A|W)?|MSXML2\.(Server)?XMLHTTP|Microsoft\.XMLHTTP|WinHttp\.WinHttpRequest|InternetOpen(Url)?(A|W)?|InternetReadFile)\b/i, 'Downloads from the internet'],
  [/\bADODB\.Stream\b|\bSaveToFile\b/i, 'Writes binary data to a file (often a downloaded program)'],
  [/\b(Open\b[^\n]*\bFor\s+(Binary|Output|Append))|\bPut\s+#|\bWrite\s+#|\bPrint\s+#/i, 'Writes a file'],
  [/\bKill\s+|\bDeleteFile\b|\bRmDir\b/i, 'Deletes files'],
  [/\bEnviron\s*\(/i, 'Reads environment variables (e.g. the temp folder or user name)'],
  [/\bDeclare\s+(PtrSafe\s+)?(Function|Sub)\b[^\n]*\bLib\b/i, 'Calls Windows API functions directly'],
  [/\b(VirtualAlloc(Ex)?|RtlMoveMemory|CreateThread|WriteProcessMemory|CreateRemoteThread|EnumSystemCodePages|CallWindowProc)\b/i, 'Memory and thread API used to run injected machine code'],
  [/\b(powershell|cmd(\.exe)?\s*\/c|mshta|regsvr32|rundll32|certutil|bitsadmin|schtasks|wscript|cscript|msiexec)\b/i, 'Mentions a program commonly used to run or download code'],
  [/\bExecuteExcel4Macro\b|\bApplication\.Run\b|\bMacScript\b|\bAppleScriptTask\b|\bEvaluate\s*\(/i, 'Runs other macro code indirectly'],
  [/\bVBProject\b|\bVBComponents\b|\bCodeModule\b|\bAccessVBOM\b/i, 'Reads or changes macro code (self-modifying or spreading macros)'],
  [/\bRegWrite\b|\bRegRead\b|\bHKEY_|\bHKCU\\|\bHKLM\\/i, 'Reads or writes the registry'],
  [/\bSendKeys\b/i, 'Simulates key presses'],
  [/\b(CustomDocumentProperties|BuiltInDocumentProperties|\.Variables\(|ActiveDocument\.Content|\.Comments\(|\.Shapes\(.*\.TextFrame|UserForm\d*\.\w+\.(Caption|Text|Value|ControlTipText|Tag))/i, 'Reads text stored elsewhere in the document (a common place to hide a payload)'],
  [/\bApplication\.(DisplayAlerts|ScreenUpdating|EnableEvents)\s*=\s*False/i, 'Hides what happens on screen'],
  [/\bSleep\b|\bApplication\.Wait\b/i, 'Waits (can be used to slip past analysis)'],
];
const OBFUSCATION: [RegExp, string][] = [
  [/\b(Chr[BW]?\$?)\s*\(\s*[\d&H]+\s*\)(\s*[&+]\s*Chr[BW]?\$?\s*\(\s*[\d&H]+\s*\)){3,}/i, 'Builds text from character codes (Chr(..) & Chr(..) …)'],
  [/\bStrReverse\b/i, 'Reverses strings'],
  [/\bXor\b/i, 'XOR (often used to decode hidden data)'],
  [/\b(Base64|DecodeBase64|bin\.base64)\b/i, 'Base64 decoding'],
  [/"(?:[A-Za-z0-9+/]{4}){10,}(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?"/, 'Long Base64-looking string'],
  [/"(?:[0-9A-Fa-f]{2}){20,}"/, 'Long hex string'],
  [/\bReplace\s*\([^)]*,\s*"[^"]{1,4}"\s*,\s*""\s*\)/i, 'Removes filler characters from a string (Replace(…, "x", ""))'],
];
const IOC: [RegExp, string][] = [
  [/\bhttps?:\/\/[^\s"'<>)]+/gi, 'Web address'],
  [/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, 'IP address'],
  [/\b[\w\-.]+\.(exe|dll|scr|pif|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|lnk|jar|msi)\b/gi, 'Program or script file name'],
];

export function analyzeMacros(modules: VbaModule[]): MacroFlag[] {
  const flags: MacroFlag[] = [];
  const seen = new Set<string>();
  const add = (f: MacroFlag) => { const k = `${f.kind}|${f.keyword.toLowerCase()}|${f.module}`; if (!seen.has(k)) { seen.add(k); flags.push(f); } };
  for (const m of modules) {
    const lines = m.code.split(/\r?\n/);
    lines.forEach((raw, i) => {
      const line = raw.replace(/^\s*'.*$/, '').replace(/^\s*Rem\s.*$/i, '');
      if (!line.trim() || /^Attribute\s+VB_/i.test(line.trim())) return;
      const at = (kind: MacroFlag['kind'], list: [RegExp, string][]) => {
        for (const [re, description] of list) {
          const r = new RegExp(re.source, re.flags.replace('g', ''));
          const mm = r.exec(line);
          if (mm) add({ kind, keyword: mm[0].trim().slice(0, 60), description, module: m.name, line: i + 1, text: raw.trim().slice(0, 200) });
        }
      };
      // Auto-run names only count where a procedure is declared.
      if (/^\s*(Public\s+|Private\s+)?(Sub|Function)\s+\w+/i.test(line)) at('autoexec', AUTOEXEC);
      at('suspicious', SUSPICIOUS);
      at('obfuscation', OBFUSCATION);
      for (const [re, description] of IOC) for (const mm of line.matchAll(re)) add({ kind: 'ioc', keyword: mm[0], description, module: m.name, line: i + 1, text: raw.trim().slice(0, 200) });
    });
  }
  return flags;
}
