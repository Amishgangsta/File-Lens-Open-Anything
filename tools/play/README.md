# Playing games with a PS4 controller (tested on R, 2026-12-03)

Some emulators here did not see the PS4 controller (Snes9x) or were slow with it (atari800). `ps4-keys.py` reads
the controller from /dev/input and sends key presses instead (needs python3-xlib; no root).

- `ps4-keys.py <qix|snes|genesis> [emulator pid]` — stops when that program closes.
  Arrow pad / left stick = arrows. snes: ✕=z (B), ○=x (A), □=a (Y), △=s (X), L1=q, R1=w, OPTIONS=Return, SHARE=BackSpace.
  genesis: □/✕/○ = a/s/d (A/B/C), OPTIONS=Return. qix: ✕/□ = Left Ctrl, OPTIONS=F4, SHARE=F5.
  Mouse on the game picture: wheel = up/down, left click = Start, right click = B (written; not yet confirmed).
- `play-snes.sh <game.sfc>` — Snes9x (flatpak com.snes9x.Snes9x); its [Joypad 0] keys must be the keyboard keys above.
- `play-genesis.sh <game.md>` — BlastEm (flatpak com.retrodev.blastem); needs `gl off` and `sync_source video` in
  ~/.var/app/com.retrodev.blastem/config/blastem/blastem.cfg (otherwise it froze on R).
- Flatpak emulators read the drives only after `flatpak override --user --filesystem=/media/r1:ro <app id>`.
No game files are kept here.
