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
/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * Layout measurements of a web page: every visible element's box and visual style, so a rebuild
 * can match the original pixel for pixel and word for word: sizes, positions, colours, fonts, the
 * exact words of every text box and where its lines break. Pictures are kept as their frames
 * (size, shape, place); the page's code is never kept.
 */

export type LayoutKind = 'media' | 'icon' | 'text' | 'control' | 'box' | 'container';

export type LayoutElement = {
  i: number;
  /** Index of the nearest measured ancestor, -1 for top level. */
  parent: number;
  tag: string;
  kind: LayoutKind;
  /** Box in page coordinates (CSS pixels at the measured viewport width). */
  x: number; y: number; w: number; h: number;
  position?: 'fixed' | 'sticky' | 'absolute';
  z?: number;
  /** Only styles that are not the browser default. */
  style: Record<string, string>;
  /** For text and controls: the exact words, their length and number of lines. */
  text?: string; chars?: number; lines?: number;
  /** For text over several lines: the words on each line, as the browser broke them. */
  breaks?: string[];
  /** For media: how the picture fills its frame, and its natural aspect ratio if known. */
  fit?: string; aspect?: number;
};

export type LayoutSpec = {
  url: string;
  viewport: { width: number; height: number };
  scrollHeight: number;
  fonts: string[];
  elements: LayoutElement[];
  truncated: boolean;
  /** Window widths (px) at which the page's layout changes, from its media query conditions. */
  breakpoints?: number[];
  /** How things move, observed before animations were settled. */
  motion?: MotionObservation[];
  /** Rows that move sideways on their own (carousels), as watched for a few seconds. */
  movingRows?: MovingRow[];
  /** What was tried and gave no result: not known, which is something else than none. */
  missed?: Array<'motion' | 'movingRows' | 'textLines'>;
  /** SHA-256 of the picture taken right before the measuring, in a website capture. */
  screenshot?: string;
  /** Every line of text as drawn (words, place, font, colour). */
  textLines?: import('./textLines').TextLine[];
};

/** One kind of movement: what moves, for how long, with which easing (no code). */
export type MotionObservation = { kind: 'animation' | 'transition'; what: string; durationMs: number; delayMs?: number; easing: string; repeats: number | 'endless'; count: number };

/**
 * Runs inside the page (serialised with toString, so it must not use anything from outside).
 * Returns the LayoutSpec for the current viewport.
 */
