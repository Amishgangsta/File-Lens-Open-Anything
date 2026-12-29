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
 * "How it's put together": a plain-language account of how a website is assembled — its pages and how
 * you move between them, the frame every page shares, each page's sections top to bottom, the parts it
 * reuses, its layout system, what people can do, the outside services it visibly uses, and an order to
 * build it in. Made from File Lens's own observations (page visits, network requests, layout
 * measurements); never from the site's code.
 */
import type { CapturedPage, WebsiteCapture } from './website';
import { gaps, summariseHosts } from './website';
import { layoutRules, type LayoutElement, type LayoutSpec } from './layoutSpec';
import { describeForm } from './brief';

export type PageLayouts = { desktop?: LayoutSpec; phone?: LayoutSpec };

export type AssemblySection = { role: string; y: number; h: number; tag: string; background?: string; contents: string };
export type ReusablePart = { name: string; size: string; look: string; holds: string; uses: number; pages: number[] };

const r = (n: number) => Math.round(n);

function pathOf(url: string): string {
  try { const u = new URL(url); return (u.pathname || '/') + (u.search || ''); } catch { return url; }
}

function childrenOf(spec: LayoutSpec): Map<number, LayoutElement[]> {
  const m = new Map<number, LayoutElement[]>();
  for (const e of spec.elements) m.set(e.parent, [...(m.get(e.parent) ?? []), e]);
  return m;
}

function descendants(spec: LayoutSpec, kids: Map<number, LayoutElement[]>, root: number): LayoutElement[] {
  const out: LayoutElement[] = [];
  const stack = [...(kids.get(root) ?? [])];
  while (stack.length) { const e = stack.pop()!; out.push(e); stack.push(...(kids.get(e.i) ?? [])); }
  return out;
}

/** The page's top-to-bottom bands: wide boxes, unwrapped until they split into several bands. */
export function pageSections(spec: LayoutSpec): AssemblySection[] {
  const W = spec.viewport.width;
  const kids = childrenOf(spec);
  const band = (e: LayoutElement) => e.w >= W * 0.6 && e.h >= 24 && e.position !== 'fixed' && e.position !== 'absolute';
  const found: LayoutElement[] = [];
  const expand = (e: LayoutElement, depth: number) => {
    const inner = (kids.get(e.i) ?? []).filter(band);
    const cover = inner.reduce((s, c) => s + c.h, 0);
    if (depth < 6 && inner.length >= 2 && cover >= e.h * 0.6) { for (const c of inner) expand(c, depth + 1); return; }
    if (depth < 6 && inner.length === 1 && inner[0].h >= e.h * 0.9) { expand(inner[0], depth + 1); return; }
    found.push(e);
  };
  const roots = (kids.get(-1) ?? []).filter(band);
  if (roots.length === 1 && roots[0].h >= spec.scrollHeight * 0.8) expand(roots[0], 0); else for (const e of roots) expand(e, 1);
  // Fixed bars (a header that stays on screen) are sections too.
  for (const e of spec.elements) if (e.position === 'fixed' && e.w >= W * 0.6 && e.h >= 24 && e.h <= 200) found.push(e);
  found.sort((a, b) => a.y - b.y);
  return found.map((s, idx) => {
    const d = descendants(spec, kids, s.i);
    const media = d.filter((e) => e.kind === 'media');
    const texts = d.filter((e) => e.kind === 'text');
    const controls = d.filter((e) => e.kind === 'control');
    const inputs = controls.filter((e) => ['input', 'textarea', 'select'].includes(e.tag));
    const sizes = texts.map((e) => parseFloat(e.style['font-size'] ?? '16')).filter((n) => n > 0);
    const biggest = sizes.length ? Math.max(...sizes) : 0;
    const grid = [s, ...d].find((e) => /grid/.test(e.style.display ?? '') && (kids.get(e.i)?.length ?? 0) >= 2);
    const repeated = repeatedChildren(kids, [s, ...d]);
    const top = s.y <= 4 || s.position === 'fixed' || s.position === 'sticky';
    const role = s.tag === 'footer' || (idx === found.length - 1 && found.length > 2 && s.y + s.h >= spec.scrollHeight - 8 && texts.length > 2) ? 'Footer'
      : s.tag === 'header' || s.tag === 'nav' || (top && s.h <= 140) ? 'Header (top bar)'
        : inputs.length >= 2 ? 'Form'
          : biggest >= 36 && idx <= 2 ? 'Opening section (hero)'
            : repeated && repeated.count >= 3 ? `Row of ${repeated.count} matching ${repeated.what}`
              : media.length >= 4 && media.length >= texts.length ? 'Picture gallery'
                : 'Content section';
    const parts = [
      texts.length && `${texts.length} text block${texts.length === 1 ? '' : 's'}${biggest ? ` (largest ${r(biggest)}px)` : ''}`,
      media.length && `${media.length} picture/video frame${media.length === 1 ? '' : 's'}`,
      controls.length && `${controls.length} control${controls.length === 1 ? '' : 's'} (${[...new Set(controls.map((c) => c.tag))].join(', ')})`,
      grid && `laid out as a grid of ${(grid.style['grid-template-columns'] ?? '').split(' ').filter(Boolean).length || '?'} columns`,
      repeated && repeated.count >= 3 && `${repeated.count} matching ${repeated.what} side by side`,
      s.position && `${s.position} (stays in place while scrolling)`.replace('absolute (stays in place while scrolling)', 'placed over the page'),
    ].filter(Boolean);
    return { role, y: r(s.y), h: r(s.h), tag: s.tag, background: s.style['background-color'] ?? (s.style['background-image'] ? 'picture or gradient' : undefined), contents: parts.join(', ') || 'empty space' };
  });
}

