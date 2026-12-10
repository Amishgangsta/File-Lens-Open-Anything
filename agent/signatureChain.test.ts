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
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signatureChain } from './signatureChain';

const dir = mkdtempSync(join(tmpdir(), 'fl-chain-')); const f = (n: string) => join(dir, n);
const ossl = (...a: string[]) => execFileSync('openssl', a, { cwd: dir, stdio: 'ignore' });
let root: X509Certificate, mid: X509Certificate, leaf: X509Certificate;
beforeAll(() => {
  writeFileSync(f('ca.ext'), 'basicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign,cRLSign\n');
  writeFileSync(f('leaf.ext'), 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=codeSigning\n');
  ossl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'root.key', '-out', 'root.pem', '-days', '3650', '-subj', '/CN=Test Root', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=keyCertSign,cRLSign');
  ossl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'mid.key', '-out', 'mid.csr', '-subj', '/CN=Test Code Signing CA');
  ossl('x509', '-req', '-in', 'mid.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-set_serial', '2', '-days', '1825', '-extfile', 'ca.ext', '-out', 'mid.pem');
  ossl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'leaf.key', '-out', 'leaf.csr', '-subj', '/CN=Game Maker\\, Inc.');
  ossl('x509', '-req', '-in', 'leaf.csr', '-CA', 'mid.pem', '-CAkey', 'mid.key', '-set_serial', '0x0abc', '-days', '30', '-extfile', 'leaf.ext', '-out', 'leaf.pem');
  [root, mid, leaf] = ['root.pem', 'mid.pem', 'leaf.pem'].map((n) => new X509Certificate(readFileSync(f(n))));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('signature chain', () => {
  it('follows the signer to a root that this computer does not trust', async () => {
    const r = await signatureChain([mid, root, leaf]);
    expect(r.chain.map((c) => c.name)).toEqual(['Game Maker, Inc.', 'Test Code Signing CA', 'Test Root']);
    expect([r.complete, r.trusted]).toEqual([true, false]); expect(r.verdict).toMatch(/root not trusted/);
    expect((await signatureChain([mid, root, leaf], { signerSerial: '0ABC' })).chain[0].name).toBe('Game Maker, Inc.');
  });
  it('says when an issuer is missing or a certificate was not valid when signed', async () => {
    const gap = await signatureChain([leaf, root]); expect(gap.complete).toBe(false); expect(gap.notes[0]).toMatch(/Test Code Signing CA.*not in the signature/);
    const late = await signatureChain([leaf, mid, root], { at: new Date(Date.now() + 90 * 86400_000) });
    expect(late.chain[0].validAtSigning).toBe(false); expect(late.verdict).toMatch(/not valid when signed/);
    expect((await signatureChain([root])).verdict).toMatch(/No signer/);
  });
});
