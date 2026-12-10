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
#include <stdint.h>
typedef uint8_t u8; typedef uint16_t u16; typedef uint32_t u32; typedef uint64_t u64;
typedef int8_t s8; typedef int16_t s16; typedef int32_t s32; typedef int64_t s64;
extern u32 r[32], hi, lo, cop0[32];
extern u64 ticks, budget;
extern u64 next_irq; extern u32 cur_pc;
void irq(void);
#define TICK(a) do { cur_pc = (a); if (++ticks > budget) { stop_at(a); return 0; } if (ticks >= next_irq) irq(); r[0] = 0; } while (0)
#define IND(x) (x)
u32 rd8(u32), rd16(u32), rd32(u32);
void wr8(u32, u32), wr16(u32, u32), wr32(u32, u32);
u32 lwl(u32, u32), lwr(u32, u32);
void swl(u32, u32), swr(u32, u32);
void div_s(u32, u32), div_u(u32, u32);
void gte(u32, u32 *), gte_lwc2(u32, u32), gte_swc2(u32, u32);
void syscall_(u32), brk(u32), bad(u32, u32), unknown(u32), stop_at(u32);
int hle_bios(u32 *pc);
typedef struct { u32 (*run)(u32); u32 start, end; u32 sig[8]; } Module;
int owns(Module *m, u32 pc);
void exec(u32 pc);
