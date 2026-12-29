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
import type { ApkFileEntry, ApkFilePreview } from '../types/apkTypes';

const TEXT_PREVIEW_LIMIT = 12_000;
const IMAGE_PREVIEW_LIMIT = 5_000_000; // 5 MB — covers splash screens and large assets
const HTML_PREVIEW_LIMIT = 500_000;
const VIDEO_PREVIEW_LIMIT = 20_000_000; // 20 MB

function isTextResource(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.startsWith('res/values/') || /\.(xml|txt|json|properties)$/i.test(lower);
}

function videoMimeType(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.3gp')) return 'video/3gpp';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  return null;
}

function imageMimeType(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export async function buildResourcePreview(entry: ApkFileEntry, readBytes: () => Promise<Uint8Array>): Promise<ApkFilePreview | undefined> {
  const lowerPath = entry.path.toLowerCase();

  // Video files anywhere in the APK get an inline player preview
  const videoMime = videoMimeType(entry.path);
  if (videoMime) {
    if (entry.size > VIDEO_PREVIEW_LIMIT) {
      return {
        kind: 'unavailable',
        label: 'Video preview skipped',
        warning: `Video is ${(entry.size / 1_000_000).toFixed(1)} MB — larger than the 20 MB inline preview limit.`
      };
    }
    const bytes = await readBytes();
    return {
      kind: 'video',
      label: 'Video preview',
      dataUrl: `data:${videoMime};base64,${bytesToBase64(bytes)}`,
      mimeType: videoMime
    };
  }

  // Image files anywhere in the APK (res/ or assets/) get an inline preview
  const imageMime = imageMimeType(entry.path);
  if (imageMime) {
    if (entry.size > IMAGE_PREVIEW_LIMIT) {
      return {
        kind: 'unavailable',
        label: 'Image preview skipped',
        warning: `Image is ${(entry.size / 1_000_000).toFixed(1)} MB — larger than the 5 MB inline preview limit.`
      };
    }
    const bytes = await readBytes();
    return {
      kind: 'image',
      label: 'Image preview',
      dataUrl: `data:${imageMime};base64,${bytesToBase64(bytes)}`,
      mimeType: imageMime
    };
  }

  // HTML files in assets/ (or anywhere) get a render+source preview
  if (lowerPath.endsWith('.html') || lowerPath.endsWith('.htm')) {
    if (entry.size > HTML_PREVIEW_LIMIT) {
      return {
        kind: 'unavailable',
        label: 'HTML preview skipped',
        warning: 'File is larger than the 500 KB inline preview limit.'
      };
    }
    const bytes = await readBytes();
    return {
      kind: 'html',
      label: 'HTML file preview',
      htmlSource: new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    };
  }

  if (entry.category !== 'resource') {
    return undefined;
  }
  if (lowerPath === 'resources.arsc') {
    return {
      kind: 'unavailable',
      label: 'Compiled resources table',
      warning: 'resources.arsc is decoded in the Resources tab — type names, key names, string values, colors, booleans, and integers are available there.'
    };
  }

  if (isTextResource(entry.path)) {
    if (entry.size > TEXT_PREVIEW_LIMIT) {
      return {
        kind: 'unavailable',
        label: 'Text preview skipped',
        warning: 'Text-like resource is larger than the current safe preview limit.'
      };
    }

    const bytes = await readBytes();
    return {
      kind: 'text',
      label: lowerPath.startsWith('res/values/') ? 'res/values text preview' : 'Text resource preview',
      text: new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    };
  }

  return undefined;
}
