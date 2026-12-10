/**
 * Office documents: what can run or reach out when the document is opened.
 * - VBA macros (Word/Excel/PowerPoint, old and new formats, including PowerPoint 97's
 *   compressed VBA storage) with their source code and flagged lines;
 * - Excel 4 (XLM) macro sheets: in .xls (formulas decoded from BIFF8) and in .xlsm/.xltm
 *   (formulas from the macrosheet XML), hidden state and Auto_Open names;
 * - DDE fields and DDE links, external relationships (remote templates, linked OLE objects),
 *   embedded objects (OLE Package files with their original names, Equation Editor objects),
 *   ActiveX controls, encryption; RTF documents' embedded objects.
 */
import JSZip from 'jszip';
import { inflate } from 'pako';
import { isCfb, readCfb, type Cfb } from './cfb';
import { analyzeMacros, findVbaProjects, vbaFromBytes, type MacroFlag, type VbaProject } from './vba';
import { XLM_FUNCTIONS } from './xlmFunctions';
import { isLnk, parseLnk } from './lnk';

export type OfficeFinding = { severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string };
export type XlmSheet = { name: string; state: 'visible' | 'hidden' | 'very hidden'; formulas: { cell: string; formula: string }[]; source: string };
export type EmbeddedObject = { part: string; className?: string; clsid?: string; fileName?: string; sourcePath?: string; tempPath?: string; size?: number; note?: string };
export type ExternalLink = { part: string; type: string; target: string };
export type OfficeReport = {
  format: string; container: 'ooxml' | 'ole' | 'rtf' | 'xml' | 'other'; encrypted: boolean;
  vba: VbaProject[]; macroFlags: MacroFlag[];
  xlm: XlmSheet[]; autoOpen: string[];
  dde: { part: string; text: string }[]; external: ExternalLink[]; embedded: EmbeddedObject[]; activeX: string[];
  parts: string[]; findings: OfficeFinding[]; warnings: string[];
};

const td = new TextDecoder('utf-8');
const latin1 = new TextDecoder('latin1');
const EQUATION_CLSIDS = new Set(['0002ce02-0000-0000-c000-000000000046', '0002ce03-0000-0000-c000-000000000046']);
const RISKY_EXT = /\.(exe|dll|scr|pif|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|jar|msi|cpl|reg|iso|img|vhd)$/i;

function clsidString(raw: string): string {
  // CFB stores the CLSID as raw bytes: Data1 (LE u32), Data2 (LE u16), Data3 (LE u16), Data4 (8 bytes).
  if (raw.length !== 32 || /^0+$/.test(raw)) return '';
  const b = raw.match(/../g)!;
  return [b.slice(0, 4).reverse().join(''), b.slice(4, 6).reverse().join(''), b.slice(6, 8).reverse().join(''), b.slice(8, 10).join(''), b.slice(10, 16).join('')].join('-');
}

/** OLE1 "Ole10Native" stream of a Package object: label, original path, temp path, file data. */
export function parseOle10Native(b: Uint8Array): EmbeddedObject | null {
  if (b.length < 12) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 4 + 2; // total size, then a 2-byte type
  const cstr = () => { const e = b.indexOf(0, p); if (e < 0) throw new Error('eof'); const s = latin1.decode(b.subarray(p, e)); p = e + 1; return s; };
  try {
    const label = cstr();
    const sourcePath = cstr();
    const kind = dv.getUint16(p + 2, true);
    p += 4;
    if (kind === 1) {
      // A link package: it holds no file, only the path it opens (often a program).
      p += 2;
      const target = cstr();
      return { part: '', className: 'Package', fileName: label || undefined, sourcePath: target || sourcePath, note: `Link package: opens ${target || sourcePath}` };
    }
    const tmpLen = dv.getUint32(p, true); p += 4;
    const tempPath = latin1.decode(b.subarray(p, p + tmpLen)).replace(/\0+$/, ''); p += tmpLen;
    const size = dv.getUint32(p, true);
    const obj: EmbeddedObject = { part: '', className: 'Package', fileName: label, sourcePath, tempPath, size };
    const data = b.subarray(p + 4, p + 4 + size);
    if (isLnk(data)) {
      try { const l = parseLnk(data); obj.note = `Windows shortcut that runs ${l.target}${l.arguments ? ` ${l.arguments.slice(0, 200)}` : ''}`; } catch { /* not readable */ }
    }
    // After the data, newer writers add the temp path, file name and source path again in UTF-16.
    let q = p + 4 + size;
    const wstr = () => { const n = dv.getUint32(q, true); q += 4; if (n > 4096 || q + n * 2 > b.length) throw new Error('bad'); const s = new TextDecoder('utf-16le').decode(b.subarray(q, q + n * 2)); q += n * 2; return s; };
    try { if (q + 4 <= b.length) { const t = wstr(), f = wstr(), sp = wstr(); if (f) Object.assign(obj, { tempPath: t || obj.tempPath, fileName: f, sourcePath: sp || obj.sourcePath }); } } catch { /* no Unicode copy */ }
    return obj;
  } catch { return null; }
}

