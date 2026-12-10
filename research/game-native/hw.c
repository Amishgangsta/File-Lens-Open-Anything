/*
 * ============================================================
 * ORIGINAL SOFTWARE
 *
 * Creator: Randy Vickers
 * Software Architect: Randy Vickers
 * Copyright (c) 2026 Randy Vickers
 *
 * License: MIT
 * File Lens is distributed under the MIT License, permitting use,
 * modification, redistribution, and commercial application, subject to
 * preservation of the original copyright and license notices; attribution
 * to File Lens by Randy Vickers is encouraged.
 * See the LICENSE file.
 * ============================================================
 */
/* PC stand-ins for the PlayStation chips the translated game talks to: interrupts, DMA, graphics chip (drawn into
 * a 1024x512 picture memory by the PC), CD drive (reads the disc image), timers, sound-chip registers, controller. */
#include "runtime.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

u8 *hw_ram(u32 a);                               /* runtime.c: RAM pointer or 0 */
void hw_frame(u16 *vram, int x, int y, int w, int h, int rgb24);   /* runtime.c: show a finished frame */
extern int ie;                                   /* interrupts allowed (Enter/ExitCriticalSection) */

/* ------------------------------------------------------------------ interrupts and timing */
u32 istat, imask;
#define FRAME 564480ull                          /* 33.8688 MHz / 60 */
static u64 t_vblank = FRAME, t_cd = ~0ull, t_timer[3] = {~0ull, ~0ull, ~0ull};
u64 vblanks, cd_sectors, md_cmds;
void hw_raise(int bit) { istat |= 1u << bit; if (next_irq > ticks + 1) next_irq = ticks + 1; }
static void reschedule(void) {
    u64 n = t_vblank;
    if (t_cd < n) n = t_cd;
    for (int i = 0; i < 3; i++) if (t_timer[i] < n) n = t_timer[i];
    if ((istat & imask) && ie && n > ticks + 64) n = ticks + 64;
    next_irq = n;
}

/* ------------------------------------------------------------------ graphics chip (GPU) */
static u16 vram[512 * 1024];
static u32 fifo[16]; static int fifo_n, fifo_need;
static struct { int x, y, w, h, n, i; int on; } load, store;   /* CPU->VRAM and VRAM->CPU transfers */
static int dax1, day1, dax2 = 1023, day2 = 511, dox, doy;      /* drawing area and offset */
static u32 texpage, texwin, mask_set, mask_check;
static u32 disp_x, disp_y, disp_mode, disp_on, dma_dir, hr1 = 0x260, hr2 = 0xc60, vr1 = 16, vr2 = 256;
static u64 gpu_cmds, gpu_prims;
#define V(x, y) vram[((y) & 511) * 1024 + ((x) & 1023)]

static u32 gpustat(void) {
    static u32 odd;
    odd ^= 0x80000000;
    u32 s = (texpage & 0x7ff) | ((texpage & 0x800) << 4) | (mask_set << 11) | (mask_check << 12) | 0x2000 |
            ((disp_mode & 0x3f) << 17) | ((disp_mode & 0x40) << 10) | (disp_on ? 0 : 0x800000) |
            (dma_dir << 29) | 0x1c000000 | odd;
    if (dma_dir == 1 || dma_dir == 2) s |= 0x2000000;
    if (dma_dir == 3) s |= (s & 0x8000000) >> 2;
    return s;
}

static inline void plot(int x, int y, u16 c, int semi, int mode) {
    if (x < dax1 || x > dax2 || y < day1 || y > day2) return;
    u16 *d = &V(x, y);
    if (mask_check && (*d & 0x8000)) return;
    if (semi) {
        int br = *d & 31, bg = (*d >> 5) & 31, bb = (*d >> 10) & 31;
        int fr = c & 31, fg = (c >> 5) & 31, fb = (c >> 10) & 31, r_, g_, b_;
        switch (mode) {
        case 0: r_ = (br + fr) >> 1; g_ = (bg + fg) >> 1; b_ = (bb + fb) >> 1; break;
        case 1: r_ = br + fr; g_ = bg + fg; b_ = bb + fb; break;
        case 2: r_ = br - fr; g_ = bg - fg; b_ = bb - fb; break;
        default: r_ = br + (fr >> 2); g_ = bg + (fg >> 2); b_ = bb + (fb >> 2); break;
        }
#define CL(v) ((v) < 0 ? 0 : (v) > 31 ? 31 : (v))
        c = (c & 0x8000) | CL(r_) | (CL(g_) << 5) | (CL(b_) << 10);
    }
    *d = c | (mask_set << 15);
}
static inline u16 rgb15(u32 c) { return ((c >> 3) & 31) | (((c >> 11) & 31) << 5) | (((c >> 19) & 31) << 10); }

/* texel fetch; returns 0 for transparent */
static inline u16 texel(int u, int v, u32 page, u32 clut) {
    u = (u & ~((texwin & 31) * 8)) | ((texwin >> 10) & 31) * 8 & ((texwin & 31) * 8);
    v = (v & ~(((texwin >> 5) & 31) * 8)) | ((texwin >> 15) & 31) * 8 & (((texwin >> 5) & 31) * 8);
    u &= 255; v &= 255;
    int px = (page & 15) * 64, py = ((page >> 4) & 1) * 256, depth = (page >> 7) & 3;
    int cx = (clut & 0x3f) * 16, cy = (clut >> 6) & 0x1ff;
    if (depth == 0) { u16 w = V(px + u / 4, py + v); return V(cx + ((w >> ((u & 3) * 4)) & 15), cy); }
    if (depth == 1) { u16 w = V(px + u / 2, py + v); return V(cx + ((w >> ((u & 1) * 8)) & 255), cy); }
    return V(px + u, py + v);
}

typedef struct { int x, y, r, g, b, u, v; } Vtx;

