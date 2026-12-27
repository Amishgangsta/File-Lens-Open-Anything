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

# File Lens public release checklist

Copy this list into the release record. Record the version, commit, tag, date, reviewer and platforms. For each check, link the evidence or explain why it does not apply. Keep private test data out of the public record.

## 1. Check the source and license

- [ ] Start from a clean checkout of the intended public base. Apply the reviewed changes once. Inspect the staged file list and run `git diff --cached --check`.
- [ ] Confirm the root LICENSE, package metadata, README, badges, new and edited File Lens headers, and release notes all agree on MIT. Check for contradictory proprietary restrictions. Preserve third-party licenses and review [third-party notices](THIRD-PARTY.md).
- [ ] Check the version in the manifest, lockfile, desktop UI, CLI, MCP startup and newly generated evidence. Opening older evidence must preserve its identity.
- [ ] Exclude private paths, credentials, personal recordings, game images, test outputs and unrelated projects. Check the packaged files too. List optional integrations and their prerequisites. Releasing File Lens does not publish PlainSight.
- [ ] Match README claims to visible features in the candidate. Describe platform limits, external tools, account requirements and the difference between simulated and live checks.

## 2. Test the candidate

- [ ] Record Node, npm and OS versions. Install locked dependencies in a clean environment. Run `npm run typecheck`, `npm test` and `npm run electron:build`. Save logs and investigate failed suites, including failures before tests were collected.
- [ ] Account for each skip. Install missing test tools locally where practical. Use authorized samples mounted read-only in isolation. Document substitutions and what each can establish. Run presence and absence checks separately where needed.
- [ ] Report passes, failures and skips for each platform and run. Deduplicate test identities across reruns. Never add overlapping totals or represent cumulative coverage as one clean run.
- [ ] Read the actual test logs even when CI is green. The macOS workflow can continue after test failures. Separate missing tools and OS assumptions from unexplained failures. Fix release blockers or withhold the affected build. Clearly label any experimental package and disclose unresolved results.
- [ ] Exercise changed workflows with representative inputs. Check HAR fidelity, redirects, report generation, error handling, external viewer behavior with and without the viewer, and AI provider selection and disagreement handling. Keep original evidence unchanged.

### Language verification

- [ ] Run the catalog coverage test. Review new labels in English, German and Spanish, including narrow windows, light and dark modes, keyboard access and missing translations. Get native-speaker review before removing the preview label.
- [ ] Verify automatic selection, regional variants, English fallback, manual overrides and persistence after restart. Switch languages with a study open.
- [ ] Generate an Application report in another language. Compare raw data, URLs, step targets and evidence IDs. Verify all Joint Analysis prompts request the chosen language and respect the approval protocol. Record whether the models were simulated.
- [ ] Check localized guides, installation instructions and the published version against each package.

## 3. Build and inspect each download

- [ ] Build from the exact release commit using fresh output directories. Verify the remote tag resolves to the tested commit. Rebuild and repeat affected checks if the source changes.
- [ ] **Linux** — Launch both the AppImage and Debian app in isolation. Check the window, bundled agent version, a sample input and screenshot capture. Record the window manager. Distinguish extraction from FUSE mounting and package installation.
- [ ] **AppImage updates** — Run `python3 scripts/linux_release.py verify`. Upload the `.AppImage.zsync` file beside the AppImage without renaming either one, because the update address contains the name.
- [ ] **Windows** — Inspect the installer payload and architecture. Check signing status. Record native installation, launch, sample opening and uninstall results or mark them untested.
- [ ] **macOS** — Confirm the workflow checked out the intended ref. Test archive integrity, app version, executable permissions, architecture and bundled agent. Record signing, notarization and native GUI results for Apple silicon and Intel separately.
- [ ] Compare packaged app and agent files to their matching build outputs. Verify filenames, versions and architecture labels. Record what was actually tested on each platform.

## 4. Publish and verify

- [ ] Draft the release with installation instructions, limitations and test results. Include only the intended artifacts. Generate SHA256SUMS.txt from the final downloads after all packaging and signing.
- [ ] Compare every uploaded GitHub asset name, size and SHA-256 digest with the local file, including the checksum manifest. If a digest is unavailable, download the asset and hash it. Resolve discrepancies before publishing.
- [ ] Publish the verified draft. Confirm its public URL, tag, asset count and latest or prerelease status. Download the checksum manifest without authentication, compare it with the local copy and check the download links.
- [ ] Archive the release record, logs and hashes. Keep the previous release available. If a published package is wrong, document the issue and issue a corrected version without moving the existing tag.
