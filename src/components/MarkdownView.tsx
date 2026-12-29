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
import type { ReactNode } from 'react';

/** Inline Markdown: **bold**, `code`. Text is shown as text (never as HTML). */
function inline(text: string, key: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={`${key}-${i}`} className="font-semibold text-slate-100">{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={`${key}-${i}`} className="rounded bg-slate-800 px-1 font-mono text-[10px]">{part.slice(1, -1)}</code>;
    return <span key={`${key}-${i}`}>{part}</span>;
  });
}

/** A small Markdown view for File Lens's own reports: headings, lists, numbered lists, tables, paragraphs. */
export function MarkdownView({ markdown, className = '' }: { markdown: string; className?: string }) {
  const lines = markdown.split('\n');
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const k = `l${i}`;
    if (!line.trim()) continue;
    const h = /^(#{1,6}) (.*)$/.exec(line);
    if (h) {
      const size = ['text-base', 'text-sm', 'text-xs', 'text-xs', 'text-xs', 'text-xs'][h[1].length - 1];
      out.push(<div key={k} role="heading" aria-level={h[1].length} className={`${size} mt-3 font-semibold text-slate-100`}>{inline(h[2], k)}</div>);
      continue;
    }
    if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        if (!/^\|[-\s|:]+\|$/.test(lines[i])) rows.push(lines[i].slice(1, -1).split('|').map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(
        <div key={k} className="overflow-auto"><table className="mt-1 border-collapse text-[11px]">
          <thead><tr>{rows[0]?.map((c, j) => <th key={j} className="border-b border-slate-700 px-2 py-1 text-left font-semibold text-slate-300">{inline(c, `${k}h${j}`)}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} className="border-b border-slate-800 px-2 py-1 text-slate-400">{inline(c, `${k}${ri}-${j}`)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    const li = /^(\s*)(- |\d+\. )(.*)$/.exec(line);
    if (li) {
      const indent = li[1].length >= 2;
      out.push(<div key={k} className={`flex gap-1.5 text-slate-400 ${indent ? 'ml-5' : 'ml-1'}`}><span className="shrink-0 text-slate-500">{li[2].trim() === '-' ? '•' : li[2].trim()}</span><span>{inline(li[3], k)}</span></div>);
      continue;
    }
    out.push(<p key={k} className="mt-1 text-slate-400">{inline(line, k)}</p>);
  }
  return <div className={`space-y-0.5 text-xs leading-relaxed ${className}`}>{out}</div>;
}
