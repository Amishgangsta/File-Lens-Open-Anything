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
 * Version comparison: inspects two files (or folders) of the same kind and lists what was
 * added and removed in each part (permissions, imports, classes, findings…). Shared by the
 * desktop app and the agent tools.
 */
import * as E from './engine';
import { makeEvidence, type Evidence } from '../src/core/evidence';

export type Facets = { kind: string; label: string; name: string; sha256: string; size?: number; facts: Record<string, string>; sets: Record<string, string[]> };
export type FacetDiff = { facet: string; added: string[]; removed: string[]; unchanged: number };
export type Comparison = {
  a: Omit<Facets, 'sets'>;
  b: Omit<Facets, 'sets'>;
  sameKind: boolean;
  identical: boolean;
  facts: Array<{ label: string; a: string; b: string }>;
  diffs: FacetDiff[];
  evidence: Evidence[];
};

const uniq = (xs: Iterable<string>) => [...new Set(xs)].filter(Boolean).sort();

/** The comparable parts of one target. */
export async function facetsOf(path: string): Promise<Facets> {
  const o = await E.identify(path);
  const base = { kind: o.triage.kind, label: o.triage.label, name: o.ref.name, sha256: o.ref.sha256, size: o.ref.size };
  const facts: Record<string, string> = Object.fromEntries(o.triage.facts.map((f) => [f.label, f.value]));
  const sets: Record<string, string[]> = {};
  const k = o.triage.kind;
  if (k.startsWith('pe-') || k.startsWith('dotnet-') || k.startsWith('elf-')) {
    const r = await E.inspectProgram(path) as Awaited<ReturnType<typeof E.inspectProgram>> & Record<string, unknown>;
    sets.Findings = uniq(r.findings.map((f) => f.title));
    if (r.kind === 'windows-program') {
      const rep = r.report as unknown as import('../src/core/pe').PeReport & { dotnet?: { references: Array<{ name: string; version: string }>; pinvoke: Array<{ library: string; function: string }> } };
      for (const [key, v] of Object.entries(rep.version)) facts[`Version info: ${key}`] = v;
      const sig = (r as { signature?: { present: boolean; signer?: { subject: string }; fileHashMatches: boolean | null } }).signature;
      facts['Signed by'] = sig?.present ? sig.signer?.subject ?? 'unknown' : 'not signed';
      facts['Unchanged since signing'] = sig?.present ? String(sig.fileHashMatches) : 'n/a';
      sets.Imports = uniq(rep.imports.flatMap((i) => i.functions.map((f) => `${i.dll}!${f}`)));
      sets.Exports = uniq(rep.exports.names);
      sets.Sections = uniq(rep.sections.map((s) => s.name));
      sets['Built with'] = uniq(rep.builtWith);
      sets['Menu commands'] = uniq(rep.ui.menus.flatMap((m) => m.items));
      sets.Dialogs = uniq(rep.ui.dialogs.map((d) => d.caption));
      sets['Web addresses'] = uniq(rep.strings.urls);
      if (rep.dotnet) {
        sets['.NET references'] = uniq(rep.dotnet.references.map((x) => `${x.name} ${x.version}`));
        sets['Native calls (P/Invoke)'] = uniq(rep.dotnet.pinvoke.map((p) => `${p.library}!${p.function}`));
        sets['.NET types'] = uniq(await E.dotnetAllTypes(path));
      }
    } else {
      const rep = r.report as unknown as import('../src/core/elf').ElfReport;
      sets['Needed libraries'] = uniq(rep.needed);
      sets.Imports = uniq(rep.imports);
      sets.Exports = uniq(rep.exports);
      sets.Sections = uniq(rep.sections.map((s) => s.name));
      sets['Web addresses'] = uniq(rep.strings.urls);
      if (rep.buildId) facts['Build id'] = rep.buildId;
    }
  } else if (k === 'apk') {
    const r = await E.inspectApk(path);
    facts.Package = r.package.name ?? '?';
    facts.Version = `${r.package.versionName ?? '?'} (${r.package.versionCode ?? '?'})`;
    facts['Target SDK'] = String(r.package.targetSdk ?? '?');
    facts['Min SDK'] = String(r.package.minSdk ?? '?');
    facts.Classes = String(r.code.classes);
    sets.Permissions = uniq(r.permissions);
    sets.Components = uniq(r.components.map((c) => `${c.kind} ${c.name}${c.exported ? ' (exported)' : ''}`));
    sets.Findings = uniq(r.findings.map((f) => `${f.severity.toUpperCase()}: ${f.title}`));
    sets['Native libraries'] = uniq(r.nativeLibraries.files);
    if (r.notRead) facts[NOT_READ] = r.notRead.join('; ');
  } else if (k === 'jar' || k === 'java-class') {
    const r = await E.inspectJava(path, { limit: 100000 });
    for (const [key, v] of Object.entries(r.manifest)) if (/Version|Main-Class|Title|Name/.test(key)) facts[`Manifest: ${key}`] = v;
    sets.Classes = uniq(r.classes.map((c) => c.name));
    sets.Packages = uniq(r.packages.map((p) => p.name));
    sets.Findings = uniq(r.findings.map((f) => f.title));
    const left = r.findings.find((f) => f.id === 'not-read')?.locations;
    if (left) facts[NOT_READ] = left.join('; ');
  } else if (k === 'electron-app' || k === 'asar') {
    const r = await E.inspectElectron(path);
    facts['App version'] = r.packageJson?.version ?? '?';
    facts.Electron = r.electronVersion ?? '?';
    facts.Chromium = r.chromeVersion ?? '?';
    sets.Dependencies = uniq(r.packageJson?.dependencies ?? []);
    sets['IPC channels'] = uniq(r.code.ipcChannels);
    sets['Remote pages'] = uniq(r.code.remoteUrls);
    sets.Findings = uniq(r.findings.map((f) => f.title));
    sets.Fuses = uniq((r.fuses?.fuses ?? []).map((f) => `${f.name}: ${f.state}`));
  } else if (o.entries) {
    sets['Folder contents'] = uniq(o.entries);
  }
  return { ...base, facts, sets };
}

