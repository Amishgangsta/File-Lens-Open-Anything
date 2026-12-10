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
 * Android binary XML (AndroidManifest.xml inside an APK) to a simple element tree.
 * Written from the published chunk layout (ResChunk_header, ResStringPool, ResXMLTree_*).
 */
export type XmlElement = { name: string; attrs: Record<string, string>; children: XmlElement[]; line: number };

// Attribute names by resource id, for manifests whose attribute name strings were stripped.
const ATTR_IDS: Record<number, string> = {
  0x01010003: 'name', 0x01010010: 'exported', 0x0101000f: 'debuggable', 0x01010280: 'allowBackup',
  0x0101021b: 'versionCode', 0x0101021c: 'versionName', 0x0101020c: 'minSdkVersion', 0x01010270: 'targetSdkVersion',
  0x01010006: 'permission', 0x010104ec: 'usesCleartextTraffic', 0x01010527: 'networkSecurityConfig',
  0x01010002: 'icon', 0x01010001: 'label', 0x01010000: 'theme', 0x0101000e: 'enabled', 0x01010021: 'priority',
};

function readStringPool(b: Buffer, off: number): string[] {
  const count = b.readUInt32LE(off + 8), flags = b.readUInt32LE(off + 16), strStart = b.readUInt32LE(off + 20);
  const utf8 = (flags & 0x100) !== 0, hdr = b.readUInt16LE(off + 2), out: string[] = [];
  for (let i = 0; i < count; i++) {
    let p = off + strStart + b.readUInt32LE(off + hdr + i * 4);
    if (utf8) {
      const n = b[p++]; if (n & 0x80) p++;                 // character count (skipped)
      let len = b[p++]; if (len & 0x80) len = ((len & 0x7f) << 8) | b[p++];
      out.push(b.toString('utf8', p, p + len));
    } else {
      let len = b.readUInt16LE(p); p += 2;
      if (len & 0x8000) { len = ((len & 0x7fff) << 16) | b.readUInt16LE(p); p += 2; }
      out.push(b.toString('utf16le', p, p + len * 2));
    }
  }
  return out;
}

function value(type: number, data: number, raw: number, strings: string[]): string {
  if (raw !== 0xffffffff && strings[raw] !== undefined) return strings[raw];
  switch (type) {
    case 0x03: return strings[data] ?? '';
    case 0x01: return `@0x${(data >>> 0).toString(16).padStart(8, '0')}`;
    case 0x12: return data !== 0 ? 'true' : 'false';
    case 0x10: return String(data | 0);
    case 0x11: return `0x${(data >>> 0).toString(16)}`;
    default: return `(type ${type}) ${data >>> 0}`;
  }
}

export function parseAxml(b: Buffer): XmlElement {
  if (b.readUInt16LE(0) !== 0x0003) throw new Error('not Android binary XML');
  let strings: string[] = [], resIds: number[] = [];
  const root: XmlElement = { name: '#document', attrs: {}, children: [], line: 0 };
  const stack = [root];
  let off = b.readUInt16LE(2);
  while (off + 8 <= b.length) {
    const type = b.readUInt16LE(off), size = b.readUInt32LE(off + 4);
    if (size < 8) break;
    if (type === 0x0001) strings = readStringPool(b, off);
    else if (type === 0x0180) { resIds = []; for (let p = off + 8; p < off + size; p += 4) resIds.push(b.readUInt32LE(p)); }
    else if (type === 0x0102) {
      const line = b.readUInt32LE(off + 8), name = strings[b.readUInt32LE(off + 20)] ?? '?';
      const aStart = b.readUInt16LE(off + 24), aSize = b.readUInt16LE(off + 26), aCount = b.readUInt16LE(off + 28);
      const attrs: Record<string, string> = {};
      for (let i = 0; i < aCount; i++) {
        const a = off + 16 + aStart + i * aSize, ni = b.readUInt32LE(a + 4);
        const key = strings[ni] || ATTR_IDS[resIds[ni]] || `attr_0x${(resIds[ni] ?? ni).toString(16)}`;
        attrs[key] = value(b[a + 15], b.readUInt32LE(a + 16), b.readUInt32LE(a + 8), strings);
      }
      const el: XmlElement = { name, attrs, children: [], line };
      stack[stack.length - 1].children.push(el); stack.push(el);
    } else if (type === 0x0103) { if (stack.length > 1) stack.pop(); }
    off += size;
  }
  return root.children[0] ?? root;
}

export function* walk(el: XmlElement): Generator<XmlElement> { yield el; for (const c of el.children) yield* walk(c); }