function cellName(row: number, col: number): string {
  let c = '', n = col + 1;
  while (n > 0) { const m = (n - 1) % 26; c = String.fromCharCode(65 + m) + c; n = Math.floor((n - 1) / 26); }
  return `${c}${row + 1}`;
}

// ── BIFF8 (.xls) ─────────────────────────────────────────────────────────────

type BiffRec = { type: number; data: Uint8Array; offset: number };
function biffRecords(s: Uint8Array): BiffRec[] {
  const out: BiffRec[] = [];
  for (let p = 0; p + 4 <= s.length;) {
    const type = s[p] | (s[p + 1] << 8), len = s[p + 2] | (s[p + 3] << 8);
    out.push({ type, data: s.subarray(p + 4, p + 4 + len), offset: p });
    p += 4 + len;
  }
  return out;
}

/** Decodes a BIFF8 formula (rgce) to text. Unknown tokens stop decoding and are shown as such. */
export function decodeFormula(rgce: Uint8Array, names: string[], sheets: string[], biff5 = false): string {
  const dv = new DataView(rgce.buffer, rgce.byteOffset, rgce.byteLength);
  const stack: string[] = [];
  const bin: Record<number, string> = { 0x03: '+', 0x04: '-', 0x05: '*', 0x06: '/', 0x07: '^', 0x08: '&', 0x09: '<', 0x0a: '<=', 0x0b: '=', 0x0c: '>=', 0x0d: '>', 0x0e: '<>', 0x0f: ' ', 0x10: ',', 0x11: ':' };
  const ref = (rw: number, col: number) => {
    const c = col & 0x3fff; // BIFF8: low 14 bits column, bit 14/15 relative flags
    return `${col & 0x4000 ? '' : '$'}${cellName(0, c).replace(/\d+$/, '')}${col & 0x8000 ? '' : '$'}${rw + 1}`;
  };
  let p = 0;
  try {
    while (p < rgce.length) {
      const ptg = rgce[p++];
      if (bin[ptg]) { const b = stack.pop() ?? '?', a = stack.pop() ?? '?'; stack.push(ptg === 0x10 ? `${a},${b}` : `${a}${bin[ptg]}${b}`); continue; }
      switch (ptg) {
        case 0x12: stack.push(`+${stack.pop()}`); continue;
        case 0x13: stack.push(`-${stack.pop()}`); continue;
        case 0x14: stack.push(`${stack.pop()}%`); continue;
        case 0x15: stack.push(`(${stack.pop()})`); continue;
        case 0x16: stack.push(''); continue;
        case 0x17: {
          const cch = rgce[p], high = biff5 ? 0 : rgce[p + 1] & 1;
          p += biff5 ? 1 : 2;
          const s = high ? new TextDecoder('utf-16le').decode(rgce.subarray(p, p + cch * 2)) : latin1.decode(rgce.subarray(p, p + cch));
          p += high ? cch * 2 : cch;
          stack.push(`"${s.replace(/"/g, '""')}"`); continue;
        }
        case 0x19: {
          const grbit = rgce[p], w = dv.getUint16(p + 1, true);
          p += 3;
          if (grbit & 0x04) p += (w + 1) * 2; // tAttrChoose jump table
          if (grbit & 0x10) stack.push(`SUM(${stack.pop()})`);
          continue;
        }
        case 0x1c: stack.push(['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'][[0x00, 0x07, 0x0f, 0x17, 0x1d, 0x24, 0x2a].indexOf(rgce[p])] ?? '#ERR'); p += 1; continue;
        case 0x1d: stack.push(rgce[p] ? 'TRUE' : 'FALSE'); p += 1; continue;
        case 0x1e: stack.push(String(dv.getUint16(p, true))); p += 2; continue;
        case 0x1f: stack.push(String(dv.getFloat64(p, true))); p += 8; continue;
        default: break;
      }
      const base = ptg & 0x1f | 0x20; // classified tokens: reference/value/array variants share a base
      switch (ptg >= 0x20 ? base : -1) {
        case 0x20: p += 7; stack.push('{array}'); break;
        case 0x21: {
          const id = dv.getUint16(p, true); p += 2;
          const f = XLM_FUNCTIONS.get(id);
          const n = f?.[1] ?? 1;
          const args = stack.splice(Math.max(0, stack.length - n), n);
          stack.push(`${f?.[0] ?? `FUNC_${id}`}(${args.join(',')})`); break;
        }
        case 0x22: {
          // Bit 15 of the function number marks a macro command (its own numbering, kept at 0x8000+n in the table).
          const n = rgce[p] & 0x7f, tab = dv.getUint16(p + 1, true), id = tab & 0x7fff; p += 3;
          const args = stack.splice(Math.max(0, stack.length - n), n);
          const key = tab & 0x8000 ? 0x8000 | id : id;
          const name = key === 255 ? (args.shift() ?? 'USERFUNC') : XLM_FUNCTIONS.get(key)?.[0] ?? `${tab & 0x8000 ? 'COMMAND' : 'FUNC'}_${id}`;
          stack.push(`${name}(${args.join(',')})`); break;
        }
        case 0x23: { const i = biff5 ? dv.getUint16(p, true) : dv.getUint32(p, true); p += biff5 ? 14 : 4; stack.push(names[i - 1] ?? `NAME_${i}`); break; }
        case 0x24: { if (biff5) { stack.push(`R${(dv.getUint16(p, true) & 0x3fff) + 1}C${rgce[p + 2] + 1}`); p += 3; } else { stack.push(ref(dv.getUint16(p, true), dv.getUint16(p + 2, true))); p += 4; } break; }
        case 0x25: { if (biff5) { p += 6; stack.push('{area}'); } else { stack.push(`${ref(dv.getUint16(p, true), dv.getUint16(p + 4, true))}:${ref(dv.getUint16(p + 2, true), dv.getUint16(p + 6, true))}`); p += 8; } break; }
        case 0x26: case 0x27: p += 6; break;
        case 0x29: p += 2; break;
        case 0x2a: p += biff5 ? 3 : 4; stack.push('#REF!'); break;
        case 0x2b: p += biff5 ? 6 : 8; stack.push('#REF!'); break;
        case 0x2c: p += biff5 ? 3 : 4; stack.push('{relref}'); break;
        case 0x2d: p += biff5 ? 6 : 8; stack.push('{relarea}'); break;
        case 0x39: { const i = dv.getUint32(p + 2, true); p += biff5 ? 24 : 6; stack.push(names[i - 1] ?? `EXTNAME_${i}`); break; }
        case 0x3a: { if (biff5) { p += 17; stack.push('{ref3d}'); } else { const ixti = dv.getUint16(p, true); stack.push(`${sheets[ixti] ?? `Sheet${ixti}`}!${ref(dv.getUint16(p + 2, true), dv.getUint16(p + 4, true))}`); p += 6; } break; }
        case 0x3b: { if (biff5) { p += 20; stack.push('{area3d}'); } else { const ixti = dv.getUint16(p, true); stack.push(`${sheets[ixti] ?? `Sheet${ixti}`}!${ref(dv.getUint16(p + 2, true), dv.getUint16(p + 6, true))}:${ref(dv.getUint16(p + 4, true), dv.getUint16(p + 8, true))}`); p += 10; } break; }
        case 0x3c: p += biff5 ? 17 : 6; stack.push('#REF!'); break;
        case 0x3d: p += biff5 ? 20 : 10; stack.push('#REF!'); break;
        default: stack.push(`{token 0x${ptg.toString(16)}}`); return stack.join(' ');
      }
    }
  } catch { stack.push('{truncated}'); }
  return stack.join(' ');
}

