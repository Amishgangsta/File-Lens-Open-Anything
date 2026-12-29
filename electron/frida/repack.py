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
"""File Lens: rewrite an APK with some entries replaced or added and its old signature removed.

Usage: python repack.py <spec.json>
spec: {"src": apk, "out": apk, "replace": {entry: file}, "add": {entry: file}}
Entries stored uncompressed in the original stay uncompressed; native libraries (.so) and
resources.arsc are always stored, as Android requires for apps that do not extract them.
"""
import json
import re
import shutil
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
            stored = info.compress_type == zipfile.ZIP_STORED or (name.startswith("lib/") and name.endswith(".so")) or name == "resources.arsc"
            zi = zipfile.ZipInfo(name, info.date_time)
            zi.external_attr = info.external_attr
            zi.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
            if name in replace:
                zout.writestr(zi, open(replace[name], "rb").read())
            elif info.is_dir():
                zout.writestr(zi, b"")
            else:
                # A piece at a time, never the whole entry: a small entry can be made to unpack to all the memory there is. No more than the
                # size the archive states comes out, and an entry that holds something else fails its checksum.
                zi.file_size = info.file_size
                with zin.open(info) as src, zout.open(zi, "w") as dst:
                    shutil.copyfileobj(src, dst, 1 << 20)
        for name, path in add.items():
            zi = zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_STORED if name.endswith(".so") else zipfile.ZIP_DEFLATED
            zout.writestr(zi, open(path, "rb").read())
    return 0


if __name__ == "__main__":
    sys.exit(main())
