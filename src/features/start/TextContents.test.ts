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
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownView } from './TextContents';

const html = (text: string) => renderToStaticMarkup(createElement(MarkdownView, { text }));

describe('MarkdownView', () => {
  it('formats headings, lists, tables and inline marks', () => {
    const out = html('# Title\n\n- **bold** item\n- `code`\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nplain _note_');
    expect(out).toContain('Title');
    expect(out).toContain('<strong');
    expect(out).toContain('<code');
    expect(out).toContain('<table');
    expect(out).toContain('<td');
    expect(out).toContain('<em');
  });
  it('never turns text into live HTML', () => {
    const out = html('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;script&gt;');
  });
});
