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
 * Downloads the latest jadx CLI zip from GitHub releases and extracts it to
 * vendor/jadx/. Skips if already present. Run before electron:build.
 */
import https from 'https';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VENDOR_DIR = path.join(__dirname, '..', 'vendor');
const JADX_DIR = path.join(VENDOR_DIR, 'jadx');
const MARKER = path.join(JADX_DIR, 'bin', 'jadx.bat');

if (fs.existsSync(MARKER)) {
  console.log('jadx already present — skipping download.');
  process.exit(0);
}

function get(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'FileLens-Builder' } }, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        return get(res.headers.location).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}

async function main() {
  console.log('Fetching latest jadx release info from GitHub…');
  const info = JSON.parse(
    (await get('https://api.github.com/repos/skylot/jadx/releases/latest')).toString()
  );

  // jadx-X.X.X.zip — the CLI zip, not jadx-gui-*.zip
  const asset = info.assets.find((a) => /^jadx-[\d.]+\.zip$/.test(a.name));
  if (!asset) throw new Error('Could not find jadx CLI zip in release assets.');

  const sizeMB = (asset.size / 1024 / 1024).toFixed(1);
  console.log(`Downloading ${asset.name} (${sizeMB} MB)…`);

  fs.mkdirSync(VENDOR_DIR, { recursive: true });
  const zipPath = path.join(VENDOR_DIR, asset.name);
  const data = await get(asset.browser_download_url);
  fs.writeFileSync(zipPath, data);
  console.log('Download complete.');

  console.log('Extracting to vendor/jadx/…');
  fs.mkdirSync(JADX_DIR, { recursive: true });

  if (process.platform === 'win32') {
    execSync(
      `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${JADX_DIR}' -Force"`,
      { stdio: 'inherit' }
    );
  } else {
    execSync(`unzip -o "${zipPath}" -d "${JADX_DIR}"`, { stdio: 'inherit' });
  }

  // Some jadx zips extract into a single subdirectory — flatten if so
  const entries = fs.readdirSync(JADX_DIR);
  if (
    entries.length === 1 &&
    fs.statSync(path.join(JADX_DIR, entries[0])).isDirectory()
  ) {
    const sub = path.join(JADX_DIR, entries[0]);
    for (const f of fs.readdirSync(sub)) {
      fs.renameSync(path.join(sub, f), path.join(JADX_DIR, f));
    }
    fs.rmSync(sub, { recursive: true });
  }

  fs.rmSync(zipPath);
  console.log(`jadx ${info.tag_name} ready at vendor/jadx/`);
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exit(1);
});