export function measureLayout(maxElements = 2500): LayoutSpec {
  const W = window.innerWidth;
  const sx = window.scrollX, sy = window.scrollY;
  const out: LayoutElement[] = [];
  const index = new Map<Element, number>();
  const fonts = new Set<string>();
  const DEFAULTS: Record<string, string[]> = {
    'background-color': ['rgba(0, 0, 0, 0)', 'transparent'], 'background-image': ['none'], 'border-radius': ['0px'],
    'box-shadow': ['none'], opacity: ['1'], 'text-transform': ['none'], 'letter-spacing': ['normal'], 'text-align': ['start', 'left'],
    'justify-content': ['normal'], 'align-items': ['normal'], gap: ['normal', '0px'], 'flex-direction': ['row'], 'object-fit': ['fill'],
    'backdrop-filter': ['none'], filter: ['none'], transform: ['none', 'matrix(1, 0, 0, 1, 0, 0)'], 'text-decoration-line': ['none'], 'font-style': ['normal'],
    'flex-wrap': ['nowrap'], 'grid-template-columns': ['none'], 'max-width': ['none'],
  };
  const KEYS = ['color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-align', 'font-style', 'text-decoration-line',
    'border-radius', 'box-shadow', 'opacity', 'padding', 'display', 'flex-direction', 'justify-content', 'align-items', 'gap', 'object-fit', 'backdrop-filter', 'filter', 'transform',
    'flex-wrap', 'grid-template-columns', 'max-width'];
  const directText = (el: Element) => {
    let n = 0;
    for (const c of Array.from(el.childNodes)) if (c.nodeType === 3) n += (c.textContent ?? '').replace(/\s+/g, ' ').trim().length;
    return n;
  };
  const pageW = Math.max(document.documentElement.scrollWidth, W);
  const seen = (c: string) => !!c && c !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(c);
  type Clip = { l: number; t: number; r: number; b: number };
  // opacity: the ancestors' opacity multiplied together. clip: the area clipping ancestors leave visible for
  // ordinary boxes; absClip: the same for absolutely positioned boxes, which escape the clipping of any
  // ancestor that is not positioned (as browsers do). Fixed boxes are clipped by nothing above them.
  const htmlOverflowVisible = getComputedStyle(document.documentElement).overflowX === 'visible' && getComputedStyle(document.documentElement).overflowY === 'visible';
  const walk = (el: Element, parent: number, opacity = 1, clip: Clip | null = null, absClip: Clip | null = null) => {
    if (out.length >= maxElements) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    const r = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    if (['script', 'style', 'noscript', 'template', 'meta', 'link', 'head'].includes(tag)) return;
    const op = opacity * Number(cs.opacity);
    if (op <= 0.01) return; // nothing inside a see-through box can be seen
    const fixedHere = cs.position === 'fixed';
    const box: Clip = { l: r.left + sx, t: r.top + sy, r: r.right + sx, b: r.bottom + sy };
    const area = fixedHere ? null : cs.position === 'absolute' ? absClip : clip;
    const shown = area ? { l: Math.max(box.l, area.l), t: Math.max(box.t, area.t), r: Math.min(box.r, area.r), b: Math.min(box.b, area.b) } : box;
    const srOnly = (cs.clip === 'rect(0px, 0px, 0px, 0px)' || /inset\(50%\)/.test(cs.clipPath)) && r.width <= 2 && r.height <= 2;
    const visible = cs.visibility !== 'hidden' && r.width >= 1 && r.height >= 1 && r.width * r.height > 1 && !srOnly
      && shown.r - shown.l >= 1 && shown.b - shown.t >= 1 && box.r > 0 && box.l < pageW;
    const media = ['img', 'video', 'canvas', 'picture', 'iframe'].includes(tag) || (cs.backgroundImage.includes('url(') && r.width * r.height > 400);
    const icon = tag === 'svg' || (media && r.width <= 48 && r.height <= 48);
    const control = ['button', 'input', 'select', 'textarea'].includes(tag) || (tag === 'a' && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.borderTopWidth !== '0px'));
    const chars = directText(el);
    // Only things that draw something count: rounded corners or a see-through border alone draw nothing.
    const border = (['Top', 'Right', 'Bottom', 'Left'] as const).some((s) => cs.getPropertyValue(`border-${s.toLowerCase()}-width`) !== '0px' && cs.getPropertyValue(`border-${s.toLowerCase()}-style`) !== 'none' && seen(cs.getPropertyValue(`border-${s.toLowerCase()}-color`)));
    const boxy = seen(cs.backgroundColor) || cs.backgroundImage !== 'none' || border || cs.boxShadow !== 'none';
    const layoutish = (cs.display.includes('flex') || cs.display.includes('grid')) && el.children.length > 1;
    let me = parent;
    if (visible && (media || icon || control || chars > 0 || boxy || layoutish)) {
      const kind = icon ? 'icon' : media ? 'media' : control ? 'control' : chars > 0 ? 'text' : boxy ? 'box' : 'container';
      const style: Record<string, string> = {};
      for (const k of KEYS) {
        const v = cs.getPropertyValue(k);
        if (!v || (DEFAULTS[k] ?? []).includes(v)) continue;
        if ((kind === 'media' || kind === 'icon') && /^(font|line-height|letter|text)/.test(k)) continue;
        if (/^(flex-|grid-|justify|align-items|gap)/.test(k) && !/flex|grid/.test(cs.display)) continue;
        // Pictures are kept as frames: a background url() becomes "image".
        style[k] = k === 'background-image' ? v.replace(/url\([^)]*\)/g, 'image') : v;
      }
      if (cs.borderTopWidth !== '0px' || cs.borderBottomWidth !== '0px' || cs.borderLeftWidth !== '0px' || cs.borderRightWidth !== '0px') {
        style.border = `${cs.borderTopWidth} ${cs.borderRightWidth} ${cs.borderBottomWidth} ${cs.borderLeftWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`;
      }
      if (chars > 0 || control) fonts.add(cs.fontFamily.split(',')[0].replace(/["']/g, '').trim());
      const e: LayoutElement = {
        i: out.length, parent, tag, kind,
        x: Math.round((r.left + sx) * 10) / 10, y: Math.round((r.top + sy) * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
        style,
      };
      if (cs.position === 'fixed' || cs.position === 'sticky' || cs.position === 'absolute') e.position = cs.position;
      if (cs.zIndex !== 'auto') e.z = Number(cs.zIndex);
      // The exact words: the box's whole text (inline parts included); for inputs, what they show.
      const shownText = (el as HTMLElement).innerText ?? el.textContent ?? '';
      const words = (kind === 'control' && ['input', 'textarea'].includes(tag)
        ? ((el as HTMLInputElement).value || (el as HTMLInputElement).placeholder || '')
        : shownText).replace(/\s+/g, ' ').trim().slice(0, 4000);
      if (words && (chars > 0 || kind === 'control')) e.text = words;
      if (chars > 0) {
        e.chars = chars;
        // Lines only for plain text: a control's height includes its padding.
        if (kind === 'text') {
          const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
          e.lines = Math.max(1, Math.round(r.height / lh));
          if (e.lines > 1) {
            // Where the browser broke the lines: group the words by the line they sit on.
            const rows: string[] = []; let top = NaN; let row: string[] = []; let count = 0;
            const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            const rg = document.createRange();
            for (let n = tw.nextNode(); n && count < 600; n = tw.nextNode()) {
              const t = n.textContent ?? '';
              for (const m of t.matchAll(/\S+/g)) {
                if (++count > 600) break;
                rg.setStart(n, m.index!); rg.setEnd(n, m.index! + m[0].length);
                const rc = rg.getClientRects()[0];
                if (!rc) continue;
                if (!Number.isNaN(top) && rc.top > top + rc.height / 2) { rows.push(row.join(' ')); row = []; }
                if (Number.isNaN(top) || rc.top > top + rc.height / 2) top = rc.top;
                row.push(m[0]);
              }
            }
            if (row.length) rows.push(row.join(' '));
            if (rows.length > 1) e.breaks = rows.slice(0, 60);
          }
        }
      }
      if (kind === 'media') {
        e.fit = cs.objectFit !== 'fill' ? cs.objectFit : cs.backgroundSize !== 'auto' ? `background ${cs.backgroundSize} ${cs.backgroundPosition}` : undefined;
        const im = el as HTMLImageElement & HTMLVideoElement;
        const nw = im.naturalWidth || im.videoWidth, nh = im.naturalHeight || im.videoHeight;
        if (nw && nh) e.aspect = Math.round((nw / nh) * 1000) / 1000;
      }
      me = out.length;
      index.set(el, me);
      out.push(e);
    }
    if (tag === 'svg' || (media && tag !== 'picture')) return; // do not measure inside pictures and icons
    if (cs.visibility === 'hidden' && el.children.length === 0) return;
    // The page's own overflow belongs to the window (html always; body when html leaves it visible).
    const pageBox = el === document.documentElement || (el === document.body && htmlOverflowVisible);
    const clips = !pageBox && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || (cs.clipPath !== 'none' && !srOnly));
    const inner = clips ? shown : area;
    const innerAbs = cs.position !== 'static' ? inner : absClip; // absolute children escape a clipping box that is not positioned
    for (const c of Array.from(el.children)) walk(c, me, op, inner, innerAbs);
    // Open shadow roots (web components) are part of the page's layout too.
    const sr = (el as HTMLElement).shadowRoot;
    if (sr) for (const c of Array.from(sr.children)) walk(c, me, op, inner, innerAbs);
  };
  walk(document.body, -1);
  void index;
  // Breakpoints: only the widths in the page's media conditions (style sheets from other sites cannot be read).
  const bps = new Set<number>();
  const scan = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const cond = (rule as CSSMediaRule).conditionText ?? (rule as CSSMediaRule).media?.mediaText;
      if (cond && rule instanceof CSSMediaRule) for (const m of cond.matchAll(/(?:min|max)-width\s*:\s*([\d.]+)(px|em|rem)/g)) bps.add(Math.round(parseFloat(m[1]) * (m[2] === 'px' ? 1 : 16)));
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner) scan(inner);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) { try { scan(sheet.cssRules); } catch { /* other site's sheet */ } }
  return {
    breakpoints: [...bps].filter((n) => n > 0 && n < 5000).sort((a, b) => a - b),
    url: location.href,
    viewport: { width: W, height: window.innerHeight },
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
    fonts: [...fonts].filter(Boolean),
    elements: out,
    truncated: out.length >= maxElements,
  };
}

