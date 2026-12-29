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
import type { ApkFileEntry, ApkTreeNode } from '../types/apkTypes';

function sortNodes(nodes: ApkTreeNode[]): ApkTreeNode[] {
  return nodes.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'folder' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

export function buildApkTree(entries: ApkFileEntry[]): ApkTreeNode[] {
  const roots: ApkTreeNode[] = [];

  for (const entry of entries.filter((item) => !item.isDirectory)) {
    const parts = entry.path.split('/').filter(Boolean);
    let level = roots;
    let path = '';

    parts.forEach((part, index) => {
      path = path ? `${path}/${part}` : part;
      const isFile = index === parts.length - 1;
      let node = level.find((candidate) => candidate.name === part);

      if (!node) {
        node = {
          name: part,
          path,
          type: isFile ? 'file' : 'folder',
          children: [],
          entry: isFile ? entry : undefined
        };
        level.push(node);
      }

      level = node.children;
    });
  }

  function sortDeep(nodes: ApkTreeNode[]): ApkTreeNode[] {
    for (const node of nodes) {
      node.children = sortDeep(node.children);
    }
    return sortNodes(nodes);
  }

  return sortDeep(roots);
}