/** Children of one element that look alike (same size and look): cards, tiles, list rows. */
function repeatedChildren(kids: Map<number, LayoutElement[]>, among: LayoutElement[]): { count: number; what: string } | null {
  let best: { count: number; what: string } | null = null;
  for (const p of among) {
    const c = (kids.get(p.i) ?? []).filter((e) => e.w >= 40 && e.h >= 24);
    const groups = new Map<string, LayoutElement[]>();
    for (const e of c) { const k = `${r(e.w / 4)}x${r(e.h / 8)}|${e.kind}|${e.style['background-color'] ?? ''}|${e.style['border-radius'] ?? ''}`; groups.set(k, [...(groups.get(k) ?? []), e]); }
    for (const g of groups.values()) if (g.length >= 3 && (!best || g.length > best.count)) best = { count: g.length, what: g[0].kind === 'media' ? 'pictures' : g[0].kind === 'control' ? 'buttons' : g[0].kind === 'text' ? 'text items' : 'cards' };
  }
  return best;
}

/** Parts the site reuses: boxes with the same size and look, and button styles. */
export function reusableParts(layouts: Array<PageLayouts | undefined>): ReusablePart[] {
  const boxes = new Map<string, { e: LayoutElement; holds: string; n: number; pages: Set<number> }>();
  const buttons = new Map<string, { e: LayoutElement; n: number; pages: Set<number> }>();
  layouts.forEach((l, pi) => {
    const spec = l?.desktop;
    if (!spec) return;
    const kids = childrenOf(spec);
    for (const e of spec.elements) {
      if (e.kind === 'control' && ['button', 'a'].includes(e.tag)) {
        const k = `${e.style['background-color'] ?? 'none'}|${e.style['border-radius'] ?? '0'}|${r(e.h)}|${e.style['font-size'] ?? ''}|${e.style.border ? 'border' : ''}`;
        const g = buttons.get(k) ?? { e, n: 0, pages: new Set<number>() }; g.n++; g.pages.add(pi + 1); buttons.set(k, g);
        continue;
      }
      if (e.kind !== 'box' || e.w < 60 || e.h < 40 || e.w >= spec.viewport.width * 0.6) continue; // wide bands are sections, not parts
      const d = descendants(spec, kids, e.i);
      if (!d.length) continue;
      const holds = ['media', 'text', 'control', 'icon'].map((k) => [k, d.filter((x) => x.kind === k).length] as const).filter(([, n]) => n).map(([k, n]) => `${n} ${k === 'media' ? 'picture' : k}${n > 1 ? 's' : ''}`).join(', ');
      const k = `${r(e.w / 4)}x${r(e.h / 4)}|${e.style['background-color'] ?? ''}|${e.style['border-radius'] ?? ''}|${e.style['box-shadow'] ? 'shadow' : ''}|${holds}`;
      const g = boxes.get(k) ?? { e, holds, n: 0, pages: new Set<number>() }; g.n++; g.pages.add(pi + 1); boxes.set(k, g);
    }
  });
  const look = (e: LayoutElement) => [e.style['background-color'] && `background ${e.style['background-color']}`, e.style['border-radius'] && `corners ${e.style['border-radius']}`, e.style['box-shadow'] && 'shadow', e.style.border && `border ${e.style.border.split(' ').slice(0, 1).join('')} ${e.style.border.split(' ').slice(5).join(' ')}`].filter(Boolean).join(', ') || 'no background';
  const parts: ReusablePart[] = [];
  for (const g of [...boxes.values()].filter((g) => g.n >= 3).sort((a, b) => b.n - a.n).slice(0, 10)) {
    const e = g.e;
    parts.push({ name: e.h > e.w * 1.6 ? 'Tall card' : e.w > e.h * 3 ? 'Strip / list row' : 'Card', size: `${r(e.w)}×${r(e.h)}`, look: look(e), holds: g.holds, uses: g.n, pages: [...g.pages] });
  }
  for (const g of [...buttons.values()].filter((g) => g.n >= 2).sort((a, b) => b.n - a.n).slice(0, 6)) {
    const e = g.e;
    parts.push({ name: e.style['background-color'] ? 'Button (filled)' : e.style.border ? 'Button (outlined)' : 'Link button', size: `${r(e.h)}px tall`, look: `${look(e)}, text ${e.style['font-size'] ?? '?'}${e.style['font-weight'] && e.style['font-weight'] !== '400' ? `/${e.style['font-weight']}` : ''} ${e.style.color ?? ''}`.trim(), holds: 'a label', uses: g.n, pages: [...g.pages] });
  }
  return parts;
}

