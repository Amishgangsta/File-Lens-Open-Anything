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
 * A small terminal screen: replays what a program wrote to its terminal and gives the screen a person would
 * see at the end (text only). Handles printing with line wrap, carriage return, line feed, backspace, tab,
 * cursor moves (CSI A B C D E F G H f d), erasing (CSI J K X), insert/delete (CSI @ P L M), scrolling
 * (CSI S T, scroll region CSI r), save/restore cursor, the alternate screen (CSI ?1049/?47/?1047 h/l), resizes;
 * colours and other settings are ignored.
 */
/* eslint-disable no-control-regex -- terminal escape sequences are made of control characters */
export class TerminalScreen {
  private main: string[][]; private alt: string[][] | null = null;
  private x = 0; private y = 0; private saved = { x: 0, y: 0 }; private top = 0; private bottom: number;
  private pending = ''; private wrapNext = false;
  constructor(public cols = 80, public rows = 24) { this.main = this.blank(rows); this.bottom = rows - 1; }
  private blank(n: number) { return Array.from({ length: n }, () => Array<string>(this.cols).fill(' ')); }
  private get buf() { return this.alt ?? this.main; }

  resize(cols: number, rows: number) {
    const fit = (b: string[][]) => { const out = b.slice(Math.max(0, b.length - rows)).map((r) => [...r.slice(0, cols), ...Array<string>(Math.max(0, cols - r.length)).fill(' ')]); while (out.length < rows) out.push(Array<string>(cols).fill(' ')); return out; };
    this.cols = cols; this.rows = rows; this.main = fit(this.main); if (this.alt) this.alt = fit(this.alt);
    this.top = 0; this.bottom = rows - 1; this.x = Math.min(this.x, cols - 1); this.y = Math.min(this.y, rows - 1);
  }

  private scrollUp(n = 1) { for (let i = 0; i < n; i++) { this.buf.splice(this.top, 1); this.buf.splice(this.bottom, 0, Array<string>(this.cols).fill(' ')); } }
  private scrollDown(n = 1) { for (let i = 0; i < n; i++) { this.buf.splice(this.bottom, 1); this.buf.splice(this.top, 0, Array<string>(this.cols).fill(' ')); } }
  private lineFeed() { if (this.y === this.bottom) this.scrollUp(); else if (this.y < this.rows - 1) this.y++; }
  private put(ch: string) {
    if (this.wrapNext) { this.x = 0; this.lineFeed(); this.wrapNext = false; }
    this.buf[this.y][this.x] = ch;
    if (this.x === this.cols - 1) this.wrapNext = true; else this.x++;
  }

