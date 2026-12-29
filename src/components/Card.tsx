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
import type { ReactNode } from 'react';

type CardProps = {
  children: ReactNode;
  className?: string;
};

/** A crop-marked sheet (light-table design). */
export function Card({ children, className = '' }: CardProps) {
  return <section className={`wb-sheet p-4 ${className}`}>{children}</section>;
}
