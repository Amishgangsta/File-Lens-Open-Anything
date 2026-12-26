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

// Supported extensions shared by the desktop launcher and the file viewer.
export const PLAINSIGHT_TYPES = /\.(cpp|cc|cxx|c\+\+|hpp|hh|hxx|h|ipp|inl|tpp|json|js|har)$/i;
/** The kinds of program (triage) that "Explain this" answers for. Web recordings have the button on their own page. */
export const EXPLAINED = ['pe-exe', 'pe-dll', 'dotnet-exe', 'dotnet-dll', 'elf-exe', 'elf-shared'];
