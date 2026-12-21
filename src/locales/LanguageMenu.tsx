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
import { useRef, useState } from 'react';
import { currentLanguage, preferences, saveLanguages, tr, type Preferences } from './ui';
import { languages } from './language';

export function LanguageMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(preferences);
  const [temporary, setTemporary] = useState(false);
  const labels = { ui: 'Interface', report: 'Reports', ai: 'AI replies and Joint Analysis' };
  return <>
    <button type="button" title={tr('Languages')} aria-label={tr('Languages')} aria-haspopup="dialog"
      onClick={() => { setDraft(preferences()); dialog.current?.showModal(); }}>
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" className="inline-block align-middle">
        <circle cx="10" cy="10" r="9" /><ellipse cx="10" cy="10" rx="4" ry="9" /><path d="M1 10h18M3 5h14M3 15h14" />
      </svg> {currentLanguage().split('-')[0].toUpperCase()}
    </button>
    <dialog ref={dialog} aria-labelledby="language-title" className="fl-languages">
      <form onSubmit={e => { e.preventDefault(); if (saveLanguages(draft)) dialog.current?.close(); else setTemporary(true); }}>
        <h2 id="language-title">{tr('Languages')}</h2>
        {(Object.keys(labels) as (keyof Preferences)[]).map(kind =>
          <label key={kind}>{tr(labels[kind])}
            <select value={draft[kind]} onChange={e => setDraft({ ...draft, [kind]: e.target.value })}>
              {kind === 'ui' ? <option value="auto">{tr('System language')}</option> : <option value="ui">{tr('Same as interface')}</option>}
              {Object.entries(languages).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
            </select>
          </label>)}
        <p>{tr('Changes apply to new reports and replies. Original files stay unchanged.')}</p>
        <p>{tr('Translations are previews. Some technical text is still in English.')}</p>
        {temporary && <p role="alert">{tr('Language saved for this session only.')}</p>}
        <footer><button type="button" onClick={() => dialog.current?.close()}>{tr('Close')}</button>
          <button type="submit">{tr('Apply')}</button></footer>
      </form>
    </dialog>
  </>;
}
