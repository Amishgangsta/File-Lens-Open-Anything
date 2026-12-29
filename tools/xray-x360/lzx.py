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
# LZX decompression (Microsoft; Xbox 360 XMemCompress chunks, as used in Forza zip files with method 21).
# Written for File Lens from the LZX format description: bit stream of 16-bit little-endian words read from
# the top bit; blocks (verbatim 1, aligned 2, uncompressed 3) with 24-bit sizes; canonical Huffman trees sent
# as deltas through a 20-symbol pre-tree; repeated offsets R0-R2. Window state carries across chunks.
import struct

def _slots(window_bits):
    return {15: 30, 16: 32, 17: 34, 18: 36, 19: 38, 20: 42, 21: 50}[window_bits]

EXTRA = [0, 0, 0, 0] + [min(i // 2 - 1, 17) for i in range(4, 51)]
BASE = [0]
for i in range(50): BASE.append(BASE[-1] + (1 << EXTRA[i]))

class Bits:
    def __init__(self, data, pos=0, end=None):
        self.d = data; self.p = pos; self.end = len(data) if end is None else end; self.buf = 0; self.n = 0
    def _fill(self):
        while self.n <= 16:
            if self.p + 1 < self.end: w = self.d[self.p] | (self.d[self.p + 1] << 8)
            else: w = 0
            self.p += 2; self.buf |= w << (16 - self.n); self.n += 16
    def peek(self, k):
        self._fill(); return (self.buf >> (32 - k)) & ((1 << k) - 1)
    def skip(self, k):
        self.buf = (self.buf << k) & 0xFFFFFFFF; self.n -= k
    def read(self, k):
        if k == 0: return 0
        if k > 16: hi = self.read(k - 16); return (hi << 16) | self.read(16)
        v = self.peek(k); self.skip(k); return v

class Huff:
    def __init__(self, lengths, tbits=10):
        self.L = lengths; self.tbits = tbits; maxl = max(lengths) if any(lengths) else 0
        self.maxl = maxl; code = 0; codes = {}
        for l in range(1, maxl + 1):
            for s, ln in enumerate(lengths):
                if ln == l: codes[s] = (code, l); code += 1
            code <<= 1
        self.table = [None] * (1 << tbits); self.long = {}
        for s, (c, l) in codes.items():
            if l <= tbits:
                start = c << (tbits - l)
                for i in range(1 << (tbits - l)): self.table[start + i] = (s, l)
            else: self.long[(c, l)] = s
    def decode(self, b):
        e = self.table[b.peek(self.tbits)]
        if e: b.skip(e[1]); return e[0]
        v = b.peek(16)
        for l in range(self.tbits + 1, self.maxl + 1):
            s = self.long.get((v >> (16 - l), l))
            if s is not None: b.skip(l); return s
        raise ValueError('bad Huffman code')

class LZX:
    def __init__(self, window_bits=17):
        self.wsize = 1 << window_bits; self.nslots = _slots(window_bits)
        self.main_len = [0] * (256 + self.nslots * 8); self.len_len = [0] * 249
        self.R = [1, 1, 1]; self.out = bytearray(); self.block_left = 0; self.block_type = 0
        self.first = True; self.e8 = False
    def _read_lengths(self, b, lens, a, z):
        pre = Huff([b.read(4) for _ in range(20)], 6)
        x = a
        while x < z:
            s = pre.decode(b)
            if s == 17:
                for _ in range(4 + b.read(4)):
                    lens[x] = 0; x += 1
            elif s == 18:
                for _ in range(20 + b.read(5)):
                    lens[x] = 0; x += 1
            elif s == 19:
                n = 4 + b.read(1); s2 = pre.decode(b); v = (lens[x] - s2 + 17) % 17
                for _ in range(n): lens[x] = v; x += 1
            else:
                lens[x] = (lens[x] - s + 17) % 17; x += 1
    def chunk(self, data, pos, end, out_size):
        b = Bits(data, pos, end); o = self.out; target = len(o) + out_size
        if self.first:
            self.first = False
            if b.read(1): self.e8 = True; b.read(32)
        while len(o) < target:
            if self.block_left == 0:
                self.block_type = b.read(3); self.block_left = b.read(24)
                if self.block_type == 2:
                    self.aligned = Huff([b.read(3) for _ in range(8)], 7)
                if self.block_type in (1, 2):
                    self._read_lengths(b, self.main_len, 0, 256)
                    self._read_lengths(b, self.main_len, 256, len(self.main_len))
                    self.main = Huff(self.main_len, 12)
                    self._read_lengths(b, self.len_len, 0, 249)
                    self.lenh = Huff(self.len_len, 10) if any(self.len_len) else None
                elif self.block_type == 3:
                    # align to 16 bits, then R0..R2 and raw bytes
                    if b.n == 0 or b.n % 16 == 0 and b.n < 16: pass
                    b.p -= 2 * (b.n // 16); b.buf = 0; b.n = 0
                    self.R = list(struct.unpack('<3I', data[b.p:b.p + 12])); b.p += 12
                else: raise ValueError(f'bad block type {self.block_type}')
            n = min(self.block_left, target - len(o))
            if self.block_type == 3:
                o += data[b.p:b.p + n]; b.p += n; self.block_left -= n
                if self.block_left == 0 and (self.block_len_odd if False else False): pass
                if self.block_left == 0 and (n & 1): b.p += 1
                continue
            stop = len(o) + n
            while len(o) < stop:
                s = self.main.decode(b)
                if s < 256: o.append(s); continue
                s -= 256; ml = s & 7; slot = s >> 3
                if ml == 7: ml += self.lenh.decode(b)
                ml += 2
                if slot == 0: off = self.R[0]
                elif slot == 1: off = self.R[1]; self.R[1] = self.R[0]; self.R[0] = off
                elif slot == 2: off = self.R[2]; self.R[2] = self.R[0]; self.R[0] = off
                else:
                    ex = EXTRA[slot]
                    if self.block_type == 2 and ex >= 3:
                        off = BASE[slot] - 2 + (b.read(ex - 3) << 3) + self.aligned.decode(b)
                    else: off = BASE[slot] - 2 + b.read(ex)
                    self.R = [off, self.R[0], self.R[1]]
                start = len(o) - off
                if off >= ml: o += o[start:start + ml]
                else:
                    for i in range(ml): o.append(o[start + i])
            self.block_left -= (len(o) - (stop - n))
        return target

def xmem_decompress(data, out_size, window_bits=17):
    """Xbox XMemCompress stream: chunks of [0xFF, out(2 BE), in(2 BE)] or [in(2 BE)] (out 32768)."""
    z = LZX(window_bits); p = 0
    while len(z.out) < out_size and p < len(data):
        if data[p] == 0xFF: osz = (data[p+1] << 8) | data[p+2]; csz = (data[p+3] << 8) | data[p+4]; p += 5
        else: osz = 32768; csz = (data[p] << 8) | data[p+1]; p += 2
        if csz == 0: break
        z.chunk(data, p, p + csz, min(osz, out_size - len(z.out))); p += csz
    return bytes(z.out[:out_size])
