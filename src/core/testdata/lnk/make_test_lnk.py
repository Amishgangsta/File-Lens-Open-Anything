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
"""Writes the test shortcuts used by lnk.test.ts (MS-SHLLINK, by hand; checked with LnkParse3).
  suspicious.lnk: cmd.exe running hidden, encoded PowerShell, arguments padded with spaces,
                  a PDF icon, minimized window, tracker block, and 512 bytes appended.
  plain.lnk:      notepad.exe with a document argument, ANSI strings, no LinkInfo flags beyond the path.
"""
import struct, uuid

def lnk(target, args, icon, show, unicode=True, machine=None, append=b''):
    flags = 0x2 | 0x20 | (0x40 if icon else 0) | (0x80 if unicode else 0)
    hdr = struct.pack('<I16sIIQQQIiIH10s', 0x4C, uuid.UUID('00021401-0000-0000-C000-000000000046').bytes_le, flags, 0x20,
                      0x01DB2E3F00000000, 0x01DB2E3F00000000, 0x01DB2E3F00000000, 12345, 0, show, 0, b'\0' * 10)
    # LinkInfo with a VolumeID and an ANSI local base path.
    label = b'OS\0'
    volid = struct.pack('<IIII', 16 + len(label), 3, 0x1234ABCD, 16) + label
    base = target.encode('latin1') + b'\0'
    suffix = b'\0'
    li_hdr = 28
    vol_off = li_hdr; base_off = vol_off + len(volid); suf_off = base_off + len(base)
    body = volid + base + suffix
    linkinfo = struct.pack('<IIIIIII', li_hdr + len(body), li_hdr, 1, vol_off, base_off, 0, suf_off) + body
    def s(x):
        return struct.pack('<H', len(x)) + (x.encode('utf-16le') if unicode else x.encode('latin1'))
    strings = s(args) + (s(icon) if icon else b'')
    extra = b''
    if machine:
        m = machine.encode('latin1').ljust(16, b'\0')
        droid_v = uuid.UUID('3da23e6a-5613-4d8c-8af8-654aa76e8624').bytes_le
        droid_f = uuid.UUID('99ec500a-e712-11f1-ab75-300505fd9f6b').bytes_le
        extra += struct.pack('<IIII', 0x60, 0xA0000003, 0x58, 0) + m + droid_v + droid_f + droid_v + droid_f
    return hdr + linkinfo + strings + extra + b'\0\0\0\0' + append

enc = 'SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAIABOAGUAdAAuAFcAZQBiAEMAbABpAGUAbgB0ACkA'
open('suspicious.lnk', 'wb').write(lnk('C:\\Windows\\System32\\cmd.exe', ' ' * 300 + '/c powershell -w hidden -enc ' + enc,
                                       'C:\\Users\\Public\\Documents\\invoice.pdf', 7, machine='desktop-test01', append=b'\xAA' * 512))
open('plain.lnk', 'wb').write(lnk('C:\\Windows\\notepad.exe', 'C:\\Users\\Public\\readme.txt', None, 1, unicode=False))
