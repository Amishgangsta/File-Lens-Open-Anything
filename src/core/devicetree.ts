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
 * Flattened device trees (.dtb, overlays .dtbo, and DTBs found inside firmware): header, memory reservations, the full
 * node tree, readable source (.dts) with phandle references turned back into &labels where the provider's
 * "#…-cells" tells how to split the list, a hardware summary (model, CPUs, memory, enabled devices, boot arguments),
 * and overlay fragments with their targets and RPi-style parameters (__overrides__).
 * encodeStruct() rebuilds the structure block from the parsed tree, so a byte-for-byte round trip proves nothing was
 * missed. Pure: works on the file's bytes.
 */

export interface DtProp { name: string; value: Uint8Array; nameOff: number }
export interface DtNode { name: string; props: DtProp[]; children: DtNode[]; path: string; offset: number }
export interface DtHeader { totalSize: number; offStruct: number; offStrings: number; offRsvmap: number; version: number; lastCompVersion: number; bootCpu: number; sizeStrings: number; sizeStruct: number }
export interface DeviceTree {
  header: DtHeader;
  reservations: { address: bigint; size: bigint }[];
  root: DtNode;
  labels: Map<string, string>; // path -> label (from __symbols__)
  phandles: Map<number, string>; // phandle -> path
  overlay: boolean;
  nodeCount: number; propCount: number;
  notes: string[];
}

const FDT_MAGIC = 0xd00dfeed;
export const isDtb = (b: Uint8Array, o = 0) => b.length >= o + 40 && b[o] === 0xd0 && b[o + 1] === 0x0d && b[o + 2] === 0xfe && b[o + 3] === 0xed;

/** Finds DTBs inside a larger file (firmware, kernel, boot image): offsets where a valid header starts. */
export function findDtbs(b: Uint8Array, max = 64): { offset: number; size: number }[] {
  const out: { offset: number; size: number }[] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = b.indexOf(0xd0); i >= 0 && i + 40 <= b.length && out.length < max; i = b.indexOf(0xd0, i + 1)) {
    if (!isDtb(b, i)) continue;
    const total = dv.getUint32(i + 4), offStruct = dv.getUint32(i + 8), offStrings = dv.getUint32(i + 12), version = dv.getUint32(i + 20);
    if (total < 40 || i + total > b.length || offStruct >= total || offStrings > total || version < 1 || version > 17) continue;
    if (dv.getUint32(i + offStruct) !== 1) continue; // first token must be BEGIN_NODE
    out.push({ offset: i, size: total }); i += total - 1;
  }
  return out;
}

