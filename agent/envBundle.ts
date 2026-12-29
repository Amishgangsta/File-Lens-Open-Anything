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
 * Environment bundles: everything needed to redo a site's study and rebuild on another machine, in one folder
 * (and a ZIP): the website capture (pages, screenshots, scripts, recorded traffic), its offline stand-in, the rebuild
 * checklists made from it, the tasks a rebuild must pass, MANIFEST.json with each file's SHA-256, and run.py, which
 * plays the site offline and checks the files with only Python 3. Import puts a bundle back into File Lens after
 * checking that nothing in it is missing or changed.
 */
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import JSZip from 'jszip';
import { MB } from '../src/core/inflate';
import type { Ledger } from '../src/core/ledger';
import { ledgerCoverage } from '../src/core/ledger';
import { claimed, Zip } from '../src/core/zip';
import { RUN_PY } from './bundle/runPy';
import { ledgersDir, listLedgers, loadLedger } from './ledger';
import { buildStandinFolder } from './standin';
import { capturesDir, loadCapture } from './webCompare';

// A bundle is unpacked into the temporary folder, which on some computers is memory. A website capture with its screenshots is some hundreds of MB at most;
// each file is read whole to check its SHA-256.
const BUNDLE_ALL = 2048 * MB, FILE_MOST = 512 * MB;

export const bundlesDir = () => join(homedir(), '.config', 'filelens', 'bundles');
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const files = (root: string): string[] => { const out: string[] = []; const walk = (d: string) => { for (const n of readdirSync(d).sort()) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else out.push(f); } }; walk(root); return out; };
export interface BundleManifest { kind: 'filelens-environment'; version: 1; made: string; name: string; site: string; captured: string; ledgers: string[]; tasks: { id: string; ledger: string; layer: string; what: string; where: string; needs: string }[]; files: { path: string; bytes: number; sha256: string }[]; notes: string[] }

