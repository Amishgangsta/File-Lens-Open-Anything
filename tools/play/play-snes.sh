#!/bin/sh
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
# Play a Super Nintendo game in Snes9x with the PS4 controller (via ps4-keys.py, profile snes).
# Usage: play-snes.sh "/path/to/game.sfc"
flatpak run com.snes9x.Snes9x "$1" &
sleep 3
EMU=$(pgrep -x snes9x-gtk | head -1)
python3 "$(dirname "$0")/ps4-keys.py" snes "$EMU" &
wait
