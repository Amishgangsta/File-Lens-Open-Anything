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
"""
FileLens Primary icon generator — Pillow-based.
Renders the Primary concept (dark rounded tile + file doc + magnifying glass)
at 1024×1024 and scales down to all required sizes.
"""
from PIL import Image, ImageDraw
import math
import os

def hex_rgba(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

def hex_rgb(h):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))

SIZE = 1024

BG     = '#07111F'
BORDER = '#334155'
INNER  = '#111827'
DOC    = '#1F2937'
BLUE   = '#38BDF8'
WHITE  = '#F8FAFC'
FOLD   = '#0D1929'

img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# ── 1. Outer tile (fills canvas)
draw.rounded_rectangle(
    [0, 0, SIZE - 1, SIZE - 1],
    radius=200,
    fill=hex_rgba(BG),
    outline=hex_rgba(BORDER),
    width=10,
)

# ── 2. Inner panel
ip = 54
draw.rounded_rectangle(
    [ip, ip, SIZE - ip - 1, SIZE - ip - 1],
    radius=162,
    fill=hex_rgba(INNER),
)

# ── 3. File document (landscape: wide doc, dog-ear top-right)
dw, dh = 372, 292
dx = 148
dy = (SIZE - dh) // 2 - 18
ear = 58

doc_poly = [
    (dx,           dy),
    (dx + dw - ear, dy),
    (dx + dw,      dy + ear),
    (dx + dw,      dy + dh),
    (dx,           dy + dh),
]
draw.polygon(doc_poly, fill=hex_rgba(DOC), outline=hex_rgba(BLUE), width=6)

fold_poly = [
    (dx + dw - ear, dy),
    (dx + dw,       dy + ear),
    (dx + dw - ear, dy + ear),
]
draw.polygon(fold_poly, fill=hex_rgba(FOLD), outline=hex_rgba(BLUE), width=6)

# Scan lines (4 rows, inside doc body)
line_alpha = int(255 * 0.75)
for i in range(4):
    ly = dy + 60 + i * 52
    lx0 = dx + 32
    lx1 = dx + dw - ear - 8 if ly < dy + ear + 10 else dx + dw - 28
    draw.line([(lx0, ly), (lx1, ly)], fill=hex_rgba(BLUE, line_alpha), width=8)

# ── 4. Magnifying glass
lx = 654
ly_c = SIZE // 2 + 18
lr = 158
lw = 17

# Subtle glass fill
gl = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
ImageDraw.Draw(gl).ellipse(
    [lx - lr + lw, ly_c - lr + lw, lx + lr - lw, ly_c + lr - lw],
    fill=(*hex_rgb(BLUE), 22),
)
img = Image.alpha_composite(img, gl)
draw = ImageDraw.Draw(img)

# Lens ring
draw.ellipse(
    [lx - lr, ly_c - lr, lx + lr, ly_c + lr],
    outline=hex_rgba(BLUE),
    width=lw,
)

# Highlight ellipse (top-left quadrant, white 22% alpha)
hl = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
ImageDraw.Draw(hl).ellipse(
    [lx - 78, ly_c - 88, lx - 12, ly_c - 48],
    fill=(*hex_rgb(WHITE), int(255 * 0.22)),
)
img = Image.alpha_composite(img, hl)
draw = ImageDraw.Draw(img)

# Handle (45° diagonal, bottom-right of ring)
ha = math.radians(45)
hw = 27
hsx = lx + int((lr - lw // 2) * math.cos(ha))
hsy = ly_c + int((lr - lw // 2) * math.sin(ha))
hlen = 134
hex_end = hsx + int(hlen * math.cos(ha))
hey_end = hsy + int(hlen * math.sin(ha))
draw.line([(hsx, hsy), (hex_end, hey_end)], fill=hex_rgba(BLUE), width=hw)
cap = hw // 2 + 1
draw.ellipse(
    [hex_end - cap, hey_end - cap, hex_end + cap, hey_end + cap],
    fill=hex_rgba(BLUE),
)

# ── Save at all required sizes
out_dir = os.path.join(os.path.dirname(__file__), '..', 'build', 'icons')
os.makedirs(out_dir, exist_ok=True)

for s in [1024, 512, 256, 128, 64, 32, 16]:
    scaled = img.resize((s, s), Image.LANCZOS)
    path = os.path.join(out_dir, f'{s}x{s}.png')
    scaled.save(path)
    print(f'Saved {path}')

print('Icon generation complete.')
