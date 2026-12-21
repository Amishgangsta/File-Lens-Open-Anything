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
import { tr } from '../locales/ui';
import { useRef, useState } from 'react';
import { Button } from './Button';

type FileDropZoneProps = {
  onFileSelected: (file: File, nativePath?: string) => void;
};

async function openViaElectron(onFileSelected: (file: File, nativePath?: string) => void) {
  const result = await window.electron!.openApkFile();
  if (!result) return;
  const file = new File([new Uint8Array(result.buffer)], result.name, { type: 'application/zip' });
  onFileSelected(file, result.path);
}

export function FileDropZone({ onFileSelected }: FileDropZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const isElectron = typeof window !== 'undefined' && !!window.electron?.isElectron;

  function handleFiles(files: FileList | null) {
    const [file] = Array.from(files ?? []);
    if (file) onFileSelected(file);
  }

  function handleOpenClick() {
    if (isElectron) {
      void openViaElectron(onFileSelected);
    } else {
      inputRef.current?.click();
    }
  }

  return (
    <div
      className={`rounded-lg border-2 border-dashed p-6 text-center transition ${
        isDragging ? 'border-cyan-300 bg-cyan-950/30' : 'border-slate-700 bg-slate-900'
      }`}
      onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => { event.preventDefault(); setIsDragging(false); }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        handleFiles(event.dataTransfer.files);
      }}
    >
      {!isElectron && (
        <input
          ref={inputRef}
          type="file"
          accept=".apk,application/vnd.android.package-archive,application/zip"
          className="hidden"
          onChange={(event) => handleFiles(event.target.files)}
        />
      )}
      <h2 className="text-lg font-semibold text-slate-50">{tr("Open an APK file")}</h2>
      <p className="mt-2 text-sm text-slate-400">{tr("Select a local APK or drag it here. File Lens reads it as an archive only.")}</p>
      <Button className="mt-4" onClick={handleOpenClick}>{tr("Open APK")}</Button>
      {isElectron && (
        <p className="mt-2 text-xs text-slate-600">{tr("Running as desktop app — native file dialog active")}</p>
      )}
    </div>
  );
}
