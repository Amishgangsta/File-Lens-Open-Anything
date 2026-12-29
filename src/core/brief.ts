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
 * Build briefs for websites and programs: what File Lens saw, organised so a builder can
 * make a copy of the original (screens, words, layout, features). Every item names where it was found.
 * (Android apps have their own, richer brief in features/apk-lens.)
 */
import { gaps, summariseHosts, type CapturedForm, type WebsiteCapture } from './website';

export type BriefItem = { label: string; detail?: string; source: string };
export type BriefSection = { id: string; title: string; summary: string; items: BriefItem[]; truncated?: boolean; totalCount?: number };
/** A picture copied into the build folder as reference/<name> for the builder to look at. */
export type BriefReference = { from: string; name: string; caption: string };

export type Brief = {
  title: string;
  /** What is being rebuilt, in words for the builder: "website", "Windows program"… */
  kind: string;
  source: string;
  generatedAt: string;
  facts: Array<{ label: string; value: string }>;
  rules: string[];
  /** "How it's put together" (Markdown), placed before the sections so the builder follows it. */
  assembly?: string;
  /** The back end behind it (Markdown), rebuilt as a local stand-in. */
  backend?: string;
  sections: BriefSection[];
  unknowns: string[];
  references: BriefReference[];
};

const RULES_COMMON = [
  'Rebuild the layout, styling and behaviour yourself from the evidence: the same screens, layout, colours, fonts, sizes, spacing and motion, measured to the pixel, and every control working as recorded.',
  'Never copy the original\'s code; write your own.',
  'Don\'t copy logos, photos, brand names or long passages of text unless the person confirms they own the original or have permission (the builder\'s instructions say whether they did); otherwise use neutral placeholders: simple shapes or gradients for images, short sample copy for text. Short labels (menus, buttons, headings) keep their words.',
  'Pictures and videos: the same number, size, shape, corners and place.',
  'Where a feature depends on the original\'s servers or accounts, build a local stand-in with sample data, or mark it as not built.',
];

function cap<T>(list: T[], n: number): { items: T[]; truncated?: boolean; totalCount?: number } {
  return list.length > n ? { items: list.slice(0, n), truncated: true, totalCount: list.length } : { items: list };
}

function pathOf(url: string): string {
  try { const u = new URL(url); return (u.pathname || '/') + (u.search || ''); } catch { return url; }
}

/** What a form is for, judged from its fields. */
export function describeForm(f: CapturedForm): string {
  const types = f.inputs.map((i) => i.type.toLowerCase());
  const names = f.inputs.map((i) => `${i.name} ${i.autocomplete ?? ''}`.toLowerCase());
  const visible = f.inputs.filter((i) => !['hidden', 'submit', 'button'].includes(i.type.toLowerCase()));
  if (types.includes('password')) return types.filter((t) => t === 'password').length > 1 || names.some((n) => /new-password|confirm|signup|register/.test(n)) ? 'Sign-up form' : 'Sign-in form';
  if (types.includes('search') || names.some((n) => /^(q|query|search|s)\b|search/.test(n))) return 'Search';
  if (visible.length === 1 && (types.includes('email') || names.some((n) => /email/.test(n)))) return 'Email sign-up (newsletter)';
  if (types.includes('file')) return 'File upload form';
  if (names.some((n) => /message|comment|subject/.test(n))) return 'Contact or message form';
  return `Form with ${visible.length} field(s)`;
}