/** The script to run in a page: returns the LayoutSpec. */
export const MEASURE_SCRIPT = `(${measureLayout.toString()})()`;

/** A short, readable summary for the builder: sections, picture frames, text styles, fonts. */
export function layoutSummary(spec: LayoutSpec, title: string): string {
  const px = (n: number) => `${Math.round(n)}`;
  const lines = [`# Layout of "${title}" at ${spec.viewport.width}×${spec.viewport.height} (page height ${spec.scrollHeight}px)`, '',
    `Fonts: ${spec.fonts.join(', ') || 'none found'}`, '',
    'All numbers are CSS pixels at this width. x/y are from the top-left of the page. The full list is in the .layout.json next to this file.', ''];
  // Top-level sections: wide boxes and containers directly under the page.
  const sections = spec.elements.filter((e) => e.w >= spec.viewport.width * 0.6 && e.h >= 40 && (e.kind === 'container' || e.kind === 'box') && !spec.elements.some((p) => p.i === e.parent && p.w >= spec.viewport.width * 0.6 && p.h >= 40 && Math.abs(p.h - e.h) > 4 && (p.kind === 'container' || p.kind === 'box') && p.parent === -1)).slice(0, 40);
  lines.push('## Sections (top to bottom)', '', '| y | height | x | width | background | position |', '|---|---|---|---|---|---|');
  for (const s of sections.sort((a, b) => a.y - b.y)) lines.push(`| ${px(s.y)} | ${px(s.h)} | ${px(s.x)} | ${px(s.w)} | ${s.style['background-color'] ?? s.style['background-image'] ?? ''} | ${s.position ?? ''} |`);
  const media = spec.elements.filter((e) => e.kind === 'media');
  lines.push('', `## Picture and video frames (${media.length}) — same size, shape, corners and place; fill with the pictures you were given, otherwise a box with an X`, '', '| x | y | width | height | corner radius | fills frame | note |', '|---|---|---|---|---|---|---|');
  for (const m of media.slice(0, 200)) lines.push(`| ${px(m.x)} | ${px(m.y)} | ${px(m.w)} | ${px(m.h)} | ${m.style['border-radius'] ?? '0'} | ${m.fit ?? ''} | ${m.tag}${m.position ? ` ${m.position}` : ''}${m.style.transform ? ` rotated/transformed: ${m.style.transform}` : ''} |`);
  const texts = spec.elements.filter((e) => e.kind === 'text' || e.kind === 'control');
  lines.push('', `## Text and controls (${texts.length}) — the exact words, same box and style; " / " marks where a line breaks`, '', '| x | y | width | height | kind | font | size | weight | line height | colour | background | radius | lines | words |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  for (const t of texts.slice(0, 400)) lines.push(`| ${px(t.x)} | ${px(t.y)} | ${px(t.w)} | ${px(t.h)} | ${t.kind === 'control' ? t.tag : 'text'} | ${(t.style['font-family'] ?? '').split(',')[0].replace(/"/g, '')} | ${t.style['font-size'] ?? ''} | ${t.style['font-weight'] ?? ''} | ${t.style['line-height'] ?? ''} | ${t.style.color ?? ''} | ${t.style['background-color'] ?? ''} | ${t.style['border-radius'] ?? ''} | ${t.lines ?? ''} | ${cell(t.breaks ? t.breaks.join(' / ') : t.text ?? '')} |`);
  if (spec.textLines?.length) {
    const tl = spec.textLines;
    lines.push('', `## Every line of text as drawn (${tl.length}) — reproduce each line exactly: same words on the same line, same place, font, size, weight, colour`, '',
      'x/y is the top-left of the line\'s words. "hidden" lines are inside something closed (a folded answer, a menu) and must break the same way when opened. Colours are as drawn (rgba).', '',
      '| x | y | width | font | size | weight | colour | letter spacing | words on this line |', '|---|---|---|---|---|---|---|---|---|');
    for (const t of tl.slice(0, 600)) lines.push(`| ${t.x} | ${t.y} | ${t.w} | ${cell(t.family)}${t.style !== 'normal' ? ` ${t.style}` : ''} | ${t.size} | ${t.weight} | ${t.color} | ${t.spacing} | ${cell(t.text)}${t.source ? ` (written in the page as "${cell(t.source)}", shown in capitals by text-transform)` : ''}${t.hidden ? ' (hidden)' : ''} |`);
  }
  if (spec.truncated) lines.push('', 'The page has more elements than were measured; the list stops part way down.');
  lines.push('', ...layoutRules(spec));
  return lines.join('\n');
}

/** Counts values and lists the most used first, as "value (×count)". */
function tally(values: string[], max = 12): string {
  const c = new Map<string, number>();
  for (const v of values) if (v) c.set(v, (c.get(v) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true })).slice(0, max).map(([v, n]) => `${v} (×${n})`).join(', ') || 'none';
}

