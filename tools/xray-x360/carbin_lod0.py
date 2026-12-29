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
# Forza Motorsport 3 close-up car model (*_lod0.carbin): sections (material, index list of 2- or 4-byte indices,
# strips restarting at 0xFFFF / 0xFFFFFF) come BEFORE their part's vertex list ([2][count][stride]); positions as in carbin.py.
import struct, re, sys
import numpy as np
def parts(b):
    il = []
    for m in re.finditer(rb'\x00\x00\x00\x03(....)\x00\x00\x00([\x02\x04])', b, re.S):
        n = struct.unpack('>I', m.group(1))[0]; w = m.group(2)[0]; s = m.end(); e = s + n * w
        if n >= 3 and e <= len(b): il.append((m.start(), np.frombuffer(b[s:e], dtype='>u2' if w == 2 else '>u4').astype(np.int64), w))
    vl = []; prev_at = 0
    for m in re.finditer(rb'\x00\x00\x00\x02(\x00...)\x00\x00\x00([\x0c-\x40])', b, re.S):
        cnt = struct.unpack('>I', m.group(1))[0]; st = m.group(2)[0]; s = m.end(); e = s + cnt * st
        if cnt < 3 or st % 4 or e > len(b): continue
        raw = np.frombuffer(b[s:e], dtype='>f2').reshape(cnt, st // 2).astype(float)
        nrm = np.linalg.norm(raw[:, :3], axis=1)
        if np.isfinite(nrm).all() and np.abs(nrm - 1).max() < 0.01:
            nm = None
            for x in re.finditer(rb'\x00\x00\x00\x01\x00\x00\x00([\x03-\x40])([a-zA-Z][a-zA-Z0-9_]{2,40})', b[max(0, prev_at):m.start()]):
                if len(x.group(2)) == x.group(1)[0]: nm = x.group(2).decode()
            prev_at = m.start(); vl.append(dict(at=m.start(), count=cnt, stride=st, raw=raw, pos=raw[:, :3] * raw[:, 3:4], name=nm, tris=[]))
    prev = 0
    for v in vl:
        for at, idx, w in il:
            if prev <= at < v['at']:
                restart = 0xFFFF if w == 2 else 0xFFFFFF; strip = []
                for x in list(idx) + [restart]:
                    if x == restart:
                        for k in range(len(strip) - 2):
                            a, c, d = strip[k], strip[k+1], strip[k+2]
                            if len({a, c, d}) == 3 and max(a, c, d) < v['count']: v['tris'].append((a, d, c) if k % 2 else (a, c, d))
                        strip = []
                    else: strip.append(x)
        v['tris'] = np.array(v['tris'], dtype=int).reshape(-1, 3); prev = v['at']
    return vl
if __name__ == '__main__':
    for v in parts(open(sys.argv[1], 'rb').read()): print(v['name'], v['count'], 'points', len(v['tris']), 'triangles')
