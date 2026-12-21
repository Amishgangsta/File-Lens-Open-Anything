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
import { useTranslation } from 'react-i18next';
import { ui } from './locales/ui';
import { AppShell } from './app/AppShell';

export default function App() {
  useTranslation(undefined, { i18n: ui });
  return <AppShell />;
}