static void tri(Vtx *a, Vtx *b, Vtx *c, int shade, int tex, int raw, int semi, u32 page, u32 clut) {
    gpu_prims++;
    int minx = a->x, maxx = a->x, miny = a->y, maxy = a->y;
    Vtx *vs[3] = {a, b, c};
    for (int i = 1; i < 3; i++) {
        if (vs[i]->x < minx) minx = vs[i]->x;
        if (vs[i]->x > maxx) maxx = vs[i]->x;
        if (vs[i]->y < miny) miny = vs[i]->y;
        if (vs[i]->y > maxy) maxy = vs[i]->y;
    }
    if (maxx - minx >= 1024 || maxy - miny >= 512) return;
    long area = (long)(b->x - a->x) * (c->y - a->y) - (long)(c->x - a->x) * (b->y - a->y);
    if (area == 0) return;
    if (area < 0) { Vtx *t = b; b = c; c = t; area = -area; }
    if (minx < dax1) minx = dax1;
    if (maxx > dax2) maxx = dax2;
    if (miny < day1) miny = day1;
    if (maxy > day2) maxy = day2;
    int mode = (page >> 5) & 3;
    for (int y = miny; y <= maxy; y++)
        for (int x = minx; x <= maxx; x++) {
            long w0 = (long)(c->x - b->x) * (y - b->y) - (long)(c->y - b->y) * (x - b->x);
            long w1 = (long)(a->x - c->x) * (y - c->y) - (long)(a->y - c->y) * (x - c->x);
            long w2 = (long)(b->x - a->x) * (y - a->y) - (long)(b->y - a->y) * (x - a->x);
            /* top-left fill rule: right and bottom edges are not drawn */
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            if (w0 == 0 && !((c->y - b->y) < 0 || ((c->y == b->y) && (c->x - b->x) > 0))) continue;
            if (w1 == 0 && !((a->y - c->y) < 0 || ((a->y == c->y) && (a->x - c->x) > 0))) continue;
            if (w2 == 0 && !((b->y - a->y) < 0 || ((b->y == a->y) && (b->x - a->x) > 0))) continue;
            int r_ = a->r, g_ = a->g, b_ = a->b;
            if (shade) {
                r_ = (w0 * a->r + w1 * b->r + w2 * c->r) / area;
                g_ = (w0 * a->g + w1 * b->g + w2 * c->g) / area;
                b_ = (w0 * a->b + w1 * b->b + w2 * c->b) / area;
            }
            u16 out;
            int s = semi;
            if (tex) {
                int u = (w0 * a->u + w1 * b->u + w2 * c->u) / area, v = (w0 * a->v + w1 * b->v + w2 * c->v) / area;
                u16 t = texel(u, v, page, clut);
                if (!t) continue;
                s = semi && (t & 0x8000);
                if (raw) out = t;
                else {
                    int tr = (t & 31) * r_ >> 7, tg = ((t >> 5) & 31) * g_ >> 7, tb = ((t >> 10) & 31) * b_ >> 7;
                    out = (t & 0x8000) | (tr > 31 ? 31 : tr) | ((tg > 31 ? 31 : tg) << 5) | ((tb > 31 ? 31 : tb) << 10);
                }
            } else out = (r_ >> 3) | ((g_ >> 3) << 5) | ((b_ >> 3) << 10);
            plot(x, y, out, s, mode);
        }
}

static void rect(int x, int y, int w, int h, u32 col, int tex, int raw, int semi, int u0, int v0, u32 clut) {
    gpu_prims++;
    int mode = (texpage >> 5) & 3, r_ = col & 255, g_ = (col >> 8) & 255, b_ = (col >> 16) & 255;
    for (int j = 0; j < h; j++)
        for (int i = 0; i < w; i++) {
            int px = x + i, py = y + j;
            if (px < dax1 || px > dax2 || py < day1 || py > day2) continue;
            if (!tex) { plot(px, py, rgb15(col), semi, mode); continue; }
            u16 t = texel(u0 + i, v0 + j, texpage, clut);
            if (!t) continue;
            u16 out = t;
            if (!raw) {
                int tr = (t & 31) * r_ >> 7, tg = ((t >> 5) & 31) * g_ >> 7, tb = ((t >> 10) & 31) * b_ >> 7;
                out = (t & 0x8000) | (tr > 31 ? 31 : tr) | ((tg > 31 ? 31 : tg) << 5) | ((tb > 31 ? 31 : tb) << 10);
            }
            plot(px, py, out, semi && (t & 0x8000), mode);
        }
}

static void line(Vtx *a, Vtx *b, int shade, int semi) {
    gpu_prims++;
    int dx = b->x - a->x, dy = b->y - a->y, n = abs(dx) > abs(dy) ? abs(dx) : abs(dy);
    if (abs(dx) >= 1024 || abs(dy) >= 512) return;
    for (int i = 0; i <= n; i++) {
        int x = a->x + (n ? dx * i / n : 0), y = a->y + (n ? dy * i / n : 0);
        int r_ = a->r, g_ = a->g, b_ = a->b;
        if (shade && n) { r_ += (b->r - a->r) * i / n; g_ += (b->g - a->g) * i / n; b_ += (b->b - a->b) * i / n; }
        plot(x, y, (r_ >> 3) | ((g_ >> 3) << 5) | ((b_ >> 3) << 10), semi, (texpage >> 5) & 3);
    }
}

static int sx11(u32 v) { return ((s32)(v << 21)) >> 21; }
static Vtx vxy(u32 w) { Vtx v = {0}; v.x = sx11(w) + dox; v.y = sx11(w >> 16) + doy; return v; }
static void col(Vtx *v, u32 c) { v->r = c & 255; v->g = (c >> 8) & 255; v->b = (c >> 16) & 255; }

static int cmd_len(u32 w) {
    u32 op = w >> 24;
    if (op >= 0x20 && op < 0x40) {
        int n = op & 8 ? 4 : 3, t = (op >> 2) & 1, g = (op >> 4) & 1;
        return g ? n * (2 + t) : 1 + n * (1 + t);
    }
    if (op >= 0x40 && op < 0x60) return op & 8 ? 99 : (op & 0x10 ? 4 : 3);   /* 99: polyline, ends with marker */
    if (op >= 0x60 && op < 0x80) return 2 + ((op >> 2) & 1) + ((op & 0x18) == 0);
    if (op == 0x02) return 3;
    if (op >= 0x80 && op < 0xa0) return 4;
    if (op >= 0xa0 && op < 0xe0) return 3;
    return 1;
}

