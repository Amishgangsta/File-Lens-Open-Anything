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
# Play a Sega Genesis game in BlastEm with the PS4 controller (via ps4-keys.py, profile genesis).
# Usage: play-genesis.sh "/path/to/game.md"
flatpak run com.retrodev.blastem "$1" &
sleep 3
EMU=$(pgrep -f "^/app/bin/blastem" | head -1)
python3 "$(dirname "$0")/ps4-keys.py" genesis "$EMU" &
wait