const SERVICE_KINDS: Array<[RegExp, string, string]> = [
  [/fonts\.(googleapis|gstatic)\.com|typekit|use\.fontawesome|fonts\.bunny/i, 'web fonts', 'install the same free fonts locally'],
  [/youtube|ytimg|vimeo|wistia|mux\.com|jwplayer/i, 'video player', 'use a local sample video or an X frame'],
  [/stripe|paypal|braintree|adyen|checkout\.com|paddle/i, 'payments', 'a stand-in checkout that takes no money'],
  [/recaptcha|hcaptcha|turnstile|challenges\.cloudflare/i, 'bot check on forms', 'leave out'],
  [/maps\.(googleapis|gstatic)|mapbox|openstreetmap|tile/i, 'maps', 'a static map picture frame or a free map library'],
  [/auth0|clerk|firebaseauth|identitytoolkit|okta|cognito|supabase\.co\/auth|accounts\.google/i, 'sign-in service', 'a local sign-in stand-in with sample accounts'],
  [/intercom|crisp|drift|zendesk|tawk|hubspot.*chat|livechat/i, 'chat widget', 'a stand-in chat panel or leave out'],
  [/cloudinary|imgix|imagekit|cdn\.sanity|ctfassets|storyblok|prismic|datocms/i, 'image hosting / content system', 'local pictures (X frames) and local sample content'],
  [/jsdelivr|unpkg|cdnjs|code\.jquery|ajax\.googleapis/i, 'code libraries from a shared host', 'install the libraries you need yourself'],
  [/firestore|firebaseio|supabase|appwrite|hasura|graphql|api\./i, 'data service (API)', 'local sample data behind the same screens'],
  [/openai|anthropic|replicate|huggingface|fal\.ai|stability/i, 'AI service', 'a stand-in that returns sample results'],
];

export function serviceLines(c: WebsiteCapture): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const h of summariseHosts(c).filter((x) => !x.firstParty)) {
    if (h.tracker) { const k = `track|${h.tracker}`; if (!seen.has(k)) { seen.add(k); out.push(`- ${h.host}: ${h.tracker} (${h.trackerCategory}) — leave out`); } continue; }
    const kind = SERVICE_KINDS.find(([re]) => re.test(h.host));
    out.push(kind ? `- ${h.host}: ${kind[1]} — stand-in: ${kind[2]}` : `- ${h.host}: other service (${h.types.join(', ')}) — stand-in or leave out`);
  }
  return out.slice(0, 30);
}

