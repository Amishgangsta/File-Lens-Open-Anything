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
"""File Lens: run a command under a terminal (PTY), follow a timeline of steps, record everything.

Usage: python3 -I pty_runner.py <spec.json> <result.json>
spec: {"argv": [...], "env": {...}, "cwd": "...", "cols": 80, "rows": 24, "timeout_s": 30, "shield": ["SIGINT", ...],
       "steps": [{"wait_for": "regex", "timeout_ms": 10000} | {"send": "text"} | {"wait_ms": 500}
                 | {"resize": [cols, rows]} | {"signal": "SIGINT"} | {"close_input": true}]}
result: {"exit_code", "signal", "timed_out", "duration", "cols", "rows", "cast": [[t, "o"|"i"|"r"|"m", text]...],
         "steps": [{"index", "kind", "ok", "at", "done", "note"}]}
The recording uses asciinema's event format: "o" output, "i" typed input, "r" resize, "m" marker.
"""
import fcntl
import json
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time

ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]|\x1b[=>78DEHMNOc]")


def main():
    spec = json.load(open(sys.argv[1], encoding="utf-8"))
    cols, rows = int(spec.get("cols", 80)), int(spec.get("rows", 24))
    t0 = time.monotonic()
    deadline = t0 + float(spec.get("timeout_s", 30))
    pid, fd = pty.fork()
    if pid == 0:
        try:
            # "shield": the sandbox and tracer ignore Ctrl+C, Ctrl+\\, Ctrl+Z, TERM and HUP; the program gets them back
            # (env --default-signal) so only the program reacts, as it would in a terminal
            for name in spec.get("shield", []):
                signal.signal(getattr(signal, name), signal.SIG_IGN)
            if spec.get("cwd"):
                os.chdir(spec["cwd"])
            os.execvpe(spec["argv"][0], spec["argv"], spec.get("env") or dict(os.environ))
        except Exception as e:  # noqa: BLE001
            os.write(2, f"could not start: {e}\n".encode())
        os._exit(127)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    cast, steps_out = [], []
    text = ""          # all output so far, without terminal codes, for wait_for
    search_from = 0
    decoder = __import__("codecs").getincrementaldecoder("utf-8")("replace")
    status = None
    eof = False

    def now():
        return round(time.monotonic() - t0, 4)

    def pump(timeout):
        nonlocal text, eof, status
        if eof:
            time.sleep(min(timeout, 0.05))
            return
        r, _, _ = select.select([fd], [], [], timeout)
        if r:
            try:
                data = os.read(fd, 65536)
            except OSError:
                data = b""
            if not data:
                eof = True
                return
            s = decoder.decode(data)
            if s:
                cast.append([now(), "o", s])
                text += ANSI.sub("", s).replace("\r", "")

    def reap(block=False):
        nonlocal status
        if status is None:
            try:
                p, st = os.waitpid(pid, 0 if block else os.WNOHANG)
                if p == pid:
                    status = st
            except ChildProcessError:
                status = status if status is not None else 0

    def fg_group():
        try:
            return os.tcgetpgrp(fd)
        except OSError:
            return pid

    for i, step in enumerate(spec.get("steps", [])):
        if time.monotonic() > deadline:
            steps_out.append({"index": i, "kind": next(iter(step)), "ok": False, "at": now(), "note": "time limit reached first"})
            continue
        kind = next(iter(step))
        rec = {"index": i, "kind": kind, "ok": True, "at": now()}
        if "wait_for" in step:
            kind = rec["kind"] = "wait_for"
            pat = re.compile(step["wait_for"])
            until = min(deadline, time.monotonic() + step.get("timeout_ms", 10000) / 1000)
            while True:
                m = pat.search(text, search_from)
                if m:
                    search_from = m.end()
                    rec["note"] = f"saw {m.group(0)[:80]!r}"
                    break
                if time.monotonic() >= until or (eof and status is not None):
                    rec["ok"], rec["note"] = False, "not seen" + (" (the program had ended)" if eof else "")
                    break
                pump(0.05)
                reap()
        elif "send" in step:
            rec["kind"] = "send"
            data = step["send"].encode("utf-8")
            try:
                os.write(fd, data)
                cast.append([now(), "i", step["send"]])
            except OSError as e:
                rec["ok"], rec["note"] = False, f"could not type: {e}"
        elif "wait_ms" in step:
            rec["kind"] = "wait_ms"
            until = min(deadline, time.monotonic() + step["wait_ms"] / 1000)
            while time.monotonic() < until:
                pump(min(0.05, max(0, until - time.monotonic())))
        elif "resize" in step:
            rec["kind"] = "resize"
            cols, rows = int(step["resize"][0]), int(step["resize"][1])
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
            cast.append([now(), "r", f"{cols}x{rows}"])
        elif "signal" in step:
            rec["kind"] = "signal"
            name = step["signal"] if str(step["signal"]).startswith("SIG") else "SIG" + str(step["signal"])
            try:
                os.killpg(fg_group(), getattr(signal, name))
                cast.append([now(), "m", f"signal {name}"])
            except Exception as e:  # noqa: BLE001
                rec["ok"], rec["note"] = False, str(e)
        elif "close_input" in step:
            rec["kind"] = "close_input"
            os.write(fd, b"\x04")
            cast.append([now(), "m", "end of input"])
        else:
            rec["ok"], rec["note"] = False, "unknown step"
        reap()
        rec["done"] = now()
        steps_out.append(rec)

    # let it finish (or hit the time limit)
    while status is None and time.monotonic() < deadline:
        pump(0.05)
        reap()
    while not eof and time.monotonic() < deadline + 0.5:
        pump(0.05)
        if status is not None and not select.select([fd], [], [], 0)[0]:
            break
    timed_out = False
    if status is None:
        timed_out = True
        for sig in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.killpg(fg_group(), sig)
                os.kill(pid, sig)
            except OSError:
                pass
            time.sleep(0.3)
            reap()
            if status is not None:
                break
        reap(block=True)
    code = os.waitstatus_to_exitcode(status) if status is not None else None
    result = {
        "exit_code": code if code is not None and code >= 0 else None,
        "signal": signal.Signals(-code).name if code is not None and code < 0 else None,
        "timed_out": timed_out, "duration": now(), "cols": int(spec.get("cols", 80)), "rows": int(spec.get("rows", 24)),
        "cast": cast, "steps": steps_out,
    }
    json.dump(result, open(sys.argv[2], "w", encoding="utf-8"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
