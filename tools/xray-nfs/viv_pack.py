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
# NFS Most Wanted 5-1-0 (PSP) car .viv: BIG4 archive -> zlib level 9 -> 4-byte little-endian size header.
# BIG4: "BIG4", total size (LE), count (BE), header size (BE); directory of offset, size (BE) and name; files on 128-byte boundaries.
import struct, zlib
ALIGN = 128
def unpack(raw):
    wrapped = raw[:3] != b'BIG'; u = zlib.decompress(raw[4:]) if wrapped else raw
    n, = struct.unpack('>I', u[8:12]); o = 16; ents = []
    for i in range(n):
        off, sz = struct.unpack('>II', u[o:o+8]); e = u.index(b'\0', o+8); ents.append([u[o+8:e].decode('latin1'), u[off:off+sz]]); o = e + 1
    return u, ents, wrapped
def pack(u_old, ents, wrapped):
    # Header area kept from the original (directory, then the "L277" tag), up to the first file.
    n, = struct.unpack('>I', u_old[8:12]); o = 16; offs = []
    for i in range(n):
        offs.append(struct.unpack('>I', u_old[o:o+4])[0]); o = u_old.index(b'\0', o + 8) + 1
    first = min(x for x in offs if x)
    # The padding after a file is kept from the original when it is the same length (EA's packer sometimes left
    # bytes such as "Buy ERTS" there); new padding is zeros.
    gaps = {}
    o = 16; prev_end = None; prev_i = None
    for i in range(n):
        off, sz = struct.unpack('>II', u_old[o:o+8]); o = u_old.index(b'\0', o + 8) + 1
        if off:
            if prev_i is not None: gaps[prev_i] = u_old[prev_end:off]
            prev_end, prev_i = off + sz, i
    out = bytearray(u_old[:first]); dirb = bytearray(); pos = first
    for i, (nm, d) in enumerate(ents):
        if not d: dirb += struct.pack('>II', 0, 0) + nm.encode('latin1') + b'\0'; continue   # empty files are stored at offset 0
        dirb += struct.pack('>II', pos, len(d)) + nm.encode('latin1') + b'\0'
        out += d; pos += len(d)
        if i < len(ents) - 1:
            pad = (-pos) % ALIGN; g = gaps.get(i, b'')
            out += g if len(g) == pad else b'\0' * pad; pos += pad
    out[16:16+len(dirb)] = dirb; out[4:8] = struct.pack('<I', len(out)); u = bytes(out)
    if not wrapped: return u
    c = zlib.compressobj(9, zlib.DEFLATED, 15, 8); return struct.pack('<I', len(u)) + c.compress(u) + c.flush()
