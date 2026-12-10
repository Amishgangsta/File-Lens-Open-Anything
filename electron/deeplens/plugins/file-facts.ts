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
/** Basic facts for every file: size, hashes, type by its first bytes, and the original's file times. */
import { statSync } from 'node:fs';
import { extname } from 'node:path';
import { makeEvidence } from '../core/evidence';
import type { Plugin } from '../core/plugins';

const MAGIC: [string, number[] | string, number][] = [
  ['ZIP archive (also APK, JAR, wheel, Office)', [0x50, 0x4b, 0x03, 0x04], 0],
  ['ZIP archive (empty)', [0x50, 0x4b, 0x05, 0x06], 0],
  ['Linux/Unix program (ELF)', [0x7f, 0x45, 0x4c, 0x46], 0],
  ['Windows program (PE/MZ)', [0x4d, 0x5a], 0],
  ['Android DEX code', 'dex\n', 0],
  ['PDF document', '%PDF', 0],
  ['PNG picture', [0x89, 0x50, 0x4e, 0x47], 0],
  ['JPEG picture', [0xff, 0xd8, 0xff], 0],
  ['GIF picture', 'GIF8', 0],
  ['gzip compressed', [0x1f, 0x8b], 0],
  ['7-Zip archive', [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], 0],
  ['RAR archive', 'Rar!', 0],
  ['SQLite database', 'SQLite format 3', 0],
  ['OLE compound file (old Office, MSI)', [0xd0, 0xcf, 0x11, 0xe0], 0],
  ['WebAssembly module', [0x00, 0x61, 0x73, 0x6d], 0],
  ['Java class file', [0xca, 0xfe, 0xba, 0xbe], 0],
  ['Mach-O program (64-bit)', [0xcf, 0xfa, 0xed, 0xfe], 0],
  ['tar archive', 'ustar', 257],
  ['ISO 9660 disk image', 'CD001', 0x8001],
  ['Drive image with a GPT partition table', 'EFI PART', 512],
  ['BitLocker-encrypted volume', '-FVE-FS-', 3],
  ['NTFS volume', 'NTFS    ', 3],
  ['exFAT volume', 'EXFAT   ', 3],
  ['ext2/3/4 file system', [0x53, 0xef], 1080],
  ['Drive or volume with a boot sector (MBR or FAT)', [0x55, 0xaa], 510],
];

export function sniff(head: Buffer): string | undefined {
  for (const [label, sig, off] of MAGIC) {
    const bytes = typeof sig === 'string' ? Buffer.from(sig, 'latin1') : Buffer.from(sig);
    if (head.length >= off + bytes.length && head.subarray(off, off + bytes.length).equals(bytes)) return label;
  }
  return undefined;
}

export const fileFacts: Plugin = {
  id: 'file-facts',
  name: 'File facts',
  version: '0.1.0',
  describes: 'Size, fingerprints (hashes), what kind of file it is by its first bytes, and the file times of the original.',
  auto: true,
  handles: () => true,
  async run(t) {
    const ev = [];
    const mk = makeEvidence.bind(null, t.ref, 'file-facts');
    ev.push(mk({ operation: 'hash', observation: `SHA-256 ${t.ref.sha256}`, source: 'whole file' }));
    ev.push(mk({ operation: 'size', observation: `${t.ref.size} bytes`, source: 'whole file' }));
    const kind = sniff(t.head);
    ev.push(mk({ operation: 'type', observation: kind ? `Starts like: ${kind}` : 'First bytes match no known type (may be text or an unknown format)', source: 'bytes 0..' + Math.min(t.head.length, 0x8006) }));
    const ext = extname(t.ref.name).toLowerCase();
    const zipExt = ['.apk', '.aab', '.jar', '.whl', '.zip', '.docx', '.xlsx', '.pptx', '.ipa', '.xapk'];
    if (kind && kind.startsWith('ZIP') && ext && !zipExt.includes(ext)) ev.push(mk({ operation: 'type-mismatch', observation: `Name ends in ${ext} but the content is a ZIP archive`, source: 'name vs bytes 0..4', confidence: 'derived' }));
    if (t.ref.path) {
      try {
        const st = statSync(t.ref.path);
        ev.push(mk({ operation: 'file-time', observation: 'Original last modified (mtime)', source: t.ref.path, when: st.mtime }));
        ev.push(mk({ operation: 'file-time', observation: 'Original metadata changed (ctime)', source: t.ref.path, when: st.ctime }));
        if (st.birthtimeMs > 0) ev.push(mk({ operation: 'file-time', observation: 'Original created (birth time)', source: t.ref.path, when: st.birthtime }));
      } catch { /* original moved or gone: times not recorded */ }
    }
    return { evidence: ev, summary: kind ?? 'unknown type' };
  },
};
