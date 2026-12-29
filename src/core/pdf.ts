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
 * PDF inspection for risky content: JavaScript, actions that run when the file opens, launch
 * actions, embedded files, forms that send data, links, encryption and hidden object
 * streams. Compressed streams (FlateDecode) are opened so objects packed inside object
 * streams are seen too.
 */

export type PdfFinding = { id: string; severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string; locations: string[] };
export type PdfReport = {
  version: string;
  pages: number;
  objects: number;
  streams: number;
  objectStreams: number;
  encrypted: boolean;
  javascript: Array<{ object: string; code: string }>;
  openAction: string[];
  launch: string[];
  embeddedFiles: string[];
  uris: string[];
  submitTargets: string[];
  keys: Record<string, number>;
  producer?: string;
  creator?: string;
  findings: PdfFinding[];
  warnings: string[];
};

import { MB, room, streamWithin, type Room } from './inflate';

const KEYS = ['/JS', '/JavaScript', '/OpenAction', '/AA', '/Launch', '/EmbeddedFile', '/RichMedia', '/XFA', '/AcroForm', '/SubmitForm', '/ImportData', '/GoToR', '/GoToE', '/URI', '/ObjStm', '/Encrypt'];

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

/** Inflates a zlib (FlateDecode) stream; returns null if it is not valid zlib. */
async function inflate(data: Uint8Array, all: Room): Promise<Uint8Array | null> {
  try {
    return await Promise.race([streamWithin(data, 'deflate', all, { most: 20 * MB }), new Promise<Uint8Array>((_, no) => setTimeout(() => no(new Error('timeout')), 5000))]);
  } catch { return null; }
}

/** PDF name with #xx escapes undone (attackers write /J#61vaScript to hide keywords). */
function normaliseNames(s: string): string {
  return s.replace(/\/([A-Za-z0-9#]+)/g, (m) => (m.includes('#') ? m.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : m));
}

/** A PDF literal string (…) with escapes, or a hex string <…>. */
function pdfString(s: string): string {
  const t = s.trim();
  if (t.startsWith('<') && !t.startsWith('<<')) {
    const hex = t.slice(1, t.indexOf('>')).replace(/\s+/g, '');
    let out = '';
    for (let i = 0; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    return out.startsWith('þÿ') ? decodeUtf16be(out.slice(2)) : out;
  }
  if (!t.startsWith('(')) return t;
  let out = '', depth = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\\') {
      const n = t[++i];
      const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
      if (n in map) out += map[n];
      else if (/[0-7]/.test(n)) { const oct = /^[0-7]{1,3}/.exec(t.slice(i))![0]; out += String.fromCharCode(parseInt(oct, 8)); i += oct.length - 1; }
      continue;
    }
    if (c === '(') { depth++; if (depth === 1) continue; }
    if (c === ')') { depth--; if (depth === 0) break; }
    out += c;
  }
  return out.startsWith('þÿ') ? decodeUtf16be(out.slice(2)) : out;
}

function decodeUtf16be(s: string): string {
  let o = '';
  for (let i = 0; i + 1 < s.length; i += 2) o += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
  return o;
}

/** The value after a key in a dictionary: a string, a reference, a name or a nested dictionary start. */
function valueAfter(text: string, at: number): string {
  const rest = text.slice(at).replace(/^\s+/, '');
  if (rest.startsWith('(')) { let depth = 0; for (let i = 0; i < rest.length; i++) { if (rest[i] === '\\') { i++; continue; } if (rest[i] === '(') depth++; if (rest[i] === ')' && --depth === 0) return rest.slice(0, i + 1); } return rest.slice(0, 2000); }
  if (rest.startsWith('<') && !rest.startsWith('<<')) return rest.slice(0, rest.indexOf('>') + 1);
  if (rest.startsWith('<<')) {
    let depth = 0;
    for (let i = 0; i < rest.length - 1; i++) {
      if (rest[i] === '<' && rest[i + 1] === '<') { depth++; i++; } else if (rest[i] === '>' && rest[i + 1] === '>') { depth--; i++; if (depth === 0) return rest.slice(0, i + 1).replace(/\s+/g, ' '); }
    }
    return rest.slice(0, 300);
  }
  const ref = /^(\d+)\s+(\d+)\s+R/.exec(rest);
  if (ref) return ref[0];
  return /^[^\s/>\]]*(\/[^\s/>\]]+)?/.exec(rest)?.[0] ?? '';
}

