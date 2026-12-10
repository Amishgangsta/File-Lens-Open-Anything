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
/* Runtime for the translated PlayStation program: memory, hardware log, stand-in BIOS. Feasibility check only. */
#include "runtime.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <setjmp.h>
u32 r[32], hi, lo, cop0[32], cur_pc;
u64 ticks, budget = 2000000000ull;
/* Screen-refresh interrupt, 60 times a second: 33.8688 MHz / 60 = 564,480 instructions (roughly). */
u64 next_irq = 564480; static u32 hook; static int in_irq; static jmp_buf irq_back;
int ie = 1;                                      /* interrupts allowed (Enter/ExitCriticalSection) */
extern u64 vblanks; extern u32 istat, imask;
u32 hw_read(u32, int); void hw_write(u32, u32, int); int hw_events(void); void hw_report(void); void hw_disc(const char *);
static const char *frames_dir = "frames";
static u8 ram[0x200000], scratch[0x400];
static u64 io_reads, io_writes, gte_ops, bios_calls;
static u32 io_seen[256]; static int n_io_seen;
extern u32 ENTRY, LOAD, SIZE, LOW_START, LOW_END;
extern Module *modules[];

static u8 *ptr(u32 a) {
    a &= 0x1fffffff;
    if (a < 0x800000) return &ram[a & 0x1fffff];
    if (a >= 0x1f800000 && a < 0x1f800400) return &scratch[a - 0x1f800000];
    return 0;
}
static void io_note(u32 a, int w, u32 v) {
    a &= 0x1fffffff;
    if (w) io_writes++; else io_reads++;
    for (int i = 0; i < n_io_seen; i++) if (io_seen[i] == a) return;
    if (n_io_seen < 256) io_seen[n_io_seen++] = a;
    printf("  hardware %s %08x%s (after %llu instructions)\n", w ? "write" : "read ", a,
           a >= 0x1f801810 && a < 0x1f801818 ? "  graphics chip" :
           a >= 0x1f801800 && a < 0x1f801804 ? "  CD drive" :
           a >= 0x1f801c00 && a < 0x1f802000 ? "  sound chip" :
           a >= 0x1f801070 && a < 0x1f801078 ? "  interrupts" :
           a >= 0x1f801080 && a < 0x1f801100 ? "  DMA" :
           a >= 0x1f801100 && a < 0x1f801130 ? "  timers" :
           a >= 0x1f801040 && a < 0x1f801050 ? "  controller port" : "", (unsigned long long)ticks);
    (void)v;
}
u8 *hw_ram(u32 a) { return ptr(a); }
u32 rd8(u32 a) { u8 *p = ptr(a); if (p) return *p; io_note(a, 0, 0); return hw_read(a, 1) & 0xff; }
u32 rd16(u32 a) { u8 *p = ptr(a); if (p) { u16 v; memcpy(&v, p, 2); return v; } io_note(a, 0, 0); return hw_read(a, 2) & 0xffff; }
u32 rd32(u32 a) { u8 *p = ptr(a); if (p) { u32 v; memcpy(&v, p, 4); return v; } io_note(a, 0, 0); return hw_read(a, 4); }
void wr8(u32 a, u32 v) { u8 *p = ptr(a); if (p) *p = v; else { io_note(a, 1, v); hw_write(a, v & 0xff, 1); } }
void wr16(u32 a, u32 v) { u8 *p = ptr(a); if (p) { u16 x = v; memcpy(p, &x, 2); } else { io_note(a, 1, v); hw_write(a, v & 0xffff, 2); } }
void wr32(u32 a, u32 v) { u8 *p = ptr(a); if (p) memcpy(p, &v, 4); else if ((a & 0x1fffffff) != 0x1ffe0130) { io_note(a, 1, v); hw_write(a, v, 4); } }
u32 lwl(u32 a, u32 t) { u32 w = rd32(a & ~3u); int s = a & 3; return (t & (0x00ffffffu >> (s * 8))) | (w << (24 - s * 8)); }
u32 lwr(u32 a, u32 t) { u32 w = rd32(a & ~3u); int s = a & 3; return (t & ~(0xffffffffu >> (s * 8))) | (w >> (s * 8)); }
void swl(u32 a, u32 v) { u32 w = rd32(a & ~3u); int s = a & 3; wr32(a & ~3u, (w & (0xffffff00u << (s * 8))) | (v >> (24 - s * 8))); }
void swr(u32 a, u32 v) { u32 w = rd32(a & ~3u); int s = a & 3; wr32(a & ~3u, (w & (0x00ffffffu >> (24 - s * 8))) | (v << (s * 8))); }
void div_s(u32 a, u32 b) { s32 x = a, y = b; if (!y) { lo = x < 0 ? 1 : 0xffffffff; hi = x; } else if (x == (s32)0x80000000 && y == -1) { lo = x; hi = 0; } else { lo = x / y; hi = x % y; } }
void div_u(u32 a, u32 b) { if (!b) { lo = 0xffffffff; hi = a; } else { lo = a / b; hi = a % b; } }
void gte(u32 w, u32 *regs) { gte_ops++; (void)w; (void)regs; }
void gte_lwc2(u32 w, u32 a) { gte_ops++; (void)w; (void)a; }
void gte_swc2(u32 w, u32 a) { gte_ops++; (void)w; wr32(a, 0); }
void syscall_(u32 a) {                          /* 1 = EnterCriticalSection, 2 = ExitCriticalSection */
    (void)a;
    if (r[4] == 1) { r[2] = ie; ie = 0; }
    else if (r[4] == 2) { ie = 1; if (next_irq > ticks + 1) next_irq = ticks + 1; }
}
void brk(u32 a) { printf("  break at %08x\n", a); }
void run_chains(void);
void irq(void) {
    if (!hw_events() || in_irq || !ie) return;
    u32 saved[32], shi = hi, slo = lo; memcpy(saved, r, sizeof saved);
    in_irq = 1;
    run_chains();
    if (hook && !setjmp(irq_back)) {                    /* BIOS: jump into the game's interrupt handler (HookEntryInt) */
        r[31] = rd32(hook); r[29] = rd32(hook + 4); r[30] = rd32(hook + 8);
        for (int i = 0; i < 8; i++) r[16 + i] = rd32(hook + 12 + 4 * i);
        r[28] = rd32(hook + 44); r[2] = 1;
        exec(r[31]);
    }
    in_irq = 0; memcpy(r, saved, sizeof saved); hi = shi; lo = slo;
    if (next_irq > ticks + 2000) next_irq = ticks + 2000;    /* look again soon if something is still waiting */
}
/* A finished frame: every second one is saved as a picture (frames/NNNNN.ppm) and frames/latest.ppm. */
void hw_frame(u16 *vram, int x, int y, int w, int h, int rgb24) {
    static u8 img[640 * 512 * 3]; static u64 n;
    if (++n % 60 && n > 1) return;
    if (w > 640) w = 640;
    if (h > 512) h = 512;
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
        u8 *o = &img[(j * w + i) * 3];
        if (rgb24) { u8 *b = (u8 *)&vram[((y + j) & 511) * 1024]; int k = (x * 2 + i * 3) & 2047;
            o[0] = b[k]; o[1] = b[(k + 1) & 2047]; o[2] = b[(k + 2) & 2047]; }
        else { u16 c = vram[((y + j) & 511) * 1024 + ((x + i) & 1023)];
            o[0] = (c & 31) << 3; o[1] = ((c >> 5) & 31) << 3; o[2] = ((c >> 10) & 31) << 3; }
    }
    char name[256];
    for (int k = 0; k < 2; k++) {
        if (k) snprintf(name, sizeof name, "%s/latest.ppm", frames_dir);
        else snprintf(name, sizeof name, "%s/%05llu.ppm", frames_dir, (unsigned long long)n);
        FILE *f = fopen(name, "wb"); if (!f) return;
        fprintf(f, "P6 %d %d 255\n", w, h); fwrite(img, 1, (size_t)w * h * 3, f); fclose(f);
    }
}
static void report(const char *why, u32 a) {
    printf("\nSTOPPED: %s at %08x\n", why, a);
    printf("instructions run natively: %llu\nhardware reads %llu, writes %llu (%d different addresses)\n"
           "geometry-chip operations: %llu   BIOS calls: %llu   screen refreshes: %llu\n", (unsigned long long)ticks,
           (unsigned long long)io_reads, (unsigned long long)io_writes, n_io_seen,
           (unsigned long long)gte_ops, (unsigned long long)bios_calls, (unsigned long long)vblanks);
    printf("inside interrupt handler: %d, interrupts allowed: %d\n", in_irq, ie);
    hw_report();
    exit(0);
}
void bad(u32 a, u32 w) { printf("  unknown instruction %08x at %08x\n", w, a); }
/* Which translated piece runs an address: the resident program, or whichever overlay piece is unpacked in the
 * overlay area right now (recognised by its first 8 words). */