static void gp0_run(void) {
    u32 *f = fifo, op = f[0] >> 24;
    gpu_cmds++;
    if (op >= 0x20 && op < 0x40) {
        int n = op & 8 ? 4 : 3, tex = (op >> 2) & 1, g = (op >> 4) & 1, i = 0, k = 0;
        Vtx v[4]; u32 clut = 0, page = texpage;
        for (; i < n; i++) {
            u32 c = (g && i) ? f[k++] : f[0];
            if (i == 0) k = 1;
            v[i] = vxy(f[k++]); col(&v[i], c);
            if (tex) {
                u32 uv = f[k++];
                v[i].u = uv & 255; v[i].v = (uv >> 8) & 255;
                if (i == 0) clut = uv >> 16;
                if (i == 1) { page = uv >> 16; texpage = (texpage & ~0x9ffu) | (page & 0x9ff); }
            }
        }
        if (tex && !g) for (i = 0; i < n; i++) col(&v[i], f[0]);
        tri(&v[0], &v[1], &v[2], g, tex, op & 1, op & 2, page, clut);
        if (n == 4) tri(&v[1], &v[2], &v[3], g, tex, op & 1, op & 2, page, clut);
    } else if (op >= 0x40 && op < 0x60) {
        int g = (op >> 4) & 1, k = 1;
        Vtx a = vxy(f[k++]); col(&a, f[0]);
        u32 c = f[0];
        while (k < fifo_n) {
            if (g) c = f[k++];
            if (k >= fifo_n) break;
            Vtx b = vxy(f[k++]); col(&b, c);
            line(&a, &b, g, op & 2);
            a = b;
        }
    } else if (op >= 0x60 && op < 0x80) {
        int tex = (op >> 2) & 1, k = 1, w, h;
        Vtx p = vxy(f[k++]);
        u32 uv = tex ? f[k++] : 0;
        switch ((op >> 3) & 3) {
        case 0: w = f[k] & 0x3ff; h = (f[k] >> 16) & 0x1ff; break;
        case 1: w = h = 1; break;
        case 2: w = h = 8; break;
        default: w = h = 16; break;
        }
        rect(p.x, p.y, w, h, f[0] & 0xffffff, tex, op & 1, op & 2, uv & 255, (uv >> 8) & 255, uv >> 16);
    } else if (op == 0x02) {
        int x = f[1] & 0x3f0, y = (f[1] >> 16) & 0x1ff, w = ((f[2] & 0x3ff) + 15) & ~15, h = (f[2] >> 16) & 0x1ff;
        u16 c = rgb15(f[0]);
        for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) V(x + i, y + j) = c;
    } else if (op >= 0x80 && op < 0xa0) {
        int sx = f[1] & 0x3ff, sy = (f[1] >> 16) & 0x1ff, dx = f[2] & 0x3ff, dy = (f[2] >> 16) & 0x1ff;
        int w = ((f[3] - 1) & 0x3ff) + 1, h = (((f[3] >> 16) - 1) & 0x1ff) + 1;
        static u16 tmp[1024 * 512];
        for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) tmp[j * w + i] = V(sx + i, sy + j);
        for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) V(dx + i, dy + j) = tmp[j * w + i] | (mask_set << 15);
    } else if (op >= 0xa0 && op < 0xc0) {
        load.x = f[1] & 0x3ff; load.y = (f[1] >> 16) & 0x1ff;
        load.w = ((f[2] - 1) & 0x3ff) + 1; load.h = (((f[2] >> 16) - 1) & 0x1ff) + 1;
        load.n = load.w * load.h; load.i = 0; load.on = 1;
    } else if (op >= 0xc0 && op < 0xe0) {
        store.x = f[1] & 0x3ff; store.y = (f[1] >> 16) & 0x1ff;
        store.w = ((f[2] - 1) & 0x3ff) + 1; store.h = (((f[2] >> 16) - 1) & 0x1ff) + 1;
        store.n = store.w * store.h; store.i = 0; store.on = 1;
    } else switch (op) {
        case 0xe1: texpage = f[0] & 0x3fff; break;
        case 0xe2: texwin = f[0] & 0xfffff; break;
        case 0xe3: dax1 = f[0] & 0x3ff; day1 = (f[0] >> 10) & 0x1ff; break;
        case 0xe4: dax2 = f[0] & 0x3ff; day2 = (f[0] >> 10) & 0x1ff; break;
        case 0xe5: dox = sx11(f[0]); doy = sx11(f[0] >> 11); break;
        case 0xe6: mask_set = f[0] & 1; mask_check = (f[0] >> 1) & 1; break;
        case 0x1f: hw_raise(1); break;
        default: break;
    }
}