export function readDeviceTree(b: Uint8Array): DeviceTree {
  if (!isDtb(b)) throw new Error('Not a flattened device tree (magic 0xd00dfeed missing)');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u32 = (o: number) => dv.getUint32(o);
  const header: DtHeader = { totalSize: u32(4), offStruct: u32(8), offStrings: u32(12), offRsvmap: u32(16), version: u32(20), lastCompVersion: u32(24), bootCpu: u32(28), sizeStrings: u32(32), sizeStruct: header36(b, dv) };
  if (u32(0) !== FDT_MAGIC) throw new Error('bad magic');
  const notes: string[] = [];
  if (header.totalSize > b.length) notes.push(`The header says ${header.totalSize} bytes, but the file has ${b.length}.`);
  const reservations: DeviceTree['reservations'] = [];
  for (let o = header.offRsvmap; o + 16 <= b.length; o += 16) { const a = dv.getBigUint64(o), s = dv.getBigUint64(o + 8); if (a === 0n && s === 0n) break; reservations.push({ address: a, size: s }); }
  const str = (off: number) => { const o = header.offStrings + off; let e = o; while (e < b.length && b[e]) e++; return new TextDecoder().decode(b.subarray(o, e)); };
  const endStruct = header.version >= 17 ? header.offStruct + header.sizeStruct : header.offStrings;
  let o = header.offStruct, nodeCount = 0, propCount = 0;
  const stack: DtNode[] = []; let root: DtNode | undefined;
  while (o + 4 <= Math.min(endStruct, b.length)) {
    const tok = u32(o); o += 4;
    if (tok === 1) {
      let e = o; while (e < b.length && b[e]) e++;
      const name = new TextDecoder().decode(b.subarray(o, e));
      const parent = stack[stack.length - 1];
      const node: DtNode = { name, props: [], children: [], path: parent ? (parent.path === '/' ? '' : parent.path) + '/' + name : '/', offset: o - 4 };
      if (parent) parent.children.push(node); else root = node;
      stack.push(node); nodeCount++;
      o = (e + 1 + 3) & ~3;
    } else if (tok === 2) { stack.pop(); }
    else if (tok === 3) {
      const len = u32(o), nameOff = u32(o + 4); o += 8;
      const node = stack[stack.length - 1];
      if (!node) throw new Error(`Property outside a node at ${o}`);
      node.props.push({ name: str(nameOff), value: b.subarray(o, o + len), nameOff }); propCount++;
      o = (o + len + 3) & ~3;
    } else if (tok === 4) { /* NOP */ }
    else if (tok === 9) break;
    else throw new Error(`Unknown token 0x${tok.toString(16)} at byte ${o - 4}`);
  }
  if (!root) throw new Error('No root node');
  if (stack.length) notes.push(`${stack.length} node(s) were not closed.`);
  const labels = new Map<string, string>();
  const sym = root.children.find((c) => c.name === '__symbols__');
  if (sym) for (const p of sym.props) { const path = cstr(p.value); if (path && !labels.has(path)) labels.set(path, p.name); }
  const phandles = new Map<number, string>();
  const walk = (n: DtNode) => { for (const p of n.props) if ((p.name === 'phandle' || p.name === 'linux,phandle') && p.value.length === 4) phandles.set(new DataView(p.value.buffer, p.value.byteOffset).getUint32(0), n.path); n.children.forEach(walk); };
  walk(root);
  const overlay = root.children.some((c) => c.name === '__fixups__' || c.name === '__local_fixups__' || c.children.some((x) => x.name === '__overlay__'));
  return { header, reservations, root, labels, phandles, overlay, nodeCount, propCount, notes };
}
function header36(b: Uint8Array, dv: DataView) { return b.length >= 40 && dv.getUint32(20) >= 17 ? dv.getUint32(36) : 0; }

const cstr = (v: Uint8Array) => { const z = v.indexOf(0); return new TextDecoder().decode(z >= 0 ? v.subarray(0, z) : v); };
const cells = (v: Uint8Array) => { const dv = new DataView(v.buffer, v.byteOffset, v.byteLength); const out: number[] = []; for (let i = 0; i + 4 <= v.length; i += 4) out.push(dv.getUint32(i)); return out; };
const getProp = (n: DtNode, name: string) => n.props.find((p) => p.name === name);
export const propText = (n: DtNode, name: string) => { const p = getProp(n, name); return p ? strings(p.value)?.join(', ') ?? cstr(p.value) : undefined; };

/** Strings if the value is one or more printable NUL-terminated strings (dtc's rule). */
function strings(v: Uint8Array): string[] | undefined {
  if (!v.length || v[v.length - 1] !== 0) return undefined;
  const out: string[] = []; let s = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] === 0) { if (i === s) return undefined; out.push(new TextDecoder().decode(v.subarray(s, i))); s = i + 1; }
    else if (v[i] < 0x20 || v[i] > 0x7e) return undefined;
  }
  return out;
}

