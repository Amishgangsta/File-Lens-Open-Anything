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
 * Setup check: the helper programs File Lens uses (rizin, Ghidra, Wine, tshark, …), whether each is found, its
 * version, what in File Lens needs it, and how to install what is missing (Debian / Ubuntu / Mint packages, or the
 * maker's download). Installing runs only when asked and confirmed, with sudo that must not ask for a password.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Helper { id: string; name: string; commands: string[]; versionArgs?: string[]; needs: string; apt?: string; other?: string; essential?: boolean }
export const HELPERS: Helper[] = [
  { id: 'rizin', name: 'rizin', commands: ['rizin'], versionArgs: ['-v'], needs: 'Code view: functions, disassembly, cross-references, feature find, function compare, bytes', apt: 'rizin', essential: true },
  { id: 'ghidra', name: 'Ghidra (headless)', commands: ['analyzeHeadless'], needs: 'C-like code (decompiler)', other: 'Download from https://ghidra-sre.org and put its support/ folder on PATH; it needs Java 21 (apt: openjdk-21-jdk).' },
  { id: 'java', name: 'Java', commands: ['java'], versionArgs: ['-version'], needs: 'Ghidra, jadx, smali/baksmali (Android and Java code)', apt: 'openjdk-21-jdk' },
  { id: 'bwrap', name: 'bubblewrap', commands: ['bwrap'], versionArgs: ['--version'], needs: 'Running programs in the sandbox (recorded runs, Wine runs, walkthroughs)', apt: 'bubblewrap', essential: true },
  { id: 'strace', name: 'strace', commands: ['strace'], versionArgs: ['-V'], needs: 'Recording what a program does (files, network, programs started)', apt: 'strace', essential: true },
  { id: 'wine', name: 'Wine', commands: ['wine'], versionArgs: ['--version'], needs: 'Running Windows programs in the sandbox', apt: 'wine wine64 wine32:i386', other: 'wine32 needs: sudo dpkg --add-architecture i386 && sudo apt update' },
  { id: 'gdb', name: 'GDB', commands: ['gdb'], versionArgs: ['--version'], needs: 'Debugger tab (GDB)', apt: 'gdb' },
  { id: 'tshark', name: 'tshark (Wireshark)', commands: ['tshark'], versionArgs: ['--version'], needs: 'Network captures: packets and fields', apt: 'tshark' },
  { id: 'capinfos', name: 'capinfos', commands: ['capinfos'], versionArgs: ['-v'], needs: 'Network capture summary', apt: 'wireshark-common' },
  { id: '7z', name: '7-Zip', commands: ['7z'], versionArgs: [], needs: 'Opening archives, installers and disk images', apt: 'p7zip-full' },
  { id: 'unsquashfs', name: 'unsquashfs', commands: ['unsquashfs'], versionArgs: ['-version'], needs: 'Firmware: SquashFS file systems', apt: 'squashfs-tools' },
  { id: 'objdump', name: 'objdump', commands: ['objdump'], versionArgs: ['--version'], needs: 'Extra program details (sections, notes)', apt: 'binutils' },
  { id: 'python3', name: 'Python 3', commands: ['python3'], versionArgs: ['--version'], needs: 'Bundles\' offline player, Python bytecode, helpers', apt: 'python3', essential: true },
  { id: 'ffmpeg', name: 'FFmpeg', commands: ['ffmpeg'], versionArgs: ['-version'], needs: 'Game videos and sounds (preview, export)', apt: 'ffmpeg' },
  { id: 'adb', name: 'adb', commands: ['adb'], versionArgs: ['version'], needs: 'Android phone tools', apt: 'adb' },
  { id: 'jadx', name: 'jadx', commands: ['jadx'], versionArgs: ['--version'], needs: 'Android apps: Java code', other: 'Comes with the File Lens app; for the command line: https://github.com/skylot/jadx/releases' },
  { id: 'apktool', name: 'Apktool', commands: ['apktool'], versionArgs: ['--version'], needs: 'Android apps: resources and rebuilding an APK', apt: 'apktool' },
  { id: 'baksmali', name: 'baksmali / smali', commands: ['baksmali', 'smali'], needs: 'Android apps: smali code and rebuilding', apt: 'smali' },
  { id: 'ilspycmd', name: 'ILSpy (ilspycmd)', commands: ['ilspycmd'], versionArgs: ['--version'], needs: '.NET and Unity games: C# code', other: 'dotnet tool install -g ilspycmd (needs the .NET SDK: apt dotnet-sdk-8.0)' },
  { id: 'frida', name: 'Frida', commands: ['frida'], versionArgs: ['--version'], needs: 'Watching a running program\'s calls (Frida tab)', other: 'pipx install frida-tools' },
  { id: 'sigrok', name: 'sigrok-cli', commands: ['sigrok-cli'], versionArgs: ['--version'], needs: 'Logic analyser captures: protocol decoders', apt: 'sigrok-cli' },
  { id: 'rtl433', name: 'rtl_433', commands: ['rtl_433'], versionArgs: ['-V'], needs: 'Radio recordings: device decoders', apt: 'rtl-433' },
  { id: 'yara', name: 'YARA', commands: ['yara'], versionArgs: ['--version'], needs: 'Deep Lens: malware rules', apt: 'yara' },
  { id: 'clamscan', name: 'ClamAV', commands: ['clamscan'], versionArgs: ['--version'], needs: 'Deep Lens: virus scan', apt: 'clamav' },
  { id: 'sleuthkit', name: 'The Sleuth Kit', commands: ['tsk_recover', 'blkls'], needs: 'Deep Lens: deleted files on drives', apt: 'sleuthkit' },
  { id: 'photorec', name: 'PhotoRec', commands: ['photorec'], needs: 'Deep Lens: carving files from free space', apt: 'testdisk' },
  { id: 'ddrescue', name: 'GNU ddrescue', commands: ['ddrescue'], versionArgs: ['--version'], needs: 'Deep Lens: copying failing drives', apt: 'gddrescue' },
  { id: 'osslsigncode', name: 'osslsigncode', commands: ['osslsigncode'], versionArgs: ['--version'], needs: 'Windows program signatures', apt: 'osslsigncode' },
  { id: 'openssl', name: 'OpenSSL', commands: ['openssl'], versionArgs: ['version'], needs: 'Certificates and signatures', apt: 'openssl' },
  { id: 'ntfs', name: 'ntfs-3g tools', commands: ['ntfscp', 'mkntfs'], needs: 'NTFS disk images (tests and extraction)', apt: 'ntfs-3g' },
  { id: 'mtools', name: 'mtools', commands: ['mcopy'], needs: 'FAT disk images', apt: 'mtools' },
  { id: 'git', name: 'git', commands: ['git'], versionArgs: ['--version'], needs: 'Source trees and rebuild projects', apt: 'git' },
];

const PATHS = () => [...(process.env.PATH ?? '').split(':'), '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', join(homedir(), '.local', 'bin'), join(homedir(), '.dotnet', 'tools')].filter(Boolean);
export function whereIs(cmd: string): string | null { for (const d of PATHS()) { const p = join(d, cmd); if (existsSync(p)) return p; } return null; }
function versionOf(path: string, args?: string[]): string | null {
  if (!args) return null;
  try { const r = spawnSync(path, args, { encoding: 'utf8', timeout: 15_000 }); const t = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.split('\n').map((l) => l.trim()).find((l) => /\d+\.\d+/.test(l)); return t ? t.slice(0, 120) : null; } catch { return null; }
}
/** Every helper: found or not, where, version, what needs it, how to install. */
export function setupDoctor(o: { versions?: boolean } = {}) {
  const rows = HELPERS.map((h) => { const found = h.commands.map((c) => whereIs(c)).find(Boolean) ?? null;
    return { id: h.id, name: h.name, found: !!found, path: found, version: found && o.versions !== false ? versionOf(found, h.versionArgs) : null, needs: h.needs, essential: !!h.essential, install: found ? null : h.apt ? `sudo apt install ${h.apt}` : null, other: found ? null : h.other ?? null }; });
  const missing = rows.filter((r) => !r.found);
  return { found: rows.length - missing.length, of: rows.length, essentialMissing: missing.filter((r) => r.essential).map((r) => r.name), summary: missing.length ? `${rows.length - missing.length} of ${rows.length} helpers found; missing: ${missing.map((r) => r.name).join(', ')}.` : `All ${rows.length} helpers found.`, helpers: rows };
}
/** The commands that would install what is missing (or the chosen ones). Nothing runs. */
export function setupPlan(ids?: string[]) {
  const d = setupDoctor({ versions: false }); const pick = d.helpers.filter((r) => !r.found && (!ids?.length || ids.includes(r.id)));
  const apt = [...new Set(pick.flatMap((r) => (HELPERS.find((h) => h.id === r.id)!.apt ?? '').split(' ').filter(Boolean)))];
  return { missing: pick.map((r) => ({ id: r.id, name: r.name, needs: r.needs })), aptPackages: apt, commands: [...(apt.some((p) => p.endsWith(':i386')) ? ['sudo dpkg --add-architecture i386', 'sudo apt update'] : []), ...(apt.length ? [`sudo apt install -y ${apt.join(' ')}`] : [])], byHand: pick.filter((r) => r.other && !HELPERS.find((h) => h.id === r.id)!.apt).map((r) => ({ name: r.name, how: r.other })) };
}
/** Install missing helpers with apt. Only when confirmed, and only with sudo that does not ask for a password. */
export function setupApply(ids: string[] | undefined, confirmed: boolean) {
  if (!confirmed) throw new Error('Installing changes this computer: call again with confirmed: true.');
  const p = setupPlan(ids); if (!p.aptPackages.length) return { installed: [], note: 'Nothing to install with apt.', byHand: p.byHand };
  try { execFileSync('sudo', ['-n', 'true'], { timeout: 10_000 }); } catch { throw new Error(`sudo asks for a password here, so File Lens will not install. Run it yourself: ${p.commands.join(' && ')}`); }
  const log: string[] = [];
  if (p.aptPackages.some((x) => x.endsWith(':i386'))) { execFileSync('sudo', ['-n', 'dpkg', '--add-architecture', 'i386']); execFileSync('sudo', ['-n', 'apt-get', 'update', '-qq'], { timeout: 600_000 }); log.push('added i386 packages'); }
  const r = spawnSync('sudo', ['-n', 'env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y', '-qq', ...p.aptPackages], { encoding: 'utf8', timeout: 1_800_000 });
  if (r.status !== 0) throw new Error(`apt-get failed: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-4).join(' ')}`);
  const after = setupDoctor({ versions: false });
  return { installed: p.aptPackages, nowFound: after.helpers.filter((h) => p.missing.some((m) => m.id === h.id) && h.found).map((h) => h.name), stillMissing: after.helpers.filter((h) => p.missing.some((m) => m.id === h.id) && !h.found).map((h) => h.name), byHand: p.byHand, log };
}