function sharedFrame(pages: CapturedPage[], sections: AssemblySection[][]): string[] {
  if (sections.length < 2) return [];
  const key = (s: AssemblySection) => `${s.role}|${Math.round(s.h / 8)}|${s.background ?? ''}`;
  const count = new Map<string, { s: AssemblySection; n: number }>();
  for (const list of sections) for (const k of new Set(list.filter((s) => s.role === 'Header (top bar)' || s.role === 'Footer').map(key))) {
    const s = list.find((x) => key(x) === k)!; count.set(k, { s, n: (count.get(k)?.n ?? 0) + 1 });
  }
  return [...count.values()].filter((v) => v.n >= Math.max(2, Math.ceil(sections.length * 0.6))).map((v) => `- ${v.s.role}, ${v.s.h}px tall${v.s.background ? `, ${v.s.background}` : ''}: on ${v.n} of ${pages.length} pages — build it once and use it on every page. Holds ${v.s.contents}.`);
}

function phoneChanges(l: PageLayouts | undefined): string[] {
  if (!l?.desktop || !l.phone) return [];
  const out: string[] = [];
  const cols = (s: LayoutSpec) => s.elements.filter((e) => /grid/.test(e.style.display ?? '')).map((e) => (e.style['grid-template-columns'] ?? '').split(' ').filter(Boolean).length);
  const d = cols(l.desktop), p = cols(l.phone);
  if (d.length && p.length && Math.max(...d) > Math.max(...p)) out.push(`- Grids go from up to ${Math.max(...d)} columns on desktop to ${Math.max(...p)} on a phone.`);
  const headerCtrls = (s: LayoutSpec) => s.elements.filter((e) => e.y < 120 && (e.kind === 'control' || (e.kind === 'text' && e.tag === 'a'))).length;
  const hd = headerCtrls(l.desktop), hp = headerCtrls(l.phone);
  if (hd >= 3 && hp < hd) out.push(`- The top bar shows ${hd} links/buttons on desktop and ${hp} on a phone${l.phone.elements.some((e) => e.y < 120 && (e.kind === 'icon' || e.kind === 'control') && e.w <= 48) ? ' (the rest move behind a menu button)' : ''}.`);
  const rows = (s: LayoutSpec) => s.elements.filter((e) => /flex/.test(e.style.display ?? '') && e.style['flex-direction']?.startsWith('column')).length;
  if (rows(l.phone) > rows(l.desktop)) out.push(`- ${rows(l.phone) - rows(l.desktop)} rows stack into columns on a phone.`);
  out.push(`- Page height: ${l.desktop.scrollHeight}px on desktop (${l.desktop.viewport.width}px wide), ${l.phone.scrollHeight}px on a phone (${l.phone.viewport.width}px wide).`);
  return out;
}