void gp0(u32 w) {
    if (load.on) {
        for (int k = 0; k < 2 && load.i < load.n; k++, load.i++) {
            int x = load.x + load.i % load.w, y = load.y + load.i / load.w;
            if (!(mask_check && (V(x, y) & 0x8000))) V(x, y) = (k ? w >> 16 : w) | (mask_set << 15);
        }
        if (load.i >= load.n) load.on = 0;
        return;
    }
    if (fifo_n == 0) { fifo_need = cmd_len(w); }
    if (fifo_n < 16) fifo[fifo_n++] = w;
    if (fifo_need == 99) {                                  /* polyline: ends with 0x5xxx5xxx */
        if (fifo_n >= 3 && (w & 0xf000f000) == 0x50005000) { fifo_n--; gp0_run(); fifo_n = 0; }
        else if (fifo_n == 16) { gp0_run(); fifo[0] = fifo[0]; fifo[1] = fifo[fifo_n - 1]; fifo_n = 2; }
        return;
    }
    if (fifo_n >= fifo_need) { gp0_run(); fifo_n = 0; }
}
static u32 gpuread(void) {
    if (!store.on) return 0;
    u32 v = 0;
    for (int k = 0; k < 2 && store.i < store.n; k++, store.i++)
        v |= (u32)V(store.x + store.i % store.w, store.y + store.i / store.w) << (16 * k);
    if (store.i >= store.n) store.on = 0;
    return v;
}
static void gp1(u32 w) {
    switch (w >> 24) {
    case 0x00: disp_on = 0; dma_dir = 0; texpage = 0; dax1 = day1 = 0; dax2 = 1023; day2 = 511; dox = doy = 0;
        mask_set = mask_check = 0; fifo_n = 0; load.on = store.on = 0; break;
    case 0x01: fifo_n = 0; load.on = 0; break;
    case 0x02: istat &= ~2u; break;
    case 0x03: disp_on = !(w & 1); break;
    case 0x04: dma_dir = w & 3; break;
    case 0x05: disp_x = w & 0x3fe; disp_y = (w >> 10) & 0x1ff; break;
    case 0x06: hr1 = w & 0xfff; hr2 = (w >> 12) & 0xfff; break;
    case 0x07: vr1 = w & 0x3ff; vr2 = (w >> 10) & 0x3ff; break;
    case 0x08: disp_mode = w & 0xff; break;
    default: break;
    }
}
static void show_frame(void) {
    static const int hres[4] = {256, 320, 512, 640};
    int w = disp_mode & 0x40 ? 368 : hres[disp_mode & 3];
    int h = vr2 > vr1 ? (int)(vr2 - vr1) : 240;
    if (h > 256) h = 240;
    if ((disp_mode & 0x24) == 0x24) h *= 2;
    hw_frame(vram, disp_x, disp_y, w, h, (disp_mode >> 4) & 1);
}

/* ------------------------------------------------------------------ CD drive */
static FILE *disc; static long disc_sectors;
static u8 cd_index, cd_ie, cd_if, cd_stat = 0x02, cd_mode, cd_cmd;
static u8 cd_param[16]; static int cd_np;
static u8 cd_resp[16]; static int cd_nr, cd_ri;
static u8 sector[2352], data[2352]; static int data_n, data_i, have_sector;
static int cd_lba, cd_setloc = 0, cd_reading; static u64 next_sector;
#define SECTOR_TIME (cd_mode & 0x80 ? 225792ull : 451584ull)
static u64 cd_cmds;
/* queued answers: type (1..5), bytes, time */
typedef struct { u64 t; u8 type, n, b[12]; int read; } Ans;
static Ans q[8]; static int qn;

