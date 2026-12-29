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
# Replace one file inside an ISO9660 disc image (PSP UMD) in place: same start sector, new size written in the
# directory record (both byte orders). The new file must fit in the sectors before the next file.
import struct, sys, os, shutil
def find(iso, path):
    def rec(f, lba, size, parts):
        f.seek(lba * 2048); d = f.read(size); o = 0
        while o < len(d):
            n = d[o]
            if n == 0: o = (o // 2048 + 1) * 2048; continue
            flba, fsz = struct.unpack('<I', d[o+2:o+6])[0], struct.unpack('<I', d[o+10:o+14])[0]
            ln = d[o+32]; name = d[o+33:o+33+ln].decode('latin1').split(';')[0]
            if name.upper() == parts[0].upper():
                if len(parts) == 1: return lba * 2048 + o, flba, fsz
                return rec(f, flba, fsz, parts[1:])
            o += n
        raise FileNotFoundError(path)
    with open(iso, 'rb') as f:
        f.seek(16 * 2048 + 156); root = f.read(34)
        return rec(f, struct.unpack('<I', root[2:6])[0], struct.unpack('<I', root[10:14])[0], path.strip('/').split('/'))
def all_starts(iso):
    out = []
    def rec(f, lba, size):
        f.seek(lba * 2048); d = f.read(size); o = 0
        while o < len(d):
            n = d[o]
            if n == 0: o = (o // 2048 + 1) * 2048; continue
            flba, fsz, fl, ln = struct.unpack('<I', d[o+2:o+6])[0], struct.unpack('<I', d[o+10:o+14])[0], d[o+25], d[o+32]
            name = d[o+33:o+33+ln]
            if name not in (b'\0', b'\1'):
                out.append(flba)
                if fl & 2: rec(f, flba, fsz)
            o += n
    with open(iso, 'rb') as f:
        f.seek(16 * 2048 + 156); root = f.read(34); rec(f, struct.unpack('<I', root[2:6])[0], struct.unpack('<I', root[10:14])[0])
    return sorted(set(out))
def replace(iso, path, data):
    rec_at, lba, old = find(iso, path)
    nxt = min((s for s in all_starts(iso) if s > lba), default=os.path.getsize(iso) // 2048)
    room = (nxt - lba) * 2048
    if len(data) > room: raise ValueError(f'{path}: {len(data)} bytes does not fit in {room}')
    with open(iso, 'r+b') as f:
        f.seek(lba * 2048); f.write(data + b'\0' * (((len(data) + 2047) // 2048) * 2048 - len(data)))
        f.seek(rec_at + 10); f.write(struct.pack('<I', len(data)) + struct.pack('>I', len(data)))
    return old, len(data), room
if __name__ == '__main__':
    print(replace(sys.argv[1], sys.argv[2], open(sys.argv[3], 'rb').read()))
