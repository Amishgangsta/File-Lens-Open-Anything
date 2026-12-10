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
 * Windows programs (.exe/.dll/.sys/.efi …).
 *  - windows-program (auto): one program in detail: what it is, who signed it and whether it changed
 *    after signing, version details, build date, abilities from imported functions, packers,
 *    appended data, checksum, notable strings.
 *  - windows-scan (recipe): unpacks an installer, archive or drive image into the case and checks every
 *    Windows program inside, so changed or unsigned files stand out among the signed ones.
 * Programs are only read, never run.
 */
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { isPe, readPe, ABILITIES, PACKERS, notableStrings, type PeInfo } from '../core/pe';
import { runTool, which } from '../core/tools';
import { looksLikeDisk, tskMissing } from '../core/tsk';
import { unpackTarget, isPeFile, ARCHIVE_NAME } from '../core/unpack';
import { makeEvidence, type Evidence, type TargetRef } from '../core/evidence';
import type { Plugin } from '../core/plugins';

const MiB = 1048576;
const human = (n: number) => (n >= MiB ? `${(n / MiB).toFixed(1)} MiB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} bytes`);

export type SigResult = {
  state: 'signed-unchanged' | 'changed-after-signing' | 'unsigned' | 'signature-unreadable' | 'not-checked' | 'cut-short';
  signer?: string; issuer?: string; signedAt?: string; certValid?: string; digest?: string; note?: string;
};

const cn = (subject?: string) => (subject ? (/\/CN=([^/]+)/.exec(subject)?.[1] ?? subject).trim() : undefined);
const org = (subject?: string) => (subject ? /\/O=([^/]+)/.exec(subject)?.[1]?.trim() : undefined);

/** Signer when osslsigncode stops early (changed file): take the certificate that issued no other one in the signature. */
async function signerFromCerts(path: string): Promise<{ signer?: string; issuer?: string }> {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const d = mkdtempSync(join(tmpdir(), 'dl-sig-'));
  try {
    const x = await runTool('osslsigncode', ['extract-signature', '-pem', '-in', path, '-out', join(d, 's.pem')]);
    if (x.code !== 0 || !which('openssl')) return {};
    const r = await runTool('openssl', ['pkcs7', '-print_certs', '-in', join(d, 's.pem')]);
    const certs = [...r.stdout.matchAll(/subject=(.+)\n\s*issuer=(.+)/g)].map((m) => ({ subject: m[1].trim(), issuer: m[2].trim() }));
    const leaf = certs.find((c) => !certs.some((o) => o !== c && o.issuer === c.subject) && !/Time-?Stamp|TSA/i.test(c.subject));
    if (!leaf) return {};
    const f = (s: string) => { const c = /CN\s*=\s*([^,]+)/.exec(s)?.[1]?.trim(); const o = /O\s*=\s*([^,]+)/.exec(s)?.[1]?.trim(); return [c, o && o !== c ? o : undefined].filter(Boolean).join(', ') || s; };
    return { signer: f(leaf.subject), issuer: /CN\s*=\s*([^,]+)/.exec(leaf.issuer)?.[1]?.trim() };
  } finally { rmSync(d, { recursive: true, force: true }); }
}

/** Authenticode check with osslsigncode. The signing chain is not judged: Linux has no copy of Windows' trusted list. */
export async function signature(path: string): Promise<SigResult> {
  if (!which('osslsigncode')) return { state: 'not-checked', note: 'osslsigncode not installed (sudo apt install osslsigncode)' };
  const r = await runTool('osslsigncode', ['verify', '-CAfile', '/etc/ssl/certs/ca-certificates.crt', '-in', path], { timeoutMs: 120000 });
  const t = r.stdout + '\n' + r.stderr;
  if (/No signature found/i.test(t)) return { state: 'unsigned' };
  const cur = /Current message digest\s*:\s*([0-9A-F]+)/i.exec(t)?.[1], calc = /Calculated message digest\s*:\s*([0-9A-F]+)/i.exec(t)?.[1];
  const signerBlock = /Signer's certificate:[\s\S]*?Signer #0:\s*([\s\S]*?)(?:\n\s*\n|Message digest algorithm|Authenticated)/.exec(t)?.[1] ?? '';
  const subject = /Subject:\s*(.+)/.exec(signerBlock)?.[1], issuer = /Issuer\s*:\s*(.+)/.exec(signerBlock)?.[1];
  const nb = /notBefore\s*:\s*(.+)/.exec(signerBlock)?.[1]?.trim(), na = /notAfter\s*:\s*(.+)/.exec(signerBlock)?.[1]?.trim();
  const ts = /Timestamp time:\s*(.+)/.exec(t)?.[1]?.trim() ?? /Signing time:\s*(.+)/.exec(t)?.[1]?.trim();
  const base = {
    signer: [cn(subject), org(subject) && org(subject) !== cn(subject) ? org(subject) : undefined].filter(Boolean).join(', ') || undefined,
    issuer: cn(issuer), signedAt: ts, certValid: nb && na ? `${nb} to ${na}` : undefined, digest: cur,
  };
  if (!base.signer) Object.assign(base, await signerFromCerts(path));
  if (!cur || !calc) return { state: 'signature-unreadable', ...base, note: t.split('\n').filter((l) => /error|fail/i.test(l)).slice(0, 2).join('; ').slice(0, 200) };
  return { state: cur === calc ? 'signed-unchanged' : 'changed-after-signing', ...base };
}