const hx = (n: number) => '0x' + n.toString(16).padStart(2, '0');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/** Properties holding phandle + arguments, and the provider property that says how many argument cells follow. */
const PH_LISTS: [RegExp, string][] = [
  [/^clocks$|^assigned-clocks$|^assigned-clock-parents$/, '#clock-cells'], [/^resets$/, '#reset-cells'], [/^dmas$/, '#dma-cells'], [/^phys$/, '#phy-cells'],
  [/^interrupts-extended$/, '#interrupt-cells'], [/(^|-)gpios?$/, '#gpio-cells'], [/^pwms$/, '#pwm-cells'], [/^iommus$/, '#iommu-cells'], [/^mboxes$/, '#mbox-cells'],
  [/^power-domains$/, '#power-domain-cells'], [/^thermal-sensors$/, '#thermal-sensor-cells'], [/^io-channels$/, '#io-channel-cells'], [/^sound-dai$/, '#sound-dai-cells'],
  [/^interconnects$/, '#interconnect-cells'], [/^nvmem-cells$/, '#nvmem-cell-cells'],
];
const PH_SINGLE = /^(interrupt-parent|interrupt-affinity|pinctrl-\d+|.*-supply|phy-handle|remote-endpoint|memory-region|msi-parent|cpu|ports|sound-dai|i2c-bus|ddc-i2c-bus|nvmem|operating-points-v2|cpu-idle-states|next-level-cache|trip|cooling-device|firmware|syscon|mboxes|backlight)$/;

/** Renders the tree as device-tree source, with &labels for phandle references when they can be resolved. */
export function toDts(t: DeviceTree, maxLines = 200000): string {
  const lines: string[] = ['/dts-v1/;'];
  if (t.overlay) lines.push('/plugin/;');
  lines.push('');
  for (const r of t.reservations) lines.push(`/memreserve/ 0x${r.address.toString(16)} 0x${r.size.toString(16)};`);
  const byPath = new Map<string, DtNode>();
  const index = (n: DtNode) => { byPath.set(n.path, n); n.children.forEach(index); };
  index(t.root);
  // overlays: __fixups__ says which cells hold a reference to a label outside the overlay ("path:prop:byteoffset")
  const fix = new Map<string, string>();
  const fx = t.root.children.find((c) => c.name === '__fixups__');
  if (fx) for (const p of fx.props) for (const loc of strings(p.value) ?? []) fix.set(loc, p.name);
  const ref = (ph: number) => { const path = t.phandles.get(ph); if (!path) return undefined; const l = t.labels.get(path); return l ? `&${l}` : `&{${path}}`; };
  const providerCells = (ph: number, cellsProp: string) => { const path = t.phandles.get(ph); const n = path && byPath.get(path); const p = n && getProp(n, cellsProp); return p && p.value.length === 4 ? cells(p.value)[0] : undefined; };
  const value = (p: DtProp, path: string): string => {
    const v = p.value;
    if (fix.size && v.length % 4 === 0 && [...fix.keys()].some((k) => k.startsWith(`${path}:${p.name}:`))) {
      return ` = <${cells(v).map((x, i) => (fix.has(`${path}:${p.name}:${i * 4}`) ? `&${fix.get(`${path}:${p.name}:${i * 4}`)}` : hx(x))).join(' ')}>`;
    }
    if (!v.length) return '';
    const s = strings(v);
    if (s && !/^(reg|ranges|phandle|interrupts)$/.test(p.name)) return ' = ' + s.map((x) => `"${esc(x)}"`).join(', ');
    if (v.length % 4 === 0) {
      const c = cells(v);
      if (PH_SINGLE.test(p.name)) { const parts = c.map((x) => ref(x) ?? hx(x)); return ` = <${parts.join(' ')}>`; }
      const list = PH_LISTS.find(([re]) => re.test(p.name));
      if (list) {
        const groups: string[] = []; let i = 0; let ok = true;
        while (i < c.length) { const r = ref(c[i]); const n = providerCells(c[i], list[1]); if (!r || n === undefined || i + 1 + n > c.length) { ok = false; break; } groups.push(`<${[r, ...c.slice(i + 1, i + 1 + n).map(hx)].join(' ')}>`); i += 1 + n; }
        if (ok) return ' = ' + groups.join(', ');
      }
      return ` = <${c.map(hx).join(' ')}>`;
    }
    return ` = [${[...v].map((x) => x.toString(16).padStart(2, '0')).join(' ')}]`;
  };
  const emit = (n: DtNode, depth: number) => {
    if (lines.length > maxLines) return;
    const ind = '\t'.repeat(depth);
    const label = t.labels.get(n.path);
    lines.push(`${ind}${label ? label + ': ' : ''}${n.name || '/'} {`);
    for (const p of n.props) lines.push(`${ind}\t${p.name}${value(p, n.path)};`);
    for (const c of n.children) { lines.push(''); emit(c, depth + 1); }
    lines.push(`${ind}};`);
  };
  emit(t.root, 0);
  if (lines.length > maxLines) lines.push(`/* … cut at ${maxLines} lines */`);
  return lines.join('\n');
}

