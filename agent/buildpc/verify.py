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
# File Lens build computer task checker, inside the container (the same file ships in every exported bundle).
# python3 verify.py HOME < task.json  ->  {"results": [{check, passed, actual, error}], "passed": bool}
import configparser, gzip, hashlib, json, os, sqlite3, sys, base64

def read(home, f):
    p = os.path.normpath(os.path.join(home, f))
    if not p.startswith(os.path.normpath(home) + os.sep): raise ValueError("path leaves the home folder")
    with open(p, "rb") as fh: b = fh.read()
    return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b

def json_at(v, path):
    for part in [x for x in path.replace("]", "").replace("[", ".").split(".") if x != ""]:
        v = v[int(part)] if isinstance(v, list) else v[part]
    return v

def one(home, c):
    k = c["kind"]; f = c.get("file")
    try:
        if k == "exists": return os.path.exists(os.path.join(home, f)), None
        if k == "absent": return not os.path.exists(os.path.join(home, f)), None
        if k in ("contains", "not_contains"):
            t = read(home, f).decode("utf-8", "replace"); hit = c["text"] in t
            return (hit if k == "contains" else not hit), None
        if k == "equals_text": t = read(home, f).decode("utf-8", "replace"); return t.rstrip("\n") == c["equals"].rstrip("\n"), t[:200]
        if k == "sha256": h = hashlib.sha256(read(home, f)).hexdigest(); return h == c["equals"], h
        if k == "json": v = json_at(json.loads(read(home, f)), c["path"]); return v == c["equals"], v
        if k == "ini":
            cp = configparser.RawConfigParser(strict=False, interpolation=None); cp.optionxform = str
            t = read(home, f).decode("utf-8", "replace"); cp.read_string(t if t.lstrip().startswith("[") else "[__top__]\n" + t)
            sec, _, key = c["path"].rpartition("."); v = cp.get(sec or "__top__", key); return v == str(c["equals"]), v
        if k == "sqlite":
            con = sqlite3.connect("file:" + os.path.join(home, f) + "?mode=ro&immutable=1", uri=True)
            rows = [list(r) for r in con.execute(c["query"]).fetchall()]; return rows == c["equals"], rows
        return False, "unknown check kind " + k
    except Exception as e:
        return False, "error: " + type(e).__name__ + ": " + str(e)[:200]

if sys.argv[1] == "--write-withheld":
    home, spec = sys.argv[2], json.load(open(sys.argv[3]))
    for w in spec:
        val = os.environ.get(w["env"])
        if not val: continue
        p = os.path.join(home, w["file"]); os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "wb").write(base64.b64decode(val)); os.chown(p, 1000, 1000)
    sys.exit(0)

home = sys.argv[1]; task = json.load(sys.stdin); out = []
for c in task.get("checks", []):
    if c.get("kind") == "screen_judge": continue
    ok, actual = one(home, c)
    r = {"check": c, "passed": bool(ok)}
    if isinstance(actual, str) and actual.startswith("error: "): r["error"] = actual[7:]
    elif actual is not None: r["actual"] = actual
    out.append(r)
print(json.dumps({"results": out, "passed": all(r["passed"] for r in out if not r["check"].get("guard")) and all(r["passed"] for r in out if r["check"].get("guard"))}))