export function buildWebsiteBrief(c: WebsiteCapture): Brief {
  const pages = c.pages.filter((p) => !p.error);
  const first = pages[0];
  const site = (() => { try { return new URL(c.startUrl).hostname; } catch { return c.startUrl; } })();

  const pagesSection: BriefSection = {
    id: 'pages', title: 'Pages', summary: 'Each page visited, with its headings and what is on it. Rebuild each as a screen or route.',
    items: pages.map((p, i) => ({
      label: p.title || pathOf(p.url),
      detail: [
        `address ${pathOf(p.url)}`,
        p.description && `about: ${p.description}`,
        p.headings.length && `headings: ${p.headings.filter((h) => h.level <= 3).slice(0, 8).map((h) => `${'#'.repeat(h.level)} ${h.text}`).join(' · ')}`,
        p.forms.length && `${p.forms.length} form(s): ${p.forms.map(describeForm).join(', ')}`,
        p.buttons.length && `buttons: ${p.buttons.slice(0, 8).join(', ')}`,
        `${p.images} image(s)`,
        p.screenshots.length && `reference pictures: ${p.screenshots.map((s) => `reference/page-${i + 1}-${s.view}.png`).join(', ')}`,
      ].filter(Boolean).join('; '),
      source: `page ${i + 1} (${p.url})`,
    })),
  };

  const nav = new Map<string, { text: string; path: string; page: number }>();
  pages.forEach((p, i) => p.navLinks.forEach((l) => { const k = `${l.text}|${pathOf(l.href)}`; if (l.text && !nav.has(k)) nav.set(k, { text: l.text, path: pathOf(l.href), page: i + 1 }); }));
  const navSection: BriefSection = {
    id: 'navigation', title: 'Navigation', summary: 'Menu and navigation links, in the order they appear.',
    ...cap([...nav.values()].map((n) => ({ label: n.text, detail: `goes to ${n.path}`, source: `navigation on page ${n.page}` })), 40),
  };

  const features: BriefItem[] = [];
  pages.forEach((p, i) => p.forms.forEach((f) => features.push({
    label: describeForm(f),
    detail: `fields: ${f.inputs.filter((x) => !['hidden', 'submit'].includes(x.type)).map((x) => `${x.name || '(unnamed)'} (${x.type})`).join(', ') || 'none'}; sends ${f.method.toUpperCase()} to ${pathOf(f.action)}`,
    source: `form on page ${i + 1}`,
  })));
  const featureSection: BriefSection = { id: 'features', title: 'Features found in forms', summary: 'What people can do on the site, judged from its forms. Rebuild them to work with local sample data.', ...cap(features, 30) };

  const buttons = new Map<string, number>();
  pages.forEach((p, i) => p.buttons.forEach((b) => { if (b && !buttons.has(b)) buttons.set(b, i + 1); }));
  const actionSection: BriefSection = { id: 'actions', title: 'Buttons and calls to action', summary: 'Button labels, which show the main actions.', ...cap([...buttons.entries()].map(([b, pg]) => ({ label: b, source: `page ${pg}` })), 40) };

  const textSection: BriefSection = {
    id: 'text', title: 'Page text (use these exact words)', summary: 'Each page\'s visible text. Use it word for word; the .layout files in reference/ give every text box\'s exact words and where its lines break.',
    items: pages.map((p, i) => ({ label: p.title || pathOf(p.url), detail: p.text.replace(/\s+/g, ' ').trim().slice(0, 4000), source: `page ${i + 1} text` })),
  };

  const styleItems: BriefItem[] = [];
  if (first) {
    for (const [k, v] of Object.entries(first.colours)) if (v) styleItems.push({ label: `Colour: ${k}`, detail: v, source: 'page 1 computed style' });
    for (const [k, v] of Object.entries(first.fonts)) if (v) styleItems.push({ label: `Font: ${k}`, detail: v, source: 'page 1 computed style' });
  }
  const styleSection: BriefSection = { id: 'style', title: 'Colours and fonts', summary: 'The look of the first page: its main colours and fonts.', items: styleItems };

  const hosts = summariseHosts(c).filter((h) => !h.firstParty);
  const servicesSection: BriefSection = {
    id: 'services', title: 'Outside services the site uses', summary: 'Other companies\' servers the pages loaded from. Leave out tracking and advertising; replace the rest with local files or stand-ins.',
    ...cap(hosts.map((h) => ({ label: h.host, detail: h.tracker ? `${h.tracker} (${h.trackerCategory}): leave out` : `${h.requests} request(s): ${h.types.join(', ')}`, source: 'network requests' })), 30),
  };

  const references: BriefReference[] = [];
  pages.slice(0, 30).forEach((p, i) => p.screenshots.forEach((s) => {
    if (s.file) references.push({ from: s.file, name: `page-${i + 1}-${s.view}.png`, caption: `${p.title || pathOf(p.url)} (${s.view}, ${s.width}px wide)` });
    if (s.layoutFile) references.push({ from: s.layoutFile, name: `page-${i + 1}-${s.view}.layout.json`, caption: `exact layout of that page at ${s.width}px: every box, picture frame, font and colour, and every line of text as drawn (summary in page-${i + 1}-${s.view}.layout.md)` });
    (s.parts ?? []).forEach((part, k) => references.push({ from: part, name: `page-${i + 1}-${s.view}.part-${k + 1}.png`, caption: `section ${k + 1} of ${s.parts!.length} of that ${s.view} screenshot, top to bottom, at full size (read these for detail)` }));
    if (s.plainFile) references.push({ from: s.plainFile, name: `page-${i + 1}-${s.view}.plain.png`, caption: `the whole ${s.view} page with pictures hidden and movement stopped (File Lens's check compares the copy against this pixel by pixel)` });
  }));
  for (const f of c.fonts ?? []) {
    const name = `font-${f.file.split(/[\\/]/).pop()}`;
    references.push({ from: f.file, name, caption: `font file of "${f.family}" weight ${f.weight} ${f.style}: use it with @font-face under that family name` });
  }

  const unknowns = [
    'What the site\'s servers do (accounts, saved data, search results, payments). Only the pages as delivered were seen.',
    'Pages behind sign-in were not visited.',
  ];
  if (c.notVisited.length) unknowns.push(`${c.notVisited.length} more page(s) were found but not visited (page limit), e.g. ${c.notVisited.slice(0, 5).map(pathOf).join(', ')}.`);

  const unmeasured = gaps(c);
  if (unmeasured.length) unknowns.push(`What the scan could not measure: ${unmeasured.slice(0, 12).join(' | ')}${unmeasured.length > 12 ? ` | and ${unmeasured.length - 12} more` : ''}`);

  return {
    title: first?.title || site,
    kind: 'website',
    source: c.startUrl,
    generatedAt: new Date().toISOString(),
    facts: [
      { label: 'Website', value: c.startUrl },
      { label: 'Pages visited', value: String(pages.length) },
      { label: 'Captured', value: c.finishedAt },
    ],
    rules: [...RULES_COMMON, 'Rebuild it as a web app. Match the page structure and navigation. How closely to match the look is set when the build starts (see the builder\'s instructions).'],
    assembly: c.assembly,
    backend: c.backend,
    sections: [pagesSection, navSection, featureSection, actionSection, textSection, styleSection, servicesSection],
    unknowns,
    references,
  };
}