/** Macro sheets, Auto_Open names and decoded formulas of an Excel 97–2003 (BIFF8) or Excel 5 (BIFF5) workbook stream. */
export function readXlsMacros(stream: Uint8Array): { sheets: XlmSheet[]; autoOpen: string[]; encrypted: boolean; vbaSheets: number } {
  const recs = biffRecords(stream);
  const biff5 = recs[0]?.type === 0x0809 && recs[0].data.length >= 2 && (recs[0].data[0] | (recs[0].data[1] << 8)) === 0x0500;
  const encrypted = recs.some((r) => r.type === 0x002f);
  const bounds: { name: string; state: XlmSheet['state']; type: number; pos: number }[] = [];
  const names: string[] = [];
  const autoOpen: string[] = [];
  for (const r of recs) {
    if (r.type === 0x0085) {
      const d = r.data, pos = d[0] | (d[1] << 8) | (d[2] << 16) | (d[3] << 24);
      const state = (['visible', 'hidden', 'very hidden'] as const)[d[4] & 3] ?? 'visible';
      const cch = d[6];
      const high = biff5 ? 0 : d[7] & 1;
      const start = biff5 ? 7 : 8;
      const name = high ? new TextDecoder('utf-16le').decode(d.subarray(start, start + cch * 2)) : latin1.decode(d.subarray(start, start + cch));
      bounds.push({ name, state, type: d[5], pos: pos >>> 0 });
    } else if (r.type === 0x0018) {
      const d = r.data, grbit = d[0] | (d[1] << 8), cch = d[3];
      const builtin = (grbit & 0x20) !== 0;
      const nameStart = biff5 ? 14 : 15;
      const high = biff5 ? 0 : d[14] & 1;
      const raw = high ? new TextDecoder('utf-16le').decode(d.subarray(nameStart, nameStart + cch * 2)) : latin1.decode(d.subarray(nameStart, nameStart + cch));
      const BUILTIN: Record<number, string> = { 0: 'Consolidate_Area', 1: 'Auto_Open', 2: 'Auto_Close', 3: 'Extract', 4: 'Database', 5: 'Criteria', 6: 'Print_Area', 7: 'Print_Titles', 8: 'Recorder', 9: 'Data_Form', 10: 'Auto_Activate', 11: 'Auto_Deactivate', 12: 'Sheet_Title', 13: '_FilterDatabase' };
      const name = builtin ? BUILTIN[raw.charCodeAt(0)] ?? raw : raw;
      names.push(name);
      if (/^auto_open/i.test(name)) autoOpen.push(name);
    }
  }
  const sheetNames = bounds.map((b) => b.name);
  const sheets: XlmSheet[] = [];
  const byPos = new Map(recs.map((r, i) => [r.offset, i]));
  for (const b of bounds.filter((x) => x.type === 1)) {
    const idx = byPos.get(b.pos);
    const formulas: { cell: string; formula: string }[] = [];
    if (idx !== undefined) {
      for (let i = idx + 1; i < recs.length && recs[i].type !== 0x000a; i++) {
        const r = recs[i];
        if (r.type === 0x0006 && r.data.length >= 22) {
          const row = r.data[0] | (r.data[1] << 8), col = r.data[2] | (r.data[3] << 8);
          const cce = r.data[20] | (r.data[21] << 8);
          formulas.push({ cell: cellName(row, col), formula: decodeFormula(r.data.subarray(22, 22 + cce), names, sheetNames, biff5) });
        }
      }
    }
    sheets.push({ name: b.name, state: b.state, formulas, source: biff5 ? 'BIFF5 workbook' : 'BIFF8 workbook' });
  }
  return { sheets, autoOpen, encrypted, vbaSheets: bounds.filter((b) => b.type === 6).length };
}