void hw_disc(const char *path) {
    disc = fopen(path, "rb");
    if (!disc) { printf("  no disc image at %s\n", path); return; }
    fseek(disc, 0, SEEK_END); disc_sectors = ftell(disc) / 2352;
}
static void cd_sched(void) {
    t_cd = ~0ull;
    for (int i = 0; i < qn; i++) if (q[i].t < t_cd) t_cd = q[i].t;
    if (cd_reading && !qn && next_sector < t_cd) t_cd = next_sector > ticks ? next_sector : ticks + 1;
    reschedule();
}
static void answer(u64 delay, int type, int n, const u8 *b) {
    if (qn >= 8) return;
    Ans *a = &q[qn++]; a->t = ticks + delay; a->type = type; a->n = n; a->read = 0; memcpy(a->b, b, n);
    cd_sched();
}
static int bcd(int v) { return (v >> 4) * 10 + (v & 15); }
static int tobcd(int v) { return ((v / 10) << 4) | (v % 10); }
static void read_sector(void) {
    if (!disc) return;
    if (fseek(disc, (long)cd_lba * 2352, SEEK_SET) == 0 && fread(sector, 1, 2352, disc) == 2352) {}
    cd_lba++;
    have_sector = 1;
}
static void cd_command(u8 c) {
    u8 s[12]; cd_cmd = c; cd_cmds++;
    if (getenv("CDLOG") && (c == 2 || c == 6 || c == 0x1b) && cd_cmds < 2000000) { printf("  CD cmd %02x", c); for (int i = 0; i < cd_np; i++) printf(" %02x", cd_param[i]);
        printf("  (t=%llu, lba now %d)\n", (unsigned long long)ticks, cd_lba); }
    cd_nr = cd_ri = 0;
    qn = 0;                                             /* a new command replaces pending answers */
    s[0] = cd_stat;
    switch (c) {
    case 0x01: answer(5000, 3, 1, s); break;                            /* Getstat */
    case 0x02: cd_setloc = ((bcd(cd_param[0]) * 60 + bcd(cd_param[1])) * 75 + bcd(cd_param[2])) - 150;
        answer(5000, 3, 1, s); break;                                   /* Setloc */
    case 0x06: case 0x1b:                                               /* ReadN / ReadS */
        cd_lba = cd_setloc; cd_reading = 1; cd_stat = 0x22; s[0] = cd_stat; next_sector = ticks + 2 * SECTOR_TIME;
        answer(5000, 3, 1, s); break;
    case 0x07: cd_stat = 0x02; s[0] = cd_stat; answer(5000, 3, 1, s); answer(400000, 2, 1, s); break;
    case 0x08: case 0x09:                                               /* Stop / Pause */
        answer(5000, 3, 1, s); cd_reading = 0; cd_stat = c == 8 ? 0 : 0x02; s[0] = cd_stat;
        answer(70000, 2, 1, s); break;
    case 0x0a: cd_mode = 0x20; cd_reading = 0; cd_stat = 0x02; s[0] = cd_stat;
        answer(5000, 3, 1, s); answer(70000, 2, 1, s); break;           /* Init */
    case 0x0e: cd_mode = cd_param[0]; answer(5000, 3, 1, s); break;     /* Setmode */
    case 0x0f: s[1] = cd_mode; s[2] = 0; s[3] = 0; s[4] = 0; answer(5000, 3, 5, s); break;
    case 0x10: memcpy(s, sector + 12, 8); answer(5000, 3, 8, s); break;  /* GetlocL */
    case 0x11: { int l = cd_lba + 150; s[0] = 1; s[1] = 1;                /* GetlocP */
        s[2] = tobcd((l - 150) / 4500); s[3] = tobcd((l - 150) / 75 % 60); s[4] = tobcd((l - 150) % 75);
        s[5] = tobcd(l / 4500); s[6] = tobcd(l / 75 % 60); s[7] = tobcd(l % 75); answer(5000, 3, 8, s); break; }
    case 0x13: s[1] = 1; s[2] = 1; answer(5000, 3, 3, s); break;        /* GetTN */
    case 0x14: { long l = cd_param[0] ? 150 : disc_sectors + 150;      /* GetTD */
        s[1] = tobcd(l / 4500); s[2] = tobcd(l / 75 % 60); answer(5000, 3, 3, s); break; }
    case 0x15: case 0x16: cd_lba = cd_setloc; cd_reading = 0; cd_stat = 0x02; s[0] = cd_stat;
        answer(5000, 3, 1, s); answer(100000, 2, 1, s); break;          /* SeekL / SeekP */
    case 0x19: if (cd_param[0] == 0x20) { u8 d[4] = {0x94, 0x09, 0x19, 0xc0}; answer(5000, 3, 4, d); }
        else answer(5000, 3, 1, s); break;
    case 0x1a: { u8 id[8] = {0x02, 0x00, 0x20, 0x00, 'S', 'C', 'E', 'A'};   /* GetID */
        answer(5000, 3, 1, s); answer(30000, 2, 8, id); break; }
    case 0x1e: answer(5000, 3, 1, s); answer(400000, 2, 1, s); break;   /* ReadTOC */
    default: answer(5000, 3, 1, s); break;                              /* Nop, Mute, Demute, Setfilter, Play ... */
    }
    cd_np = 0;
}
static void cd_deliver(void) {
    /* deliver the next due answer if the previous one was acknowledged */
    if (cd_if) return;
    int best = -1;
    for (int i = 0; i < qn; i++) if (q[i].t <= ticks && (best < 0 || q[i].t < q[best].t)) best = i;
    if (best >= 0) {
        Ans a = q[best];
        q[best] = q[--qn];
        cd_if = a.type; memcpy(cd_resp, a.b, a.n); cd_nr = a.n; cd_ri = 0;
        if (cd_if & cd_ie & 0x1f) hw_raise(2);
    } else if (cd_reading && !qn && ticks >= next_sector) {
        next_sector = ticks + SECTOR_TIME;
        /* one sector read: data ready (INT1) */
        read_sector(); cd_sectors++;
        if ((cd_mode & 0x40) && (sector[18] & 0x04) && (sector[18] & 0x20)) return;   /* XA audio sector: skip */
        cd_if = 1; cd_resp[0] = cd_stat; cd_nr = 1; cd_ri = 0;
        if (cd_if & cd_ie & 0x1f) hw_raise(2);
    }
}
static void cd_tick(void) { cd_deliver(); cd_sched(); }
static u8 cd_rd(int reg) {
    switch (reg) {
    case 0: return cd_index | (cd_np == 0 ? 8 : 0) | 0x10 | (cd_ri < cd_nr ? 0x20 : 0) | (data_i < data_n ? 0x40 : 0);
    case 1: return cd_ri < cd_nr ? cd_resp[cd_ri++] : 0;
    case 2: return data_i < data_n ? data[data_i++] : 0;
    default: return (cd_index & 1) ? (cd_if | 0xe0) : (cd_ie | 0xe0);
    }
}
static void cd_wr(int reg, u8 v) {
    if (reg == 0) { cd_index = v & 3; return; }
    switch (reg * 4 + cd_index) {
    case 4: cd_command(v); break;
    case 8: if (cd_np < 16) cd_param[cd_np++] = v; break;
    case 9: cd_ie = v & 0x1f; break;
    case 12:                                            /* request: bit 7 = load the sector into the data FIFO */
        if (getenv("CDLOG")) { static int k; if (k++ < 30) printf("  CD request %02x have %d\n", v, have_sector); }
        if (v & 0x80) {
            if (have_sector) {                          /* a sector is loaded once; asking again keeps reading on */
                have_sector = 0;
                if (cd_mode & 0x20) { memcpy(data, sector + 12, 0x924); data_n = 0x924; }
                else { memcpy(data, sector + 24, 0x800); data_n = 0x800; }
                data_i = 0;
            }
        } else if (!(v & 0x80)) { /* BFRD off: the FIFO keeps what is left until the next sector */ }
        break;
    case 13: cd_if &= ~(v & 0x1f); if (v & 0x40) cd_np = 0;
        if (!cd_if) { cd_nr = cd_ri = 0; if (t_cd > ticks + 2000) { t_cd = ticks + 2000; reschedule(); } }
        break;
    default: break;
    }
}


/* ------------------------------------------------------------------ video decoder (MDEC): movie pictures */
#include <math.h>
static u32 md_cmd, md_left, md_qi, md_si; static int md_kind;
static u8 md_qt[128]; static s16 md_st[64];
static u32 md_in[0x40000]; static u32 md_in_n;
static u32 md_out[0x80000]; static u32 md_out_n, md_out_i;
static int md_en_in, md_en_out;
static const u8 zigzag[64] = {0,1,8,16,9,2,3,10,17,24,32,25,18,11,4,5,12,19,26,33,40,48,41,34,27,20,13,6,7,14,21,28,
    35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63};
