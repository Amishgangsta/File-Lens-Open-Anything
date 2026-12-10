import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findVineflower, inspectJava, javaSource } from './javaInspect';

const VF = '/opt/re-tools/vineflower-1.12.0.jar';
const cache = mkdtempSync(join(tmpdir(), 'fl-javasrc-'));
afterAll(() => rmSync(cache, { recursive: true, force: true }));

describe.skipIf(!existsSync(VF))('Vineflower\'s own JAR', () => {
  it('reads every class (count from unzip) and the manifest', async () => {
    const listed = execFileSync('unzip', ['-Z1', VF], { encoding: 'utf8' }).split('\n').filter((n) => n.endsWith('.class') && !n.startsWith('META-INF/versions/'));
    const r = await inspectJava(VF);
    expect(r.kind).toBe('jar');
    expect(r.classes).toHaveLength(listed.length);
    expect(r.failed).toEqual([]);
    expect(r.manifest['Main-Class']).toBe('org.jetbrains.java.decompiler.main.decompiler.ConsoleDecompiler');
    expect(r.findings.map((f) => f.id)).toContain('java-reflection');
  });
  it('gives Java source for one class through Vineflower and saves it', async () => {
    const vf = findVineflower();
    expect(vf).toBe(VF);
    const opts = { path: VF, sha256: 'c'.repeat(64), className: 'org.jetbrains.java.decompiler.main.decompiler.ConsoleDecompiler', vineflower: vf!, cacheRoot: cache };
    const r = await javaSource(opts);
    expect(r.code).toContain('public class ConsoleDecompiler');
    expect((await javaSource(opts)).cached).toBe(true);
    await expect(javaSource({ ...opts, className: 'no.such.Clazz' })).rejects.toThrow('No class named');
  }, 120_000);
});