// ── PowerPoint 97–2003 ──────────────────────────────────────────────────────

/** VBA projects and embedded objects stored in "PowerPoint Document" ExOleObjStg records (often zlib-compressed). */
function pptObjects(stream: Uint8Array): { vba: VbaProject[]; embedded: EmbeddedObject[] } {
  const out: VbaProject[] = [];
  const embedded: EmbeddedObject[] = [];
  const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  for (let p = 0; p + 8 <= stream.length; p++) {
    if (dv.getUint16(p + 2, true) !== 0x1011) continue;
    const verInst = dv.getUint16(p, true), len = dv.getUint32(p + 4, true);
    if ((verInst & 0x0f) !== 0 || len < 8 || p + 8 + len > stream.length) continue;
    const body = stream.subarray(p + 8, p + 8 + len);
    let data: Uint8Array | null = null;
    if (verInst >> 4 === 1) { try { data = inflate(body.subarray(4)); } catch { data = null; } } else data = body;
    if (!data || !isCfb(data)) continue;
    try {
      const cfb = readCfb(data);
      const vba = findVbaProjects(cfb);
      if (vba.length) out.push(...vba.map((v) => ({ ...v, path: `PowerPoint Document @${p}${v.path ? `/${v.path}` : ''}` })));
      else embedded.push(embeddedFromCfb(cfb, `PowerPoint Document @${p}`));
    } catch { /* not a full compound file */ }
  }
  return { vba: out, embedded };
}

/** A DDE link in an .xlsb external link part: BIFF12 BrtSupBookSrc… (record 0x168) with type 1 = DDE, then service and topic. */
export function xlsbDdeLink(b: Uint8Array): string | null {
  let p = 0;
  const varint = (max: number) => { let v = 0; for (let i = 0; i < max; i++) { const x = b[p++]; v |= (x & 0x7f) << (7 * i); if (!(x & 0x80)) break; } return v; };
  while (p < b.length) {
    const type = varint(2), size = varint(4);
    const start = p;
    if (type === 0x168 && size >= 6) {
      const dv = new DataView(b.buffer, b.byteOffset + start, size);
      if (dv.getUint16(0, true) === 1) {
        let q = 2;
        const ws = () => { const n = dv.getUint32(q, true); q += 4; const s = new TextDecoder('utf-16le').decode(b.subarray(start + q, start + q + n * 2)); q += n * 2; return s; };
        try { const service = ws(), topic = ws(); return `${service} ${topic}`.trim(); } catch { return null; }
      }
    }
    p = start + size;
  }
  return null;
}

// ── Main ─────────────────────────────────────────────────────────────────────

function emptyReport(format: string, container: OfficeReport['container']): OfficeReport {
  return { format, container, encrypted: false, vba: [], macroFlags: [], xlm: [], autoOpen: [], dde: [], external: [], embedded: [], activeX: [], parts: [], findings: [], warnings: [] };
}

function embeddedFromCfb(cfb: Cfb, part: string): EmbeddedObject {
  const root = cfb.entries[0];
  const clsid = root ? clsidString(root.clsid) : '';
  const native = cfb.stream('\u0001Ole10Native');
  const obj: EmbeddedObject = { part, clsid: clsid || undefined };
  if (native) Object.assign(obj, parseOle10Native(native) ?? {}, { part });
  const comp = cfb.stream('\u0001CompObj');
  if (comp && !obj.className) {
    // CompObj: header, then user type, clipboard format, and the ProgID as length-prefixed strings.
    // eslint-disable-next-line no-control-regex -- binary data: control characters are expected
    const strs = latin1.decode(comp).split(/[\0-\x1f]+/).filter((s) => /^[\w .-]{3,}$/.test(s));
    obj.className = strs.find((s) => /\.\d|^Package$|^Equation/.test(s)) ?? strs[strs.length - 1];
  }
  if (clsid && EQUATION_CLSIDS.has(clsid)) obj.note = 'Microsoft Equation Editor 3.0 object';
  if (cfb.stream('\u0001Ole') && !native && !comp) obj.note = obj.note ?? 'Linked OLE object';
  return obj;
}