/**
 * The rules the page's layout follows, as observed: where it changes with window width, how rows and
 * grids are set up, the content width, and the values it reuses (palette, type scale, corners,
 * spacing, motion). Observations only — the builder writes its own code to follow them.
 */
export function layoutRules(spec: LayoutSpec): string[] {
  const W = spec.viewport.width;
  const els = spec.elements;
  const out = ['## Layout rules observed', ''];
  out.push(`- Layout changes at window widths: ${spec.breakpoints?.length ? spec.breakpoints.map((b) => `${b}px`).join(', ') : 'none found (or set in style sheets from another site)'}`);
  const centred = els.filter((e) => e.w >= 200 && e.w < W - 8 && Math.abs(e.x - (W - e.w) / 2) <= 2 && (e.kind === 'container' || e.kind === 'box'));
  out.push(`- Centred content widths: ${tally(centred.map((e) => `${Math.round(e.w)}px`), 6)}`);
  const maxW = els.map((e) => e.style['max-width']).filter((v): v is string => !!v);
  if (maxW.length) out.push(`- Maximum widths set: ${tally(maxW, 6)}`);
  const rows = els.filter((e) => /flex|grid/.test(e.style.display ?? ''));
  const rowDesc = (e: LayoutElement) => {
    const st = e.style;
    if (/grid/.test(st.display ?? '')) return `grid${st['grid-template-columns'] ? `, ${st['grid-template-columns'].split(' ').length} columns (${st['grid-template-columns']})` : ''}${st.gap ? `, gap ${st.gap}` : ''}`;
    return `${st['flex-direction']?.startsWith('column') ? 'column' : 'row'}${st['flex-wrap'] === 'wrap' ? ' that wraps' : ''}${st['justify-content'] ? `, ${st['justify-content']}` : ''}${st['align-items'] ? `, items ${st['align-items']}` : ''}${st.gap ? `, gap ${st.gap}` : ''}`;
  };
  out.push(`- Rows, columns and grids (${rows.length}): ${tally(rows.map(rowDesc), 10)}`);
  const colours = els.flatMap((e) => [e.style.color, e.style['background-color'], e.style.border?.split(' ').slice(5).join(' ')]).filter((v): v is string => !!v && !/rgba\(.*, 0\)$/.test(v));
  out.push(`- Colours (palette): ${tally(colours, 14)}`);
  const text = els.filter((e) => e.kind === 'text' || e.kind === 'control');
  out.push(`- Text sizes (type scale): ${tally(text.map((e) => [e.style['font-size'], e.style['font-weight'] && e.style['font-weight'] !== '400' ? `/${e.style['font-weight']}` : ''].join('')), 12)}`);
  out.push(`- Corner radii: ${tally(els.map((e) => e.style['border-radius'] ?? ''), 8)}`);
  const spacing = els.flatMap((e) => [e.style.gap, ...(e.style.padding?.split(' ') ?? [])]).filter((v): v is string => !!v && v !== '0px' && v !== 'normal');
  out.push(`- Spacing steps (gaps and padding): ${tally(spacing, 12)}`);
  const shadows = els.map((e) => e.style['box-shadow']).filter((v): v is string => !!v);
  if (shadows.length) out.push(`- Shadows: ${tally(shadows, 4)}`);
  if (spec.movingRows?.length) {
    out.push('- Rows that move by themselves (reproduce the same mechanism, distance, timing and return):');
    for (const m of spec.movingRows) out.push(`  - ${movingRowText(m)}`);
  } else if (spec.missed?.includes('movingRows')) out.push('- Rows that move by themselves: not measured, so there may be some.');
  if (spec.motion?.length) {
    out.push('- Motion:');
    for (const m of spec.motion.slice(0, 12)) out.push(`  - ${m.kind} of ${m.what}${m.count > 1 ? ` (×${m.count})` : ''}: ${m.durationMs}ms${m.delayMs ? ` after ${m.delayMs}ms` : ''}, ${m.easing}${m.repeats === 'endless' ? ', repeats endlessly' : m.repeats !== 1 ? `, ${m.repeats} times` : ''}`);
  } else out.push(spec.missed?.includes('motion') ? '- Motion: not measured, so there may be some.' : '- Motion: none seen');
  return out;
}

