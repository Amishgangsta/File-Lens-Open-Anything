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
import { tr } from '../../locales/ui';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Card } from '../../components/Card';
import type { TargetRef } from '../../core/evidence';

const LIMIT = 2 * 1024 * 1024;

/** Inline Markdown: `code`, **bold**, _italic_ / *italic*. Built as React nodes, never as HTML. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|_[^_\s][^_]*_|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = out.length;
    if (t.startsWith('`')) out.push(<code key={k} className="rounded bg-slate-800 px-1 font-mono text-[11px] text-amber-200">{t.slice(1, -1)}</code>);
    else if (t.startsWith('**')) out.push(<strong key={k} className="text-slate-50">{t.slice(2, -2)}</strong>);
    else out.push(<em key={k} className="text-slate-400">{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/** A small, safe Markdown reader: headings, lists, tables, code blocks, paragraphs. */
export function MarkdownView({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = blocks.length;
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('```')) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) body.push(lines[i]);
      i++;
      blocks.push(<pre key={key} className="overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[11px] text-slate-200">{body.join('\n')}</pre>);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const size = h[1].length === 1 ? 'text-lg' : h[1].length === 2 ? 'text-base' : 'text-sm';
      blocks.push(<p key={key} className={`mt-4 font-semibold text-slate-50 ${size}`}>{inline(h[2])}</p>);
      i++;
      continue;
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = cells(line);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(cells(lines[i]));
      blocks.push(
        <div key={key} className="overflow-x-auto"><table className="mt-2 w-full text-left text-xs">
          <thead><tr>{head.map((c, j) => <th key={j} className="py-1 pr-3 font-semibold text-slate-300">{inline(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r, n) => <tr key={n} className="border-t border-slate-800">{r.map((c, j) => <td key={j} className="break-all py-1 pr-3 align-top text-slate-200">{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      for (; i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]); i++) items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      const List = ordered ? 'ol' : 'ul';
      blocks.push(<List key={key} className={`mt-2 space-y-1 pl-5 text-xs text-slate-200 ${ordered ? 'list-decimal' : 'list-disc'}`}>{items.map((t, n) => <li key={n} className="break-words">{inline(t)}</li>)}</List>);
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*([-*]|\d+\.)\s|\s*\|)/.test(lines[i]); i++) para.push(lines[i].trim());
    if (!para.length) { para.push(line); i++; }
    blocks.push(<p key={key} className="mt-2 break-words text-xs text-slate-300">{inline(para.join(' '))}</p>);
  }
  return <div>{blocks}</div>;
}

/** Shows a text file's contents in its Overview: Markdown formatted, anything else as plain text. */
export function TextContents({ target, file }: { target: TargetRef; file?: File }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [raw, setRaw] = useState(false);
  const markdown = /\.(md|markdown)$/i.test(target.name);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        let bytes: Uint8Array;
        if (file) bytes = new Uint8Array(await file.slice(0, LIMIT).arrayBuffer());
        else {
          const r = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
          if (!r) throw new Error('The file is not available.');
          bytes = new Uint8Array(r.buffer).slice(0, LIMIT);
        }
        if (live) setText(new TextDecoder().decode(bytes));
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => { live = false; };
  }, [target.path, file]);

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-100">{tr("Contents")}</h3>
        {markdown && text !== null && <button className="text-xs text-cyan-300 hover:text-cyan-200" onClick={() => setRaw(!raw)}>{raw ? tr("Show formatted") : tr("Show plain text")}</button>}
      </div>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
      {text === null && !error && <p className="mt-2 text-xs text-slate-400">{tr("Reading…")}</p>}
      {text !== null && (markdown && !raw
        ? <div className="mt-2 max-h-[70vh] overflow-y-auto pr-2"><MarkdownView text={text} /></div>
        : <pre className="mt-2 max-h-[70vh] overflow-auto whitespace-pre-wrap break-words rounded bg-slate-900 p-3 font-mono text-[11px] text-slate-200">{text}</pre>)}
      {text !== null && text.length >= LIMIT && <p className="mt-2 text-xs text-slate-500">{tr("Showing the first 2 MB.")}</p>}
    </Card>
  );
}
