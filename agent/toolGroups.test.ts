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
import { allTools } from './mcp';
import { GROUPS, GUIDES, groupOf, guideSearch } from './toolGroups';

describe('tool groups and guides', () => {
  const tools = allTools(); const names = new Set(tools.map((t) => t.name));
  it('puts every tool in a group, with no unknown names in the guides', () => {
    const counts: Record<string, number> = {}; for (const t of tools) counts[groupOf(t.name)] = (counts[groupOf(t.name)] ?? 0) + 1;
    for (const g of GROUPS) expect(counts[g.id], g.id).toBeGreaterThan(0);
    // every tool is matched by a group's rule (falling into "other" only by its rule)
    for (const t of tools) expect(GROUPS.some((g) => g.match.test(t.name)), t.name).toBe(true);
    expect(counts.essentials).toBeLessThan(40);
    for (const g of GUIDES) for (const step of g.steps) for (const m of step.matchAll(/filelens_[a-z0-9_]+/g)) expect(names.has(m[0]), `${g.id}: ${m[0]}`).toBe(true);
  });
  it('searches the guides', () => {
    expect(guideSearch('save file')[0].id).toBe('save-file');
    expect(() => guideSearch(' ')).toThrow();
  });
});
