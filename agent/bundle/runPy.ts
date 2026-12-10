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
 * The text of run.py, the small player put in every environment bundle: it plays the recorded site back on
 * 127.0.0.1 with nothing but Python 3 (no File Lens needed) and checks the bundle's files against MANIFEST.json.
 * It matches requests the way File Lens's stand-in does (exact, closest query, other origin, path template, page
 * fallback) and rewrites recorded addresses in pages, scripts, styles and JSON so everything stays local.
 */
export const RUN_PY = String.raw`#!/usr/bin/env python3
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
"""File Lens environment bundle player.

  python3 run.py            play the recorded site offline on http://127.0.0.1:8790/
  python3 run.py --port N   another port
  python3 run.py --verify   check every file against MANIFEST.json (nothing missing, nothing changed)
"""
import hashlib, json, os, re, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ORIGIN_PREFIX = "/__origin/"
DROP = {"content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive", "strict-transport-security",
        "alt-svc", "content-security-policy", "content-security-policy-report-only", "report-to", "reporting-endpoints", "nel",
        "expect-ct", "public-key-pins", "upgrade", "proxy-connection", "trailer", "access-control-allow-origin",
        "access-control-allow-credentials"}


def verify():
    man = json.load(open(os.path.join(HERE, "MANIFEST.json"), encoding="utf-8"))
    bad = 0
    for f in man["files"]:
        p = os.path.join(HERE, f["path"])
        if not os.path.isfile(p):
            print("MISSING ", f["path"]); bad += 1; continue
        h = hashlib.sha256(open(p, "rb").read()).hexdigest()
        if h != f["sha256"]:
            print("CHANGED ", f["path"]); bad += 1
    print(("OK: all %d files present and unchanged." % len(man["files"])) if not bad else ("%d of %d files missing or changed." % (bad, len(man["files"]))))
    return 0 if not bad else 1


def path_template(path):
    out = []
    for s in path.split("/"):
        if not s: out.append(s)
        elif re.fullmatch(r"\d+", s): out.append("{n}")
        elif re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", s, re.I): out.append("{uuid}")
        elif re.fullmatch(r"[0-9a-f]{12,}", s, re.I): out.append("{hex}")
        elif re.match(r"\d{4}-\d{2}-\d{2}", s): out.append("{date}")
        elif re.fullmatch(r"[^@/]+@[^@/]+\.[a-z]{2,}", s, re.I): out.append("{email}")
        elif len(s) >= 20 and re.fullmatch(r"[A-Za-z0-9_-]+", s) and re.search(r"\d", s) and re.search(r"[A-Za-z]", s): out.append("{token}")
        else: out.append(s)
    return "/".join(out)


def sort_query(q):
    return "&".join(sorted(p for p in q.lstrip("?").split("&") if p)) if q else ""


class Standin:
    def __init__(self, folder):
        self.folder = folder
        self.f = json.load(open(os.path.join(folder, "standin.json"), encoding="utf-8"))
        self.seen, self.lock = {}, threading.Lock()

    def target(self, raw):
        path, _, q = raw.partition("?")
        origin = self.f["mainOrigin"]
        if path.startswith(ORIGIN_PREFIX):
            rest = path[len(ORIGIN_PREFIX):]; key, slash, tail = rest.partition("/")
            origin = next((o for o in self.f["origins"] if o == key or re.sub(r"^[a-z]+://", "", o) == key), "https://" + key)
            path = "/" + tail if slash else "/"
        return origin, path or "/", sort_query(q)

    def find(self, method, raw):
        m = "GET" if method.upper() == "HEAD" else method.upper()
        origin, path, query = self.target(raw)
        A = self.f["answers"]

        def pick(lst, how):
            k = (how, m, origin, path, query)
            with self.lock:
                i = self.seen.get(k, 0); self.seen[k] = i + 1
            return lst[min(i, len(lst) - 1)], how
        same = [a for a in A if a["method"] == m and a["origin"] == origin and a["path"] == path]
        exact = [a for a in same if a["query"] == query]
        if exact: return pick(exact, "exact")
        if same:
            want = set(p for p in query.split("&") if p)
            score = lambda a: len([p for p in a["query"].split("&") if p in want])
            best = max(score(a) for a in same)
            return pick([a for a in same if score(a) == best], "closest query")
        other = [a for a in A if a["method"] == m and a["path"] == path]
        if other: return pick(other, "other origin")
        tpl = path_template(path)
        by_tpl = [a for a in A if a["method"] == m and a["origin"] == origin and a["template"] == tpl and a["template"] != a["path"]]
        if by_tpl: return pick(by_tpl, "path template")
        if m == "GET":
            alt = [path + "index.html" if path.endswith("/") else path + "/", re.sub(r"/index\.html?$", "/", path)]
            page = [a for a in A if a["method"] == "GET" and a["origin"] == origin and a["path"] in alt]
            if page: return pick(page, "page fallback")
        return None, "no answer"

    def base_for(self, origin, base):
        return base if origin == self.f["mainOrigin"] else base + ORIGIN_PREFIX + re.sub(r"^[a-z]+://", "", origin)

    def rewrite(self, text, base):
        ws = re.sub(r"^http", "ws", base)
        for origin in sorted(self.f["origins"], key=len, reverse=True):
            host = re.escape(re.sub(r"^[a-z]+://", "", origin))
            to, to_ws = self.base_for(origin, base), self.base_for(origin, ws)
            text = re.sub(r"https?:(\\?/)\1" + host + r"(?![\w.-])", lambda mo: to if mo.group(1) == "/" else to.replace("/", "\\/"), text)
            text = re.sub(r"wss?:(\\?/)\1" + host + r"(?![\w.-])", lambda mo: to_ws if mo.group(1) == "/" else to_ws.replace("/", "\\/"), text)
            text = re.sub(r"([\"'(=\s])//" + host + r"(?![\w.-])", lambda mo: mo.group(1) + to, text)
        return text


def is_text(mime):
    return bool(re.search(r"^text/|javascript|json|xml|svg|ecmascript|manifest|x-www-form-urlencoded", mime or "", re.I))


def serve(port):
    st = Standin(os.path.join(HERE, "standin"))
    base = "http://127.0.0.1:%d" % port
    first = next((a for a in st.f["answers"] if a["origin"] == st.f["mainOrigin"] and a["method"] == "GET" and re.search(r"html", a.get("mime") or "")), None)

    class H(BaseHTTPRequestHandler):
        def handle_one(self):
            if self.command == "OPTIONS":
                self.send_response(204); self.send_header("access-control-allow-origin", "*")
                self.send_header("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
                self.send_header("access-control-allow-headers", self.headers.get("access-control-request-headers", "*")); self.end_headers(); return
            n = int(self.headers.get("content-length") or 0)
            if n: self.rfile.read(n)
            a, how = st.find(self.command, self.path)
            if not a:
                body = json.dumps({"error": "not in the recording", "path": self.path}).encode()
                self.send_response(404); self.send_header("content-type", "application/json"); self.send_header("x-filelens-standin", "no answer")
                self.send_header("content-length", str(len(body))); self.end_headers(); self.wfile.write(body)
                print("404 no answer   %s %s" % (self.command, self.path)); return
            body = b""
            if a.get("body") and self.command != "HEAD":
                body = open(os.path.join(st.folder, a["body"]), "rb").read()
                if is_text(a.get("mime")): body = st.rewrite(body.decode("utf-8", "replace"), base).encode("utf-8")
            self.send_response(a["status"], a.get("statusText") or None)
            for k, v in a["headers"]:
                kl = k.lower()
                if kl in DROP or kl.startswith(":") or kl.startswith("access-control-") or kl == "vary": continue
                if kl == "set-cookie": v = "; ".join(p for p in re.split(r";\s*", v) if not re.match(r"(domain|secure|samesite|partitioned)\b", p, re.I))
                if kl == "location": v = st.rewrite(v, base)
                self.send_header(k, v)
            self.send_header("access-control-allow-origin", "*")
            self.send_header("x-filelens-standin", "%s; recorded answer %d" % (how, a["id"]))
            self.send_header("content-length", str(len(body))); self.end_headers()
            if self.command != "HEAD": self.wfile.write(body)
            print("%d %-14s %s %s" % (a["status"], how, self.command, self.path))
        do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = do_OPTIONS = handle_one

        def log_message(self, *a):
            pass

    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    print("Playing %s offline (%d recorded answers)." % (st.f["mainOrigin"], len(st.f["answers"])))
    print("Open %s%s   (Ctrl+C to stop)" % (base, (first or {}).get("path", "/")))
    try: srv.serve_forever()
    except KeyboardInterrupt: print("\nStopped.")


if __name__ == "__main__":
    sys.stdout.reconfigure(line_buffering=True)
    if "--verify" in sys.argv: sys.exit(verify())
    port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 8790
    serve(port)
`;
