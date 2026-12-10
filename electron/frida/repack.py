"""File Lens: rewrite an APK with some entries replaced or added and its old signature removed.

Usage: python repack.py <spec.json>
spec: {"src": apk, "out": apk, "replace": {entry: file}, "add": {entry: file}}
Entries stored uncompressed in the original stay uncompressed; native libraries (.so) and
resources.arsc are always stored, as Android requires for apps that do not extract them.
"""
import json
import re
import sys
import zipfile

SIGNATURE = re.compile(r"^META-INF/([^/]+\.(SF|RSA|DSA|EC)|MANIFEST\.MF)$", re.I)


def main():
    spec = json.load(open(sys.argv[1], encoding="utf-8"))
    replace = spec.get("replace", {})
    add = spec.get("add", {})
    with zipfile.ZipFile(spec["src"]) as zin, zipfile.ZipFile(spec["out"], "w") as zout:
        for info in zin.infolist():
            name = info.filename
            if SIGNATURE.match(name) or name in add:
                continue
            data = open(replace[name], "rb").read() if name in replace else zin.read(name)
            stored = info.compress_type == zipfile.ZIP_STORED or (name.startswith("lib/") and name.endswith(".so")) or name == "resources.arsc"
            zi = zipfile.ZipInfo(name, info.date_time)
            zi.external_attr = info.external_attr
            zi.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
            zout.writestr(zi, data)
        for name, path in add.items():
            zi = zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_STORED if name.endswith(".so") else zipfile.ZIP_DEFLATED
            zout.writestr(zi, open(path, "rb").read())
    return 0


if __name__ == "__main__":
    sys.exit(main())
