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
 * Two small-chip firmware readers: ESP-IDF Non-Volatile Storage (the settings an ESP32 keeps in flash: namespaces,
 * keys, numbers, strings, blobs, with page states and CRCs checked), and interrupt/trap vector tables of ARM
 * Cortex-M (initial stack, reset and fault handlers, interrupts) and RISC-V (mtvec jump table or address table).
 */
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';

// ── ESP-IDF NVS ────────────────────────────────────────────────────────────────

const PAGE = 4096, ENTRY = 32;
const PAGE_STATE: Record<number, string> = { 0xffffffff: 'empty', 0xfffffffe: 'active', 0xfffffffc: 'full', 0xfffffff8: 'being freed', 0xfffffff0: 'corrupt' };
const TYPE: Record<number, string> = { 0x01: 'u8', 0x11: 'i8', 0x02: 'u16', 0x12: 'i16', 0x04: 'u32', 0x14: 'i32', 0x08: 'u64', 0x18: 'i64', 0x21: 'string', 0x41: 'blob (v1)', 0x42: 'blob data', 0x48: 'blob index' };

export function espNvs(path: string, o: { offset?: number; size?: number } = {}) {
  const all = readFileSync(path); const start = o.offset ?? 0; const b = all.subarray(start, o.size ? start + o.size : undefined);
  if (b.length < PAGE) throw new Error('An NVS partition is at least one 4096-byte page.');
  const pages: { index: number; state: string; sequence: number | null; version: string | null; headerCrcOk: boolean | null }[] = [];
  const raw: { page: number; slot: number; ns: number; type: number; span: number; chunk: number; key: string; data: Buffer; crcOk: boolean; payload?: Buffer }[] = [];
  for (let p = 0; p + PAGE <= b.length; p += PAGE) {
    const st = b.readUInt32LE(p); const state = PAGE_STATE[st] ?? `0x${st.toString(16)}`;
    if (state === 'empty') { pages.push({ index: p / PAGE, state, sequence: null, version: null, headerCrcOk: null }); continue; }
    const ver = b[p + 8]; const hcrc = b.readUInt32LE(p + 28); const headerCrcOk = (crc32(b.subarray(p + 4, p + 28), 0xffffffff) >>> 0) === hcrc;
    pages.push({ index: p / PAGE, state, sequence: b.readUInt32LE(p + 4), version: ver === 0xff ? 'v1' : ver === 0xfe ? 'v2' : `0x${ver.toString(16)}`, headerCrcOk });
    for (let i = 0; i < 126; i++) {
      const bits = (b[p + 32 + (i >> 2)] >> ((i & 3) * 2)) & 3; if (bits !== 2) continue; // 2 = written, 3 = empty, 0 = erased
      const e = p + 64 + i * ENTRY; const span = b[e + 2] || 1;
      const head = Buffer.concat([b.subarray(e, e + 4), b.subarray(e + 8, e + 32)]); const crcOk = (crc32(head, 0xffffffff) >>> 0) === b.readUInt32LE(e + 4);
      const key = b.toString('latin1', e + 8, e + 24).replace(/\0.*$/s, '');
      const entry = { page: p / PAGE, slot: i, ns: b[e], type: b[e + 1], span, chunk: b[e + 3], key, data: b.subarray(e + 24, e + 32), crcOk, payload: span > 1 ? b.subarray(e + 32, e + span * ENTRY) : undefined };
      raw.push(entry); i += span - 1;
    }
  }
  const namespaces = new Map<number, string>(raw.filter((x) => x.ns === 0 && x.type === 0x01).map((x) => [x.data[0], x.key]));
  const blobChunks = new Map<string, Buffer[]>();
  for (const x of raw.filter((y) => y.type === 0x42)) { const k = `${x.ns}/${x.key}`; const len = x.data.readUInt16LE(0); const arr = blobChunks.get(k) ?? []; arr[x.chunk] = x.payload!.subarray(0, len); blobChunks.set(k, arr); }
  const values: { namespace: string; key: string; type: string; value: string | number | null; bytes: number | null; crcOk: boolean; dataCrcOk: boolean | null; page: number }[] = [];
  for (const x of raw) {
    if (x.ns === 0 || x.type === 0x42) continue; const t = TYPE[x.type] ?? `0x${x.type.toString(16)}`; let value: string | number | null = null, bytes: number | null = null, dataCrcOk: boolean | null = null;
    switch (x.type) {
      case 0x01: value = x.data.readUInt8(0); break; case 0x11: value = x.data.readInt8(0); break; case 0x02: value = x.data.readUInt16LE(0); break; case 0x12: value = x.data.readInt16LE(0); break;
      case 0x04: value = x.data.readUInt32LE(0); break; case 0x14: value = x.data.readInt32LE(0); break; case 0x08: value = x.data.readBigUInt64LE(0).toString(); break; case 0x18: value = x.data.readBigInt64LE(0).toString(); break;
      case 0x21: case 0x41: { bytes = x.data.readUInt16LE(0); const d = x.payload?.subarray(0, bytes) ?? Buffer.alloc(0); dataCrcOk = (crc32(d, 0xffffffff) >>> 0) === x.data.readUInt32LE(4);
        value = x.type === 0x21 ? d.toString('utf8').replace(/\0+$/, '') : d.subarray(0, 64).toString('hex'); break; }
      case 0x48: { bytes = x.data.readUInt32LE(0); const chunks = blobChunks.get(`${x.ns}/${x.key}`) ?? []; const d = Buffer.concat(chunks.filter(Boolean)); value = d.subarray(0, 64).toString('hex'); dataCrcOk = d.length === bytes; break; }
    }
    values.push({ namespace: namespaces.get(x.ns) ?? `#${x.ns}`, key: x.key, type: t === 'blob index' ? 'blob' : t, value, bytes, crcOk: x.crcOk, dataCrcOk, page: x.page });
  }
  const bad = values.filter((v) => !v.crcOk || v.dataCrcOk === false).length + pages.filter((p) => p.headerCrcOk === false).length;
  return { file: path, offset: start, size: b.length, pages, namespaces: [...namespaces.values()], values, notes: [...(bad ? [`${bad} entr(ies) or page header(s) fail their CRC.`] : []), ...(!values.length ? ['No written entries: an empty partition, or not NVS (try --offset with the partition table\'s NVS offset).'] : []), 'Encrypted NVS (nvs_keys) is not decrypted.'] };
}

