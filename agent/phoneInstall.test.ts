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
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { androidInstall } from './engine';

// A stand-in for adb with one phone. It keeps the phone's apps in a file: name=place, one per line.
const dir = mkdtempSync(join(tmpdir(), 'fl-phone-')), cfg = join(dir, 'filelens'), apps = join(dir, 'apps'), log = join(dir, 'log'), was = { ...process.env };
const ADB = `#!/bin/sh
echo "$*" >> "${log}"
case "$*" in
  "devices -l") printf 'List of devices attached\\nPHONE1 device model:Test\\n' ;;
  *"pm list packages -f"*) sed -n 's/^\\([^=]*\\)=\\(.*\\)$/package:\\2=\\1/p' "${apps}" ;;
  *"pm list packages "*) for a; do last=$a; done; n=\${last##* }; sed -n "s/^\\($n.*\\)=.*/package:\\1/p" "${apps}" ;;
  *" install "*) for a; do last=$a; done; sh "$last.does" ;;
  *" uninstall "*) for a; do last=$a; done; grep -v "^$last=" "${apps}" > "${apps}.new"; mv "${apps}.new" "${apps}"; echo Success ;;
  *"unzip -l"*) echo 0 ;;
esac
`;
const file = join(dir, 'game.apk');
/** What the phone does when this file is installed. The file itself is no app at all: opening it fails. */
const phone = (list: string, does: string) => { writeFileSync(apps, list); writeFileSync(`${file}.does`, does); writeFileSync(log, ''); };
const put = (name: string, place: string) => `grep -v "^${name}=" "${apps}" > "${apps}.new"; echo "${name}=${place}" >> "${apps}.new"; mv "${apps}.new" "${apps}"; echo Success\n`;
const refuse = (why: string) => `echo "adb: failed to install game.apk: Failure [${why}]"\n`;
const mode = (m: string) => writeFileSync(join(cfg, 'filelens-settings.json'), JSON.stringify({ readMode: m }));
const install = (o: { replace?: boolean } = {}) => androidInstall([file], { confirmed: true, ...o });

describe.skipIf(process.platform === 'win32')('putting an app on the phone in Clean room', () => {
  beforeAll(() => { mkdirSync(cfg); writeFileSync(join(dir, 'adb'), ADB); chmodSync(join(dir, 'adb'), 0o755); writeFileSync(file, 'not an app'); Object.assign(process.env, { XDG_CONFIG_HOME: dir, HOME: dir, PATH: `${dir}${delimiter}${was.PATH}` }); });
  beforeEach(() => mode('clean'));
  afterAll(() => { for (const k of ['XDG_CONFIG_HOME', 'HOME', 'PATH']) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; rmSync(dir, { recursive: true, force: true }); });

  it('does not open the app: the phone says which one it was', async () => {
    phone('org.other=/data/app/~~a==/org.other-b==/base.apk\n', put('com.game.one', '/data/app/~~x==/com.game.one-y==/base.apk'));
    expect(await install()).toEqual({ serial: 'PHONE1', package: 'com.game.one', removedFirst: false, output: 'Success\n' });
    // An update moves the app to another place on the phone.
    phone('com.game.one=/data/app/~~x==/com.game.one-y==/base.apk\norg.other=/data/app/b/base.apk\n', put('com.game.one', '/data/app/~~z==/com.game.one-z==/base.apk'));
    expect(await install()).toMatchObject({ package: 'com.game.one' });
    // Two at once (the store updated something): File Lens doesn't guess.
    phone('', put('com.game.one', '/data/app/1/base.apk') + put('org.other', '/data/app/2/base.apk')); expect((await install()).package).toBeUndefined();
    mode('deep'); await expect(install()).rejects.toThrow(/zip/i); // Deep opens it
  });

  it('replaces an app signed by somebody else only when asked, by the name in the phone\'s own answer', async () => {
    const other = 'com.game.one=/data/app/x/base.apk\ncom.game.one.extra=/data/app/e/base.apk\n', does = `if grep -q "^com.game.one=" "${apps}"; then ${refuse('INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package com.game.one signatures do not match newer version; ignoring!').trim()}; else ${put('com.game.one', '/data/app/new/base.apk').trim()}; fi\n`;
    phone(other, does); await expect(install()).rejects.toThrow(/^REPLACE_NEEDED: com\.game\.one is installed with a different signature/); expect(readFileSync(apps, 'utf8')).toBe(other);
    expect(await install({ replace: true })).toMatchObject({ package: 'com.game.one', removedFirst: true }); expect(readFileSync(apps, 'utf8')).toBe('com.game.one.extra=/data/app/e/base.apk\ncom.game.one=/data/app/new/base.apk\n');
    expect(readFileSync(log, 'utf8').match(/uninstall .*/g)).toEqual(['uninstall com.game.one']);
  });

  it('removes nothing when the phone does not say which app it is', async () => {
    const newer = 'com.game.one=/data/app/x/base.apk\n';
    for (const why of ['INSTALL_FAILED_VERSION_DOWNGRADE: Downgrade detected: Update version code 1 is older than current 2', 'INSTALL_FAILED_UPDATE_INCOMPATIBLE']) {
      phone(newer, refuse(why)); await expect(install({ replace: true }), why).rejects.toThrow(/doesn't say which app that is.+switch to Deep/); expect(readFileSync(apps, 'utf8')).toBe(newer); expect(readFileSync(log, 'utf8')).not.toContain('uninstall');
    }
    // Anything else the phone says is shown as it is.
    phone(newer, refuse('INSTALL_FAILED_INSUFFICIENT_STORAGE')); await expect(install({ replace: true })).rejects.toThrow(/INSUFFICIENT_STORAGE/);
  });
});
