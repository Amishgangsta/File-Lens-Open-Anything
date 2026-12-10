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
"""File Lens: read and drive a desktop program's windows through the accessibility interface (AT-SPI), X11.

Usage (prints one JSON object):
  python3 desktop_ui.py tree <pid> [max_nodes]           every window of the process (and its child processes)
  python3 desktop_ui.py walk <spec.json>                  steps, with the tree before and after and pictures
  python3 desktop_ui.py picture <pid> <out.png>           a picture of each window of the process
  python3 desktop_ui.py apps                              programs that show windows to the accessibility interface
spec: {"pid": N, "pictures": "<folder or null>", "steps": [
  {"press": sel, "how": "mouse"|"action"} | {"set_text": sel, "text": "..."} | {"type": "text"} | {"key": "Return"} | {"focus": sel}
  | {"wait_for": sel, "timeout_ms": 5000} | {"wait_ms": 500} | {"picture": "name"}]}
sel: {"role": "push button", "name": "Greet"} or "push button:Greet" or "Greet" (name) or "#0/2/1" (path) — names match
exactly, else ignoring case, else as a part.
"""
import json
import os
import subprocess
import sys
import time

import warnings

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi  # noqa: E402

warnings.filterwarnings("ignore", category=DeprecationWarning)  # PyGObject flags some AT-SPI calls that have no newer form here

MAX_NODES = 4000


def descendants(pid):
    """The process and every process it started."""
    kids = {}
    for d in os.listdir("/proc"):
        if d.isdigit():
            try:
                with open(f"/proc/{d}/stat") as f:
                    ppid = int(f.read().rsplit(")", 1)[1].split()[1])
                kids.setdefault(ppid, []).append(int(d))
            except (OSError, ValueError, IndexError):
                pass
    out, todo = set(), [pid]
    while todo:
        p = todo.pop()
        if p not in out:
            out.add(p)
            todo.extend(kids.get(p, []))
    return out


def apps_for(pid):
    pids = descendants(pid)
    d = Atspi.get_desktop(0)
    out = []
    for i in range(d.get_child_count()):
        a = d.get_child_at_index(i)
        try:
            if a is not None and a.get_process_id() in pids:
                out.append(a)
        except Exception:  # noqa: BLE001
            pass
    return out


def node(acc, path):
    info = {"path": path}
    try:
        info["role"] = acc.get_role_name()
        info["name"] = acc.get_name() or ""
        desc = acc.get_description()
        if desc:
            info["description"] = desc
        ss = acc.get_state_set()
        info["states"] = [s.value_nick for s in ss.get_states()] if ss else []
        try:
            e = acc.get_extents(Atspi.CoordType.SCREEN)
            info["bounds"] = [e.x, e.y, e.width, e.height]
        except Exception:  # noqa: BLE001
            pass
        t = acc.get_text_iface()
        if t is not None:
            n = Atspi.Text.get_character_count(t)
            if n:
                info["text"] = Atspi.Text.get_text(t, 0, min(n, 400))
        v = acc.get_value_iface()
        if v is not None:
            info["value"] = v.get_current_value()
        a = acc.get_action_iface()
        if a is not None:
            info["actions"] = [Atspi.Action.get_action_name(a, i) for i in range(Atspi.Action.get_n_actions(a))]
    except Exception as e:  # noqa: BLE001
        info["error"] = str(e)
    return info


def walk_tree(acc, path, out, depth, max_nodes):
    if len(out) >= max_nodes:
        return
    n = node(acc, path)
    n["depth"] = depth
    out.append(n)
    try:
        count = acc.get_child_count()
    except Exception:  # noqa: BLE001
        count = 0
    for i in range(min(count, 2000)):
        try:
            c = acc.get_child_at_index(i)
        except Exception:  # noqa: BLE001
            c = None
        if c is not None:
            walk_tree(c, f"{path}/{i}", out, depth + 1, max_nodes)


def tree(pid, max_nodes=MAX_NODES):
    apps = apps_for(pid)
    result = {"pid": pid, "apps": []}
    for ai, a in enumerate(apps):
        nodes = []
        for wi in range(a.get_child_count()):
            w = a.get_child_at_index(wi)
            if w is not None:
                walk_tree(w, f"{ai}/{wi}", nodes, 0, max_nodes)
        result["apps"].append({"name": a.get_name(), "pid": a.get_process_id(), "toolkit": safe(lambda: a.get_toolkit_name()), "nodes": nodes})
    return result


def safe(f):
    try:
        return f()
    except Exception:  # noqa: BLE001
        return None


def by_path(pid, path):
    apps = apps_for(pid)
    parts = [int(p) for p in path.strip("#/").split("/")]
    acc = apps[parts[0]]
    for p in parts[1:]:
        acc = acc.get_child_at_index(p)
    return acc


def parse_sel(sel):
    if isinstance(sel, dict):
        return sel
    s = str(sel)
    if s.startswith("#"):
        return {"path": s[1:]}
    if ":" in s:
        role, name = s.split(":", 1)
        return {"role": role.strip(), "name": name.strip()}
    return {"name": s.strip()}


