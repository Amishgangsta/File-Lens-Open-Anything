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
/** Streaming file hashes. SHA-256 is the main one; MD5 and SHA-1 are kept for compatibility with other tools. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export type Hashes = { sha256: string; sha1: string; md5: string; size: number };

export function hashFile(path: string): Promise<Hashes> {
  return new Promise((resolve, reject) => {
    const h256 = createHash('sha256'), h1 = createHash('sha1'), h5 = createHash('md5');
    let size = 0;
    createReadStream(path)
      .on('data', (c: string | Buffer) => { h256.update(c); h1.update(c); h5.update(c); size += Buffer.byteLength(c); })
      .on('error', reject)
      .on('end', () => resolve({ sha256: h256.digest('hex'), sha1: h1.digest('hex'), md5: h5.digest('hex'), size }));
  });
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
