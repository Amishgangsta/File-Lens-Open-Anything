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
"""Tests for linux_release.py. Run: python3 -m unittest discover -s scripts -p 'test_*.py' (needs zsyncmake)."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import linux_release as release

GOOD = ''.join(f'X-AppImage-{k}={v}\n' for k, v in {**release.ENTRY, 'Version': release.VERSION}.items())


class DesktopEntry(unittest.TestCase):
    def test_complete_entry(self):
        release.verify_desktop('[Desktop Entry]\nName=File Lens\n' + GOOD)

    def test_missing_wrong_or_doubled_key(self):
        for line in GOOD.splitlines(True):
            for bad in (GOOD.replace(line, ''), GOOD.replace(line, line.strip() + 'x\n'), GOOD + line):
                with self.subTest(line=line), self.assertRaises(ValueError):
                    release.verify_desktop(bad)


class UpdateFile(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        (self.folder / release.IMAGE).write_bytes(bytes(range(256)) * 128)
        release.make_zsync(self.folder)
        self.zsync = self.folder / release.ZSYNC

    def test_right_pair(self):
        release.verify_zsync(self.folder)

    def test_damaged_file_or_other_address(self):
        good = self.zsync.read_bytes()
        for bad in (good.split(b'\n\n')[0] + b'\n\n', good[:-1], good[:-1] + bytes([good[-1] ^ 1]), good.replace(b'github.com', b'example.org')):
            with self.subTest(size=len(bad)):
                self.zsync.write_bytes(bad)
                with self.assertRaises(ValueError):
                    release.verify_zsync(self.folder)

    def test_other_appimage(self):
        (self.folder / release.IMAGE).write_bytes(b'changed')
        with self.assertRaises(ValueError):
            release.verify_zsync(self.folder)

    def test_incomplete_build_gets_no_checksums(self):
        with self.assertRaises(FileNotFoundError):
            release.checksums(self.folder)


if __name__ == '__main__':
    unittest.main()
