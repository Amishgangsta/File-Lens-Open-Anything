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
/** Links between the debugger and the Code view (window events, so neither needs the other loaded). */

/** Shows a Code-view address in the Code view. */
export const gotoCode = (address: number) => window.dispatchEvent(new CustomEvent('filelens:code-goto', { detail: { address } }));
/** Adds a stop point in the debugger at a Code-view address. */
export const debugBreakAt = (address: number) => window.dispatchEvent(new CustomEvent('filelens:debug-break', { detail: { address } }));
