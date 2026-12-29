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
 * Looks for keys, tokens and passwords inside what ships: every packaged file (including compiled
 * code, where hard-coded strings stay readable) and everything other plug-ins unpacked or decompiled
 * for this target. Values are shown masked; the report never holds a full secret.
 */
import { readFileSync, statSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { readZip, readZipEntry } from './zip-entries';
import { listFilesRec } from '../core/tools';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

type Rule = { id: string; label: string; re: RegExp; note?: string; generic?: boolean };
export const RULES: Rule[] = [
  { id: 'private-key', label: 'Private key block', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g },
  { id: 'aws', label: 'AWS access key id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: 'google', label: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, note: 'Google keys in Android apps are often meant to be public (Maps/Firebase); check its restrictions in Google Cloud' },
  { id: 'github', label: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g },
  { id: 'anthropic', label: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { id: 'openai', label: 'OpenAI-style API key', re: /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{32,}/g },
  { id: 'xai', label: 'xAI API key', re: /\bxai-[A-Za-z0-9]{40,}/g },
  { id: 'slack', label: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { id: 'stripe', label: 'Stripe live key', re: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}/g },
  { id: 'jwt', label: 'JSON Web Token', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { id: 'url-credentials', label: 'Password inside a URL', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"']{1,64}:[^\s@/"']{3,64}@[^\s"']+/gi },
  { id: 'assignment', label: 'Value assigned to a key/secret/password/token name', re: /\b(?:api[_-]?key|secret|client[_-]?secret|password|passwd|auth[_-]?token|access[_-]?token)\b["']?\s*[:=]\s*["']([^"'\s]{12,})["']/gi, generic: true },
];

export function mask(v: string): string {
  return v.length <= 8 ? '*'.repeat(v.length) : `${v.slice(0, 4)}…${v.slice(-2)} (${v.length} chars)`;
}

export type Hit = { rule: Rule; value: string; where: string; line?: number };

export function scanText(text: string, where: string): Hit[] {
  const hits: Hit[] = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    for (const m of text.matchAll(rule.re)) {
      const value = rule.generic ? m[1] : m[0];
      if (rule.generic && /^(?:\$\{|%|<|\{\{|your|change|example|xxx|test|placeholder|null|none|true|false)/i.test(value)) continue;
      hits.push({ rule, value, where, line: text.slice(0, m.index).split('\n').length });
    }
  }
  return hits;
}

export const secretsScan: Plugin = {
  id: 'secrets-scan',
  name: 'Secrets',
  version: '0.1.0',
  describes: 'Keys, tokens and passwords found in what ships, including inside compiled code and decompiled output. Values are masked. A hit means "look at this", not proof that a secret leaked.',
  auto: false,
  handles: () => true,
  async run(t, ctx) {
    const hits: Hit[] = [], missed: string[] = []; // what was too large or unreadable: then finding nothing says nothing
    if (t.head.length >= 4 && t.head.readUInt32LE(0) === 0x04034b50) {
      const { entries, whole } = readZip(t.casePath, 64 * 1024 * 1024);
      if (!whole) missed.push('the end of the list of files in the archive');
      for (const e of entries) {
        if (e.name.endsWith('/') || /\.(png|jpe?g|webp|gif|ttf|otf|so|mp3|mp4|ogg)$/i.test(e.name)) continue;
        if (e.size > 32 * 1024 * 1024) { missed.push(`packaged ${e.name}`); continue; }
        try {
          const data = readZipEntry(t.casePath, e);
          if (data.length !== e.size) missed.push(`packaged ${e.name}`); // shorter or otherwise not what the list says (cut off, encrypted): not searched as a whole
          hits.push(...scanText(data.toString('latin1'), `packaged ${e.name}`));
        } catch { missed.push(`packaged ${e.name}`); }
      }
    } else if ((t.ref.size ?? 0) <= 64 * 1024 * 1024) {
      hits.push(...scanText(readFileSync(t.casePath).toString('latin1'), 'whole file'));
    } else missed.push('the file itself (over 64 MB)');
    const workRoot = dirname(ctx.workDir);
    for (const f of listFilesRec(workRoot)) {
      if (f.startsWith(ctx.workDir) || /mapping\.tiny$|jadx\.log$|entries\.json$/.test(f)) continue;
      if (statSync(f).size > 8 * 1024 * 1024) { missed.push(`derived ${relative(workRoot, f)}`); continue; }
      hits.push(...scanText(readFileSync(f).toString('latin1'), `derived ${relative(workRoot, f)}`));
    }
    const seen = new Set<string>();
    const ev: Evidence[] = [];
    for (const h of hits) {
      const key = `${h.rule.id}|${h.value}|${h.where}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ev.push(makeEvidence(t.ref, 'secrets-scan', {
        operation: `secret-${h.rule.id}`,
        observation: `${h.rule.label}: ${mask(h.value)}${h.rule.note ? ` — ${h.rule.note}` : ''}`,
        source: `${h.where}${h.line ? `, line ${h.line}` : ''}`,
        confidence: h.rule.generic ? 'derived' : 'observed',
      }));
    }
    const found = ev.length ? `${ev.length} possible secrets` : missed.length ? 'nothing found in what was searched' : 'nothing found';
    if (missed.length) ev.push(makeEvidence(t.ref, 'secrets-scan', {
      operation: 'secrets-not-searched',
      observation: `${missed.length} part(s) were not searched (too large or unreadable): ${missed.slice(0, 10).join(', ')}${missed.length > 10 ? ', …' : ''}. Secrets may be there.`,
      source: 'secrets search', confidence: 'observed',
    }));
    return { evidence: ev, summary: missed.length ? `${found}; ${missed.length} part(s) not searched` : found };
  },
};
