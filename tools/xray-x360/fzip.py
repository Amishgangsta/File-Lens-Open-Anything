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
# Forza zip (method 21 = Xbox LZX) reader: list and extract, checking each file's CRC-32.
import struct, zlib, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lzx import xmem_decompress
def entries(z):
    e = z.rfind(b'PK\x05\x06'); n = struct.unpack('<H', z[e+10:e+12])[0]; o = struct.unpack('<I', z[e+16:e+20])[0]
    for _ in range(n):
        meth, crc, csize, usize, nl, xl, cl = struct.unpack('<10xH4xIIIHHH', z[o:o+34]); lho = struct.unpack('<I', z[o+42:o+46])[0]
        name = z[o+46:o+46+nl].decode('latin1'); o += 46 + nl + xl + cl
        lnl, lxl = struct.unpack('<HH', z[lho+26:lho+30]); start = lho + 30 + lnl + lxl
        yield name, meth, crc, csize, usize, start
def extract(z, name, meth, crc, csize, usize, start, window_bits=17):
    raw = z[start:start+csize]
    if meth == 0: d = raw
    elif meth == 8: d = zlib.decompress(raw, -15)
    elif meth == 21: d = xmem_decompress(raw, usize, window_bits)
    else: raise ValueError(f'method {meth}')
    return d, (zlib.crc32(d) & 0xFFFFFFFF) == crc
if __name__ == '__main__':
    z = open(sys.argv[1], 'rb').read(); out = sys.argv[2] if len(sys.argv) > 2 else None; ok = bad = 0
    for ent in entries(z):
        d, good = extract(z, *ent)
        ok += good; bad += not good
        print(('ok ' if good else 'BAD'), f'{ent[4]:10d}', ent[0])
        if out and good:
            p = os.path.join(out, ent[0]); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(d)
    print(f'{ok} files ok, {bad} failed CRC')
