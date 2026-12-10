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
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib';
import JSZip from 'jszip';
import pako from 'pako';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiSurface, filterEntries, jsonOutline, maskHeader, maskUrl, pathTemplate, readWebRecording, summariseRecording, webRecordingFormat, type Decoder } from './netrec';

const decoder: Decoder = (e, b) => (e === 'br' ? new Uint8Array(brotliDecompressSync(b)) : undefined);
const enc = new TextEncoder();

describe('web recordings: helpers', () => {
  it('makes path templates, JSON outlines and masks secrets', () => {
    expect(pathTemplate('/api/users/42/orders/3f2a9c1e-1b2c-4d5e-8f90-1234567890ab')).toBe('/api/users/{n}/orders/{uuid}');
    expect(pathTemplate('/files/deadbeefcafe1234/x')).toBe('/files/{hex}/x');
    expect(jsonOutline({ id: 1, name: 'x', tags: ['a', 'b'], deep: { ok: true, none: null } })).toBe('{id: number, name: string, tags: [string, …], deep: {ok: boolean, none: null}}');
    expect(maskHeader('Authorization', 'Bearer abc.def')).toBe('Bearer •••(7)');
    expect(maskHeader('Set-Cookie', 'sid=abc123; HttpOnly; Path=/')).toBe('sid=•••(6); HttpOnly; Path=/');
    expect(maskHeader('Cookie', 'a=1; b=22')).toBe('a=•••(1); b=•••(2)');
    expect(maskHeader('Accept', '*/*')).toBe('*/*');
    expect(maskUrl('https://x.test/a?q=cats&api_key=SECRET')).toBe('https://x.test/a?q=cats&api_key=•••(6)');
  });
});

