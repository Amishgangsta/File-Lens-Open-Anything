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
 * Rust programs (ELF, PE or raw bytes): what File Lens reads without running anything.
 *  - cargo-auditable dependency list (.dep-v0 section: zlib-compressed JSON), when the build embedded it;
 *  - compiler: "rustc version X (hash date)" from .comment, and /rustc/<commit>/ source paths;
 *  - crates and their versions from build paths left in panic messages and debug data
 *    (~/.cargo/registry/src/<index>/<crate>-<version>/ and git checkouts);
 *  - the program's own source files (paths that are neither the standard library nor a downloaded crate);
 *  - mangled Rust symbol counts (legacy _ZN…17h<hash>E and v0 _R…).
 * Paths and versions are text inside the file: they show how it was built, not proof of who built it.
 */
import { inflateWithin, MB } from './inflate';

/** source: where the crate came from (crates.io, git, a private registry, or what cargo-auditable recorded, e.g. "local"). */
export type RustCrate = { name: string; version: string; source: string; kind?: string; root?: boolean };
export type RustReport = {
  isRust: boolean;
  rustcVersion: string | null;
  rustcCommits: string[];
  auditable: { packages: RustCrate[]; edges: [string, string][] } | null;
  crates: RustCrate[];
  ownSourceFiles: string[];
  workspaceCrates: string[];
  symbols: { legacy: number; v0: number };
  notes: string[];
};

type Section = { name: string; offset: number; size: number };

const latin1 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};

/** Reads the cargo-auditable .dep-v0 section, if any. */
export function readAuditable(file: Uint8Array, sections: Section[]): RustReport['auditable'] {
  const s = sections.find((x) => x.name === '.dep-v0' || x.name === 'dep-v0');
  if (!s || s.size <= 0 || s.offset + s.size > file.length) return null;
  const json = JSON.parse(new TextDecoder().decode(inflateWithin(file.subarray(s.offset, s.offset + s.size), 64 * MB))) as { packages?: { name: string; version: string; source?: string; kind?: string; root?: boolean; dependencies?: number[] }[] };
  const pk = json.packages ?? [];
  const packages: RustCrate[] = pk.map((p) => ({ name: p.name, version: p.version, source: p.source ?? 'unknown', kind: p.kind ?? 'runtime', root: !!p.root }));
  const edges: [string, string][] = [];
  pk.forEach((p) => (p.dependencies ?? []).forEach((d) => { if (pk[d]) edges.push([`${p.name} ${p.version}`, `${pk[d].name} ${pk[d].version}`]); }));
  return { packages, edges };
}

export function inspectRust(file: Uint8Array, sections: Section[] = []): RustReport {
  const text = latin1(file);
  const notes: string[] = [];
  const rustcCommits = [...new Set([...text.matchAll(/\/rustc\/([0-9a-f]{40})\//g)].map((m) => m[1]))];
  const ver = /rustc version (\d+\.\d+\.\d+[^\s()]*(?: \([0-9a-f]{7,} \d{4}-\d{2}-\d{2}\))?)/.exec(text)?.[1] ?? null;
  const crates = new Map<string, RustCrate>();
  for (const m of text.matchAll(/(index\.crates\.io-[0-9a-f]{6,}|github\.com-[0-9a-f]{6,}|[\w.-]+-[0-9a-f]{16})\/([A-Za-z0-9_-]+?)-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?(?:\+[0-9A-Za-z.-]+)?)\//g)) {
    const source = m[1].startsWith('index.crates.io') || m[1].startsWith('github.com-') ? 'crates.io' : 'registry';
    crates.set(`${m[2]} ${m[3]}`, { name: m[2], version: m[3], source });
  }
  for (const m of text.matchAll(/\.cargo\/git\/checkouts\/([A-Za-z0-9_-]+?)-[0-9a-f]{16}\/([0-9a-f]{7,})\//g)) crates.set(`${m[1]} git:${m[2]}`, { name: m[1], version: `git ${m[2]}`, source: 'git' });
  // Own source files: paths ending in .rs (panic locations), not the standard library or a downloaded crate.
  // Rust strings have no end marker, so paths often run together ("…/a.rsb/c.rs"): the shortest run ending in
  // ".rs" is taken each time, then anything before a known path start is cut off.
  const own = new Set<string>();
  const notOwn = /rustlib|\/rust\/(library|deps)\/|library\/(core|alloc|std|proc_macro|test)\/|\/rustc\/|\.cargo\/|cargo_home|registry\/src|\/deps\/|\/\.\.\//;
  for (const m of text.matchAll(/[A-Za-z0-9_./-]+?\.rs/g)) {
    let p = m[0]; if (!p.includes('/') || notOwn.test(p)) continue;
    const abs = /\/(?:home|Users|mnt|build|workspace|runner|tmp|opt|var|srv|github|__w)\/[\w./-]+$/.exec(p); if (abs && abs.index > 0) p = abs[0];
    p = p.replace(/^\.\//, '').replace(/^\/(?=src\/)/, '').replace(/^[A-Za-z0-9_.-]*[a-z0-9_](?=src\/)/, '');
    if (!/(^|\/)src\/[\w/.-]*\.rs$|^[\w-]+\/[\w/.-]+\.rs$/.test(p) || /^(core|alloc|std|library)\//.test(p)) continue;
    own.add(p);
  }
  // a relative "src/x.rs" that is also seen with its full build path is the same file
  const ownSourceFiles = [...own].filter((p) => p.startsWith('/') || ![...own].some((q) => q.startsWith('/') && q.endsWith('/' + p))).sort();
  const workspaceCrates = [...new Set(ownSourceFiles.map((p) => /(?:^|\/)crates\/([\w-]+)\/src\//.exec(p)?.[1]).filter((x): x is string => !!x))].sort();
  const symbols = { legacy: (text.match(/_ZN[\w$.]+17h[0-9a-f]{16}E/g) ?? []).length, v0: (text.match(/_R[NC][A-Za-z0-9_]{6,}/g) ?? []).length };
  let auditable: RustReport['auditable'] = null;
  try { auditable = readAuditable(file, sections); } catch (e) { notes.push(`The .dep-v0 section could not be read: ${e instanceof Error ? e.message : e}`); }
  if (!auditable) notes.push('No cargo-auditable dependency list (.dep-v0) in this build; crates come from build paths left in the file, so crates that left no path are missing.');
  const isRust = !!(rustcCommits.length || ver || crates.size || auditable || /rust_panic|rust_begin_unwind|rust_eh_personality/.test(text));
  return {
    isRust, rustcVersion: ver, rustcCommits, auditable,
    crates: [...crates.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)),
    ownSourceFiles, workspaceCrates, symbols, notes,
  };
}
