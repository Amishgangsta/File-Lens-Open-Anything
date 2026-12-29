#!/usr/bin/env python3
# ============================================================
# ORIGINAL SOFTWARE
#
# Creator: Randy Vickers
# Software Architect: Randy Vickers
# Copyright (c) 2026 Randy Vickers
#
# License: MIT
# File Lens is distributed under the MIT License, permitting use,
# modification, redistribution, and commercial application, subject to
# preservation of the original copyright and license notices; attribution
# to File Lens by Randy Vickers is encouraged.
# See the LICENSE file.
# ============================================================
"""Turns a PS4 controller into key presses, for emulators that read the keyboard reliably but not the controller.
Usage: ps4-keys.py <profile> [emulator pid]   (stops when that program closes)
Profiles: genesis - arrows, Square/X/Circle = a/s/d (A/B/C), L1/Triangle/R1 = q/w/e (X/Y/Z), OPTIONS = Return (Start)
          qix  - arrows, X/Square = Left Ctrl, OPTIONS = F4, SHARE = F5
          snes - arrows, X = z (B), Circle = x (A), Square = a (Y), Triangle = s (X), L1 = q, R1 = w,
                 OPTIONS = Return (Start), SHARE = BackSpace (Select)
Arrow pad and left stick both move. Mouse on the game picture (window active): wheel = up/down,
left click = Start/confirm, right click = back (B). Needs python3-xlib; reads /dev/input (no root)."""
import os, select, struct, sys, time
from Xlib import X, XK, display
from Xlib.ext import xtest, xinput

def find_pad():
    import re
    for block in open('/proc/bus/input/devices').read().split('\n\n'):
        if re.search(r'N: Name="(Wireless Controller|Sony[^"]*Controller)"', block):
            m = re.search(r'Handlers=.*?(event\d+)', block)
            if m: return '/dev/input/' + m.group(1)
    sys.exit('No PS4 controller found (press the PS button to connect it).')

d = display.Display()
PROFILES = {
    'qix': {304: 'Control_L', 308: 'Control_L', 315: 'F4', 314: 'F5'},
    'genesis': {308: 'a', 304: 's', 305: 'd', 310: 'q', 307: 'w', 311: 'e', 315: 'Return'},
    'snes': {304: 'z', 305: 'x', 308: 'a', 307: 's', 310: 'q', 311: 'w', 315: 'Return', 314: 'BackSpace'},
}
PROFILE = sys.argv[1] if len(sys.argv) > 1 else 'qix'
BUTTONS = PROFILES[PROFILE]
# Mouse on the game picture: wheel = up/down, left click = confirm (Start), right click = back.
MOUSE = {'qix': ('Atari 800', 'F4', None), 'snes': ('Snes9x', 'Return', 'z'), 'genesis': ('BlastEm', 'Return', 's')}[PROFILE]
names = set(BUTTONS.values()) | {'Left', 'Right', 'Up', 'Down'} | {k for k in MOUSE[1:] if k}
kc = {n: d.keysym_to_keycode(XK.string_to_keysym(n)) for n in names}
held = set()
def set_key(name, down):
    if down == (name in held): return
    (held.add if down else held.discard)(name)
    xtest.fake_input(d, X.KeyPress if down else X.KeyRelease, kc[name]); d.flush()

def tap(name):
    if not name: return
    set_key(name, True); time.sleep(0.06); set_key(name, False)

root = d.screen().root
NET_ACTIVE = d.intern_atom('_NET_ACTIVE_WINDOW'); NET_NAME = d.intern_atom('_NET_WM_NAME')
def game_window_under_pointer():
    """The emulator window, if it is the active window and the pointer is on its picture (below its menu bar)."""
    try:
        w = root.get_full_property(NET_ACTIVE, X.AnyPropertyType).value[0]
        win = d.create_resource_object('window', w)
        name = win.get_full_property(NET_NAME, 0)
        if not name or MOUSE[0] not in name.value.decode('utf-8', 'replace'): return False
        g = win.get_geometry(); pos = win.translate_coords(root, 0, 0)
        ptr = root.query_pointer()
        x, y = ptr.root_x + pos.x, ptr.root_y + pos.y
        return 0 <= x < g.width and 40 <= y < g.height
    except Exception:
        return False
root.xinput_select_events([(xinput.AllMasterDevices, xinput.RawButtonPressMask)])
d.flush()

try: fd = os.open(find_pad(), os.O_RDONLY)
except SystemExit: fd = None
hat = {16: 0, 17: 0}; stick = {0: 128, 1: 128}; fire = set()
emu = int(sys.argv[2]) if len(sys.argv) > 2 else None
while True:
    if emu and not os.path.exists(f'/proc/{emu}'): break
    r, _, _ = select.select([x for x in (fd, d.fileno()) if x is not None], [], [], 0.5)
    while d.pending_events():
        ev = d.next_event()
        if ev.type == 35 and getattr(ev, "evtype", None) == xinput.RawButtonPress and game_window_under_pointer():
            b = ev.data.detail if hasattr(ev.data, "detail") else struct.unpack_from("<I", bytes(ev.data), 6)[0]
            if b == 4: tap('Up')
            elif b == 5: tap('Down')
            elif b == 1: tap(MOUSE[1])
            elif b == 3: tap(MOUSE[2])
    if fd is None or fd not in r: continue
    try: data = os.read(fd, 24 * 64)
    except OSError: fd = None; continue
    for i in range(0, len(data) - 23, 24):
        _, _, t, c, v = struct.unpack('qqHHi', data[i:i + 24])
        if t == 1 and c in BUTTONS:
            k = BUTTONS[c]; same = [b for b in BUTTONS if BUTTONS[b] == k]
            (fire.add if v else fire.discard)(c); set_key(k, any(b in fire for b in same))
        elif t == 3 and c in hat: hat[c] = v
        elif t == 3 and c in stick: stick[c] = v
        else: continue
        x = hat[16] or (-1 if stick[0] < 64 else 1 if stick[0] > 192 else 0)
        y = hat[17] or (-1 if stick[1] < 64 else 1 if stick[1] > 192 else 0)
        set_key('Left', x < 0); set_key('Right', x > 0); set_key('Up', y < 0); set_key('Down', y > 0)
for k in list(held): set_key(k, False)
