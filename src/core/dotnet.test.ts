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
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { inspectPe, programFindings } from './pe';

const ILSPY = `${homedir()}/.dotnet/tools/ilspycmd`;
const NJ = `${homedir()}/.dotnet/tools/.store/ilspycmd/9.1.0.7988/ilspycmd/9.1.0.7988/tools/net8.0/any/Newtonsoft.Json.dll`;
const RT = '/usr/lib/dotnet/shared/Microsoft.NETCore.App/8.0.34';
const load = (p: string) => inspectPe(new Uint8Array(readFileSync(p)));

describe.skipIf(!existsSync(NJ))('Newtonsoft.Json metadata', () => {
  const r = load(NJ);
  it('reads the assembly, references and members', () => {
    expect(r.dotnetMeta?.assembly).toEqual({ name: 'Newtonsoft.Json', version: '13.0.0.0', culture: 'neutral', publicKey: true });
    expect(r.dotnetMeta?.references.length).toBe(22);
    expect(r.dotnetMeta?.methodCount).toBe(4208);
  });
  it.skipIf(!existsSync(ILSPY))('refers to the same Assembly members as ILSpy\'s IL shows', () => {
    const il = execFileSync(ILSPY, ['-il', NJ], { encoding: 'utf8', maxBuffer: 512 << 20 });
    const theirs = [...new Set(il.match(/System\.Reflection\.Assembly::\w+/g))].sort();
    const ours = r.dotnetMeta!.memberRefs.filter((m) => m.startsWith('System.Reflection.Assembly::')).sort();
    expect(ours).toEqual(theirs);
  }, 60_000);
  it.skipIf(!existsSync(ILSPY))('lists the same 493 types as ILSpy', () => {
    const norm = (n: string) => n.replace(/`\d+/g, '').replace(/\+/g, '.');
    const theirs = execFileSync(ILSPY, ['-l', 'cisde', NJ], { encoding: 'utf8' }).split('\n')
      .map((l) => /^(Class|Interface|Struct|Delegate|Enum) (.+)$/.exec(l.trim())?.[2]).filter((n): n is string => !!n && n !== '<Module>').map(norm).sort();
    const ours = r.dotnetMeta!.types.map((t) => norm(t.fullName)).sort();
    expect(ours).toHaveLength(493);
    expect(ours).toEqual(theirs);
  }, 180_000); // ILSpy prints all of Newtonsoft.Json's IL: slow when every core is busy
});

describe.skipIf(!existsSync(`${RT}/System.Net.Primitives.dll`))('.NET runtime assemblies with native calls', () => {
  it('reads P/Invoke entries (same counts as ILSpy\'s pinvokeimpl declarations)', () => {
    const net = load(`${RT}/System.Net.Primitives.dll`).dotnetMeta!;
    expect(net.pinvoke).toHaveLength(14);
    expect(net.pinvoke[0]).toEqual({ library: 'libSystem.Native', function: 'SystemNative_ConvertErrorPlatformToPal', method: 'ConvertErrorPlatformToPal', type: 'Interop+Sys' });
    expect(load(`${RT}/System.IO.Compression.dll`).dotnetMeta!.pinvoke).toHaveLength(7);
  });
  it('does not mistake the GeneratedCode attribute for run-time code generation', () => {
    const r = load(`${RT}/System.Net.Primitives.dll`);
    expect(r.dotnetMeta!.memberRefs).toContain('System.CodeDom.Compiler.GeneratedCodeAttribute::.ctor');
    expect(programFindings(r).find((f) => f.id === 'dn-dynamic-code')).toBeUndefined();
  });
  it('reports native calls as a finding', () => {
    const r = load(`${RT}/System.Net.Primitives.dll`);
    expect(programFindings(r).find((f) => f.id === 'dn-pinvoke')?.locations).toEqual(['libSystem.Native']);
  });
});