/** Export a website capture (name or folder) with its stand-in and ledgers as a bundle folder and ZIP. */
export async function exportBundle(capture: string, o: { out?: string; name?: string; zip?: boolean } = {}) {
  const c = loadCapture(capture); const capFile = join(c.folder, 'capture.json');
  if (!existsSync(join(c.folder, 'network.har'))) throw new Error('This capture has no recorded traffic (network.har): capture the site again with File Lens to make a bundle that plays offline.');
  await buildStandinFolder(c.folder);
  const base = (o.name ?? `${basename(c.folder)}`).replace(/[^\w.-]+/g, '_').slice(0, 90) || 'bundle';
  const root = o.out ? resolve(o.out) : bundlesDir(); let dir = join(root, base), i = 2; while (existsSync(dir)) dir = join(root, `${base}-${i++}`);
  mkdirSync(dir, { recursive: true });
  cpSync(c.folder, join(dir, 'capture'), { recursive: true, filter: (f) => !f.startsWith(join(c.folder, 'standin')) });
  cpSync(join(c.folder, 'standin'), join(dir, 'standin'), { recursive: true });
  const ledgers = listLedgers().filter((l) => l.sourceRef === capFile); const tasks: BundleManifest['tasks'] = []; const notes: string[] = [];
  if (ledgers.length) mkdirSync(join(dir, 'ledgers'));
  for (const l0 of ledgers) {
    const l = loadLedger(l0.name); writeFileSync(join(dir, 'ledgers', `${l.name}.json`), JSON.stringify(l, null, 1));
    for (const e of l.expectations) if (e.status !== 'out of scope') tasks.push({ id: e.id, ledger: l.name, layer: e.layer, what: e.what, where: e.where, needs: e.needs });
    const cov = ledgerCoverage(l); notes.push(`Checklist ${l.name}: ${cov.inScope} item(s), ${cov.percent}% proven when exported. Its proofs point at files on the machine that made them; on another machine, check a new capture of the rebuild to prove items again.`);
  }
  if (!ledgers.length) notes.push('No rebuild checklist was made from this capture yet; File Lens can make one after import (Rebuild checklist tab, or filelens_ledger_build).');
  writeFileSync(join(dir, 'tasks.json'), JSON.stringify({ about: 'What a rebuild of this site must match. Prove each by capturing the rebuild and checking it with File Lens.', tasks }, null, 1));
  writeFileSync(join(dir, 'run.py'), RUN_PY); chmodSync(join(dir, 'run.py'), 0o755);
  const pages = c.pages.filter((p) => !p.error).length;
  writeFileSync(join(dir, 'README.txt'), [`File Lens environment bundle: ${c.startUrl}`, `Captured ${c.startedAt}; ${pages} page(s), ${c.requests.length} request(s).`, '',
    'Play the site offline (needs only Python 3):   python3 run.py        then open the address it prints',
    'Check nothing is missing or changed:          python3 run.py --verify', 'Bring it into File Lens on another machine:   filelens bundle-import <this folder or the .zip>', '',
    'capture/   the website capture: pages, screenshots, scripts, recorded traffic (network.har)', 'standin/   the recorded answers the player serves', ledgers.length ? 'ledgers/   rebuild checklists made from this capture' : '', 'tasks.json what a rebuild must match', 'MANIFEST.json  every file with its SHA-256', ''].filter((x, k, a) => x || a[k - 1] !== '').join('\n'));
  const all = files(dir).map((f) => ({ path: relative(dir, f), bytes: statSync(f).size, sha256: sha(f) }));
  const man: BundleManifest = { kind: 'filelens-environment', version: 1, made: new Date().toISOString(), name: basename(dir), site: c.startUrl, captured: c.startedAt, ledgers: ledgers.map((l) => l.name), tasks, files: all, notes };
  writeFileSync(join(dir, 'MANIFEST.json'), JSON.stringify(man, null, 1));
  let zipFile: string | undefined;
  // No .zip that File Lens would not open again. The folder is the whole bundle, and a folder is taken as it is, whatever its size.
  const sizes = files(dir).map((f) => statSync(f).size), fits = sizes.every((n) => n <= FILE_MOST) && sizes.reduce((a, n) => a + n, 0) <= BUNDLE_ALL;
  if (o.zip !== false && !fits) notes.push(`No .zip was made: it would hold a file over ${FILE_MOST / MB} MB or over ${BUNDLE_ALL / MB} MB in all, more than File Lens opens. Take the folder itself.`);
  if (o.zip !== false && fits) { const z = new JSZip(); const top = z.folder(basename(dir))!; for (const f of files(dir)) top.file(relative(dir, f), readFileSync(f), relative(dir, f) === 'run.py' ? { unixPermissions: 0o755 } : {}); zipFile = `${dir}.zip`; writeFileSync(zipFile, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'UNIX' })); }
  return { folder: dir, zip: zipFile, site: c.startUrl, captured: c.startedAt, files: all.length + 1, bytes: all.reduce((a, f) => a + f.bytes, 0), ledgers: man.ledgers, tasks: tasks.length, notes };
}

