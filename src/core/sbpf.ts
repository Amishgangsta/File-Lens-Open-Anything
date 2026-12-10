// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
/**
 * Solana programs (sBPF) and Linux eBPF objects: ELF files whose machine is BPF (247) or SBF (263).
 *
 * Read by File Lens itself, from the format:
 *  - the sBPF version from e_flags (0 = v0, the classic format; 1–4 = newer versions),
 *  - sections, symbols, relocations, the syscalls it imports and where each is called,
 *  - every instruction (the encoding changes with the version: v2 moves memory instructions and adds PQR,
 *    v3 adds 32-bit jumps and static syscalls), with jump and call targets resolved,
 *  - functions (entry point, symbols, call targets, function pointers),
 *  - exact strings (Rust passes a pointer and a length together), the "Instruction: …" names it logs,
 *    its error messages, panic locations (source file:line:column), security.txt, Rust crates and versions.
 * Nothing is run.
 */
import { inspectRust, type RustCrate } from './rust';

export type SbpfSection = { name: string; type: number; address: number; offset: number; size: number; flags: number };
export type SbpfSymbol = { name: string; value: number; size: number; kind: 'function' | 'object' | 'other'; defined: boolean; dynamic: boolean };
export type SbpfInstruction = {
  address: number; size: 8 | 16; op: number; mnemonic: string; operands: string;
  /** Jump target or called function's address. */
  target?: number;
  /** Syscall name for calls to the runtime. */
  syscall?: string;
  kind?: 'jump' | 'branch' | 'call' | 'syscall' | 'callx' | 'exit' | 'unknown';
};
export type SbpfFunction = { address: number; size: number; name?: string; source: string[]; calls: number; calledFrom: number };
export type SbpfString = { address: number; text: string; use: 'log' | 'instruction' | 'error' | 'panic' | 'text' };
export type SbpfPanicLocation = { file: string; line: number; column: number };
export type SbpfReport = {
  kind: 'solana' | 'linux-ebpf';
  machine: number; elfType: string; flags: number; version: string; versionNote: string;
  entry?: number;
  sections: SbpfSection[];
  symbols: SbpfSymbol[];
  relocations: { counts: Record<string, number>; total: number };
  syscalls: { name: string; calls: number; what?: string }[];
  functions: SbpfFunction[];
  instructionCount: number;
  unknownInstructions: number;
  instructionNames: string[];
  errors: string[];
  logs: string[];
  panicLocations: SbpfPanicLocation[];
  sourceFiles: string[];
  securityTxt?: Record<string, string>;
  crates: RustCrate[];
  rustc: string | null;
  framework?: string;
  toolchain: string[];
  license?: string;
  programSections: string[];
  notes: string[];
};

export const EM_BPF = 247, EM_SBF = 263;

export function isSbpf(b: Uint8Array): boolean {
  if (b.length < 64 || b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46 || b[4] !== 2 || b[5] !== 1) return false;
  const m = b[18] | (b[19] << 8);
  return m === EM_BPF || m === EM_SBF;
}

// ---------- syscall names (also hashed with murmur3 for v3 static syscalls) ----------
const SYSCALLS: Record<string, string> = {
  abort: 'stops the program', sol_panic_: 'stops the program with a panic message',
  sol_log_: 'writes text to the log', sol_log_64_: 'writes five numbers to the log', sol_log_pubkey: 'writes an address to the log',
  sol_log_compute_units_: 'writes the compute units left to the log', sol_log_data: 'writes data (events) to the log',
  sol_invoke_signed_c: 'calls another program (CPI)', sol_invoke_signed_rust: 'calls another program (CPI)',
  sol_create_program_address: 'makes a program-derived address (PDA)', sol_try_find_program_address: 'finds a program-derived address (PDA)',
  sol_sha256: 'SHA-256 hash', sol_keccak256: 'Keccak-256 hash', sol_blake3: 'BLAKE3 hash', sol_poseidon: 'Poseidon hash',
  sol_secp256k1_recover: 'recovers an Ethereum-style signer', sol_curve_validate_point: 'elliptic-curve math', sol_curve_group_op: 'elliptic-curve math',
  sol_curve_multiscalar_mul: 'elliptic-curve math', sol_curve_pairing_map: 'elliptic-curve math', sol_alt_bn128_group_op: 'BN254 curve math',
  sol_alt_bn128_compression: 'BN254 curve math', sol_big_mod_exp: 'big-number power modulo',
  sol_get_clock_sysvar: 'reads the clock', sol_get_rent_sysvar: 'reads the rent settings', sol_get_epoch_schedule_sysvar: 'reads the epoch schedule',
  sol_get_fees_sysvar: 'reads the fee settings', sol_get_epoch_rewards_sysvar: 'reads the epoch rewards', sol_get_last_restart_slot: 'reads the last restart slot',
  sol_get_sysvar: 'reads a system variable', sol_get_epoch_stake: 'reads a validator stake',
  sol_set_return_data: 'sets data returned to the caller', sol_get_return_data: 'reads data returned by a called program',
  sol_get_stack_height: 'reads how deep the call chain is', sol_get_processed_sibling_instruction: 'reads an earlier instruction',
  sol_remaining_compute_units: 'reads the compute units left',
  sol_memcpy_: 'copies memory', sol_memmove_: 'moves memory', sol_memset_: 'fills memory', sol_memcmp_: 'compares memory',
  sol_alloc_free_: 'allocates memory (old style)',
};

