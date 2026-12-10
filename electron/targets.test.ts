import { describe, expect, it } from 'vitest';
import { createServer } from 'http';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { inspectPath, inspectUrl, normaliseUrl } from './targets';
import { identifyFile, identifyFolder, identifyWebsite } from '../src/core/triage';

async function idPath(p: string) {
  const r = await inspectPath(p);
  if (r.kind !== 'file') throw new Error('not a file');
  return { r, t: identifyFile({ name: r.name, size: r.size, head: r.head, zipEntries: r.zipEntries }) };
}

// Real files on this machine; each test is skipped where the file is missing.
const real = (p: string) => (existsSync(p) ? it : it.skip);

describe('identify real files', () => {
  real('/usr/bin/ls')('Linux program', async () => {
    const { t } = await idPath('/usr/bin/ls');
    expect(t.kind).toBe('elf-exe');
    expect(t.facts.find((f) => f.label === 'CPU')?.value).toBe('x86-64');
    expect(t.facts.find((f) => f.label === 'Loader')?.value).toMatch(/ld-linux/);
  });
  real('/usr/lib/x86_64-linux-gnu/libz.so.1')('Linux shared library', async () => {
    expect((await idPath('/usr/lib/x86_64-linux-gnu/libz.so.1')).t.kind).toBe('elf-shared');
  });
  const nativeDll = '/tmp/craft-anything-extract-742ed9fad88c4e63/META-INF/native/io_grpc_netty_shaded_netty_tcnative_windows_x86_64.dll';
  real(nativeDll)('native Windows DLL', async () => {
    const { t } = await idPath(nativeDll);
    expect(t.kind).toBe('pe-dll');
    expect(t.label).toBe('Windows library (DLL) (64-bit)');
  });
  const netDll = '/usr/lib/dotnet/sdk/8.0.134/Microsoft.Build.dll';
  real(netDll)('.NET DLL', async () => {
    const { t } = await idPath(netDll);
    expect(t.kind).toBe('dotnet-dll');
    expect(t.facts.find((f) => f.label === 'CPU')?.value).toBe('x86-64 (.NET ReadyToRun, built for Linux)');
  });
  real('/home/r1/Downloads/Cantina_6.40.0.apk')('APK, with its entries listed from the ZIP directory', async () => {
    const { r, t } = await idPath('/home/r1/Downloads/Cantina_6.40.0.apk');
    expect(r.sha256).toBe('f602d407ac5895786680cebb3f46de8164282a95095e3eddc399db675e5787b0');
    expect(r.zipEntries?.length).toBe(6536);
    expect(t.kind).toBe('apk');
    expect(t.inspector).toBe('apk');
    expect(t.facts.find((f) => f.label === 'DEX files')?.value).toBe('7');
  });
  real('/opt/re-tools/vineflower-1.12.0.jar')('JAR', async () => {
    expect((await idPath('/opt/re-tools/vineflower-1.12.0.jar')).t.kind).toBe('jar');
  });
  const asar = '/home/r1/general-work/filelens-dev/node_modules/electron/dist/resources/default_app.asar';
  real(asar)('Electron .asar', async () => { expect((await idPath(asar)).t.kind).toBe('asar'); });
  const wasm = '/home/r1/.config/google-chrome/WasmTtsEngine/20261110.1/bindings_main.wasm';
  real(wasm)('WebAssembly', async () => { expect((await idPath(wasm)).t.kind).toBe('wasm'); });
  const pyc = '/home/r1/models/__pycache__/library_proxy.cpython-312.pyc';
  real(pyc)('compiled Python', async () => { expect((await idPath(pyc)).t.kind).toBe('pyc'); });
});

