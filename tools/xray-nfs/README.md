# X-ray prototype: Need for Speed Most Wanted 5-1-0 (PSP)

Formats worked out on Randy's disc (2026-12-03):
- cars/*.viv: 4-byte size + zlib (or plain), then a BIG4 archive
- each file inside: EA RefPack compression (10 FB)
- *.msh: SHPM texture pack; images 0x5D (8-bit) / 0x5C (4-bit), PSP swizzled (16 bytes x 8 rows); palettes 0x3B (32-bit RGBA) / 0x3A (16-bit 4-4-4-4)
- *.o: ELF (MIPS) EAGL models; mesh blocks = count, 12 zero bytes, count x 16-byte vertices (texture 4 bytes, normal int16 x3, position int16 x3), triangle strips; 1/8192 m per unit

Being moved into File Lens. No game data here.