/** Murmur3 (32-bit, seed 0): how the Solana runtime turns a syscall name into a call number. */
export function murmur3(data: Uint8Array | string, seed = 0): number {
  const b = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let h = seed >>> 0;
  const c1 = 0xcc9e2d51, c2 = 0x1b873593;
  const n = b.length & ~3;
  for (let i = 0; i < n; i += 4) {
    let k = b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
    k = Math.imul(k, c1); k = (k << 15) | (k >>> 17); k = Math.imul(k, c2);
    h ^= k; h = (h << 13) | (h >>> 19); h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  let k = 0;
  switch (b.length & 3) {
    case 3: k ^= b[n + 2] << 16; // falls through
    case 2: k ^= b[n + 1] << 8; // falls through
    case 1: k ^= b[n]; k = Math.imul(k, c1); k = (k << 15) | (k >>> 17); k = Math.imul(k, c2); h ^= k;
  }
  h ^= b.length;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
/** Linux kernel BPF helper functions by number (from the kernel's uapi/linux/bpf.h, 0–211). */
const KERNEL_HELPERS = 'unspec map_lookup_elem map_update_elem map_delete_elem probe_read ktime_get_ns trace_printk get_prandom_u32 get_smp_processor_id skb_store_bytes l3_csum_replace l4_csum_replace tail_call clone_redirect get_current_pid_tgid get_current_uid_gid get_current_comm get_cgroup_classid skb_vlan_push skb_vlan_pop skb_get_tunnel_key skb_set_tunnel_key perf_event_read redirect get_route_realm perf_event_output skb_load_bytes get_stackid csum_diff skb_get_tunnel_opt skb_set_tunnel_opt skb_change_proto skb_change_type skb_under_cgroup get_hash_recalc get_current_task probe_write_user current_task_under_cgroup skb_change_tail skb_pull_data csum_update set_hash_invalid get_numa_node_id skb_change_head xdp_adjust_head probe_read_str get_socket_cookie get_socket_uid set_hash setsockopt skb_adjust_room redirect_map sk_redirect_map sock_map_update xdp_adjust_meta perf_event_read_value perf_prog_read_value getsockopt override_return sock_ops_cb_flags_set msg_redirect_map msg_apply_bytes msg_cork_bytes msg_pull_data bind xdp_adjust_tail skb_get_xfrm_state get_stack skb_load_bytes_relative fib_lookup sock_hash_update msg_redirect_hash sk_redirect_hash lwt_push_encap lwt_seg6_store_bytes lwt_seg6_adjust_srh lwt_seg6_action rc_repeat rc_keydown skb_cgroup_id get_current_cgroup_id get_local_storage sk_select_reuseport skb_ancestor_cgroup_id sk_lookup_tcp sk_lookup_udp sk_release map_push_elem map_pop_elem map_peek_elem msg_push_data msg_pop_data rc_pointer_rel spin_lock spin_unlock sk_fullsock tcp_sock skb_ecn_set_ce get_listener_sock skc_lookup_tcp tcp_check_syncookie sysctl_get_name sysctl_get_current_value sysctl_get_new_value sysctl_set_new_value strtol strtoul sk_storage_get sk_storage_delete send_signal tcp_gen_syncookie skb_output probe_read_user probe_read_kernel probe_read_user_str probe_read_kernel_str tcp_send_ack send_signal_thread jiffies64 read_branch_records get_ns_current_pid_tgid xdp_output get_netns_cookie get_current_ancestor_cgroup_id sk_assign ktime_get_boot_ns seq_printf seq_write sk_cgroup_id sk_ancestor_cgroup_id ringbuf_output ringbuf_reserve ringbuf_submit ringbuf_discard ringbuf_query csum_level skc_to_tcp6_sock skc_to_tcp_sock skc_to_tcp_timewait_sock skc_to_tcp_request_sock skc_to_udp6_sock get_task_stack load_hdr_opt store_hdr_opt reserve_hdr_opt inode_storage_get inode_storage_delete d_path copy_from_user snprintf_btf seq_printf_btf skb_cgroup_classid redirect_neigh per_cpu_ptr this_cpu_ptr redirect_peer task_storage_get task_storage_delete get_current_task_btf bprm_opts_set ktime_get_coarse_ns ima_inode_hash sock_from_file check_mtu for_each_map_elem snprintf sys_bpf btf_find_by_name_kind sys_close timer_init timer_set_callback timer_start timer_cancel get_func_ip get_attach_cookie task_pt_regs get_branch_snapshot trace_vprintk skc_to_unix_sock kallsyms_lookup_name find_vma loop strncmp get_func_arg get_func_ret get_func_arg_cnt get_retval set_retval xdp_get_buff_len xdp_load_bytes xdp_store_bytes copy_from_user_task skb_set_tstamp ima_file_hash kptr_xchg map_lookup_percpu_elem skc_to_mptcp_sock dynptr_from_mem ringbuf_reserve_dynptr ringbuf_submit_dynptr ringbuf_discard_dynptr dynptr_read dynptr_write dynptr_data tcp_raw_gen_syncookie_ipv4 tcp_raw_gen_syncookie_ipv6 tcp_raw_check_syncookie_ipv4 tcp_raw_check_syncookie_ipv6 ktime_get_tai_ns user_ringbuf_drain cgrp_storage_get cgrp_storage_delete'.split(' ');
let hashed: Map<number, string> | undefined;
const syscallOfHash = (h: number) => (hashed ??= new Map(Object.keys(SYSCALLS).map((n) => [murmur3(n), n]))).get(h >>> 0);

// ---------- instruction decoding ----------
const ALU = ['add', 'sub', 'mul', 'div', 'or', 'and', 'lsh', 'rsh', 'neg', 'mod', 'xor', 'mov', 'arsh', 'end', '', 'hor'];
const JMP = ['ja', 'jeq', 'jgt', 'jge', 'jset', 'jne', 'jsgt', 'jsge', 'call', 'exit', 'jlt', 'jle', 'jslt', 'jsle'];
const PQR: Record<number, string> = { 0x20: 'uhmul', 0x40: 'udiv', 0x60: 'urem', 0x80: 'lmul', 0xa0: 'shmul', 0xc0: 'sdiv', 0xe0: 'srem' };
const SIZE_OLD: Record<number, string> = { 0x00: 'w', 0x08: 'h', 0x10: 'b', 0x18: 'dw' };
const SIZE_V2: Record<number, string> = { 0x20: 'b', 0x30: 'h', 0x80: 'w', 0x90: 'dw' };
const hex = (n: number) => (n < 0 ? '-0x' + (-n).toString(16) : '0x' + n.toString(16));
const mem = (r: number, off: number) => `[r${r}${off < 0 ? '-' : '+'}${hex(Math.abs(off))}]`;

type Ctx = { version: number; callRelocs: Map<number, { name: string; value?: number }>; textAddr: number; textOff: number; dataRelocs?: Map<number, string> };

/** Decodes the instructions of a code section. `base` is the section's address. */
/** version: 0–4 for Solana sBPF, -1 for Linux kernel eBPF. */
export function disassembleSbpf(code: Uint8Array, base: number, version = 0, callRelocs = new Map<number, { name: string; value?: number }>(), dataRelocs?: Map<number, string>): SbpfInstruction[] {
  const ctx: Ctx = { version, callRelocs, textAddr: base, textOff: 0, dataRelocs };
  const dv = new DataView(code.buffer, code.byteOffset, code.byteLength);
  const out: SbpfInstruction[] = [];
  for (let p = 0; p + 8 <= code.length;) {
    const ins = decodeOne(dv, p, base, ctx);
    out.push(ins);
    p += ins.size;
  }
  return out;
}

function decodeOne(dv: DataView, p: number, base: number, ctx: Ctx): SbpfInstruction {
  const op = dv.getUint8(p), regs = dv.getUint8(p + 1), dst = regs & 15, src = regs >> 4, off = dv.getInt16(p + 2, true), imm = dv.getInt32(p + 4, true);
  const address = base + p, v2 = ctx.version === 2, v3 = ctx.version >= 3, kernel = ctx.version === -1;
  const cls = op & 7, code = op & 0xf0, x = (op & 8) !== 0;
  const I = (mnemonic: string, operands = '', extra: Partial<SbpfInstruction> = {}): SbpfInstruction => ({ address, size: 8, op, mnemonic, operands, ...extra });
  const unknown = () => I(`unknown 0x${op.toString(16).padStart(2, '0')}`, '', { kind: 'unknown' });
  const jumpTo = address + (off + 1) * 8;

  if (op === 0x18 && !v2) {
    if (p + 16 > dv.byteLength) return unknown();
    const hi = dv.getUint32(p + 12, true), lo = dv.getUint32(p + 4, true);
    const value = hi * 0x100000000 + lo;
    const named = ctx.dataRelocs?.get(address);
    const what = kernel && src ? ({ 1: 'map', 2: 'map value', 3: 'variable', 4: 'function', 5: 'map', 6: 'map value' } as Record<number, string>)[src] : undefined;
    return { address, size: 16, op, mnemonic: 'lddw', operands: `r${dst}, ${named ? `${what ?? 'address of'} ${named}${value ? ` + ${hex(value)}` : ''}` : hex(value)}`, target: named ? undefined : value };
  }
  // Memory: classic classes (v0, v1, v3) or v2's moved classes.
  if (!v2) {
    if (cls === 1 && (op & 0xe0) === 0x60) return I('ldx' + SIZE_OLD[op & 0x18], `r${dst}, ${mem(src, off)}`);
    if (kernel && cls === 1 && (op & 0xe0) === 0x80 && (op & 0x18) !== 0x18) return I('ldxs' + SIZE_OLD[op & 0x18], `r${dst}, ${mem(src, off)}`);
    if (kernel && cls === 3 && (op & 0xe0) === 0xc0) {
      const sz = ({ 0x00: '32', 0x08: '16', 0x10: '8', 0x18: '64' } as Record<number, string>)[op & 0x18], a = imm & ~1, fetch = imm & 1;
      const n = imm === 0xe1 ? 'xchg' : imm === 0xf1 ? 'cmpxchg' : imm === 0x100 ? 'load_acquire' : imm === 0x110 ? 'store_release' : ({ 0x00: 'add', 0x40: 'or', 0x50: 'and', 0xa0: 'xor' } as Record<number, string>)[a];
      if (!n) return unknown();
      if (imm === 0x100) return I(`${n}${sz}`, `r${dst}, ${mem(src, off)}`);
      return I(`${imm === 0x110 ? '' : 'atomic_'}${fetch && imm < 0xe0 ? 'fetch_' : ''}${n}${sz}`, `${mem(dst, off)}, r${src}`);
    }
    if (cls === 2 && (op & 0xe0) === 0x60) return I('st' + SIZE_OLD[op & 0x18], `${mem(dst, off)}, ${hex(imm)}`);
    if (cls === 3 && (op & 0xe0) === 0x60) return I('stx' + SIZE_OLD[op & 0x18], `${mem(dst, off)}, r${src}`);
  } else {
    const sz = SIZE_V2[op & 0xf0];
    if (sz && cls === 4 && x) return I('ldx' + sz, `r${dst}, ${mem(src, off)}`);
    if (sz && cls === 7 && !x) return I('st' + sz, `${mem(dst, off)}, ${hex(imm)}`);
    if (sz && cls === 7 && x) return I('stx' + sz, `${mem(dst, off)}, r${src}`);
  }
  if (cls === 4 || cls === 7) {
    const bits = cls === 4 ? '32' : '64', name = ALU[code >> 4];
    if (code === 0xd0) {
      if (v2 && !x) return unknown();
      if (kernel && cls === 7) return [16, 32, 64].includes(imm) ? I(`bswap${imm}`, `r${dst}`) : unknown();
      return [16, 32, 64].includes(imm) ? I(`${x ? 'be' : 'le'}${imm}`, `r${dst}`) : unknown();
    }
    if (code === 0x80) return v2 ? unknown() : I(`neg${bits}`, `r${dst}`);
    if (code === 0xf0) return v2 && cls === 7 && !x ? I('hor64', `r${dst}, ${hex(imm)}`) : unknown();
    if (!name) return unknown();
    if (v2 && (code === 0x20 || code === 0x30 || code === 0x90)) return unknown();
    // Kernel eBPF (cpu v4): the offset field turns mov into sign-extending mov, div/mod into signed ones.
    if (kernel && code === 0xb0 && x && [8, 16, 32].includes(off)) return I(`movsx${bits}`, `r${dst}, r${src} (${off}-bit)`);
    if (kernel && (code === 0x30 || code === 0x90) && off === 1) return I(`s${name}${bits}`, `r${dst}, ${x ? `r${src}` : hex(imm)}`);
    return I(name + bits, `r${dst}, ${x ? `r${src}` : hex(imm)}`);
  }
  if (cls === 6) {
    if (v2) {
      const n = PQR[op & 0xe0];
      return n ? I(n + ((op & 0x10) ? '64' : '32'), `r${dst}, ${x ? `r${src}` : hex(imm)}`) : unknown();
    }
    if (kernel && op === 0x06) { const t = address + (imm + 1) * 8; return I('gotol', hex(t), { target: t, kind: 'jump' }); }
    if ((v3 || kernel) && JMP[code >> 4] && code !== 0x80 && code !== 0x90 && code !== 0x00) return I(JMP[code >> 4] + '32', `r${dst}, ${x ? `r${src}` : hex(imm)}, ${hex(jumpTo)}`, { target: jumpTo, kind: 'branch' });
    return unknown();
  }
  if (cls === 5) {
    if (op === 0x05) return I('ja', hex(jumpTo), { target: jumpTo, kind: 'jump' });
    if (op === 0x95) return I('exit', '', { kind: 'exit' });
    if (op === 0x85) {
      const rel = ctx.callRelocs.get(address);
      if (rel) {
        if (rel.value !== undefined) return I('call', rel.name, { target: rel.value, kind: 'call' });
        return I('syscall', rel.name, { syscall: rel.name, kind: 'syscall' });
      }
      if (kernel && src === 0) {
        const n = KERNEL_HELPERS[imm] ? `bpf_${KERNEL_HELPERS[imm]}` : `helper ${imm}`;
        return I('call', n, { syscall: n, kind: 'syscall' });
      }
      if (kernel && src === 2) return I('call', `kernel function (BTF id ${imm})`, { syscall: `kernel function ${imm}`, kind: 'syscall' });
      if (v3 && src === 0) {
        const n = syscallOfHash(imm);
        return I('syscall', n ?? `0x${(imm >>> 0).toString(16)}`, { syscall: n ?? `hash 0x${(imm >>> 0).toString(16)}`, kind: 'syscall' });
      }
      if (imm === -1) return I('call', '-1 (filled in when loaded)', { kind: 'call' });
      if (!v3) {
        const n = syscallOfHash(imm);
        if (n && src === 0 && (address + (imm + 1) * 8 < ctx.textAddr)) return I('syscall', n, { syscall: n, kind: 'syscall' });
      }
      const t = address + (imm + 1) * 8;
      return I('call', hex(t), { target: t, kind: 'call' });
    }
    if (op === 0x8d) {
      const r = v3 || kernel ? dst : v2 ? src : imm;
      return I('callx', `r${r}`, { kind: 'callx' });
    }
    const name = JMP[code >> 4];
    if (!name || code === 0x80 || code === 0x90) return unknown();
    return I(name, `r${dst}, ${x ? `r${src}` : hex(imm)}, ${hex(jumpTo)}`, { target: jumpTo, kind: 'branch' });
  }
  return unknown();
}

// ---------- ELF ----------
function readElf(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (o: number) => dv.getUint16(o, true), u32 = (o: number) => dv.getUint32(o, true);
  const u64 = (o: number) => Number(dv.getBigUint64(o, true));
  const type = u16(16), machine = u16(18), entry = u64(24), shoff = u64(40), flags = u32(48), shentsize = u16(58), shnum = u16(60), shstrndx = u16(62);
  const raw: { nameOff: number; type: number; flags: number; address: number; offset: number; size: number; link: number; info: number; entsize: number }[] = [];
  for (let i = 0; i < shnum && shoff + (i + 1) * shentsize <= b.length; i++) {
    const o = shoff + i * shentsize;
    raw.push({ nameOff: u32(o), type: u32(o + 4), flags: u64(o + 8), address: u64(o + 16), offset: u64(o + 24), size: u64(o + 32), link: u32(o + 40), info: u32(o + 44), entsize: u64(o + 56) });
  }
  const strAt = (sec: { offset: number; size: number } | undefined, o: number) => {
    if (!sec || o >= sec.size) return '';
    let e = sec.offset + o;
    while (e < b.length && e < sec.offset + sec.size && b[e]) e++;
    return new TextDecoder().decode(b.subarray(sec.offset + o, e));
  };
  const shstr = raw[shstrndx];
  const sections: (SbpfSection & { link: number; info: number; entsize: number })[] = raw.map((s) => ({ name: strAt(shstr, s.nameOff), type: s.type, address: s.address, offset: s.offset, size: s.size, flags: s.flags, link: s.link, info: s.info, entsize: s.entsize }));
  const symbols: (SbpfSymbol & { index: number; section: number })[] = [];
  const symTables = new Map<number, (SbpfSymbol & { index: number; section: number })[]>();
  sections.forEach((s, si) => {
    if (s.type !== 2 && s.type !== 11) return;
    const strs = sections[s.link], list: (SbpfSymbol & { index: number; section: number })[] = [];
    for (let o = s.offset, i = 0; o + 24 <= s.offset + s.size && o + 24 <= b.length; o += 24, i++) {
      const info = b[o + 4], shndx = u16(o + 6), t = info & 15;
      const sym = { index: i, section: shndx, name: strAt(strs, u32(o)), value: u64(o + 8), size: u64(o + 16), kind: (t === 2 ? 'function' : t === 1 ? 'object' : 'other') as SbpfSymbol['kind'], defined: shndx !== 0, dynamic: s.type === 11 };
      list.push(sym);
      if (i > 0 && sym.name && t !== 3 && t !== 4) symbols.push(sym);
    }
    symTables.set(si, list);
  });
  // section: the section a relocation applies to (object files keep one relocation table per section).
  const relocations: { offset: number; type: number; symbol?: SbpfSymbol & { section?: number }; section: number }[] = [];
  sections.forEach((s) => {
    if (s.type !== 9 && s.type !== 4) return;
    const step = s.type === 9 ? 16 : 24, syms = symTables.get(s.link);
    for (let o = s.offset; o + step <= s.offset + s.size && o + step <= b.length; o += step) {
      const info = u64(o + 8), si = Math.floor(info / 0x100000000), type = info % 0x100000000;
      relocations.push({ offset: u64(o), type, symbol: si && syms ? syms[si] : undefined, section: s.info });
    }
  });
  return { type, machine, entry, flags, sections, symbols, relocations };
}

const RELOC_NAMES: Record<number, string> = { 1: 'R_BPF_64_64', 2: 'R_BPF_64_ABS64', 3: 'R_BPF_64_ABS32', 4: 'R_BPF_64_NODYLD32', 8: 'R_BPF_64_RELATIVE', 10: 'R_BPF_64_32' };

/** Rust legacy symbol names (_ZN…E) to a readable path, without the hash. */
export function demangleRust(s: string): string {
  const m = /^_?_ZN(.*)E$/.exec(s);
  if (!m) return s;
  const parts: string[] = [];
  let r = m[1];
  while (r.length) {
    const n = /^(\d+)/.exec(r);
    if (!n) return s;
    const len = Number(n[1]);
    parts.push(r.slice(n[1].length, n[1].length + len));
    r = r.slice(n[1].length + len);
  }
  if (parts.length && /^h[0-9a-f]{16}$/.test(parts.at(-1)!)) parts.pop();
  const esc: Record<string, string> = { SP: '@', BP: '*', RF: '&', LT: '<', GT: '>', LP: '(', RP: ')', C: ',' };
  return parts.map((p) => p.replace(/^_\$/, '$').replace(/\$([A-Z]{1,2})\$/g, (_, k) => esc[k] ?? _).replace(/\$u([0-9a-f]+)\$/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\.\./g, '::')).join('::');
}

const printable = (t: string) => {
  if (!t.length) return false;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127 || c === 0xfffd) return false; }
  return true;
};

