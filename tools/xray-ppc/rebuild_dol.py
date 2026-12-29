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
# Builds rebuilt.dol from main.elf's sections at the original DOL's file places; reports every differing word.
import struct, subprocess, hashlib, sys
dol = open('default.dol', 'rb').read()
off = struct.unpack('>18I', dol[0:72]); addr = struct.unpack('>18I', dol[0x48:0x90]); size = struct.unpack('>18I', dol[0x90:0xd8])
out = bytearray(dol[:0x100]) + bytearray(len(dol) - 0x100)
mism = []
for i in range(18):
    if not size[i]: continue
    name = f'.text{i}' if i < 7 else f'.data{i - 7}'
    subprocess.run(['powerpc-linux-gnu-objcopy', '-O', 'binary', '-j', name, 'main.elf', f'sec{i}.bin'], check=True)
    b = open(f'sec{i}.bin', 'rb').read()
    if len(b) != size[i]: print(name, 'size', len(b), 'expected', size[i])
    out[off[i]:off[i] + len(b)] = b
    orig = dol[off[i]:off[i] + size[i]]
    for k in range(0, min(len(b), len(orig)), 4):
        if b[k:k + 4] != orig[k:k + 4]: mism.append((name, addr[i] + k, orig[k:k + 4].hex(), b[k:k + 4].hex()))
# Bytes not in any section (padding) are copied from the original header area only; check the rest is identical.
open('rebuilt.dol', 'wb').write(out)
print('words differing:', len(mism))
for m in mism[:12]: print('  ', m)
print('original SHA-256', hashlib.sha256(dol).hexdigest()); print('rebuilt  SHA-256', hashlib.sha256(out).hexdigest())
open('mismatch.txt', 'w').write(','.join(f'{m[1]:x}' for m in mism))
