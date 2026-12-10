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
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterPackets, isCapture, readCapture, summariseCapture } from './pcap';

// ── a small capture builder (File Lens's own, for the tests) ──
const be16 = (n: number) => [n >> 8 & 255, n & 255];
const be32 = (n: number) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const ipv4 = (s: string) => s.split('.').map(Number);
const text = (s: string) => Array.from(new TextEncoder().encode(s));
const MAC_A = [2, 0, 0, 0, 0, 0xa], MAC_B = [2, 0, 0, 0, 0, 0xb];
const eth = (type: number, payload: number[], src = MAC_A, dst = MAC_B) => [...dst, ...src, ...be16(type), ...payload];
const ip = (src: string, dst: string, proto: number, payload: number[]) => [0x45, 0, ...be16(20 + payload.length), 0, 1, 0x40, 0, 64, proto, 0, 0, ...ipv4(src), ...ipv4(dst), ...payload];
const udp = (sp: number, dp: number, payload: number[]) => [...be16(sp), ...be16(dp), ...be16(8 + payload.length), 0, 0, ...payload];
const tcp = (sp: number, dp: number, seq: number, ack: number, flags: number, payload: number[] = []) => [...be16(sp), ...be16(dp), ...be32(seq), ...be32(ack), 0x50, flags, ...be16(64240), 0, 0, 0, 0, ...payload];
const name = (n: string) => [...n.split('.').flatMap((l) => [l.length, ...text(l)]), 0];
const dnsQuery = (id: number, n: string) => [...be16(id), 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, ...name(n), 0, 1, 0, 1];
const dnsAnswer = (id: number, n: string, addr: string) => [...be16(id), 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0, ...name(n), 0, 1, 0, 1, 0xc0, 12, 0, 1, 0, 1, ...be32(300), 0, 4, ...ipv4(addr)];
function clientHello(sni: string): number[] {
  const ext = (t: number, d: number[]) => [...be16(t), ...be16(d.length), ...d];
  const host = text(sni);
  const exts = [...ext(0, [...be16(host.length + 3), 0, ...be16(host.length), ...host]), ...ext(16, [...be16(12), 2, ...text('h2'), 8, ...text('http/1.1')]), ...ext(43, [6, 0x3a, 0x3a, 3, 4, 3, 3])];
  const body = [3, 3, ...new Array(32).fill(7), 0, ...be16(4), 0x13, 1, 0x13, 2, 1, 0, ...be16(exts.length), ...exts];
  const hs = [1, ...be32(body.length).slice(1), ...body];
  return [0x16, 3, 1, ...be16(hs.length), ...hs];
}
function serverHello(): number[] {
  const exts = [0, 43, 0, 2, 3, 4];
  const body = [3, 3, ...new Array(32).fill(9), 0, 0x13, 1, 0, ...be16(exts.length), ...exts];
  const hs = [2, ...be32(body.length).slice(1), ...body];
  return [0x16, 3, 3, ...be16(hs.length), ...hs];
}
const C = '192.168.1.10', S = '93.184.216.34', R = '192.168.1.1', T = '151.101.1.1';
const get = text('GET /index.html HTTP/1.1\r\nHost: example.com\r\nUser-Agent: FL-test/1.0\r\n\r\n');
const ok = text('HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 5\r\n\r\nhello');
const ch = clientHello('files.example.org');
const frames: number[][] = [
  eth(0x0806, [0, 1, 8, 0, 6, 4, 0, 1, ...MAC_A, ...ipv4(C), 0, 0, 0, 0, 0, 0, ...ipv4(R)], MAC_A, [255, 255, 255, 255, 255, 255]),
  eth(0x0800, ip(C, R, 17, udp(40000, 53, dnsQuery(0x1234, 'example.com')))),
  eth(0x0800, ip(R, C, 17, udp(53, 40000, dnsAnswer(0x1234, 'example.com', S))), MAC_B, MAC_A),
  eth(0x0800, ip(C, S, 6, tcp(50000, 80, 1000, 0, 0x02))),
  eth(0x0800, ip(S, C, 6, tcp(80, 50000, 5000, 1001, 0x12)), MAC_B, MAC_A),
  eth(0x0800, ip(C, S, 6, tcp(50000, 80, 1001, 5001, 0x10))),
  eth(0x0800, ip(C, S, 6, tcp(50000, 80, 1001, 5001, 0x18, get))),
  eth(0x0800, ip(S, C, 6, tcp(80, 50000, 5001, 1001 + get.length, 0x18, ok)), MAC_B, MAC_A),
  eth(0x0800, ip(C, T, 6, tcp(50001, 443, 2000, 0, 0x02))),
  eth(0x0800, ip(T, C, 6, tcp(443, 50001, 9000, 2001, 0x12)), MAC_B, MAC_A),
  eth(0x0800, ip(C, T, 6, tcp(50001, 443, 2001, 9001, 0x10, ch.slice(0, 40)))),
  eth(0x0800, ip(C, T, 6, tcp(50001, 443, 2041, 9001, 0x18, ch.slice(40)))),
  eth(0x0800, ip(T, C, 6, tcp(443, 50001, 9001, 2001 + ch.length, 0x18, serverHello())), MAC_B, MAC_A),
  eth(0x8100, [0, 5, 0x86, 0xdd, 0x60, 0, 0, 0, ...be16(12), 17, 64, 0xfe, 0x80, ...new Array(13).fill(0), 1, 0xff, 2, ...new Array(13).fill(0), 0xfb, ...udp(5353, 5353, [0, 0, 0, 0])]),
  eth(0x0800, ip('0.0.0.0', '255.255.255.255', 17, udp(68, 67, [1, 1, 6, 0, ...be32(0x3903f326), 0, 0, 0, 0, ...new Array(16).fill(0), ...MAC_A, ...new Array(10).fill(0), ...new Array(192).fill(0), ...be32(0x63825363), 53, 1, 1, 12, 6, ...text('laptop'), 50, 4, ...ipv4('192.168.1.10'), 255]))),
];
function pcap(): Uint8Array {
  const out: number[] = [0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 1, 0, 0, 0];
  const le32 = (n: number) => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24 & 255];
  frames.forEach((f, i) => out.push(...le32(1764936000 + i), ...le32(250000 + i), ...le32(f.length), ...le32(f.length), ...f));
  return Uint8Array.from(out);
}
function pcapng(): Uint8Array {
  const le16 = (n: number) => [n & 255, n >> 8 & 255], le32 = (n: number) => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24 & 255];
  const pad = (a: number[]) => [...a, ...new Array((4 - (a.length % 4)) % 4).fill(0)];
  const opt = (c: number, v: number[]) => [...le16(c), ...le16(v.length), ...pad(v)];
  const block = (type: number, body: number[]) => [...le32(type), ...le32(body.length + 12), ...body, ...le32(body.length + 12)];
  const out = [
    ...block(0x0a0d0d0a, [...le32(0x1a2b3c4d), 1, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, ...opt(1, text('made by the File Lens test')), ...opt(4, text('FL test writer')), 0, 0, 0, 0]),
    ...block(1, [1, 0, 0, 0, ...le32(262144), ...opt(2, text('eth0')), ...opt(9, [9]), 0, 0, 0, 0]),
    ...block(1, [113, 0, 0, 0, ...le32(262144), ...opt(2, text('any')), 0, 0, 0, 0]),
    ...block(4, [...le16(1), ...le16(4 + 'cdn.example.net'.length + 1), ...pad([...ipv4(T), ...text('cdn.example.net'), 0]), 0, 0, 0, 0]),
  ];
  frames.forEach((f, i) => {
    const t = BigInt(1764936000 + i) * 1_000_000_000n + 123_456_789n;
    out.push(...block(6, [...le32(0), ...le32(Number(t >> 32n)), ...le32(Number(t & 0xffffffffn)), ...le32(f.length), ...le32(f.length), ...pad(f), ...(i === 6 ? opt(1, text('the web page')) : []), 0, 0, 0, 0]));
  });
  // the DNS answer again on the Linux cooked interface
  const sll = [0, 0, 0, 1, 0, 6, ...MAC_B, 0, 0, 8, 0, ...frames[2].slice(14)];
  const t2 = 1764936100n * 1_000_000n;
  out.push(...block(6, [...le32(1), ...le32(Number(t2 >> 32n)), ...le32(Number(t2 & 0xffffffffn)), ...le32(sll.length), ...le32(sll.length), ...pad(sll), 0, 0, 0, 0]));
  return Uint8Array.from(out);
}

