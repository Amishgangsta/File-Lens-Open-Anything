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
import { describe, expect, it } from 'vitest';
import { demangleCpp } from './itanium';

// Expected strings are GNU c++filt's output for the same names.
const CASES: [string, string][] = [
  ['_Z20kDequantizeBlockwiseI13__nv_bfloat16Li512ELi64ELi8ELi2EEvPfPhS1_PT_ii', 'void kDequantizeBlockwise<__nv_bfloat16, 512, 64, 8, 2>(float*, unsigned char*, float*, __nv_bfloat16*, int, int)'],
  ['_ZNKSs12find_last_ofERKSsm', 'std::basic_string<char, std::char_traits<char>, std::allocator<char> >::find_last_of(std::basic_string<char, std::char_traits<char>, std::allocator<char> > const&, unsigned long) const'],
  ['_ZN15QIPAddressUtils8parseIp6ERA16_hPK5QCharS4_', 'QIPAddressUtils::parseIp6(unsigned char (&) [16], QChar const*, QChar const*)'],
  ['_ZN4llvm10AccelTableINS_20DWARF5AccelTableDataEE7addNameIJRKmRKSt9nullopt_tRKNS_5dwarf3TagEjbEEEvNS_23DwarfStringPoolEntryRefEDpOT_', 'void llvm::AccelTable<llvm::DWARF5AccelTableData>::addName<unsigned long const&, std::nullopt_t const&, llvm::dwarf::Tag const&, unsigned int, bool>(llvm::DwarfStringPoolEntryRef, unsigned long const&, std::nullopt_t const&, llvm::dwarf::Tag const&, unsigned int&&, bool&&)'],
  ['_ZZ18kQuantizeBlockwiseI13__nv_bfloat16Li1024ELi4ELi0ELi0EEvPfPT_S1_PhS1_iiE7THREADS', 'kQuantizeBlockwise<__nv_bfloat16, 1024, 4, 0, 0>(float*, __nv_bfloat16*, float*, unsigned char*, float*, int, int)::THREADS'],
  ['_ZGTtNSt11logic_errorC1EPKc', 'transaction clone for std::logic_error::logic_error(char const*)'],
  ['_ZN3cub11EmptyKernelIvEEvv', 'void cub::EmptyKernel<void>()'],
  ['_ZNSt6vectorIiSaIiEE9push_backERKi', 'std::vector<int, std::allocator<int> >::push_back(int const&)'],
  ['_ZTVSt9exception', 'vtable for std::exception'],
  ['_ZplRK1AS1_.constprop.0', 'operator+(A const&, A const&) [clone .constprop.0]'],
];

describe('C++ demangling (Itanium ABI)', () => {
  it.each(CASES)('%s', (m, want) => expect(demangleCpp(m)).toBe(want));
  it('leaves names it cannot read unchanged', () => {
    expect(demangleCpp('main')).toBe('main');
    expect(demangleCpp('_Z3fooI')).toBe('_Z3fooI');
  });
});
