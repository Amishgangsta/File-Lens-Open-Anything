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
import { analyzeJar, parseClass, parseManifest } from './java';

/** A minimal class file: class Demo extends Object, one method main, calling Runtime.exec and with a string. */
function demoClass(): Uint8Array {
  const out: number[] = [];
  const u1 = (x: number) => out.push(x & 0xff);
  const u2 = (x: number) => { u1(x >> 8); u1(x); };
  const u4 = (x: number) => { u2(x >>> 16); u2(x); };
  const utf = (s: string) => { u1(1); u2(s.length); for (const ch of s) u1(ch.charCodeAt(0)); };
  u4(0xcafebabe); u2(0); u2(52); // Java 8
  u2(16); // constant pool count (15 entries)
  utf('Demo');               // 1
  u1(7); u2(1);              // 2 Class Demo
  utf('java/lang/Object');   // 3
  u1(7); u2(3);              // 4 Class Object
  utf('java/lang/Runtime');  // 5
  u1(7); u2(5);              // 6 Class Runtime
  utf('exec');               // 7
  utf('(Ljava/lang/String;)Ljava/lang/Process;'); // 8
  u1(12); u2(7); u2(8);      // 9 NameAndType
  u1(10); u2(6); u2(9);      // 10 Methodref Runtime.exec
  utf('calc.exe');           // 11
  u1(8); u2(11);             // 12 String
  utf('main');               // 13
  utf('()V');                // 14
  u1(5); u4(0); u4(1);       // 15 Long (takes slots 15 and 16? no: count is 16, so 15 is last)
  u2(0x21); u2(2); u2(4); u2(0); // access, this, super, interfaces
  u2(0); // fields
  u2(1); u2(0x9); u2(13); u2(14); u2(0); // one method, no attributes
  u2(0); // class attributes
  return new Uint8Array(out);
}

describe('Java class files', () => {
  it('reads names, methods, calls and strings (including two-slot constants)', () => {
    const c = parseClass(demoClass());
    expect(c).toMatchObject({ name: 'Demo', superName: 'java.lang.Object', javaVersion: '8', access: ['public'], fields: 0, methods: [{ name: 'main', descriptor: '()V' }], calls: ['java.lang.Runtime.exec'], strings: ['calc.exe'] });
  });
  it('rejects non-class bytes', () => {
    expect(() => parseClass(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toThrow('Not a Java class file');
  });
  it('names the calling class in JAR findings', () => {
    const r = analyzeJar([{ path: 'Demo.class', bytes: demoClass() }]);
    expect(r.findings[0]).toMatchObject({ id: 'java-exec', locations: ['Demo → java.lang.Runtime.exec'] });
  });
  it('reads manifests with continuation lines', () => {
    expect(parseManifest('Main-Class: org.example.Ver\n yLongName\nX: 1\n')).toEqual({ 'Main-Class': 'org.example.VeryLongName', X: '1' });
  });
});
