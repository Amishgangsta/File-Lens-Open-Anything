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
import type { ApkCertificateDetail, ApkFileEntry } from '../types/apkTypes';

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join(':')
    .toUpperCase();
}

function classifyCertificateFile(path: string): ApkCertificateDetail['fileType'] {
  const lower = path.toLowerCase();
  if (lower.endsWith('.rsa')) return 'rsa-signature-block';
  if (lower.endsWith('.dsa')) return 'dsa-signature-block';
  if (lower.endsWith('.ec')) return 'ec-signature-block';
  if (lower.endsWith('.sf')) return 'signature-file';
  if (lower.endsWith('.mf')) return 'manifest';
  return 'metadata';
}

// ── ASN.1 DER helpers ──────────────────────────────────────────────────────

function derLen(bytes: Uint8Array, off: number): { len: number; next: number } | null {
  if (off >= bytes.length) return null;
  const b = bytes[off];
  if (b < 0x80) return { len: b, next: off + 1 };
  if (b === 0x81 && off + 1 < bytes.length) return { len: bytes[off + 1], next: off + 2 };
  if (b === 0x82 && off + 2 < bytes.length) return { len: (bytes[off + 1] << 8) | bytes[off + 2], next: off + 3 };
  if (b === 0x83 && off + 3 < bytes.length) return { len: (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3], next: off + 4 };
  return null;
}

