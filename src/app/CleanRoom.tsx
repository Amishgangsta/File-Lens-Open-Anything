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
/** What the window shows, and doesn't show, while the switch in the title bar is on Clean room. The main process refuses the rest (electron/readMode.ts). */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { tr } from '../locales/ui';

const On = createContext(false), InSight = createContext(true);
export const CleanRoom = On.Provider;
/** Is Clean room on? (Never in the browser: there is no switch.) */
export const useCleanRoom = () => useContext(On);
/** False for what stays mounted out of sight. Its tabs, and the counts on them, stay out of the rail as well. */
export const useInSight = () => useContext(InSight);

/**
 * Something that reads inside a target, or shows what was read there. In Clean room a note stands in its place. It isn't started before Deep
 * is on; what was there already stays mounted out of sight, so typed text and running builds are still there when the switch goes back.
 * `outside`: made in Clean room, so it is shown there too.
 */
export function FromInside({ children, outside = false }: { children: ReactNode; outside?: boolean }) {
  const hidden = useCleanRoom() && !outside;
  const [been, setBeen] = useState(!hidden);
  if (!hidden && !been) setBeen(true);
  return <>
    {hidden && <p className="text-sm text-slate-400">{tr("Clean room is on, so nothing from inside is shown here. Switch to Deep in the title bar to see it.")}</p>}
    {been && <InSight.Provider value={!hidden}><div className={hidden ? 'hidden' : 'space-y-4'}>{children}</div></InSight.Provider>}
  </>;
}