export function sigText(s: SigResult): string {
  switch (s.state) {
    case 'unsigned': return 'Not signed';
    case 'cut-short': return `File is cut short (${s.note}): its signature, which sits at the end, is missing, so it cannot be judged signed or unsigned`;
    case 'not-checked': return `Signature not checked: ${s.note}`;
    case 'signature-unreadable': return `Has a signature that could not be read${s.signer ? ` (signer ${s.signer})` : ''}${s.note ? `: ${s.note}` : ''}`;
    case 'changed-after-signing': return `Signed by ${s.signer ?? 'unknown'}, but the file was CHANGED after it was signed (its fingerprint no longer matches the one in the signature)`;
    case 'signed-unchanged': return `Signed by ${s.signer ?? 'unknown'}${s.issuer ? ` (certificate from ${s.issuer})` : ''}${s.signedAt ? `, signed ${s.signedAt}` : ''}; unchanged since signing`;
  }
}

function describe(pe: PeInfo, size: number): string {
  const v = pe.version;
  const what = v.FileDescription || v.ProductName || v.OriginalFilename;
  return `Windows ${pe.dotnet ? '.NET ' : ''}${pe.kind} (${pe.subsystem}), ${pe.machine}${what ? `: "${what}"` : ''}${v.CompanyName ? ` by "${v.CompanyName}"` : ''}${v.FileVersion || v.FileVersionNumber ? `, version ${v.FileVersion || v.FileVersionNumber}` : ''}, ${human(size)}`;
}