function oleLinkTarget(cfb: Cfb): string | undefined {
  const ole = cfb.stream('\u0001Ole');
  if (!ole || ole.length < 20) return undefined;
  const text = new TextDecoder('utf-16le').decode(ole).replace(/\0/g, '');
  // eslint-disable-next-line no-control-regex -- binary data: control characters are expected
  return /(https?:\/\/|\\\\|[a-z]:\\)[^\s\u0000-\u001f]+/i.exec(text)?.[0];
}

async function inspectOoxml(zip: JSZip, report: OfficeReport): Promise<void> {
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  report.parts = names;
  const text = async (n: string) => td.decode(await zip.file(n)!.async('uint8array'));
  // VBA
  for (const n of names.filter((x) => /vbaProject\.bin$/i.test(x) || /\/vbaProjectSignature/i.test(x) === false && /\.bin$/i.test(x) && /vba/i.test(x))) {
    try { for (const v of vbaFromBytes(await zip.file(n)!.async('uint8array'))) report.vba.push({ ...v, path: `${n}${v.path ? `/${v.path}` : ''}` }); }
    catch (e) { report.warnings.push(`${n}: ${(e as Error).message}`); }
  }
  // Excel 4 macro sheets in XML (.xlsm/.xltm), and only noted in binary (.xlsb)
  const wbXml = names.includes('xl/workbook.xml') ? await text('xl/workbook.xml') : '';
  const wbRels = names.includes('xl/_rels/workbook.xml.rels') ? await text('xl/_rels/workbook.xml.rels') : '';
  for (const n of names.filter((x) => /^xl\/macrosheets\/[^/]+\.(xml|bin)$/i.test(x))) {
    const relId = new RegExp(`Id="(rId\\d+)"[^>]*Target="(?:/xl/)?${n.replace(/^xl\//, '').replace(/\./g, '\\.')}"|Target="(?:/xl/)?${n.replace(/^xl\//, '').replace(/\./g, '\\.')}"[^>]*Id="(rId\\d+)"`).exec(wbRels);
    const rid = relId?.[1] ?? relId?.[2];
    const sheet = rid ? new RegExp(`<sheet\\b[^>]*r:id="${rid}"[^>]*/?>`).exec(wbXml)?.[0] ?? '' : '';
    const name = /name="([^"]*)"/.exec(sheet)?.[1] ?? n.split('/').pop()!;
    const st = /state="(\w+)"/.exec(sheet)?.[1];
    const state: XlmSheet['state'] = st === 'veryHidden' ? 'very hidden' : st === 'hidden' ? 'hidden' : 'visible';
    const formulas: { cell: string; formula: string }[] = [];
    if (n.endsWith('.xml')) {
      const xml = await text(n);
      for (const m of xml.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*>([\s\S]*?)<\/c>/g)) {
        const f = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(m[2])?.[1];
        if (f) formulas.push({ cell: m[1], formula: f.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'") });
      }
    } else report.warnings.push(`${n}: binary macro sheet (.xlsb); its formulas are not decoded.`);
    report.xlm.push({ name, state, formulas, source: n });
  }
  for (const m of wbXml.matchAll(/<definedName\b[^>]*name="(_xlnm\.)?(Auto_Open[^"]*|Auto_Activate[^"]*)"[^>]*>([^<]*)</gi)) report.autoOpen.push(`${m[2]} → ${m[3]}`);
  // DDE in Word fields and Excel links / formulas
  for (const n of names.filter((x) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/.test(x))) {
    const xml = await text(n);
    const instr = [...xml.matchAll(/<w:instrText[^>]*>([^<]*)<\/w:instrText>/g)].map((m) => m[1]).join('');
    const simple = [...xml.matchAll(/w:instr="([^"]*)"/g)].map((m) => m[1]);
    for (const field of [instr, ...simple]) {
      const m = /\b(DDEAUTO|DDE)\b[\s\S]{0,400}/i.exec(field);
      if (m) report.dde.push({ part: n, text: m[0].replace(/&quot;/g, '"').trim() });
    }
  }
  for (const n of names.filter((x) => /^xl\/externalLinks\/[^/]+\.xml$/.test(x))) {
    const xml = await text(n);
    for (const m of xml.matchAll(/<ddeLink\b[^>]*ddeService="([^"]*)"[^>]*ddeTopic="([^"]*)"/g)) report.dde.push({ part: n, text: `${m[1]}|${m[2]}` });
  }
  for (const n of names.filter((x) => /^xl\/worksheets\/[^/]+\.xml$/.test(x))) {
    const xml = await text(n);
    for (const m of xml.matchAll(/<f\b[^>]*>([^<]*\w+\|'[^<]*'![^<]*)<\/f>/g)) report.dde.push({ part: n, text: m[1].replace(/&apos;/g, "'").replace(/&quot;/g, '"') });
  }
  // External relationships
  for (const n of names.filter((x) => x.endsWith('.rels'))) {
    const xml = await text(n);
    for (const m of xml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
      if (!/TargetMode="External"/.test(m[1])) continue;
      const type = /Type="[^"]*\/([^"/]+)"/.exec(m[1])?.[1] ?? '?';
      const target = (/Target="([^"]*)"/.exec(m[1])?.[1] ?? '').replace(/&amp;/g, '&');
      report.external.push({ part: n, type, target });
    }
  }
  // Embedded objects and ActiveX
  for (const n of names.filter((x) => /^xl\/externalLinks\/[^/]+\.bin$/.test(x))) {
    const dde = xlsbDdeLink(await zip.file(n)!.async('uint8array'));
    if (dde) report.dde.push({ part: n, text: dde });
  }
  const candidates: string[] = [];
  for (const n of names) {
    if (/\/embeddings\//.test(n)) { candidates.push(n); continue; }
    if (/vbaProject|\.(xml|rels|png|jpe?g|gif|emf|wmf|svg|rdf)$|^mimetype$/i.test(n)) continue;
    const head = await zip.file(n)!.async('uint8array').then((b) => b.subarray(0, 8));
    if (isCfb(new Uint8Array([...head, ...new Uint8Array(504)]))) candidates.push(n);
  }
  for (const n of candidates) {
    const b = await zip.file(n)!.async('uint8array');
    if (isCfb(b)) {
      try {
        const cfb = readCfb(b);
        const obj = embeddedFromCfb(cfb, n);
        const link = oleLinkTarget(cfb);
        if (link) obj.sourcePath = obj.sourcePath ?? link;
        report.embedded.push(obj);
        for (const v of findVbaProjects(cfb)) report.vba.push({ ...v, path: `${n}/${v.path}` });
      } catch (e) { report.warnings.push(`${n}: ${(e as Error).message}`); }
    } else report.embedded.push({ part: n, fileName: n.split('/').pop(), size: b.length, note: 'Embedded file (not an OLE object)' });
  }
  for (const n of names.filter((x) => /\/activeX\/activeX\d+\.xml$/.test(x))) {
    const xml = await text(n);
    report.activeX.push(`${n}: ${/ax:classid="([^"]*)"/.exec(xml)?.[1] ?? '?'}`);
  }
}