static Module *current_low(void) {
    static Module *last;
    u8 *p = ptr(LOW_START);
    if (last && !memcmp(p, last->sig, 32)) return last;
    for (Module **m = modules; *m; m++) if (!memcmp(p, (*m)->sig, 32)) { if (last != *m && getenv("OVLLOG")) printf("  program piece now in the overlay area: %d (after %llu instructions)\n", (int)(m - modules), (unsigned long long)ticks); return last = *m; }
    return last = 0;
}
int owns(Module *m, u32 pc) {
    pc |= 0x80000000;
    if (pc >= LOW_START && pc < LOW_END) return current_low() == m && pc < m->end;
    return pc >= m->start && pc < m->end && m == modules[0];
}
void exec(u32 pc) { exec_until(pc, 0xffffffff); }
void exec_until(u32 pc, u32 stop) {
    for (;;) {
        if (pc == stop) return;
        if (hle_bios(&pc)) continue;
        Module *m = 0;
        for (Module **k = modules; *k; k++) if (owns(*k, pc)) { m = *k; break; }
        if (!m) { unknown(pc); return; }
        pc = m->run(pc);
    }
}
void unknown(u32 pc) { report("jump to code that is not translated (overlay loaded from disc, or data)", pc); }
void stop_at(u32 a) { report("instruction budget used up", a); }

