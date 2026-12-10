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
/** Python wheels: package name and version, dependencies, commands it installs; unpacks the code into the case. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, normalize } from 'node:path';
import { readZip, readZipEntry } from './zip-entries';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

export const pythonPackage: Plugin = {
  id: 'python-package',
  name: 'Python package',
  version: '0.1.0',
  describes: 'For a Python wheel: its name, version and Python requirement, the packages it depends on, the commands it installs, and its code unpacked into the case for reading and comparing.',
  auto: true,
  handles: (t) => /\.whl$/i.test(t.ref.name) && t.head.length >= 4 && t.head.readUInt32LE(0) === 0x04034b50,
  async run(t, ctx) {
    const { entries } = readZip(t.casePath);
    const ev: Evidence[] = [];
    const mk = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'python-package', e);
    const meta = entries.find((e) => /\.dist-info\/METADATA$/.test(e.name));
    if (meta) {
      const text = readZipEntry(t.casePath, meta).toString('utf8').split(/\r?\n\r?\n/)[0];
      const field = (k: string) => [...text.matchAll(new RegExp(`^${k}: (.*)$`, 'gm'))].map((m) => m[1].trim());
      ev.push(mk({ operation: 'package-identity', observation: `${field('Name')[0] ?? '?'} ${field('Version')[0] ?? '?'}; needs Python ${field('Requires-Python')[0] ?? '(not stated)'}`, source: meta.name }));
      const req = field('Requires-Dist');
      if (req.length) ev.push(mk({ operation: 'dependencies', observation: `Depends on ${req.length}: ${req.join('; ')}`, source: meta.name }));
      const author = [...field('Author'), ...field('Author-email')].join(', ');
      if (author) ev.push(mk({ operation: 'author', observation: `Author: ${author}`, source: meta.name }));
    }
    const eps = entries.find((e) => /\.dist-info\/entry_points\.txt$/.test(e.name));
    if (eps) {
      const lines = readZipEntry(t.casePath, eps).toString('utf8').split(/\r?\n/);
      let section = '';
      for (const l of lines) {
        const s = /^\[(.+)\]$/.exec(l.trim()); if (s) { section = s[1]; continue; }
        if (section === 'console_scripts' && l.includes('=')) ev.push(mk({ operation: 'installs-command', observation: `Installs command "${l.split('=')[0].trim()}" → ${l.split('=')[1].trim()}`, source: eps.name }));
      }
    }
    const src = join(ctx.workDir, 'source');
    let py = 0, pyc = 0;
    for (const e of entries) {
      if (e.name.endsWith('/')) continue;
      const dest = normalize(join(src, e.name));
      if (!dest.startsWith(src)) continue; // refuse ../ paths
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, readZipEntry(t.casePath, e));
      if (e.name.endsWith('.py')) py++; if (e.name.endsWith('.pyc')) pyc++;
    }
    ev.push(mk({ operation: 'unpacked', observation: `Unpacked ${entries.length} files into the case (${py} Python source, ${pyc} compiled)`, source: src, confidence: 'derived' }));
    if (pyc && !py) ev.push(mk({ operation: 'compiled-only', observation: 'Ships only compiled Python (.pyc); a decompiler (pycdc) is needed to read it — not installed yet', source: src, confidence: 'derived' }));
    return { evidence: ev, summary: `${py} .py files unpacked` };
  },
};