  write(s: string) {
    s = this.pending + s; this.pending = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\x1b') {
        const rest = s.slice(i);
        let m: RegExpExecArray | null;
        if ((m = /^\x1b\[([?>=!]?)([0-9;:]*)([ -/]*)([@-~])/.exec(rest))) { this.csi(m[1], m[2], m[4]); i += m[0].length - 1; continue; }
        if ((m = /^\x1b\][^\x07\x1b]*(\x07|\x1b\\)/.exec(rest))) { i += m[0].length - 1; continue; }
        if ((m = /^\x1b[()*+][0-9A-Za-z]/.exec(rest))) { i += m[0].length - 1; continue; }
        if ((m = /^\x1b([78DEMc=>])/.exec(rest))) {
          const k = m[1];
          if (k === '7') this.saved = { x: this.x, y: this.y }; else if (k === '8') { this.x = this.saved.x; this.y = this.saved.y; }
          else if (k === 'D') this.lineFeed(); else if (k === 'E') { this.x = 0; this.lineFeed(); }
          else if (k === 'M') { if (this.y === this.top) this.scrollDown(); else if (this.y > 0) this.y--; }
          else if (k === 'c') { this.main = this.blank(this.rows); this.alt = null; this.x = this.y = 0; }
          i += 1; continue;
        }
        if (rest.length < 512 && /^\x1b(\[[?>=!]?[0-9;:]*[ -/]*|\][^\x07]*|[()*+])?$/.test(rest)) { this.pending = rest; return; } // unfinished: wait for more
        continue;
      }
      this.wrapNext = this.wrapNext && c >= ' ';
      if (c === '\r') { this.x = 0; this.wrapNext = false; }
      else if (c === '\n' || c === '\v' || c === '\f') { this.lineFeed(); this.wrapNext = false; }
      else if (c === '\b') { if (this.x > 0) this.x--; }
      else if (c === '\t') { this.x = Math.min(this.cols - 1, (Math.floor(this.x / 8) + 1) * 8); }
      else if (c === '\x07' || c < ' ' || c === '\x7f') { /* bell and other controls */ }
      else this.put(c);
    }
  }

  private csi(priv: string, params: string, f: string) {
    const p = params.split(';').map((v) => parseInt(v, 10));
    const n = (k: number, d = 1) => (Number.isFinite(p[k]) && p[k] > 0 ? p[k] : d);
    const clampX = () => { this.x = Math.max(0, Math.min(this.cols - 1, this.x)); }, clampY = () => { this.y = Math.max(0, Math.min(this.rows - 1, this.y)); };
    this.wrapNext = false;
    if (priv === '?') {
      if ((f === 'h' || f === 'l') && p.some((v) => v === 1049 || v === 47 || v === 1047)) {
        if (f === 'h' && !this.alt) { this.saved = { x: this.x, y: this.y }; this.alt = this.blank(this.rows); }
        if (f === 'l' && this.alt) { this.alt = null; this.x = this.saved.x; this.y = this.saved.y; }
      }
      return;
    }
    if (priv) return;
    const row = this.buf[this.y];
    switch (f) {
      case 'A': this.y -= n(0); clampY(); break;
      case 'B': case 'e': this.y += n(0); clampY(); break;
      case 'C': case 'a': this.x += n(0); clampX(); break;
      case 'D': this.x -= n(0); clampX(); break;
      case 'E': this.y += n(0); this.x = 0; clampY(); break;
      case 'F': this.y -= n(0); this.x = 0; clampY(); break;
      case 'G': case '`': this.x = n(0) - 1; clampX(); break;
      case 'd': this.y = n(0) - 1; clampY(); break;
      case 'H': case 'f': this.y = n(0) - 1; this.x = n(1) - 1; clampX(); clampY(); break;
      case 'J': {
        const m = Number.isFinite(p[0]) ? p[0] : 0;
        if (m === 0) { row.fill(' ', this.x); for (let y = this.y + 1; y < this.rows; y++) this.buf[y].fill(' '); }
        else if (m === 1) { row.fill(' ', 0, this.x + 1); for (let y = 0; y < this.y; y++) this.buf[y].fill(' '); }
        else for (const r of this.buf) r.fill(' ');
        break;
      }
      case 'K': { const m = Number.isFinite(p[0]) ? p[0] : 0; if (m === 0) row.fill(' ', this.x); else if (m === 1) row.fill(' ', 0, this.x + 1); else row.fill(' '); break; }
      case 'X': row.fill(' ', this.x, Math.min(this.cols, this.x + n(0))); break;
      case '@': { const k = n(0); row.splice(this.x, 0, ...Array<string>(k).fill(' ')); row.length = this.cols; break; }
      case 'P': { const k = n(0); row.splice(this.x, k); while (row.length < this.cols) row.push(' '); break; }
      case 'L': for (let k = 0; k < n(0); k++) { this.buf.splice(this.bottom, 1); this.buf.splice(this.y, 0, Array<string>(this.cols).fill(' ')); } break;
      case 'M': for (let k = 0; k < n(0); k++) { this.buf.splice(this.y, 1); this.buf.splice(this.bottom, 0, Array<string>(this.cols).fill(' ')); } break;
      case 'S': this.scrollUp(n(0)); break;
      case 'T': this.scrollDown(n(0)); break;
      case 'r': this.top = n(0) - 1; this.bottom = Math.min(this.rows - 1, n(1, this.rows) - 1); if (this.top >= this.bottom) { this.top = 0; this.bottom = this.rows - 1; } this.x = 0; this.y = 0; break;
      case 's': this.saved = { x: this.x, y: this.y }; break;
      case 'u': this.x = this.saved.x; this.y = this.saved.y; break;
      default: break; // colours (m) and the rest change nothing on a text screen
    }
  }

  /** The screen as text lines (trailing spaces and trailing empty lines removed). */
  text(): string[] {
    const lines = this.buf.map((r) => r.join('').replace(/\s+$/, ''));
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return lines;
  }
  cursor() { return { x: this.x, y: this.y, alternateScreen: !!this.alt }; }
}

/** Replays an asciinema-style event list ([time, "o"|"r"|..., data]) and returns the final screen. */
export function replayScreen(events: [number, string, string][], cols = 80, rows = 24, untilSeconds = Infinity) {
  const t = new TerminalScreen(cols, rows);
  for (const [at, kind, data] of events) {
    if (at > untilSeconds) break;
    if (kind === 'o') t.write(data);
    else if (kind === 'r') { const m = /^(\d+)x(\d+)$/.exec(data); if (m) t.resize(Number(m[1]), Number(m[2])); }
  }
  return { lines: t.text(), cursor: t.cursor(), cols: t.cols, rows: t.rows };
}
