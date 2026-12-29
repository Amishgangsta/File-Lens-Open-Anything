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
# Prototype: GameCube DOL -> GNU as source (Gekko) that rebuilds the same DOL, byte for byte.
import struct, subprocess, re, sys, os, hashlib
SP = os.path.dirname(os.path.abspath(__file__))
dol = open(sys.argv[1], 'rb').read()
off = struct.unpack('>18I', dol[0:72]); addr = struct.unpack('>18I', dol[0x48:0x90]); size = struct.unpack('>18I', dol[0x90:0xd8])
secs = [(i, off[i], addr[i], size[i]) for i in range(18) if size[i]]
texts = [s for s in secs if s[0] < 7]
def in_text(a): return any(s[2] <= a < s[2] + s[3] for s in texts)
BR = re.compile(r'^(b|bl|ba|bla|bc|bcl|bca|bcla)$')
lines_by_sec = {}; targets = set(); forced = set(sys.argv[2].split(',')) if len(sys.argv) > 2 and sys.argv[2] else set()
for (i, o, a, n) in secs:
    name = f'{"text" if i < 7 else "data"}{i if i < 7 else i - 7}'
    if i >= 7: lines_by_sec[name] = (a, [('data', a, dol[o:o + n])]); continue
    raw = os.path.join(SP, f'{name}.bin'); open(raw, 'wb').write(dol[o:o + n])
    out = subprocess.run(['powerpc-linux-gnu-objdump', '-D', '-z', '-EB', '-b', 'binary', '-m', 'powerpc:750', '-M', 'gekko,raw', f'--adjust-vma={a:#x}', raw], capture_output=True, text=True).stdout
    items = []
    for ln in out.splitlines():
        m = re.match(r'^([0-9a-f]+):\s+((?:[0-9a-f]{2} ){4})\s*(.*)$', ln)
        if not m: continue
        pc = int(m.group(1), 16); word = m.group(2).split(); ins = m.group(3).strip()
        w = int(''.join(word), 16)
        if not ins or ins.startswith('.long') or f'{pc:x}' in forced: items.append(('word', pc, w)); continue
        parts = ins.split(None, 1); mn = parts[0]; ops = parts[1] if len(parts) > 1 else ''
        if BR.match(mn.rstrip('+-')):
            tm = re.search(r'0x([0-9a-f]+)$', ops)
            if tm:
                t = int(tm.group(1), 16)
                if in_text(t): targets.add(t); ops = ops[:tm.start()] + f'L_{t:08X}'
        items.append(('ins', pc, f'{mn} {ops}'.strip(), w))
    lines_by_sec[name] = (a, items)
src = ['.include "macros.inc"' if False else '# Metroid Prime 2: Echoes - main program (default.dol), reassembled by File Lens', '']
for name, (a, items) in lines_by_sec.items():
    src.append(f'.section .{name}, "awx"')
    for it in items:
        if it[0] == 'data':
            b = it[2]
            for k in range(0, len(b), 16): src.append('\t.byte ' + ','.join(f'0x{x:02x}' for x in b[k:k + 16]))
            continue
        pc = it[1]
        if pc in targets: src.append(f'L_{pc:08X}:')
        src.append(f'\t.4byte 0x{it[2]:08x}' if it[0] == 'word' else f'\t{it[2]}\t# {it[1]:08x} {it[3]:08x}')
open(os.path.join(SP, 'main.s'), 'w').write('\n'.join(src) + '\n')
ld = ['SECTIONS {'] + [f'  .{nm} 0x{a:08x} : {{ *(.{nm}) }}' for nm, (a, _) in lines_by_sec.items()] + ['}']
open(os.path.join(SP, 'main.ld'), 'w').write('\n'.join(ld) + '\n')
print('sections', len(secs), 'instructions', sum(1 for _, (a, it) in lines_by_sec.items() for x in it if x[0] == 'ins'), 'raw words', sum(1 for _, (a, it) in lines_by_sec.items() for x in it if x[0] == 'word'), 'labels', len(targets))
