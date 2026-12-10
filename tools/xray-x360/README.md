# X-ray prototype: Xbox 360 (Forza Motorsport 3)

Worked out on Randy's disc (2026-12-03, Redump MD5 a527154d… matched):
- xdvdfs.py: Xbox / Xbox 360 disc file system (XGD1/2/3) — list and extract (3,059 files)
- lzx.py: LZX decompression (Xbox XMemCompress chunks), written for File Lens from the format description
- fzip.py: Forza car zips (method 21 = LZX), each file checked by CRC-32 (Camaro SS 69: 31/31)
- xds.py: Xbox 360 textures (.xds) to PNG — DXT1/3/5 and 32-bit, byte swap, 2D tiling undone
- carbin.py: car models (.carbin) to OBJ — parts, triangle strips, positions (unit direction x length, metres). Checked: 69 Camaro SS 4.66 m, 73 Trans Am.
- carbin_lod0.py: close-up models (*_lod0.carbin): sections before the vertex list, 2- or 4-byte indices. 69 Camaro: 20 parts, ~110k triangles (hood and a few parts not found yet).
- Race-model point (40 bytes, big-endian): 0-7 position (half x,y,z unit direction, half length); 8-11 texture u,v (half);
  12-15 zero; 16-19 normal (11:11:10 signed: x low bits); 28-31 tangent (11:11:10); 36-39 third unit direction
  (10:10:10); 20-27, 32-35 not identified yet. Part header holds the bounding box (min/max floats) before the
  vertex header; after the vertices: [1][section count]; each section: material name, settings, [3][index count][2].
- Not yet: writing models back; LZX compressor; emulator.
No game data here.
