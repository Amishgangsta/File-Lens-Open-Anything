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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspectOffice } from './office';
import { decompressVba } from './vba';
import { parseLnk } from './lnk';

// Test documents from oletools' test suite (BSD licence); reference output from olevba 0.60.
const dir = join(__dirname, 'testdata', 'office');
const file = (f: string) => new Uint8Array(readFileSync(join(dir, f)));
const ref = JSON.parse(readFileSync(join(dir, 'olevba-reference.json'), 'utf8')) as Record<string, { modules: { name: string; code: string }[]; xlm_formulas: [string, string][] }>;

describe('VBA macros (checked against olevba)', () => {
  it('extracts the same four modules, byte for byte, from a .docm with forms', async () => {
    const r = await inspectOffice(file('oleform-PR314.docm'));
    const mods = r.vba.flatMap((v) => v.modules);
    expect(mods.map((m) => m.filename)).toEqual(ref['oleform-PR314.docm'].modules.map((m) => m.name));
    for (const m of mods) expect(m.code).toBe(ref['oleform-PR314.docm'].modules.find((x) => x.name === m.filename)!.code);
    expect(r.macroFlags.filter((f) => f.kind === 'autoexec').map((f) => f.keyword)).toEqual(expect.arrayContaining(['Frame1_Click', 'TabStrip1_Change']));
  });

  it('finds VBA inside a PowerPoint 97 file (compressed ExOleObjStg)', async () => {
    const r = await inspectOffice(file('sample_with_vba.ppt'));
    const mods = r.vba.flatMap((v) => v.modules);
    expect(mods).toHaveLength(1);
    expect(mods[0].code).toBe(ref['sample_with_vba.ppt'].modules[0].code);
  });

  it('decompresses an uncompressed chunk and copy tokens (MS-OVBA 3.2 example)', () => {
    // From MS-OVBA section 3.2.2: "#aaabcdefaaaaghijaaaaaklaaamnopqaaaaaaaaaaaarstuvwxyzaaa"
    const compressed = Uint8Array.from([0x01, 0x2f, 0xb0, 0x00, 0x23, 0x61, 0x61, 0x61, 0x62, 0x63, 0x64, 0x65, 0x82, 0x66, 0x00, 0x70, 0x61, 0x67, 0x68, 0x69, 0x6a, 0x01, 0x38, 0x08, 0x61, 0x6b, 0x6c, 0x00, 0x30, 0x6d, 0x6e, 0x6f, 0x70, 0x06, 0x71, 0x02, 0x70, 0x04, 0x10, 0x72, 0x73, 0x74, 0x75, 0x76, 0x10, 0x77, 0x78, 0x79, 0x7a, 0x00, 0x3c]);
    expect(new TextDecoder().decode(decompressVba(compressed))).toBe('#aaabcdefaaaaghijaaaaaklaaamnopqaaaaaaaaaaaarstuvwxyzaaa');
  });
});

describe('Excel 4 (XLM) macros', () => {
  it('decodes Excel 5 (BIFF5) macro formulas, where olevba reports <ERROR> for A1', async () => {
    const r = await inspectOffice(file('excel4_sample_macro_excel5_format.xls'));
    expect(ref['excel4_sample_macro_excel5_format.xls'].xlm_formulas[0]).toEqual(['A1', '<ERROR>']);
    expect(r.xlm[0].formulas.map((x) => [x.cell, x.formula])).toEqual([['A1', 'ALERT("This is a sample Excel 4 macro")'], ['A2', 'HALT()']]);
    expect(r.autoOpen).toEqual(['Auto_Open']);
  });

  it.each(['excel4_sample_macro.xls'])('decodes %s formulas as olevba does', async (f) => {
    const r = await inspectOffice(file(f));
    expect(r.xlm).toHaveLength(1);
    expect(r.autoOpen).toEqual(['Auto_Open']);
    expect(ref[f].xlm_formulas.length).toBeGreaterThan(0);
    expect(r.xlm[0].formulas.map((x) => [x.cell, x.formula])).toEqual(ref[f].xlm_formulas);
  });

  it('finds the macro sheet in .xlsm (olevba does not) and in .xlsb', async () => {
    const x = await inspectOffice(file('excel4_sample_macro.xlsm'));
    expect(x.xlm.map((s) => [s.name, s.formulas.map((f) => f.formula)])).toEqual([['Macro1', ['ALERT("This is a sample Excel 4 macro")', 'HALT()']]]);
    expect(x.autoOpen[0]).toMatch(/^Auto_Open → Macro1!\$A\$1/);
    const b = await inspectOffice(file('excel4_sample_macro.xlsb'));
    expect(b.xlm.length).toBeGreaterThan(0);
    expect(b.findings.some((f) => f.severity === 'high' || f.severity === 'medium')).toBe(true);
  });
});

