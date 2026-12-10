import { describe, expect, it } from 'vitest';
import { buildApkTree } from '../lib/buildApkTree';
import type { ApkFileEntry } from '../types/apkTypes';

function entry(path: string): ApkFileEntry {
  return {
    path,
    name: path.split('/').at(-1) ?? path,
    folder: path.includes('/') ? path.split('/').slice(0, -1).join('/') : '(root)',
    size: 1,
    compressedSize: 1,
    category: 'unknown',
    isDirectory: false
  };
}

describe('buildApkTree', () => {
  it('builds nested folders and files', () => {
    const tree = buildApkTree([
      entry('AndroidManifest.xml'),
      entry('lib/arm64-v8a/libexample.so'),
      entry('res/drawable/icon.png')
    ]);

    expect(tree.map((node) => node.name)).toEqual(['lib', 'res', 'AndroidManifest.xml']);
    expect(tree[0].children[0].name).toBe('arm64-v8a');
    expect(tree[0].children[0].children[0].name).toBe('libexample.so');
    expect(tree[1].children[0].children[0].name).toBe('icon.png');
  });
});