describe('network captures', () => {
  for (const [kind, make] of [['pcap', pcap], ['pcapng', pcapng]] as const) {
    it(`reads a ${kind} capture`, () => {
      const b = make();
      expect(isCapture(b)).toBe(true);
      const c = readCapture(b); const s = summariseCapture(c);
      expect(c.format).toBe(kind);
      expect(c.total).toBe(kind === 'pcap' ? frames.length : frames.length + 1);
      expect(c.packets[0].info).toBe('Who has 192.168.1.1? Tell 192.168.1.10');
      expect(c.packets[1].info).toBe('DNS query A example.com');
      expect(c.packets[2].info).toBe('DNS answer A example.com: A 93.184.216.34');
      expect(c.packets[3].tcp?.flags).toBe('SYN'); expect(c.packets[4].tcp?.flags).toBe('SYN,ACK');
      expect(c.packets[6].info).toBe('HTTP GET /index.html');
      expect(c.packets[13].vlan).toEqual([5]); expect(c.packets[13].src).toBe('fe80::1'); expect(c.packets[13].dst).toBe('ff02::fb');
      expect(c.packets[14].info).toBe('DHCP DISCOVER from 02:00:00:00:00:0a (laptop) asks for 192.168.1.10');
      const web = c.flows.find((f) => f.bPort === 80)!;
      expect(web).toMatchObject({ a: C, aPort: 50000, b: S, app: 'HTTP', packets: 5 });
      expect(web.http).toEqual([{ request: true, method: 'GET', uri: '/index.html', host: 'example.com', userAgent: 'FL-test/1.0' }, { request: false, status: 200, contentType: 'text/html' }]);
      const tlsFlow = c.flows.find((f) => f.bPort === 443)!;
      expect(tlsFlow).toMatchObject({ app: 'TLS', sni: 'files.example.org', alpn: ['h2', 'http/1.1'], tlsVersion: 'TLS 1.3', cipher: '0x1301' });
      expect(s.tls[0]).toMatchObject({ sni: 'files.example.org', version: 'TLS 1.3' });
      expect(s.http[0]).toMatchObject({ method: 'GET', host: 'example.com', uri: '/index.html', status: 200 });
      expect(s.dns.find((d) => d.question === 'A example.com')).toEqual({ question: 'A example.com', type: 'A', queries: 1, answers: ['A 93.184.216.34'] });
      expect(c.names.get(S)).toBe('example.com');
      expect(filterPackets(c, 'tcp port:443').length).toBe(5);
      expect(filterPackets(c, `host:${S} http`).length).toBe(2);
      if (kind === 'pcapng') {
        expect(c.interfaces.map((i) => [i.linkName, i.name, i.tsresol, i.packets])).toEqual([['Ethernet', 'eth0', 9, frames.length], ['Linux cooked', 'any', 6, 1]]);
        expect(c.packets[0].time).toBe('2025-12-05T12:00:00.123456789Z');
        expect(c.packets.at(-1)!.info).toBe('DNS answer A example.com: A 93.184.216.34');
        expect(c.packets.at(-1)!.time).toBe('2025-12-05T12:01:40.000000Z');
        expect(c.packets[6].comment).toBe('the web page');
        expect(c.comments).toEqual(['made by the File Lens test']); expect(c.application).toBe('FL test writer');
        expect(c.names.get(T)).toBe('cdn.example.net');
      } else expect(c.packets[0].time).toBe('2025-12-05T12:00:00.250000Z');
    });
  }

  it('notes a capture cut short', () => {
    const b = pcap().slice(0, -10);
    const c = readCapture(b);
    expect(c.total).toBe(frames.length - 1);
    expect(c.notes[0]).toMatch(/ends inside packet/);
  });

  const tshark = spawnSync('tshark', ['-v'], { stdio: 'ignore' }).status === 0;
  it.skipIf(!tshark)('agrees with tshark', () => {
    const d = mkdtempSync(join(tmpdir(), 'fl-pcap-'));
    try {
      for (const [n, make] of [['a.pcap', pcap], ['b.pcapng', pcapng]] as const) {
        const f = join(d, n); writeFileSync(f, make());
        const c = readCapture(make());
        const r = spawnSync('tshark', ['-r', f, '-T', 'fields', '-E', 'separator=|', '-e', 'frame.number', '-e', 'ip.src', '-e', 'ipv6.src', '-e', 'tcp.flags.str', '-e', 'dns.qry.name', '-e', 'tls.handshake.extensions_server_name', '-e', 'http.request.uri', '-e', 'vlan.id'], { encoding: 'utf8' });
        const rows = r.stdout.trim().split('\n').map((l) => l.split('|'));
        expect(rows.length).toBe(c.total);
        for (const [num, src4, src6, , qname, sni, uri, vlan] of rows) {
          const p = c.packets[Number(num) - 1];
          if (src4 || src6) expect(p.src).toBe(src4 || src6);
          if (qname) expect(p.dns?.questions[0].name).toBe(qname);
          if (sni) expect(c.flows[p.flow! - 1].sni).toBe(sni);
          if (uri) expect(p.info).toContain(uri);
          if (vlan) expect(p.vlan).toEqual([Number(vlan)]);
        }
        const flows = spawnSync('tshark', ['-r', f, '-q', '-z', 'conv,tcp'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => /<->/.test(l)).length;
        expect(c.flows.filter((x) => x.proto === 'TCP').length).toBe(flows);
      }
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});
