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
 * Windows Authenticode signatures (the digital signature on .exe/.dll files).
 *
 * Checks done:
 *  1. File unchanged: the program's Authenticode hash, recomputed here, equals the hash
 *     inside the signature.
 *  2. Signature valid: the signer's certificate key verifies the signature over the signed
 *     attributes, and those attributes carry the hash of the signed content.
 * Not done: building the certificate chain up to a trusted root, and revocation. The
 * report says so; a valid signature from an untrusted certificate proves little.
 *
 * Uses Web Crypto, which exists in browsers, Electron and Node.
 */
import { bigHex, children, content, derTime, oid, readDer, readName, whole, type Der } from './der';

export type CertInfo = {
  subject: string;
  subjectParts: Record<string, string>;
  issuer: string;
  serial: string;
  notBefore?: string;
  notAfter?: string;
  sha256: string;
  selfSigned: boolean;
  keyAlgorithm: string;
};

export type SignatureReport = {
  present: boolean;
  /** WIN_CERTIFICATE type and revision. */
  format?: string;
  digestAlgorithm?: string;
  signedHash?: string;
  computedHash?: string;
  /** The file is byte-for-byte what was signed (outside the signature itself). */
  fileHashMatches: boolean | null;
  /** The signer's key verifies the signature. */
  signatureValid: boolean | null;
  signer?: CertInfo;
  certificates: CertInfo[];
  timestamp?: { time?: string; authority?: string; kind: 'RFC 3161' | 'Authenticode countersignature' };
  /** Extra signatures nested inside the first one (dual signing). */
  nestedSignatures: number;
  chainVerified: false;
  problems: string[];
};

const DIGESTS: Record<string, string> = {
  '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512', '1.2.840.113549.2.5': 'MD5',
};
const KEY_ALGS: Record<string, string> = { '1.2.840.113549.1.1.1': 'RSA', '1.2.840.10045.2.1': 'ECDSA' };
const CURVES: Record<string, string> = { '1.2.840.10045.3.1.7': 'P-256', '1.3.132.0.34': 'P-384', '1.3.132.0.35': 'P-521' };

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const copy = (b: Uint8Array) => b.slice(); // detached ArrayBuffer for Web Crypto

async function digest(alg: string, data: Uint8Array): Promise<string> {
  return hex(await crypto.subtle.digest(alg, copy(data)));
}

type ParsedCert = { info: CertInfo; issuerDer: Uint8Array; serialHex: string; spki: Der };

async function parseCert(d: Der): Promise<ParsedCert> {
  const [tbs] = children(d);
  const t = children(tbs);
  let i = 0;
  if (t[0].tag === 0xa0) i++; // [0] version
  const serial = t[i++];
  i++; // signature algorithm
  const issuer = t[i++];
  const validity = t[i++];
  const subject = t[i++];
  const spki = t[i++];
  const [nb, na] = children(validity);
  const subj = readName(subject);
  const iss = readName(issuer);
  const keyAlg = oid(children(children(spki)[0])[0]);
  return {
    info: {
      subject: subj.text, subjectParts: subj.parts, issuer: iss.text, serial: bigHex(serial),
      notBefore: derTime(nb)?.toISOString(), notAfter: derTime(na)?.toISOString(),
      sha256: await digest('SHA-256', whole(d)), selfSigned: subj.text === iss.text, keyAlgorithm: KEY_ALGS[keyAlg] ?? keyAlg,
    },
    issuerDer: whole(issuer).slice(),
    serialHex: bigHex(serial),
    spki,
  };
}

/** ECDSA signatures are DER SEQUENCE{r,s}; Web Crypto wants raw r||s. */
function ecdsaRaw(sig: Uint8Array, size: number): Uint8Array {
  const [r, s] = children(readDer(sig));
  const fix = (b: Uint8Array) => { let x = b; while (x.length > size && x[0] === 0) x = x.subarray(1); const out = new Uint8Array(size); out.set(x, size - x.length); return out; };
  const out = new Uint8Array(size * 2);
  out.set(fix(content(r)), 0);
  out.set(fix(content(s)), size);
  return out;
}