function readDerString(bytes: Uint8Array, off: number): string | null {
  // Reads PrintableString, UTF8String, IA5String, T61String, BMPString at offset
  const tag = bytes[off];
  const STRING_TAGS = new Set([0x0c, 0x13, 0x14, 0x16, 0x1a, 0x1e]);
  if (!STRING_TAGS.has(tag)) return null;
  const r = derLen(bytes, off + 1);
  if (!r || r.next + r.len > bytes.length) return null;
  const slice = bytes.slice(r.next, r.next + r.len);
  if (tag === 0x1e) {
    // BMPString: 2-byte chars, big-endian
    let s = '';
    for (let i = 0; i < slice.length - 1; i += 2) s += String.fromCharCode((slice[i] << 8) | slice[i + 1]);
    return s;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(slice);
}

function readAsnTime(bytes: Uint8Array, off: number): string | null {
  const tag = bytes[off];
  if (tag !== 0x17 && tag !== 0x18) return null;
  const r = derLen(bytes, off + 1);
  if (!r || r.next + r.len > bytes.length) return null;
  const s = String.fromCharCode(...bytes.slice(r.next, r.next + r.len));
  if (tag === 0x17 && s.length >= 12) {
    const yr = parseInt(s.slice(0, 2));
    const full = yr >= 50 ? 1900 + yr : 2000 + yr;
    return `${full}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
  }
  if (tag === 0x18 && s.length >= 8) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return s;
}

// Find all occurrences of an OID (tag 0x06 + len + bytes) and return offset after each match
function findOidOffsets(bytes: Uint8Array, oid: number[]): number[] {
  const results: number[] = [];
  for (let i = 0; i < bytes.length - oid.length - 2; i++) {
    if (bytes[i] === 0x06 && bytes[i + 1] === oid.length) {
      let ok = true;
      for (let j = 0; j < oid.length; j++) if (bytes[i + 2 + j] !== oid[j]) { ok = false; break; }
      if (ok) results.push(i + 2 + oid.length); // offset of next TLV
    }
  }
  return results;
}

const OID_CN  = [0x55, 0x04, 0x03];
const OID_O   = [0x55, 0x04, 0x0a];
const OID_OU  = [0x55, 0x04, 0x0b];
// Signature algorithm OIDs → human-readable label
const SIG_OIDS: Array<{ oid: number[]; label: string }> = [
  { oid: [0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x05], label: 'SHA1withRSA ⚠️' },
  { oid: [0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x0b], label: 'SHA256withRSA' },
  { oid: [0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x0c], label: 'SHA384withRSA' },
  { oid: [0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x0d], label: 'SHA512withRSA' },
  { oid: [0x2a,0x86,0x48,0xce,0x3d,0x04,0x03,0x02],       label: 'SHA256withECDSA' },
  { oid: [0x2a,0x86,0x48,0xce,0x3d,0x04,0x03,0x03],       label: 'SHA384withECDSA' },
  { oid: [0x2a,0x86,0x48,0xce,0x3d,0x04,0x03,0x04],       label: 'SHA512withECDSA' },
  { oid: [0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x01], label: 'RSA' },
];

// Known debug/test cert fingerprints (SHA-256, colon-separated uppercase hex)
const KNOWN_DEBUG_CERTS = new Set([
  // Android SDK default debug keystore
  'C8:F0:78:6A:73:A3:F4:58:68:62:B3:E1:74:59:A9:16:63:3F:65:EE:E9:4B:89:4A:54:C0:CC:C1:96:B3:8E:A3',
]);

function parseSignatureBlock(bytes: Uint8Array): { signerName?: string; validFrom?: string; validTo?: string; signatureAlgorithm?: string } {
  try {
    // Subject CN: take the LAST occurrence (issuer comes first, subject comes second in TBSCertificate)
    const cnOffsets = findOidOffsets(bytes, OID_CN);
    const oOffsets = findOidOffsets(bytes, OID_O);
    const ouOffsets = findOidOffsets(bytes, OID_OU);

    const lastCn = cnOffsets.length > 0 ? readDerString(bytes, cnOffsets[cnOffsets.length - 1]) : null;
    const lastO  = oOffsets.length > 0  ? readDerString(bytes, oOffsets[oOffsets.length - 1])  : null;
    const lastOu = ouOffsets.length > 0 ? readDerString(bytes, ouOffsets[ouOffsets.length - 1]) : null;

    const parts = [lastCn && `CN=${lastCn}`, lastO && `O=${lastO}`, lastOu && `OU=${lastOu}`].filter(Boolean);
    const signerName = parts.length > 0 ? parts.join(', ') : undefined;

    // Validity: find two consecutive time tags
    let validFrom: string | undefined;
    let validTo: string | undefined;
    for (let i = 0; i < bytes.length - 4; i++) {
      if ((bytes[i] === 0x17 || bytes[i] === 0x18) && !validFrom) {
        validFrom = readAsnTime(bytes, i) ?? undefined;
      } else if ((bytes[i] === 0x17 || bytes[i] === 0x18) && validFrom && !validTo) {
        validTo = readAsnTime(bytes, i) ?? undefined;
        break;
      }
    }

    // Signature algorithm: find first known OID
    let signatureAlgorithm: string | undefined;
    for (const { oid, label } of SIG_OIDS) {
      const hits = findOidOffsets(bytes, oid);
      if (hits.length > 0) { signatureAlgorithm = label; break; }
    }

    return { signerName, validFrom, validTo, signatureAlgorithm };
  } catch {
    return {};
  }
}

export async function buildCertificateDetail(
  entry: ApkFileEntry,
  readBytes: () => Promise<Uint8Array>
): Promise<ApkCertificateDetail> {
  const bytes = await readBytes();
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const sha1 = await crypto.subtle.digest('SHA-1', buffer);
  const sha256 = await crypto.subtle.digest('SHA-256', buffer);
  const fileType = classifyCertificateFile(entry.path);
  const isSignatureBlock = fileType.endsWith('signature-block');

  const sha256Hex = bytesToHex(sha256);
  const parsed = isSignatureBlock ? parseSignatureBlock(bytes) : {};
  const isDebugCert = parsed.signerName?.toLowerCase().includes('android debug') ||
    (sha256Hex !== undefined && KNOWN_DEBUG_CERTS.has(sha256Hex));

  return {
    path: entry.path,
    size: entry.size,
    fileType,
    sha1: bytesToHex(sha1),
    sha256: sha256Hex,
    signerName: parsed.signerName,
    validFrom: parsed.validFrom,
    validTo: parsed.validTo,
    signatureAlgorithm: parsed.signatureAlgorithm,
    chainInfo: isSignatureBlock
      ? (parsed.signerName ? `Signer parsed from PKCS#7 block.${isDebugCert ? ' ⚠️ Debug/test certificate.' : ''}` : 'PKCS#7 block — signer name could not be extracted.')
      : 'Metadata file. Not a certificate chain container.',
    warning: isDebugCert
      ? 'Debug or test certificate detected — this APK should not be distributed publicly.'
      : (parsed.signatureAlgorithm?.includes('SHA1') ? 'SHA1withRSA is deprecated and considered weak. Use SHA256withRSA or ECDSA.' : undefined),
  };
}
