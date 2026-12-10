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
 * Full Android decompile with jadx into the case's work folder. If you give the mapping.txt your
 * own release build wrote (settings.mapping), names come back as in your source.
 */
import { writeFileSync, readFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { which, runTool, listFilesRec } from '../core/tools';
export { listFilesRec };
import { proguardToTiny } from '../core/proguard';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

export const androidDecompile: Plugin = {
  id: 'android-decompile',
  name: 'Android decompile',
  version: '0.1.0',
  describes: 'The app turned back into readable Java code with jadx, saved in the case. With your own build\'s mapping.txt, class and method names are restored to the ones in your source.',
  auto: false,
  handles: (t) => t.head.length >= 4 && t.head.readUInt32LE(0) === 0x04034b50 && (/\.(apk|aab|jar)$/i.test(t.ref.name) || t.head.includes(Buffer.from('AndroidManifest.xml'))),
  async run(t, ctx) {
    const jadx = typeof ctx.settings.jadx === 'string' ? ctx.settings.jadx : which('jadx');
    if (!jadx) return { evidence: [], summary: '', skipped: 'jadx not installed' };
    const out = join(ctx.workDir, 'out');
    rmSync(out, { recursive: true, force: true });
    const args = ['-d', out, '--log-level', 'error', '-j', String(ctx.settings.threads ?? 2)];
    const ev: Evidence[] = [];
    const mk = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'android-decompile', e);
    if (typeof ctx.settings.mapping === 'string') {
      const text = readFileSync(ctx.settings.mapping, 'utf8');
      const tiny = proguardToTiny(text);
      const tp = join(ctx.workDir, 'mapping.tiny');
      writeFileSync(tp, tiny.tiny);
      args.push('--mappings-path', tp);
      ev.push(mk({ operation: 'name-map', observation: `Used the build's mapping.txt: ${tiny.classes} classes listed, ${tiny.renamed} renamed back to source names`, source: ctx.settings.mapping, confidence: 'derived' }));
    } else if (ctx.settings.deobf) args.push('--deobf');
    if (ctx.settings.noResources) args.push('--no-res');
    args.push(t.casePath);
    const r = await runTool(jadx, args, { timeoutMs: Number(ctx.settings.timeoutMs ?? 45 * 60000) });
    writeFileSync(join(ctx.workDir, 'jadx.log'), `${jadx} ${args.join(' ')}\nexit ${r.code}\n${r.stdout}\n${r.stderr}`);
    const files = listFilesRec(join(out, 'sources'));
    if (!files.length) throw new Error(`jadx produced no source (exit ${r.code}): ${r.stderr.trim().slice(-300)}`);
    const errs = /finished with errors, count: (\d+)/.exec(r.stdout + r.stderr)?.[1];
    const pkgs = new Map<string, number>();
    for (const f of files) {
      const parts = relative(join(out, 'sources'), f).split(sep);
      const key = parts.slice(0, Math.min(3, parts.length - 1)).join('.') || '(default package)';
      pkgs.set(key, (pkgs.get(key) ?? 0) + 1);
    }
    const top = [...pkgs].sort((a, b) => b[1] - a[1]);
    ev.push(mk({ operation: 'decompiled', observation: `Decompiled to ${files.length} source files in ${top.length} package groups${errs ? `; jadx could not fully decompile ${errs} methods` : ''}`, source: out, confidence: 'derived' }));
    ev.push(mk({ operation: 'packages', observation: `Largest package groups: ${top.slice(0, 12).map(([k, n]) => `${k} (${n})`).join(', ')}`, source: join(out, 'sources'), confidence: 'derived' }));
    const resDir = join(out, 'resources');
    if (existsSync(resDir)) ev.push(mk({ operation: 'resources', observation: `Resources decoded: ${listFilesRec(resDir).length} files (strings, layouts, network config, ...)`, source: resDir, confidence: 'derived' }));
    writeFileSync(join(ctx.workDir, 'summary.json'), JSON.stringify({ files: files.length, packages: Object.fromEntries(top), errors: errs ? Number(errs) : 0, out, bytes: files.reduce((s, f) => s + statSync(f).size, 0) }, null, 1));
    return { evidence: ev, summary: `${files.length} source files` };
  },
};