async function verifyWithCert(cert: ParsedCert, alg: string, data: Uint8Array, sig: Uint8Array): Promise<boolean> {
  const spkiBytes = copy(whole(cert.spki));
  if (cert.info.keyAlgorithm === 'RSA') {
    const key = await crypto.subtle.importKey('spki', spkiBytes, { name: 'RSASSA-PKCS1-v1_5', hash: alg }, false, ['verify']);
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, copy(sig), copy(data));
  }
  if (cert.info.keyAlgorithm === 'ECDSA') {
    const curveOid = oid(children(children(cert.spki)[0])[1]);
    const curve = CURVES[curveOid];
    if (!curve) throw new Error(`Unsupported curve ${curveOid}`);
    const size = curve === 'P-256' ? 32 : curve === 'P-384' ? 48 : 66;
    const key = await crypto.subtle.importKey('spki', spkiBytes, { name: 'ECDSA', namedCurve: curve }, false, ['verify']);
    return crypto.subtle.verify({ name: 'ECDSA', hash: alg }, key, copy(ecdsaRaw(sig, size)), copy(data));
  }
  throw new Error(`Unsupported key type ${cert.info.keyAlgorithm}`);
}

/** The bytes Authenticode hashes: the whole file except the checksum, the certificate-table entry and the certificate table. */
export function authenticodeHashInput(file: Uint8Array, checksumOffset: number, certDirEntryOffset: number, certTable: { offset: number; size: number }): Uint8Array {
  const ranges: Array<[number, number]> = [];
  const end = certTable.size > 0 ? certTable.offset : file.length;
  ranges.push([0, checksumOffset], [checksumOffset + 4, certDirEntryOffset], [certDirEntryOffset + 8, end]);
  if (certTable.size > 0 && certTable.offset + certTable.size < file.length) ranges.push([certTable.offset + certTable.size, file.length]);
  const total = ranges.reduce((n, [a, b]) => n + Math.max(0, b - a), 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const [a, b] of ranges) { if (b > a) { out.set(file.subarray(a, b), p); p += b - a; } }
  return out;
}

function findAttr(attrs: Der | undefined, wanted: string): Der | undefined {
  if (!attrs) return undefined;
  for (const a of children(attrs)) {
    const [t, vals] = children(a);
    if (oid(t) === wanted) return children(vals)[0];
  }
  return undefined;
}

async function parseTimestamp(unsigned: Der | undefined): Promise<SignatureReport['timestamp']> {
  if (!unsigned) return undefined;
  try {
    const rfc = findAttr(unsigned, '1.3.6.1.4.1.311.3.3.1');
    if (rfc) {
      const sd = children(children(rfc)[1])[0];
      const parts = children(sd);
      const encap = parts[2];
      const tstInfo = readDer(content(children(children(encap)[1])[0]));
      const genTime = children(tstInfo).find((c) => c.tag === 0x18);
      const certs = parts.find((c) => c.tag === 0xa0);
      const first = certs ? children(certs)[0] : undefined;
      return { kind: 'RFC 3161', time: genTime ? derTime(genTime)?.toISOString() : undefined, authority: first ? (await parseCert(first)).info.subjectParts.CN : undefined };
    }
    const cs = findAttr(unsigned, '1.2.840.113549.1.9.6');
    if (cs) {
      const signed = children(cs).find((c) => c.tag === 0xa0);
      const time = findAttr(signed, '1.2.840.113549.1.9.5');
      return { kind: 'Authenticode countersignature', time: time ? derTime(time)?.toISOString() : undefined };
    }
  } catch { /* unreadable timestamp */ }
  return undefined;
}

