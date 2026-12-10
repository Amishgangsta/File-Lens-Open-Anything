#!/usr/bin/env python3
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
"""Translate a PlayStation 1 program (PS-X EXE, MIPS R3000) into C that runs directly on the PC.

Each MIPS instruction becomes one or a few lines of C; jumps become gotos; jumps through a register go through a
dispatch table. Memory, hardware and BIOS calls go to runtime.c. Feasibility check for Gran Turismo 2 (2026-12-04).
usage: recomp.py GAME.EXE OVERLAY_FILE|- OUTDIR
"""
import struct
import sys

R = ['zero', 'at', 'v0', 'v1', 'a0', 'a1', 'a2', 'a3', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7',
     's0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 't8', 't9', 'k0', 'k1', 'gp', 'sp', 'fp', 'ra']


def r(n):
    return f'r[{n}]'


def simm(w):
    return struct.unpack('<h', struct.pack('<H', w & 0xffff))[0]


class Recomp:
    def __init__(self, code, base, name, low, entry=None):
        """code: the bytes; base: where they sit in memory; low: (start, end) of the area overlays are unpacked into."""
        self.base, self.size, self.name, self.low = base, len(code) & ~3, name, low
        self.pc0 = entry if entry is not None else base
        self.code = code[:self.size]
        self.n = self.size // 4
        self.w = struct.unpack(f'<{self.n}I', self.code)
        self.end = self.base + self.size

    def in_low(self, a):
        return self.low[0] <= a < self.low[1]

    def word(self, a):
        return self.w[(a - self.base) // 4]

    def inside(self, a):
        return self.base <= a < self.end and a % 4 == 0

    def labels(self):
        L = {self.pc0}
        for i, w in enumerate(self.w):
            a = self.base + 4 * i
            op = w >> 26
            if op in (2, 3):
                t = ((w & 0x3ffffff) << 2) | (a & 0xf0000000)
                if self.inside(t):
                    L.add(t)
                if op == 3:
                    L.add(a + 8)
            elif op in (4, 5, 6, 7) or (op == 1):
                t = a + 4 + (simm(w) << 2)
                if self.inside(t):
                    L.add(t)
            elif op == 0 and (w & 0x3f) == 9:          # jalr
                L.add(a + 8)
            if self.inside(w):                          # code addresses stored as data (jump tables, pointers)
                L.add(w)
            if w == 0x03e00008:                         # jr ra: the routine ends; the next one may start after
                L.add(a + 8)
            if op == 15:                                # lui rt,hi then addiu/ori rt,rt,lo = a code pointer
                rt_, hi_ = (w >> 16) & 31, (w & 0xffff) << 16
                for k in range(1, 6):
                    if i + k >= self.n:
                        break
                    w2 = self.w[i + k]
                    if (w2 >> 21) & 31 == rt_ and (w2 >> 26) in (9, 13):
                        t = (hi_ + simm(w2)) & 0xffffffff if (w2 >> 26) == 9 else hi_ | (w2 & 0xffff)
                        if self.inside(t):
                            L.add(t)
                        break
        return L

    def one(self, a, w):
        """C for one non-branch instruction."""
        op, rs, rt, rd, sa, fn = w >> 26, (w >> 21) & 31, (w >> 16) & 31, (w >> 11) & 31, (w >> 6) & 31, w & 63
        imm, si = w & 0xffff, simm(w)
        S, T, D = r(rs), r(rt), r(rd)
        if op == 0:
            ops = {0: f'{D}={T}<<{sa};', 2: f'{D}={T}>>{sa};', 3: f'{D}=(u32)((s32){T}>>{sa});',
                   4: f'{D}={T}<<({S}&31);', 6: f'{D}={T}>>({S}&31);', 7: f'{D}=(u32)((s32){T}>>({S}&31));',
                   12: f'syscall_(0x{a:x});', 13: f'brk(0x{a:x});',
                   16: f'{D}=hi;', 17: f'hi={S};', 18: f'{D}=lo;', 19: f'lo={S};',
                   24: f'{{s64 m=(s64)(s32){S}*(s32){T}; lo=(u32)m; hi=(u32)(m>>32);}}',
                   25: f'{{u64 m=(u64){S}*{T}; lo=(u32)m; hi=(u32)(m>>32);}}',
                   26: f'div_s({S},{T});', 27: f'div_u({S},{T});',
                   32: f'{D}={S}+{T};', 33: f'{D}={S}+{T};', 34: f'{D}={S}-{T};', 35: f'{D}={S}-{T};',
                   36: f'{D}={S}&{T};', 37: f'{D}={S}|{T};', 38: f'{D}={S}^{T};', 39: f'{D}=~({S}|{T});',
                   42: f'{D}=(s32){S}<(s32){T};', 43: f'{D}={S}<{T};'}
            c = ops.get(fn, f'bad(0x{a:x},0x{w:08x});')
            return '' if rd == 0 and fn not in (12, 13, 17, 19, 24, 25, 26, 27) else c
        if op in (8, 9):
            return '' if rt == 0 else f'{T}={S}+(u32){si};'
        if op == 10:
            return f'{T}=(s32){S}<{si};' if rt else ''
        if op == 11:
            return f'{T}={S}<(u32){si};' if rt else ''
        if op == 12:
            return f'{T}={S}&0x{imm:x};' if rt else ''
        if op == 13:
            return f'{T}={S}|0x{imm:x};' if rt else ''
        if op == 14:
            return f'{T}={S}^0x{imm:x};' if rt else ''
        if op == 15:
            return f'{T}=0x{imm << 16:x};' if rt else ''
        ea = f'{S}+(u32){si}'
        loads = {32: f'(u32)(s32)(s8)rd8({ea})', 33: f'(u32)(s32)(s16)rd16({ea})', 35: f'rd32({ea})',
                 36: f'rd8({ea})', 37: f'rd16({ea})'}
        if op in loads:
            return f'{{u32 v={loads[op]}; if({rt}) {T}=v;}}'
        if op == 34:
            return f'if({rt}) {T}=lwl({ea},{T});'
        if op == 38:
            return f'if({rt}) {T}=lwr({ea},{T});'
        if op == 40:
            return f'wr8({ea},{T});'
        if op == 41:
            return f'wr16({ea},{T});'
        if op == 43:
            return f'wr32({ea},{T});'
        if op == 42:
            return f'swl({ea},{T});'
        if op == 46:
            return f'swr({ea},{T});'
        if op == 16:                                     # COP0
            if rs == 0:
                return f'if({rt}) {T}=cop0[{rd}];'
            if rs == 4:
                return f'cop0[{rd}]={T};'
            return ''                                    # rfe
        if op == 18:                                     # COP2 = geometry chip (GTE)
            return f'gte(0x{w:08x},r);'
        if op == 50:
            return f'gte_lwc2(0x{w:08x},{ea});'
        if op == 58:
            return f'gte_swc2(0x{w:08x},{ea});'
        return f'bad(0x{a:x},0x{w:08x});'

    def branch(self, a, w):
        """(condition C or None, target C or None, link) for a branch/jump instruction, else None."""
        op, rs, rt, fn = w >> 26, (w >> 21) & 31, (w >> 16) & 31, w & 63
        t = a + 4 + (simm(w) << 2)
        S, T = r(rs), r(rt)
        if op == 0 and fn == 8:
            return ('1', f'IND({S})', False)
        if op == 0 and fn == 9:
            return ('1', f'IND({S})', ((w >> 11) & 31))
        if op in (2, 3):
            return ('1', ((w & 0x3ffffff) << 2) | (a & 0xf0000000), 31 if op == 3 else False)
        conds = {4: f'{S}=={T}', 5: f'{S}!={T}', 6: f'(s32){S}<=0', 7: f'(s32){S}>0'}
        if op in conds:
            return (conds[op], t, False)
        if op == 1:
            c = f'(s32){S}<0' if rt & 1 == 0 else f'(s32){S}>=0'
            return (c, t, 31 if rt & 0x10 else False)
        return None

    def goto(self, t, frm):
        if isinstance(t, str):
            return f'{{pc={t[4:-1]}; goto dispatch;}}'
        if self.inside(t) and (self.in_low(frm) or not self.in_low(t)):
            return f'goto L_{t:08x};'
        return f'return 0x{t:x};'                       # another program piece decides (overlay area or BIOS)

    def emit(self, out):
        L = sorted(a for a in self.labels() if self.inside(a))
        out.write(f'#include "runtime.h"\nextern Module mod_{self.name};\nu32 run_{self.name}(u32 pc){{\n goto dispatch;\n')
        i = 0
        while i < self.n:
            a = self.base + 4 * i
            w = self.w[i]
            if a in self._L:
                out.write(f'L_{a:08x}: TICK(0x{a:x});\n')
            b = self.branch(a, w)
            if b and i + 1 < self.n:
                cond, tgt, link = b
                ds = self.one(a + 4, self.w[i + 1])
                pre = ''
                if isinstance(tgt, str):
                    pre = f'u32 jt={tgt[4:-1]};'
                    tgt = 'IND(jt)'
                out.write(f' {{{pre} int c=({cond});')
                if link is not False and link:
                    out.write(f' {r(link)}=0x{a + 8:x};')
                out.write(f' {ds} if(c) {self.goto(tgt, a)} }}\n')
                if (a + 4) in self._L:                  # something jumps straight into the delay slot
                    out.write(f' goto N_{a + 8:08x};\nL_{a + 4:08x}: TICK(0x{a + 4:x}); {ds}\nN_{a + 8:08x}:;\n')
                i += 2
                continue
            out.write(f' {self.one(a, w)}\n')
            i += 1
        out.write(' return 0x%x;\n' % self.end)
        out.write(f'dispatch:\n if(!owns(&mod_{self.name}, pc)) return pc;\n switch(pc & 0x1fffffff){{\n')
        for a in L:
            out.write(f'  case 0x{a & 0x1fffffff:x}: goto L_{a:08x};\n')
        out.write('  default: return pc;\n }\n}\n')
        sig = ','.join(f'0x{x:x}' for x in self.w[:8])
        lo = max(self.base, self.low[0])
        out.write(f'Module mod_{self.name} = {{run_{self.name}, 0x{self.base:x}, 0x{self.end:x}, {{{sig}}}}};\n')

    def run(self, out):
        self._L = set(self.labels())
        self.emit(out)


def main():
    """recomp.py GAME.EXE OVERLAY_FILE OUTDIR: translates the program and every gzip piece of the overlay file."""
    import gzip
    import os
    exe, ovl, outdir = sys.argv[1:4]
    data = open(exe, 'rb').read()
    pc0, _gp, base, size = struct.unpack_from('<IIII', data, 0x10)
    low = (base, pc0)                                     # GT2: pieces are unpacked from the load address up to the entry
    mods = [Recomp(data[0x800:0x800 + size], base, 'main', low, pc0)]
    if ovl != '-':
        o = open(ovl, 'rb').read()
        k = 0
        while 8 * k + 8 <= len(o):
            off, sz = struct.unpack_from('<II', o, 8 * k)
            if off < 8 * k + 8 or off + sz > len(o) or o[off:off + 2] != b'\x1f\x8b':
                break
            mods.append(Recomp(gzip.decompress(o[off:off + sz]), base, f'ovl{k}', low))
            k += 1
    os.makedirs(outdir, exist_ok=True)
    total = 0
    for m in mods:
        m._L = set(m.labels())
        with open(os.path.join(outdir, f'{m.name}.c'), 'w') as f:
            m.emit(f)
        total += m.n
        print(f'{m.name}: {m.n:,} instructions at {m.base:08x}-{m.end:08x}')
    with open(os.path.join(outdir, 'modules.c'), 'w') as f:
        f.write('#include "runtime.h"\n')
        f.write(''.join(f'extern Module mod_{m.name};\n' for m in mods))
        f.write('Module *modules[] = {' + ', '.join(f'&mod_{m.name}' for m in mods) + ', 0};\n')
        f.write(f'u32 ENTRY=0x{pc0:x}, LOAD=0x{base:x}, SIZE=0x{size:x}, LOW_START=0x{low[0]:x}, LOW_END=0x{low[1]:x};\n')
    print(f'translated {total:,} instructions in {len(mods)} pieces')


if __name__ == '__main__':
    main()