function inspectOle(cfb: Cfb, report: OfficeReport): void {
  report.parts = cfb.streams();
  const streams = new Set(report.parts.map((s) => s.toLowerCase()));
  if (streams.has('encryptedsummary')) report.encrypted = true; // encrypted PowerPoint 97–2003
  if (streams.has('encryptedpackage') || streams.has('encryptioninfo')) {
    report.encrypted = true;
    report.format = 'Encrypted Office document (OOXML in an encrypted container)';
    return;
  }
  report.vba.push(...findVbaProjects(cfb));
  const word = cfb.stream('WordDocument');
  if (word && word.length > 12) {
    report.format = 'Word 97–2003 document';
    if ((word[11] & 0x01) !== 0) report.encrypted = true; // FibBase.fEncrypted (bit 8 of the flags at 0x0A)
    const doc = latin1.decode(word);
    // eslint-disable-next-line no-control-regex -- binary data: control characters are expected
    const m = /\x13\s*(DDEAUTO|DDE)\b[^\x14\x15]{0,400}/i.exec(doc);
    // eslint-disable-next-line no-control-regex -- binary data: control characters are expected
    if (m) report.dde.push({ part: 'WordDocument', text: m[0].replace(/[\x00-\x1f]/g, ' ').trim() });
  }
  const wb = cfb.stream('Workbook') ?? cfb.stream('Book');
  if (wb) {
    report.format = cfb.stream('Workbook') ? 'Excel 97–2003 workbook' : 'Excel 5 workbook';
    const x = readXlsMacros(wb);
    report.xlm.push(...x.sheets);
    report.autoOpen.push(...x.autoOpen);
    if (x.encrypted) report.encrypted = true;
  }
  const ppt = cfb.stream('PowerPoint Document');
  if (ppt) {
    report.format = 'PowerPoint 97–2003 presentation';
    const o = pptObjects(ppt);
    report.vba.push(...o.vba);
    report.embedded.push(...o.embedded);
  }
  // Embedded objects: storages such as ObjectPool/_123 (Word) or MBD… (Excel)
  for (const e of cfb.entries.filter((x) => x.type === 'storage' && /(^|\/)(ObjectPool\/_\d+|MBD[0-9A-F]{8})$/i.test(x.path))) {
    const sub: Cfb = { ...cfb, stream: (p: string) => cfb.stream(`${e.path}/${p}`) };
    const obj = embeddedFromCfb(sub, e.path);
    obj.clsid = clsidString(e.clsid) || obj.clsid;
    if (obj.clsid && EQUATION_CLSIDS.has(obj.clsid)) obj.note = 'Microsoft Equation Editor 3.0 object';
    const link = oleLinkTarget(sub);
    if (link) obj.sourcePath = obj.sourcePath ?? link;
    report.embedded.push(obj);
  }
  if (!report.format.includes('97') && !report.format.includes('Excel') && cfb.stream('\u0001Ole10Native')) report.embedded.push({ ...(parseOle10Native(cfb.stream('\u0001Ole10Native')!) ?? {}), part: '\u0001Ole10Native' });
}