/**
 * Runs inside the page: hides cookie and consent boxes (fixed or sticky boxes and dialogs whose
 * text is about cookies or consent) so screenshots and measurements show the page itself.
 * Nothing is clicked, so no consent is given or refused. Returns how many boxes were hidden.
 */
export function hideConsentBoxes(): number {
  const re = /\b(cookies?|consent|gdpr|privacy (preferences|settings|choices)|tracking technologies)\b/i;
  let hidden = 0;
  for (const el of Array.from(document.querySelectorAll('body *')) as HTMLElement[]) {
    const cs = getComputedStyle(el);
    const floating = cs.position === 'fixed' || cs.position === 'sticky' || el.getAttribute('role') === 'dialog' || el.tagName === 'DIALOG' || el.getAttribute('aria-modal') === 'true';
    if (!floating || cs.display === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < 4000) continue;
    const text = (el.innerText || '').slice(0, 3000);
    if (!re.test(text) || text.length > 3000) continue;
    el.style.setProperty('display', 'none', 'important');
    hidden++;
  }
  // Some consent tools also lock scrolling on the page.
  if (hidden) for (const el of [document.documentElement, document.body]) { el.style.removeProperty('overflow'); if (getComputedStyle(el).overflow === 'hidden') el.style.setProperty('overflow', 'visible', 'important'); }
  return hidden;
}