def find(pid, sel):
    sel = parse_sel(sel)
    if "path" in sel:
        return by_path(pid, sel["path"]), sel["path"]
    t = tree(pid)
    cands = [n for a in t["apps"] for n in a["nodes"] if (not sel.get("role") or n.get("role") == sel["role"]) and "showing" in n.get("states", [])]
    want = sel.get("name", "")
    for test in (lambda n: n.get("name") == want, lambda n: n.get("name", "").lower() == want.lower(), lambda n: want.lower() in n.get("name", "").lower() or want.lower() in n.get("text", "").lower()):
        hits = [n for n in cands if test(n)] if want else cands
        if hits:
            return by_path(pid, hits[0]["path"]), hits[0]["path"]
    return None, None


def windows_of(pid):
    """X windows of the process: by the window's process id, or (in a sandbox, where the program sees other process
    ids) by matching the title and place of its accessible top-level windows."""
    pids = descendants(pid)
    try:
        lines = subprocess.run(["wmctrl", "-lpG"], capture_output=True, text=True, timeout=10).stdout.splitlines()
    except (OSError, subprocess.SubprocessError):
        return []
    wins = []
    for l in lines:
        p = l.split(None, 8)
        if len(p) >= 8:
            wins.append({"xid": int(p[0], 16), "pid": int(p[2]) if p[2].lstrip("-").isdigit() else -1, "geo": [int(v) for v in p[3:7]], "title": p[8] if len(p) > 8 else ""})
    out = [w for w in wins if w["pid"] in pids]
    if out:
        return [(w["xid"], w["title"]) for w in out]
    tops = []
    for a in apps_for(pid):
        for i in range(a.get_child_count()):
            t = a.get_child_at_index(i)
            if t is None:
                continue
            ss = t.get_state_set()
            if ss is None or not ss.contains(Atspi.StateType.SHOWING):
                continue
            try:
                e = t.get_extents(Atspi.CoordType.SCREEN)
                tops.append((t.get_name() or "", [e.x, e.y, e.width, e.height]))
            except Exception:  # noqa: BLE001
                pass
    # The toolkit reports a top-level window's place roughly (title bar included, sometimes shifted), but its width
    # exactly and its height as the window's plus the title bar: match on size, then title, then nearness.
    found = []
    for name, ext in tops:
        best = None
        for w in wins:
            gx, gy, gw, gh = w["geo"]
            dh = ext[3] - gh
            if abs(gw - ext[2]) > 2 or not -2 <= dh <= 80:
                continue
            far = abs(gx - ext[0]) + abs(gy - ext[1])
            if far > 400:
                continue
            d = far + (0 if name and w["title"] == name else 50 if not w["title"] else 300)
            if best is None or d < best[0]:
                best = (d, w)
        if best and all(best[1]["xid"] != f[0] for f in found):
            found.append((best[1]["xid"], best[1]["title"]))
    return found


def top_window_at(x, y):
    """The X window on top at a screen point (from the window manager's stacking order), or None."""
    try:
        st = subprocess.run(["xprop", "-root", "_NET_CLIENT_LIST_STACKING"], capture_output=True, text=True, timeout=10).stdout
        geo = subprocess.run(["wmctrl", "-lG"], capture_output=True, text=True, timeout=10).stdout.splitlines()
    except (OSError, subprocess.SubprocessError):
        return None
    places = {}
    for l in geo:
        q = l.split(None, 6)
        if len(q) >= 6:
            places[int(q[0], 16)] = [int(v) for v in q[2:6]]
    order = [int(v, 16) for v in st.split("#", 1)[-1].replace(",", " ").split() if v.startswith("0x")]
    for xid in reversed(order):  # top first
        g = places.get(xid)
        if g and g[0] <= x < g[0] + g[2] and g[1] - 80 <= y < g[1] + g[3]:
            return xid
    return None


def clickable_here(pid, x, y):
    """Bring the program's windows to the front; True only if the program's own window is on top at (x, y)."""
    mine = [xid for xid, _ in windows_of(pid)]
    if not mine:
        return False
    if top_window_at(x, y) not in mine:
        for xid in mine:
            subprocess.run(["wmctrl", "-i", "-a", hex(xid)], capture_output=True, timeout=10)
        time.sleep(0.4)
    return top_window_at(x, y) in mine


def picture(pid, out_png):
    gi.require_version("Gdk", "3.0")
    gi.require_version("GdkX11", "3.0")
    from gi.repository import Gdk, GdkX11  # noqa: E402
    disp = GdkX11.X11Display.get_default()
    saved = []
    for k, (xid, title) in enumerate(windows_of(pid)):
        w = GdkX11.X11Window.foreign_new_for_display(disp, xid)
        if w is None:
            continue
        width, height = w.get_width(), w.get_height()
        pb = Gdk.pixbuf_get_from_window(w, 0, 0, width, height)
        if pb is None:
            continue
        path = out_png if k == 0 else out_png.replace(".png", f"-{k + 1}.png")
        pb.savev(path, "png", [], [])
        saved.append({"file": path, "title": title, "width": width, "height": height})
    return saved


