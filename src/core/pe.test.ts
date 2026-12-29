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
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { inspectPe, programFindings } from './pe';
import { verifyAuthenticode } from './authenticode';

// Real programs downloaded to ~/filelens-samples/windows (outside the repo); skipped if missing.
const W = `${homedir()}/filelens-samples/windows`;
const real = (p: string) => (existsSync(p) ? it : it.skip);
const load = (p: string) => new Uint8Array(readFileSync(p));

describe('Windows programs (real files)', () => {
  real(`${W}/putty.exe`)('PuTTY: sections, imports, version, icon, hardening and a valid signature', async () => {
    const b = load(`${W}/putty.exe`);
    const r = inspectPe(b);
    // Checked against rz-bin and the raw header bytes
    expect(r.sections.map((s) => s.name)).toEqual(['.text', '.rdata', '.data', '.pdata', '.00cfg', '.gxfg', '.tls', '_RDATA', '.rsrc', '.reloc']);
    expect(r.imports.reduce((n, i) => n + i.functions.length, 0)).toBe(348);
    expect(r.hardening).toMatchObject({ aslr: true, highEntropyAslr: true, dep: true, cfg: false });
    expect(r.version.CompanyName).toBe('Simon Tatham');
    expect(r.icon).toMatch(/^data:image\/x-icon;base64,/);
    const sig = await verifyAuthenticode(b, r.signatureLayout);
    expect(sig).toMatchObject({ present: true, fileHashMatches: true, signatureValid: true });
    expect(sig.signer?.subjectParts.CN).toBe('Simon Tatham');
    const f = programFindings(r, sig);
    expect(f.map((x) => x.id)).not.toContain('cap-keyboard'); // GetKeyboardState only: not system-wide
    expect(f.find((x) => x.id === 'cap-screen')?.severity).toBe('info'); // drawing and capture look the same in imports
    expect(f.find((x) => x.id === 'signed')).toBeDefined();
  });

  real(`${W}/putty.exe`)('a changed byte after signing is detected', async () => {
    const b = load(`${W}/putty.exe`);
    const r = inspectPe(b);
    const s = r.sections.find((x) => x.name === '.text')!;
    b[s.rawOffset + 100] ^= 0xff;
    const sig = await verifyAuthenticode(b, r.signatureLayout);
    expect(sig.fileHashMatches).toBe(false);
    expect(programFindings(r, sig)[0]).toMatchObject({ id: 'signature-tampered', severity: 'high' });
  });

  real(`${W}/npp-installer-x64.exe`)('Notepad++ installer: NSIS, admin manifest, payload overlay, RFC 3161 timestamp', async () => {
    const b = load(`${W}/npp-installer-x64.exe`);
    const r = inspectPe(b);
    expect(r.builtWith).toContain('NSIS installer');
    expect(r.requestedExecutionLevel).toBe('requireAdministrator');
    expect(r.overlay!.size).toBeGreaterThan(1_000_000);
    const sig = await verifyAuthenticode(b, r.signatureLayout);
    expect(sig).toMatchObject({ fileHashMatches: true, signatureValid: true, digestAlgorithm: 'SHA-256' });
    expect(sig.timestamp?.kind).toBe('RFC 3161');
  });

  real(`${W}/7zip-setup-x64.exe`)('7-Zip installer: unsigned self-extracting archive without ASLR', async () => {
    const b = load(`${W}/7zip-setup-x64.exe`);
    const r = inspectPe(b);
    expect(r.builtWith).toContain('7-Zip self-extracting archive');
    expect(r.hardening.aslr).toBe(false);
    const sig = await verifyAuthenticode(b, r.signatureLayout);
    expect(sig.present).toBe(false);
    expect(programFindings(r, sig).map((x) => x.id)).toEqual(expect.arrayContaining(['unsigned', 'hardening', 'admin', 'overlay']));
  });

  const netDll = '/usr/lib/dotnet/sdk/8.0.134/Microsoft.Build.dll';
  real(netDll)('.NET DLL: runtime version from metadata', () => {
    expect(inspectPe(load(netDll)).dotnetRuntime).toBe('v4.0.30319');
  });
});

describe.skipIf(!existsSync(`${process.env.HOME}/filelens-samples/windows/7zip-setup-x64.exe`))('self-extracting archives', () => {
  // Read only when the tests run: a skipped block still runs its body to collect tests.
  const SAMPLE = `${process.env.HOME}/filelens-samples/windows/7zip-setup-x64.exe`;
  const real = existsSync(SAMPLE) ? new Uint8Array(readFileSync(SAMPLE)) : new Uint8Array(0);
  const stub = real.length ? real.subarray(0, inspectPe(real).overlay!.offset) : real;
  const withOverlay = (text: string) => {
    const tail = new TextEncoder().encode(text.padEnd(4096, '\0'));
    const f = new Uint8Array(stub.length + tail.length);
    f.set(stub); f.set(tail, stub.length);
    return f;
  };

  it('reads a silent WinRAR script and reports where it unpacks and what it runs', () => {
    const f = withOverlay('Rar!\x1a\x07\x01\x00\x10\x00CMT;made by someone\r\nPath=%ProgramFiles%\\Thing\r\nSilent=1\r\nOverwrite=1\r\nSetup=thing.exe /quiet\r\n\x00\x01');
    const r = inspectPe(f);
    expect(r.builtWith).toContain('WinRAR self-extracting archive');
    expect(r.sfx?.settings).toMatchObject({ Path: '%ProgramFiles%\\Thing', Silent: '1', Overwrite: '1', Setup: 'thing.exe /quiet' });
    const finding = programFindings(r).find((x) => x.id === 'sfx')!;
    expect(finding.severity).toBe('medium');
    expect(finding.detail).toContain('runs: thing.exe /quiet');
    expect(finding.detail).toContain('overwrites existing files');
  });

  it('reads a 7-Zip install config', () => {
    const r = inspectPe(withOverlay(';!@Install@!UTF-8!\r\nTitle="Demo"\r\nRunProgram="setup.exe"\r\nGUIMode="2"\r\n;!@InstallEnd@!7z\xbc\xaf\x27\x1c'));
    expect(r.sfx?.kind).toBe('7-Zip');
    expect(r.sfx?.settings).toMatchObject({ Title: 'Demo', RunProgram: 'setup.exe', GUIMode: '2' });
    expect(programFindings(r).find((x) => x.id === 'sfx')?.title).toBe('Silent 7-Zip self-extracting archive');
  });

  it('keeps the real 7-Zip installer as a plain 7-Zip self-extractor', () => {
    const r = inspectPe(real);
    expect(r.sfx?.kind).toBe('7-Zip');
    expect(programFindings(r).find((x) => x.id === 'sfx')?.severity).toBe('info');
  });
});
