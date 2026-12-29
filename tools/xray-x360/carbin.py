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
# Forza Motorsport 3 car model (.carbin) -> parts with triangles. Big-endian.
# A part: name, then [2][vertex count][stride] and the vertices (position = 4 half floats: a unit direction x, y, z
# times a length w, in metres; checked on the 1969 Camaro SS body: 4.66 m long), then sections (material name, [3][index count][2], triangle strips with 0xFFFF restarts).
import struct, re, sys
import numpy as np
def parts(b):
    hits = []
    for m in re.finditer(rb'\x00\x00\x00\x02(\x00\x00..)\x00\x00\x00([\x0c-\x40])', b, re.S):
        cnt = struct.unpack('>I', m.group(1))[0]; st = m.group(2)[0]
        if cnt < 3 or st % 4: continue
        s = m.end(); e = s + cnt * st
        if e > len(b): continue
        raw = np.frombuffer(b[s:e], dtype='>f2').reshape(cnt, st // 2).astype(float)
        v = raw[:, :3]
        if not (np.isfinite(v).all() and np.abs(v).max() <= 1.001): continue
        nm = re.findall(rb'([a-zA-Z][a-zA-Z0-9_]{2,40})\x00*$', b[max(0, m.start()-48):m.start()])
        if not nm: continue
        hits.append(dict(name=nm[-1].decode(), at=m.start(), vstart=s, vend=e, count=cnt, stride=st, raw=raw))
    for i, h in enumerate(hits):
        stop = hits[i + 1]['at'] if i + 1 < len(hits) else len(b); tris = []
        for m in re.finditer(rb'\x00\x00\x00\x03(....)\x00\x00\x00\x02', b[h['vend']:stop], re.S):
            n = struct.unpack('>I', m.group(1))[0]; s = h['vend'] + m.end()
            idx = struct.unpack('>%dH' % n, b[s:s + n * 2]); strip = []
            for x in idx + (0xFFFF,):
                if x == 0xFFFF:
                    for k in range(len(strip) - 2):
                        a, c, d = strip[k], strip[k+1], strip[k+2]
                        if a != c and c != d and a != d and max(a, c, d) < h['count']: tris.append((a, d, c) if k % 2 else (a, c, d))
                    strip = []
                else: strip.append(x)
        h['tris'] = np.array(tris, dtype=int).reshape(-1, 3); h['pos'] = h['raw'][:, :3] * h['raw'][:, 3:4]
    return hits
def to_obj(hits, path):
    lines = ['# exported by File Lens X-ray (metres, Y up)']; base = 1
    for h in hits:
        lines.append(f"o {h['name']}"); lines += [f'v {x:.5f} {y:.5f} {z:.5f}' for x, y, z in h['pos']]
        lines += [f'f {a+base} {b+base} {c+base}' for a, b, c in h['tris']]; base += h['count']
    open(path, 'w').write('\n'.join(lines) + '\n')
if __name__ == '__main__':
    hits = parts(open(sys.argv[1], 'rb').read())
    for h in hits: print(h['name'], h['count'], 'points', len(h['tris']), 'triangles')
    if len(sys.argv) > 2: to_obj(hits, sys.argv[2])