/** opts.symbols=false ignores the symbol tables when finding functions (to check what a stripped file gives). */
export function readSbpf(b: Uint8Array, opts: { listing?: boolean; symbols?: boolean } = {}): SbpfReport & { listing?: SbpfInstruction[] } {
  if (!isSbpf(b)) throw new Error('Not a BPF/SBF ELF file.');
  const e = readElf(b);
  const notes: string[] = [];
  const elfType = ({ 1: 'object file (not linked)', 2: 'program', 3: 'shared object' } as Record<number, string>)[e.type] ?? `type ${e.type}`;
  const solanaMarkers = e.sections.some((s) => s.name === '.dynsym') || e.symbols.some((s) => s.name === 'entrypoint' || s.name.startsWith('sol_')) || e.machine === EM_SBF;
  const kind: SbpfReport['kind'] = e.type === 1 && !solanaMarkers ? 'linux-ebpf' : 'solana';
  let version = 0, versionNote: string;
  if (kind === 'linux-ebpf') { versionNote = 'Linux kernel eBPF object'; }
  else if (e.flags <= 4) {
    version = e.flags;
    versionNote = [
      'v0: the classic Solana format (dynamic syscalls by name, relocations filled in when loaded)',
      'v1: dynamic stack frames (SIMD-0166)',
      'v2: arithmetic and encoding changes (SIMD-0173/0174: PQR, moved memory instructions, no lddw)',
      'v3: static syscalls, stricter ELF headers, 32-bit jumps (SIMD-0178/0189/0377)',
      'v4: v3 plus SIMD-0177',
    ][version];
  } else if (e.flags === 0x20) { versionNote = 'old experimental "SBFv2" (e_flags 0x20)'; version = 2; }
  else { versionNote = `unknown e_flags 0x${e.flags.toString(16)}`; notes.push('Unknown sBPF version; decoded with the classic encoding.'); }
  const versionName = kind === 'linux-ebpf' ? 'eBPF' : e.flags === 0x20 ? 'SBFv2 (old)' : e.flags <= 4 ? `sBPF v${version}` : 'unknown';

  const text = e.sections.find((s) => s.name === '.text') ?? e.sections.find((s) => (s.flags & 4) !== 0 && s.type === 1);
  const inSec = (s: { address: number; size: number } | undefined, a: number) => !!s && a >= s.address && a < s.address + s.size;
  const fileOf = (a: number) => { const s = e.sections.find((x) => x.type !== 8 && (x.flags & 2) !== 0 && inSec(x, a)); return s ? s.offset + (a - s.address) : -1; };

  // Calls named by relocations (v0): R_BPF_64_32 at the call instruction.
  const callRelocs = new Map<number, { name: string; value?: number }>();
  const relocCounts: Record<string, number> = {};
  for (const r of e.relocations) {
    const n = RELOC_NAMES[r.type] ?? `type ${r.type}`;
    relocCounts[n] = (relocCounts[n] ?? 0) + 1;
    if (r.type === 10 && r.symbol) {
      const f = r.symbol.kind === 'function' && r.symbol.defined && r.symbol.value ? r.symbol.value : undefined;
      callRelocs.set(r.offset, { name: f !== undefined ? demangleRust(r.symbol.name) : r.symbol.name, value: f });
    }
  }

  // Disassemble every code section (Linux eBPF objects have one per program).
  const codeSections = kind === 'linux-ebpf' ? e.sections.filter((s) => (s.flags & 4) !== 0 && s.type === 1 && s.size > 0) : text ? [text] : [];
  const listing: SbpfInstruction[] = [];
  if (kind === 'linux-ebpf') {
    // Object files: addresses here are file offsets (each section starts at 0 on its own); relocations name the
    // maps (lddw), the functions and kernel functions (call) they refer to.
    for (const s of codeSections) {
      const si = e.sections.indexOf(s), calls = new Map<number, { name: string; value?: number }>(), data = new Map<number, string>();
      for (const r of e.relocations) {
        if (r.section !== si || !r.symbol) continue;
        const at = s.offset + r.offset, op = b[at];
        let name = r.symbol.name;
        if (!name && r.symbol.section) name = e.sections[r.symbol.section]?.name ?? '';
        if (op === 0x85) {
          const tsec = r.symbol.section ? e.sections[r.symbol.section] : undefined, imm = new DataView(b.buffer, b.byteOffset).getInt32(at + 4, true);
          const local = r.symbol.kind === 'function' || (tsec && (tsec.flags & 4) !== 0);
          calls.set(at, local && tsec ? { name: name || 'function', value: tsec.offset + (r.symbol.kind === 'function' ? r.symbol.value : (imm + 1) * 8) } : { name });
        } else if (op === 0x18) data.set(at, name);
      }
      listing.push(...disassembleSbpf(b.subarray(s.offset, s.offset + s.size), s.offset, -1, calls, data));
    }
  } else for (const s of codeSections) listing.push(...disassembleSbpf(b.subarray(s.offset, s.offset + s.size), s.address, version, callRelocs));
  const unknownInstructions = listing.filter((i) => i.kind === 'unknown').length;

  // Functions.
  const starts = new Map<number, Set<string>>();
  const add = (a: number, why: string) => { if (kind === 'solana' && !inSec(text, a)) return;
    if (kind === 'linux-ebpf' && !codeSections.some((s) => a >= s.offset && a < s.offset + s.size)) return; (starts.get(a) ?? starts.set(a, new Set()).get(a)!).add(why); };
  if (kind === 'solana' && e.entry) add(e.entry, 'entry point');
  const names = new Map<number, string>();
  for (const s of e.symbols) if (s.kind === 'function' && s.defined && (opts.symbols !== false || s.dynamic)) {
    const a = kind === 'linux-ebpf' ? (e.sections[s.section]?.offset ?? 0) + s.value : s.value;
    add(a, 'symbol'); if (!names.has(a) || !s.dynamic) names.set(a, demangleRust(s.name));
  }
  if (kind === 'linux-ebpf') for (const s of codeSections) { add(s.offset, `section ${s.name}`); if (!names.has(s.offset)) names.set(s.offset, s.name); }
  const calledFrom = new Map<number, number>();
  for (const i of listing) if (i.kind === 'call' && i.target !== undefined) { add(i.target, 'called'); calledFrom.set(i.target, (calledFrom.get(i.target) ?? 0) + 1); }
  const dvb = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const byAddress = new Map(listing.map((x) => [x.address, x]));
  // A relocated 64-bit pointer in data: v0 keeps the address in the upper 4 bytes (the loader reads it at +4 and
  // adds the program's base); newer files keep it in the lower 4 bytes.
  const relocatedPointer = (fo: number) => { const lo = dvb.getUint32(fo, true), hi = dvb.getUint32(fo + 4, true); return lo === 0 ? hi : lo; };
  for (const r of e.relocations) {
    if (r.type !== 8 && r.type !== 1 && r.type !== 2) continue;
    if (inSec(text, r.offset)) {
      const i = byAddress.get(r.offset);
      if (i?.mnemonic === 'lddw' && i.target !== undefined && inSec(text, i.target)) add(i.target, 'address taken');
      continue;
    }
    const fo = fileOf(r.offset);
    if (fo < 0 || fo + 8 > b.length) continue;
    const v = r.type === 8 ? relocatedPointer(fo) : Number(dvb.getBigUint64(fo, true)) + (r.symbol?.value ?? 0);
    if (inSec(text, v) && (v - text!.address) % 8 === 0) add(v, 'function pointer');
  }
  const sortedStarts = [...starts.keys()].sort((a, c) => a - c);
  const textEnd = kind === 'linux-ebpf' ? 0 : text ? text.address + text.size : 0;
  const endOf = (a: number) => { const s = codeSections.find((x) => a >= x.offset && a < x.offset + x.size); return s ? s.offset + s.size : a; };
  const callsIn = new Map<number, number>();
  let fi = 0;
  for (const i of listing) {
    while (fi + 1 < sortedStarts.length && sortedStarts[fi + 1] <= i.address) fi++;
    if (i.kind === 'call' || i.kind === 'syscall' || i.kind === 'callx') callsIn.set(sortedStarts[fi], (callsIn.get(sortedStarts[fi]) ?? 0) + 1);
  }
  const functions: SbpfFunction[] = sortedStarts.map((a, k) => ({
    address: a, size: kind === 'linux-ebpf' ? Math.min(sortedStarts[k + 1] ?? Infinity, endOf(a)) - a : (sortedStarts[k + 1] ?? textEnd) - a, name: names.get(a), source: [...starts.get(a)!], calls: callsIn.get(a) ?? 0, calledFrom: calledFrom.get(a) ?? 0,
  }));

  // Calls show the function's name when it has one.
  for (const i of listing) if (i.kind === 'call' && i.target !== undefined) i.operands = names.get(i.target) ?? `fn_${i.target.toString(16)}`;

  // Syscalls and how often each is called.
  const sysCount = new Map<string, number>();
  for (const i of listing) if (i.syscall) sysCount.set(i.syscall, (sysCount.get(i.syscall) ?? 0) + 1);
  for (const s of e.symbols) if (s.dynamic && !s.defined && s.name && !sysCount.has(s.name)) sysCount.set(s.name, 0);
  const syscalls = [...sysCount].map(([name, calls]) => ({ name, calls, what: SYSCALLS[name] })).sort((a, c) => c.calls - a.calls || a.name.localeCompare(c.name));

  // Exact strings: a pointer into read-only data with its length right after (Rust &str).
  // Read-only data sections (v3 puts them at address 0, so test the 'allocated' flag rather than the address).
  const ro = e.sections.filter((s) => s.type === 1 && (s.flags & 4) === 0 && s.size > 0 && ((s.flags & 2) !== 0 || kind === 'linux-ebpf'));
  const strings = new Map<number, SbpfString>();
  const td = new TextDecoder('utf-8', { fatal: true });
  const take = (a: number, len: number, use: SbpfString['use']) => {
    if (len <= 0 || len > 4096 || !ro.some((s) => inSec(s, a) && a + len <= s.address + s.size)) return undefined;
    const fo = fileOf(a);
    if (fo < 0) return undefined;
    let t: string;
    try { t = td.decode(b.subarray(fo, fo + len)); } catch { return undefined; }
    if (!printable(t)) return undefined;
    const old = strings.get(a);
    if (!old || (old.use === 'text' && use !== 'text') || old.text.length < t.length) strings.set(a, { address: a, text: t, use: old && use === 'text' ? old.use : use });
    return t;
  };
  for (let k = 0; k < listing.length; k++) {
    const i = listing[k];
    if (i.mnemonic !== 'lddw' || i.target === undefined) continue;
    const reg = Number(/^r(\d+)/.exec(i.operands)![1]);
    for (let j = k + 1; j < Math.min(listing.length, k + 6); j++) {
      const n = listing[j];
      const m = /^r(\d+), (0x[0-9a-f]+)$/.exec(n.operands);
      if (n.mnemonic === 'mov64' && m && Number(m[1]) === reg + 1) {
        let use: SbpfString['use'] = 'text';
        for (let c = j + 1; c < Math.min(listing.length, j + 4); c++) if (listing[c].syscall === 'sol_log_') use = 'log';
        take(i.target, parseInt(m[2], 16), use);
        break;
      }
      if (n.kind && n.kind !== 'unknown') break;
    }
  }
  // &str fields and panic locations in data: pointer (relocated) followed by a 64-bit length.
  const panicLocations = new Map<string, SbpfPanicLocation>();
  for (const r of e.relocations) {
    if (r.type !== 8 || inSec(text, r.offset)) continue;
    const fo = fileOf(r.offset);
    if (fo < 0 || fo + 24 > b.length) continue;
    const ptr = relocatedPointer(fo), len = Number(dvb.getBigUint64(fo + 8, true));
    const t = take(ptr, len, 'text');
    if (t && /\.rs$/.test(t)) {
      const line = dvb.getUint32(fo + 16, true), column = dvb.getUint32(fo + 20, true);
      if (line > 0 && line < 100000 && column < 1000) { panicLocations.set(`${t}:${line}:${column}`, { file: t, line, column }); strings.get(ptr)!.use = 'panic'; }
    }
  }
  for (const s of strings.values()) {
    if (s.text.startsWith('Instruction: ')) s.use = 'instruction';
    else if (/^Error: /.test(s.text)) s.use = 'error';
  }
  const all = [...strings.values()].sort((a, c) => a.address - c.address);
  const instructionNames = [...new Set(all.filter((s) => s.use === 'instruction').map((s) => s.text.slice(13).trim()))];
  const errors = [...new Set(all.filter((s) => s.use === 'error').map((s) => s.text.slice(7)))];
  const logs = [...new Set(all.filter((s) => s.use === 'log').map((s) => s.text))];

  // security.txt (Solana's way to publish who to contact): NUL-separated key/value pairs between markers.
  let securityTxt: Record<string, string> | undefined;
  const latin = new TextDecoder('latin1').decode(b);
  const st = latin.indexOf('=======BEGIN SECURITY.TXT V1=======\0'), en = latin.indexOf('=======END SECURITY.TXT V1=======', st);
  if (st >= 0 && en > st) {
    const parts = new TextDecoder().decode(b.subarray(st + 36, en)).split('\0');
    securityTxt = {};
    for (let k = 0; k + 1 < parts.length; k += 2) if (parts[k]) securityTxt[parts[k]] = parts[k + 1];
  }

  const rust = inspectRust(b, e.sections.map((s) => ({ name: s.name, offset: s.offset, size: s.size })));
  const comment = e.sections.find((s) => s.name === '.comment');
  const toolchain = comment ? [...new Set(new TextDecoder().decode(b.subarray(comment.offset, comment.offset + comment.size)).split('\0').map((x) => x.trim()).filter(Boolean))] : [];
  const framework = rust.crates.some((c) => c.name === 'anchor-lang') || /anchor-lang-\d|AnchorError|anchor_lang::/.test(latin) ? 'Anchor'
    : rust.crates.some((c) => c.name === 'pinocchio') ? 'Pinocchio' : rust.crates.some((c) => c.name === 'solana-program') || (kind === 'solana' && (rust.isRust || /library\/(core|alloc|std)\/src\/|src\/entrypoint\.rs|src\/account_info\.rs/.test(latin))) ? 'native Rust (solana-program)' : undefined;
  const sourceFiles = [...new Set([...panicLocations.values()].map((p) => p.file))].sort();
  const lic = e.sections.find((s) => s.name === 'license');
  const license = lic ? new TextDecoder().decode(b.subarray(lic.offset, lic.offset + lic.size)).replace(/\0+$/, '') : undefined;

  if (!text && kind === 'solana') notes.push('No .text section: there is no code to list.');
  if (unknownInstructions) notes.push(`${unknownInstructions} instructions did not decode for ${versionName}.`);
  return {
    kind, machine: e.machine, elfType, flags: e.flags, version: versionName, versionNote,
    entry: kind === 'solana' ? e.entry : undefined,
    sections: e.sections.filter((s) => s.name).map(({ name, type, address, offset, size, flags }) => ({ name, type, address, offset, size, flags })),
    symbols: e.symbols.map(({ name, value, size, kind: k, defined, dynamic }) => ({ name: demangleRust(name), value, size, kind: k, defined, dynamic })),
    relocations: { counts: relocCounts, total: e.relocations.length },
    syscalls, functions, instructionCount: listing.length, unknownInstructions,
    instructionNames, errors, logs,
    panicLocations: [...panicLocations.values()].sort((a, c) => a.file.localeCompare(c.file) || a.line - c.line),
    sourceFiles, securityTxt, crates: rust.crates, rustc: rust.rustcVersion, framework, toolchain, license,
    programSections: kind === 'linux-ebpf' ? codeSections.map((s) => s.name) : [],
    notes,
    listing: opts.listing ? listing : undefined,
  };
}