/** RTF: embedded objects (\object … \objdata hex) and their OLE1 class names. */
function inspectRtf(text: string, report: OfficeReport): void {
  report.format = 'Rich Text Format document';
  for (const m of text.matchAll(/\\object\b([\s\S]{0,4000}?)\\objdata\b([\s\S]*?)(?=\}\s*\{?\\result|\}\}|$)/g)) {
    const cls = /\\objclass\s+([^}\\]+)/.exec(m[1])?.[1]?.trim();
    const hex = m[2].replace(/[^0-9a-fA-F]/g, '');
    const bytes = new Uint8Array(Math.floor(hex.length / 2));
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    // OLE1 ObjectHeader: version, format, ProgID (length-prefixed), then the native data.
    let progId = cls;
    if (bytes.length > 12) {
      const len = bytes[8] | (bytes[9] << 8) | (bytes[10] << 16);
      if (len > 0 && len < 128) progId = latin1.decode(bytes.subarray(12, 12 + len - 1)) || progId;
    }
    const obj: EmbeddedObject = { part: 'RTF \\object', className: progId, size: bytes.length };
    if (/^Equation\.3$/i.test(progId ?? '')) obj.note = 'Microsoft Equation Editor 3.0 object';
    if (/^Package$/i.test(progId ?? '')) {
      // Package native data follows the ProgID, topic and item strings plus a size field.
      const at = latin1.decode(bytes).indexOf('Package');
      const rest = bytes.subarray(at + 8);
      const nat = parseOle10Native(new Uint8Array([0, 0, 0, 0, ...rest.subarray(rest.findIndex((x, i) => i > 8 && x === 2 && rest[i + 1] === 0) ?? 0)]));
      if (nat) Object.assign(obj, { fileName: nat.fileName, sourcePath: nat.sourcePath, tempPath: nat.tempPath });
    }
    const cfbAt = latin1.decode(bytes).indexOf('\xd0\xcf\x11\xe0');
    if (cfbAt >= 0) { try { for (const v of findVbaProjects(readCfb(bytes.subarray(cfbAt)))) report.vba.push({ ...v, path: `RTF object/${v.path}` }); } catch { /* not a full CFB */ } }
    report.embedded.push(obj);
  }
  if (/\\objupdate\b/.test(text)) report.warnings.push('An object is set to update automatically when the document opens (\\objupdate).');
  for (const m of text.matchAll(/\{\\\*\\template\s+([^}]+)\}/g)) report.external.push({ part: 'RTF', type: 'template', target: m[1].trim() });
}

export async function inspectOffice(bytes: Uint8Array, fileName = ''): Promise<OfficeReport> {
  const head = latin1.decode(bytes.subarray(0, 8));
  let report: OfficeReport;
  if (head.startsWith('PK')) {
    report = emptyReport('Office Open XML document', 'ooxml');
    const zip = await JSZip.loadAsync(bytes);
    const ct = zip.file('[Content_Types].xml') ? td.decode(await zip.file('[Content_Types].xml')!.async('uint8array')) : '';
    const mimetype = zip.file('mimetype') ? td.decode(await zip.file('mimetype')!.async('uint8array')).trim() : '';
    report.format = mimetype.startsWith('application/vnd.oasis.opendocument') ? `OpenDocument ${mimetype.split('.').pop()}` : /word\//.test(Object.keys(zip.files).join(' ')) ? `Word document (${/macroEnabled/i.test(ct) ? 'macro-enabled' : 'no macros declared'})`
      : /xl\//.test(Object.keys(zip.files).join(' ')) ? `Excel workbook (${/macroEnabled|binary/i.test(ct) ? 'macro-enabled or binary' : 'no macros declared'})`
      : /ppt\//.test(Object.keys(zip.files).join(' ')) ? `PowerPoint presentation (${/macroEnabled/i.test(ct) ? 'macro-enabled' : 'no macros declared'})` : 'Office Open XML package';
    await inspectOoxml(zip, report);
  } else if (isCfb(bytes)) {
    report = emptyReport('OLE compound document', 'ole');
    inspectOle(readCfb(bytes), report);
  } else if (head.startsWith('{\\rt')) {
    report = emptyReport('Rich Text Format document', 'rtf');
    inspectRtf(latin1.decode(bytes), report);
  } else if (/<\?xml|<w:wordDocument|<pkg:package|<Workbook/i.test(latin1.decode(bytes.subarray(0, 2000)))) {
    report = emptyReport('Office XML document (2003 flat XML)', 'xml');
    const xml = td.decode(bytes);
    for (const m of xml.matchAll(/<w:instrText[^>]*>([^<]*)<\/w:instrText>|w:instr="([^"]*)"/g)) { const t = m[1] ?? m[2]; if (/\bDDE(AUTO)?\b/i.test(t)) report.dde.push({ part: fileName || 'document', text: t }); }
    for (const m of xml.matchAll(/ss:Formula="([^"]*\|[^"]*)"/g)) report.dde.push({ part: fileName || 'document', text: m[1].replace(/&apos;/g, "'").replace(/&quot;/g, '"') });
    for (const m of xml.matchAll(/<w:binData\b[^>]*w:name="([^"]*editdata\.mso)"[^>]*>([^<]+)</g)) report.warnings.push(`Contains ${m[1]} (an ActiveMime block that can hold macros).`);
  } else {
    report = emptyReport('Unknown', 'other');
    report.warnings.push('Not an Office document File Lens can read.');
  }
  for (const v of report.vba) report.warnings.push(...v.warnings.map((w) => `VBA ${v.path}: ${w}`));
  report.macroFlags = analyzeMacros(report.vba.flatMap((v) => v.modules));
  report.findings = officeFindings(report);
  return report;
}

