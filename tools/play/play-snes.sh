#!/bin/sh
# Play a Super Nintendo game in Snes9x with the PS4 controller (via ps4-keys.py, profile snes).
# Usage: play-snes.sh "/path/to/game.sfc"
flatpak run com.snes9x.Snes9x "$1" &
sleep 3
EMU=$(pgrep -x snes9x-gtk | head -1)
python3 "$(dirname "$0")/ps4-keys.py" snes "$EMU" &
wait
