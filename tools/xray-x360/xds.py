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
# Xbox 360 texture (.xds: 52-byte D3D texture header + GPU data) -> PNG.
# Header fetch constant: dword1 low 6 bits = format (0x12 DXT1, 0x13 DXT3, 0x14 DXT5, 0x06 A8R8G8B8), bits 6-7 = byte
# swap (1 = 16-bit); dword2 = width-1 (13 bits), height-1 (13 bits); dword0 top bit = tiled. Tiled data is put back in
# row order with the Xbox 360 2D tiling address formula; the top image only.
import struct, sys, io
from PIL import Image
FORMATS = {0x12: (b'DXT1', 8), 0x13: (b'DXT3', 16), 0x14: (b'DXT5', 16), 0x06: (None, 4)}
def tiled(x, y, w, log_bpp):
    aw = (w + 31) & ~31
    macro = ((x >> 5) + (y >> 5) * (aw >> 5)) << (log_bpp + 7)
    micro = ((x & 7) + ((y & 0xE) << 2)) << log_bpp
    off = macro + ((micro & ~0xF) << 1) + (micro & 0xF) + ((y & 1) << 4)
    return (((off & ~0x1FF) << 3) + ((y & 16) << 7) + ((off & 0x1C0) << 2) + (((((y & 8) >> 2) + (x >> 3)) & 3) << 6) + (off & 0x3F)) >> log_bpp
def to_image(b):
    d0, d1, d2 = struct.unpack('>III', b[0x1C:0x28])
    fmt = d1 & 0x3F; swap = (d1 >> 6) & 3; w = (d2 & 0x1FFF) + 1; h = ((d2 >> 13) & 0x1FFF) + 1; is_tiled = bool(d0 >> 31)
    if fmt not in FORMATS: raise ValueError(f'texture format 0x{fmt:02x} not decoded yet')
    four, bsize = FORMATS[fmt]; blk = 4 if four else 1
    bw, bh = max(1, (w + blk - 1) // blk), max(1, (h + blk - 1) // blk); log_bpp = bsize.bit_length() - 1
    data = b[52:]
    if swap == 1: data = b''.join([data[i+1:i+2] + data[i:i+1] for i in range(0, len(data) - 1, 2)]) if False else bytes(x for i in range(0, len(data) - 1, 2) for x in (data[i+1], data[i]))
    elif swap == 2: data = bytes(x for i in range(0, len(data) - 3, 4) for x in (data[i+3], data[i+2], data[i+1], data[i]))
    out = bytearray(bw * bh * bsize); aw = (bw + 31) & ~31
    for y in range(bh):
        for x in range(bw):
            s = (tiled(x, y, bw, log_bpp) if is_tiled else y * bw + x) * bsize
            out[(y * bw + x) * bsize:(y * bw + x + 1) * bsize] = data[s:s + bsize]
    if not four:
        return Image.frombytes('RGBA', (w, h), bytes(out), 'raw', 'BGRA')
    pf = struct.pack('<II4s5I', 32, 4, four, 0, 0, 0, 0, 0)
    hdr = b'DDS ' + struct.pack('<7I', 124, 0x81007, h, w, len(out), 0, 1) + b'\0' * 44 + pf + struct.pack('<5I', 0x1000, 0, 0, 0, 0)
    assert len(hdr) == 128
    return Image.open(io.BytesIO(hdr + bytes(out))).convert('RGBA')
if __name__ == '__main__':
    for p in sys.argv[1:]:
        try: im = to_image(open(p, 'rb').read()); im.save(p[:-4] + '.png'); print('ok', im.size, p)
        except Exception as e: print('skip', p, e)
