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
/**
 * Keeps the notebook in a window in step with the one on disk. What is typed here goes to the disk at once, one save after the other; what
 * the command line or an AI tool writes meanwhile shows up here. Neither ever goes over the other: see notebookMerge.ts.
 */
import { isEmpty, type Notebook, type Unsaved } from './notebook';
import { mergeNotebooks, sameContents } from './notebookMerge';

export interface NotebookDisk {
  /** The notebook on disk, or null when there is none yet. */
  load: (key: string) => Promise<Notebook | null>;
  /** Adds what changed from `base` to `mine` to the notebook on disk, and returns what is there then. Works in the order it is called. */
  save: (base: Notebook, mine: Notebook) => Promise<Notebook>;
}
export interface NotebookView {
  /** The notebook as it should be on the screen now. */
  show: (n: Notebook) => void;
  /** Keep this for the next start: the notebook here and, when it isn't on the disk yet, what it was before the changes that are missing there. */
  keep: (n: Notebook, before: Notebook | null) => void; // it may say itself when even that fails
  /** These changes of an earlier window are on the disk now. */
  arrived: (late: Unsaved) => void;
  /** Why it can't be read or saved, or null when that works (again). */
  problem: (err: Error | null) => void;
}

export class NotebookKeeper {
  private sent: Notebook | null = null;
  private written = false;
  private busy = false;
  private open = true;
  private tries = 0;
  private again: ReturnType<typeof setTimeout> | undefined;
  private disk: Notebook;
  /** `here` is the copy this window starts with, `late` what earlier windows couldn't save. */
  constructor(private here: Notebook, private store: NotebookDisk, private view: NotebookView, private late: Unsaved[] = []) { this.disk = here; }

  /** The notebook as this window has it at this moment. */
  get now(): Notebook { return this.here; }

  /** Something was typed or ticked in this window. */
  change(n: Notebook): void { this.here = n; this.view.show(n); this.view.keep(n, this.disk); this.tries = 0; void this.settle(); }

  /** Somebody else may have written to the notebook. */
  look(): Promise<void> { this.written = true; return this.settle(); }

  /** The window shows something else now. What was typed is still saved. */
  close(): void { this.open = false; clearTimeout(this.again); }

  /** The window is being closed: what isn't on its way yet goes out now, without waiting for an answer. */
  flush(): void { if (this.here === this.disk || this.here === this.sent) return; void this.store.save(this.sent ?? this.disk, this.here).catch(() => {}); this.sent = this.here; }

  private async settle(): Promise<void> {
    if (this.busy) return; this.busy = true; clearTimeout(this.again);
    try {
      for (let u; (u = this.late[0]); this.late.shift()) { await this.store.save(u.before, u.mine); this.view.arrived(u); }
      while (this.written || this.here !== this.disk) {
        const mine = this.here, base = this.disk; this.written = false; this.sent = mine;
        const there = mine === base ? await this.store.load(mine.targetKey) : await this.store.save(base, mine);
        if (there) this.take(mine, there);
        // None on disk: a notebook that was only kept in this window goes there.
        else if (!isEmpty(mine)) this.take(mine, await this.store.save(mine, mine));
      }
      this.tries = 0; if (this.open) this.view.problem(null);
    } catch (err) {
      if (this.open) { this.view.problem(err instanceof Error ? err : new Error(String(err))); this.again = setTimeout(() => { void this.look(); }, Math.min(60_000, 1000 * 2 ** this.tries++)); }
    } finally { this.sent = null; this.busy = false; }
  }

  /** `there` is on disk now, and holds everything of `mine`. Only what came in since then is still to be saved. */
  private take(mine: Notebook, there: Notebook) {
    const next = this.here === mine ? there : mergeNotebooks(mine, this.here, there); const changed = !sameContents(next, this.here);
    this.disk = there; this.here = sameContents(next, there) ? there : next;
    if (changed && this.open) this.view.show(this.here);
    this.view.keep(this.here, this.here === this.disk ? null : this.disk);
  }
}
