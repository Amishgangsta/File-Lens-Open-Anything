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
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { demangleRust, disassembleSbpf, murmur3, readSbpf } from './sbpf';

const D = homedir() + '/test-programs/';
const bytes = (h: string) => new Uint8Array(h.replace(/\s+/g, '').match(/../g)!.map((x) => parseInt(x, 16)));
const text = (code: Uint8Array, v = 0) => disassembleSbpf(code, 0x120, v).map((i) => `${i.mnemonic} ${i.operands}`.trim());

describe('Solana / eBPF programs', () => {
  it('hashes syscall names like the Solana runtime (murmur3)', () => {
    expect(murmur3('sol_log_').toString(16)).toBe('207559bd');
    expect(murmur3('abort').toString(16)).toBe('b6fc1a11');
    expect(murmur3('sol_panic_').toString(16)).toBe('686093bb');
  });

  it('decodes classic (v0) instructions with jump and call targets', () => {
    const code = bytes(`
      18010000 50010000 00000000 00000000
      b7020000 04000000
      79130800 00000000
      15010100 00000000
      85100000 01000000
      95000000 00000000
      95000000 00000000`);
    expect(text(code)).toEqual(['lddw r1, 0x150', 'mov64 r2, 0x4', 'ldxdw r3, [r1+0x8]', 'jeq r1, 0x0, 0x150', 'call 0x158', 'exit', 'exit']);
  });

  it('decodes v2 (moved memory instructions, PQR) and v3 (32-bit jumps)', () => {
    expect(text(bytes('2c210400 00000000'), 2)).toEqual(['ldxb r1, [r2+0x4]']);
    expect(text(bytes('9f210000 00000000'), 2)).toEqual(['stxdw [r1+0x0], r2']);
    expect(text(bytes('56010000 07000000'), 2)).toEqual(['udiv64 r1, 0x7']);
    expect(text(bytes('16010200 05000000'), 3)).toEqual(['jeq32 r1, 0x5, 0x138']);
    expect(text(bytes('16010200 05000000'), 0)[0]).toMatch(/^unknown/);
  });

  it('decodes kernel eBPF atomics and helper calls', () => {
    const k = (h: string) => disassembleSbpf(bytes(h), 0, -1).map((i) => `${i.mnemonic} ${i.operands}`.trim());
    expect(k('db1af8ff 00000000')).toEqual(['atomic_add64 [r10-0x8], r1']);
    expect(k('db1af8ff 01000000')).toEqual(['atomic_fetch_add64 [r10-0x8], r1']);
    expect(k('db1af8ff f1000000')).toEqual(['atomic_cmpxchg64 [r10-0x8], r1']);
    expect(k('85000000 01000000')).toEqual(['call bpf_map_lookup_elem']);
  });

  it('turns Rust symbol names back into paths', () => {
    expect(demangleRust('_ZN4core3fmt5write17h0123456789abcdefE')).toBe('core::fmt::write');
    expect(demangleRust('_ZN67_$LT$solana_program..pubkey..Pubkey$u20$as$u20$core..fmt..Debug$GT$3fmt17h0123456789abcdefE')).toBe('<solana_program::pubkey::Pubkey as core::fmt::Debug>::fmt');
  });

  // SPL Token 3.4.0 as released: its 25 "Instruction: …" names are exactly the msg! lines in token/program/src/processor.rs
  // at tag token-v3.4.0, and every panic location of its own source points at a real line.
  it.skipIf(!existsSync(D + 'solana/spl_token-3.4.0.so'))('reads SPL Token 3.4.0', () => {
    const r = readSbpf(new Uint8Array(readFileSync(D + 'solana/spl_token-3.4.0.so')), { listing: true });
    expect(r.version).toBe('sBPF v0');
    expect(r.unknownInstructions).toBe(0);
    expect([...r.instructionNames].sort()).toEqual(['AmountToUiAmount', 'Approve', 'ApproveChecked', 'Burn', 'BurnChecked', 'CloseAccount', 'FreezeAccount', 'GetAccountDataSize', 'InitializeAccount', 'InitializeAccount2', 'InitializeAccount3', 'InitializeImmutableOwner', 'InitializeMint', 'InitializeMint2', 'InitializeMultisig', 'InitializeMultisig2', 'MintTo', 'MintToChecked', 'Revoke', 'SetAuthority', 'SyncNative', 'ThawAccount', 'Transfer', 'TransferChecked', 'UiAmountToAmount']);
    expect(r.syscalls.find((s) => s.name === 'sol_log_')?.calls).toBe(29);
    expect(r.panicLocations).toContainEqual({ file: 'token/program/src/instruction.rs', line: 502, column: 26 });
    const addrs = new Set(r.listing!.map((i) => i.address));
    expect(r.listing!.filter((i) => i.target !== undefined && (i.kind === 'branch' || i.kind === 'jump' || i.kind === 'call') && !addrs.has(i.target))).toEqual([]);
  });

  // The Associated Token Account program is not stripped: without its symbols, File Lens must still find every function
  // the symbol table lists, at the same address and with the same size.
  it.skipIf(!existsSync(D + 'solana/spl_associated_token_account-1.1.3.so'))('finds every function of a program without its symbols', () => {
    const b = new Uint8Array(readFileSync(D + 'solana/spl_associated_token_account-1.1.3.so'));
    const withSyms = readSbpf(b), without = readSbpf(b, { symbols: false });
    const fromSymtab = withSyms.symbols.filter((s) => s.kind === 'function' && s.defined && !s.dynamic);
    expect(new Set(fromSymtab.map((s) => s.value)).size).toBe(171);
    const found = new Map(without.functions.map((f) => [f.address, f.size]));
    expect(fromSymtab.filter((s) => found.get(s.value) !== s.size)).toEqual([]);
    expect(without.functions.length).toBe(171);
  });

  it.skipIf(!existsSync(D + 'solana/spl_stake_pool-1.0.0.so'))('reads security.txt', () => {
    const r = readSbpf(new Uint8Array(readFileSync(D + 'solana/spl_stake_pool-1.0.0.so')));
    expect(r.securityTxt).toMatchObject({ name: 'SPL Stake Pool', source_release: 'stake-pool-v1.0.0', policy: 'https://github.com/solana-labs/solana-program-library/blob/master/SECURITY.md' });
  });

  // anza-xyz/sbpf test programs: v3 static syscalls (murmur3 of the name in the call) and relative calls.
  it.skipIf(!existsSync(D + 'solana/sbpf-tests/syscall_static.so'))('reads sBPF v3 programs', () => {
    const r = readSbpf(new Uint8Array(readFileSync(D + 'solana/sbpf-tests/syscall_static.so')), { listing: true });
    expect(r.version).toBe('sBPF v3');
    expect(r.listing!.find((i) => i.kind === 'syscall')?.operands).toBe(murmur3('log').toString(16).replace(/^/, '0x'));
    const v0 = readSbpf(new Uint8Array(readFileSync(D + 'solana/sbpf-tests/relative_call_sbpfv0.so')), { listing: true });
    const v3 = readSbpf(new Uint8Array(readFileSync(D + 'solana/sbpf-tests/relative_call.so')), { listing: true });
    expect(v3.listing!.map((i) => i.mnemonic)).toEqual(v0.listing!.map((i) => i.mnemonic));
  });

  // cilium/ebpf test object: global_fn calls static_fn, global_fn2 and global_fn3; xdp_prog looks up its maps.
  it.skipIf(!existsSync(D + 'ebpf/loader-el.elf'))('reads a Linux kernel eBPF object', () => {
    const r = readSbpf(new Uint8Array(readFileSync(D + 'ebpf/loader-el.elf')), { listing: true });
    expect(r.kind).toBe('linux-ebpf');
    expect(r.license).toBe('MIT');
    expect(r.unknownInstructions).toBe(0);
    const fn = r.functions.find((f) => f.name === 'global_fn')!;
    expect(r.listing!.filter((i) => i.address >= fn.address && i.address < fn.address + fn.size && i.kind === 'call').map((i) => i.operands)).toEqual(['static_fn', 'global_fn2', 'global_fn3']);
    expect(r.listing!.some((i) => i.operands === 'r1, address of hash_map')).toBe(true);
  });
});