export const HIDE_CONSENT_SCRIPT = `(${hideConsentBoxes.toString()})()`;

/**
 * Runs inside the page before screenshots and measurements: animations that play once (fade-ins,
 * slide-ins) jump to their end, endless ones (spinners, marquees) stop at their start, transitions
 * and the text cursor are switched off — so every element is measured where it comes to rest.
 * Returns how many animations were settled.
 */
export function settleAnimations(): number {
  const st = document.createElement('style');
  st.setAttribute('data-filelens', 'settle');
  st.textContent = '*,*::before,*::after{transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}';
  document.head.appendChild(st);
  let n = 0;
  for (const a of document.getAnimations()) {
    try {
      const t = a.effect?.getComputedTiming();
      if (t && t.endTime !== Infinity && Number.isFinite(Number(t.endTime))) a.finish(); else { a.currentTime = 0; a.pause(); }
      n++;
    } catch { try { a.pause(); n++; } catch { /* leave it */ } }
  }
  return n;
}

export const SETTLE_SCRIPT = `(${settleAnimations.toString()})()`;

/**
 * Runs inside the page before animations are settled: how things move — durations, delays, easing
 * and repeats of animations and transitions, grouped. Describes elements by tag and size only.
 */
export function observeMotion(): MotionObservation[] {
  const groups = new Map<string, MotionObservation>();
  const what = (el: Element | null | undefined) => {
    if (!el) return 'page';
    const r = el.getBoundingClientRect();
    return `${el.tagName.toLowerCase()} ${Math.round(r.width)}×${Math.round(r.height)}`;
  };
  const add = (o: MotionObservation) => {
    const key = `${o.kind}|${o.durationMs}|${o.delayMs ?? 0}|${o.easing}|${o.repeats}`;
    const g = groups.get(key);
    if (g) g.count++; else groups.set(key, o);
  };
  for (const a of document.getAnimations()) {
    if (a.constructor.name === 'CSSTransition') continue; // counted from styles below
    const t = a.effect?.getTiming();
    if (!t) continue;
    const it = t.iterations ?? 1;
    const target = (a.effect as KeyframeEffect).target;
    // A CSS animation keeps its easing on the element, not in its timing.
    const easing = a.constructor.name === 'CSSAnimation' && target ? getComputedStyle(target).animationTimingFunction.split(/,(?![^(]*\))/)[0].trim() : t.easing ?? 'linear';
    add({ kind: 'animation', what: what(target), durationMs: Math.round(Number(t.duration) || 0), delayMs: Math.round(t.delay ?? 0) || undefined, easing, repeats: it === Infinity ? 'endless' : it, count: 1 });
  }
  let seen = 0;
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    if (++seen > 4000) break;
    const cs = getComputedStyle(el);
    const ds = cs.transitionDuration.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000));
    if (!ds.some((d) => d > 0)) continue;
    const props = cs.transitionProperty.split(',').map((x) => x.trim());
    const eases = cs.transitionTimingFunction.split(/,(?![^(]*\))/).map((x) => x.trim());
    const delays = cs.transitionDelay.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000));
    props.forEach((p, i) => {
      const d = ds[i % ds.length];
      if (d > 0) add({ kind: 'transition', what: p, durationMs: Math.round(d), delayMs: Math.round(delays[i % delays.length]) || undefined, easing: eases[i % eases.length], repeats: 1, count: 1 });
    });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 40);
}

