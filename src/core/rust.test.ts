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
import pako from 'pako';
import { inspectRust } from './rust';

const enc = (s: string) => new TextEncoder().encode(s);

describe('Rust programs', () => {
  it('reads compiler, crates from build paths, own source files and workspace crates', () => {
    const text = '\0rustc version 1.99.1 (58cf8f9c3 2026-10-13)\0/rustc/58cf8f9c35b355199727627d07ae34a4e2846d67/library/core/src/panicking.rs\0'
      + '/home/u/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/serde_json-1.0.151/src/de.rs\0'
      + '/home/u/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/regex-automata-0.4.14/src/meta.rs\0'
      + '/home/u/.cargo/git/checkouts/mylib-0123456789abcdef/abc1234/src/lib.rs\0'
      + 'crates/app-core/src/engine.rs\0src/main.rs\0/src/../../backtrace/src/lib.rs\0_ZN4core3fmt5write17h0123456789abcdefE\0';
    const r = inspectRust(enc(text));
    expect(r.isRust).toBe(true);
    expect(r.rustcVersion).toBe('1.99.1 (58cf8f9c3 2026-10-13)');
    expect(r.rustcCommits).toEqual(['58cf8f9c35b355199727627d07ae34a4e2846d67']);
    expect(r.crates.map((c) => `${c.name} ${c.version} ${c.source}`)).toEqual(['mylib git abc1234 git', 'regex-automata 0.4.14 crates.io', 'serde_json 1.0.151 crates.io']);
    expect(r.ownSourceFiles).toEqual(['crates/app-core/src/engine.rs', 'src/main.rs']);
    expect(r.workspaceCrates).toEqual(['app-core']);
    expect(r.symbols.legacy).toBe(1);
    expect(r.auditable).toBeNull();
  });

  it('reads the cargo-auditable .dep-v0 list (same packages and links REA reports for the same section)', () => {
    const json = { packages: [
      { name: 'demo-app', version: '0.3.1', source: 'local', root: true, dependencies: [1, 2] },
      { name: 'serde', version: '1.0.210', source: 'crates.io', dependencies: [] },
      { name: 'cc', version: '1.1.6', source: 'crates.io', kind: 'build', dependencies: [] },
    ] };
    const dep = pako.deflate(JSON.stringify(json));
    const head = enc('rust_begin_unwind\0');
    const file = new Uint8Array(head.length + dep.length);
    file.set(head); file.set(dep, head.length);
    const r = inspectRust(file, [{ name: '.dep-v0', offset: head.length, size: dep.length }]);
    expect(r.auditable?.packages).toEqual([
      { name: 'demo-app', version: '0.3.1', source: 'local', kind: 'runtime', root: true },
      { name: 'serde', version: '1.0.210', source: 'crates.io', kind: 'runtime', root: false },
      { name: 'cc', version: '1.1.6', source: 'crates.io', kind: 'build', root: false },
    ]);
    expect(r.auditable?.edges).toEqual([['demo-app 0.3.1', 'serde 1.0.210'], ['demo-app 0.3.1', 'cc 1.1.6']]);
  });

  it('splits source paths that run together (Rust strings have no end marker)', () => {
    const t = 'rustc version 1.88.0\0RwLocklibrary/std/src/sys/sync/rwlock/futex.rs/src/candidate.rscopilot/mnt/x/rustlib/src/rust/library/core/src/iter.rs'
      + '/mnt/vss/_work/1/s/copilot_shim/src/candidate.rsprobepolicysrc/invocation.rs/rust/deps/rustc-demangle-0.1.24/src/v0.rs\0';
    expect(inspectRust(new TextEncoder().encode(t)).ownSourceFiles).toEqual(['/mnt/vss/_work/1/s/copilot_shim/src/candidate.rs', 'src/invocation.rs']);
  });
  it('says plainly when a file shows no sign of Rust', () => {
    expect(inspectRust(enc('hello world, a C program')).isRust).toBe(false);
  });
});
