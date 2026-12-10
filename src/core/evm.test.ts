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
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { disassemble, evmBytes, evmMetadata, keccak256, readEvm, selectorOf } from './evm';

const E = homedir() + '/test-programs/evm/';
const hx = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('Ethereum contracts', () => {
  it('hashes with Keccak-256 and SHA3-256', () => {
    expect(hx(keccak256(''))).toBe('c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
    expect(selectorOf('transfer(address,uint256)')).toBe('a9059cbb');
    expect(hx(keccak256('Transfer(address,address,uint256)'))).toBe('ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef');
    // Same permutation with SHA-3 padding, checked against Python's hashlib at the block edges.
    expect(hx(keccak256('a'.repeat(136), 0x06))).toBe('3fc5559f14db8e453a0a3091edbd2bc25e11528d81c66fa570a4efdcc2695ee1');
    expect(hx(keccak256('', 0x06))).toBe('a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');
  });

  it('reads hex text and disassembles', () => {
    const b = evmBytes(new TextEncoder().encode('0x6080604052600436\n'));
    expect(disassemble(b).map((x) => x.op + (x.arg ? ' ' + x.arg : ''))).toEqual(['PUSH1 80', 'PUSH1 40', 'MSTORE', 'PUSH1 04', 'CALLDATASIZE']);
  });

  it('finds the dispatcher in a hand-made contract', () => {
    // PUSH1 0 CALLDATALOAD PUSH1 e0 SHR DUP1 PUSH4 a9059cbb EQ PUSH2 0020 JUMPI DUP1 PUSH3 fdd58e EQ PUSH2 0030 JUMPI STOP
    const code = '6080604052' + '600035' + '60e01c' + '80' + '63a9059cbb' + '14' + '610020' + '57' + '80' + '62fdd58e' + '14' + '610030' + '57' + '00';
    const r = readEvm(new TextEncoder().encode(code));
    expect(r.functions.map((f) => [f.selector, f.target, f.name])).toEqual([['a9059cbb', 0x20, 'transfer(address,uint256)'], ['00fdd58e', 0x30, undefined]]);
  });

  it('reads Solidity metadata', () => {
    // {"ipfs": h'1220…', "solc": h'000813'} + length
    const cbor = 'a264697066735822' + '1220' + '00'.repeat(32) + '64736f6c6343' + '000813';
    const b = evmBytes(new TextEncoder().encode('00' + cbor + (cbor.length / 2).toString(16).padStart(4, '0')));
    expect(evmMetadata(b)).toMatchObject({ compiler: 'Solidity 0.8.19', ipfs: '1220' + '00'.repeat(32) });
  });

  // OpenZeppelin 4.9.6 (Solidity 0.8.13), 3.4.2 (0.6.12) and Uniswap v2 core (0.5.16), as published on npm with their
  // ABIs: the selectors found must be exactly the ABI's functions, with the right payable flag, from both the deploy
  // code and the runtime code. Uniswap's pair also matches REA/EVMole's selectors and entry offsets.
  const sig = (t: { type: string; components?: { type: string }[] }): string => (t.type.startsWith('tuple') ? `(${(t.components ?? []).map((c) => sig(c)).join(',')})${t.type.slice(5)}` : t.type);
  for (const dir of ['oz/package/build/contracts', 'oz3/package/build/contracts', 'uni/package/build']) {
    it.skipIf(!existsSync(E + dir))(`matches every ABI in ${dir}`, () => {
      const bad: string[] = [];
      let n = 0;
      for (const f of readdirSync(E + dir).filter((x) => x.endsWith('.json') && x !== 'Combined-Json.json')) {
        const d = JSON.parse(readFileSync(E + dir + '/' + f, 'utf8'));
        const run: string = d.deployedBytecode?.object ?? d.deployedBytecode ?? d.evm?.deployedBytecode?.object;
        const dep: string = d.bytecode?.object ?? d.bytecode ?? d.evm?.bytecode?.object;
        if (!run || run.replace(/^0x/, '').length < 10 || /__/.test(run)) continue;
        n++;
        const want = new Map((d.abi as { type: string; name: string; inputs: { type: string }[]; stateMutability?: string; payable?: boolean }[]).filter((x) => x.type === 'function')
          .map((x) => [selectorOf(`${x.name}(${x.inputs.map(sig).join(',')})`), x.stateMutability ? x.stateMutability === 'payable' : !!x.payable]));
        for (const code of [run, dep]) {
          const r = readEvm(new TextEncoder().encode(code));
          const got = new Map(r.functions.map((x) => [x.selector, x.payable]));
          if (got.size !== want.size || [...want].some(([k, p]) => !got.has(k) || (got.get(k) !== undefined && got.get(k) !== p))) bad.push(f);
        }
      }
      expect(n).toBeGreaterThan(5);
      expect(bad).toEqual([]);
    });
  }

  it.skipIf(!existsSync(E + 'UniswapV2Pair.runtime.hex'))('reads Uniswap v2 pair like REA/EVMole', () => {
    const r = readEvm(new Uint8Array(readFileSync(E + 'UniswapV2Pair.runtime.hex')));
    expect(r.functions.length).toBe(27);
    expect(r.functions.find((f) => f.selector === '022c0d9f')).toMatchObject({ target: 446, name: 'swap(uint256,uint256,address,bytes)' });
    expect(r.metadata).toMatchObject({ compiler: 'Solidity 0.5.16', swarm: '7dca18479e58487606bf70c79e44d8dee62353c9ee6d01f9a9d70885b8765f22' });
    expect(r.events.map((e) => e.name)).toContain('Sync(uint112,uint112)');
    expect(r.callsOut.map((c) => c.name)).toEqual(['feeTo()']);
    expect(r.features.some((f) => f.startsWith('PUSH0'))).toBe(false);
  });
});