async function examine(ref: TargetRef, plugin: string, path: string, label = ''): Promise<{ ev: Evidence[]; pe: PeInfo; sig: SigResult; flags: string[] }> {
  const b = readFileSync(path);
  const pe = readPe(b);
  let sig = await signature(path);
  if (pe.truncated && sig.state !== 'signed-unchanged') sig = { state: 'cut-short', note: `the file is ${pe.truncated.actual} bytes but its headers say ${pe.truncated.expected}` };
  const m = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(ref, plugin, { ...e, source: label ? `${label}${e.source ? '; ' + e.source : ''}` : e.source });
  const ev: Evidence[] = [];
  const flags: string[] = [];
  ev.push(m({ operation: 'windows-program', observation: describe(pe, b.length), source: 'PE headers, version information' }));
  ev.push(m({ operation: 'signature', observation: sigText(sig), source: sig.certValid ? `certificate valid ${sig.certValid}` : 'security directory' }));
  if (sig.state === 'changed-after-signing') flags.push('changed after signing');
  if (sig.state === 'unsigned') flags.push('unsigned');
  const v = pe.version;
  const vparts = Object.entries(v).filter(([k]) => !['FileDescription', 'CompanyName'].includes(k)).map(([k, x]) => `${k} "${x}"`);
  if (vparts.length) ev.push(m({ operation: 'version-info', observation: `Version details: ${vparts.join(', ')}`, source: 'version resource' }));
  if (pe.built) ev.push(m({ operation: 'build-time', observation: `Build time written in the program: ${pe.built}`, source: 'PE header', when: pe.built }));
  else if (pe.builtRaw) ev.push(m({ operation: 'build-time', observation: `Build time field holds 0x${pe.builtRaw.toString(16)} — not a real date (newer compilers write a fingerprint here instead)`, source: 'PE header' }));
  if (pe.pdb) ev.push(m({ operation: 'debug-path', observation: `Debug file path left in the program: ${pe.pdb}`, source: 'debug directory' }));
  if (pe.truncated) flags.push('cut short');
  if (pe.checksum.stored && pe.checksum.stored !== pe.checksum.computed && !pe.truncated) {
    ev.push(m({ operation: 'checksum', observation: `Header checksum 0x${pe.checksum.stored.toString(16)} does not match the file (0x${pe.checksum.computed.toString(16)}): the file was changed after it was built${sig.state === 'unsigned' ? ' (or a signature was removed)' : ''}`, source: 'PE header', confidence: 'derived' }));
    flags.push('checksum mismatch');
  }
  const packers = pe.sections.flatMap((s) => PACKERS.filter(([re]) => re.test(s.name)).map(([, n]) => `${n} (section "${s.name}")`));
  if (packers.length) { ev.push(m({ operation: 'packer', observation: `Packed or protected: ${[...new Set(packers)].join(', ')}`, source: 'section names' })); flags.push('packed'); }
  for (const s of pe.sections) {
    if (s.flags.includes('run') && s.flags.includes('write')) ev.push(m({ operation: 'section', observation: `Section "${s.name}" can be both changed and run (unusual; seen in packed or self-modifying programs)`, source: `section at byte ${s.raw}` }));
    if (s.flags.includes('run') && s.entropy >= 7.2 && s.rawSize >= 4096) { ev.push(m({ operation: 'section', observation: `Code section "${s.name}" looks random (${s.entropy.toFixed(2)} bits per byte): code is probably packed or encrypted`, source: `section at byte ${s.raw}`, confidence: 'derived' })); flags.push('packed'); }
  }
  if (pe.entrySection && pe.sections[0] && pe.entrySection !== pe.sections.find((s) => s.flags.includes('run'))?.name) ev.push(m({ operation: 'entry-point', observation: `Starts running in section "${pe.entrySection}", not the first code section (common in packed or patched programs)`, source: 'PE header', confidence: 'derived' }));
  if (pe.overlay && !(pe.overlay.size < 4096 && b.subarray(pe.overlay.offset, pe.overlay.offset + pe.overlay.size).every((x) => x === 0))) {
    const head = b.subarray(pe.overlay.offset, pe.overlay.offset + 16).toString('latin1');
    ev.push(m({ operation: 'appended-data', observation: `${human(pe.overlay.size)} of data after the program's last section${/^PK/.test(head) ? ' (a ZIP archive)' : /Nullsoft|NullsoftInst/.test(b.subarray(pe.overlay.offset, pe.overlay.offset + 64).toString('latin1')) ? ' (NSIS installer data)' : ''}; installers keep their payload here, and it is not covered by the signature`, source: `bytes ${pe.overlay.offset}..${pe.overlay.offset + pe.overlay.size - 1}` }));
  }
  const fns = pe.imports.flatMap((i) => i.functions);
  const abilities = ABILITIES.filter(([, re]) => fns.some((f) => re.test(f)));
  if (pe.imports.length) ev.push(m({ operation: 'imports', observation: `Uses ${pe.imports.length} Windows libraries, ${fns.length} functions${pe.imports.length ? `: ${pe.imports.slice(0, 12).map((i) => i.dll).join(', ')}${pe.imports.length > 12 ? ', …' : ''}` : ''}`, source: 'import directory' }));
  for (const [a, re] of abilities) ev.push(m({ operation: 'ability', observation: `Able to: ${a} — ${fns.filter((f) => re.test(f)).slice(0, 6).join(', ')}`, source: 'imported functions', confidence: 'derived' }));
  if (pe.exportCount) ev.push(m({ operation: 'exports', observation: `Offers ${pe.exportCount} functions to other programs${pe.exportName ? ` as "${pe.exportName}"` : ''}`, source: 'export directory' }));
  for (const s of notableStrings(b, 40)) ev.push(m({ operation: 'string', observation: `${s.kind}: ${s.text}`, source: 'text inside the program' }));
  return { ev, pe, sig, flags };
}

export const windowsProgram: Plugin = {
  id: 'windows-program',
  name: 'Windows program',
  version: '0.1.0',
  describes: 'What a Windows program says it is (maker, product, version, build time), who signed it and whether it was changed after signing, what it is able to do (from the Windows functions it uses), packers, data appended after it, a header checksum that no longer fits, and web addresses written inside. The program is never run. Signing chains are not judged against Windows\' trusted list, which Linux does not have.',
  auto: true,
  handles: (t) => isPe(t.head.length >= 4096 ? t.head : readFileSync(t.casePath).subarray(0, 4096)),
  async run(t) {
    const { ev, flags } = await examine(t.ref, 'windows-program', t.casePath);
    return { evidence: ev, summary: flags.length ? [...new Set(flags)].join(', ') : 'signed and unchanged' };
  },
};