// ── mitmproxy: its own Python writes the flows and says what is in them; mitmdump writes the HAR ──
const venv = join(homedir(), '.local/share/pipx/venvs/mitmproxy/bin/python');
const mitmdump = join(homedir(), '.local/bin/mitmdump');
const haveMitm = existsSync(venv) && existsSync(mitmdump);
const MAKE_FLOWS = String.raw`
import sys, json, gzip, brotli
from mitmproxy.test import tflow
from mitmproxy import io, http
out = sys.argv[1]
flows = []
def add(method, url, status, body, ctype, extra=(), req_body=b'', req_headers=()):
    f = tflow.tflow(resp=True)
    f.request = http.Request.make(method, url, req_body, dict(req_headers))
    f.request.timestamp_start = 1796470000.0 + len(flows); f.request.timestamp_end = f.request.timestamp_start + 0.01
    f.response = http.Response.make(status, b'', {'Content-Type': ctype, **dict(extra)})
    f.response.raw_content = body
    f.response.timestamp_start = f.request.timestamp_start + 0.02; f.response.timestamp_end = f.request.timestamp_start + 0.05
    flows.append(f)
add('GET', 'http://shop.test/', 200, b'<html>hi</html>', 'text/html', [('Set-Cookie', 'sid=abc; HttpOnly')])
add('GET', 'https://shop.test/app.js', 200, gzip.compress(b'console.log(1);' * 50), 'application/javascript', [('Content-Encoding', 'gzip')])
add('GET', 'https://shop.test/api/users/42?fields=name', 200, json.dumps({'id': 42, 'name': 'A', 'tags': ['x']}).encode(), 'application/json')
add('GET', 'https://shop.test/api/users/7', 200, json.dumps({'id': 7, 'name': 'B', 'tags': []}).encode(), 'application/json')
add('POST', 'https://shop.test/api/orders', 201, b'{"ok":true}', 'application/json', req_body=b'{"item":5,"qty":2}', req_headers=[('Content-Type', 'application/json'), ('Authorization', 'Bearer t0ken')])
add('GET', 'https://cdn.test/logo.png', 200, b'\x89PNG\r\n\x1a\n' + bytes(range(256)), 'image/png')
try:
    add('GET', 'https://shop.test/big.txt', 200, brotli.compress(b'brotli body ' * 30), 'text/plain', [('Content-Encoding', 'br')])
except Exception:
    pass
e = tflow.tflow(err=True); e.request = http.Request.make('GET', 'https://down.test/x', b''); e.response = None; flows.append(e)
with open(out, 'wb') as fh:
    w = io.FlowWriter(fh)
    for f in flows: w.add(f)
said = []
with open(out, 'rb') as fh:
    for f in io.FlowReader(fh).stream():
        said.append({'method': f.request.method, 'url': f.request.url, 'status': f.response.status_code if f.response else None, 'body': f.response.content.hex() if f.response and f.response.content is not None else None, 'req': f.request.content.hex() if f.request.content else '', 'error': f.error.msg if f.error else None})
print(json.dumps(said))
`;
describe.skipIf(!haveMitm)('web recordings: mitmproxy flows and its HAR', () => {
  let dir = ''; let said: { method: string; url: string; status: number | null; body: string | null; req: string; error: string | null }[] = [];
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'fl-netrec-'));
    writeFileSync(join(dir, 'make.py'), MAKE_FLOWS);
    const r = spawnSync(venv, ['-I', join(dir, 'make.py'), join(dir, 'f.mitm')], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    said = JSON.parse(r.stdout);
    const h = spawnSync(mitmdump, ['-q', '-n', '-r', join(dir, 'f.mitm'), '--set', `hardump=${join(dir, 'f.har')}`], { encoding: 'utf8', timeout: 60000 });
    if (h.status !== 0) throw new Error(h.stderr);
  }, 90000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reads every flow the same as mitmproxy, bodies decoded', async () => {
    const b = new Uint8Array(readFileSync(join(dir, 'f.mitm')));
    expect(webRecordingFormat(b, 'f.mitm')).toBe('mitmproxy');
    const rec = await readWebRecording(b, 'f.mitm', { decoder });
    expect(rec.entries.length).toBe(said.length);
    rec.entries.forEach((e, i) => {
      const w = said[i];
      expect([e.method, e.url, e.status ?? null, e.error ?? null]).toEqual([w.method, w.url, w.status, w.error]);
      if (w.body !== null) expect(Buffer.from(e.resBody!.bytes!).toString('hex')).toBe(w.body);
      expect(Buffer.from(e.reqBody?.bytes ?? new Uint8Array()).toString('hex')).toBe(w.req);
      expect(e.source).toMatch(/^flow \d+ \(bytes \d+–\d+\)$/);
    });
    expect(rec.entries[1].resBody!.wireSize).toBeLessThan(rec.entries[1].resBody!.size);
  });

  it('reads mitmproxy\'s own HAR export the same way, and groups the API', async () => {
    const b = new Uint8Array(readFileSync(join(dir, 'f.har')));
    expect(webRecordingFormat(b, 'f.har')).toBe('har');
    const rec = await readWebRecording(b, 'f.har');
    expect(rec.creator).toMatch(/^mitmproxy /);
    // mitmdump keeps the failed request too, with status 0
    expect(rec.entries.map((e) => [e.method, e.url, e.status])).toEqual(said.map((s) => [s.method, s.url, s.status ?? 0]));
    expect(summariseRecording(rec).failed.map((f) => f.url)).toEqual(['https://down.test/x']);
    const api = apiSurface(rec.entries);
    const users = api.find((r) => r.template === '/api/users/{n}')!;
    expect(users).toMatchObject({ method: 'GET', origin: 'https://shop.test', kind: 'api', count: 2, queryKeys: ['fields'], responseOutline: '{id: number, name: string, tags: [string]}' });
    expect(api.find((r) => r.method === 'POST')!.requestOutline).toBe('{item: number, qty: number}');
    const s = summariseRecording(rec);
    expect(s.auth).toEqual([{ host: 'shop.test', header: 'Authorization', value: 'Bearer •••(5)', entry: 5 }]);
    expect(s.cookies[0]).toMatchObject({ host: 'shop.test', name: 'sid', flags: 'HttpOnly' });
    expect(filterEntries(rec.entries, 'type:api status:2xx').length).toBe(3);
    expect(filterEntries(rec.entries, 'host:cdn').map((e) => e.path)).toEqual(['/logo.png']);
  });
});