export const MOTION_SCRIPT = `(${observeMotion.toString()})()`;

/** A row that moves sideways by itself: how far each step goes, how often, how, and whether it returns to the start. */
export type MovingRow = {
  /** The row's box when watched (page coordinates). */
  x: number; y: number; w: number; h: number;
  items: number;
  /** "scrolls": the row's own sideways scroll position changes; "slides": its inner strip is moved (transform or position). */
  mechanism: 'scrolls' | 'slides';
  direction: 'left' | 'right';
  stepPx: number;
  everyMs: number;
  /** How long each step's movement takes (0 = jumps). */
  stepMs: number;
  backToStart: boolean;
  /** Where the row came to rest after each move seen: px the first card had moved left of its resting place. */
  stops?: number[];
  /** Every position the row can rest at (each card lined up as the page's snap setting says), from the cards' places. */
  restPositions?: number[];
  steps: number;
  watchedMs: number;
};

/**
 * Runs inside the page (serialised; uses nothing from outside). Scrolls each sideways row into view and
 * watches it for watchMs, sampling every 50ms. Returns the rows that moved, then scrolls back to the top.
 */
export async function observeMovingRows(watchMs = 8000, maxRows = 3): Promise<MovingRow[]> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const rows = Array.from(document.querySelectorAll('body *')).filter((el) => {
    const cs = getComputedStyle(el);
    return cs.overflowX !== 'visible' && el.clientWidth > 200 && el.scrollWidth > el.clientWidth + 20 && el.clientHeight > 40 && el.clientHeight < innerHeight * 1.5;
  }).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight).slice(0, maxRows);
  const out: MovingRow[] = [];
  for (const el of rows) {
    el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
    await sleep(300);
    // The cards: the children of the first box below the row that has more than one child.
    let track: Element = el;
    while (track.children.length === 1) track = track.children[0];
    const cards = Array.from(track.children).filter((c) => (c as HTMLElement).getBoundingClientRect().width > 20);
    const first = cards[0] ?? el.firstElementChild;
    const cs0 = getComputedStyle(el);
    const padL = parseFloat(cs0.paddingLeft) || 0, padR = parseFloat(cs0.paddingRight) || 0;
    // How far the first card has moved left of where it sits at rest: the same measure for scrolling and sliding rows.
    const pos = () => (first ? el.getBoundingClientRect().left + el.clientLeft + padL - first.getBoundingClientRect().left : 0);
    // Where the row can come to rest: each card lined up as the page's snap setting says (start when none).
    const p0 = pos();
    const restPositions = (() => {
      if (!first) return [] as number[];
      const f = first.getBoundingClientRect();
      const view = el.clientWidth - padL - padR;
      const last = cards[cards.length - 1]?.getBoundingClientRect();
      const max = last ? Math.max(0, last.right - f.left - view) : 0;
      const ps = cards.map((c) => {
        const r = c.getBoundingClientRect();
        const off = r.left - f.left;
        const align = getComputedStyle(c).scrollSnapAlign.split(' ').pop();
        const at = align === 'center' ? off + r.width / 2 - view / 2 : align === 'end' ? off + r.width - view : off;
        return Math.round(Math.max(0, Math.min(max, at)));
      });
      return [...new Set(ps)];
    })();
    void p0;
    const scrollOnly = () => el.scrollLeft;
    const samples: Array<{ t: number; p: number; s: number }> = [];
    const t0 = performance.now();
    while (performance.now() - t0 < watchMs) { samples.push({ t: performance.now() - t0, p: pos(), s: scrollOnly() }); await sleep(50); }
    // Steps: runs of change between settled positions.
    type Step = { start: number; end: number; from: number; to: number };
    const steps: Step[] = [];
    let settled = samples[0]?.p ?? 0, moving: Step | null = null, lastChange = -1;
    for (let i = 1; i < samples.length; i++) {
      const s = samples[i];
      if (Math.abs(s.p - samples[i - 1].p) > 0.5) {
        if (!moving) moving = { start: samples[i - 1].t, end: s.t, from: settled, to: s.p };
        moving.end = s.t; moving.to = s.p; lastChange = s.t;
      } else if (moving && s.t - lastChange >= 150) {
        if (Math.abs(moving.to - moving.from) > 2) steps.push(moving);
        settled = moving.to; moving = null;
      }
    }
    if (moving && Math.abs(moving.to - moving.from) > 2) steps.push(moving);
    if (!steps.length) continue;
    const med = (xs: number[]) => { const v = [...xs].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; };
    const fwdSign = Math.sign(med(steps.map((s) => s.to - s.from)) || 1);
    const forward = steps.filter((s) => Math.sign(s.to - s.from) === fwdSign);
    const back = steps.some((s) => Math.sign(s.to - s.from) !== fwdSign && Math.abs(s.to - s.from) > med(forward.map((f) => Math.abs(f.to - f.from))) * 1.5);
    const starts = steps.map((s) => s.start);
    const gaps = starts.slice(1).map((t, i) => t - starts[i]);
    const r = el.getBoundingClientRect();
    out.push({
      x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height),
      items: track ? track.children.length : el.children.length,
      mechanism: samples.some((s, i) => i > 0 && Math.abs(s.s - samples[i - 1].s) > 0.5) ? 'scrolls' : 'slides',
      direction: fwdSign > 0 ? 'left' : 'right',
      stepPx: Math.round(med(forward.map((s) => Math.abs(s.to - s.from)))),
      everyMs: gaps.length ? Math.round(med(gaps) / 50) * 50 : 0,
      stepMs: Math.round(med(forward.map((s) => s.end - s.start)) / 50) * 50,
      backToStart: back, stops: steps.map((s) => Math.round(s.to)), restPositions, steps: steps.length, watchedMs: watchMs,
    });
  }
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  await sleep(200);
  return out;
}

export const MOVING_ROWS_SCRIPT = `(${observeMovingRows.toString()})()`;

/** One line per moving row, for people and the builder. */
export function movingRowText(m: MovingRow): string {
  return `the row at x ${m.x}, y ${m.y} (${m.w}×${m.h}, ${m.items} items) ${m.mechanism === 'scrolls' ? 'scrolls itself sideways (its scroll position changes)' : 'slides its inner strip sideways'} by ${m.stepPx}px ${m.everyMs ? `every ${m.everyMs}ms` : 'once while watched'}${m.stepMs ? `, each move taking about ${m.stepMs}ms` : ', jumping'}, content moving ${m.direction}${m.backToStart ? ', and returns to the start after the last step' : ''}${m.restPositions?.length ? `; it can rest with the first card moved left by ${m.restPositions.map((s) => `${s}px`).join(', ')}` : ''}${m.stops?.length ? ` (seen resting at ${m.stops.map((s) => `${s}px`).join(', ')})` : ''} (watched ${m.watchedMs / 1000}s, ${m.steps} moves)`;
}
