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
"""File Lens: a Frida session on this computer (PC programs, not phones).

Usage: python -I desktop_runner.py
Reads one JSON command per line on stdin, writes one JSON event per line on stdout:
  {"op": "spawn", "program": ..., "args": [...], "cwd": ...}  start the program paused, attach (its output is captured)
  {"op": "attach", "pid": N}                                   attach to a running process
  {"op": "load", "id": "s1", "source": "..."}                  load a Frida script; its messages come back as "message"
  {"op": "unload", "id": "s1"}
  {"op": "call", "id": "s1", "method": "...", "args": [...]}   call a script's rpc export
  {"op": "resume"}
  {"op": "processes"} / {"op": "devices"}
  {"op": "stop"}                                               end: a spawned program is killed, an attached one is left running
Every command gets {"type": "reply", "op": ..., "ok": true/false, ...}.
"""
import json
import sys
import threading

lock = threading.Lock()


def out(obj):
    with lock:
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()


def main():
    try:
        import frida
    except ImportError:
        out({"type": "fatal", "error": "The Python frida module is not installed (pip install frida)."})
        return 2
    out({"type": "ready", "version": frida.__version__})
    device = frida.get_local_device()
    state = {"session": None, "pid": None, "spawned": False, "scripts": {}}

    def on_output(pid, fd, data):
        if pid == state["pid"] and data:
            out({"type": "output", "fd": fd, "data": data.decode("utf-8", "replace")})

    device.on("output", on_output)

    def attach(pid):
        session = device.attach(pid)
        session.on("detached", lambda reason, crash: out({"type": "detached", "reason": str(reason), "crash": (crash.summary if crash else None)}))
        state["session"], state["pid"] = session, pid

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            cmd = json.loads(line)
            op = cmd.get("op")
            reply = {"type": "reply", "op": op, "ok": True}
            if op == "spawn":
                pid = device.spawn([cmd["program"], *cmd.get("args", [])], cwd=cmd.get("cwd"), stdio="pipe")
                state["spawned"] = True
                attach(pid)
                reply["pid"] = pid
            elif op == "attach":
                attach(int(cmd["pid"]))
                reply["pid"] = state["pid"]
            elif op == "load":
                sid = cmd["id"]
                script = state["session"].create_script(cmd["source"])

                def on_message(message, data, sid=sid):
                    if message.get("type") == "send":
                        payload = message.get("payload")
                        out({"type": "message", "script": sid, "payload": payload})
                        if isinstance(payload, dict) and payload.get("type") in ("exit", "crash"):
                            state["scripts"][sid].post({"type": "exit-ack"})
                    else:
                        out({"type": "script-error", "script": sid, "description": message.get("description"), "stack": message.get("stack")})

                script.on("message", on_message)
                script.load()
                state["scripts"][sid] = script
            elif op == "unload":
                state["scripts"].pop(cmd["id"]).unload()
            elif op == "call":
                reply["result"] = getattr(state["scripts"][cmd["id"]].exports_sync, cmd["method"])(*cmd.get("args", []))
            elif op == "resume":
                device.resume(state["pid"])
            elif op == "processes":
                reply["processes"] = [{"pid": p.pid, "name": p.name} for p in device.enumerate_processes()]
            elif op == "devices":
                reply["devices"] = [{"id": d.id, "name": d.name, "type": d.type} for d in frida.enumerate_devices()]
            elif op == "stop":
                break
            else:
                raise ValueError(f"unknown op {op}")
            out(reply)
        except Exception as e:  # noqa: BLE001
            out({"type": "reply", "op": cmd.get("op") if isinstance(cmd, dict) else None, "ok": False, "error": f"{type(e).__name__}: {e}"})
    try:
        for s in state["scripts"].values():
            try:
                s.unload()
            except Exception:  # noqa: BLE001
                pass
        if state["spawned"] and state["pid"]:
            try:
                device.kill(state["pid"])
            except Exception:  # noqa: BLE001
                pass
        elif state["session"]:
            state["session"].detach()
    finally:
        out({"type": "stopped"})
    return 0


if __name__ == "__main__":
    sys.exit(main())
