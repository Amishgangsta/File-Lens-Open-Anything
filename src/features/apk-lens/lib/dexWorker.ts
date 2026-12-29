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
/** Decodes one DEX file on a thread of its own. See dexThread.ts. */
import { decodeDex } from './decodeDex';

self.onmessage = (e: MessageEvent<{ buffer: ArrayBuffer; name: string }>) => self.postMessage(decodeDex(e.data.buffer, e.data.name));
