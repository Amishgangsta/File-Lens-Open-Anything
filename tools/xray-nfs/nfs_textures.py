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
# All NFS Most Wanted 5-1-0 (PSP) car textures to PNG: .viv (size + zlib) -> BIG4 -> RefPack -> SHPM (8-bit, swizzled, 256-colour palette).
import struct, zlib, sys, os
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__)); from refpack import refpack
src, dst = sys.argv[1], sys.argv[2]
def big(u):
    n, = struct.unpack('>I', u[8:12]); o = 16; out = []
    for i in range(n):
        off, sz = struct.unpack('>II', u[o:o + 8]); e = u.index(b'\0', o + 8); out.append((u[o + 8:e].decode('latin1'), u[off:off + sz])); o = e + 1
    return out
def shpm(b):
    count, = struct.unpack('<I', b[8:12]); ents = [(b[16 + i*8:20 + i*8].decode('latin1'), struct.unpack('<I', b[20 + i*8:24 + i*8])[0]) for i in range(count)]
    for name, off in ents:
        t = b[off]; nxt = int.from_bytes(b[off+1:off+4], 'little'); w, h = struct.unpack('<HH', b[off+4:off+8])
        if t not in (0x5c, 0x5d) or not nxt: yield name, None, f'type 0x{t:02x} not decoded yet'; continue
        p = off + nxt; pt = b[p]; pn = int.from_bytes(b[p+1:p+4], 'little'); pw, ph = struct.unpack('<HH', b[p+4:p+8])
        bpc = 4 if pt == 0x3b else 2
        ncol = (pn - 16) // bpc if pn > 16 else pw * ph
        pal = b[p+16:p+16+ncol*bpc]
        bpp = 8 if nxt - 16 >= w * h else 4
        nbytes = w * h * bpp // 8; data = b[off+16:off+16+nbytes]
        # PSP swizzle: blocks 16 bytes wide and 8 rows high (32 pixels wide at 4 bits per pixel).
        bwb = 16; rowb = w * bpp // 8; lin = bytearray(nbytes); i = 0
        for by in range(h // 8):
            for bx in range(rowb // bwb):
                for r in range(8):
                    o2 = (by*8 + r) * rowb + bx*bwb; lin[o2:o2+bwb] = data[i:i+bwb]; i += bwb
        px = list(lin) if bpp == 8 else [v for byte in lin for v in (byte & 15, byte >> 4)]
        if bpc == 4: cols = [(pal[k*4], pal[k*4+1], pal[k*4+2], pal[k*4+3]) for k in range(len(pal) // 4)]
        else:
            cols = []
            for k in range(len(pal) // 2):
                v = pal[k*2] | (pal[k*2+1] << 8)   # PSP 16-bit colour, 4-4-4-4: red, green, blue, alpha (checked on the large SUV)
                cols.append(((v & 15) * 17, ((v >> 4) & 15) * 17, ((v >> 8) & 15) * 17, ((v >> 12) & 15) * 17))
        cols += [(0, 0, 0, 0)] * (256 - len(cols))
        im = Image.new('RGBA', (w, h)); im.putdata([cols[v] for v in px]); yield name, im, f'{w}x{h} {bpp}-bit'
total = 0; skipped = []
for f in sorted(os.listdir(src)):
    if not f.endswith('.viv'): continue
    raw = open(os.path.join(src, f), 'rb').read(); u = raw if raw[:3] == b'BIG' else zlib.decompress(raw[4:])
    car = f[:-4]; os.makedirs(os.path.join(dst, car), exist_ok=True)
    for name, data in big(u):
        if name.lower().endswith('.msh'):
            for tname, im, info in shpm(refpack(data)):
                if im: im.save(os.path.join(dst, car, f'{name[:-4]}-{tname}.png')); total += 1
                else: skipped.append(f'{car}/{name}/{tname}: {info}')
print('textures saved:', total, '| not decoded:', len(skipped)); print('\n'.join(skipped[:5]))
