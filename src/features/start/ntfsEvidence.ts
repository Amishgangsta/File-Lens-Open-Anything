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
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import { fmtWhen, type NtfsStudy } from '../../core/ntfs';

const WHAT = { image: 'NTFS volume image', mft: 'NTFS master file table ($MFT)', usn: 'NTFS change journal ($UsnJrnl:$J)' };
/** Evidence for NTFS files: what the MFT holds, and what the journal says happened. */
export function ntfsEvidence(target: TargetRef, s: NtfsStudy): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'ntfs', obs, src, conf);
  const out: Evidence[] = [ev(`${WHAT[s.kind]}${s.boot ? `: ${s.boot.clusterSize}-byte clusters, serial ${s.boot.serial}` : ''}`, s.boot ? 'NTFS boot sector' : 'file header')];
  if (s.mft) {
    const files = s.mft.entries.filter((e) => !e.dir), del = s.mft.entries.filter((e) => !e.inUse);
    out.push(ev(`MFT: ${s.mft.entries.length.toLocaleString()} records (${files.length.toLocaleString()} files, ${(s.mft.entries.length - files.length).toLocaleString()} folders), ${del.length.toLocaleString()} deleted but still listed, ${s.mft.recordSize}-byte records`, '$MFT records'));
    const ads = s.mft.entries.filter((e) => e.streams.length && e.record > 26);
    if (ads.length) out.push(ev(`Hidden named streams on ${ads.length} file(s): ${ads.slice(0, 8).map((e) => `${e.path}:${e.streams.map((x) => x.name).join(',')}`).join('; ')}`, '$DATA attributes with a name'));
    const stomp = s.mft.entries.filter((e) => e.notes.length);
    if (stomp.length) out.push(ev(`${stomp.length} file(s) whose visible created time is earlier than the time NTFS recorded for the name (times may have been changed): ${stomp.slice(0, 8).map((e) => e.path).join('; ')}`, '$STANDARD_INFORMATION vs $FILE_NAME times', 'derived'));
    if (del.length) out.push(ev(`Deleted, still in the MFT: ${del.slice(0, 10).map((e) => e.path).join('; ')}${del.length > 10 ? ' …' : ''}`, 'MFT records not in use'));
  }
  const m = s.summary;
  if (m) {
    out.push(ev(`Change journal: ${m.records.toLocaleString()} records (USN version ${m.versions.join(', ')}) from ${fmtWhen(m.from)} to ${fmtWhen(m.to)}; ${m.created} created, ${m.deleted} deleted, ${m.renames.length} renamed`, 'USN records'));
    if (m.renamedTo.length) out.push(ev(`Renames that changed the extension: ${m.renamedTo.slice(0, 6).map((x) => `${x.extension} ×${x.count}`).join(', ')}${m.renamedTo[0].count >= 20 ? ' (many files given one new extension at once is how ransomware looks)' : ''}`, 'rename old/new name pairs', 'derived'));
    if (m.busiest.length) out.push(ev(`Most changed: ${m.busiest.slice(0, 5).map((b) => `${b.path} (${b.records})`).join('; ')}`, 'USN records per path', 'derived'));
  }
  for (const n of s.notes) out.push(ev(n, 'NTFS reader', 'derived'));
  return out;
}