static void bios_print(u32 fmt) {
    char out[512]; int o = 0; u32 arg = 5; u8 *p;
    while ((p = ptr(fmt)) && *p && o < 500) {
        if (*p == '%') {
            fmt++; while ((p = ptr(fmt)) && (*p == '-' || (*p >= '0' && *p <= '9') || *p == 'l')) fmt++;
            u32 v = arg < 8 ? r[arg] : rd32(r[29] + 4 * arg); arg++;
            if (*p == 's') { u8 *q; u32 s = v; while ((q = ptr(s)) && *q && o < 500) out[o++] = *q, s++; }
            else o += snprintf(out + o, 500 - o, *p == 'x' || *p == 'X' ? "%x" : "%d", v);
        } else out[o++] = *p;
        fmt++;
    }
    out[o] = 0; printf("  GAME SAYS: %s", out); if (o && out[o - 1] != '\n') printf("\n");
}
void gp0(u32);
/* BIOS interrupt chains (SysEnqIntRP): handlers the game asks the BIOS to call on every interrupt, e.g. its
 * controller reader. Each entry: +4 second function, +8 first function; the second runs if the first returns non-zero. */
static u32 chains[4][8]; static int nchain[4];
static void chain_add(int p, u32 s) {
    if (nchain[p] < 8) chains[p][nchain[p]++] = s;
    if (getenv("OVLLOG")) printf("  BIOS interrupt chain %d: %08x (first %08x, second %08x)\n", p, s, rd32(s + 8), rd32(s + 4));
}
static void chain_del(int p, u32 s) {
    for (int i = 0; i < nchain[p]; i++) if (chains[p][i] == s) { chains[p][i] = chains[p][--nchain[p]]; break; }
}
#define RETURN_MAGIC 0x00000ff0u
void exec_until(u32 pc, u32 stop);
static u32 call_guest(u32 fn, u32 a0) {
    r[4] = a0; r[31] = RETURN_MAGIC; r[29] -= 64;
    exec_until(fn, RETURN_MAGIC);
    r[29] += 64;
    return r[2];
}
void run_chains(void) {
    for (int p = 0; p < 4; p++)
        for (int i = 0; i < nchain[p]; i++) {
            u32 s = chains[p][i], f1 = rd32(s + 8), f2 = rd32(s + 4);
            u32 v = f1 ? call_guest(f1, 0) : 1;
            if (v && f2) call_guest(f2, v);
        }
}
/* BIOS string and memory routines (A table), done on the game's own memory */
static int gch(u32 p) { u8 *q = ptr(p); return q ? *q : 0; }
static int bios_string(u32 fn) {
    u32 a0 = r[4], a1 = r[5], a2 = r[6], i;
    switch (fn) {
    case 0x17: case 0x18: {                                   /* strcmp, strncmp */
        for (i = 0; fn == 0x17 || i < a2; i++) {
            int x = gch(a0 + i), y = gch(a1 + i);
            if (x != y) { r[2] = x - y; return 1; }
            if (!x) break;
        }
        r[2] = 0; return 1; }
    case 0x19: for (i = 0;; i++) { int c = gch(a1 + i); wr8(a0 + i, c); if (!c) break; } r[2] = a0; return 1;
    case 0x1a: for (i = 0; i < a2; i++) { int c = gch(a1 + i); wr8(a0 + i, c); if (!c) { for (; i < a2; i++) wr8(a0 + i, 0); break; } } r[2] = a0; return 1;
    case 0x1b: for (i = 0; gch(a0 + i); i++) {} r[2] = i; return 1;
    case 0x1e: for (i = 0;; i++) { int c = gch(a0 + i); if (c == (int)(a1 & 255)) { r[2] = a0 + i; return 1; } if (!c) break; } r[2] = 0; return 1;
    case 0x25: r[2] = (a0 >= 'a' && a0 <= 'z') ? a0 - 32 : a0; return 1;
    case 0x26: r[2] = (a0 >= 'A' && a0 <= 'Z') ? a0 + 32 : a0; return 1;
    case 0x27: { u8 *s_ = ptr(a0), *d = ptr(a1); if (s_ && d) memmove(d, s_, a2); return 1; }        /* bcopy */
    case 0x28: { u8 *d = ptr(a0); if (d) memset(d, 0, a1); return 1; }                               /* bzero */
    case 0x29: case 0x2d: { u8 *x = ptr(a0), *y = ptr(a1); r[2] = (x && y) ? (u32)memcmp(x, y, a2) : 0; return 1; }
    case 0x2a: case 0x2c: { u8 *d = ptr(a0), *s_ = ptr(a1); if (d && s_) memmove(d, s_, a2); r[2] = a0; return 1; }
    case 0x2b: { u8 *d = ptr(a0); if (d) memset(d, a1 & 255, a2); r[2] = a0; return 1; }              /* memset */
    case 0x49: gp0(a0); return 1;                                                                    /* GPU_cw */
    default: return 0;
    }
}
int hle_bios(u32 *pc) {
    u32 a = *pc & 0x1fffffff, fn = r[9] & 0xff;
    if (a != 0xa0 && a != 0xb0 && a != 0xc0) return 0;
    bios_calls++;
    static int shown[3][256];
    int t = a == 0xa0 ? 0 : a == 0xb0 ? 1 : 2;
    if (!shown[t][fn]++) printf("  BIOS %c(%02x) first used (after %llu instructions)\n", "ABC"[t], fn, (unsigned long long)ticks);
    r[2] = 0;
    if (a == 0xa0 && fn == 0x3f) bios_print(r[4]);                 /* printf */
    else if (a == 0xa0 && bios_string(fn)) {}
    else if (a == 0xb0 && fn == 0x08) r[2] = 0xf1000000 | (bios_calls & 0xff);   /* OpenEvent */
    else if (a == 0xb0 && (fn == 0x0c || fn == 0x0b)) r[2] = 1;  /* EnableEvent / TestEvent */
    else if (a == 0xb0 && fn == 0x3d) { putchar(r[4]); }
    else if (a == 0xa0 && fn == 0x39) r[2] = 0;                   /* InitHeap */
    else if (a == 0xb0 && fn == 0x19) hook = r[4];                /* HookEntryInt */
    else if (a == 0xc0 && fn == 0x02) chain_add(r[4] & 3, r[5]);   /* SysEnqIntRP */
    else if (a == 0xc0 && fn == 0x03) chain_del(r[4] & 3, r[5]);   /* SysDeqIntRP */
    else if (a == 0xb0 && fn == 0x18) hook = 0;                   /* ResetEntryInt */
    else if (a == 0xb0 && fn == 0x17 && in_irq) longjmp(irq_back, 1);   /* ReturnFromException */
    *pc = r[31];
    return 1;
}
int main(int argc, char **argv) {
    FILE *f = fopen(argv[1], "rb"); static u8 exe[0x200000];
    size_t n = fread(exe, 1, sizeof exe, f); fclose(f); (void)n;
    memcpy(&ram[LOAD & 0x1fffff], exe + 0x800, SIZE);
    if (argc > 2) budget = strtoull(argv[2], 0, 10);
    if (argc > 3) hw_disc(argv[3]);
    if (argc > 4) frames_dir = argv[4];
    r[29] = 0x801fff00; r[30] = r[29]; r[28] = 0;
    printf("Gran Turismo 2 main program running natively on the PC processor (no emulator)\n");
    exec(ENTRY);
    report("program returned", 0);
}
