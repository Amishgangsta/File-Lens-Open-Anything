import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { PdfReport } from '../../core/pdf';

export function pdfEvidence(ref: TargetRef, r: PdfReport): Evidence[] {
  const out = r.findings.map((f) => makeEvidence(ref, 'pdf', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 2).join(' | ') || 'PDF objects', 'derived'));
  for (const j of r.javascript.slice(0, 10)) out.push(makeEvidence(ref, 'pdf', `JavaScript in object ${j.object}: ${j.code.replace(/\s+/g, ' ').slice(0, 200)}`, `object ${j.object}`));
  out.push(makeEvidence(ref, 'pdf', `PDF ${r.version}, ${r.pages} page(s), ${r.objects} objects, ${r.objectStreams} object stream(s)${r.encrypted ? ', encrypted' : ''}`, 'PDF structure'));
  return out;
}
