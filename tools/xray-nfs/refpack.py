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
import struct, sys
def refpack(src):
    """EA RefPack (QFS) decompression: 0x10FB header, 3-byte unpacked size, then copy/literal commands."""
    p = 0; flags = src[0]; assert src[1] == 0xFB
    p = 2
    if flags & 0x01: p += 3                      # compressed size present
    big = flags & 0x80
    size = int.from_bytes(src[p:p + (4 if big else 3)], 'big'); p += 4 if big else 3
    out = bytearray()
    while p < len(src):
        c0 = src[p]
        if c0 < 0x80:
            c1 = src[p + 1]; p += 2; lit = c0 & 3; out += src[p:p + lit]; p += lit
            n = ((c0 >> 2) & 7) + 3; d = ((c0 & 0x60) << 3) + c1 + 1
        elif c0 < 0xC0:
            c1, c2 = src[p + 1], src[p + 2]; p += 3; lit = c1 >> 6; out += src[p:p + lit]; p += lit
            n = (c0 & 0x3F) + 4; d = ((c1 & 0x3F) << 8) + c2 + 1
        elif c0 < 0xE0:
            c1, c2, c3 = src[p + 1], src[p + 2], src[p + 3]; p += 4; lit = c0 & 3; out += src[p:p + lit]; p += lit
            n = ((c0 & 0x0C) << 6) + c3 + 5; d = ((c0 & 0x10) << 12) + (c1 << 8) + c2 + 1
        elif c0 < 0xFC:
            lit = ((c0 & 0x1F) << 2) + 4; p += 1; out += src[p:p + lit]; p += lit; continue
        else:
            lit = c0 & 3; p += 1; out += src[p:p + lit]; p += lit; break
        for _ in range(n): out.append(out[-d])
    assert len(out) == size, (len(out), size)
    return bytes(out)
if __name__ == '__main__':
    u = open(sys.argv[1], 'rb').read()
    n, = struct.unpack('>I', u[8:12]); o = 16
    for i in range(n):
        off, sz = struct.unpack('>II', u[o:o + 8]); e = u.index(b'\0', o + 8); name = u[o + 8:e].decode('latin1'); o = e + 1
        if name in sys.argv[2:]:
            d = refpack(u[off:off + sz]); open(f'{sys.argv[1]}.{name}', 'wb').write(d)
            print(name, 'unpacked', len(d), 'starts', d[:32].hex(), d[:32])