/** Unpack a .zip bundle into a fresh folder; a folder is used as it is. */
async function openBundle(ref: string): Promise<string> {
  const p = resolve(ref); if (!existsSync(p)) throw new Error(`${ref}: not found.`);
  if (statSync(p).isDirectory()) { if (!existsSync(join(p, 'MANIFEST.json'))) throw new Error(`${ref}: no MANIFEST.json, so not a File Lens environment bundle.`); return p; }
  const z = await Zip.open(readFileSync(p), BUNDLE_ALL);
  if (Object.values(z.files).reduce((n, f) => n + claimed(f), 0) > BUNDLE_ALL) throw new Error(`${ref}: not opened, it says it unpacks to more than ${BUNDLE_ALL / MB} MB.`);
  const dest = mkdtempSync(join(tmpdir(), 'filelens-bundle-'));
  // A bundle is of use whole or not at all: what is refused on the way leaves nothing behind.
  try {
    for (const [name, f] of Object.entries(z.files)) {
      if (f.dir) continue; const out = resolve(dest, name); if (!out.startsWith(dest + '/')) throw new Error(`Refused: ${name} would land outside the bundle folder.`);
      mkdirSync(resolve(out, '..'), { recursive: true }); writeFileSync(out, await z.bytes(f, FILE_MOST));
    }
    const man = files(dest).find((f) => basename(f) === 'MANIFEST.json'); if (!man) throw new Error(`${ref}: no MANIFEST.json inside, so not a File Lens environment bundle.`);
    return resolve(man, '..');
  } catch (e) {
    rmSync(dest, { recursive: true, force: true });
    throw e;
  }
}
/** Check every file of a bundle against its MANIFEST. */
export async function verifyBundle(ref: string) {
  const dir = await openBundle(ref); const man = JSON.parse(readFileSync(join(dir, 'MANIFEST.json'), 'utf8')) as BundleManifest;
  if (man.kind !== 'filelens-environment') throw new Error('MANIFEST.json is not a File Lens environment manifest.');
  const missing: string[] = [], changed: string[] = [];
  for (const f of man.files) { if (isAbsolute(f.path) || f.path.split(/[\\/]/).includes('..')) { changed.push(f.path); continue; } const p = join(dir, f.path); if (!existsSync(p)) missing.push(f.path); else if (sha(p) !== f.sha256) changed.push(f.path); }
  const listed = new Set([...man.files.map((f) => f.path), 'MANIFEST.json']); const extra = files(dir).map((f) => relative(dir, f)).filter((f) => !listed.has(f));
  const ok = !missing.length && !changed.length;
  return { folder: dir, site: man.site, captured: man.captured, made: man.made, ok, verdict: ok ? `Intact: all ${man.files.length} file(s) present and unchanged.` : `${missing.length} missing and ${changed.length} changed of ${man.files.length} file(s).`, missing, changed, extra, ledgers: man.ledgers, tasks: man.tasks.length, manifest: man };
}
/** Import a bundle into File Lens: its capture (with stand-in) and its checklists. Refused if any file is missing or changed. */
export async function importBundle(ref: string) {
  const v = await verifyBundle(ref); if (!v.ok) throw new Error(`Not imported: ${v.verdict} Missing: ${v.missing.slice(0, 5).join(', ') || 'none'}; changed: ${v.changed.slice(0, 5).join(', ') || 'none'}.`);
  const capName = v.manifest.name || basename(v.folder); let dest = join(capturesDir(), capName), i = 2; while (existsSync(dest)) dest = join(capturesDir(), `${capName}-${i++}`);
  cpSync(join(v.folder, 'capture'), dest, { recursive: true }); cpSync(join(v.folder, 'standin'), join(dest, 'standin'), { recursive: true });
  const cap = JSON.parse(readFileSync(join(dest, 'capture.json'), 'utf8')); cap.folder = dest; cap.importedFrom = { bundle: v.folder, made: v.made }; writeFileSync(join(dest, 'capture.json'), JSON.stringify(cap, null, 1));
  const imported: string[] = [];
  for (const n of v.ledgers) {
    const src = join(v.folder, 'ledgers', `${n}.json`); if (!existsSync(src)) continue; const l = JSON.parse(readFileSync(src, 'utf8')) as Ledger;
    let name = `${l.name}-imported`, k = 2; while (existsSync(join(ledgersDir(), name))) name = `${l.name}-imported-${k++}`;
    l.name = name; l.source = { ...l.source, ref: join(dest, 'capture.json'), sha256: sha(join(dest, 'capture.json')) };
    mkdirSync(join(ledgersDir(), name), { recursive: true }); writeFileSync(join(ledgersDir(), name, 'ledger.json'), JSON.stringify(l, null, 1)); imported.push(name);
  }
  return { capture: basename(dest), folder: dest, ledgers: imported, verdict: v.verdict, site: v.site, captured: v.captured };
}
export function listBundles() {
  const d = bundlesDir(); if (!existsSync(d)) return [];
  return readdirSync(d).filter((n) => existsSync(join(d, n, 'MANIFEST.json'))).map((n) => { const m = JSON.parse(readFileSync(join(d, n, 'MANIFEST.json'), 'utf8')) as BundleManifest; return { name: n, folder: join(d, n), zip: existsSync(join(d, `${n}.zip`)) ? join(d, `${n}.zip`) : undefined, site: m.site, captured: m.captured, made: m.made, files: m.files.length, tasks: m.tasks.length }; }).sort((a, b) => b.made.localeCompare(a.made));
}
