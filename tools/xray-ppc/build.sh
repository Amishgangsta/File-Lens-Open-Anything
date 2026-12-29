#!/bin/bash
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
# Assemble main.s; lines the assembler rejects become their original word; then link at the original addresses.
set -e
cd "$(dirname "$0")"
for round in 1 2 3; do
  if powerpc-linux-gnu-as -mgekko -mregnames -o main.o main.s 2> as.err; then break; fi
  python3 - <<'PY'
import re
err = open('as.err').read(); bad = {int(m) for m in re.findall(r'main\.s:(\d+): Error', err)}
lines = open('main.s').read().split('\n')
for n in bad:
    m = re.search(r'# ([0-9a-f]{8}) ([0-9a-f]{8})$', lines[n - 1])
    if m: lines[n - 1] = f'\t.4byte 0x{m.group(2)}\t# {m.group(1)} kept as data: the assembler does not accept the disassembler\'s form'
open('main.s', 'w').write('\n'.join(lines))
print('kept as data:', len(bad))
PY
done
powerpc-linux-gnu-ld -T main.ld -o main.elf main.o
