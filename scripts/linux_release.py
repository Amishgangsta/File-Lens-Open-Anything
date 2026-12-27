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
"""Build and check the Linux packages: AppImage, its .zsync update file, the Debian package and their checksums.

  python3 scripts/linux_release.py build     package the built app (run `npm run electron:build` first)
  python3 scripts/linux_release.py verify    check the finished files in release/linux-<version> again

The version, download address and AppImage metadata all come from package.json. Nothing is uploaded.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zlib

ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / 'package.json').read_text())['version']
HOME = 'https://github.com/Amishgangsta/File-Lens-Open-Anything'
BASE = f'{HOME}/releases/download/v{VERSION}'
RELEASE = ROOT / 'release'
UPDATE = 'gh-releases-zsync|Amishgangsta|File-Lens-Open-Anything|latest|FileLens-*-x86_64.AppImage.zsync'
IMAGE = f'FileLens-{VERSION}-x86_64.AppImage'
ZSYNC = IMAGE + '.zsync'
DEB = f'filelens_{VERSION}_amd64.deb'
FILES = (IMAGE, ZSYNC, DEB)
# electron-builder writes X-AppImage-Version itself, from the same package.json.
ENTRY = {'Homepage': HOME, 'Name': 'File Lens', 'Arch': 'x86_64', 'UpdateURL': HOME}
TOOLS = ('readelf', 'zsyncmake', 'node', 'unsquashfs', 'dpkg-deb')


def run(*command, **options):
    subprocess.run([str(c) for c in command], check=True, **options)


def output(*command):
    return subprocess.check_output([str(c) for c in command], text=True)


def update_information(image):
    return output(image, '--appimage-updateinformation').strip()


def embed(image):
    """Write the update address into the room the AppImage runtime keeps for it, then renew Electron's block map."""
    match = re.search(r'\.upd_info\s+PROGBITS\s+\w+\s+([\da-fA-F]+)\s+([\da-fA-F]+)', output('readelf', '-SW', image))
    if not match:
        raise ValueError('The AppImage runtime has no .upd_info section')
    offset, size = (int(field, 16) for field in match.groups())
    if not 0 < offset < 1024 * 1024 or not len(UPDATE) < size <= 4096:
        raise ValueError('Unexpected AppImage update section')
    with image.open('r+b') as stream:
        stream.seek(-4, os.SEEK_END)
        length = int.from_bytes(stream.read(4), 'big')
        start = stream.seek(-4 - length, os.SEEK_END)
        blockmap = json.loads(zlib.decompress(stream.read(length), -15))
        if len(blockmap['files']) != 1 or sum(blockmap['files'][0]['sizes']) != start:
            raise ValueError('Unexpected Electron block map')
        stream.seek(offset)
        if offset + size >= start or stream.read(size) != bytes(size):
            raise ValueError('There is update information in the AppImage already')
        stream.seek(offset)
        stream.write(UPDATE.encode().ljust(size, b'\0'))
        stream.truncate(start)
    run('node', '-e', "require('app-builder-lib/out/targets/differentialUpdateInfoBuilder')"
        '.appendBlockmap(process.argv[1]).catch((e) => { console.error(e); process.exit(1); })', image, cwd=ROOT)
    if update_information(image) != UPDATE:
        raise ValueError('The update information cannot be read back')


def make_zsync(folder, name=ZSYNC):
    run('zsyncmake', '-u', f'{BASE}/{IMAGE}', '-o', name, IMAGE, cwd=folder)


def verify_zsync(folder):
    """The .zsync file must describe exactly this AppImage: every block, and the right download address."""
    def parts(path):
        header, separator, blocks = path.read_bytes().partition(b'\n\n')
        if not separator or not blocks:
            raise ValueError('The .zsync file has no block data')
        return [line for line in header.splitlines() if not line.startswith(b'MTime: ')], blocks

    with tempfile.TemporaryDirectory() as temp:
        fresh = Path(temp) / ZSYNC
        make_zsync(folder, fresh)
        if parts(fresh) != parts(folder / ZSYNC):
            raise ValueError('The .zsync file does not belong to this AppImage')


def verify_desktop(text):
    """Each X-AppImage key once, with the right value."""
    for key, value in {**ENTRY, 'Version': VERSION}.items():
        prefix = f'X-AppImage-{key}='
        if [line for line in text.splitlines() if line.startswith(prefix)] != [prefix + value]:
            raise ValueError(f'Missing or wrong AppImage metadata: {key}')


def checksums(folder):
    """Check the three packages and return the text of SHA256SUMS.txt."""
    for name in FILES:
        if not (folder / name).is_file():
            raise FileNotFoundError(name)
    verify_zsync(folder)
    image, deb = folder / IMAGE, folder / DEB
    if update_information(image) != UPDATE:
        raise ValueError('Wrong update address in the AppImage')
    offset = output(image, '--appimage-offset').strip()
    verify_desktop(output('unsquashfs', '-o', offset, '-cat', image, 'filelens.desktop'))
    for field, expected in (('Package', 'filelens'), ('Architecture', 'amd64'), ('Version', VERSION)):
        if output('dpkg-deb', '-f', deb, field).strip() != expected:
            raise ValueError(f'Wrong {field} in the Debian package')
    lines = []
    for name in sorted(FILES):
        with (folder / name).open('rb') as stream:
            lines.append(f"{hashlib.file_digest(stream, 'sha256').hexdigest()}  {name}\n")
    return ''.join(lines)


def build(target):
    if target.exists():
        raise SystemExit(f'Move the earlier build out of {target} first')
    missing = [tool for tool in TOOLS if not shutil.which(tool)]
    if missing:
        raise SystemExit(f"Missing build tools: {', '.join(missing)}")
    RELEASE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=RELEASE) as temp:
        made, checked = Path(temp) / 'made', Path(temp) / 'checked'
        run(ROOT / 'node_modules/.bin/electron-builder', '--linux', '--x64', '--publish', 'never',
            f'-c.directories.output={made}', f'-c.appImage.artifactName={IMAGE}', f'-c.deb.artifactName={DEB}',
            *(f'-c.appImage.desktop.entry.X-AppImage-{key}={value}' for key, value in ENTRY.items()), cwd=ROOT)
        embed(made / IMAGE)
        make_zsync(made)
        checked.mkdir()
        for name in FILES:
            shutil.move(made / name, checked / name)
        (checked / 'SHA256SUMS.txt').write_text(checksums(checked))
        checked.rename(target)
    print(f'Built and checked: {target}')


def verify(target):
    if not target.is_dir():
        raise SystemExit(f'Nothing to check in {target}')
    if {p.name for p in target.iterdir()} != {*FILES, 'SHA256SUMS.txt'}:
        raise SystemExit(f'Unexpected files in {target}')
    if (target / 'SHA256SUMS.txt').read_text() != checksums(target):
        raise SystemExit('SHA256SUMS.txt does not match the files')
    print('AppImage metadata, update file, Debian package and checksums are right')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['build', 'verify'])
    {'build': build, 'verify': verify}[parser.parse_args().command](RELEASE / f'linux-{VERSION}')