export async function inspectPdf(file: Uint8Array): Promise<PdfReport> {
  const warnings: string[] = [];
  const raw = latin1(file);
  if (!raw.startsWith('%PDF-')) {
    const at = raw.indexOf('%PDF-');
    if (at < 0 || at > 1024) throw new Error('Not a PDF file.');
    warnings.push(`The PDF header starts at byte ${at}, not at the start (data before it is ignored by readers).`);
  }
  const version = /%PDF-(\d\.\d)/.exec(raw)?.[1] ?? '?';
  // Objects: "n g obj … endobj". Streams are inflated so their text can be searched as well.
  const objects = new Map<string, string>();
  const objRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)\bendobj/g;
  let streams = 0, objectStreams = 0; const all = room(512 * MB);
  for (let m = objRe.exec(raw); m; m = objRe.exec(raw)) {
    const id = `${m[1]} ${m[2]}`;
    let body = m[3];
    const s = /stream\r?\n([\s\S]*?)\r?\n?endstream/.exec(body);
    if (s) {
      streams++;
      const dict = body.slice(0, s.index);
      if (/\/FlateDecode/.test(dict) && !/\/DecodeParms[\s\S]*\/Predictor\s+1[0-5]/.test(dict)) {
        const start = m.index + m[0].indexOf(s[1]);
        const inflated = await inflate(file.subarray(start, start + s[1].length), all);
        if (inflated) {
          const text = latin1(inflated);
          if (/\/Type\s*\/ObjStm/.test(dict)) {
            objectStreams++;
            // An object stream: "objnum offset …" pairs, then the objects themselves.
            const first = Number(/\/First\s+(\d+)/.exec(dict)?.[1] ?? 0);
            const header = text.slice(0, first).trim().split(/\s+/).map(Number);
            for (let i = 0; i + 1 < header.length; i += 2) {
              const from = first + header[i + 1], to = i + 3 < header.length ? first + header[i + 3] : text.length;
              objects.set(`${header[i]} 0 (in object stream ${id})`, normaliseNames(text.slice(from, to)));
            }
            body = dict; // its objects are listed on their own
          } else body = dict + ' stream(' + text.slice(0, 200000) + ')';
        }
      }
    }
    objects.set(id, normaliseNames(body));
    if (objects.size > 200000) { warnings.push('Stopped after 200,000 objects.'); break; }
  }

  const keys: Record<string, number> = {};
  const javascript: PdfReport['javascript'] = [], openAction: string[] = [], launch: string[] = [], embedded: string[] = [], uris: string[] = [], submits: string[] = [];
  const resolve = (ref: string) => { const r = /^(\d+)\s+(\d+)\s+R$/.exec(ref); return r ? objects.get(`${r[1]} ${r[2]}`) ?? [...objects.entries()].find(([k]) => k.startsWith(`${r[1]} 0 (`))?.[1] : undefined; };
  const jsText = (v: string) => {
    if (/^\d+\s+\d+\s+R$/.test(v)) { const o = resolve(v) ?? ''; const st = /stream\(([\s\S]*)\)$/.exec(o); return st ? st[1] : pdfString(/\(([\s\S]*)\)/.exec(o)?.[0] ?? o); }
    return pdfString(v);
  };
  for (const [id, body] of objects) {
    for (const k of KEYS) { const n = body.split(new RegExp(`${k.replace('/', '\\/')}(?![A-Za-z])`)).length - 1; if (n) keys[k] = (keys[k] ?? 0) + n; }
    for (const m of body.matchAll(/\/JS(?![A-Za-z])/g)) { const code = jsText(valueAfter(body, m.index! + 3)); javascript.push({ object: id, code: code.slice(0, 20000) }); }
    if (/\/OpenAction/.test(body)) openAction.push(`${id}: ${valueAfter(body, body.indexOf('/OpenAction') + 11).slice(0, 120)}`);
    if (/\/S\s*\/Launch/.test(body)) launch.push(`${id}: ${(/\/F\s*(\([^)]*\)|<<[^>]*>>|\d+ \d+ R)/.exec(body)?.[1] ?? '').slice(0, 200)}${/\/Win\s*<<([\s\S]*?)>>/.exec(body)?.[1]?.replace(/\s+/g, ' ').slice(0, 200) ?? ''}`);
    if (/\/Type\s*\/Filespec/.test(body) && /\/EF/.test(body)) embedded.push(pdfString(valueAfter(body, (body.search(/\/UF\b/) >= 0 ? body.search(/\/UF\b/) + 3 : body.search(/\/F\b/) + 2))) || id);
    for (const m of body.matchAll(/\/URI\s*(\([^)]*\)|<[0-9a-fA-F\s]+>)/g)) uris.push(pdfString(m[1]));
    if (/\/S\s*\/SubmitForm/.test(body)) submits.push(pdfString(valueAfter(body, body.search(/\/F\b/) + 2)) || id);
  }
  const pages = [...objects.values()].filter((b) => /\/Type\s*\/Page(?!s)/.test(b)).length;
  const info = /\/Producer\s*(\([^)]*\)|<[^>]*>)/.exec(raw);
  const creator = /\/Creator\s*(\([^)]*\)|<[^>]*>)/.exec(raw);

  const findings: PdfFinding[] = [];
  const encrypted = /\/Encrypt\b/.test(raw);
  if (javascript.length) findings.push({ id: 'pdf-js', severity: openAction.length || keys['/AA'] ? 'high' : 'medium', title: `Contains JavaScript (${javascript.length})${openAction.length || keys['/AA'] ? ' that can run automatically' : ''}`, detail: 'PDF JavaScript runs inside the reader. Normal documents rarely need it; malicious ones use it to exploit readers or redirect people.', locations: javascript.map((j) => `${j.object}: ${j.code.replace(/\s+/g, ' ').slice(0, 120)}`) });
  if (launch.length) findings.push({ id: 'pdf-launch', severity: 'high', title: 'Launch action (can start a program)', detail: 'A /Launch action asks the reader to run a program or open a file on the computer.', locations: launch });
  const risky = embedded.filter((n) => /\.(exe|dll|scr|js|jse|vbs|vbe|wsf|hta|bat|cmd|ps1|lnk|jar|msi|iso|docm|xlsm)$/i.test(n));
  if (embedded.length) findings.push({ id: 'pdf-embedded', severity: risky.length ? 'high' : 'low', title: `Embedded files (${embedded.length})${risky.length ? `, including ${risky.length} program or script` : ''}`, detail: 'Files are attached inside the PDF. Attached programs and scripts are a common way to deliver malware.', locations: embedded });
  if (openAction.length || keys['/AA']) findings.push({ id: 'pdf-auto', severity: javascript.length || launch.length ? 'medium' : 'info', title: 'Does something when opened (OpenAction / additional actions)', detail: 'The document triggers an action when it is opened or when pages or fields are used. Often harmless (jump to a page), sometimes JavaScript.', locations: openAction.slice(0, 5) });
  if (submits.length) findings.push({ id: 'pdf-submit', severity: 'medium', title: 'Form sends data somewhere', detail: 'A SubmitForm action sends what is typed into the form to an address.', locations: submits });
  if (keys['/XFA']) findings.push({ id: 'pdf-xfa', severity: 'low', title: 'XFA form', detail: 'XML forms can carry scripts and are a frequent source of reader bugs.', locations: [] });
  if (keys['/RichMedia']) findings.push({ id: 'pdf-richmedia', severity: 'low', title: 'Rich media (Flash or video)', detail: 'Embedded rich media has been used to exploit readers.', locations: [] });
  if (encrypted) findings.push({ id: 'pdf-encrypted', severity: 'info', title: 'Encrypted', detail: 'The PDF is encrypted; strings and streams may not be readable without the password, so some content was not checked.', locations: [] });
  if (uris.length) findings.push({ id: 'pdf-uris', severity: 'info', title: `Links (${new Set(uris).size})`, detail: 'Web addresses the document links to.', locations: [...new Set(uris)].slice(0, 20) });
  if (/#[0-9a-fA-F]{2}/.test(raw.match(/\/[A-Za-z]*#[0-9a-fA-F]{2}[A-Za-z#0-9]*/)?.[0] ?? '')) findings.push({ id: 'pdf-obfuscated-names', severity: 'medium', title: 'Hidden keywords (names written with #xx escapes)', detail: 'Writing names like /J#61vaScript hides them from simple scanners; normal PDF tools do not do this.', locations: [raw.match(/\/[A-Za-z]*#[0-9a-fA-F]{2}[A-Za-z#0-9]*/)![0]] });
  return {
    version, pages, objects: objects.size, streams, objectStreams, encrypted, javascript, openAction, launch, embeddedFiles: embedded, uris: [...new Set(uris)], submitTargets: submits, keys,
    producer: info ? pdfString(info[1]) : undefined, creator: creator ? pdfString(creator[1]) : undefined, findings, warnings,
  };
}