static double idct_c[8][8];
static void idct(double *b) {
    static int init; double t[64];
    if (!init++) for (int u = 0; u < 8; u++) for (int x = 0; x < 8; x++)
        idct_c[u][x] = (u ? 0.5 : 0.5 / sqrt(2.0)) * cos((2 * x + 1) * u * M_PI / 16);
    for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) { double s_ = 0; for (int u = 0; u < 8; u++) s_ += idct_c[u][x] * b[y * 8 + u]; t[y * 8 + x] = s_; }
    for (int x = 0; x < 8; x++) for (int y = 0; y < 8; y++) { double s_ = 0; for (int v = 0; v < 8; v++) s_ += idct_c[v][y] * t[v * 8 + x]; b[y * 8 + x] = s_; }
}
static int s10(u32 v) { return ((s32)(v << 22)) >> 22; }
/* one 8x8 block from the run-length halfwords; returns the new read position, or -1 at the end of the data */
static int rl_block(const u16 *src, int n, int i, double *blk, const u8 *qt) {
    for (int k = 0; k < 64; k++) blk[k] = 0;
    while (i < n && src[i] == 0xfe00) i++;
    if (i >= n) return -1;
    u32 h = src[i++]; int q = h >> 10, k = 0;
    int val = q ? s10(h) * qt[0] : s10(h) * 2;
    for (;;) {
        if (val < -1024) val = -1024;
        if (val > 1023) val = 1023;
        blk[q ? zigzag[k] : k] = val;
        if (i >= n) break;
        h = src[i++];
        k += (h >> 10) + 1;
        if (k > 63) break;
        val = q ? (s10(h) * qt[k] * q + 4) / 8 : s10(h) * 2;
    }
    idct(blk);
    return i;
}
static void mdec_decode(void) {
    const u16 *src = (const u16 *)md_in; int n = md_in_n * 2, i = 0;
    int depth = (md_cmd >> 27) & 3, sgn = (md_cmd >> 26) & 1; u32 b15 = (md_cmd >> 25) & 1 ? 0x8000 : 0;
    double cr[64], cb[64], y[4][64];
    md_out_n = md_out_i = 0;
    while (i < n) {
        if (depth >= 2) {
            if ((i = rl_block(src, n, i, cr, md_qt + 64)) < 0) break;
            if ((i = rl_block(src, n, i, cb, md_qt + 64)) < 0) break;
            int ok = 1;
            for (int b = 0; b < 4 && ok; b++) if ((i = rl_block(src, n, i, y[b], md_qt)) < 0) ok = 0;
            if (!ok) break;
            u8 px[16 * 16 * 3]; u16 px15[256];
            for (int yy = 0; yy < 16; yy++) for (int xx = 0; xx < 16; xx++) {
                int b = (yy >= 8) * 2 + (xx >= 8);
                double Y = y[b][(yy & 7) * 8 + (xx & 7)], R = cr[(yy / 2) * 8 + xx / 2], B = cb[(yy / 2) * 8 + xx / 2];
                double rr = Y + 1.402 * R, gg = Y - 0.3437 * B - 0.7143 * R, bb = Y + 1.772 * B;
                int c[3] = {(int)lround(rr), (int)lround(gg), (int)lround(bb)};
                for (int k = 0; k < 3; k++) { c[k] = c[k] < -128 ? -128 : c[k] > 127 ? 127 : c[k]; if (!sgn) c[k] += 128; c[k] &= 255; }
                int o = yy * 16 + xx;
                px[o * 3] = c[0]; px[o * 3 + 1] = c[1]; px[o * 3 + 2] = c[2];
                px15[o] = (c[0] >> 3) | ((c[1] >> 3) << 5) | ((c[2] >> 3) << 10) | b15;
            }
            if (depth == 2) { if (md_out_n + 192 <= 0x80000) { memcpy(&md_out[md_out_n], px, 768); md_out_n += 192; } }
            else { if (md_out_n + 128 <= 0x80000) { memcpy(&md_out[md_out_n], px15, 512); md_out_n += 128; } }
        } else {                                                    /* black and white: one 8x8 block */
            if ((i = rl_block(src, n, i, y[0], md_qt)) < 0) break;
            u8 px[64];
            for (int k = 0; k < 64; k++) { int c = (int)lround(y[0][k]); c = c < -128 ? -128 : c > 127 ? 127 : c; if (!sgn) c += 128; px[k] = c; }
            if (depth == 1) { if (md_out_n + 16 <= 0x80000) { memcpy(&md_out[md_out_n], px, 64); md_out_n += 16; } }
            else { u8 p4[32]; for (int k = 0; k < 32; k++) p4[k] = (px[2 * k] >> 4) | (px[2 * k + 1] & 0xf0);
                if (md_out_n + 8 <= 0x80000) { memcpy(&md_out[md_out_n], p4, 32); md_out_n += 8; } }
        }
    }
}
static void mdec_in(u32 w) {
    if (!md_left) {                                             /* a new command */
        md_cmds++; if (getenv("MDLOG")) printf("  video decoder command %08x\n", w);
        md_cmd = w; md_kind = w >> 29;
        if (md_kind == 1) { md_left = w & 0xffff; md_in_n = 0; if (getenv("MDLOG")) printf("  decode %u words\n", md_left); }
        else if (md_kind == 2) { md_left = w & 1 ? 32 : 16; md_qi = 0; }
        else if (md_kind == 3) { md_left = 32; md_si = 0; }
        return;
    }
    md_left--;
    if (md_kind == 1) { if (md_in_n < 0x40000) md_in[md_in_n++] = w; if (!md_left) { mdec_decode(); if (getenv("MDLOG")) printf("  decoded -> %u words out\n", md_out_n); } }
    else if (md_kind == 2) { if (md_qi < 128) memcpy(&md_qt[md_qi], &w, 4); md_qi += 4; }
    else if (md_kind == 3) { if (md_si < 64) memcpy(&md_st[md_si], &w, 4); md_si += 2; }
}
static u32 mdec_out(void) { return md_out_i < md_out_n ? md_out[md_out_i++] : 0; }
static u32 mdec_status(void) {
    u32 s = (md_out_i >= md_out_n ? 0x80000000u : 0) | (md_left || md_out_i < md_out_n ? 0x20000000u : 0) |
            (md_en_in && md_left ? 0x10000000u : 0) | (md_en_out && md_out_i < md_out_n ? 0x08000000u : 0) |
            (((md_cmd >> 25) & 0xf) << 23) | ((md_left - 1) & 0xffff);
    return s;
}

