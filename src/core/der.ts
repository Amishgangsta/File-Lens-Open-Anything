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
 * Minimal DER (ASN.1) reader: enough to walk PKCS#7 / CMS signatures and X.509 certificates.
 */

export type Der = {
  tag: number;
  /** Offset of the tag byte in the original buffer. */
  start: number;
  /** Offset of the first content byte. */
  contentStart: number;
  /** Offset after the last content byte. */
  end: number;
  bytes: Uint8Array;
};

export function readDer(bytes: Uint8Array, offset = 0): Der {
  const tag = bytes[offset];
  let p = offset + 1;
  let len = bytes[p++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4) throw new Error('Unsupported DER length.');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + bytes[p++];
  }
  const end = p + len;
  if (end > bytes.length) throw new Error('DER element runs past the end of the data.');
  return { tag, start: offset, contentStart: p, end, bytes };
}

export function children(d: Der): Der[] {
  const out: Der[] = [];
  let p = d.contentStart;
  while (p < d.end) {
    const c = readDer(d.bytes, p);
    out.push(c);
    p = c.end;
  }
  return out;
}

export const content = (d: Der) => d.bytes.subarray(d.contentStart, d.end);
export const whole = (d: Der) => d.bytes.subarray(d.start, d.end);

export function oid(d: Der): string {
  const b = content(d);
  const parts = [Math.floor(b[0] / 40), b[0] % 40];
  let v = 0;
  for (let i = 1; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) { parts.push(v); v = 0; }
  }
  return parts.join('.');
}

export function bigHex(d: Der): string {
  return [...content(d)].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^00(?=.)/, '');
}

export function derTime(d: Der): Date | null {
  const s = new TextDecoder().decode(content(d));
  const m = d.tag === 0x17
    ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(s)
    : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(s);
  if (!m) return null;
  let year = Number(m[1]);
  if (d.tag === 0x17) year += year < 50 ? 2000 : 1900;
  return new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)));
}

const NAME_OIDS: Record<string, string> = {
  '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.5': 'serialNumber',
  '1.2.840.113549.1.9.1': 'E', '2.5.4.97': 'organizationIdentifier', '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC',
};

/** X.501 Name → "CN=…, O=…, C=…" plus a map of its parts. */
export function readName(d: Der): { text: string; parts: Record<string, string> } {
  const parts: Record<string, string> = {};
  const list: string[] = [];
  for (const rdn of children(d)) {
    for (const atv of children(rdn)) {
      const [typ, val] = children(atv);
      const key = NAME_OIDS[oid(typ)] ?? oid(typ);
      const raw = content(val);
      const value = val.tag === 0x1e
        ? String.fromCharCode(...Array.from({ length: raw.length / 2 }, (_, i) => (raw[i * 2] << 8) | raw[i * 2 + 1]))
        : new TextDecoder().decode(raw);
      parts[key] = parts[key] ? `${parts[key]}, ${value}` : value;
      list.push(`${key}=${value}`);
    }
  }
  return { text: list.join(', '), parts };
}
