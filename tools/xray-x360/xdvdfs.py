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
# Xbox / Xbox 360 disc file system (XDVDFS / GDFX) reader: list and extract files from a disc image.
# Volume descriptor at partition + 32 sectors ("MICROSOFT*XBOX*MEDIA", root sector, root size).
# Directory = binary tree of entries: left, right (u16, in 4-byte units), start sector, size (u32), attributes, name length, name.
import struct, sys, os
BASES = (0xFD90000, 0x2080000, 0x18300000, 0)   # XGD2, XGD3, XGD1, plain
def open_disc(path):
    f = open(path, 'rb')
    for base in BASES:
        f.seek(base + 32 * 2048); v = f.read(28)
        if v[:20] == b'MICROSOFT*XBOX*MEDIA':
            root, size = struct.unpack('<II', v[20:28]); return f, base, root, size
    raise ValueError('not an Xbox disc image')
def walk(f, base, sector, size, prefix=''):
    f.seek(base + sector * 2048); d = f.read(size); seen = set(); stack = [0]
    while stack:
        o = stack.pop()
        if o in seen or o + 14 > len(d): continue
        seen.add(o)
        left, right, start, fsize, attr, nl = struct.unpack('<HHIIBB', d[o:o+14])
        if left == 0xFFFF: continue
        name = d[o+14:o+14+nl].decode('latin1')
        if left: stack.append(left * 4)
        if right: stack.append(right * 4)
        if attr & 0x10:
            if fsize: yield from walk(f, base, start, fsize, prefix + name + '/')
        else: yield prefix + name, start, fsize
def main():
    f, base, root, size = open_disc(sys.argv[1])
    files = sorted(walk(f, base, root, size))
    if len(sys.argv) > 2:
        out = sys.argv[2]
        for name, start, fsize in files:
            p = os.path.join(out, name); os.makedirs(os.path.dirname(p), exist_ok=True)
            f.seek(base + start * 2048); left = fsize
            with open(p, 'wb') as w:
                while left: chunk = f.read(min(left, 8 << 20)); w.write(chunk); left -= len(chunk)
    for name, start, fsize in files: print(f'{fsize:12d}  {name}')
    print(f'{len(files)} files, {sum(x[2] for x in files)/1e9:.2f} GB')
if __name__ == '__main__': main()