export function officeFindings(r: OfficeReport): OfficeFinding[] {
  const f: OfficeFinding[] = [];
  const modules = r.vba.flatMap((v) => v.modules);
  const auto = r.macroFlags.filter((x) => x.kind === 'autoexec');
  const susp = r.macroFlags.filter((x) => x.kind === 'suspicious');
  if (r.encrypted) f.push({ severity: 'medium', title: 'Encrypted', detail: 'The document is password-protected. Its content (and any macros) cannot be read without the password; encryption is also used to slip past scanners.' });
  if (modules.length) {
    f.push({ severity: auto.length && susp.length ? 'high' : auto.length || susp.length ? 'medium' : 'low', title: `VBA macros: ${modules.length} module(s)`, detail: `${modules.map((m) => m.filename).join(', ')}.${auto.length ? ` Runs automatically through ${[...new Set(auto.map((a) => a.keyword))].slice(0, 6).join(', ')}.` : ' No auto-run entry point found.'}` });
    for (const s of susp) f.push({ severity: /Runs a program|Downloads|machine code|binary data/.test(s.description) ? 'high' : 'medium', title: `Macro: ${s.description}`, detail: `${s.keyword} — ${s.module} line ${s.line}: ${s.text}` });
    const obf = r.macroFlags.filter((x) => x.kind === 'obfuscation');
    if (obf.length) f.push({ severity: 'medium', title: 'Macro code is obfuscated', detail: [...new Set(obf.map((o) => o.description))].join('; ') });
    for (const i of r.macroFlags.filter((x) => x.kind === 'ioc')) f.push({ severity: 'info', title: `Macro mentions ${i.description.toLowerCase()}`, detail: `${i.keyword} — ${i.module} line ${i.line}` });
  }
  for (const s of r.xlm) {
    const risky = s.formulas.filter((x) => /\b(EXEC|CALL|REGISTER|URLDownloadToFile|RUN|FORMULA|SET\.VALUE|FOPEN|FWRITE|ON\.TIME|GET\.WORKSPACE|CHAR)\s*\(/i.test(x.formula));
    f.push({ severity: risky.length || r.autoOpen.length ? 'high' : 'medium', title: `Excel 4 (XLM) macro sheet "${s.name}"${s.state !== 'visible' ? ` (${s.state})` : ''}`, detail: `${s.formulas.length} formula(s)${risky.length ? `; calls ${[...new Set(risky.map((x) => /\b([A-Z.]+)\s*\(/.exec(x.formula)?.[1]))].join(', ')}` : ''}. Excel 4 macros run like VBA but are missed by many tools.` });
  }
  if (r.autoOpen.length) f.push({ severity: 'high', title: 'Runs a macro when opened (Auto_Open)', detail: r.autoOpen.join(', ') });
  for (const d of r.dde) f.push({ severity: 'high', title: 'DDE: can start a program when the document opens or updates', detail: `${d.part}: ${d.text.slice(0, 300)}` });
  for (const e of r.external) {
    const sev = /attachedTemplate|oleObject|frame|subDocument|template/i.test(e.type) ? 'high' : /hyperlink/i.test(e.type) ? 'info' : 'medium';
    f.push({ severity: sev, title: sev === 'high' ? `Loads content from outside when opened (${e.type})` : `External link (${e.type})`, detail: `${e.target} — ${e.part}` });
  }
  for (const o of r.embedded) {
    const risky = RISKY_EXT.test(o.fileName ?? '') || RISKY_EXT.test(o.sourcePath ?? '') || /^Link package/.test(o.note ?? '');
    const eq = o.note?.includes('Equation');
    f.push({ severity: risky || eq ? 'high' : 'low', title: eq ? 'Equation Editor object (CVE-2017-11882 and related exploits)' : `Embedded ${o.className ?? 'object'}${o.fileName ? `: ${o.fileName}` : ''}`, detail: [o.sourcePath && `original path ${o.sourcePath}`, o.tempPath && `temp path ${o.tempPath}`, o.size !== undefined && `${o.size} bytes`, o.note, o.part].filter(Boolean).join('; ') + (risky ? '. A program or script inside a document runs when someone opens it from the document.' : '') });
  }
  if (r.activeX.length) f.push({ severity: 'medium', title: `ActiveX controls (${r.activeX.length})`, detail: r.activeX.slice(0, 10).join('; ') });
  if (!f.length) f.push({ severity: 'info', title: 'Nothing that runs or reaches out was found', detail: 'No macros, Excel 4 macro sheets, DDE, external template or object links, or embedded objects.' });
  return f;
}
