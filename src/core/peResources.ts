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
 * Interface text stored in Windows program resources: menus, dialog boxes and string tables.
 * These show what a program's windows and commands are, which is what a build brief needs.
 * Formats: Microsoft's MENUITEMTEMPLATE / MENUEX, DLGTEMPLATE / DLGTEMPLATEEX and RT_STRING.
 */

export type PeMenu = { id: number | string; items: string[] };
export type PeDialogControl = { kind: string; text: string; id: number };
export type PeDialog = { id: number | string; caption: string; controls: PeDialogControl[] };
export type PeUiText = { menus: PeMenu[]; dialogs: PeDialog[]; strings: Array<{ id: number; text: string }> };

const u16 = (b: Uint8Array, o: number) => (o + 1 < b.length ? b[o] | (b[o + 1] << 8) : 0);
const u32 = (b: Uint8Array, o: number) => (o + 3 < b.length ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : 0);

/** Zero-terminated UTF-16LE text; returns the text and the offset after the terminator. */
function wstr(b: Uint8Array, o: number, max = 2048): { text: string; next: number } {
  let s = '';
  let i = o;
  while (i + 1 < b.length) {
    const c = u16(b, i);
    i += 2;
    if (c === 0) break;
    if (s.length < max) s += String.fromCharCode(c);
  }
  return { text: s, next: i };
}

/** A sz_Or_Ord field: nothing (0x0000), an ordinal (0xFFFF then a number), or a string. */
function szOrOrd(b: Uint8Array, o: number): { text: string; ord?: number; next: number } {
  const first = u16(b, o);
  if (first === 0) return { text: '', next: o + 2 };
  if (first === 0xffff) return { text: '', ord: u16(b, o + 2), next: o + 4 };
  const w = wstr(b, o);
  return { text: w.text, next: w.next };
}

const align4 = (o: number) => (o + 3) & ~3;

/** One RT_STRING block holds 16 strings, each a length (in UTF-16 units) then the text. */
export function readStringBlock(b: Uint8Array, blockId: number): Array<{ id: number; text: string }> {
  const out: Array<{ id: number; text: string }> = [];
  let o = 0;
  for (let i = 0; i < 16 && o + 1 < b.length; i++) {
    const len = u16(b, o);
    o += 2;
    if (len > 0) {
      let s = '';
      for (let k = 0; k < len && o + 1 < b.length; k++, o += 2) s += String.fromCharCode(u16(b, o));
      out.push({ id: (blockId - 1) * 16 + i, text: s });
    }
  }
  return out;
}

/** Menu items as "File > Open\tCtrl+O" paths (separators left out). */
export function readMenu(b: Uint8Array): string[] {
  const items: string[] = [];
  const version = u16(b, 0);
  const clean = (t: string) => t.replace(/&(?!&)/g, '').replace(/&&/g, '&');
  if (version === 1) {
    // MENUEX: header (wVersion, wOffset), then items aligned to 4 bytes.
    let o = 4 + u16(b, 2);
    const walk = (prefix: string[], depth: number): void => {
      while (o + 14 <= b.length && items.length < 2000) {
        o = align4(o);
        const type = u32(b, o), flags = u16(b, o + 12);
        const t = wstr(b, o + 14);
        o = align4(t.next);
        const isSep = (type & 0x800) !== 0 || (!t.text && !(flags & 1));
        if (!isSep && t.text) items.push([...prefix, clean(t.text)].join(' > '));
        if (flags & 1) { o += 4; if (depth < 8) walk([...prefix, clean(t.text)], depth + 1); }
        if (flags & 0x80) return;
      }
    };
    walk([], 0);
    return items;
  }
  // Classic menu: header (wVersion 0, cbHeaderSize), then MENUITEMTEMPLATE entries.
  let o = 4 + u16(b, 2);
  const walk = (prefix: string[], depth: number): void => {
    while (o + 2 <= b.length && items.length < 2000) {
      const flags = u16(b, o);
      o += 2;
      const popup = (flags & 0x10) !== 0;
      if (!popup) o += 2; // command id
      const t = wstr(b, o);
      o = t.next;
      if (t.text) items.push([...prefix, clean(t.text)].join(' > '));
      if (popup && depth < 8) walk([...prefix, clean(t.text)], depth + 1);
      if (flags & 0x80) return;
    }
  };
  walk([], 0);
  return items;
}

