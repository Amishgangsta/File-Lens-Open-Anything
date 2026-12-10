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
 * Ethereum (EVM) contract bytecode: deploy code or runtime code, raw or hex. Finds the compiler metadata at the end
 * (Solidity version, IPFS or Swarm hash), every public function selector and where the dispatcher sends it, which
 * functions refuse payments, known function and event names (selectors computed with File Lens's own Keccak-256),
 * other contracts' functions it calls, and a full instruction listing. Nothing is run. Written from the Ethereum
 * yellow paper's instruction list and Solidity's published metadata format.
 */

// ---------- Keccak-256 (the pre-standard SHA-3 padding Ethereum uses) ----------
const RC = [
  [0x00000001, 0x00000000], [0x00008082, 0x00000000], [0x0000808a, 0x80000000], [0x80008000, 0x80000000], [0x0000808b, 0x00000000], [0x80000001, 0x00000000],
  [0x80008081, 0x80000000], [0x00008009, 0x80000000], [0x0000008a, 0x00000000], [0x00000088, 0x00000000], [0x80008009, 0x00000000], [0x8000000a, 0x00000000],
  [0x8000808b, 0x00000000], [0x0000008b, 0x80000000], [0x00008089, 0x80000000], [0x00008003, 0x80000000], [0x00008002, 0x80000000], [0x00000080, 0x80000000],
  [0x0000800a, 0x00000000], [0x8000000a, 0x80000000], [0x80008081, 0x80000000], [0x00008080, 0x80000000], [0x80000001, 0x00000000], [0x80008008, 0x80000000],
];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];

function keccakF(lo: Uint32Array, hi: Uint32Array) {
  const cl = new Uint32Array(5), ch = new Uint32Array(5), bl = new Uint32Array(25), bh = new Uint32Array(25);
  for (let r = 0; r < 24; r++) {
    for (let x = 0; x < 5; x++) { cl[x] = lo[x] ^ lo[x + 5] ^ lo[x + 10] ^ lo[x + 15] ^ lo[x + 20]; ch[x] = hi[x] ^ hi[x + 5] ^ hi[x + 10] ^ hi[x + 15] ^ hi[x + 20]; }
    for (let x = 0; x < 5; x++) {
      const a = (x + 4) % 5, b = (x + 1) % 5;
      const dl = cl[a] ^ ((cl[b] << 1) | (ch[b] >>> 31)), dh = ch[a] ^ ((ch[b] << 1) | (cl[b] >>> 31));
      for (let y = 0; y < 25; y += 5) { lo[x + y] ^= dl; hi[x + y] ^= dh; }
    }
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) {
      const i = x + 5 * y, j = y + 5 * ((2 * x + 3 * y) % 5), n = ROT[i];
      let l = lo[i], h = hi[i];
      if (n >= 32) { const t = l; l = h; h = t; }
      const m = n % 32;
      bl[j] = m ? (l << m) | (h >>> (32 - m)) : l; bh[j] = m ? (h << m) | (l >>> (32 - m)) : h;
    }
    for (let x = 0; x < 5; x++) for (let y = 0; y < 25; y += 5) {
      lo[x + y] = bl[x + y] ^ (~bl[(x + 1) % 5 + y] & bl[(x + 2) % 5 + y]);
      hi[x + y] = bh[x + y] ^ (~bh[(x + 1) % 5 + y] & bh[(x + 2) % 5 + y]);
    }
    lo[0] ^= RC[r][0]; hi[0] ^= RC[r][1];
  }
}

