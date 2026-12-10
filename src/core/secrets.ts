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
 * Patterns for secrets that should not ship inside an app or a website: API keys, tokens and
 * private keys. Shared by the APK analyser and the website inspector.
 */

export type SecretPattern = { id: string; label: string; severity: 'high' | 'medium'; re: RegExp };

export const SECRET_PATTERNS: SecretPattern[] = [
  { id: 'firebase-key',   label: 'Firebase API key',              severity: 'high',   re: /AIzaSy[0-9A-Za-z_-]{33}/ },
  { id: 'aws-key-id',     label: 'AWS access key ID',             severity: 'high',   re: /AKIA[0-9A-Z]{16}/ },
  { id: 'stripe-secret',  label: 'Stripe secret key',             severity: 'high',   re: /sk_live_[0-9a-zA-Z]{24,}/ },
  { id: 'stripe-pub',     label: 'Stripe publishable key',        severity: 'medium', re: /pk_live_[0-9a-zA-Z]{24,}/ },
  { id: 'twilio-sid',     label: 'Twilio account SID',            severity: 'high',   re: /\bAC[a-f0-9]{32}\b/ },
  { id: 'sendgrid',       label: 'SendGrid API key',              severity: 'high',   re: /SG\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]{43}/ },
  { id: 'google-oauth',   label: 'Google OAuth client secret',    severity: 'high',   re: /GOCSPX-[a-zA-Z0-9_-]{28}/ },
  { id: 'pem-key',        label: 'Embedded PEM private key',      severity: 'high',   re: /-----BEGIN (?:RSA |EC |DSA )?PRIVATE KEY-----/ },
  { id: 'jwt',            label: 'Hardcoded JWT token',           severity: 'high',   re: /eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/ },
  { id: 'github-pat',     label: 'GitHub personal access token',  severity: 'high',   re: /(?<![A-Za-z0-9_])gh[pousr]_[A-Za-z0-9]{36}(?![A-Za-z0-9_])/ },
  { id: 'generic-cred',   label: 'Possible hardcoded credential', severity: 'medium', re: /(?:password|passwd|secret|api[_\s-]?key|auth[_\s-]?token|private[_\s-]?key|access[_\s-]?key)\s*[:=]\s*["']?\S{6,}/i },
];

function shannonEntropy(s: string): number {
  const freq = new Map<string, number>();
  for (const c of s) freq.set(c, (freq.get(c) ?? 0) + 1);
  let e = 0;
  for (const count of freq.values()) { const p = count / s.length; e -= p * Math.log2(p); }
  return e;
}

export function isHighEntropySecret(s: string): boolean {
  if (s.length < 32 || s.length > 200) return false;
  if (!/^[A-Za-z0-9+/=_-]+$/.test(s)) return false;
  if (shannonEntropy(s) < 4.2) return false;
  if (s.startsWith('com.') || s.startsWith('android.') || s.startsWith('java.') || s.startsWith('http')) return false;
  if (/^[a-z]+$/.test(s)) return false; // all lowercase = likely plain text
  return true;
}


export type SecretHit = { patternId: string; label: string; severity: 'high' | 'medium'; match: string; index: number };

/** Finds every secret-pattern match in a text (at most `max`). */
export function scanSecrets(text: string, max = 50): SecretHit[] {
  const hits: SecretHit[] = [];
  for (const p of SECRET_PATTERNS) {
    const re = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : p.re.flags + 'g');
    for (const m of text.matchAll(re)) {
      hits.push({ patternId: p.id, label: p.label, severity: p.severity, match: m[0].slice(0, 300), index: m.index ?? 0 });
      if (hits.length >= max) return hits;
    }
  }
  return hits;
}
