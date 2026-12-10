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
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { arMembers, inspectDeb, inspectMavenGradle, inspectNupkg, inspectOciLayout, inspectVsix, tarEntries } from './packages';

const dir = mkdtempSync(join(tmpdir(), 'fl-pkg-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
/** A stored (uncompressed) zip, enough for package tests. */
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), n = Buffer.from(name), crc = crc32(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, n, data); central.push(c, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
/** A tar with plain files. */
function tar(files: Record<string, string>): Buffer {
  const out: Buffer[] = [];
  for (const [name, text] of Object.entries(files)) { const h = Buffer.alloc(512); h.write(name, 0); h.write('0000755\0', 100); h.write(`${Buffer.byteLength(text).toString(8).padStart(11, '0')}\0`, 124); h.write('0', 156); h.write('ustar\0', 257);
    let sum = 0; h.fill(' ', 148, 156); for (const x of h) sum += x; h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    const d = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512); d.write(text); out.push(h, d); }
  return Buffer.concat([...out, Buffer.alloc(1024)]);
}
const ar = (members: Record<string, Buffer>) => Buffer.concat([Buffer.from('!<arch>\n'), ...Object.entries(members).flatMap(([n, b]) => { const h = Buffer.alloc(60, ' '); h.write(n, 0); h.write(String(b.length), 48); h.write('`\n', 58); return [h, b, ...(b.length % 2 ? [Buffer.from('\n')] : [])]; })]);

describe('software packages', () => {
  it('reads a .deb: control fields, scripts and files', () => {
    const control = tar({ './control': 'Package: hello\nVersion: 1.0-1\nArchitecture: amd64\nDepends: libc6 (>= 2.34), adduser\nDescription: says hello\n longer text\n', './postinst': '#!/bin/sh\nadduser --system hello\nsystemctl enable hello\n' });
    const data = tar({ './usr/bin/hello': 'ELF', './etc/hello.conf': 'x=1' });
    const p = join(dir, 'hello.deb'); writeFileSync(p, ar({ 'debian-binary': Buffer.from('2.0\n'), 'control.tar': control, 'data.tar': data }));
    expect(arMembers(Buffer.from(ar({ a: Buffer.from('x') })))[0]).toMatchObject({ name: 'a', size: 1 });
    const r = inspectDeb(p);
    expect(r).toMatchObject({ format: '2.0', package: 'hello', version: '1.0-1', architecture: 'amd64', depends: ['libc6 (>= 2.34)', 'adduser'] });
    expect(r.maintainerScripts[0]).toMatchObject({ name: 'postinst', interpreter: '/bin/sh', runs: ['adduser', 'systemctl'] });
    expect(r.files.items.map((f) => f.path)).toEqual(['/usr/bin/hello', '/etc/hello.conf']);
    expect(tarEntries(data)).toHaveLength(2);
  });
  it('reads a .vsix and a .nupkg', () => {
    const v = join(dir, 'x.vsix'); writeFileSync(v, zip({ 'extension.vsixmanifest': '<PackageManifest><Metadata><Identity Id="tidy" Version="2.1.0" Publisher="acme" TargetPlatform="linux-x64"/></Metadata></PackageManifest>',
      'extension/package.json': JSON.stringify({ name: 'tidy', publisher: 'acme', version: '2.1.0', engines: { vscode: '^1.90.0' }, main: './out/ext.js', activationEvents: ['onLanguage:python'], contributes: { commands: [{ command: 'tidy.run', title: 'Tidy' }], configuration: { properties: {} } } }),
      'extension/bin/helper.node': 'x' }));
    expect(inspectVsix(v)).toMatchObject({ id: 'acme.tidy', engine: '^1.90.0', activationEvents: ['onLanguage:python'], contributes: { commands: 1, configuration: 1 }, nativeCode: ['extension/bin/helper.node'], manifestIdentity: { targetPlatform: 'linux-x64' } });
    const n = join(dir, 'x.nupkg'); writeFileSync(n, zip({ 'Acme.Lib.nuspec': '<?xml version="1.0"?><package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd"><metadata><id>Acme.Lib</id><version>3.0.1</version><authors>Acme</authors><dependencies><group targetFramework="net8.0"><dependency id="Newtonsoft.Json" version="13.0.3" /></group></dependencies></metadata></package>',
      'lib/net8.0/Acme.Lib.dll': 'MZ', 'lib/netstandard2.0/Acme.Lib.dll': 'MZ' }));
    const r = inspectNupkg(n); expect(r).toMatchObject({ id: 'Acme.Lib', version: '3.0.1', frameworks: ['net8.0', 'netstandard2.0'] });
    expect(r.dependencyGroups[0]).toEqual({ targetFramework: 'net8.0', dependencies: [{ id: 'Newtonsoft.Json', version: '13.0.3', exclude: null }] });
  });
  it('reads a Maven POM and Gradle module metadata', () => {
    const p = join(dir, 'x.pom'); writeFileSync(p, '<project><parent><groupId>org.acme</groupId><artifactId>parent</artifactId><version>5</version></parent><artifactId>core</artifactId><dependencies><dependency><groupId>junit</groupId><artifactId>junit</artifactId><version>4.13</version><scope>test</scope></dependency></dependencies></project>');
    expect(inspectMavenGradle(p)).toMatchObject({ groupId: 'org.acme', artifactId: 'core', version: '5', parent: { artifactId: 'parent' }, dependencies: [{ groupId: 'junit', artifactId: 'junit', scope: 'test' }] });
    const g = join(dir, 'x.module'); writeFileSync(g, JSON.stringify({ formatVersion: '1.1', component: { group: 'org.acme', module: 'core', version: '5' }, variants: [{ name: 'apiElements', attributes: { 'org.gradle.usage': 'java-api' }, dependencies: [{ group: 'com.x', module: 'y', version: { requires: '1.2' } }], files: [{ name: 'core-5.jar', size: 10 }] }] }));
    expect(inspectMavenGradle(g).variants![0]).toMatchObject({ name: 'apiElements', dependencies: [{ group: 'com.x', module: 'y', version: '1.2' }] });
  });
  it('reads an OCI image layout and checks every blob', () => {
    const o = join(dir, 'oci'); mkdirSync(join(o, 'blobs', 'sha256'), { recursive: true });
    const put = (t: string) => { const d = createHash('sha256').update(t).digest('hex'); writeFileSync(join(o, 'blobs', 'sha256', d), t); return { digest: `sha256:${d}`, size: Buffer.byteLength(t) }; };
    const layer = put('layer-bytes'); const config = put(JSON.stringify({ architecture: 'amd64', os: 'linux', config: { Entrypoint: ['/app'], User: 'app', ExposedPorts: { '8080/tcp': {} } }, history: [{ created_by: '/bin/sh -c #(nop) COPY app /app' }] }));
    const manifest = put(JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json', config, layers: [layer] }));
    writeFileSync(join(o, 'oci-layout'), '{"imageLayoutVersion":"1.0.0"}'); writeFileSync(join(o, 'index.json'), JSON.stringify({ manifests: [{ ...manifest, annotations: { 'org.opencontainers.image.ref.name': 'latest' } }] }));
    let r = inspectOciLayout(o); expect(r.blobs).toEqual({ checked: 3, wrongDigest: [], missing: [] });
    expect(r.images[0]).toMatchObject({ refName: 'latest', platform: { os: 'linux', architecture: 'amd64' }, config: { entrypoint: ['/app'], user: 'app', exposedPorts: ['8080/tcp'] }, history: ['COPY app /app'] });
    writeFileSync(join(o, 'blobs', 'sha256', layer.digest.slice(7)), 'tampered'); r = inspectOciLayout(o); expect(r.blobs.wrongDigest).toEqual([layer.digest]);
    expect(existsSync(o) && readdirSync(join(o, 'blobs', 'sha256')).length).toBe(3);
  });
});