/** The whole account as Markdown. */
export function buildAssembly(c: WebsiteCapture, layouts: Array<PageLayouts | undefined>): string {
  const pages = c.pages.filter((p) => !p.error);
  const site = (() => { try { return new URL(c.startUrl).hostname; } catch { return c.startUrl; } })();
  const sections = pages.map((_, i) => (layouts[i]?.desktop ? pageSections(layouts[i]!.desktop!) : []));
  const parts = reusableParts(layouts);
  const forms = pages.flatMap((p, i) => p.forms.map((f) => ({ what: describeForm(f), page: i + 1 })));
  // The same movement seen on several pages is one movement.
  const motion = [...new Map(layouts.flatMap((l) => l?.desktop?.motion ?? []).map((m) => [`${m.kind}|${m.what}|${m.durationMs}|${m.delayMs ?? 0}|${m.easing}|${m.repeats}`, m])).values()];
  const first = pages[0];
  const out: string[] = [`# How ${first?.title || site} is put together`, '',
    `Made by File Lens from what it saw on ${site} (${pages.length} page${pages.length === 1 ? '' : 's'} visited${layouts.some((l) => l?.phone) ? ', desktop and phone' : ''}). `
    + 'It covers the front end only: server-side components (application code, APIs, AI prompts and providers, stored data) are not visible from outside and are replaced by stand-ins.', ''];

  out.push('## In short', '');
  const purpose = first?.description || first?.headings.find((h) => h.level === 1)?.text || '';
  out.push(`- A ${pages.length}-page website${purpose ? ` about: ${purpose.slice(0, 160)}` : ''}.`);
  const navCount = new Set(pages.flatMap((p) => p.navLinks.map((l) => pathOf(l.href)))).size;
  if (navCount) out.push(`- People move around with a menu of ${navCount} link${navCount === 1 ? '' : 's'}.`);
  if (forms.length) out.push(`- What people can do: ${[...new Set(forms.map((f) => f.what))].join(', ')}.`);
  const mainButtons = [...new Set(pages.flatMap((p) => p.buttons))].filter(Boolean).slice(0, 6);
  if (mainButtons.length) out.push(`- Main actions (buttons): ${mainButtons.join(', ')}.`);
  if (parts.length) out.push(`- It is built from ${parts.length} reusable part${parts.length === 1 ? '' : 's'} (below), repeated across the pages.`);
  out.push('');

  const unknown = gaps(c);
  if (unknown.length) out.push('## What the scan could not measure', '', 'Of these nothing is known. It does not mean that there is nothing.', '', ...unknown.slice(0, 40).map((g) => `- ${g}`), ...(unknown.length > 40 ? [`- and ${unknown.length - 40} more`] : []), '');

  out.push('## Pages and how you move between them', '', '| # | Page | Address | Reached from the menu |', '|---|---|---|---|');
  const navPaths = new Set(pages.flatMap((p) => p.navLinks.map((l) => pathOf(l.href))));
  pages.forEach((p, i) => out.push(`| ${i + 1} | ${(p.title || pathOf(p.url)).replace(/\|/g, '/')} | ${pathOf(p.url)} | ${navPaths.has(pathOf(p.url)) ? 'yes' : 'no'} |`));
  out.push('');

  const frame = sharedFrame(pages, sections);
  out.push('## The frame every page shares', '', ...(frame.length ? frame : ['- No header or footer repeats on most pages (or only one page was visited).']), '');

  out.push('## Each page, top to bottom', '');
  pages.forEach((p, i) => {
    out.push(`### ${i + 1}. ${p.title || pathOf(p.url)} (${pathOf(p.url)})`, '');
    if (!sections[i].length) { out.push('- Not measured.', ''); return; }
    sections[i].forEach((s, j) => out.push(`${j + 1}. **${s.role}** — y ${s.y}, ${s.h}px tall${s.background ? `, ${s.background}` : ''}: ${s.contents}.`));
    out.push('');
  });

  out.push('## Reusable parts', '');
  if (!parts.length) out.push('- No part repeats three or more times.');
  for (const pt of parts) out.push(`- **${pt.name}** ${pt.size} — ${pt.look}; holds ${pt.holds}; used ${pt.uses}× on page${pt.pages.length === 1 ? '' : 's'} ${pt.pages.join(', ')}.`);
  out.push('');

  const firstLayout = layouts.find((l) => l?.desktop)?.desktop;
  out.push('## Layout system', '');
  if (firstLayout) out.push(...layoutRules(firstLayout).slice(2), '');
  else out.push('- Not measured.', '');
  const phone = phoneChanges(layouts[0]);
  if (phone.length) out.push('### On a phone', '', ...phone, '');

  out.push('## What people can do (interactions)', '');
  if (navCount) out.push(`- Menu: ${navCount} link(s) to other pages.`);
  for (const f of forms) out.push(`- ${f.what} (page ${f.page}) — works with local sample data in the copy.`);
  const hover = motion.filter((m) => m.kind === 'transition');
  if (hover.length) out.push(`- Things react when pointed at or focused: ${[...new Set(hover.map((m) => `${m.what} over ${m.durationMs}ms`))].slice(0, 6).join(', ')}.`);
  const once = motion.filter((m) => m.kind === 'animation' && m.repeats !== 'endless');
  if (once.length) out.push(`- Things move into place as the page shows: ${once.slice(0, 4).map((m) => `${m.what} (${m.durationMs}ms${m.delayMs ? ` after ${m.delayMs}ms` : ''}, ${m.easing})`).join('; ')}.`);
  const loops = motion.filter((m) => m.repeats === 'endless');
  if (loops.length) out.push(`- Things that keep moving: ${loops.slice(0, 4).map((m) => `${m.what} every ${m.durationMs}ms`).join('; ')}.`);
  const pressed = pages.flatMap((p, i) => (p.interactions ?? []).filter((x) => x.result !== 'nothing seen' || x.held?.length).map((x) => ({ ...x, page: i + 1 })));
  if (pressed.length) {
    out.push('', '### What each control did when pressed (seen by File Lens)', '', 'Make each one do the same in the copy.', '');
    const q = (t: string[]) => t.slice(0, 4).map((x) => `"${x}"`).join(', ');
    for (const x of pressed.slice(0, 80)) {
      const what = x.result === 'went to' || x.result === 'new window' || x.result === 'jumped to' ? `${x.result} ${x.to ?? ''}`.trim()
        : x.result === 'scrolled' ? 'scrolled the page'
        : [x.result, x.appeared.length ? `showed ${q(x.appeared)}` : '', x.disappeared.length ? `hid ${q(x.disappeared)}` : ''].filter(Boolean).join('; ');
      out.push(`- Page ${x.page}: **${x.label}**${x.near ? ` (${x.near})` : ''} (${x.kind}) — ${what}.${x.held?.length ? ` It wanted to send ${x.held.join(', ')}; File Lens held that back.` : ''}`);
    }
    const quiet = pages.reduce((n, p) => n + (p.interactions ?? []).filter((x) => x.result === 'nothing seen' && !x.held?.length).length, 0);
    if (quiet) out.push(`- ${quiet} other control(s) showed no visible change when pressed (they may need typing first, or react only to hover).`);
  }
  // Not pressed is not the same as nothing happens.
  const numbers = (ns: number[]) => `page${ns.length === 1 ? '' : 's'} ${ns.join(', ')}`;
  const unpressed = pages.flatMap((p, i) => (p.missed?.some((m) => m.step === 'controls') ? [i + 1] : [])), unwatched = pages.flatMap((p, i) => (p.missed?.some((m) => m.step === 'movement') || layouts[i]?.desktop?.missed?.includes('motion') ? [i + 1] : []));
  if (unpressed.length) out.push(`- Not every control was pressed on ${numbers(unpressed)}: what the others do is not known.`);
  if (unwatched.length) out.push(`- Movement could not be read on ${numbers(unwatched)}: there may be more than is listed here.`);
  if (!navCount && !forms.length && !motion.length && !pressed.length && !unpressed.length && !unwatched.length) out.push('- Nothing interactive was seen beyond links.');
  out.push('');

  const services = serviceLines(c);
  out.push('## Outside services it visibly uses', '', ...(services.length ? services : ['- None seen: everything came from the site itself.']), '', 'Not listed: what service workers and shared workers of the site ask for by themselves, and part of what a page sends while it is left. A service used only there is missing here.', '');

  out.push('## Build it in this order', '');
  const steps = [
    'Set up the look: the palette, text sizes, corner radii and spacing steps from "Layout system", and the fonts.',
    frame.length ? 'Build the shared frame (header and footer) once, and use it on every page.' : 'Build the page frame (top bar and footer, if any).',
    parts.length ? `Build the reusable parts: ${parts.map((p) => `${p.name.toLowerCase()} ${p.size}`).join(', ')}.` : '',
    `Build the pages in menu order, each section top to bottom as listed above: ${pages.slice(0, 8).map((p) => pathOf(p.url)).join(', ')}${pages.length > 8 ? ', …' : ''}.`,
    forms.length ? 'Make the forms and buttons work with local sample data (stand-ins for the site\'s servers).' : '',
    motion.length ? 'Add the motion: the same durations, delays and easing.' : '',
    phone.length || firstLayout?.breakpoints?.length ? `Make it change at the same window widths${firstLayout?.breakpoints?.length ? ` (${firstLayout.breakpoints.join(', ')}px)` : ''} so the phone layout matches.` : '',
    'Compare with the reference screenshots and measurements, page by page, and fix what is off.',
  ].filter(Boolean);
  steps.forEach((s, i) => out.push(`${i + 1}. ${s}`));
  out.push('');
  return out.join('\n');
}
