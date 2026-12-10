<!--
============================================================
ORIGINAL SOFTWARE

Creator: Randy Vickers
Software Architect: Randy Vickers
Copyright (c) 2026 Randy Vickers

License: MIT
File Lens is distributed under the MIT License, permitting use,
modification, redistribution, and commercial application, subject to
preservation of the original copyright and license notices; attribution
to File Lens by Randy Vickers is encouraged.
See the LICENSE file.
============================================================
-->
# Gran Turismo 2 without an emulator: feasibility check (2026-12-04, R1, about 1 hour 10 minutes)

`recomp.py` translates a PlayStation 1 program (MIPS R3000) into C. `runtime.c` gives it memory, a 60 Hz
screen-refresh interrupt, a stand-in BIOS, and logs every hardware access. The game itself and the translated C
are never committed (they are the game's code). To reproduce:

    python3 recomp.py SCUS_944.55 gt2.c && gcc -O2 -w -o gt2-native gt2.c runtime.c hw.c -I.
    ./gt2-native SCUS_944.55 3000000000 "Gran Turismo 2 ... .bin" frames     # frames/ gets a picture every second

## Toward the title screen (2026-12-04, later)

- GT2.OVL holds six gzip-packed program pieces that GT2 unpacks over the start of its own program
  (0x80010000) when needed. `recomp.py GAME.EXE GT2.OVL outdir` now translates the main program and all six
  pieces (440,154 instructions); the runtime recognises which piece is unpacked and runs its translation.
- Added: the BIOS string/memory routines, BIOS interrupt chains (the game's controller reader), a scripted
  controller (`PAD="frame:buttons,..."`), the video decoder (MDEC: movie pictures) and correct CD sector pacing.
- Where it is: after the notice, GT2 starts its intro movie from STREAM.DAT and the video decoder decodes the
  first movie picture, but the movie stream then seeks to a wrong place (00:00:00) and stops. Next: find why
  the stream restarts (CD streaming details), or make START skip the movie, then the title screen.
  The 3D-math chip (GTE) is still a stand-in.

    python3 recomp.py SCUS_944.55 GT2.OVL tr && (cd tr && for f in *.c; do gcc -O1 -w -c $f -I.. & done; wait)
    gcc -O2 -w -o gt2-native tr/*.o runtime.c hw.c -I. -lm

## First picture (2026-12-04, same day)

`hw.c` adds PC stand-ins for the graphics chip (draws into the 1024x512 picture memory: triangles, squares,
lines, textures, see-through), DMA transfers, the CD drive (reads the raw .bin disc image), timers, interrupts,
sound-chip registers and the controller port. With them GT2 finds its CD, loads its files from the disc and draws its
first screen, the "Cars included in this game..." notice over a night-city picture, 640x480. Everything was drawn
by the PC; no emulator. It stays on that screen: the next step is the GT2.OVL program pieces, the 3D-math chip and
the controller.

## Result (first check)

- All 156,672 instructions of GT2's main program were translated to C and compiled. It runs on the PC processor
  with no emulator: 3 billion instructions in 38 s, about 2.5 times the PlayStation's speed, unoptimized.
- It boots: it clears memory, sets up interrupts and timers, and its interrupt handler runs 60 times a second.
  The game's own debug messages print ("CD_cw:(CdlReset)...", "CdInit: Init failed"). It sets up the sound chip
  and sends its first commands to the graphics chip.
- It stops waiting for a "transfer finished" signal from hardware the runtime does not have yet (graphics/sound
  DMA). From here on, it's the real work:

| Still to build | What it is |
|---|---|
| Graphics chip -> PC graphics card | Draw GT2's triangle lists with OpenGL/Vulkan at any resolution. This is where the remaster happens. |
| Geometry chip (2,618 instructions use it) | 3D math in exact PC numbers, which removes the wobble |
| CD drive | read GT2.VOL / MUSIC.DAT / STREAM.DAT directly from files |
| Sound chip | the PlayStation's sound mixer (ADPCM voices, reverb) |
| GT2.OVL | the program pieces loaded during play, translated the same way |
| DMA + interrupts | "transfer finished" signals and timing |