export function briefToMarkdown(b: Brief): string {
  const out: string[] = [`# Build brief: ${b.title}`, '', `Generated by File Lens from ${b.kind} \`${b.source}\` on ${b.generatedAt}.`, ''];
  for (const f of b.facts) out.push(`- **${f.label}:** ${f.value}`);
  out.push('', '## Rules for the builder', '', ...b.rules.map((r) => `- ${r}`), '');
  if (b.references.length) {
    out.push('## Reference pictures and layout measurements', '', 'Screenshots of the original and exact measurements of each page, copied into `reference/`. The .layout.md files give every section, picture frame and text box with its position, size, font and colour in pixels; the .layout.json files have every measured element. Use them for the layout, the words and the type. Pictures keep the original\'s frames (number, size, shape, corners, place); what is in them does not matter. Font files (font-*) are the original\'s web fonts: load each with @font-face under its family name, weight and style, so the text draws exactly as the original\'s.', '');
    for (const r of b.references) out.push(`- \`reference/${r.name}\` — ${r.caption}`);
    out.push('');
  }
  if (b.assembly) {
    // Its headings move one level down so they sit under this section.
    out.push('## How it is put together (follow this)', '', b.assembly.replace(/^# .*\n+/, '').replace(/^(#{2,5}) /gm, '#$1 '), '');
  }
  if (b.backend) {
    out.push('## The back end (rebuild this too)', '',
      'Build a local stand-in server next to the app so the copy works the way the original does, not just looks like it:',
      '- the same API calls (same names, methods and addresses) answering in the same shapes, with sample data;',
      '- the same plans, prices, coin packs and per-feature costs, and the same sign-in, checkout and coin flows (payments in test mode, no real charges);',
      '- the same list of AI models with the same routes and costs, behind one provider setting (address and key in a .env file) so real providers can be plugged in; with no key, answer with sample results;',
      '- describe how to start it and every setting in README.md.', '',
      b.backend.replace(/^# .*\n+/, '').replace(/^(#{2,5}) /gm, '#$1 '), '');
  }
  for (const s of b.sections) {
    out.push(`## ${s.title}`, '', s.summary, '');
    if (s.items.length === 0) { out.push('_Nothing found._', ''); continue; }
    for (const i of s.items) out.push(`- **${i.label}**${i.detail ? ` — ${i.detail}` : ''} _(source: ${i.source})_`);
    if (s.truncated) out.push('', `_${s.items.length} of ${s.totalCount} shown._`);
    out.push('');
  }
  out.push('## What this inspection cannot see', '', ...b.unknowns.map((u) => `- ${u}`), '');
  return out.join('\n');
}

// ── Programs ────────────────────────────────────────────────────────────────

type ProgramFindingLike = { id: string; title: string; detail: string; locations: string[] };

/** What well-known libraries say about a program, in plain words. */
export const LIBRARY_HINTS: Array<[RegExp, string]> = [
  [/^(winhttp|wininet|ws2_32|libcurl|libssl|libcrypto)/i, 'network access'],
  [/^(comctl32|uxtheme|libgtk|libgdk|libqt\d?widgets|qt\dwidgets)/i, 'a desktop window interface'],
  [/^(d3d\d+|dxgi|opengl32|libgl\b|libvulkan|vulkan-1)/i, '3D or accelerated graphics'],
  [/^(gdiplus|gdi32)/i, 'drawing and images'],
  [/^(winmm|dsound|xaudio|mmdevapi|libasound|libpulse)/i, 'sound'],
  [/^(sqlite3|libsqlite)/i, 'a local database'],
  [/^(crypt32|bcrypt|ncrypt)/i, 'encryption or certificates'],
  [/^(shell32|shlwapi|ole32|comdlg32)/i, 'Windows shell features (file dialogs, opening files)'],
  [/^(webview2loader|libwebkit|cef)/i, 'an embedded web view'],
  [/^(python\d|libpython)/i, 'an embedded Python interpreter'],
];

function libraryHints(libs: string[]): BriefItem[] {
  const out = new Map<string, string[]>();
  for (const l of libs) for (const [re, hint] of LIBRARY_HINTS) if (re.test(l)) out.set(hint, [...(out.get(hint) ?? []), l]);
  return [...out.entries()].map(([hint, ls]) => ({ label: hint, detail: `from ${ls.slice(0, 6).join(', ')}`, source: 'imported libraries' }));
}

function capabilityItems(findings: ProgramFindingLike[]): BriefItem[] {
  return findings.filter((f) => f.id.startsWith('cap-')).map((f) => ({ label: f.title, detail: f.locations.slice(0, 4).join(', '), source: 'imported functions' }));
}

export function buildWindowsProgramBrief(r: import('./pe').PeReport, findings: ProgramFindingLike[], fileName: string): Brief {
  const name = r.version.ProductName || r.version.FileDescription || fileName;
  const menuItems = r.ui.menus.flatMap((m) => m.items.map((i) => ({ i, m: m.id })));
  const menuSection: BriefSection = {
    id: 'menus', title: 'Menus and commands', summary: 'Every menu item, as "Menu > Item" with its keyboard shortcut. These are the program\'s commands.',
    ...cap(menuItems.map(({ i, m }) => { const [label, key] = i.split('\t'); return { label, detail: key ? `shortcut ${key}` : undefined, source: `menu ${m}` }; }), 400),
  };
  const dialogs = r.ui.dialogs.filter((d) => d.caption || d.controls.some((c) => c.text));
  const dialogSection: BriefSection = {
    id: 'windows', title: 'Windows and dialog boxes', summary: 'Each dialog box with its controls. Rebuild them as screens, panels or pop-ups.',
    ...cap(dialogs.map((d) => {
      const byKind = new Map<string, string[]>();
      for (const c of d.controls) byKind.set(c.kind, [...(byKind.get(c.kind) ?? []), c.text].filter(Boolean));
      const counts = [...new Set(d.controls.map((c) => c.kind))].map((k) => `${d.controls.filter((c) => c.kind === k).length} ${k}`).join(', ');
      const labels = [...byKind.entries()].filter(([, t]) => t.length).map(([k, t]) => `${k}: ${t.slice(0, 10).join(' / ')}`).join('; ');
      return { label: d.caption || `(untitled dialog ${d.id})`, detail: `${counts}${labels ? `. ${labels}` : ''}`, source: `dialog ${d.id}` };
    }), 150),
  };
  const texts = r.ui.strings.filter((s) => s.text.trim().length > 2 && /[a-z]/i.test(s.text));
  const textSection: BriefSection = {
    id: 'text', title: 'Messages and interface text (use these exact words)', summary: 'Text from the program\'s string tables: labels, messages and errors. Use them word for word.',
    ...cap(texts.map((s) => ({ label: s.text.replace(/\s+/g, ' ').slice(0, 160), source: `string ${s.id}` })), 300),
  };
  const libs = r.imports.map((i) => i.dll.replace(/\.dll$/i, ''));
  const aboutSection: BriefSection = {
    id: 'about', title: 'About the program', summary: 'Its own description of itself (version information) and how it is built.',
    items: [
      ...Object.entries(r.version).filter(([k]) => /ProductName|FileDescription|CompanyName|FileVersion|Comments/.test(k)).map(([k, v]) => ({ label: k, detail: v, source: 'version information' })),
      { label: r.isDll ? 'A library (DLL) used by other programs' : `A ${r.subsystem.toLowerCase()} program`, detail: `${r.machine}, ${r.bits}-bit`, source: 'PE header' },
      ...r.builtWith.map((b) => ({ label: `Built with ${b}`, source: 'file contents' })),
    ],
  };
  const doesSection: BriefSection = { id: 'does', title: 'What it can do', summary: 'Abilities shown by the system functions and libraries it uses. Rebuild the ones a person would see; leave out the rest.', items: [...libraryHints(libs), ...capabilityItems(findings)] };
  const sections = [aboutSection, menuSection, dialogSection, doesSection, textSection];
  return {
    title: name, kind: 'Windows program', source: fileName, generatedAt: new Date().toISOString(),
    facts: [{ label: 'File', value: fileName }, { label: 'Version', value: r.version.FileVersion ?? '?' }, { label: 'Menus / dialogs / strings', value: `${menuItems.length} / ${r.ui.dialogs.length} / ${r.ui.strings.length}` }],
    rules: [...RULES_COMMON, 'Rebuild it as a web app that runs in the browser: the main window as the main screen, menus as a menu bar or toolbar, and dialog boxes as panels or pop-ups.'],
    sections,
    unknowns: [
      'Screens drawn in code (not stored as dialog resources) are not listed; programs built with web views, Qt, Electron or .NET often have few or no dialog resources.',
      'What happens when a command runs: that logic is machine code. Use the code view to study a specific feature.',
      ...(r.ui.menus.length + r.ui.dialogs.length === 0 ? ['This program stores no menus or dialogs, so its interface could not be read from the file.'] : []),
    ],
    references: [],
  };
}

export function buildLinuxProgramBrief(r: import('./elf').ElfReport, findings: ProgramFindingLike[], fileName: string): Brief {
  const libs = r.needed.map((n) => n.replace(/\.so.*$/, ''));
  const kind = r.soname ? 'library' : 'program';
  return {
    title: r.soname ?? fileName, kind: 'Linux program', source: fileName, generatedAt: new Date().toISOString(),
    facts: [{ label: 'File', value: fileName }, { label: 'Kind', value: `${r.type}, ${r.machine}, ${r.bits}-bit` }],
    rules: [...RULES_COMMON, 'Rebuild it as a web app that runs in the browser.'],
    sections: [
      { id: 'about', title: 'About the program', summary: 'How it is built.', items: [{ label: `A Linux ${kind}`, detail: `${r.machine}, ${r.bits}-bit`, source: 'ELF header' }, ...r.builtWith.map((b) => ({ label: `Built with ${b}`, source: 'file contents' }))] },
      { id: 'does', title: 'What it can do', summary: 'Abilities shown by the libraries and system functions it uses.', items: [...libraryHints(libs), ...capabilityItems(findings)] },
      { id: 'exports', title: 'Functions it offers to other programs', summary: 'Exported names: for a library, these are its features.', ...cap(r.exports.map((e) => ({ label: e, source: 'dynamic symbol table' })), 200) },
      { id: 'addresses', title: 'Addresses inside', summary: 'Web addresses and file paths found in the file.', ...cap([...r.strings.urls.map((u) => ({ label: u, source: 'strings' })), ...r.strings.paths.map((p) => ({ label: p, source: 'strings' }))], 60) },
    ],
    unknowns: ['Linux programs keep no interface resources; windows and commands are in machine code. Use the code view and the program\'s own --help to learn its features.'],
    references: [],
  };
}
