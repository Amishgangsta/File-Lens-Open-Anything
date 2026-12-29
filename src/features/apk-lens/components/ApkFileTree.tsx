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
import { useMemo, useState } from 'react';
import type { ApkFileEntry, ApkTreeNode } from '../types/apkTypes';
import { buildApkTree } from '../lib/buildApkTree';
import { formatBytes } from '../lib/formatBytes';

type Props = {
  entries: ApkFileEntry[];
  selectedPath: string | null;
  onSelect: (entry: ApkFileEntry) => void;
};

function TreeNode({ node, selectedPath, onSelect }: { node: ApkTreeNode; selectedPath: string | null; onSelect: (entry: ApkFileEntry) => void }) {
  const [open, setOpen] = useState(node.type === 'folder' && node.path.split('/').length <= 1);

  if (node.type === 'folder') {
    return (
      <li>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm font-medium text-slate-200 hover:bg-slate-800"
          onClick={() => setOpen((value) => !value)}
        >
          <span className="w-4 text-cyan-300">{open ? '-' : '+'}</span>
          <span className="break-all">{node.name}</span>
        </button>
        {open ? (
          <ul className="ml-4 border-l border-slate-700 pl-2">
            {node.children.map((child) => (
              <TreeNode key={child.path} node={child} selectedPath={selectedPath} onSelect={onSelect} />
            ))}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <li>
      <button
        type="button"
        className={`grid w-full grid-cols-[1fr_auto] gap-3 rounded px-2 py-1 text-left text-sm hover:bg-slate-800 ${
          selectedPath === node.path ? 'bg-cyan-400/10 text-cyan-100' : 'text-slate-300'
        }`}
        onClick={() => node.entry && onSelect(node.entry)}
      >
        <span className="break-all font-mono text-xs">{node.name}</span>
        <span className="text-xs text-slate-500">{node.entry ? formatBytes(node.entry.size) : ''}</span>
      </button>
    </li>
  );
}

export function ApkFileTree({ entries, selectedPath, onSelect }: Props) {
  const tree = useMemo(() => buildApkTree(entries), [entries]);

  return (
    <div className="max-h-[620px] overflow-auto rounded-lg border border-slate-700 bg-slate-900 p-3">
      <ul>
        {tree.map((node) => (
          <TreeNode key={node.path} node={node} selectedPath={selectedPath} onSelect={onSelect} />
        ))}
      </ul>
    </div>
  );
}
