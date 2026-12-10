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
import { describe, expect, it } from 'vitest';
import { scanSecrets } from './secrets';

describe('secret patterns', () => {
  it('finds a GitHub token but not Rust symbol names that start the same way', () => {
    const token = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    expect(scanSecrets(`config token=${token}\n`).map((h) => h.patternId)).toContain('github-pat');
    // Rust v0 mangled names seen in a real Rust program (kuna 1.990) were reported as tokens before.
    const rust = '_RNvNtNtCs4ghs_angrse_0INtNtNtCskADBYZwJmSU_4core3ops8function6FnOnceTReEE9call_once6vtableBc_ ghs_0INtB7_5FnMutTRNtNtNtBW_9substrate7context40pIdEE8call_mutBW_';
    expect(scanSecrets(rust).filter((h) => h.patternId === 'github-pat')).toEqual([]);
  });
});
