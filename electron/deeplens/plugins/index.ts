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
import { register } from '../core/plugins';
import { fileFacts } from './file-facts';
import { zipEntries } from './zip-entries';
import { fileLensBridge } from './filelens-bridge';
import { androidManifest } from './android-manifest';
import { nativeLibs } from './native-libs';
import { pythonPackage } from './python-package';
import { androidDecompile } from './android-decompile';
import { secretsScan } from './secrets-scan';
import { sourceCompare } from './source-compare';
import { diskLayout, fileSystem, recoverDeleted, carveFiles } from './disk';
import { hiddenData, ntfsDetail, slackSpace } from './hidden';
import { windowsProgram, windowsScan } from './windows';
import { virusScan, patternScan, adobePackages } from './malware';

let done = false;
export function registerBuiltins(): void {
  if (done) return;
  done = true;
  register(fileFacts);
  register(zipEntries);
  register(androidManifest);
  register(nativeLibs);
  register(pythonPackage);
  register(androidDecompile);
  register(secretsScan);
  register(sourceCompare);
  register(diskLayout);
  register(fileSystem);
  register(recoverDeleted);
  register(carveFiles);
  register(hiddenData);
  register(ntfsDetail);
  register(slackSpace);
  register(windowsProgram);
  register(windowsScan);
  register(virusScan);
  register(patternScan);
  register(adobePackages);
  register(fileLensBridge);
}