export async function verifyAuthenticode(
  file: Uint8Array,
  pe: { checksumOffset: number; certDirEntryOffset: number; certTable: { offset: number; size: number } },
): Promise<SignatureReport> {
  const empty: SignatureReport = { present: false, fileHashMatches: null, signatureValid: null, certificates: [], nestedSignatures: 0, chainVerified: false, problems: [] };
  const { offset, size } = pe.certTable;
  if (!size) return empty;
  const r: SignatureReport = { ...empty, present: true };
  if (offset + size > file.length || offset < 8) { r.problems.push('The certificate table points outside the file.'); return r; }
  try {
    const dv = new DataView(file.buffer, file.byteOffset + offset, 8);
    const len = dv.getUint32(0, true);
    const revision = dv.getUint16(4, true);
    const type = dv.getUint16(6, true);
    r.format = `WIN_CERTIFICATE type 0x${type.toString(16)}, revision 0x${revision.toString(16)}`;
    if (type !== 2) { r.problems.push('The signature is not a PKCS#7 Authenticode signature.'); return r; }
    const pkcs7 = file.subarray(offset + 8, offset + Math.min(len, size));
    const contentInfo = readDer(pkcs7);
    const [ciType, ciContent] = children(contentInfo);
    if (oid(ciType) !== '1.2.840.113549.1.7.2') throw new Error('Not a SignedData signature.');
    const signedData = children(ciContent)[0];
    const sd = children(signedData);
    const encap = sd[2];
    const certsSet = sd.find((c) => c.tag === 0xa0);
    const signerInfos = sd[sd.length - 1];

    // What was signed: SpcIndirectDataContent { data, DigestInfo { algorithm, digest } }
    const spc = children(children(encap)[1])[0];
    const digestInfo = children(spc)[1];
    const [algId, digestOctets] = children(digestInfo);
    const alg = DIGESTS[oid(children(algId)[0])];
    r.digestAlgorithm = alg ?? oid(children(algId)[0]);
    r.signedHash = hex(content(digestOctets));
    if (!alg || alg === 'MD5') r.problems.push(`The file hash uses ${r.digestAlgorithm}, which File Lens does not accept.`);
    else {
      r.computedHash = await digest(alg, authenticodeHashInput(file, pe.checksumOffset, pe.certDirEntryOffset, pe.certTable));
      r.fileHashMatches = r.computedHash === r.signedHash;
      if (!r.fileHashMatches) r.problems.push('The file has been changed since it was signed: its hash does not match the signed hash.');
    }

    const certs: ParsedCert[] = [];
    for (const c of certsSet ? children(certsSet) : []) if (c.tag === 0x30) { try { certs.push(await parseCert(c)); } catch { /* skip */ } }
    r.certificates = certs.map((c) => c.info);

    const signer = children(signerInfos)[0];
    const si = children(signer);
    const sid = si[1];
    const [sidIssuer, sidSerial] = children(sid);
    const issuerBytes = whole(sidIssuer);
    const signerCert = certs.find((c) => c.serialHex === bigHex(sidSerial) && c.issuerDer.length === issuerBytes.length && c.issuerDer.every((b, i) => b === issuerBytes[i]));
    r.signer = signerCert?.info;
    const signerDigest = DIGESTS[oid(children(si[2])[0])];
    const signedAttrs = si.find((c) => c.tag === 0xa0);
    const sigIndex = si.findIndex((c) => c.tag === 0x04);
    const signature = content(si[sigIndex]);
    const unsignedAttrs = si.find((c) => c.tag === 0xa1);
    r.timestamp = await parseTimestamp(unsignedAttrs);
    if (unsignedAttrs) {
      const nested = findAttr(unsignedAttrs, '1.3.6.1.4.1.311.2.4.1');
      if (nested) r.nestedSignatures = 1;
    }

    if (!signerCert) r.problems.push('The signer\'s certificate is not included in the signature.');
    else if (!signedAttrs || !signerDigest) r.problems.push('The signature has no signed attributes; File Lens cannot verify it.');
    else {
      // The signed attributes must carry the hash of SpcIndirectDataContent (without its tag and length).
      const md = findAttr(signedAttrs, '1.2.840.113549.1.9.4');
      const contentHash = await digest(signerDigest, content(spc));
      const attrsOk = !!md && hex(content(md)) === contentHash;
      if (!attrsOk) r.problems.push('The signed attributes do not match the signed content.');
      const toVerify = whole(signedAttrs).slice();
      toVerify[0] = 0x31; // signed over as a SET
      let sigOk = false;
      try { sigOk = await verifyWithCert(signerCert, signerDigest, toVerify, signature); } catch (e) { r.problems.push(`Could not check the signature: ${e instanceof Error ? e.message : String(e)}`); }
      r.signatureValid = attrsOk && sigOk;
      if (attrsOk && !sigOk) r.problems.push('The signer\'s key does not verify the signature.');
      if (signerCert.info.notAfter && r.timestamp?.time && r.timestamp.time > signerCert.info.notAfter) r.problems.push('The timestamp is after the signer certificate expired.');
    }
  } catch (e) {
    r.problems.push(`The signature could not be read: ${e instanceof Error ? e.message : String(e)}`);
  }
  return r;
}
