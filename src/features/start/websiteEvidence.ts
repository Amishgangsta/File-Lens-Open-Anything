import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import { summariseHosts, type WebsiteCapture, type WebsiteFinding } from '../../core/website';

export function websiteEvidence(ref: TargetRef, c: WebsiteCapture, findings: WebsiteFinding[]): Evidence[] {
  const out: Evidence[] = [];
  for (const f of findings) out.push(makeEvidence(ref, 'website-inspection', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || c.startUrl, 'derived'));
  for (const p of c.pages) out.push(makeEvidence(ref, 'website-inspection', `Page ${p.status ?? '?'}: ${p.title || '(no title)'}`, p.url));
  for (const h of summariseHosts(c)) out.push(makeEvidence(ref, 'website-inspection', `${h.firstParty ? 'First-party' : 'Third-party'} host ${h.host}: ${h.requests} requests${h.tracker ? ` (${h.tracker})` : ''}`, 'network capture'));
  return out;
}