describe('DDE, links, embedded objects, encryption (checked against msodde, oleobj, oleid)', () => {
  it('finds DDE fields in Word and DDE links in Excel (.xlsx, .xlsb, 2003 XML)', async () => {
    expect((await inspectOffice(file('dde-test.docx'))).dde.map((d) => d.text)).toEqual(expect.arrayContaining([expect.stringMatching(/^DDEAUTO c:\\\\windows\\\\system32\\\\cmd\.exe "\/k calc\.exe"/)]));
    expect((await inspectOffice(file('dde-test.xlsx'))).dde.map((d) => d.text)).toEqual(['cmd|/c calc.exe']);
    expect((await inspectOffice(file('dde-test.xlsb'))).dde.map((d) => d.text)).toEqual(['cmd /c calc.exe']);
    expect((await inspectOffice(file('dde-in-excel2003.xml'))).dde.map((d) => d.text)).toEqual(["=cmd|'/c calc.exe'!A1"]);
  });

  it('reports nothing for a clean document', async () => {
    for (const f of ['harmless-clean.docx', 'harmless-clean.doc']) {
      const r = await inspectOffice(file(f));
      expect(r.vba).toHaveLength(0);
      expect(r.findings.map((x) => x.severity)).toEqual(['info']);
    }
  });

  it('names embedded package files with their original paths, also in Unicode', async () => {
    const doc = await inspectOffice(file('embedded-simple-2007.doc'));
    expect(doc.embedded).toEqual([expect.objectContaining({ className: 'Package', fileName: 'simple-text-file.txt', sourcePath: 'C:\\Users\\user\\Documents\\simple-text-file.txt', tempPath: 'C:\\Users\\user\\AppData\\Local\\Temp\\simple-text-file.txt' })]);
    expect((await inspectOffice(file('embedded-simple-2007.odt'))).embedded[0].fileName).toBe('simple-text-file.txt');
    expect((await inspectOffice(file('embedded-unicode.doc'))).embedded[0].fileName).toBe('ünicöde-수식끝이잘못되었습니다.txt');
  });

  it('flags an embedded program, a link package and an embedded shortcut', async () => {
    const exe = await inspectOffice(file('sample_with_calc_embedded.doc'));
    expect(exe.embedded[0]).toMatchObject({ fileName: 'calc.exe', size: 31232 });
    expect(exe.findings.find((f) => f.title.includes('calc.exe'))?.severity).toBe('high');
    const link = await inspectOffice(file('sample_with_lnk_to_calc.doc'));
    expect(link.embedded[0].note).toBe('Link package: opens C:\\Windows\\System32\\calc.exe');
    expect(link.findings[0].severity).toBe('high');
    const lnk = await inspectOffice(file('sample_with_lnk_file.doc'));
    expect(lnk.embedded[0]).toMatchObject({ fileName: 'calc.lnk', note: 'Windows shortcut that runs C:\\Windows\\System32\\calc.exe' });
  });

  it('flags an OLE object linked from the internet', async () => {
    const r = await inspectOffice(file('sample_with_external_link_to_doc.docx'));
    expect(r.external).toEqual([expect.objectContaining({ type: 'oleObject', target: expect.stringMatching(/^https:\/\/raw\.githubusercontent\.com\//) })]);
    expect(r.findings.find((f) => f.title.startsWith('Loads content from outside'))?.severity).toBe('high');
  });

  it('finds an Equation Editor object in RTF', async () => {
    const r = await inspectOffice(file('issue_251.rtf'));
    expect(r.embedded[0]).toMatchObject({ className: 'Equation.3', note: 'Microsoft Equation Editor 3.0 object' });
    expect(r.findings[0].title).toMatch(/CVE-2017-11882/);
  });

  it.each(['encrypted.docx', 'encrypted.ppt', 'encrypted.doc'])('detects encryption in %s (as oleid does)', async (f) => {
    expect((await inspectOffice(file(f))).encrypted).toBe(true);
  });
});

describe('Windows shortcuts', () => {
  const lnk = (f: string) => parseLnk(new Uint8Array(readFileSync(join(__dirname, 'testdata', 'lnk', f))));

  it('reads target, arguments, icon, window and tracker data (values checked with LnkParse3)', () => {
    const r = lnk('suspicious.lnk');
    expect(r.target).toBe('C:\\Windows\\System32\\cmd.exe');
    expect(r.arguments?.trimStart()).toMatch(/^\/c powershell -w hidden -enc SQBFAFgA/);
    expect(r.iconLocation).toBe('C:\\Users\\Public\\Documents\\invoice.pdf');
    expect(r.showCommand).toBe('minimized, not activated');
    expect(r.linkInfo).toMatchObject({ volumeLabel: 'OS', driveSerial: '1234ABCD', driveType: 'fixed' });
    expect(r.tracker).toMatchObject({ machineId: 'desktop-test01', droidFile: '99ec500a-e712-11f1-ab75-300505fd9f6b', macAddress: '30:05:05:fd:9f:6b' });
    expect(r.fileSize - r.parsedSize).toBe(512);
  });

  it('flags the warning signs, and only notes an ordinary shortcut', () => {
    const titles = lnk('suspicious.lnk').findings.filter((f) => f.severity === 'high').map((f) => f.title);
    expect(titles).toEqual(expect.arrayContaining(['Arguments download or run hidden or encoded code', 'Document icon on a shortcut that runs a program', 'Data appended after the shortcut']));
    expect(lnk('suspicious.lnk').findings.map((f) => f.title)).toContain('Very long or space-padded arguments');
    const plain = lnk('plain.lnk');
    expect(plain.target).toBe('C:\\Windows\\notepad.exe');
    expect(plain.arguments).toBe('C:\\Users\\Public\\readme.txt');
    expect(plain.findings.filter((f) => f.severity !== 'info')).toEqual([]);
  });
});