/* ------------------------------------------------------------------ DMA */
static u32 madr[7], bcr[7], chcr[7], dpcr = 0x07654321, dicr;
static void dicr_update(void) {
    u32 flags = (dicr >> 24) & 0x7f, en = (dicr >> 16) & 0x7f;
    int m = (dicr & 0x8000) || ((dicr & 0x800000) && (flags & en));
    int was = dicr >> 31;
    dicr = (dicr & 0x7fffffff) | ((u32)m << 31);
    if (m && !was) hw_raise(3);
}
static u64 dma_count[7];
static void dma_run(int ch) {
    dma_count[ch]++;
    if (getenv("MDLOG") && ch < 3 && dma_count[ch] < 40) printf("  DMA%d madr %06x bcr %08x chcr %08x dicr %08x istat %x t=%llu (decoded words waiting %u)\n", ch, madr[ch], bcr[ch], chcr[ch], dicr, istat, (unsigned long long)ticks, md_out_n - md_out_i);
    u32 a = madr[ch] & 0x1ffffc, mode = (chcr[ch] >> 9) & 3, to_dev = chcr[ch] & 1;
    u32 words = mode == 0 ? (bcr[ch] & 0xffff ? bcr[ch] & 0xffff : 0x10000) : (bcr[ch] & 0xffff) * (bcr[ch] >> 16);
    if (ch == 2 && mode == 2) {                                         /* GPU display list */
        int guard = 0;
        for (;;) {
            u32 h = rd32(0x80000000 | a), n = h >> 24;
            for (u32 i = 1; i <= n; i++) gp0(rd32(0x80000000 | ((a + 4 * i) & 0x1ffffc)));
            if ((h & 0x800000) || ++guard > 500000) break;
            a = h & 0x1ffffc;
        }
    } else if (ch == 6) {                                               /* clear ordering table */
        for (u32 i = 0; i < words; i++, a -= 4) wr32(0x80000000 | a, i == words - 1 ? 0xffffff : (a - 4) & 0x1fffff);
    } else {
        if (ch == 3 && getenv("CDLOG")) { static int k; if (k++ < 30) printf("  DMA3 to %06x bcr %08x chcr %08x fifo %d/%d lba %d [%02x %02x %02x %02x | %02x %02x %02x %02x %02x %02x]\n",
            a, bcr[3], chcr[3], data_i, data_n, cd_lba, data[data_i], data[data_i+1], data[data_i+2], data[data_i+3], data[data_i+12], data[data_i+13], data[data_i+14], data[data_i+15], data[data_i+16], data[data_i+17]); }
        for (u32 i = 0; i < words; i++, a = (a + (chcr[ch] & 2 ? -4 : 4)) & 0x1ffffc) {
            if (ch == 2) { if (to_dev) gp0(rd32(0x80000000 | a)); else wr32(0x80000000 | a, gpuread()); }
            else if (ch == 3) {
                u32 v = 0;
                for (int k = 0; k < 4; k++) v |= (u32)(data_i < data_n ? data[data_i++] : 0) << (8 * k);
                wr32(0x80000000 | a, v);
            } else if (ch == 0) mdec_in(rd32(0x80000000 | a));
            else if (ch == 1) wr32(0x80000000 | a, mdec_out());
            else if (!to_dev) wr32(0x80000000 | a, 0);
        }
    }
    chcr[ch] &= ~0x11000000u;
    if (dicr & (1u << (16 + ch))) dicr |= 1u << (24 + ch);
    dicr_update();
}

/* ------------------------------------------------------------------ timers */
static u32 tmode[3], ttarget[3]; static u64 tbase[3];
static u64 tdiv(int i) {
    int src = (tmode[i] >> 8) & 3;
    if (i == 1 && (src & 1)) return 2152;                 /* horizontal lines */
    if (i == 2 && (src & 2)) return 8;
    return 1;
}
static u32 tvalue(int i) {
    u64 v = (ticks - tbase[i]) / tdiv(i);
    if ((tmode[i] & 8) && ttarget[i]) v %= (ttarget[i] + 1);
    return v & 0xffff;
}
static void timer_sched(int i) {
    t_timer[i] = ~0ull;
    if ((tmode[i] & 0x10) && ttarget[i]) {
        u64 period = (u64)(ttarget[i] + 1) * tdiv(i), done = (ticks - tbase[i]) / period;
        t_timer[i] = tbase[i] + (done + 1) * period;
    }
    reschedule();
}

/* ------------------------------------------------------------------ sound chip registers, controller port */
static u16 spu[0x200];
static u8 joy_rx; static int joy_has, joy_step; static u16 joy_ctrl; u16 pad_buttons = 0xffff;
static void joy_tx(u8 v) {
    static const u8 idle = 0xff;
    u8 out = idle;
    if (!(joy_ctrl & 2) || (joy_ctrl & 0x2000)) { joy_step = 0; joy_rx = 0xff; joy_has = 1; return; }   /* port 1 only */
    switch (joy_step) {
    case 0: out = 0xff; joy_step = v == 0x01 ? 1 : 0; break;
    case 1: out = 0x41; joy_step = v == 0x42 ? 2 : 0; break;
    case 2: out = 0x5a; joy_step = 3; break;
    case 3: out = pad_buttons & 0xff; joy_step = 4; break;
    default: out = pad_buttons >> 8; joy_step = 0; break;
    }
    joy_rx = out; joy_has = 1;
    if (joy_step && (joy_ctrl & 0x1000)) hw_raise(7);
}