export const windowsScan: Plugin = {
  id: 'windows-scan',
  name: 'Windows programs inside',
  version: '0.1.0',
  describes: 'Unpacks an installer, archive (ZIP, 7z, RAR, CAB, MSI, ISO) or drive image into the case and checks the signature of every Windows program inside. Lists the unsigned ones and the ones changed after signing, and counts the rest by signer. Nothing is installed or run.',
  auto: false,
  handles: (t) => ARCHIVE_NAME.test(t.ref.name) || /\.exe$/i.test(t.ref.name) || (!tskMissing() && looksLikeDisk(t.head, t.ref.name)) || /^(PK|7z|Rar!|MSCF|\xd0\xcf)/.test(t.head.subarray(0, 4).toString('latin1')),
  async run(t, ctx) {
    const m = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'windows-scan', e);
    const ev: Evidence[] = [];
    const u = await unpackTarget(t, ctx.workDir);
    for (const n of u.notes) ev.push(m({ operation: 'unpacked', observation: n, source: 'unpacking' }));
    const out = u.root;
    const max = Number(ctx.settings.maxPrograms ?? 5000);
    const all = u.files;
    const programs = all.filter(isPeFile);
    const bySigner = new Map<string, number>();
    const rows: string[] = ['file,sha256,state,signer,signed_at,company,product,version,flags'];
    let unsigned = 0, changed = 0, checksum = 0, cut = 0;
    for (const f of programs.slice(0, max)) {
      const rel = u.single ? t.ref.name : relative(out, f);
      let r: Awaited<ReturnType<typeof examine>>;
      try { r = await examine(t.ref, 'windows-scan', f, rel); } catch (e) { ev.push(m({ operation: 'program-error', observation: `${rel}: could not be read as a Windows program (${String(e).slice(0, 100)})`, source: rel })); continue; }
      const sha = createHash('sha256').update(readFileSync(f)).digest('hex');
      const v = r.pe.version;
      rows.push([rel, sha, r.sig.state, r.sig.signer ?? '', r.sig.signedAt ?? '', v.CompanyName ?? '', v.ProductName ?? '', v.FileVersion ?? v.FileVersionNumber ?? '', r.flags.join(' ')].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','));
      if (r.sig.state === 'signed-unchanged') bySigner.set(r.sig.signer ?? 'unknown', (bySigner.get(r.sig.signer ?? 'unknown') ?? 0) + 1);
      const claims = v.CompanyName ? ` (claims to be from "${v.CompanyName}")` : '';
      if (r.sig.state === 'changed-after-signing') { changed++; ev.push(m({ operation: 'changed-after-signing', observation: `${rel}: signed by ${r.sig.signer ?? 'unknown'} but CHANGED after signing${claims}`, source: `SHA-256 ${sha}` })); }
      else if (r.sig.state === 'unsigned') { unsigned++; ev.push(m({ operation: 'unsigned-program', observation: `${rel}: not signed${claims}${r.flags.includes('checksum mismatch') ? '; header checksum does not fit (changed after building)' : ''}${r.flags.includes('packed') ? '; packed' : ''}`, source: `SHA-256 ${sha}` })); }
      else if (r.sig.state === 'cut-short') { cut++; ev.push(m({ operation: 'cut-short', observation: `${rel}: ${sigText(r.sig)}${claims}`, source: `SHA-256 ${sha}` })); }
      else if (r.sig.state === 'signature-unreadable') ev.push(m({ operation: 'signature-unreadable', observation: `${rel}: signature present but unreadable${claims}`, source: `SHA-256 ${sha}` }));
      if (r.flags.includes('checksum mismatch')) checksum++;
      for (const e of r.ev.filter((e) => ['ability', 'string', 'packer'].includes(e.operation) && r.sig.state !== 'signed-unchanged')) ev.push(e);
    }
    writeFileSync(join(ctx.workDir, 'programs.csv'), rows.join('\n'));
    ev.unshift(m({
      operation: 'program-summary',
      observation: `${all.length} files, ${programs.length} Windows programs${programs.length > max ? ` (first ${max} checked)` : ''}: ${[...bySigner].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${n} signed by ${s}`).join(', ') || 'none signed'}; ${unsigned} not signed; ${changed} changed after signing; ${cut} cut short (cannot be judged); ${checksum} with a header checksum that does not fit. Full list: programs.csv`,
      source: 'every Windows program unpacked',
    }));
    return { evidence: ev, summary: `${programs.length} programs: ${unsigned} unsigned, ${changed} changed after signing` };
  },
};
