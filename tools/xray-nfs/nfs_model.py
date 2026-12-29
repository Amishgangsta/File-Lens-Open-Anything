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
# NFS Most Wanted 5-1-0 (PSP) car model -> OBJ: every EAGL part (.o, ELF) in the car's .viv, triangle strips -> triangles.
import struct, zlib, sys, os, re
sys.path.insert(0, os.path.dirname(__file__)); from refpack import refpack
SCALE = 1 / 8192          # 2005 Mustang GT body: 39,322 units long = 4.8 m
def parts(viv):
    raw = open(viv, 'rb').read(); u = raw if raw[:3] == b'BIG' else zlib.decompress(raw[4:])
    n, = struct.unpack('>I', u[8:12]); o = 16
    for i in range(n):
        off, sz = struct.unpack('>II', u[o:o+8]); e = u.index(b'\0', o+8); name = u[o+8:e].decode('latin1'); o = e + 1
        if name.endswith('.o'): yield name, refpack(u[off:off+sz])
def model_name(elf):
    m = re.search(rb'__Model:::([A-Z0-9_]+)', elf); return m.group(1).decode() if m else None
def meshes(elf):
    shoff, = struct.unpack('<I', elf[0x20:0x24]); shnum, = struct.unpack('<H', elf[0x30:0x32])
    sec = [struct.unpack('<10I', elf[shoff + i*40:shoff + i*40 + 40]) for i in range(shnum)]
    data = next(elf[s[4]:s[4] + s[5]] for s in sec if s[1] == 1)       # the PROGBITS (.data) section
    o = 0
    while o + 16 <= len(data):
        n = struct.unpack('<I', data[o:o+4])[0]
        if 3 <= n <= 4000 and data[o+4:o+16] == b'\0' * 12 and o + 16 + n*16 + 4 <= len(data) and struct.unpack('<I', data[o+16+n*16:o+20+n*16])[0] >> 24 == 0x50:
            yield [(struct.unpack('<hhh', data[o+16+k*16+10:o+16+k*16+16]), struct.unpack('<hhh', data[o+16+k*16+4:o+16+k*16+10])) for k in range(n)]
            o += 16 + n*16
        else: o += 16
viv, out = sys.argv[1], sys.argv[2]
lines = [f'# {os.path.basename(viv)} — exported by File Lens X-ray (positions in metres; Z up)']; vi = 1; nparts = ntris = 0; skip_splay = '--all' not in sys.argv
for name, elf in parts(viv):
    if skip_splay and name.endswith('_splay.o'): continue          # *_splay: the same part in a second form; one form is exported
    mn = model_name(elf) or name; nparts += 1
    lines.append(f'o {mn}')
    for strip in meshes(elf):
        for (x, y, z), (nx, ny, nz) in strip:
            lines.append(f'v {x*SCALE:.5f} {y*SCALE:.5f} {z*SCALE:.5f}'); lines.append(f'vn {nx/32767:.4f} {ny/32767:.4f} {nz/32767:.4f}')
        for k in range(len(strip) - 2):
            a, b, c = vi + k, vi + k + 1, vi + k + 2
            if len({strip[k][0], strip[k+1][0], strip[k+2][0]}) < 3: continue
            if k % 2: a, b = b, a
            lines.append(f'f {a}//{a} {b}//{b} {c}//{c}'); ntris += 1
        vi += len(strip)
open(out, 'w').write('\n'.join(lines) + '\n')
print(f'{os.path.basename(viv)}: {nparts} parts, {vi-1} vertices, {ntris} triangles -> {out}')
