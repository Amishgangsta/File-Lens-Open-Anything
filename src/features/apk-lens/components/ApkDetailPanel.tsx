import { useEffect, useState } from 'react';
import { Card } from '../../../components/Card';
import type { ApkFileEntry } from '../types/apkTypes';
import { formatBytes } from '../lib/formatBytes';

type Props = {
  entry: ApkFileEntry | null;
};

function ImageLightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/92"
      onClick={onClose}
    >
      {/* Toolbar */}
      <div
        className="mb-3 flex items-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-2"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="max-w-xs truncate font-mono text-xs text-slate-400">{name}</span>
        <div className="mx-2 h-4 w-px bg-slate-700" />
        <button
          onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
          className="rounded bg-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-600"
        >
          −
        </button>
        <span className="w-12 text-center text-xs tabular-nums text-slate-300">
          {Math.round(zoom * 100)}%
        </span>
        <button
          onClick={() => setZoom((z) => Math.min(8, +(z + 0.25).toFixed(2)))}
          className="rounded bg-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-600"
        >
          +
        </button>
        <button
          onClick={() => setZoom(1)}
          className="rounded bg-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-600"
        >
          1:1
        </button>
        <button
          onClick={() => setZoom(0.5)}
          className="rounded bg-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-600"
        >
          Fit
        </button>
        <div className="mx-2 h-4 w-px bg-slate-700" />
        <button
          onClick={onClose}
          className="rounded bg-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-600"
        >
          ✕ Close
        </button>
      </div>

      {/* Scrollable image area */}
      <div
        className="overflow-auto rounded border border-slate-800"
        style={{ maxWidth: '92vw', maxHeight: '82vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={src}
          alt={name}
          style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', display: 'block' }}
          draggable={false}
        />
      </div>

      <p className="mt-2 text-[11px] text-slate-600">Click outside or press Esc to close</p>
    </div>
  );
}

function HtmlPreview({ source, name }: { source: string; name: string }) {
  const [mode, setMode] = useState<'rendered' | 'source'>('rendered');
  return (
    <div className="mt-3">
      <div className="mb-2 flex gap-2">
        <button
          onClick={() => setMode('rendered')}
          className={`rounded px-3 py-1 text-xs font-medium transition-colors ${mode === 'rendered' ? 'bg-cyan-700 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}
        >
          Rendered
        </button>
        <button
          onClick={() => setMode('source')}
          className={`rounded px-3 py-1 text-xs font-medium transition-colors ${mode === 'source' ? 'bg-cyan-700 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}
        >
          Source
        </button>
      </div>
      {mode === 'rendered' ? (
        <iframe
          srcDoc={source}
          title={name}
          sandbox="allow-scripts"
          className="h-96 w-full rounded border border-slate-700 bg-white"
        />
      ) : (
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-3 text-xs text-slate-200">
          {source}
        </pre>
      )}
    </div>
  );
}

export function ApkDetailPanel({ entry }: Props) {
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Close lightbox when the selected file changes
  useEffect(() => { setLightboxOpen(false); }, [entry?.path]);

  if (!entry) {
    return (
      <Card className="h-full">
        <h2 className="text-lg font-semibold text-slate-50">File Details</h2>
        <p className="mt-3 text-sm text-slate-400">Select a file in the tree to inspect its path, size, category, and safe previews.</p>
      </Card>
    );
  }

  return (
    <Card className="h-full">
      <h2 className="text-lg font-semibold text-slate-50">File Details</h2>
      <dl className="mt-4 space-y-3 text-sm">
        <div>
          <dt className="text-slate-400">Path</dt>
          <dd className="break-all font-mono text-xs text-cyan-100">{entry.path}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Folder</dt>
          <dd className="text-slate-100">{entry.folder}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Category</dt>
          <dd className="text-slate-100">{entry.category}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Uncompressed size</dt>
          <dd className="text-slate-100">{formatBytes(entry.size)}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Compressed size</dt>
          <dd className="text-slate-100">{formatBytes(entry.compressedSize)}</dd>
        </div>
      </dl>

      {entry.preview ? (
        <div className="mt-5 rounded-md border border-slate-700 bg-slate-950/50 p-3">
          <h3 className="text-sm font-semibold text-cyan-200">{entry.preview.label}</h3>

          {entry.preview.kind === 'image' && entry.preview.dataUrl ? (
            <>
              <div className="group relative mt-3 inline-block">
                <img
                  src={entry.preview.dataUrl}
                  alt={entry.name}
                  onClick={() => setLightboxOpen(true)}
                  className="max-h-48 cursor-zoom-in rounded border border-slate-700 bg-slate-900 object-contain p-1 transition-opacity group-hover:opacity-80"
                  title="Click to open full-size viewer"
                />
                <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-slate-300 opacity-0 transition-opacity group-hover:opacity-100">
                  Click to zoom
                </span>
              </div>
              {lightboxOpen && (
                <ImageLightbox
                  src={entry.preview.dataUrl}
                  name={entry.name}
                  onClose={() => setLightboxOpen(false)}
                />
              )}
            </>
          ) : null}

          {entry.preview.kind === 'text' && entry.preview.text ? (
            <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-3 text-xs text-slate-200">
              {entry.preview.text}
            </pre>
          ) : null}

          {entry.preview.kind === 'html' && entry.preview.htmlSource ? (
            <HtmlPreview source={entry.preview.htmlSource} name={entry.name} />
          ) : null}

          {entry.preview.kind === 'video' && entry.preview.dataUrl ? (
            <video
              controls
              src={entry.preview.dataUrl}
              className="mt-3 w-full rounded border border-slate-700 bg-black"
              style={{ maxHeight: '384px' }}
            />
          ) : null}

          {entry.preview.warning ? (
            <p className="mt-3 text-sm text-amber-200">{entry.preview.warning}</p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
