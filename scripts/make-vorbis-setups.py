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
"""Builds src/core/vorbisSetups.ts: the Vorbis setup headers libvorbis makes for each channel count, sample rate
and quality, keyed by CRC-32. FMOD sound banks (FSB5, used by Unity) leave the setup header out of each sound and keep
only its CRC-32; with this table File Lens can turn those sounds back into normal .ogg files.

Needs libvorbis and libvorbisenc (shared libraries) on the machine that runs it. Output is data made by libvorbis
(BSD licence, see docs/THIRD-PARTY.md).
"""
import base64, ctypes as C, gzip, struct, sys, zlib
from pathlib import Path

venc = C.CDLL('libvorbisenc.so.2')
v = C.CDLL('libvorbis.so.0')


class Packet(C.Structure):
    _fields_ = [('packet', C.c_void_p), ('bytes', C.c_long), ('bos', C.c_long), ('eos', C.c_long), ('gp', C.c_int64), ('no', C.c_int64)]


def headers(channels, rate, quality):
    vi, vc, vd = C.create_string_buffer(4096), C.create_string_buffer(4096), C.create_string_buffer(65536)
    v.vorbis_info_init(vi)
    if venc.vorbis_encode_init_vbr(vi, C.c_long(channels), C.c_long(rate), C.c_float(quality)) != 0:
        v.vorbis_info_clear(vi)
        return None
    v.vorbis_comment_init(vc)
    v.vorbis_analysis_init(vd, vi)
    a, b, c = Packet(), Packet(), Packet()
    v.vorbis_analysis_headerout(vd, vc, C.byref(a), C.byref(b), C.byref(c))
    out = C.string_at(a.packet, a.bytes), C.string_at(c.packet, c.bytes)
    v.vorbis_dsp_clear(vd); v.vorbis_comment_clear(vc); v.vorbis_info_clear(vi)
    return out


def main():
    seen = {}
    for ch in range(1, 9):
        for rate in (8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000):
            for qi in range(-10, 101):
                h = headers(ch, rate, qi / 100)
                if h:
                    seen.setdefault(zlib.crc32(h[1]) & 0xffffffff, h)
    blob = b''.join(struct.pack('<IHI', crc, len(i), len(s)) + i + s for crc, (i, s) in sorted(seen.items()))
    b64 = base64.b64encode(gzip.compress(blob, 9, mtime=0)).decode()
    header = Path(__file__).with_name('make-vorbis-setups.py').read_text().split('"""')[0]
    ts_header = '\n'.join('//' + l[1:] if l.startswith('#') and not l.startswith('#!') else l for l in header.splitlines() if not l.startswith('#!'))
    lines = [b64[i:i + 120] for i in range(0, len(b64), 120)]
    out = Path(__file__).resolve().parents[1] / 'src/core/vorbisSetups.ts'
    out.write_text(ts_header.strip() + '\n/** Made by scripts/make-vorbis-setups.py from libvorbis (BSD licence; docs/THIRD-PARTY.md). '
                   f'{len(seen)} setup headers: gzip of [crc u32, id length u16, setup length u32, id header, setup header]... */\n'
                   'export const VORBIS_SETUPS_GZ_B64 = [\n' + ''.join(f"  '{l}',\n" for l in lines) + "].join('');\n")
    print(len(seen), 'headers,', len(b64), 'base64 chars ->', out)


if __name__ == '__main__':
    sys.exit(main())