// ── Fiddler SAZ (built here to Fiddler's layout) ──
it('reads a Fiddler .saz: sessions, chunked + gzip bodies, timers, process', async () => {
  const zip = new JSZip();
  const body = pako.gzip(enc.encode('{"hello":"world"}'));
  const chunked = Buffer.concat([Buffer.from(`${body.length.toString(16)}\r\n`), Buffer.from(body), Buffer.from('\r\n0\r\n\r\n')]);
  zip.file('raw/01_c.txt', 'GET https://api.test/v1/items/99 HTTP/1.1\r\nHost: api.test\r\nCookie: a=1\r\n\r\n');
  zip.file('raw/01_s.txt', Buffer.concat([Buffer.from('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Encoding: gzip\r\nTransfer-Encoding: chunked\r\n\r\n'), chunked]));
  zip.file('raw/01_m.xml', '<?xml version="1.0" encoding="utf-8"?><Session SID="1" BitFlags="0"><SessionTimers ClientConnected="2026-12-05T07:00:00.0000000-05:00" ClientBeginRequest="2026-12-05T07:00:00.1000000-05:00" FiddlerBeginRequest="2026-12-05T07:00:00.1100000-05:00" ServerGotRequest="2026-12-05T07:00:00.1200000-05:00" ServerBeginResponse="2026-12-05T07:00:00.3200000-05:00" ServerDoneResponse="2026-12-05T07:00:00.3500000-05:00" ClientBeginResponse="2026-12-05T07:00:00.3600000-05:00" ClientDoneResponse="2026-12-05T07:00:00.4000000-05:00" DNSTime="5" TCPConnectTime="12" HTTPSHandshakeTime="30" /><PipeInfo /><SessionFlags><SessionFlag N="x-clientip" V="::ffff:127.0.0.1" /><SessionFlag N="x-hostip" V="203.0.113.9" /><SessionFlag N="x-processinfo" V="game:4242" /><SessionFlag N="ui-comments" V="login &amp; save" /></SessionFlags></Session>');
  zip.file('raw/02_c.txt', 'CONNECT api.test:443 HTTP/1.1\r\nHost: api.test:443\r\n\r\n');
  zip.file('raw/02_s.txt', 'HTTP/1.1 200 Connection Established\r\n\r\n');
  zip.file('raw/03_c.txt', 'POST /login HTTP/1.1\r\nHost: old.test\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 15\r\n\r\nuser=a&pass=bcd');
  zip.file('_index.htm', '<html><body>Fiddler v5.0.20211 session archive</body></html>');
  zip.file('[Content_Types].xml', '<Types/>');
  const b = await zip.generateAsync({ type: 'uint8array' });
  const rec = await readWebRecording(b, 'x.saz');
  expect(rec.format).toBe('Fiddler SAZ'); expect(rec.creator).toBe('Fiddler 5.0.20211');
  const [a, c, d] = rec.entries;
  expect(a).toMatchObject({ method: 'GET', url: 'https://api.test/v1/items/99', status: 200, serverIp: '203.0.113.9', clientIp: '127.0.0.1', process: 'game:4242', time: 300, timings: { dns: 5, connect: 12, ssl: 30, send: 10, wait: 200, receive: 30 } });
  expect(a.resBody!.text).toBe('{"hello":"world"}'); expect(a.producer).toEqual({ 'ui-comments': 'login & save' }); expect(a.source).toBe('raw/01_c.txt, raw/01_s.txt, raw/01_m.xml (session 1)');
  expect(c).toMatchObject({ method: 'CONNECT', protocol: 'tunnel', host: 'api.test' });
  expect(d).toMatchObject({ method: 'POST', url: 'http://old.test/login' }); expect(d.reqBody!.text).toBe('user=a&pass=bcd');
  expect(summariseRecording(rec).processes).toEqual(['game:4242']);
});

