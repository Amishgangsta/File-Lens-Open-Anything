/**
 * Java archives and class files from disk, and Java source for one class through Vineflower
 * (run locally, no shell). Nothing from the archive is run.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { analyzeJar, parseClass, type JarReport } from '../src/core/java';
import { readFileSync as rawRead } from './rawFs';

const MAX_CLASSES = 50_000;

async function openJar(path: string): Promise<JSZip> {
  return JSZip.loadAsync(rawRead(path));
}

export async function inspectJava(path: string): Promise<JarReport & { kind: 'jar' | 'class' }> {
  const bytes = new Uint8Array(rawRead(path));
  if (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe) {
    return { kind: 'class', ...analyzeJar([{ path, bytes }]) };
  }
  const zip = await JSZip.loadAsync(bytes);
  const classEntries = Object.values(zip.files).filter((f) => !f.dir && f.name.endsWith('.class') && !f.name.startsWith('META-INF/versions/'));
  const files: Array<{ path: string; bytes: Uint8Array }> = [];
  for (const f of classEntries.slice(0, MAX_CLASSES)) files.push({ path: f.name, bytes: await f.async('uint8array') });
  const mf = zip.file('META-INF/MANIFEST.MF');
  const report = analyzeJar(files, mf ? await mf.async('string') : undefined);
  if (classEntries.length > MAX_CLASSES) report.failed.push(`Only the first ${MAX_CLASSES} of ${classEntries.length} classes were read.`);
  return { kind: 'jar', ...report };
}

export function findVineflower(): string | null {
  for (const d of ['/opt/re-tools', join(homedir(), 'tools'), join(homedir(), '.local', 'share')]) {
    try { const f = readdirSync(d).filter((n) => /^vineflower.*\.jar$/i.test(n)).sort().pop(); if (f) return join(d, f); } catch { /* not there */ }
  }
  return null;
}

export const javaCacheRoot = () => join(homedir(), 'Documents', 'File Lens', 'Java source cache');

/** Java source of one class (with its inner classes) from a JAR or a .class file. */
export async function javaSource(opts: { path: string; sha256: string; className: string; vineflower: string; cacheRoot?: string }): Promise<{ className: string; code: string; cached: boolean }> {
  const top = opts.className.split('$')[0];
  if (!/^[\w.$-]{1,400}$/.test(top)) throw new Error('Bad class name.');
  if (!/^[0-9a-f]{64}$/.test(opts.sha256)) throw new Error('Bad SHA-256.');
  const dir = join(opts.cacheRoot ?? javaCacheRoot(), opts.sha256);
  const cacheFile = join(dir, `${top}.java`);
  if (existsSync(cacheFile)) return { className: top, code: readFileSync(cacheFile, 'utf8'), cached: true };
  const work = mkdtempSync(join(tmpdir(), 'fl-java-'));
  try {
    const input = join(work, 'in'), output = join(work, 'out');
    mkdirSync(input); mkdirSync(output);
    const internal = top.replace(/\./g, '/');
    const bytes = rawRead(opts.path);
    const names: string[] = [];
    if (bytes[0] === 0xca && bytes[1] === 0xfe) {
      writeFileSync(join(input, `${internal.split('/').pop()}.class`), bytes);
      names.push(`${internal.split('/').pop()}.class`);
    } else {
      const zip = await openJar(opts.path);
      for (const f of Object.values(zip.files)) {
        if (f.dir || !(f.name === `${internal}.class` || f.name.startsWith(`${internal}$`))) continue;
        const local = f.name.split('/').pop()!;
        writeFileSync(join(input, local), await f.async('nodebuffer'));
        names.push(local);
      }
    }
    if (!names.length) throw new Error(`No class named ${top}.`);
    await new Promise<void>((resolve, reject) => {
      execFile('java', ['-jar', opts.vineflower, '--silent', ...names.map((n) => join(input, n)), output], { timeout: 180_000, maxBuffer: 64 << 20 }, (err, _o, stderr) => (err ? reject(new Error(`Vineflower failed: ${(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`)) : resolve()));
    });
    const produced = readdirSync(output, { recursive: true }).map(String).filter((n) => n.endsWith('.java'));
    const main = produced.find((n) => n.endsWith(`${internal.split('/').pop()}.java`)) ?? produced[0];
    if (!main) throw new Error('Vineflower produced no source.');
    const code = readFileSync(join(output, main), 'utf8');
    mkdirSync(dir, { recursive: true });
    writeFileSync(cacheFile, code);
    return { className: top, code, cached: false };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export { parseClass };
