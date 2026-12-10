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
 * A tiny Windows console program written byte by byte (for tests; no compiler needed): 32-bit PE, imports from
 * kernel32 and advapi32. It prints a line, writes C:\filelens-test.txt, sets HKCU\Software\FileLensTest
 * "Greeting", and exits with code 7. Every effect is known, so a run under Wine can be checked exactly.
 */
export const TEST_EXE = { output: 'Hello from a Windows test program\r\n', file: 'C:\\filelens-test.txt', fileText: 'written by the File Lens test program', key: 'Software\\FileLensTest', value: 'Greeting', data: 'Hi from Wine', exitCode: 7 };

export function makeTestExe(opt: { file?: string } = {}): Uint8Array {
  const BASE = 0x400000, SEC = 0x1000, CODE = 0x000, DATA = 0x200, IMP = 0x300, SIZE = 0x600;
  const sec = new Uint8Array(SIZE); const dv = new DataView(sec.buffer);
  const va = (off: number) => BASE + SEC + off, rva = (off: number) => SEC + off;
  // data
  let d = DATA; const str = (s: string) => { const at = d; for (const c of Buffer.from(s + '\0', 'latin1')) sec[d++] = c; d = (d + 3) & ~3; return at; };
  const T = { ...TEST_EXE, ...(opt.file ? { file: opt.file } : {}) };
  const msg = str(T.output), content = str(T.fileText), path = str(T.file), subkey = str(T.key), valname = str(T.value), regdata = str(T.data);
  const written = d; d += 4; const hkey = d; d += 4;
  // imports: descriptors, then lookup tables (ILT), address tables (IAT), names
  const dlls: [string, string[]][] = [['kernel32.dll', ['GetStdHandle', 'WriteFile', 'CreateFileA', 'CloseHandle', 'ExitProcess']], ['advapi32.dll', ['RegCreateKeyExA', 'RegSetValueExA', 'RegCloseKey']]];
  let p = IMP + (dlls.length + 1) * 20; const iat: Record<string, number> = {}; const tables: { ilt: number; iat: number; name: number }[] = [];
  for (const [, fns] of dlls) { const ilt = p; p += (fns.length + 1) * 4; const at = p; p += (fns.length + 1) * 4; tables.push({ ilt, iat: at, name: 0 }); }
  dlls.forEach(([dll, fns], k) => {
    tables[k].name = p; for (const c of Buffer.from(dll + '\0', 'latin1')) sec[p++] = c; p = (p + 1) & ~1;
    fns.forEach((fn, i) => { const hint = p; p += 2; for (const c of Buffer.from(fn + '\0', 'latin1')) sec[p++] = c; p = (p + 1) & ~1; dv.setUint32(tables[k].ilt + i * 4, rva(hint), true); dv.setUint32(tables[k].iat + i * 4, rva(hint), true); iat[fn] = va(tables[k].iat + i * 4); });
    const o = IMP + k * 20; dv.setUint32(o, rva(tables[k].ilt), true); dv.setUint32(o + 12, rva(tables[k].name), true); dv.setUint32(o + 16, rva(tables[k].iat), true);
  });
  if (p > SIZE) throw new Error('import table too large');
  // code (stdcall: arguments pushed right to left)
  const c: number[] = []; const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  const push = (v: number) => c.push(...(v >= -128 && v <= 127 ? [0x6a, v & 255] : [0x68, ...u32(v >>> 0)]));
  const call = (fn: string) => c.push(0xff, 0x15, ...u32(iat[fn]));
  const len = (s: string) => Buffer.byteLength(s, 'latin1');
  push(-11); call('GetStdHandle'); c.push(0x89, 0xc3);                                   // mov ebx, eax (stdout)
  push(0); push(va(written)); push(len(T.output)); push(va(msg)); c.push(0x53); call('WriteFile'); // push ebx
  push(0); push(0x80); push(2); push(0); push(0); push(0x40000000); push(va(path)); call('CreateFileA'); c.push(0x89, 0xc6); // mov esi, eax
  push(0); push(va(written)); push(len(T.fileText)); push(va(content)); c.push(0x56); call('WriteFile');                   // push esi
  c.push(0x56); call('CloseHandle');
  push(0); push(va(hkey)); push(0); push(0x20006); push(0); push(0); push(0); push(va(subkey)); push(0x80000001); call('RegCreateKeyExA');
  push(len(T.data) + 1); push(va(regdata)); push(1); push(0); push(va(valname)); c.push(0xff, 0x35, ...u32(va(hkey))); call('RegSetValueExA');
  c.push(0xff, 0x35, ...u32(va(hkey))); call('RegCloseKey');
  push(T.exitCode); call('ExitProcess');
  if (c.length > DATA) throw new Error('code too large'); sec.set(c, CODE);
  // headers
  const out = new Uint8Array(0x200 + SIZE); const h = new DataView(out.buffer);
  out.set([0x4d, 0x5a]); h.setUint32(0x3c, 0x40, true); out.set([0x50, 0x45, 0, 0], 0x40);
  h.setUint16(0x44, 0x14c, true); h.setUint16(0x46, 1, true); h.setUint16(0x54, 0xe0, true); h.setUint16(0x56, 0x0103, true);
  const o = 0x58; h.setUint16(o, 0x10b, true); h.setUint32(o + 4, SIZE, true); h.setUint32(o + 16, SEC + CODE, true); h.setUint32(o + 20, SEC, true); h.setUint32(o + 24, SEC, true);
  h.setUint32(o + 28, BASE, true); h.setUint32(o + 32, 0x1000, true); h.setUint32(o + 36, 0x200, true); h.setUint16(o + 40, 4, true); h.setUint16(o + 48, 4, true);
  h.setUint32(o + 56, SEC + 0x1000, true); h.setUint32(o + 60, 0x200, true); h.setUint16(o + 68, 3, true);
  h.setUint32(o + 72, 0x100000, true); h.setUint32(o + 76, 0x1000, true); h.setUint32(o + 80, 0x100000, true); h.setUint32(o + 84, 0x1000, true); h.setUint32(o + 92, 16, true);
  h.setUint32(o + 96 + 8, rva(IMP), true); h.setUint32(o + 96 + 12, (dlls.length + 1) * 20, true);
  const s = o + 0xe0; out.set(Buffer.from('.text\0\0\0', 'latin1'), s); h.setUint32(s + 8, SIZE, true); h.setUint32(s + 12, SEC, true); h.setUint32(s + 16, SIZE, true); h.setUint32(s + 20, 0x200, true); h.setUint32(s + 36, 0xe0000060, true);
  out.set(sec, 0x200);
  return out;
}