// ── qlog (JSON with traces, and JSON-SEQ) ──
it('reads qlog: QUIC connection facts and HTTP/3 requests per stream', async () => {
  const ev = (time: number, name: string, data: object) => ({ time, name, data });
  const events = [
    ev(0, 'transport:connection_started', { src_ip: '10.0.0.2', src_port: 50000, dst_ip: '198.51.100.7', dst_port: 443, ip_version: 'ipv4' }),
    ev(1, 'transport:version_information', { chosen_version: '00000001' }),
    ev(2, 'transport:packet_sent', { header: { packet_type: 'initial', packet_number: 0 }, raw: { length: 1252 } }),
    ev(30, 'transport:packet_received', { header: { packet_type: 'initial', packet_number: 0 }, raw: { length: 1200 } }),
    ev(31, 'transport:parameters_set', { owner: 'remote', alpn: 'h3' }),
    ev(40, 'http:frame_created', { stream_id: 0, length: 30, frame: { frame_type: 'headers', headers: [{ name: ':method', value: 'GET' }, { name: ':scheme', value: 'https' }, { name: ':authority', value: 'q.test' }, { name: ':path', value: '/data/5' }] } }),
    ev(41, 'transport:packet_sent', { header: { packet_type: '1RTT' }, raw: { length: 80 } }),
    ev(70, 'http:frame_parsed', { stream_id: 0, length: 20, frame: { frame_type: 'headers', headers: [{ name: ':status', value: '200' }, { name: 'content-type', value: 'application/json' }] } }),
    ev(71, 'http:frame_parsed', { stream_id: 0, length: 512, frame: { frame_type: 'data' } }),
    ev(72, 'transport:packet_received', { header: { packet_type: '1RTT' }, raw: { length: 600 } }),
    ev(80, 'recovery:packet_lost', { header: { packet_number: 3 } }),
    ev(90, 'transport:connection_closed', { owner: 'local', connection_code: 0, reason: 'done' }),
  ];
  const j = { qlog_format: 'JSON', qlog_version: '0.3', title: 'aioquic test', traces: [{ vantage_point: { type: 'client' }, common_fields: { ODCID: 'aabbccdd', reference_time: 1796470000000 }, events }] };
  const b = enc.encode(JSON.stringify(j));
  expect(webRecordingFormat(b, 'c.qlog')).toBe('qlog');
  const rec = await readWebRecording(b, 'c.qlog');
  expect(rec.quic![0]).toMatchObject({ vantage: 'client', odcid: 'aabbccdd', local: '10.0.0.2:50000', remote: '198.51.100.7:443', version: '00000001', alpn: 'h3', packetsSent: 2, packetsReceived: 2, bytesSent: 1332, bytesReceived: 1800, lost: 1, closed: 'local 0 done', requests: 1 });
  expect(rec.entries[0]).toMatchObject({ method: 'GET', url: 'https://q.test/data/5', status: 200, httpVersion: 'HTTP/3', time: 31, start: 1796470000040, source: 'traces[0] stream 0' });
  expect(rec.entries[0].resBody!.size).toBe(512);
  const seq = `\u001e${JSON.stringify({ qlog_version: '0.4', qlog_format: 'JSON-SEQ', trace: { vantage_point: { type: 'server' }, common_fields: { group_id: 'g1' } } })}\n${events.map((e) => `\u001e${JSON.stringify(e)}\n`).join('')}`;
  const rec2 = await readWebRecording(enc.encode(seq), 's.sqlog');
  expect(rec2.quic![0]).toMatchObject({ vantage: 'server', odcid: 'g1', requests: 1 }); expect(rec2.version).toBe('0.4');
});