// ── Vector tables ──────────────────────────────────────────────────────────────

const CORTEX_M = ['initial stack pointer', 'Reset', 'NMI', 'HardFault', 'MemManage', 'BusFault', 'UsageFault', 'SecureFault', 'reserved', 'reserved', 'reserved', 'SVCall', 'DebugMonitor', 'reserved', 'PendSV', 'SysTick'];
const hex = (n: number) => `0x${(n >>> 0).toString(16).padStart(8, '0')}`;

export function vectorTable(path: string, o: { arch?: 'arm-m' | 'riscv' | 'auto'; offset?: number; loadAddress?: number; entries?: number; riscvMode?: 'jumps' | 'addresses' } = {}) {
  const b = readFileSync(path); const off = o.offset ?? 0; const base = o.loadAddress ?? 0; if (off + 8 > b.length) throw new Error('The table offset is past the end of the file.');
  const w = (i: number) => b.readUInt32LE(off + i * 4); const inImage = (a: number) => a >= base && a < base + b.length;
  const looksArm = (w(0) & 3) === 0 && (w(1) & 1) === 1 && (w(0) >>> 28 === 2 || w(0) >>> 28 === 1 || w(0) >>> 24 === 0x20);
  const looksRv = (w(0) & 0x7f) === 0x6f;
  const arch = o.arch && o.arch !== 'auto' ? o.arch : looksArm ? 'arm-m' : looksRv ? 'riscv' : 'arm-m';
  const notes: string[] = [];
  if (arch === 'arm-m') {
    const sp = w(0), reset = w(1); const max = Math.min(o.entries ?? 256, Math.floor((b.length - off) / 4));
    const rows: { index: number; name: string; address: string; handler: string | null; inImage: boolean | null; note?: string }[] = [{ index: 0, name: CORTEX_M[0], address: hex(sp), handler: null, inImage: null, note: (sp & 7) ? 'not 8-byte aligned' : undefined }];
    let defaultHandler: number | null = null; const counts = new Map<number, number>();
    for (let i = 1; i < max; i++) { const v = w(i);
      // Past the core vectors, stop at the first value that is not a Thumb address in the image (and not 0).
      if (i >= 16 && o.entries === undefined && v !== 0 && (!(v & 1) || (base && !inImage(v & ~1)))) break;
      const name = i < 16 ? CORTEX_M[i] : `IRQ${i - 16}`; const h = v ? v & ~1 : null; if (h) counts.set(h, (counts.get(h) ?? 0) + 1);
      rows.push({ index: i, name, address: hex(v), handler: h === null ? null : hex(h), inImage: h === null ? null : base ? inImage(h) : null, note: v && !(v & 1) && !name.startsWith('reserved') ? 'not a Thumb address' : undefined }); }
    if (o.entries === undefined) while (rows.length > 16 && rows.at(-1)!.handler === null) rows.pop(); // padding after the table, not empty interrupt slots
    const top = [...counts].sort((a, z) => z[1] - a[1])[0]; if (top && top[1] > 3) defaultHandler = top[0];
    if (!(reset & 1)) notes.push('The reset value is not a Thumb address: this may not be a Cortex-M vector table (try another offset).');
    if (!base) notes.push('No load address given: handler addresses are shown as written; give load_address (e.g. 0x08000000) to check they fall inside the image.');
    return { file: path, arch: 'ARM Cortex-M', offset: off, loadAddress: hex(base), initialStack: hex(sp), reset: hex(reset & ~1), resetFileOffset: base && inImage(reset & ~1) ? (reset & ~1) - base : null,
      interrupts: Math.max(0, rows.length - 16), defaultHandler: defaultHandler === null ? null : hex(defaultHandler), sharedByDefault: defaultHandler === null ? 0 : counts.get(defaultHandler)!, vectors: rows, notes };
  }
  const max = Math.min(o.entries ?? 64, Math.floor((b.length - off) / 4)); const rows: { index: number; name: string; target: string | null; instruction: string }[] = [];
  const mode = o.riscvMode ?? (looksRv ? 'jumps' : 'addresses');
  let firstTarget = Infinity;
  for (let i = 0; i < max; i++) { if (o.entries === undefined && mode === 'jumps' && base + off + i * 4 >= firstTarget) break; // the table ends where the code it jumps to begins
    const ins = w(i); const name = i === 0 ? 'exceptions (or reset)' : i === 3 ? 'machine software interrupt' : i === 7 ? 'machine timer interrupt' : i === 11 ? 'machine external interrupt' : i >= 16 ? `local interrupt ${i - 16}` : `cause ${i}`;
    if (mode === 'addresses') { rows.push({ index: i, name, target: hex(ins), instruction: 'address' }); continue; }
    if ((ins & 0x7f) !== 0x6f) { if (o.entries === undefined && i > 0) break; rows.push({ index: i, name, target: null, instruction: hex(ins) }); continue; }
    const imm = (((ins >>> 31) & 1) << 20) | (((ins >>> 12) & 0xff) << 12) | (((ins >>> 20) & 1) << 11) | (((ins >>> 21) & 0x3ff) << 1); const sImm = imm & 0x100000 ? imm - 0x200000 : imm;
    firstTarget = Math.min(firstTarget, base + off + i * 4 + sImm); rows.push({ index: i, name, target: hex(base + off + i * 4 + sImm), instruction: `jal x${(ins >>> 7) & 31}, ${sImm}` }); }
  if (!base) notes.push('No load address given: jump targets assume the file starts at address 0.');
  return { file: path, arch: 'RISC-V', mode: mode === 'jumps' ? 'vectored (jump per cause)' : 'address table', offset: off, loadAddress: hex(base), entries: rows.length, vectors: rows, notes };
}