describe('identify more real file types', () => {
  const cases: Array<[string, string, string]> = [
    ['Word document', '/home/r1/job-search/base resume.docx', 'office-docx'],
    ['Excel workbook', '/home/r1/.codex/plugins/cache/openai-curated-remote/openai-templates/0.1.1/skills/artifact-template-analytics-dashboard/assets/reference.xlsx', 'office-xlsx'],
    ['Debian package', '/home/r1/Downloads/google-chrome-stable_current_amd64.deb', 'deb'],
    ['MP4 video', '/home/r1/Downloads/Cooking.mp4', 'video'],
    ['MP3 audio', '/home/r1/tools/whisper.cpp/samples/jfk.mp3', 'audio'],
    ['TrueType font', '/usr/share/fonts-droid-fallback/truetype/DroidSansFallback.ttf', 'font'],
    ['WOFF2 font', '/home/r1/job-search/career-ops/fonts/dm-sans-latin.woff2', 'font'],
    ['RPM package', '/home/r1/.cache/electron-builder/fpm@2.1.4/fpm-1.17.0-ruby-3.4.3-linux-amd64-1nk0v/ruby-3.4.3-portable/gems/gems/arr-pm-0.0.12/spec/fixtures/example-1.0-1.x86_64.rpm', 'rpm'],
    ['OpenDocument', '/usr/share/cups/data/form_english_in.odt', 'opendocument'],
    ['NuGet package', '/home/r1/.dotnet/tools/.store/ilspycmd/9.1.0.7988/ilspycmd/9.1.0.7988/ilspycmd.9.1.0.7988.nupkg', 'nupkg'],
  ];
  for (const [label, path, kind] of cases) {
    real(path)(label, async () => { expect((await idPath(path)).t.kind).toBe(kind); });
  }
});

describe('identify folders', () => {
  const electronDist = '/home/r1/general-work/filelens-dev/node_modules/electron/dist';
  real(electronDist)('Electron app folder', async () => {
    const r = await inspectPath(electronDist);
    if (r.kind !== 'folder') throw new Error('not a folder');
    expect(identifyFolder({ name: r.name, entries: r.entries }).kind).toBe('electron-app');
  });
  it('web project, Unity game and plain folder', () => {
    expect(identifyFolder({ name: 'x', entries: ['package.json', 'index.html', 'src/', 'src/main.tsx'] }).kind).toBe('web-project');
    expect(identifyFolder({ name: 'g', entries: ['Game_Data/', 'Game_Data/il2cpp_data/', 'UnityPlayer.dll'] }).kind).toBe('unity-game');
    expect(identifyFolder({ name: 'f', entries: ['a.txt', 'b.txt', 'c.png'] }).kind).toBe('folder');
  });
  it('lists a folder and refuses nothing it can read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-folder-'));
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'sub', 'a.txt'), 'hello');
    const r = await inspectPath(dir);
    expect(r.kind === 'folder' && r.entries).toEqual(['sub/', 'sub/a.txt']);
  });
});

describe('websites', () => {
  it('normalises addresses and refuses other schemes', () => {
    expect(normaliseUrl('example.com')).toBe('https://example.com/');
    expect(() => normaliseUrl('file:///etc/passwd')).toThrow();
    expect(() => normaliseUrl('javascript:alert(1)')).toThrow();
  });
  it('follows redirects, records them and reads the page', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/') { res.writeHead(301, { location: '/home' }); res.end(); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', server: 'test-server', 'x-frame-options': 'DENY' });
      res.end('<html><head><title>Test Shop</title><meta name="generator" content="WordPress 6.5"></head><body><script src="https://cdn.tracker.example/t.js"></script><script>1</script></body></html>');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    try {
      const w = await inspectUrl(`http://127.0.0.1:${port}/`);
      expect(w.status).toBe(200);
      expect(w.finalUrl).toBe(`http://127.0.0.1:${port}/home`);
      expect(w.redirects).toEqual([`301 http://127.0.0.1:${port}/`]);
      const t = identifyWebsite(w);
      const fact = (l: string) => t.facts.find((f) => f.label === l)?.value;
      expect(fact('Title')).toBe('Test Shop');
      expect(fact('HTTPS')).toMatch(/^NO/);
      expect(fact('Script tags')).toBe('2');
      expect(fact('Scripts from other sites')).toBe('cdn.tracker.example');
      expect(fact('Technology hints')).toContain('WordPress');
      expect(fact('Security headers missing')).not.toContain('x-frame-options');
      expect(fact('Security headers missing')).toContain('content-security-policy');
    } finally {
      server.close();
    }
  });
});
