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
 * Software packages read without installing, restoring or contacting anything: Debian .deb (control fields,
 * maintainer scripts, files), VS Code .vsix (identity, activation, what it adds), NuGet .nupkg (identity,
 * dependency groups, frameworks), Maven POM / Gradle module metadata (coordinates, dependencies, variants) and OCI
 * image layouts (indexes, manifests, config, layers, blob digests checked).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { readZip, readZipEntry, type ZipEntry } from '../electron/deeplens/plugins/zip-entries';

// ── Small readers ──────────────────────────────────────────────────────────────

export interface TarEntry { name: string; size: number; type: 'file' | 'folder' | 'link' | 'symlink' | 'other'; mode: string; linkTo?: string; offset: number }
/** A tar archive's entries (ustar, GNU long names, pax paths). */
export function tarEntries(b: Buffer, max = 200_000): TarEntry[] {
  const out: TarEntry[] = []; let off = 0, longName: string | undefined, longLink: string | undefined, paxPath: string | undefined;
  const str = (o: number, n: number) => { const e = b.indexOf(0, o); return b.toString('utf8', o, e === -1 || e > o + n ? o + n : e); };
  const oct = (o: number, n: number) => { if (b[o] & 0x80) { let v = 0; for (let i = 1; i < n; i++) v = v * 256 + b[o + i]; return v; } return parseInt(str(o, n).trim() || '0', 8) || 0; };
  while (off + 512 <= b.length && out.length < max) {
    if (b[off] === 0) break;
    const size = oct(off + 124, 12), flag = String.fromCharCode(b[off + 156] || 48), prefix = b.toString('latin1', off + 257, off + 263).startsWith('ustar') ? str(off + 345, 155) : '';
    const data = off + 512;
    if (flag === 'L') longName = b.toString('utf8', data, data + size).replace(/\0+$/, '');
    else if (flag === 'K') longLink = b.toString('utf8', data, data + size).replace(/\0+$/, '');
    else if (flag === 'x') { const m = /(?:^|\n)\d+ path=([^\n]*)/.exec(b.toString('utf8', data, data + size)); paxPath = m?.[1]; }
    else if (flag !== 'g') {
      const name = paxPath ?? longName ?? (prefix ? `${prefix}/${str(off, 100)}` : str(off, 100));
      out.push({ name, size, mode: (oct(off + 100, 8) & 0o7777).toString(8), offset: data, type: flag === '0' || flag === '\0' || flag === '7' ? 'file' : flag === '5' ? 'folder' : flag === '1' ? 'link' : flag === '2' ? 'symlink' : 'other', ...(flag === '1' || flag === '2' ? { linkTo: longLink ?? str(off + 157, 100) } : {}) });
      longName = longLink = paxPath = undefined;
    }
    off = data + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** gzip, xz, zstd, bzip2 or plain, by the first bytes. */
export function decompress(b: Buffer): Buffer {
  if (b[0] === 0x1f && b[1] === 0x8b) return gunzipSync(b, { maxOutputLength: 2 * 1024 ** 3 });
  const tool = b.toString('latin1', 0, 6) === '\xfd7zXZ\x00' ? ['xz', ['-dc']] : b.readUInt32LE(0) === 0xfd2fb528 ? ['zstd', ['-dc']] : b.toString('latin1', 0, 3) === 'BZh' ? ['bzip2', ['-dc']] : null;
  if (!tool) return b;
  const r = spawnSync(tool[0] as string, tool[1] as string[], { input: b, maxBuffer: 2 * 1024 ** 3 });
  if (r.status !== 0) throw new Error(`Could not unpack with ${tool[0]} (${r.stderr?.toString().trim() || r.error?.message || 'not installed?'}).`);
  return r.stdout;
}

/** The members of a Unix ar archive (what a .deb is). */
export function arMembers(b: Buffer): { name: string; size: number; offset: number }[] {
  if (b.toString('latin1', 0, 8) !== '!<arch>\n') throw new Error('Not an ar archive (a .deb starts with !<arch>).');
  const out: { name: string; size: number; offset: number }[] = []; let off = 8;
  while (off + 60 <= b.length) { const name = b.toString('latin1', off, off + 16).trim().replace(/\/$/, ''); const size = parseInt(b.toString('latin1', off + 48, off + 58).trim(), 10) || 0; out.push({ name, size, offset: off + 60 }); off += 60 + size + (size % 2); }
  return out;
}

/** Text of each <name>…</name> in XML (namespaces ignored); good enough for package manifests. */
const xmlAll = (x: string, name: string) => [...x.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}(\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'g'))].map((m) => ({ attrs: m[1] ?? '', body: m[2] }));
const xmlText = (x: string, name: string) => { const v = xmlAll(x, name)[0]?.body; return v === undefined ? null : v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim(); };
const attr = (a: string, k: string) => new RegExp(`\\b${k}\\s*=\\s*"([^"]*)"`).exec(a)?.[1] ?? null;
const selfTags = (x: string, name: string) => [...x.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b([^>]*?)/?>`, 'g'))].map((m) => m[1]);
const page = <T>(list: T[], o: { offset?: number; limit?: number }) => { const offset = Math.max(0, o.offset ?? 0), limit = Math.min(5000, Math.max(1, o.limit ?? 300)); return { offset, total: list.length, items: list.slice(offset, offset + limit) }; };
const zipText = (path: string, entries: ZipEntry[], name: string, limit = 8 * 1024 * 1024) => { const e = entries.find((x) => x.name === name || x.name.toLowerCase() === name.toLowerCase()); return e ? readZipEntry(path, e, limit).toString('utf8') : null; };

// ── Debian .deb ────────────────────────────────────────────────────────────────

export function inspectDeb(path: string, o: { query?: string; offset?: number; limit?: number } = {}) {
  const b = readFileSync(path); const members = arMembers(b);
  const control = members.find((m) => m.name.startsWith('control.tar')), data = members.find((m) => m.name.startsWith('data.tar'));
  if (!control) throw new Error('No control.tar in this .deb.');
  const ct = decompress(b.subarray(control.offset, control.offset + control.size)); const ce = tarEntries(ct);
  const read = (n: string) => { const e = ce.find((x) => x.name.replace(/^\.\//, '') === n && x.type === 'file'); return e ? ct.toString('utf8', e.offset, e.offset + e.size) : null; };
  const fields: Record<string, string> = {}; let last = '';
  for (const line of (read('control') ?? '').split('\n')) { const m = /^([A-Za-z0-9-]+):\s?(.*)$/.exec(line); if (m) { last = m[1]; fields[last] = m[2]; } else if (/^\s/.test(line) && last) fields[last] += `\n${line.trim() === '.' ? '' : line.trim()}`; }
  const scripts = ['preinst', 'postinst', 'prerm', 'postrm', 'config', 'triggers', 'templates'].flatMap((n) => { const t = read(n); if (t === null) return [];
    const lines = t.split('\n'); return [{ name: n, bytes: Buffer.byteLength(t), lines: lines.length, interpreter: /^#!\s*(\S+)/.exec(lines[0])?.[1] ?? null, runs: [...new Set((t.match(/\b(systemctl|update-alternatives|adduser|useradd|groupadd|chown|chmod|ldconfig|deb-systemd-helper|dpkg-maintscript-helper|curl|wget|update-rc\.d|setcap|modprobe|depmod|update-initramfs)\b/g) ?? []))] }]; });
  const conffiles = (read('conffiles') ?? '').split('\n').filter(Boolean); const md5 = (read('md5sums') ?? '').split('\n').filter(Boolean).length;
  let files: TarEntry[] = []; let dataNote: string | null = null;
  if (data) { try { files = tarEntries(decompress(b.subarray(data.offset, data.offset + data.size))); } catch (err) { dataNote = (err as Error).message; } }
  const q = (o.query ?? '').toLowerCase(); const list = files.filter((f) => f.type !== 'folder').map((f) => ({ path: f.name.replace(/^\.\//, '/'), size: f.size, type: f.type, mode: f.mode, ...(f.linkTo ? { linkTo: f.linkTo } : {}) })).filter((f) => !q || f.path.toLowerCase().includes(q));
  const setuid = list.filter((f) => /^[4-7]/.test(f.mode.padStart(4, '0')) && f.mode.length >= 4).map((f) => f.path);
  const p = page(list, o);
  return { format: members.find((m) => m.name === 'debian-binary') ? b.toString('latin1', members.find((m) => m.name === 'debian-binary')!.offset, members.find((m) => m.name === 'debian-binary')!.offset + 4).trim() : null,
    package: fields.Package ?? null, version: fields.Version ?? null, architecture: fields.Architecture ?? null, maintainer: fields.Maintainer ?? null, homepage: fields.Homepage ?? null,
    description: fields.Description ?? null, depends: (fields.Depends ?? '').split(',').map((x) => x.trim()).filter(Boolean), preDepends: (fields['Pre-Depends'] ?? '').split(',').map((x) => x.trim()).filter(Boolean),
    recommends: (fields.Recommends ?? '').split(',').map((x) => x.trim()).filter(Boolean), installedSizeKb: Number(fields['Installed-Size']) || null, fields,
    members: members.map((m) => ({ name: m.name, size: m.size })), maintainerScripts: scripts, conffiles, md5sums: md5, setuidOrSetgid: setuid,
    files: { ...p, items: p.items }, totalBytes: list.reduce((a, f) => a + f.size, 0), notes: [...(dataNote ? [`Files not listed: ${dataNote}`] : []), 'Nothing was installed and no maintainer script was run.'] };
}

// ── VS Code .vsix ──────────────────────────────────────────────────────────────

export function inspectVsix(path: string, o: { offset?: number; limit?: number } = {}) {
  const z = readZip(path); const pj = zipText(path, z.entries, 'extension/package.json'); if (!pj) throw new Error('No extension/package.json: not a VS Code extension.');
  const p = JSON.parse(pj) as Record<string, unknown>; const contributes = (p.contributes ?? {}) as Record<string, unknown>;
  const manifest = zipText(path, z.entries, 'extension.vsixmanifest') ?? '';
  const identity = selfTags(manifest, 'Identity')[0] ?? '';
  const count = (v: unknown) => Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v as object).length : 1;
  const natives = z.entries.filter((e) => /\.(node|dll|so|dylib|exe)$/i.test(e.name)).map((e) => e.name);
  return { id: `${p.publisher ?? '?'}.${p.name ?? '?'}`, name: p.name ?? null, displayName: p.displayName ?? null, publisher: p.publisher ?? null, version: p.version ?? null, description: p.description ?? null,
    engine: (p.engines as Record<string, string> | undefined)?.vscode ?? null, main: p.main ?? null, browser: p.browser ?? null, activationEvents: (p.activationEvents as string[] | undefined) ?? [],
    contributes: Object.fromEntries(Object.entries(contributes).map(([k, v]) => [k, count(v)])), commands: ((contributes.commands as { command: string; title?: string }[] | undefined) ?? []).slice(0, 200).map((c) => ({ command: c.command, title: c.title ?? null })),
    extensionDependencies: (p.extensionDependencies as string[] | undefined) ?? [], extensionPack: (p.extensionPack as string[] | undefined) ?? [], dependencies: Object.keys((p.dependencies as object | undefined) ?? {}),
    capabilities: p.capabilities ?? null, manifestIdentity: identity ? { id: attr(identity, 'Id'), version: attr(identity, 'Version'), publisher: attr(identity, 'Publisher'), targetPlatform: attr(identity, 'TargetPlatform') } : null,
    signed: z.entries.some((e) => /\.signature\.p7s$|^\.signature/.test(e.name)), nativeCode: natives,
    files: page(z.entries.map((e) => ({ path: e.name, size: e.size })), o), totalBytes: z.entries.reduce((a, e) => a + e.size, 0), notes: ['Nothing was installed and nothing was fetched.'] };
}

// ── NuGet .nupkg ───────────────────────────────────────────────────────────────

export function inspectNupkg(path: string, o: { offset?: number; limit?: number } = {}) {
  const z = readZip(path); const ns = z.entries.find((e) => /^[^/]+\.nuspec$/i.test(e.name)); if (!ns) throw new Error('No .nuspec at the top: not a NuGet package.');
  const x = readZipEntry(path, ns, 4 * 1024 * 1024).toString('utf8'); const meta = xmlAll(x, 'metadata')[0]?.body ?? x;
  const deps = xmlAll(meta, 'dependencies')[0]?.body ?? '';
  const groups = xmlAll(deps, 'group').map((g) => ({ targetFramework: attr(g.attrs, 'targetFramework'), dependencies: selfTags(g.body, 'dependency').map((d) => ({ id: attr(d, 'id'), version: attr(d, 'version'), exclude: attr(d, 'exclude') })) }));
  const flat = groups.length ? [] : selfTags(deps, 'dependency').map((d) => ({ id: attr(d, 'id'), version: attr(d, 'version'), exclude: attr(d, 'exclude') }));
  const frameworks = [...new Set(z.entries.map((e) => /^(?:lib|ref|runtimes\/[^/]+\/lib)\/([^/]+)\//i.exec(e.name)?.[1]).filter(Boolean) as string[])];
  return { id: xmlText(meta, 'id'), version: xmlText(meta, 'version'), authors: xmlText(meta, 'authors'), owners: xmlText(meta, 'owners'), description: xmlText(meta, 'description'), license: xmlText(meta, 'license') ?? xmlText(meta, 'licenseUrl'),
    projectUrl: xmlText(meta, 'projectUrl'), repository: selfTags(meta, 'repository').map((r) => ({ type: attr(r, 'type'), url: attr(r, 'url'), commit: attr(r, 'commit') }))[0] ?? null, tags: xmlText(meta, 'tags'),
    dependencyGroups: groups.length ? groups : flat.length ? [{ targetFramework: null, dependencies: flat }] : [], frameworkAssemblies: selfTags(meta, 'frameworkAssembly').map((f) => attr(f, 'assemblyName')),
    frameworks, runtimes: [...new Set(z.entries.map((e) => /^runtimes\/([^/]+)\//.exec(e.name)?.[1]).filter(Boolean) as string[])], tools: z.entries.some((e) => /^tools\//.test(e.name)),
    scripts: z.entries.filter((e) => /^tools\/.*\.ps1$/i.test(e.name)).map((e) => e.name), signed: z.entries.some((e) => e.name === '.signature.p7s'),
    files: page(z.entries.map((e) => ({ path: e.name, size: e.size })), o), notes: ['Nothing was restored and nothing was fetched.'] };
}

// ── Maven POM / Gradle module metadata ─────────────────────────────────────────

export function inspectMavenGradle(path: string) {
  const t = readFileSync(path, 'utf8');
  if (/^\s*\{/.test(t)) {
    const j = JSON.parse(t) as { formatVersion?: string; component?: Record<string, string>; createdBy?: Record<string, Record<string, string>>; variants?: { name: string; attributes?: Record<string, unknown>; dependencies?: { group: string; module: string; version?: Record<string, string> }[]; files?: { name: string; size?: number; sha256?: string }[]; 'available-at'?: Record<string, string> }[] };
    if (!j.component || !j.variants) throw new Error('Not Gradle module metadata (no component or variants).');
    return { kind: 'Gradle module metadata', formatVersion: j.formatVersion ?? null, group: j.component.group, module: j.component.module, version: j.component.version, createdBy: j.createdBy?.gradle?.version ?? null,
      variants: j.variants.map((v) => ({ name: v.name, attributes: v.attributes ?? {}, availableAt: v['available-at'] ?? null, dependencies: (v.dependencies ?? []).map((d) => ({ group: d.group, module: d.module, version: d.version?.requires ?? d.version?.strictly ?? d.version?.prefers ?? null })), files: (v.files ?? []).map((f) => ({ name: f.name, size: f.size ?? null, sha256: f.sha256 ?? null })) })) };
  }
  if (!/<project[\s>]/.test(t)) throw new Error('Not a Maven POM (no <project>) or Gradle module metadata.');
  const noDeps = t.replace(/<dependencyManagement>[\s\S]*?<\/dependencyManagement>/g, '').replace(/<build>[\s\S]*?<\/build>/g, '').replace(/<profiles>[\s\S]*?<\/profiles>/g, '');
  const top = noDeps.replace(/<parent>[\s\S]*?<\/parent>/, '').replace(/<dependencies>[\s\S]*?<\/dependencies>/g, '');
  const dep = (d: string) => ({ groupId: xmlText(d, 'groupId'), artifactId: xmlText(d, 'artifactId'), version: xmlText(d, 'version'), scope: xmlText(d, 'scope') ?? 'compile', optional: xmlText(d, 'optional') === 'true', type: xmlText(d, 'type') });
  const parent = xmlAll(t, 'parent')[0]?.body;
  return { kind: 'Maven POM', groupId: xmlText(top, 'groupId') ?? (parent ? xmlText(parent, 'groupId') : null), artifactId: xmlText(top, 'artifactId'), version: xmlText(top, 'version') ?? (parent ? xmlText(parent, 'version') : null),
    packaging: xmlText(top, 'packaging') ?? 'jar', name: xmlText(top, 'name'), description: xmlText(top, 'description'), url: xmlText(top, 'url'),
    parent: parent ? { groupId: xmlText(parent, 'groupId'), artifactId: xmlText(parent, 'artifactId'), version: xmlText(parent, 'version') } : null,
    dependencies: xmlAll(xmlAll(noDeps.replace(/<parent>[\s\S]*?<\/parent>/, ''), 'dependencies')[0]?.body ?? '', 'dependency').map((d) => dep(d.body)),
    managedDependencies: xmlAll(xmlAll(xmlAll(t, 'dependencyManagement')[0]?.body ?? '', 'dependencies')[0]?.body ?? '', 'dependency').map((d) => dep(d.body)),
    modules: xmlAll(xmlAll(t, 'modules')[0]?.body ?? '', 'module').map((m) => m.body.trim()), licenses: xmlAll(t, 'license').map((l) => xmlText(l.body, 'name')),
    repositories: xmlAll(t, 'repository').map((r) => ({ id: xmlText(r.body, 'id'), url: xmlText(r.body, 'url') })), plugins: xmlAll(xmlAll(t, 'build')[0]?.body ?? '', 'plugin').map((p) => `${xmlText(p.body, 'groupId') ?? 'org.apache.maven.plugins'}:${xmlText(p.body, 'artifactId')}`),
    notes: ['Read as written: ${...} properties and the parent POM are not resolved; Maven was not run.'] };
}

// ── OCI image layout ───────────────────────────────────────────────────────────

export function inspectOciLayout(dir: string, o: { verify?: boolean } = {}) {
  if (!existsSync(join(dir, 'index.json'))) throw new Error('No index.json: give the folder of an OCI image layout (it holds oci-layout, index.json and blobs/).');
  const layout = existsSync(join(dir, 'oci-layout')) ? (JSON.parse(readFileSync(join(dir, 'oci-layout'), 'utf8')) as { imageLayoutVersion?: string }).imageLayoutVersion ?? null : null;
  const blobPath = (d: string) => { const [alg, hex] = d.split(':'); return join(dir, 'blobs', alg, hex); };
  const checked: { digest: string; ok: boolean | null; size: number | null }[] = []; const notes: string[] = [];
  const blob = (d: string, maxRead = 64 * 1024 * 1024) => { const p = blobPath(d); if (!existsSync(p)) { checked.push({ digest: d, ok: null, size: null }); return null; }
    const size = statSync(p).size;
    if (o.verify !== false && size <= 4 * 1024 ** 3) { const h = createHash(d.split(':')[0] === 'sha512' ? 'sha512' : 'sha256'); h.update(readFileSync(p)); checked.push({ digest: d, ok: `${d.split(':')[0]}:${h.digest('hex')}` === d, size }); }
    return size <= maxRead ? readFileSync(p) : null; };
  type Desc = { mediaType?: string; digest: string; size?: number; annotations?: Record<string, string>; platform?: { architecture?: string; os?: string; variant?: string } };
  const images: unknown[] = [];
  const walk = (descs: Desc[], depth: number) => { for (const d of descs) {
    if (depth > 4) break; const b = blob(d.digest); if (!b) { images.push({ digest: d.digest, missing: true }); continue; }
    const j = JSON.parse(b.toString('utf8')) as { manifests?: Desc[]; config?: Desc; layers?: Desc[]; mediaType?: string; annotations?: Record<string, string> };
    if (j.manifests) { walk(j.manifests, depth + 1); continue; }
    const cb = j.config ? blob(j.config.digest) : null; const c = cb ? JSON.parse(cb.toString('utf8')) as { architecture?: string; os?: string; created?: string; config?: Record<string, unknown>; history?: { created_by?: string; empty_layer?: boolean }[]; rootfs?: { diff_ids?: string[] } } : null;
    for (const l of j.layers ?? []) blob(l.digest, 0);
    images.push({ manifest: d.digest, mediaType: j.mediaType ?? d.mediaType ?? null, platform: d.platform ?? (c ? { architecture: c.architecture, os: c.os } : null), refName: d.annotations?.['org.opencontainers.image.ref.name'] ?? null,
      annotations: { ...(d.annotations ?? {}), ...(j.annotations ?? {}) }, created: c?.created ?? null,
      config: c?.config ? { entrypoint: c.config.Entrypoint ?? null, cmd: c.config.Cmd ?? null, user: c.config.User ?? null, workingDir: c.config.WorkingDir ?? null, env: c.config.Env ?? [], exposedPorts: Object.keys((c.config.ExposedPorts as object | undefined) ?? {}), labels: c.config.Labels ?? {} } : null,
      layers: (j.layers ?? []).map((l) => ({ digest: l.digest, size: l.size ?? null, mediaType: l.mediaType ?? null })), totalLayerBytes: (j.layers ?? []).reduce((a, l) => a + (l.size ?? 0), 0),
      history: (c?.history ?? []).slice(0, 200).map((h) => `${h.empty_layer ? '(no layer) ' : ''}${(h.created_by ?? '').replace(/^\/bin\/sh -c (#\(nop\) )?/, '').trim()}`) });
  } };
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as { manifests?: Desc[] };
  walk(index.manifests ?? [], 0);
  const bad = checked.filter((c) => c.ok === false).map((c) => c.digest), missing = checked.filter((c) => c.ok === null).map((c) => c.digest);
  if (o.verify === false) notes.push('Blob digests were not checked.');
  notes.push('Layers were not unpacked and no registry was contacted.');
  return { folder: dir, name: basename(dir), imageLayoutVersion: layout, images, blobs: { checked: checked.filter((c) => c.ok !== null).length, wrongDigest: bad, missing }, notes };
}
