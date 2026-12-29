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
import { dotnetFindings, type DotnetReport } from './dotnet';

const base: DotnetReport = { runtime: 'v4.0.30319', references: [], types: [], methodCount: 0, pinvoke: [], resources: [], moduleRefs: [], userStrings: [], userStringCount: 0, memberRefs: [], warnings: [] };

describe('dotnetFindings', () => {
  it('flags loaders, process starts, downloads and function-pointer calls from member references', () => {
    const f = dotnetFindings({ ...base, memberRefs: ['System.Reflection.Assembly::Load', 'System.Diagnostics.Process::Start', 'System.Net.WebClient::DownloadData', 'System.Runtime.InteropServices.Marshal::GetDelegateForFunctionPointer', 'System.Reflection.Emit.DynamicMethod::.ctor'] });
    expect(f.map((x) => x.id).sort()).toEqual(['dn-download', 'dn-dynamic-code', 'dn-load-bytes', 'dn-native-pointer', 'dn-process']);
  });
  it('notices obfuscated names', () => {
    const types = Array.from({ length: 40 }, (_, i) => ({ namespace: '', name: i % 2 ? 'a' : '\u0001\u0002', fullName: `t${i}`, kind: 'class' as const, visibility: 'internal' as const, methods: 1, fields: 0 }));
    expect(dotnetFindings({ ...base, types }).map((x) => x.id)).toContain('dn-obfuscated');
  });
});