/** Rebuilds the structure block from the parsed tree (same string offsets), for the round-trip check. */
export function encodeStruct(t: DeviceTree): Uint8Array {
  const parts: number[] = [];
  const u32 = (v: number) => parts.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const pad = () => { while (parts.length % 4) parts.push(0); };
  const emit = (n: DtNode) => {
    u32(1); parts.push(...new TextEncoder().encode(n.name), 0); pad();
    for (const p of n.props) { u32(3); u32(p.value.length); u32(p.nameOff); for (const x of p.value) parts.push(x); pad(); }
    n.children.forEach(emit); u32(2);
  };
  emit(t.root); u32(9);
  return new Uint8Array(parts);
}

export interface DtSummary {
  model?: string; compatible?: string; bootargs?: string; stdout?: string;
  cpus: { path: string; compatible?: string; status?: string }[];
  memory: { path: string; reg: string }[];
  devices: { path: string; compatible: string; status: string }[];
  aliases: [string, string][];
  fragments: { name: string; target: string; props: string[]; nodes: string[] }[];
  overrides: string[];
}

/** What hardware the tree describes (or, for overlays, what each fragment changes). */
export function summarise(t: DeviceTree): DtSummary {
  const r = t.root;
  const chosen = r.children.find((c) => c.name === 'chosen');
  const cpusNode = r.children.find((c) => c.name === 'cpus');
  const cpus = (cpusNode?.children ?? []).filter((c) => c.name.startsWith('cpu@') || propText(c, 'device_type') === 'cpu').map((c) => ({ path: c.path, compatible: propText(c, 'compatible'), status: propText(c, 'status') }));
  const memory = r.children.filter((c) => c.name.startsWith('memory') && getProp(c, 'reg')).map((c) => ({ path: c.path, reg: cells(getProp(c, 'reg')!.value).map(hx).join(' ') }));
  const devices: DtSummary['devices'] = [];
  const walk = (n: DtNode) => { if (n.name.startsWith('__')) return; const comp = propText(n, 'compatible'); if (comp && n !== r) devices.push({ path: n.path, compatible: comp, status: propText(n, 'status') ?? 'okay' }); n.children.forEach(walk); };
  walk(r);
  const aliasNode = r.children.find((c) => c.name === 'aliases');
  const aliases: [string, string][] = (aliasNode?.props ?? []).map((p) => [p.name, cstr(p.value)]);
  // overlays
  const fixups = new Map<string, string>(); // "/fragment@0:target:0" -> label
  const fx = r.children.find((c) => c.name === '__fixups__');
  if (fx) for (const p of fx.props) for (const loc of strings(p.value) ?? []) fixups.set(loc.replace(/:\d+$/, ''), p.name);
  const fragments: DtSummary['fragments'] = [];
  for (const c of r.children) {
    const ov = c.children.find((x) => x.name === '__overlay__');
    if (!ov) continue;
    const tp = propText(c, 'target-path');
    const target = tp ? tp : fixups.has(`${c.path}:target`) ? `&${fixups.get(`${c.path}:target`)}` : getProp(c, 'target') ? `phandle ${hx(cells(getProp(c, 'target')!.value)[0])}` : '?';
    fragments.push({ name: c.name, target, props: ov.props.map((p) => p.name), nodes: ov.children.map((x) => x.name) });
  }
  const ovr = r.children.find((c) => c.name === '__overrides__');
  return {
    model: propText(r, 'model'), compatible: propText(r, 'compatible'), bootargs: chosen && propText(chosen, 'bootargs'), stdout: chosen && propText(chosen, 'stdout-path'),
    cpus, memory, devices, aliases, fragments, overrides: (ovr?.props ?? []).map((p) => p.name),
  };
}
