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
 * A Windows program's signature, followed to its root: each certificate from the signer up (taken from the
 * signature, or this computer's trust list), whether each issued the next, whether each was valid when the program
 * was signed, and whether the root is one this computer trusts. With online: true, missing issuers are fetched from
 * the address in the certificate, and each certificate below the root is looked up in its issuer's revocation list
 * (downloaded, and checked to be signed by that issuer).
 * Microsoft's own roots are not on Linux trust lists; such a chain is reported as complete but not trusted here.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BUNDLES = ['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt'];
const pemBlocks = (t: string) => t.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
let trusted: X509Certificate[] | null = null;
function trustList(): X509Certificate[] {
  if (trusted) return trusted; const f = BUNDLES.find((b) => existsSync(b)); trusted = [];
  if (f) for (const p of pemBlocks(readFileSync(f, 'utf8'))) { try { trusted.push(new X509Certificate(p)); } catch { /* skip */ } }
  return trusted;
}
/** The certificates inside the signature (PKCS#7 after the 8-byte WIN_CERTIFICATE header). */
export function signatureCertificates(file: Uint8Array, certTable: { offset: number; size: number }): X509Certificate[] {
  if (!certTable.size || certTable.offset + certTable.size > file.length) return [];
  const dir = mkdtempSync(join(tmpdir(), 'fl-sig-'));
  try {
    const len = new DataView(file.buffer, file.byteOffset + certTable.offset, 4).getUint32(0, true);
    writeFileSync(join(dir, 'sig.der'), file.subarray(certTable.offset + 8, certTable.offset + Math.min(len, certTable.size)));
    const out = execFileSync('openssl', ['pkcs7', '-inform', 'DER', '-in', join(dir, 'sig.der'), '-print_certs'], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const seen = new Set<string>(); return pemBlocks(out).map((p) => new X509Certificate(p)).filter((c) => !seen.has(c.fingerprint256) && seen.add(c.fingerprint256));
  } catch { return []; } finally { rmSync(dir, { recursive: true, force: true }); }
}
const name = (c: X509Certificate) => (/CN=([^\n]+)/.exec(c.subject)?.[1] ?? c.subject.split('\n').pop() ?? '?').replace(/\\(.)/g, '$1');
const issuedBy = (child: X509Certificate, parent: X509Certificate) => { try { return child.checkIssued(parent) && child.verify(parent.publicKey); } catch { return false; } };
const isCodeSigning = (c: X509Certificate) => !c.ca && (c.keyUsage ?? []).some((u) => u === '1.3.6.1.5.5.7.3.3');
async function fetchIssuer(c: X509Certificate): Promise<X509Certificate | null> {
  const url = /CA Issuers - URI:(\S+)/.exec(c.infoAccess ?? '')?.[1]; if (!url || !/^https?:\/\//.test(url)) return null;
  try { const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) return null; const b = Buffer.from(await r.arrayBuffer());
    try { return new X509Certificate(b); } catch { return new X509Certificate(execFileSync('openssl', ['pkcs7', '-inform', 'DER', '-print_certs'], { input: b, encoding: 'utf8', timeout: 15_000 }).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0] ?? ''); } } catch { return null; }
}

export interface ChainLink { name: string; subject: string; issuer: string; serial: string; validFrom: string; validTo: string; sha256: string; from: 'signature' | 'trust list' | 'fetched'; validAtSigning: boolean; issuedNext?: boolean }
/**
 * Build the chain from the signer. `signerSerial` picks the signer among the certificates (else the code-signing
 * one); `at` is when it was signed (the timestamp) or now.
 */