/* ------------------------------------------------------------------ register access */
u32 hw_read(u32 a, int size) {
    a &= 0x1fffffff;
    if (a == 0x1f801070) return istat;
    if (a == 0x1f801074) return imask;
    if (a == 0x1f801810) return gpuread();
    if (a == 0x1f801820) return mdec_out();
    if (a == 0x1f801824) return mdec_status();
    if (a == 0x1f801814) return gpustat();
    if (a >= 0x1f801800 && a < 0x1f801804) {
        u32 v = cd_rd(a & 3);
        if (size >= 2 && (a & 3) == 2) v |= cd_rd(2) << 8;
        return v;
    }
    if (a >= 0x1f801080 && a < 0x1f8010f0) {
        int ch = (a - 0x1f801080) >> 4, r_ = (a >> 2) & 3;
        return r_ == 0 ? madr[ch] : r_ == 1 ? bcr[ch] : r_ == 2 ? chcr[ch] : 0;
    }
    if (a == 0x1f8010f0) return dpcr;
    if (a == 0x1f8010f4) return dicr;
    if (a >= 0x1f801100 && a < 0x1f801130) {
        int i = (a >> 4) & 3, r_ = (a >> 2) & 3;
        if (r_ == 0) return tvalue(i);
        if (r_ == 1) { u32 m = tmode[i]; tmode[i] &= ~0x1800u; return m | 0x400; }
        return ttarget[i];
    }
    if (a >= 0x1f801c00 && a < 0x1f802000) {
        u32 o = (a - 0x1f801c00) >> 1;
        if (o == 0x1ae / 2) return (spu[0x1aa / 2] & 0x3f);           /* status follows control */
        u32 v = spu[o & 0x1ff];
        if (size == 4) v |= (u32)spu[(o + 1) & 0x1ff] << 16;
        return v;
    }
    if (a == 0x1f801040) { joy_has = 0; return joy_rx; }
    if (a == 0x1f801044) return 5 | (joy_has ? 2 : 0) | (istat & 0x80 ? 0x200 : 0);
    if (a == 0x1f80104a) return joy_ctrl;
    return 0;
}
void hw_write(u32 a, u32 v, int size) {
    a &= 0x1fffffff;
    if (a == 0x1f801070) { istat &= v; reschedule(); return; }
    if (a == 0x1f801074) { imask = v & 0x7ff; reschedule(); return; }
    if (a == 0x1f801810) { gp0(v); return; }
    if (a == 0x1f801820) { mdec_in(v); return; }
    if (a == 0x1f801824) { if (v & 0x80000000u) { md_left = 0; md_out_n = md_out_i = 0; } md_en_in = (v >> 30) & 1; md_en_out = (v >> 29) & 1; return; }
    if (a == 0x1f801814) { gp1(v); return; }
    if (a >= 0x1f801800 && a < 0x1f801804) { cd_wr(a & 3, v); return; }
    if (a >= 0x1f801080 && a < 0x1f8010f0) {
        int ch = (a - 0x1f801080) >> 4, r_ = (a >> 2) & 3;
        if (r_ == 0) madr[ch] = v & 0xffffff;
        else if (r_ == 1) bcr[ch] = v;
        else if (r_ == 2) { chcr[ch] = v; if ((v & 0x01000000) && (dpcr & (8u << (ch * 4)))) dma_run(ch); }
        return;
    }
    if (a == 0x1f8010f0) { dpcr = v; return; }
    if (a == 0x1f8010f4) { dicr = (dicr & 0xff000000 & ~(v & 0x7f000000)) | (v & 0x00ff803f); dicr_update(); return; }
    if (a >= 0x1f801100 && a < 0x1f801130) {
        int i = (a >> 4) & 3, r_ = (a >> 2) & 3;
        if (r_ == 0) tbase[i] = ticks - (u64)(v & 0xffff) * tdiv(i);
        else if (r_ == 1) { tmode[i] = v & 0x3ff; tbase[i] = ticks; }
        else if (r_ == 2) ttarget[i] = v & 0xffff;
        timer_sched(i);
        return;
    }
    if (a >= 0x1f801c00 && a < 0x1f802000) {
        u32 o = (a - 0x1f801c00) >> 1;
        spu[o & 0x1ff] = v;
        if (size == 4) spu[(o + 1) & 0x1ff] = v >> 16;
        return;
    }
    if (a == 0x1f801040) { joy_tx(v); return; }
    if (a == 0x1f80104a) { joy_ctrl = v; if (v & 0x40) { joy_step = 0; joy_has = 0; } if (!(v & 2)) joy_step = 0; return; }
}

/* ------------------------------------------------------------------ the event clock, called from TICK */
static u32 samp_pc[4096]; static u32 samp_n[4096];
static void sample(void) {
    u32 h = (cur_pc >> 2) & 4095;
    for (int k = 0; k < 4096; k++, h = (h + 1) & 4095) {
        if (samp_n[h] && samp_pc[h] == cur_pc) { samp_n[h]++; return; }
        if (!samp_n[h]) { samp_pc[h] = cur_pc; samp_n[h] = 1; return; }
    }
}
int hw_events(void) {
    sample();
    if (ticks >= t_vblank) {
        t_vblank += FRAME; vblanks++;
        static const char *script; static int init;          /* PAD="frame:buttons,...", buttons hex, Start = 8 */
        if (!init++) script = getenv("PAD");
        while (script && *script) {
            unsigned long f = strtoul(script, 0, 10); const char *c = strchr(script, ':');
            if (!c || f > vblanks) break;
            pad_buttons = ~(u16)strtoul(c + 1, 0, 16);
            printf("  controller: buttons %04x at frame %llu\n", (u16)~pad_buttons, (unsigned long long)vblanks);
            script = strchr(c, ','); if (script) script++;
        }
        hw_raise(0);
        show_frame();
    }
    if (ticks >= t_cd) cd_tick();
    for (int i = 0; i < 3; i++) if (ticks >= t_timer[i]) { hw_raise(4 + i); timer_sched(i); }
    reschedule();
    return (istat & imask) != 0;
}
void hw_report(void) {
    printf("interrupt state: istat %03x imask %03x, CD flag %x enable %x reading %d queued %d, dicr %08x, sio ctrl %04x\n",
           istat, imask, cd_if, cd_ie, cd_reading, qn, dicr, joy_ctrl);
    printf("DMA runs per channel: %llu %llu %llu %llu %llu %llu %llu; CD sectors %llu; video-decoder commands %llu\n",
           dma_count[0], dma_count[1], dma_count[2], dma_count[3], dma_count[4], dma_count[5], dma_count[6], cd_sectors, md_cmds);
    printf("where the game spends its time (address: samples):");
    for (int t = 0; t < 12; t++) { int b = 0; for (int i = 1; i < 4096; i++) if (samp_n[i] > samp_n[b]) b = i;
        if (!samp_n[b]) break; printf(" %08x:%u", samp_pc[b], samp_n[b]); samp_n[b] = 0; }
    printf("\n");
    printf("graphics commands %llu (shapes drawn %llu), CD commands %llu, screen refreshes %llu\n",
           (unsigned long long)gpu_cmds, (unsigned long long)gpu_prims, (unsigned long long)cd_cmds,
           (unsigned long long)vblanks);
    show_frame();
}
