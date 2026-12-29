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
"""File Lens: attach to an app's Frida gadget, load the trace script and print its messages.

Usage: python runner.py <host:port> <script.js>
Prints one JSON object per line on stdout. Stops when stdin closes or receives "stop".
Needs the Python frida module (pip install frida) of the same version as the gadget.
"""
import json
import sys
import threading


def out(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def main():
    try:
        import frida
    except ImportError:
        out({"type": "fatal", "error": "The Python frida module is not installed (pip install frida)."})
        return 2
    address, script_path = sys.argv[1], sys.argv[2]
    out({"type": "frida", "version": frida.__version__})
    try:
        device = frida.get_device_manager().add_remote_device(address)
        procs = device.enumerate_processes()
    except Exception as e:  # noqa: BLE001
        out({"type": "fatal", "error": f"Could not reach the gadget at {address}: {e}"})
        return 1
    if not procs:
        out({"type": "fatal", "error": "The gadget reported no process."})
        return 1
    pid = procs[0].pid
    done = threading.Event()
    session = device.attach(pid)
    session.on("detached", lambda reason, crash: (out({"type": "detached", "reason": str(reason), "crash": str(crash.report)[:4000] if crash else None}), done.set()))
    with open(script_path, encoding="utf-8") as f:
        script = session.create_script(f.read())

    def on_message(message, data):
        if message.get("type") == "send":
            out(message["payload"])
        else:
            out({"type": "script-error", "description": message.get("description"), "stack": message.get("stack")})

    script.on("message", on_message)
    script.load()
    device.resume(pid)
    out({"type": "attached", "pid": pid})

    def wait_stdin():
        for line in sys.stdin:
            if line.strip() == "stop":
                break
        done.set()

    threading.Thread(target=wait_stdin, daemon=True).start()
    done.wait()
    try:
        out({"type": "final", "events": script.exports_sync.summary()})
    except Exception:  # noqa: BLE001
        pass
    try:
        session.detach()
    except Exception:  # noqa: BLE001
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
