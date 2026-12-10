<!--
============================================================
ORIGINAL SOFTWARE

Creator: Randy Vickers
Software Architect: Randy Vickers
Copyright (c) 2026 Randy Vickers

License: MIT
File Lens is distributed under the MIT License, permitting use,
modification, redistribution, and commercial application, subject to
preservation of the original copyright and license notices; attribution
to File Lens by Randy Vickers is encouraged.
See the LICENSE file.
============================================================
-->

# Deep Lens inside File Lens: proof on real studies

Randy's decision (2026-12-04): Deep Lens becomes part of File Lens, as its own **Deep Lens** tab; prove it by
redoing a real study with the same results. Redone 2026-12-08 on R1 with `filelens deep` (the Deep Lens engine
now built into File Lens), from the read-only copies the original studies kept, with the same recipe
(`release-check`) and settings. Evidence compared by plug-in, operation and observation (ids, times and paths
ignored).

## G-Code full check (`g_code_agent-0.1.0-py3-none-any.whl`, SHA-256 2d4f2887…)

| | Original Deep Lens (2026-12-01) | Inside File Lens (2026-12-08) |
|---|---|---|
| Evidence records | 17 | 21 |
| Same observation | 16 of 17 | 16 |
| Source compare, G-Code commit 8fa4c54 | 28 Python files identical, 0 different | 34 shipped files identical, 0 different |
| File Lens identification | skipped (separate program) | ZIP archive, 70,442 bytes, 39 entries |
| Custody log and file check | custody OK | custody OK (18 entries), file OK |

Same result. The source comparison now counts every shipped file, not only `.py`; the File Lens step runs
inside the study instead of being skipped; one new hidden-data (entropy) record.

## LockWitness 1.0.4 release (`app-release.apk`, SHA-256 1f62785b…)

| | Original | Inside File Lens |
|---|---|---|
| Evidence records | 43 | 46 |
| Same observation | 35 of 43 | 35 |
| Decompiled | 3,435 source files; 61 methods not fully decompiled | 3,435 source files; 61 methods not fully decompiled |
| Manifest, permissions, components, native libraries | 14 + 8 records | identical |
| File Lens identification | skipped | Android app, 159 entries, 1 DEX, 4 native ABIs |
| Custody log and file check | OK | OK (19 entries), file OK |

The 8 differing records all come from one missing input: the build's R8 `mapping.txt`, which the original run
used to rename 3,865 classes back to their source names. It was a build output in a temporary folder that has
since been cleared and is not in the LockWitness repository. Without it the class names stay obfuscated, so the
package grouping and the source comparison (same commit, 8ca488a) match fewer classes. Everything that does not
depend on that file is identical.

## Reproduce

```bash
node dist-agent/filelens.mjs deep new <study-dir> "G-Code full check (redo)"
node dist-agent/filelens.mjs deep add <study-dir> g_code_agent-0.1.0-py3-none-any.whl
node dist-agent/filelens.mjs deep recipe <study-dir> release-check 2d4f2887 --set source-compare.repo=https://github.com/Amishgangsta/G-Code.git
node dist-agent/filelens.mjs deep verify <study-dir>
```

Full test suite at the time (R, 2026-12-08): 131 test files passed, 585 tests passed, 17 skipped, 0 failed.