/** pad 0x01 = Keccak-256 (Ethereum); 0x06 = standard SHA3-256 (used to check this code against other tools). */
export function keccak256(data: Uint8Array | string, pad = 0x01): Uint8Array {
  const msg = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const rate = 136, lo = new Uint32Array(25), hi = new Uint32Array(25);
  const padded = new Uint8Array(Math.ceil((msg.length + 1) / rate) * rate);
  padded.set(msg); padded[msg.length] ^= pad; padded[padded.length - 1] ^= 0x80;
  const v = new DataView(padded.buffer);
  for (let o = 0; o < padded.length; o += rate) {
    for (let i = 0; i < rate / 8; i++) { lo[i] ^= v.getUint32(o + i * 8, true); hi[i] ^= v.getUint32(o + i * 8 + 4, true); }
    keccakF(lo, hi);
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) { ov.setUint32(i * 8, lo[i], true); ov.setUint32(i * 8 + 4, hi[i], true); }
  return out;
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export const selectorOf = (signature: string) => hex(keccak256(signature).subarray(0, 4));

// ---------- known names ----------
const FUNCTIONS = [
  'totalSupply()', 'balanceOf(address)', 'transfer(address,uint256)', 'transferFrom(address,address,uint256)', 'approve(address,uint256)', 'allowance(address,address)',
  'name()', 'symbol()', 'decimals()', 'increaseAllowance(address,uint256)', 'decreaseAllowance(address,uint256)', 'mint(address,uint256)', 'burn(uint256)', 'burnFrom(address,uint256)',
  'permit(address,address,uint256,uint256,uint8,bytes32,bytes32)', 'nonces(address)', 'DOMAIN_SEPARATOR()', 'PERMIT_TYPEHASH()', 'eip712Domain()',
  'ownerOf(uint256)', 'safeTransferFrom(address,address,uint256)', 'safeTransferFrom(address,address,uint256,bytes)', 'setApprovalForAll(address,bool)', 'isApprovedForAll(address,address)',
  'getApproved(uint256)', 'tokenURI(uint256)', 'baseURI()', 'tokenByIndex(uint256)', 'tokenOfOwnerByIndex(address,uint256)', 'supportsInterface(bytes4)',
  'safeTransferFrom(address,address,uint256,uint256,bytes)', 'safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)', 'balanceOfBatch(address[],uint256[])', 'uri(uint256)',
  'owner()', 'renounceOwnership()', 'transferOwnership(address)', 'pendingOwner()', 'acceptOwnership()',
  'hasRole(bytes32,address)', 'getRoleAdmin(bytes32)', 'grantRole(bytes32,address)', 'revokeRole(bytes32,address)', 'renounceRole(bytes32,address)', 'DEFAULT_ADMIN_ROLE()',
  'getRoleMember(bytes32,uint256)', 'getRoleMemberCount(bytes32)', 'paused()', 'pause()', 'unpause()',
  'upgradeTo(address)', 'upgradeToAndCall(address,bytes)', 'implementation()', 'admin()', 'changeAdmin(address)', 'proxiableUUID()', 'initialize()',
  'getReserves()', 'token0()', 'token1()', 'factory()', 'swap(uint256,uint256,address,bytes)', 'sync()', 'skim(address)', 'mint(address)', 'burn(address)',
  'price0CumulativeLast()', 'price1CumulativeLast()', 'kLast()', 'MINIMUM_LIQUIDITY()', 'initialize(address,address)', 'getPair(address,address)', 'allPairs(uint256)',
  'allPairsLength()', 'createPair(address,address)', 'feeTo()', 'feeToSetter()', 'setFeeTo(address)', 'setFeeToSetter(address)', 'WETH()', 'deposit()', 'withdraw(uint256)',
  'multicall(bytes[])', 'execute(address,uint256,bytes)', 'onERC721Received(address,address,uint256,bytes)', 'onERC1155Received(address,address,uint256,uint256,bytes)',
  'onERC1155BatchReceived(address,address,uint256[],uint256[],bytes)', 'cap()', 'snapshot()', 'delegate(address)', 'delegates(address)', 'getVotes(address)', 'getPastVotes(address,uint256)',
  'getPastTotalSupply(uint256)', 'checkpoints(address,uint32)', 'numCheckpoints(address)', 'clock()', 'CLOCK_MODE()', 'asset()', 'totalAssets()', 'convertToShares(uint256)',
  'convertToAssets(uint256)', 'maxDeposit(address)', 'previewDeposit(uint256)', 'deposit(uint256,address)', 'maxMint(address)', 'previewMint(uint256)', 'mint(uint256,address)',
  'maxWithdraw(address)', 'previewWithdraw(uint256)', 'withdraw(uint256,address,address)', 'maxRedeem(address)', 'previewRedeem(uint256)', 'redeem(uint256,address,address)',
  'flashLoan(address,address,uint256,bytes)', 'maxFlashLoan(address)', 'flashFee(address,uint256)', 'royaltyInfo(uint256,uint256)', 'version()', 'decimals()',
];
const EVENTS = [
  'Transfer(address,address,uint256)', 'Approval(address,address,uint256)', 'ApprovalForAll(address,address,bool)', 'OwnershipTransferred(address,address)',
  'TransferSingle(address,address,address,uint256,uint256)', 'TransferBatch(address,address,address,uint256[],uint256[])', 'URI(string,uint256)',
  'RoleGranted(bytes32,address,address)', 'RoleRevoked(bytes32,address,address)', 'RoleAdminChanged(bytes32,bytes32,bytes32)', 'Paused(address)', 'Unpaused(address)',
  'Upgraded(address)', 'AdminChanged(address,address)', 'Initialized(uint8)', 'Initialized(uint64)', 'Swap(address,uint256,uint256,uint256,uint256,address)', 'Sync(uint112,uint112)',
  'Mint(address,uint256,uint256)', 'Burn(address,uint256,uint256,address)', 'PairCreated(address,address,address,uint256)', 'Deposit(address,address,uint256,uint256)',
  'Withdraw(address,address,address,uint256,uint256)', 'DelegateChanged(address,address,address)', 'DelegateVotesChanged(address,uint256,uint256)', 'Snapshot(uint256)',
];
let NAMES: Map<string, string> | undefined, EVNAMES: Map<string, string> | undefined;
const names = () => (NAMES ??= new Map(FUNCTIONS.map((f) => [selectorOf(f), f])));
const evnames = () => (EVNAMES ??= new Map(EVENTS.map((e) => [hex(keccak256(e)), e])));

// ---------- instructions ----------
const OPS: Record<number, string> = {
  0x00: 'STOP', 0x01: 'ADD', 0x02: 'MUL', 0x03: 'SUB', 0x04: 'DIV', 0x05: 'SDIV', 0x06: 'MOD', 0x07: 'SMOD', 0x08: 'ADDMOD', 0x09: 'MULMOD', 0x0a: 'EXP', 0x0b: 'SIGNEXTEND',
  0x10: 'LT', 0x11: 'GT', 0x12: 'SLT', 0x13: 'SGT', 0x14: 'EQ', 0x15: 'ISZERO', 0x16: 'AND', 0x17: 'OR', 0x18: 'XOR', 0x19: 'NOT', 0x1a: 'BYTE', 0x1b: 'SHL', 0x1c: 'SHR', 0x1d: 'SAR',
  0x20: 'KECCAK256', 0x30: 'ADDRESS', 0x31: 'BALANCE', 0x32: 'ORIGIN', 0x33: 'CALLER', 0x34: 'CALLVALUE', 0x35: 'CALLDATALOAD', 0x36: 'CALLDATASIZE', 0x37: 'CALLDATACOPY',
  0x38: 'CODESIZE', 0x39: 'CODECOPY', 0x3a: 'GASPRICE', 0x3b: 'EXTCODESIZE', 0x3c: 'EXTCODECOPY', 0x3d: 'RETURNDATASIZE', 0x3e: 'RETURNDATACOPY', 0x3f: 'EXTCODEHASH',
  0x40: 'BLOCKHASH', 0x41: 'COINBASE', 0x42: 'TIMESTAMP', 0x43: 'NUMBER', 0x44: 'PREVRANDAO', 0x45: 'GASLIMIT', 0x46: 'CHAINID', 0x47: 'SELFBALANCE', 0x48: 'BASEFEE',
  0x49: 'BLOBHASH', 0x4a: 'BLOBBASEFEE', 0x50: 'POP', 0x51: 'MLOAD', 0x52: 'MSTORE', 0x53: 'MSTORE8', 0x54: 'SLOAD', 0x55: 'SSTORE', 0x56: 'JUMP', 0x57: 'JUMPI', 0x58: 'PC',
  0x59: 'MSIZE', 0x5a: 'GAS', 0x5b: 'JUMPDEST', 0x5c: 'TLOAD', 0x5d: 'TSTORE', 0x5e: 'MCOPY', 0x5f: 'PUSH0',
  0xa0: 'LOG0', 0xa1: 'LOG1', 0xa2: 'LOG2', 0xa3: 'LOG3', 0xa4: 'LOG4', 0xf0: 'CREATE', 0xf1: 'CALL', 0xf2: 'CALLCODE', 0xf3: 'RETURN', 0xf4: 'DELEGATECALL', 0xf5: 'CREATE2',
  0xfa: 'STATICCALL', 0xfd: 'REVERT', 0xfe: 'INVALID', 0xff: 'SELFDESTRUCT',
};
for (let i = 1; i <= 32; i++) OPS[0x5f + i] = `PUSH${i}`;
for (let i = 1; i <= 16; i++) { OPS[0x7f + i] = `DUP${i}`; OPS[0x8f + i] = `SWAP${i}`; }

export interface EvmInstruction { pc: number; op: string; arg?: string }
export function disassemble(code: Uint8Array): EvmInstruction[] {
  const out: EvmInstruction[] = [];
  for (let pc = 0; pc < code.length;) {
    const b = code[pc], name = OPS[b] ?? `UNKNOWN_0x${b.toString(16).padStart(2, '0')}`;
    if (b >= 0x60 && b <= 0x7f) { const n = b - 0x5f; out.push({ pc, op: name, arg: hex(code.subarray(pc + 1, pc + 1 + n)).padEnd(n * 2, '0') }); pc += 1 + n; }
    else { out.push({ pc, op: name }); pc++; }
  }
  return out;
}

// ---------- metadata (CBOR at the end, Solidity / Vyper) ----------
export interface EvmMetadata { compiler?: string; ipfs?: string; swarm?: string; experimental?: boolean; bytes: number }
function readCbor(b: Uint8Array): Record<string, unknown> | undefined {
  let p = 0;
  const len = (ai: number) => { if (ai < 24) return ai; if (ai === 24) return b[p++]; if (ai === 25) { const x = (b[p] << 8) | b[p + 1]; p += 2; return x; } throw new Error('long'); };
  const item = (): unknown => {
    const ib = b[p++], mt = ib >> 5, ai = ib & 31;
    if (mt === 0) return len(ai);
    if (mt === 2) { const n = len(ai); const s = b.subarray(p, p + n); p += n; return s; }
    if (mt === 3) { const n = len(ai); const s = new TextDecoder().decode(b.subarray(p, p + n)); p += n; return s; }
    if (mt === 4) { const n = len(ai); return Array.from({ length: n }, item); }
    if (mt === 5) { const n = len(ai); const o: Record<string, unknown> = {}; for (let i = 0; i < n; i++) { const k = item(); o[String(k)] = item(); } return o; }
    if (mt === 7) return ai === 20 ? false : ai === 21 ? true : null;
    throw new Error('cbor type');
  };
  try { const o = item(); return p === b.length && o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : undefined; } catch { return undefined; }
}
export function evmMetadata(code: Uint8Array): EvmMetadata | undefined {
  if (code.length < 4) return undefined;
  const n = (code[code.length - 2] << 8) | code[code.length - 1];
  if (n < 6 || n + 2 > code.length) return undefined;
  const m = readCbor(code.subarray(code.length - 2 - n, code.length - 2));
  if (!m) return undefined;
  const v = m.solc;
  const compiler = v instanceof Uint8Array && v.length === 3 ? `Solidity ${v[0]}.${v[1]}.${v[2]}` : typeof v === 'string' ? `Solidity ${v}` : Array.isArray(m.vyper) ? `Vyper ${(m.vyper as number[]).join('.')}` : undefined;
  const bin = (k: string) => (m[k] instanceof Uint8Array ? hex(m[k] as Uint8Array) : undefined);
  return { compiler, ipfs: bin('ipfs'), swarm: bin('bzzr1') ?? bin('bzzr0'), experimental: m.experimental === true || undefined, bytes: n + 2 };
}

// ---------- the report ----------
/** Four-byte values that look like selectors but are error encodings or masks. */
const NOT_FUNCTIONS = new Set(['08c379a0', '4e487b71', 'ffffffff', '00000000']);
export interface EvmFunction { selector: string; target: number; name?: string; payable?: boolean }
export interface EvmReport {
  kind: 'deploy code' | 'runtime code'; library: boolean; bytes: number; embeddedContractAt?: number; dataBytes: number; runtime?: { offset: number; bytes: number };
  metadata?: EvmMetadata; functions: EvmFunction[]; rejectsPaymentsEverywhere: boolean;
  events: { topic: string; name?: string }[]; callsOut: { selector: string; name?: string }[];
  features: string[]; instructions: number; error?: string;
}

/** Bytes from a file: raw bytecode, or text holding hex (with or without 0x). */
export function evmBytes(b: Uint8Array): Uint8Array {
  const t = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 64))).trim();
  if (/^(0x)?[0-9a-fA-F]+$/.test(t)) {
    const s = new TextDecoder('latin1').decode(b).trim().replace(/^0x/, '').replace(/\s+/g, '');
    if (/^[0-9a-fA-F]*$/.test(s) && s.length % 2 === 0) return Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
  }
  return b;
}