const CONTROL_CLASS: Record<number, string> = { 0x80: 'button', 0x81: 'text box', 0x82: 'label', 0x83: 'list', 0x84: 'scroll bar', 0x85: 'drop-down list' };

function controlKind(cls: { text: string; ord?: number }, style: number): string {
  if (cls.ord !== undefined) {
    if (cls.ord === 0x80) {
      const bs = style & 0xf;
      return bs === 2 || bs === 3 ? 'checkbox' : bs === 4 || bs === 9 ? 'option' : bs === 7 ? 'group' : 'button';
    }
    return CONTROL_CLASS[cls.ord] ?? `control ${cls.ord}`;
  }
  const n = cls.text.toLowerCase();
  if (n.includes('listview')) return 'list';
  if (n.includes('treeview')) return 'tree';
  if (n.includes('tabcontrol')) return 'tabs';
  if (n.includes('progress')) return 'progress bar';
  if (n.includes('trackbar')) return 'slider';
  if (n.includes('updown')) return 'number spinner';
  if (n.includes('richedit')) return 'text box';
  if (n.includes('combobox')) return 'drop-down list';
  if (n.includes('syslink')) return 'link';
  return cls.text || 'control';
}

/** Dialog caption and controls (DLGTEMPLATE or DLGTEMPLATEEX). */
export function readDialog(b: Uint8Array): { caption: string; controls: PeDialogControl[] } {
  const ex = u16(b, 0) === 1 && u16(b, 2) === 0xffff;
  let o: number, style: number, count: number;
  if (ex) { style = u32(b, 12); count = u16(b, 16); o = 26; }
  else { style = u32(b, 0); count = u16(b, 8); o = 18; }
  const menu = szOrOrd(b, o); o = menu.next;
  const cls = szOrOrd(b, o); o = cls.next;
  const title = wstr(b, o); o = title.next;
  if (style & 0x40) { // DS_SETFONT
    o += ex ? 6 : 2;
    o = wstr(b, o).next;
  }
  const controls: PeDialogControl[] = [];
  for (let i = 0; i < count && i < 500 && o < b.length; i++) {
    o = align4(o);
    let cstyle: number, id: number;
    if (ex) { cstyle = u32(b, o + 8); id = u32(b, o + 20); o += 24; }
    else { cstyle = u32(b, o); id = u16(b, o + 16); o += 18; }
    const c = szOrOrd(b, o); o = c.next;
    const t = szOrOrd(b, o); o = t.next;
    const extra = u16(b, o); o += 2 + extra;
    const text = t.text.replace(/&(?!&)/g, '').replace(/&&/g, '&');
    controls.push({ kind: controlKind(c, cstyle), text, id });
  }
  return { caption: title.text, controls };
}

type Leaf = { type: number | string; id: number | string };

/** Reads every menu, dialog and string table from the resource leaves. */
export function readUiText(leaves: Leaf[], bytes: (l: Leaf) => Uint8Array): PeUiText {
  const menus: PeMenu[] = [], dialogs: PeDialog[] = [], strings: Array<{ id: number; text: string }> = [];
  const seen = new Set<string>();
  for (const l of leaves) {
    // Resources can exist once per language; keep the first of each id.
    const key = `${l.type}:${l.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (l.type === 4 && menus.length < 50) menus.push({ id: l.id, items: readMenu(bytes(l)) });
      else if (l.type === 5 && dialogs.length < 300) dialogs.push({ id: l.id, ...readDialog(bytes(l)) });
      else if (l.type === 6 && typeof l.id === 'number' && strings.length < 20000) strings.push(...readStringBlock(bytes(l), l.id));
    } catch { /* a damaged resource is skipped */ }
  }
  strings.sort((a, z) => a.id - z.id);
  return { menus, dialogs, strings };
}