def do_step(pid, step, pictures, k):
    r = {"ok": True}
    if "press" in step or "focus" in step:
        key = "press" if "press" in step else "focus"
        acc, path = find(pid, step[key])
        if acc is None:
            return {"ok": False, "note": f"not found: {step[key]}"}
        r["path"] = path
        if key == "focus":
            comp = acc.get_component_iface()
            r["ok"] = bool(comp and Atspi.Component.grab_focus(comp))
        else:
            # On screen: click its centre with the mouse, as a person would. (Its accessibility action can open a
            # modal dialog inside the accessibility call and block the program's accessibility link.)
            ss = acc.get_state_set()
            showing = ss is not None and ss.contains(Atspi.StateType.SHOWING) and ss.contains(Atspi.StateType.VISIBLE)
            try:
                e = acc.get_extents(Atspi.CoordType.SCREEN)
            except Exception:  # noqa: BLE001
                e = None
            if step.get("how") != "action" and showing and e is not None and e.width > 0 and e.height > 0 and e.x > -10000:
                x, y = e.x + e.width // 2, e.y + e.height // 2
                # Never click another program: only when this program's window is on top at that point.
                if clickable_here(pid, x, y):
                    Atspi.generate_mouse_event(x, y, "b1c")
                    r["note"] = f"clicked at {x},{y}"
                    time.sleep(0.25)
                    return r
                r["covered"] = True
            a = acc.get_action_iface()
            if a is None or Atspi.Action.get_n_actions(a) == 0:
                return {"ok": False, "path": path, "note": "it has no action to press"}
            names = [Atspi.Action.get_action_name(a, i) for i in range(Atspi.Action.get_n_actions(a))]
            idx = next((i for i, n in enumerate(names) if n in ("click", "press", "activate", "toggle")), 0)
            r["ok"] = bool(Atspi.Action.do_action(a, idx))
            r["note"] = f"did {names[idx]}" + (" (its window was covered by another program, so it was pressed without the mouse)" if r.pop("covered", False) else "")
    elif "set_text" in step:
        acc, path = find(pid, step["set_text"])
        if acc is None:
            return {"ok": False, "note": f"not found: {step['set_text']}"}
        et = acc.get_editable_text_iface()
        if et is None:
            return {"ok": False, "path": path, "note": "it is not an editable text"}
        r["path"] = path
        r["ok"] = bool(Atspi.EditableText.set_text_contents(et, step.get("text", "")))
    elif "type" in step:
        Atspi.generate_keyboard_event(0, step["type"], Atspi.KeySynthType.STRING)
    elif "key" in step:
        gi.require_version("Gdk", "3.0")
        from gi.repository import Gdk  # noqa: E402
        kv = Gdk.keyval_from_name(step["key"])
        if not kv:
            return {"ok": False, "note": f"unknown key {step['key']}"}
        Atspi.generate_keyboard_event(kv, None, Atspi.KeySynthType.PRESSRELEASE | Atspi.KeySynthType.SYM)
    elif "wait_for" in step:
        until = time.monotonic() + step.get("timeout_ms", 5000) / 1000
        while True:
            acc, path = find(pid, step["wait_for"])
            if acc is not None:
                r["path"] = path
                break
            if time.monotonic() > until:
                return {"ok": False, "note": f"did not appear: {step['wait_for']}"}
            time.sleep(0.2)
    elif "wait_ms" in step:
        time.sleep(step["wait_ms"] / 1000)
    elif "picture" in step:
        if not pictures:
            return {"ok": False, "note": "no pictures folder"}
        r["pictures"] = picture(pid, os.path.join(pictures, f"step{k + 1:02d}-{str(step['picture'] or 'window').replace('/', '_')[:40]}.png"))
        r["ok"] = bool(r["pictures"])
    else:
        return {"ok": False, "note": "unknown step"}
    time.sleep(0.25)  # let the program react
    return r


def main():
    cmd = sys.argv[1]
    if cmd == "tree":
        print(json.dumps(tree(int(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else MAX_NODES)))
    elif cmd == "picture":
        print(json.dumps({"pictures": picture(int(sys.argv[2]), sys.argv[3])}))
    elif cmd == "apps":
        d = Atspi.get_desktop(0)
        apps = [d.get_child_at_index(i) for i in range(d.get_child_count())]
        print(json.dumps({"apps": [{"name": a.get_name(), "pid": a.get_process_id(), "windows": a.get_child_count()} for a in apps if a is not None]}))
    elif cmd == "walk":
        spec = json.load(open(sys.argv[2], encoding="utf-8"))
        pid, pics = int(spec["pid"]), spec.get("pictures")
        before = tree(pid)
        steps = []
        for k, s in enumerate(spec.get("steps", [])):
            t0 = time.monotonic()
            try:
                r = do_step(pid, s, pics, k)
            except Exception as e:  # noqa: BLE001
                r = {"ok": False, "note": f"{type(e).__name__}: {e}"}
            r["seconds"] = round(time.monotonic() - t0, 3)
            steps.append(r)
        print(json.dumps({"before": before, "steps": steps, "after": tree(pid)}))
    else:
        print(json.dumps({"error": f"unknown command {cmd}"}))
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