export function looksLikeEvm(b: Uint8Array): boolean {
  const c = evmBytes(b);
  return c.length > 10 && ((c[0] === 0x60 && c[1] === 0x80 && c[2] === 0x60 && c[3] === 0x40) || (c[0] === 0x60 && c[2] === 0x60 && c[4] === 0x52));
}

export function readEvm(input: Uint8Array): EvmReport {
  const all = evmBytes(input);
  // Deploy code returns the runtime with CODECOPY … RETURN; the runtime is the second "PUSH1 0x80 PUSH1 0x40 MSTORE"
  // that follows a RETURN INVALID (0xf3 0xfe) in Solidity's output.
  let code = all, kind: EvmReport['kind'] = 'runtime code', runtime: EvmReport['runtime'];
  for (let i = 1; i + 5 < all.length; i++) {
    if (all[i - 1] === 0xf3 && all[i] === 0xfe && all[i + 1] === 0x60 && all[i + 2] === 0x80 && all[i + 3] === 0x60 && all[i + 4] === 0x40) {
      const head = disassemble(all.subarray(0, i + 1));
      // Deploy code copies the runtime out and returns it; it never reads call data (a contract that carries another
      // contract's deploy code, like a factory, does).
      if (head.some((x) => x.op === 'CODECOPY') && head.at(-1)?.op === 'INVALID' && !head.some((x) => x.op === 'CALLDATALOAD')) {
        kind = 'deploy code';
        // The runtime ends at its own metadata block: the first place where a 2-byte length points back to valid
        // CBOR. Constructor arguments, or other contracts the constructor creates, can follow it.
        const rest = all.subarray(i + 1);
        let end = rest.length;
        // Exact length from the copy itself: PUSH len, DUP1, PUSH offset, PUSH 0, CODECOPY (offset = where the runtime starts).
        let exact: number | undefined;
        for (let k = 4; k < head.length; k++) {
          if (head[k].op !== 'CODECOPY') continue;
          const [l, d, o, z] = [head[k - 4], head[k - 3], head[k - 2], head[k - 1]];
          if (l.arg && d.op === 'DUP1' && o.arg && (z.op === 'PUSH0' || z.arg !== undefined) && parseInt(o.arg, 16) === i + 1) exact = parseInt(l.arg, 16);
        }
        if (exact && exact <= rest.length) end = exact;
        else for (let e = 24; e <= rest.length; e++) {
          const n = (rest[e - 2] << 8) | rest[e - 1];
          if (n >= 6 && n <= 200 && e - 2 - n >= 0 && rest[e - 2 - n] >= 0xa1 && rest[e - 2 - n] <= 0xa5 && evmMetadata(rest.subarray(0, e))) { end = e; break; }
        }
        code = rest.subarray(0, end); runtime = { offset: i + 1, bytes: end };
      }
      break;
    }
  }
  // A library's deploy stub copies out a runtime that starts PUSH20 <zero address> ADDRESS EQ; the zero address is
  // filled in with the library's own address when it is deployed.
  if (kind === 'runtime code') {
    for (let i = 1; i + 23 < all.length && i < 200; i++) {
      if (all[i] === 0x73 && all[i + 21] === 0x30 && all[i + 22] === 0x14 && all.subarray(i + 1, i + 21).every((x) => x === 0)
        && disassemble(all.subarray(0, i)).some((x) => x.op === 'CODECOPY')) { kind = 'deploy code'; code = all.subarray(i); runtime = { offset: i, bytes: code.length }; break; }
    }
  }
  const metadata = evmMetadata(code);
  // A Solidity library starts by checking it is not called directly: PUSH20 <its address> ADDRESS EQ.
  const library = code[0] === 0x73 && code[21] === 0x30 && code[22] === 0x14;
  let body = metadata ? code.subarray(0, code.length - metadata.bytes) : code;
  // Code that carries another contract (a factory) has it after its own code: INVALID, then PUSH1 0x80 PUSH1 0x40 MSTORE.
  let embedded: number | undefined;
  for (let i = 1; i + 5 < body.length; i++) if (body[i - 1] === 0xfe && body[i] === 0x60 && body[i + 1] === 0x80 && body[i + 2] === 0x60 && body[i + 3] === 0x40 && body[i + 4] === 0x52) { embedded = i; break; }
  if (embedded !== undefined) body = body.subarray(0, embedded);
  let ins = disassemble(body);
  // Data (text, tables) can follow the code after its last INVALID; it is data if it holds bytes that are not instructions.
  const lastInvalid = ins.map((x) => x.op).lastIndexOf('INVALID');
  let dataBytes = 0;
  if (lastInvalid > 0 && ins.slice(lastInvalid + 1).some((x) => x.op.startsWith('UNKNOWN'))) { dataBytes = body.length - ins[lastInvalid].pc - 1; ins = ins.slice(0, lastInvalid + 1); }
  const at = new Map(ins.map((x, i) => [x.pc, i]));
  const functions: EvmFunction[] = [];
  const seen = new Set<string>();
  const firstLoad = ins.findIndex((x) => x.op === 'CALLDATALOAD');
  // A CALLVALUE check before the selector is read means no function accepts payments.
  const everywhere = firstLoad > 0 && ins.slice(0, firstLoad).some((x, i, a) => x.op === 'CALLVALUE' && a.slice(i + 1, i + 5).some((y) => y.op === 'JUMPI'));
  for (let i = 0; i < ins.length; i++) {
    const x = ins[i];
    // Selectors are pushed without leading zero bytes, so 00fdd58e is a PUSH3.
    if (!/^PUSH[34]$/.test(x.op) || !x.arg || i < firstLoad) continue;
    const sel = x.arg.padStart(8, '0');
    if (NOT_FUNCTIONS.has(sel)) continue;
    // PUSH4 sel, EQ, PUSHn dest, JUMPI   (also with the selector compared the other way round)
    const w = ins.slice(i + 1, i + 5).map((y) => y.op);
    const eq = w[0] === 'EQ' ? 0 : w[0]?.startsWith('DUP') && w[1] === 'EQ' ? 1 : -1;
    if (eq < 0) continue;
    const push = ins[i + 2 + eq], jumpi = ins[i + 3 + eq];
    if (!push?.op.startsWith('PUSH') || jumpi?.op !== 'JUMPI' || !push.arg) continue;
    if (seen.has(sel)) continue;
    seen.add(sel);
    const target = parseInt(push.arg, 16);
    const j = at.get(target);
    let payable: boolean | undefined;
    if (everywhere || library) payable = false;
    else if (j !== undefined && ins[j].op === 'JUMPDEST') payable = !(ins[j + 1]?.op === 'CALLVALUE' && ins.slice(j + 2, j + 6).some((y) => y.op === 'JUMPI'));
    functions.push({ selector: sel, target, name: names().get(sel), payable });
  }
  const events: EvmReport['events'] = [], callsOut: EvmReport['callsOut'] = [];
  const evSeen = new Set<string>(), outSeen = new Set<string>();
  for (const x of ins) {
    if (x.op === 'PUSH32' && x.arg && !evSeen.has(x.arg)) { const n = evnames().get(x.arg); if (n) { evSeen.add(x.arg); events.push({ topic: x.arg, name: n }); } }
    if (x.op === 'PUSH4' && x.arg && !seen.has(x.arg) && !outSeen.has(x.arg) && !NOT_FUNCTIONS.has(x.arg)) { outSeen.add(x.arg); callsOut.push({ selector: x.arg, name: names().get(x.arg) }); }
  }
  const has = (op: string) => ins.some((x) => x.op === op);
  const features = [
    has('DELEGATECALL') && 'DELEGATECALL (runs other code in its own storage: proxy or library)', has('SELFDESTRUCT') && 'SELFDESTRUCT', has('CREATE') && 'CREATE (makes contracts)',
    has('CREATE2') && 'CREATE2 (makes contracts at predictable addresses)', has('CALL') && 'CALL (calls other contracts or sends ether)', has('STATICCALL') && 'STATICCALL (reads other contracts)',
    has('TSTORE') && 'transient storage (TSTORE)', has('PUSH0') && 'PUSH0 (Shanghai or later)', has('MCOPY') && 'MCOPY (Cancun or later)',
  ].filter((x): x is string => !!x);
  return {
    kind, library, bytes: all.length, runtime, embeddedContractAt: embedded, dataBytes, metadata, functions, rejectsPaymentsEverywhere: everywhere, events,
    callsOut: callsOut.filter((c) => c.name), features, instructions: ins.length,
  };
}