export async function signatureChain(certs: X509Certificate[], o: { signerSerial?: string; at?: Date; online?: boolean } = {}) {
  const at = o.at ?? new Date(); const notes: string[] = [];
  const serialOf = (c: X509Certificate) => c.serialNumber.toLowerCase().replace(/^0+/, '');
  const leaf = (o.signerSerial ? certs.find((c) => serialOf(c) === o.signerSerial!.toLowerCase().replace(/^0+/, '')) : undefined) ?? certs.find(isCodeSigning) ?? certs.find((c) => !c.ca);
  if (!leaf) return { complete: false, trusted: false, chain: [] as ChainLink[], verdict: 'No signer certificate in the signature.', revocation: null, notes };
  const link = (c: X509Certificate, from: ChainLink['from']): ChainLink => ({ name: name(c), subject: c.subject.replace(/\n/g, ', '), issuer: c.issuer.replace(/\n/g, ', '), serial: c.serialNumber, validFrom: new Date(c.validFrom).toISOString(), validTo: new Date(c.validTo).toISOString(), sha256: c.fingerprint256.replace(/:/g, '').toLowerCase(), from, validAtSigning: at >= new Date(c.validFrom) && at <= new Date(c.validTo) });
  const chain: ChainLink[] = [link(leaf, 'signature')]; const chainCerts = [leaf]; let cur = leaf, complete = false, trustedRoot = false;
  for (let i = 0; i < 10; i++) {
    const inTrust = trustList().find((t) => issuedBy(cur, t));
    if (inTrust) { chain[chain.length - 1].issuedNext = undefined; if (inTrust.fingerprint256 !== cur.fingerprint256) { chain.push(link(inTrust, 'trust list')); chainCerts.push(inTrust); } complete = true; trustedRoot = true; break; }
    if (cur.checkIssued(cur) && issuedBy(cur, cur)) { complete = true; break; }
    let parent: X509Certificate | null = certs.find((c) => c.fingerprint256 !== cur.fingerprint256 && issuedBy(cur, c)) ?? null; let from: ChainLink['from'] = 'signature';
    if (!parent && o.online) { parent = await fetchIssuer(cur); from = 'fetched'; if (parent && !issuedBy(cur, parent)) parent = null; }
    if (!parent) { notes.push(`The issuer of "${name(cur)}" (${cur.issuer.replace(/\n/g, ', ')}) is not in the signature${o.online ? ' and could not be fetched' : '; online: true fetches it from the address in the certificate'}.`); break; }
    chain.push(link(parent, from)); chainCerts.push(parent); cur = parent;
  }
  const root = chain[chain.length - 1];
  if (complete && !trustedRoot) notes.push(`The chain ends at "${root.name}", which is not on this computer's trust list${/Microsoft/i.test(root.subject) ? ' (Microsoft\'s code-signing roots are trusted by Windows but are not on Linux trust lists)' : ''}.`);
  const expired = chain.filter((c) => !c.validAtSigning); if (expired.length) notes.push(`Not valid when signed (${at.toISOString()}): ${expired.map((c) => c.name).join(', ')}.`);
  let revocation: Awaited<ReturnType<typeof checkRevocation>> | null = null;
  if (o.online) revocation = await checkRevocation(chainCerts);
  const verdict = !complete ? 'Chain incomplete: the signer could not be followed to a root.' : `Chain complete to "${root.name}"; ${trustedRoot ? 'trusted by this computer' : 'root not trusted by this computer'}${expired.length ? '; some certificates were not valid when signed' : ''}${revocation ? (revocation.ok ? '; not revoked' : revocation.checked ? '; REVOKED or revocation check failed' : '; revocation not checked') : ''}.`;
  return { complete, trusted: trustedRoot, signedAt: at.toISOString(), chain, verdict, revocation, notes };
}
/** Each certificate below the root against its issuer's revocation list (downloaded from the address in it). */
async function checkRevocation(chain: X509Certificate[]): Promise<{ checked: boolean; ok?: boolean; output: string; each: { name: string; status: string }[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'fl-crl-')); const each: { name: string; status: string }[] = [];
  try {
    for (let i = 0; i < chain.length - 1; i++) {
      const c = chain[i], issuer = chain[i + 1]; writeFileSync(join(dir, 'c.pem'), c.toString()); writeFileSync(join(dir, 'i.pem'), issuer.toString());
      let urls: string[] = [];
      try { urls = (execFileSync('openssl', ['x509', '-in', join(dir, 'c.pem'), '-noout', '-ext', 'crlDistributionPoints'], { encoding: 'utf8', timeout: 15_000 }).match(/URI:(https?:\/\/\S+)/g) ?? []).map((u) => u.slice(4)); } catch { /* none */ }
      if (!urls.length) { each.push({ name: name(c), status: 'no revocation list address' }); continue; }
      let status = 'revocation list could not be downloaded';
      for (const u of urls) {
        try {
          const r = await fetch(u, { signal: AbortSignal.timeout(20_000) }); if (!r.ok) continue; writeFileSync(join(dir, 'crl'), Buffer.from(await r.arrayBuffer()));
          const form = readFileSync(join(dir, 'crl')).subarray(0, 11).toString() === '-----BEGIN ' ? 'PEM' : 'DER';
          const v = spawnSync('openssl', ['crl', '-inform', form, '-in', join(dir, 'crl'), '-CAfile', join(dir, 'i.pem'), '-noout', '-text'], { encoding: 'utf8', timeout: 30_000 });
          if (!/verify OK/.test(`${v.stderr}${v.stdout}`)) { status = 'revocation list not signed by the issuer'; continue; }
          const serial = c.serialNumber.toUpperCase().replace(/^0+/, '');
          const listed = [...v.stdout.matchAll(/Serial Number: ([0-9A-F]+)/gi)].some((m) => m[1].toUpperCase().replace(/^0+/, '') === serial);
          status = listed ? 'REVOKED' : 'not revoked'; break;
        } catch { /* try the next address */ }
      }
      each.push({ name: name(c), status });
    }
    const revoked = each.filter((e) => e.status === 'REVOKED'), unknown = each.filter((e) => e.status !== 'REVOKED' && e.status !== 'not revoked');
    return { checked: !unknown.length || !!revoked.length, ok: !revoked.length && !unknown.length, output: each.map((e) => `${e.name}: ${e.status}`).join('; '), each };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
