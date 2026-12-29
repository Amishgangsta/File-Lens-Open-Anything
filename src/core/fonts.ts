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
/** Web font declarations read from style sheet text (observations only; no code is kept). */

/** @font-face blocks in a style sheet's text: family, weight, style and the font file addresses. */
export function fontFacesFromCss(css: string, base: string): Array<{ family: string; weight: string; style: string; urls: string[] }> {
  const out: Array<{ family: string; weight: string; style: string; urls: string[] }> = [];
  for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const body = m[1];
    const family = (/font-family\s*:\s*([^;]+)/.exec(body)?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
    const weight = (/font-weight\s*:\s*([^;]+)/.exec(body)?.[1] ?? '400').trim();
    const style = (/font-style\s*:\s*([^;]+)/.exec(body)?.[1] ?? 'normal').trim();
    const urls = [...body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((u) => { try { return new URL(u[1], base).toString(); } catch { return ''; } }).filter((u) => u && !u.startsWith('data:'));
    if (family) out.push({ family, weight, style, urls });
  }
  return out;
}
