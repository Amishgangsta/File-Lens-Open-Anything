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
/** Shapes shared by the code view (main process) and its screen. */
export type CodeFunction = { addr: number; name: string; size: number; blocks: number; callers: number; callees: number; isImport: boolean };
export type CodeOp = { addr: number; bytes: string; text: string; type: string; jump?: number; target?: string };
export type CodeRef = { from: number; to: number; type: string; fn?: string; fnAddr?: number; text?: string };
export type CodeString = { addr: number; text: string; section: string; kind: string };
export type CodeImport = { addr: number; name: string; library: string };
export type CodeOverview = { arch: string; bits: number; baseAddress: number; format: string; functions: CodeFunction[]; imports: CodeImport[]; strings: CodeString[]; analysis: string; seconds: number };
export type FunctionDetail = { fn: CodeFunction; ops: CodeOp[]; callers: CodeRef[]; callees: CodeRef[]; truncated: boolean };
export type DecompiledFunction = { entry: number; name: string; code?: string; error?: string };
export type DecompileCache = { sha256: string; created: string; ghidraImageBase: string; totalFunctions: number; decompiled: number; limit: number; missing: string[]; functions: DecompiledFunction[] };