/** A part that was not read was not compared. */
const NOT_READ = 'Not read';

export function diffFacets(a: Facets, b: Facets): Comparison {
  const labels = uniq([...Object.keys(a.facts), ...Object.keys(b.facts)]);
  const facts = labels.map((l) => ({ label: l, a: a.facts[l] ?? '—', b: b.facts[l] ?? '—' })).filter((f) => f.a !== f.b || f.label === NOT_READ); // said even when both sides lack the same
  const facetNames = uniq([...Object.keys(a.sets), ...Object.keys(b.sets)]);
  const diffs: FacetDiff[] = facetNames.map((facet) => {
    const A = new Set(a.sets[facet] ?? []), B = new Set(b.sets[facet] ?? []);
    return { facet, added: [...B].filter((x) => !A.has(x)), removed: [...A].filter((x) => !B.has(x)), unchanged: [...A].filter((x) => B.has(x)).length };
  });
  const strip = ({ sets: _s, ...rest }: Facets) => { void _s; return rest; };
  const refB = { name: b.name, kind: 'file' as const, sha256: b.sha256, size: b.size };
  const evidence = diffs.filter((d) => d.added.length || d.removed.length).map((d) => makeEvidence(refB, 'compare', `${d.facet} changed from ${a.name} (${a.sha256.slice(0, 12)}): +${d.added.length} −${d.removed.length}${d.added.length ? `; added ${d.added.slice(0, 5).join(', ')}` : ''}${d.removed.length ? `; removed ${d.removed.slice(0, 5).join(', ')}` : ''}`, `comparison with ${a.sha256}`, 'derived'));
  return { a: strip(a), b: strip(b), sameKind: a.kind === b.kind, identical: a.sha256 === b.sha256, facts, diffs, evidence };
}

export async function compare(pathA: string, pathB: string): Promise<Comparison> {
  const [a, b] = await Promise.all([facetsOf(pathA), facetsOf(pathB)]);
  return diffFacets(a, b);
}
