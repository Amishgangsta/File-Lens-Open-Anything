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

# Third-party notices

## Puppeteer (`puppeteer-core`, used by `electron/firefoxCapture.ts`)

Drives the person's own Firefox over WebDriver BiDi for Firefox website scans. No browser is downloaded
or bundled. Licensed under the Apache License 2.0 (Copyright Google Inc.); see `node_modules/puppeteer-core/LICENSE`
and https://www.apache.org/licenses/LICENSE-2.0.

## libvorbis (Vorbis setup headers in `src/core/vorbisSetups.ts`)

File Lens carries a table of the Vorbis setup headers that libvorbis's encoder makes for each channel count, sample
rate and quality (made by `scripts/make-vorbis-setups.py`). It uses them to turn the Vorbis sounds in FMOD sound banks
(Unity games) back into normal .ogg files.

```
Copyright (c) 2002-2020, Xiph.org Foundation

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

- Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

- Neither the name of the Xiph.org Foundation nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE FOUNDATION
OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
