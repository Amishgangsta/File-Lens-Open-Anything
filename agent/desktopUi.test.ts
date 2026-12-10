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
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareWalkthroughs, diffUiTrees, parseUiSteps, recordWalkthrough, uiTreeText, type UiTree } from './desktopUi';

const node = (path: string, role: string, name: string, extra: Partial<UiTree['apps'][0]['nodes'][0]> = {}) => ({ path, depth: path.split('/').length - 2, role, name, states: ['showing', 'enabled'], ...extra });

describe('desktop windows', () => {
  it('reads steps written one per line', () => {
    expect(parseUiSteps('press Greet\nset Name = Randy Vickers\ncheck\n'.replace('check\n', 'press check box:Shout\nwait HELLO 3s\npause 200\npicture after\nkey Return\ntype hi\nfocus #0/0/1'))).toEqual([
      { press: 'Greet' }, { set_text: 'Name', text: 'Randy Vickers' }, { press: 'check box:Shout' }, { wait_for: 'HELLO', timeout_ms: 3000 }, { wait_ms: 200 }, { picture: 'after' }, { key: 'Return' }, { type: 'hi' }, { focus: '#0/0/1' },
    ]);
    expect(() => parseUiSteps('jump Greet')).toThrow(/Unknown step/);
    expect(parseUiSteps('[{"press":"OK"}]')).toEqual([{ press: 'OK' }]);
  });

  it('says what appeared, went away and changed', () => {
    const a: UiTree = { pid: 1, apps: [{ name: 'g', pid: 1, toolkit: 'gtk', nodes: [node('0/0', 'frame', 'Greeter'), node('0/0/1', 'check box', 'Shout'), node('0/0/2', 'label', 'Result', { text: 'Nobody' }), node('0/0/3', 'push button', 'Old')] }] };
    const b: UiTree = { pid: 1, apps: [{ name: 'g', pid: 1, toolkit: 'gtk', nodes: [node('0/0', 'frame', 'Greeter'), node('0/0/1', 'check box', 'Shout', { states: ['showing', 'enabled', 'checked'] }), node('0/0/2', 'label', 'Result', { text: 'HELLO' }), node('0/1', 'alert', 'About')] }] };
    const d = diffUiTrees(a, b);
    expect(d).toContainEqual({ kind: 'changed', path: '0/0/1', role: 'check box', name: 'Shout', what: 'now checked' });
    expect(d).toContainEqual({ kind: 'changed', path: '0/0/2', role: 'label', name: 'Result', what: 'text "Nobody" → "HELLO"' });
    expect(d).toContainEqual({ kind: 'gone', path: '0/0/3', role: 'push button', name: 'Old' });
    expect(d).toContainEqual({ kind: 'appeared', path: '0/1', role: 'alert', name: 'About' });
    expect(d).toHaveLength(4);
    expect(uiTreeText(b)).toContain('check box "Shout" [checked]');
  });

  const can = !!process.env.DISPLAY && existsSync('/usr/bin/bwrap') && spawnSync('python3', ['-c', 'import gi; gi.require_version("Atspi","2.0"); gi.require_version("Gtk","3.0"); from gi.repository import Atspi, Gtk'], { stdio: 'ignore' }).status === 0;
  it.skipIf(!can)('runs a GTK program in the sandbox, presses its buttons and keeps pictures and files', async () => {
    const d = mkdtempSync(join(tmpdir(), 'fl-uitest-'));
    const prog = join(d, 'greeter');
    writeFileSync(prog, `#!/usr/bin/env python3
import gi, os
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk
w = Gtk.Window(title="FL Greeter"); w.set_default_size(360, 160)
b = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6); w.add(b)
e = Gtk.Entry(); e.get_accessible().set_name("Name"); b.pack_start(e, False, False, 0)
c = Gtk.CheckButton(label="Shout"); b.pack_start(c, False, False, 0)
r = Gtk.Label(label="Nobody greeted yet"); r.get_accessible().set_name("Result")
def greet(_b):
    t = "Hello, " + (e.get_text() or "stranger") + "!"
    r.set_text(t.upper() if c.get_active() else t)
    open(os.path.expanduser("~/greeted.txt"), "w").write(t + "\\n")
g = Gtk.Button(label="Greet"); g.connect("clicked", greet); b.pack_start(g, False, False, 0); b.pack_start(r, False, False, 0)
w.connect("destroy", Gtk.main_quit); w.show_all(); Gtk.main()
`);
    chmodSync(prog, 0o755);
    try {
      const w = await recordWalkthrough(prog, { steps: parseUiSteps('set Name = Randy\npress check box:Shout\npress Greet\nwait HELLO, RANDY\npress Nothing Here'), seconds: 60, dir: join(d, 'out') });
      expect(w.note).toBeUndefined();
      expect(w.steps.map((s) => s.result.ok)).toEqual([true, true, true, true, true, false, true]);
      expect(w.steps[5].result.note).toMatch(/not found/);
      expect(w.changes).toContainEqual(expect.objectContaining({ kind: 'changed', role: 'label', name: 'Result', what: 'text "Nobody greeted yet" → "HELLO, RANDY!"' }));
      expect(w.changes).toContainEqual(expect.objectContaining({ kind: 'changed', role: 'check box', name: 'Shout' }));
      expect(w.files).toContainEqual(expect.objectContaining({ path: '/home/sandbox/greeted.txt', change: 'created' }));
      expect(w.pictures.length).toBeGreaterThanOrEqual(2);
      expect(w.pictures[0].title).toBe('FL Greeter');
      expect(w.stillRunning).toBe(true);
      expect(compareWalkthroughs(w, w).same).toBe(true);
    } finally { rmSync(d, { recursive: true, force: true }); }
  }, 90_000);
});