// ── Playwright trace ZIP (built here to the trace layout) ──
it('reads a Playwright trace: actions with times and errors, console, network with saved bodies', async () => {
  const zip = new JSZip(); const L = (o: object[]) => o.map((x) => JSON.stringify(x)).join('\n');
  zip.file('trace.trace', L([
    { type: 'context-options', version: 8, browserName: 'chromium', platform: 'linux', wallTime: 1796470000000, monotonicTime: 100, sdkLanguage: 'javascript', title: 'login test', options: { viewport: { width: 1280, height: 720 } } },
    { type: 'before', callId: 'call@1', startTime: 110, class: 'Frame', method: 'goto', params: { url: 'https://app.test/' }, pageId: 'page@1' },
    { type: 'after', callId: 'call@1', endTime: 410 },
    { type: 'before', callId: 'call@2', startTime: 420, title: 'Fill "password"', params: { selector: '#pw', value: 'hunter2' } },
    { type: 'after', callId: 'call@2', endTime: 430 },
    { type: 'before', callId: 'call@3', startTime: 440, apiName: 'locator.click', params: { selector: 'text=Go' } },
    { type: 'after', callId: 'call@3', endTime: 5440, error: { message: 'Timeout 5000ms exceeded.\nCall log: …' } },
    { type: 'console', messageType: 'error', text: 'Failed to load', time: 500, location: { url: 'https://app.test/app.js', lineNumber: 3 } },
    { type: 'screencast-frame', pageId: 'page@1', sha1: 'aa.jpeg', width: 800, height: 600, timestamp: 200 },
  ]));
  zip.file('trace.network', L([{ type: 'resource-snapshot', snapshot: { startedDateTime: '2026-12-05T12:00:00.100Z', time: 50, request: { method: 'GET', url: 'https://app.test/api/me', httpVersion: 'HTTP/2', headers: [{ name: 'authorization', value: 'Bearer xyz' }], queryString: [], cookies: [] }, response: { status: 200, statusText: '', httpVersion: 'HTTP/2', headers: [], cookies: [], content: { size: 13, mimeType: 'application/json', _sha1: 'abc123.json' } }, timings: { send: 1, wait: 40, receive: 9 } } }]));
  zip.file('resources/abc123.json', '{"me":"test"}');
  zip.file('resources/aa.jpeg', new Uint8Array([0xff, 0xd8, 0xff]));
  const b = await zip.generateAsync({ type: 'uint8array' });
  const rec = await readWebRecording(b, 'trace.zip');
  expect(rec.format).toBe('Playwright trace');
  expect(rec.trace).toMatchObject({ browser: 'chromium', platform: 'linux', title: 'login test', viewport: '1280×720', screenshots: 1 });
  expect(rec.actions!.map((a) => [a.title, a.time, a.error ?? ''])).toEqual([['Frame.goto', 300, ''], ['Fill "password"', 10, ''], ['locator.click', 5000, 'Timeout 5000ms exceeded.']]);
  expect(rec.actions![0].start).toBe(1796470000010); expect(rec.actions![1].params).toBe('selector=#pw, value=hunter2');
  expect(rec.console![0]).toMatchObject({ type: 'error', text: 'Failed to load', where: 'https://app.test/app.js:3' });
  expect(rec.entries[0]).toMatchObject({ url: 'https://app.test/api/me', status: 200, source: 'trace.network line 1' });
  expect(rec.entries[0].resBody!.text).toBe('{"me":"test"}');
});

it('undoes brotli with the given decoder and says so when it cannot', async () => {
  const br = brotliCompressSync(Buffer.from('hello brotli'));
  const har = { log: { version: '1.2', creator: { name: 't', version: '1' }, entries: [] } };
  expect(webRecordingFormat(enc.encode(JSON.stringify(har)), 'x.json')).toBe('har');
  const { makeBody } = await import('./netrec');
  expect(makeBody(new Uint8Array(br), [['Content-Encoding', 'br'], ['Content-Type', 'text/plain']], decoder).text).toBe('hello brotli');
  expect(makeBody(new Uint8Array(br), [['Content-Encoding', 'br'], ['Content-Type', 'text/plain']]).note).toMatch(/br-compressed/);
});
