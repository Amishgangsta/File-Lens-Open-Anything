#!/bin/sh
# Play a Sega Genesis game in BlastEm with the PS4 controller (via ps4-keys.py, profile genesis).
# Usage: play-genesis.sh "/path/to/game.md"
flatpak run com.retrodev.blastem "$1" &
sleep 3
EMU=$(pgrep -f "^/app/bin/blastem" | head -1)
python3 "$(dirname "$0")/ps4-keys.py" genesis "$EMU" &
wait
