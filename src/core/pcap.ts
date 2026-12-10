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
 * Network captures (pcap and pcapng), read by File Lens itself: no Wireshark needed.
 *
 * Links: Ethernet (with 802.1Q / 802.1ad VLAN tags), Linux "cooked" v1 and v2, raw IP, BSD and OpenBSD loopback.
 * Network: IPv4 (options, fragments noted), IPv6 (extension headers), ARP. Transport: TCP, UDP, ICMP, ICMPv6, IGMP,
 * GRE, SCTP (named). Applications: DNS / mDNS / LLMNR (questions and answers, name compression), DHCP, HTTP/1.x
 * (requests and responses) and TLS (ClientHello server name, ALPN and offered versions; ServerHello's chosen version
 * and cipher). HTTP and TLS are read from each TCP conversation's stream (in order, the first 64 KiB each way), so a
 * hello split over several packets still reads.
 */

export interface CaptureInterface { link: number; linkName: string; snaplen: number; name?: string; description?: string; os?: string; tsresol: number; packets: number }
export interface DnsRecord { name: string; type: string; value: string; ttl?: number }
export interface Packet {
  n: number; ts: number; time: string; iface: number; caplen: number; len: number; at: number;
  layers: string[]; src?: string; dst?: string; sport?: number; dport?: number; proto?: string;
  flow?: number; ttl?: number; tcp?: { flags: string; seq: number; ack: number; win: number; payload: number };
  vlan?: number[]; fragment?: string; info: string; comment?: string;
  dns?: { id: number; response: boolean; rcode: number; questions: { name: string; type: string }[]; answers: DnsRecord[] };
  dhcp?: { type: string; client: string; hostname?: string; requested?: string; yiaddr?: string };
  l4?: number; // offset of the transport payload in the frame
}
export interface Flow {
  id: number; proto: string; a: string; aPort?: number; b: string; bPort?: number;
  packets: number; bytes: number; first: number; last: number; aToB: number; bToA: number;
  app?: string; sni?: string; alpn?: string[]; tlsVersion?: string; cipher?: string;
  http: { method?: string; uri?: string; host?: string; userAgent?: string; status?: number; contentType?: string; request?: boolean }[];
  syn: boolean; fin: boolean; rst: boolean;
}
export interface Capture {
  format: 'pcap' | 'pcapng'; version: string; bigEndian: boolean; nanos: boolean;
  hardware?: string; os?: string; application?: string; comments: string[];
  interfaces: CaptureInterface[]; packets: Packet[]; flows: Flow[];
  total: number; decoded: number; bytes: number; first?: number; last?: number; names: Map<string, string>; notes: string[];
}

const LINK: Record<number, string> = { 0: 'BSD loopback', 1: 'Ethernet', 6: 'Token Ring', 9: 'PPP', 12: 'Raw IP', 14: 'Raw IP', 101: 'Raw IP', 105: 'IEEE 802.11 Wi-Fi', 108: 'OpenBSD loopback', 113: 'Linux cooked', 127: '802.11 with radiotap', 147: 'user-defined', 187: 'Bluetooth HCI', 192: 'PPI', 195: 'IEEE 802.15.4', 201: 'Bluetooth HCI (with direction)', 220: 'USB (Linux, mmapped)', 228: 'Raw IPv4', 229: 'Raw IPv6', 249: 'USB (Linux)', 252: 'Wireshark upper PDU', 276: 'Linux cooked v2' };
const IPPROTO: Record<number, string> = { 1: 'ICMP', 2: 'IGMP', 6: 'TCP', 17: 'UDP', 41: 'IPv6-in-IPv4', 47: 'GRE', 50: 'ESP', 51: 'AH', 58: 'ICMPv6', 89: 'OSPF', 103: 'PIM', 112: 'VRRP', 132: 'SCTP' };
const DNSTYPE: Record<number, string> = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 41: 'OPT', 43: 'DS', 46: 'RRSIG', 47: 'NSEC', 48: 'DNSKEY', 64: 'SVCB', 65: 'HTTPS', 255: 'ANY' };
const TLSVER: Record<number, string> = { 0x0300: 'SSL 3.0', 0x0301: 'TLS 1.0', 0x0302: 'TLS 1.1', 0x0303: 'TLS 1.2', 0x0304: 'TLS 1.3', 0x7f17: 'TLS 1.3 draft 23', 0xfefd: 'DTLS 1.2', 0xfefc: 'DTLS 1.3' };
const DHCPTYPE = ['', 'DISCOVER', 'OFFER', 'REQUEST', 'DECLINE', 'ACK', 'NAK', 'RELEASE', 'INFORM'];
const WELL_KNOWN: Record<number, string> = { 20: 'FTP data', 21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 67: 'DHCP', 68: 'DHCP', 69: 'TFTP', 80: 'HTTP', 110: 'POP3', 123: 'NTP', 137: 'NetBIOS', 138: 'NetBIOS', 139: 'NetBIOS', 143: 'IMAP', 161: 'SNMP', 389: 'LDAP', 443: 'HTTPS', 445: 'SMB', 465: 'SMTPS', 514: 'Syslog', 587: 'SMTP', 853: 'DNS over TLS', 993: 'IMAPS', 995: 'POP3S', 1883: 'MQTT', 1900: 'SSDP', 3306: 'MySQL', 3389: 'RDP', 5060: 'SIP', 5353: 'mDNS', 5355: 'LLMNR', 5432: 'PostgreSQL', 5900: 'VNC', 6379: 'Redis', 8080: 'HTTP', 8443: 'HTTPS', 8883: 'MQTT over TLS', 27017: 'MongoDB' };

/** An address with its port: 10.0.0.1:443, [fe80::1]:5353. */
export const hostPort = (a: string, port?: number) => (port === undefined ? a : a.includes(':') ? `[${a}]:${port}` : `${a}:${port}`);

export const isCapture = (b: Uint8Array) => b.length >= 24 && ([0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1].includes(((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0) || (b[0] === 0x0a && b[1] === 0x0d && b[2] === 0x0d && b[3] === 0x0a));

const ip4 = (b: Uint8Array, o: number) => `${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`;
function ip6(b: Uint8Array, o: number): string {
  const g: number[] = []; for (let i = 0; i < 8; i++) g.push((b[o + 2 * i] << 8) | b[o + 2 * i + 1]);
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return `::ffff:${ip4(b, o + 12)}`;
  let bs = -1, bl = 0; for (let i = 0; i < 8;) { if (g[i] === 0) { let j = i; while (j < 8 && g[j] === 0) j++; if (j - i > bl && j - i > 1) { bs = i; bl = j - i; } i = j; } else i++; }
  const h = g.map((x) => x.toString(16));
  return bs < 0 ? h.join(':') : `${h.slice(0, bs).join(':')}::${h.slice(bs + bl).join(':')}`;
}
const mac = (b: Uint8Array, o: number) => Array.from(b.subarray(o, o + 6), (x) => x.toString(16).padStart(2, '0')).join(':');
const be16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const be32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const latin = (b: Uint8Array) => { let s = ''; for (const c of b) s += String.fromCharCode(c); return s; };
const utf8 = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: false }).decode(b);

function timeString(sec: bigint, frac: bigint, digits: number): string {
  const d = new Date(Number(sec) * 1000);
  return `${d.toISOString().slice(0, 19)}.${frac.toString().padStart(digits, '0')}Z`;
}

/** A DNS name at o (with compression); returns the name and the offset after it in place. */
function dnsName(b: Uint8Array, base: number, o: number, end: number): [string, number] {
  const parts: string[] = []; let after = -1, jumps = 0;
  while (o < end) {
    const l = b[o];
    if (l === 0) { o++; break; }
    if ((l & 0xc0) === 0xc0) { if (o + 1 >= end || ++jumps > 20) break; if (after < 0) after = o + 2; o = base + (((l & 0x3f) << 8) | b[o + 1]); continue; }
    if (o + 1 + l > end) break;
    parts.push(latin(b.subarray(o + 1, o + 1 + l)).replace(/[^\x21-\x7e]/g, (c) => `\\${c.charCodeAt(0)}`)); o += 1 + l;
  }
  return [parts.join('.') || '.', after >= 0 ? after : o];
}

function readDns(b: Uint8Array, o: number, end: number): Packet['dns'] | undefined {
  if (end - o < 12) return undefined;
  const id = be16(b, o), flags = be16(b, o + 2), qd = be16(b, o + 4), an = be16(b, o + 6), ns = be16(b, o + 8), ar = be16(b, o + 10);
  if (qd > 64 || an + ns + ar > 512) return undefined;
  let p = o + 12; const questions: { name: string; type: string }[] = []; const answers: DnsRecord[] = [];
  for (let i = 0; i < qd && p < end; i++) { const [n, q] = dnsName(b, o, p, end); if (q + 4 > end) return undefined; questions.push({ name: n, type: DNSTYPE[be16(b, q)] ?? `TYPE${be16(b, q)}` }); p = q + 4; }
  for (let i = 0; i < an + ns + ar && p < end; i++) {
    const [n, q] = dnsName(b, o, p, end); if (q + 10 > end) break;
    const type = be16(b, q), ttl = be32(b, q + 4), rl = be16(b, q + 8), r = q + 10; if (r + rl > end) break;
    let value = '';
    if (type === 1 && rl === 4) value = ip4(b, r);
    else if (type === 28 && rl === 16) value = ip6(b, r);
    else if ([2, 5, 12].includes(type)) value = dnsName(b, o, r, end)[0];
    else if (type === 15) value = `${be16(b, r)} ${dnsName(b, o, r + 2, end)[0]}`;
    else if (type === 33) value = `${be16(b, r)} ${be16(b, r + 2)} ${be16(b, r + 4)} ${dnsName(b, o, r + 6, end)[0]}`;
    else if (type === 16) { const t: string[] = []; for (let k = r; k < r + rl;) { const l = b[k]; t.push(utf8(b.subarray(k + 1, k + 1 + l))); k += 1 + l; } value = t.map((x) => JSON.stringify(x)).join(' '); }
    else if (type === 41) { p = r + rl; continue; }
    else value = `${rl} bytes`;
    if (i < an) answers.push({ name: n, type: DNSTYPE[type] ?? `TYPE${type}`, value, ttl });
    p = r + rl;
  }
  return { id, response: (flags & 0x8000) !== 0, rcode: flags & 15, questions, answers };
}

function readDhcp(b: Uint8Array, o: number, end: number): Packet['dhcp'] | undefined {
  if (end - o < 240 || be32(b, o + 236) !== 0x63825363) return undefined;
  const r: NonNullable<Packet['dhcp']> = { type: b[o] === 1 ? 'request' : 'reply', client: mac(b, o + 28) };
  const yi = ip4(b, o + 16); if (yi !== '0.0.0.0') r.yiaddr = yi;
  for (let p = o + 240; p < end;) {
    const c = b[p]; if (c === 255) break; if (c === 0) { p++; continue; }
    const l = b[p + 1], v = p + 2; if (v + l > end) break;
    if (c === 53 && l >= 1) r.type = DHCPTYPE[b[v]] ?? `type ${b[v]}`;
    if (c === 12) r.hostname = utf8(b.subarray(v, v + l));
    if (c === 50 && l === 4) r.requested = ip4(b, v);
    p = v + l;
  }
  return r;
}

/** TLS handshake records at the start of a stream: ClientHello server name, ALPN, versions; ServerHello's choice. */
export function readTlsHello(s: Uint8Array): { sni?: string; alpn?: string[]; versions?: string[]; chosen?: string; cipher?: string; kind?: 'client' | 'server' } | undefined {
  // gather handshake bytes from consecutive handshake records
  const hs: number[] = []; let p = 0;
  while (p + 5 <= s.length && s[p] === 0x16 && s[p + 1] === 3) { const l = be16(s, p + 3); hs.push(...s.subarray(p + 5, Math.min(s.length, p + 5 + l))); p += 5 + l; if (hs.length >= 4 && hs.length >= 4 + ((hs[1] << 16) | (hs[2] << 8) | hs[3])) break; }
  if (hs.length < 4) return undefined;
  const h = Uint8Array.from(hs), type = h[0], len = (h[1] << 16) | (h[2] << 8) | h[3], end = Math.min(h.length, 4 + len);
  if (type !== 1 && type !== 2) return undefined;
  let q = 4; const legacy = be16(h, q); q += 2 + 32;
  const sid = h[q]; q += 1 + sid;
  const out: ReturnType<typeof readTlsHello> = { kind: type === 1 ? 'client' : 'server' };
  if (type === 1) { const cs = be16(h, q); q += 2 + cs; const cm = h[q]; q += 1 + cm; }
  else { out.cipher = `0x${be16(h, q).toString(16).padStart(4, '0')}`; q += 3; out.chosen = TLSVER[legacy] ?? `0x${legacy.toString(16)}`; }
  if (q + 2 > end) return out;
  const extEnd = Math.min(end, q + 2 + be16(h, q)); q += 2;
  while (q + 4 <= extEnd) {
    const et = be16(h, q), el = be16(h, q + 2), v = q + 4; if (v + el > extEnd) break;
    if (et === 0 && type === 1) { let k = v + 2; while (k + 3 <= v + el) { const nt = h[k], nl = be16(h, k + 1); if (nt === 0) { out.sni = latin(h.subarray(k + 3, k + 3 + nl)); break; } k += 3 + nl; } }
    if (et === 16) { const list: string[] = []; for (let k = v + 2; k < v + el;) { const l = h[k]; list.push(latin(h.subarray(k + 1, k + 1 + l))); k += 1 + l; } out.alpn = list; }
    if (et === 43) {
      if (type === 1) { const n = h[v]; const vs: string[] = []; for (let k = v + 1; k + 1 < v + 1 + n; k += 2) { const x = be16(h, k); if ((x & 0x0f0f) !== 0x0a0a) vs.push(TLSVER[x] ?? `0x${x.toString(16)}`); } out.versions = vs; }
      else out.chosen = TLSVER[be16(h, v)] ?? `0x${be16(h, v).toString(16)}`;
    }
    q = v + el;
  }
  return out;
}

const HTTP_REQ = /^(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH|CONNECT|TRACE|PROPFIND|MKCOL|COPY|MOVE|LOCK|UNLOCK|REPORT|SUBSCRIBE|NOTIFY|M-SEARCH) (\S+) HTTP\/\d\.\d\r?\n/;
const HTTP_RES = /^HTTP\/\d(?:\.\d)? (\d{3})[^\r\n]*\r?\n/;
/** HTTP/1.x messages in a stream (headers only; bodies are skipped by Content-Length when given). */
export function readHttp(s: Uint8Array, max = 50): Flow['http'] {
  const out: Flow['http'] = []; let p = 0;
  while (p < s.length && out.length < max) {
    const head = latin(s.subarray(p, Math.min(s.length, p + 16384)));
    const m = HTTP_REQ.exec(head), r = m ? null : HTTP_RES.exec(head);
    if (!m && !r) break;
    const endH = head.indexOf('\r\n\r\n'), hEnd = endH >= 0 ? endH + 4 : head.indexOf('\n\n') >= 0 ? head.indexOf('\n\n') + 2 : head.length;
    const hdr = (k: string) => new RegExp(`\\n${k}:[ \\t]*([^\\r\\n]*)`, 'i').exec(head.slice(0, hEnd))?.[1];
    if (m) out.push({ request: true, method: m[1], uri: m[2], host: hdr('Host'), userAgent: hdr('User-Agent') });
    else out.push({ request: false, status: Number(r![1]), contentType: hdr('Content-Type') });
    const cl = Number(hdr('Content-Length') ?? 0);
    if (endH < 0 || /chunked/i.test(hdr('Transfer-Encoding') ?? '')) break;
    p += hEnd + (Number.isFinite(cl) ? cl : 0);
  }
  return out;
}

interface Dir { next: number | null; start: number | null; data: number[]; done: boolean; helloEnd?: number }
const STREAM_MAX = 65536;

/** Read a capture. maxPackets limits how many are decoded and kept (all are counted). */
export function readCapture(b: Uint8Array, o: { maxPackets?: number } = {}): Capture {
  const max = o.maxPackets ?? 200_000;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const cap: Capture = { format: 'pcap', version: '', bigEndian: false, nanos: false, comments: [], interfaces: [], packets: [], flows: [], total: 0, decoded: 0, bytes: 0, names: new Map(), notes: [] };
  const flowIds = new Map<string, Flow>(); const streams = new Map<number, [Dir, Dir]>();
  const frame = (iface: number, sec: bigint, frac: bigint, digits: number, data: Uint8Array, len: number, comment?: string) => {
    cap.total++; cap.bytes += len;
    const ts = Number(sec) + Number(frac) / 10 ** digits;
    cap.first = cap.first === undefined ? ts : Math.min(cap.first, ts); cap.last = cap.last === undefined ? ts : Math.max(cap.last, ts);
    if (cap.interfaces[iface]) cap.interfaces[iface].packets++;
    if (cap.packets.length >= max) return;
    const p: Packet = { n: cap.total, ts, time: timeString(sec, frac, digits), iface, caplen: data.length, len, at: data.byteOffset - b.byteOffset, layers: [], info: '', ...(comment ? { comment } : {}) };
    try { decode(p, data, cap.interfaces[iface]?.link ?? 1); } catch (e) { p.info = p.info || `could not decode: ${(e as Error).message}`; }
    cap.packets.push(p); cap.decoded++;
    track(p, data);
  };
  const track = (p: Packet, data: Uint8Array) => {
    if (!p.src || !p.dst || !p.proto) return;
    const ka = `${p.src}|${p.sport ?? ''}`, kb = `${p.dst}|${p.dport ?? ''}`;
    const key = `${p.proto}|${ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`}`;
    let f = flowIds.get(key);
    if (!f) { f = { id: flowIds.size + 1, proto: p.proto, a: p.src, aPort: p.sport, b: p.dst, bPort: p.dport, packets: 0, bytes: 0, first: p.ts, last: p.ts, aToB: 0, bToA: 0, http: [], syn: false, fin: false, rst: false }; flowIds.set(key, f); cap.flows.push(f); }
    // the side that sent the first SYN (without ACK) is the client
    if (p.tcp && p.tcp.flags === 'SYN' && f.packets === 0) { f.a = p.src; f.aPort = p.sport; f.b = p.dst; f.bPort = p.dport; }
    f.packets++; f.bytes += p.len; f.last = Math.max(f.last, p.ts); f.first = Math.min(f.first, p.ts);
    const fwd = p.src === f.a && p.sport === f.aPort; if (fwd) f.aToB++; else f.bToA++;
    p.flow = f.id;
    if (p.tcp) {
      if (p.tcp.flags.includes('SYN')) f.syn = true; if (p.tcp.flags.includes('FIN')) f.fin = true; if (p.tcp.flags.includes('RST')) f.rst = true;
      let st = streams.get(f.id); if (!st) { st = [{ next: null, start: null, data: [], done: false }, { next: null, start: null, data: [], done: false }]; streams.set(f.id, st); }
      const d = st[fwd ? 0 : 1];
      if (p.tcp.flags.includes('SYN')) { d.next = d.start = (p.tcp.seq + 1) >>> 0; return; }
      if (p.tcp.payload > 0 && p.l4 !== undefined && !d.done) {
        if (d.next === null) d.next = d.start = p.tcp.seq;
        if (p.tcp.seq === d.next) { const pl = data.subarray(p.l4, p.l4 + p.tcp.payload); for (const x of pl) { if (d.data.length >= STREAM_MAX) { d.done = true; break; } d.data.push(x); } d.next = (d.next + pl.length) >>> 0; }
      }
    }
    if (p.dns) for (const a of p.dns.answers) if (a.type === 'A' || a.type === 'AAAA') cap.names.set(a.value, a.name.replace(/\.$/, ''));
  };

  const magic = be32(b, 0);
  if (magic === 0x0a0d0d0a) {
    cap.format = 'pcapng';
    let p = 0; let le = true; let ifBase = 0;
    while (p + 12 <= b.length) {
      let type = dv.getUint32(p, le);
      if (type === 0x0a0d0d0a) { const bom = dv.getUint32(p + 8, true); le = bom === 0x1a2b3c4d; if (!le && dv.getUint32(p + 8, false) !== 0x1a2b3c4d) { cap.notes.push(`Bad byte-order mark at ${p}`); break; } cap.bigEndian = !le; ifBase = cap.interfaces.length; type = 0x0a0d0d0a; }
      const len = dv.getUint32(p + 4, le);
      if (len < 12 || p + len > b.length) { cap.notes.push(`The capture ends inside a block at byte ${p} (cut short?).`); break; }
      const body = p + 8, bodyEnd = p + len - 4;
      const opts = (q: number) => { const m = new Map<number, Uint8Array[]>(); while (q + 4 <= bodyEnd) { const c = dv.getUint16(q, le), l = dv.getUint16(q + 2, le); if (c === 0) break; const v = b.subarray(q + 4, Math.min(bodyEnd, q + 4 + l)); m.set(c, [...(m.get(c) ?? []), v]); q += 4 + ((l + 3) & ~3); } return m; };
      if (type === 0x0a0d0d0a) {
        cap.version = `${dv.getUint16(body + 4, le)}.${dv.getUint16(body + 6, le)}`;
        const m = opts(body + 16);
        for (const c of m.get(1) ?? []) cap.comments.push(utf8(c));
        if (m.get(2)) cap.hardware = utf8(m.get(2)![0]); if (m.get(3)) cap.os = utf8(m.get(3)![0]); if (m.get(4)) cap.application = utf8(m.get(4)![0]);
      } else if (type === 1) {
        const link = dv.getUint16(body, le), snap = dv.getUint32(body + 4, le), m = opts(body + 8);
        let tsresol = 6; const r = m.get(9)?.[0]; if (r) tsresol = r[0] & 0x80 ? -(r[0] & 0x7f) : r[0];
        cap.interfaces.push({ link, linkName: LINK[link] ?? `link type ${link}`, snaplen: snap, tsresol, packets: 0, ...(m.get(2) ? { name: utf8(m.get(2)![0]) } : {}), ...(m.get(3) ? { description: utf8(m.get(3)![0]) } : {}), ...(m.get(12) ? { os: utf8(m.get(12)![0]) } : {}) });
      } else if (type === 6 || type === 3 || type === 2) {
        let iface = 0, hi = 0, lo = 0, cl: number, ol: number, data: number;
        if (type === 6) { iface = dv.getUint32(body, le); hi = dv.getUint32(body + 4, le); lo = dv.getUint32(body + 8, le); cl = dv.getUint32(body + 12, le); ol = dv.getUint32(body + 16, le); data = body + 20; }
        else if (type === 2) { iface = dv.getUint16(body, le); hi = dv.getUint32(body + 4, le); lo = dv.getUint32(body + 8, le); cl = dv.getUint32(body + 12, le); ol = dv.getUint32(body + 16, le); data = body + 20; }
        else { ol = dv.getUint32(body, le); const snap = cap.interfaces[ifBase]?.snaplen || ol; cl = Math.min(ol, snap, bodyEnd - body - 4); data = body + 4; }
        const g = ifBase + iface; const res = cap.interfaces[g]?.tsresol ?? 6;
        const t = (BigInt(hi) << 32n) | BigInt(lo);
        let sec: bigint, frac: bigint, digits: number;
        if (res >= 0) { const div = 10n ** BigInt(res); sec = t / div; frac = t % div; digits = res; }
        else { const div = 1n << BigInt(-res); sec = t / div; digits = 9; frac = ((t % div) * 1_000_000_000n) / div; }
        const cmt = type === 6 ? opts(data + ((cl + 3) & ~3)).get(1)?.[0] : undefined;
        frame(g, sec, frac, digits, b.subarray(data, Math.min(bodyEnd, data + cl)), ol, cmt ? utf8(cmt) : undefined);
        if (digits === 9) cap.nanos = true;
      } else if (type === 4) {
        for (let q = body; q + 4 <= bodyEnd;) { const rt = dv.getUint16(q, le), rl = dv.getUint16(q + 2, le); if (rt === 0) break; const v = b.subarray(q + 4, q + 4 + rl); const z = v.indexOf(0, rt === 1 ? 4 : 16); const name = latin(v.subarray(rt === 1 ? 4 : 16, z < 0 ? v.length : z)); if (rt === 1) cap.names.set(ip4(v, 0), name); else if (rt === 2) cap.names.set(ip6(v, 0), name); q += 4 + ((rl + 3) & ~3); }
      }
      p += len;
    }
  } else {
    const le = magic === 0xd4c3b2a1 || magic === 0x4d3cb2a1; cap.bigEndian = !le; cap.nanos = magic === 0xa1b23c4d || magic === 0x4d3cb2a1;
    cap.version = `${dv.getUint16(4, le)}.${dv.getUint16(6, le)}`;
    const snap = dv.getUint32(16, le), linkField = dv.getUint32(20, le), link = linkField & 0x0fffffff;
    cap.interfaces.push({ link, linkName: LINK[link] ?? `link type ${link}`, snaplen: snap, tsresol: cap.nanos ? 9 : 6, packets: 0 });
    let p = 24;
    while (p + 16 <= b.length) {
      const sec = dv.getUint32(p, le), frac = dv.getUint32(p + 4, le), cl = dv.getUint32(p + 8, le), ol = dv.getUint32(p + 12, le);
      if (cl > 0x4000000 || p + 16 + cl > b.length) { cap.notes.push(`The capture ends inside packet ${cap.total + 1} (cut short?).`); break; }
      frame(0, BigInt(sec), BigInt(frac), cap.nanos ? 9 : 6, b.subarray(p + 16, p + 16 + cl), ol);
      p += 16 + cl;
    }
  }
  if (cap.total > cap.decoded) cap.notes.push(`Only the first ${cap.decoded.toLocaleString()} of ${cap.total.toLocaleString()} packets were decoded (all were counted).`);
  // application facts from the streams
  for (const f of cap.flows) {
    const st = streams.get(f.id);
    if (st) {
      const [c, s] = st.map((d) => Uint8Array.from(d.data));
      const hc = readTlsHello(c), hs = readTlsHello(s);
      if (hc?.kind === 'client') { f.app = 'TLS'; f.sni = hc.sni; f.alpn = hc.alpn; st[0].helloEnd = 5 + ((c[3] << 8) | c[4]); }
      if (hs?.kind === 'server') { f.app = 'TLS'; f.tlsVersion = hs.chosen; f.cipher = hs.cipher; if (hs.alpn) f.alpn = hs.alpn; }
      const http = [...readHttp(c), ...readHttp(s)];
      if (http.length) { f.app = 'HTTP'; f.http = http; }
    }
    if (!f.app) { const port = [f.bPort, f.aPort].find((x) => x !== undefined && WELL_KNOWN[x]); if (port !== undefined) f.app = WELL_KNOWN[port]; }
  }
  for (const p of cap.packets) { // fill info for TCP packets carrying a hello or HTTP line
    if (p.tcp && p.flow && p.tcp.payload > 0 && p.info.startsWith('TCP ')) {
      const f = cap.flows[p.flow - 1], d = streams.get(f.id)?.[0];
      if (f.sni && d?.start != null && d.helloEnd && p.src === f.a && p.sport === f.aPort && ((p.tcp.seq - d.start) >>> 0) < d.helloEnd) p.info += ` (more of the TLS hello for ${f.sni})`;
    }
  }
  return cap;
}

const TCP_FLAGS: [string, number][] = [['SYN', 0x02], ['FIN', 0x01], ['RST', 0x04], ['PSH', 0x08], ['ACK', 0x10], ['URG', 0x20], ['ECE', 0x40], ['CWR', 0x80]];
const MAC = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/;

function decode(p: Packet, b: Uint8Array, link: number) {
  let o = 0, et = -1;
  if (link === 1) { if (b.length < 14) { p.info = 'short Ethernet frame'; return; } p.layers.push('eth'); et = be16(b, 12); o = 14; p.src = mac(b, 6); p.dst = mac(b, 0); }
  else if (link === 113) { if (b.length < 16) return; p.layers.push('sll'); et = be16(b, 14); o = 16; }
  else if (link === 276) { if (b.length < 20) return; p.layers.push('sll2'); et = be16(b, 0); o = 20; }
  else if (link === 0 || link === 108) { if (b.length < 4) return; p.layers.push('null'); const fam = link === 0 ? (b[0] === 0 ? be32(b, 0) : b[0] | (b[1] << 8)) : be32(b, 0); et = fam === 2 ? 0x0800 : [24, 28, 30].includes(fam) ? 0x86dd : -1; o = 4; }
  else if (link === 12 || link === 14 || link === 101) { et = b[0] >> 4 === 6 ? 0x86dd : 0x0800; }
  else if (link === 228) et = 0x0800;
  else if (link === 229) et = 0x86dd;
  else { p.layers.push(LINK[link] ?? `link${link}`); p.info = `${LINK[link] ?? `link type ${link}`} frame (not decoded)`; return; }
  while (et === 0x8100 || et === 0x88a8 || et === 0x9100) { if (o + 4 > b.length) return; (p.vlan ??= []).push(be16(b, o) & 0x0fff); p.layers.push('vlan'); et = be16(b, o + 2); o += 4; }
  if (et === 0x0806) {
    p.layers.push('arp'); p.proto = 'ARP';
    if (o + 28 <= b.length) { const op = be16(b, o + 6); const spa = ip4(b, o + 14), tpa = ip4(b, o + 24); p.info = op === 1 ? `Who has ${tpa}? Tell ${spa}` : op === 2 ? `${spa} is at ${mac(b, o + 8)}` : `ARP op ${op}`; }
    p.src = undefined; p.dst = undefined; return;
  }
  let proto = -1, end = b.length;
  if (et === 0x0800) {
    if (o + 20 > b.length) return;
    const ihl = (b[o] & 15) * 4, tot = be16(b, o + 2); end = Math.min(b.length, o + Math.max(tot, ihl));
    p.layers.push('ip'); p.src = ip4(b, o + 12); p.dst = ip4(b, o + 16); p.ttl = b[o + 8]; proto = b[o + 9];
    const fl = be16(b, o + 6), off = (fl & 0x1fff) * 8;
    if (fl & 0x2000 || off) { p.fragment = `fragment at ${off}${fl & 0x2000 ? ', more follow' : ', last'}`; if (off) { p.proto = IPPROTO[proto] ?? `IP proto ${proto}`; p.info = `IPv4 ${p.fragment}`; return; } }
    o += ihl;
  } else if (et === 0x86dd) {
    if (o + 40 > b.length) return;
    p.layers.push('ipv6'); p.src = ip6(b, o + 8); p.dst = ip6(b, o + 24); p.ttl = b[o + 7]; proto = b[o + 6]; end = Math.min(b.length, o + 40 + be16(b, o + 4)); o += 40;
    for (let k = 0; k < 8 && [0, 43, 44, 60, 51].includes(proto) && o + 8 <= end; k++) {
      if (proto === 44) { const off = be16(b, o + 2) & 0xfff8; p.fragment = `fragment at ${off}`; if (off) { p.proto = IPPROTO[b[o]] ?? `proto ${b[o]}`; p.info = `IPv6 ${p.fragment}`; return; } proto = b[o]; o += 8; continue; }
      const nx = b[o], l = proto === 51 ? (b[o + 1] + 2) * 4 : (b[o + 1] + 1) * 8; proto = nx; o += l;
    }
  } else { p.layers.push(`ethertype 0x${et.toString(16).padStart(4, '0')}`); p.info = `EtherType 0x${et.toString(16).padStart(4, '0')} (not decoded)`; p.src = undefined; p.dst = undefined; return; }
  const name = IPPROTO[proto] ?? `IP proto ${proto}`; p.proto = name; p.layers.push(name.toLowerCase());
  if (proto === 6 && o + 20 <= end) {
    const sp = be16(b, o), dp = be16(b, o + 2), seq = be32(b, o + 4), ack = be32(b, o + 8), hl = (b[o + 12] >> 4) * 4, fb = b[o + 13], win = be16(b, o + 14);
    const flags = TCP_FLAGS.filter(([, m]) => fb & m).map(([n]) => n).join(',') || 'none';
    p.sport = sp; p.dport = dp; p.l4 = o + hl; const pl = Math.max(0, end - o - hl);
    p.tcp = { flags, seq, ack, win, payload: pl };
    p.info = `TCP ${sp} → ${dp} [${p.tcp.flags}] seq ${seq}${fb & 0x10 ? ` ack ${ack}` : ''} win ${win} len ${pl}`;
    if (pl > 0) {
      const head = latin(b.subarray(p.l4, Math.min(end, p.l4 + 200)));
      const m = HTTP_REQ.exec(head), r = HTTP_RES.exec(head);
      if (m) { p.layers.push('http'); p.info = `HTTP ${m[1]} ${m[2]}`; }
      else if (r) { p.layers.push('http'); p.info = `HTTP ${head.split(/\r?\n/)[0].slice(9)}`; }
      else if (b[p.l4] === 0x16 && b[p.l4 + 1] === 3) { p.layers.push('tls'); const t = b[p.l4 + 5]; p.info = `TLS ${t === 1 ? 'ClientHello' : t === 2 ? 'ServerHello' : 'handshake'} (${sp} → ${dp})`; }
      else if ([0x17, 0x15, 0x14].includes(b[p.l4]) && b[p.l4 + 1] === 3) { p.layers.push('tls'); p.info = `TLS ${b[p.l4] === 0x17 ? 'application data' : b[p.l4] === 0x15 ? 'alert' : 'change cipher spec'} (${sp} → ${dp}, ${pl} bytes)`; }
      else if ((sp === 53 || dp === 53) && pl > 14) { const d = readDns(b, p.l4 + 2, end); if (d) { p.dns = d; p.layers.push('dns'); p.info = dnsInfo(d); } }
    }
  } else if (proto === 17 && o + 8 <= end) {
    const sp = be16(b, o), dp = be16(b, o + 2), ulen = be16(b, o + 4); p.sport = sp; p.dport = dp; p.l4 = o + 8; const e2 = Math.min(end, o + Math.max(8, ulen));
    p.info = `UDP ${sp} → ${dp} len ${e2 - o - 8}`;
    if ([53, 5353, 5355].includes(sp) || [53, 5353, 5355].includes(dp)) { const d = readDns(b, o + 8, e2); if (d) { p.dns = d; p.layers.push(sp === 5353 || dp === 5353 ? 'mdns' : sp === 5355 || dp === 5355 ? 'llmnr' : 'dns'); p.info = dnsInfo(d); } }
    else if ([67, 68].includes(sp) && [67, 68].includes(dp)) { const d = readDhcp(b, o + 8, e2); if (d) { p.dhcp = d; p.layers.push('dhcp'); p.info = `DHCP ${d.type} from ${d.client}${d.hostname ? ` (${d.hostname})` : ''}${d.requested ? ` asks for ${d.requested}` : ''}${d.yiaddr ? ` → ${d.yiaddr}` : ''}`; } }
    else if (sp === 123 || dp === 123) { p.layers.push('ntp'); p.info = `NTP ${sp} → ${dp}`; }
    else if (sp === 443 || dp === 443) { if (b[o + 8] & 0x80) { p.layers.push('quic'); p.info = `QUIC long header ${sp} → ${dp} (encrypted)`; } }
    else if (dp === 1900) { p.layers.push('ssdp'); p.info = `SSDP ${latin(b.subarray(o + 8, Math.min(e2, o + 60))).split('\r\n')[0]}`; }
  } else if (proto === 1 && o + 4 <= end) {
    const t = b[o], c = b[o + 1]; p.info = `ICMP ${t === 8 ? 'echo request' : t === 0 ? 'echo reply' : t === 3 ? `destination unreachable (code ${c})` : t === 11 ? 'time exceeded' : `type ${t} code ${c}`}`;
  } else if (proto === 58 && o + 4 <= end) {
    const t = b[o]; p.info = `ICMPv6 ${t === 128 ? 'echo request' : t === 129 ? 'echo reply' : t === 133 ? 'router solicitation' : t === 134 ? 'router advertisement' : t === 135 ? 'neighbour solicitation' : t === 136 ? 'neighbour advertisement' : t === 143 ? 'multicast listener report v2' : `type ${t}`}`;
  } else p.info = `${name} ${p.src} → ${p.dst}`;
}

function dnsInfo(d: NonNullable<Packet['dns']>): string {
  const q = d.questions.map((x) => `${x.type} ${x.name}`).join(', ');
  if (!d.response) return `DNS query ${q}`;
  return `DNS answer ${q}${d.rcode ? ` (error ${d.rcode === 3 ? 'no such name' : d.rcode})` : ''}${d.answers.length ? ': ' + d.answers.slice(0, 6).map((a) => `${a.type} ${a.value}`).join(', ') : ''}`;
}

/** The capture in summary: what talked to what, which names were looked up, which sites, which protocols. */
export function summariseCapture(c: Capture) {
  const protocols = new Map<string, number>();
  for (const p of c.packets) { const top = p.layers.at(-1) ?? 'unknown'; protocols.set(top, (protocols.get(top) ?? 0) + 1); }
  const endpoints = new Map<string, { packets: number; bytes: number }>();
  for (const p of c.packets) for (const a of [p.src, p.dst]) if (a && !MAC.test(a)) { const e = endpoints.get(a) ?? { packets: 0, bytes: 0 }; e.packets++; e.bytes += p.len; endpoints.set(a, e); }
  const dnsQ = new Map<string, { type: string; count: number; answers: Set<string> }>();
  for (const p of c.packets) if (p.dns) {
    for (const q of p.dns.questions) { const k = `${q.type} ${q.name}`; const e = dnsQ.get(k) ?? { type: q.type, count: 0, answers: new Set<string>() }; if (!p.dns.response) e.count++; dnsQ.set(k, e); }
    if (p.dns.response) for (const a of p.dns.answers) { const q = p.dns.questions[0]; if (q) dnsQ.get(`${q.type} ${q.name}`)?.answers.add(`${a.type} ${a.value}`); }
  }
  const tls = c.flows.filter((f) => f.app === 'TLS').map((f) => ({ flow: f.id, server: f.b, port: f.bPort, sni: f.sni, alpn: f.alpn, version: f.tlsVersion, cipher: f.cipher }));
  const http = c.flows.flatMap((f) => f.http.filter((h) => h.request).map((h) => ({ flow: f.id, server: f.b, port: f.bPort, method: h.method!, host: h.host, uri: h.uri!, userAgent: h.userAgent, status: f.http.find((r) => !r.request)?.status })));
  const dhcp = c.packets.filter((p) => p.dhcp).map((p) => ({ n: p.n, ...p.dhcp! }));
  return {
    format: c.format, version: c.version, interfaces: c.interfaces, packets: c.total, decoded: c.decoded, bytes: c.bytes,
    first: c.first, last: c.last, seconds: c.first !== undefined && c.last !== undefined ? c.last - c.first : 0,
    protocols: [...protocols].sort((a, b) => b[1] - a[1]).map(([name, packets]) => ({ name, packets })),
    endpoints: [...endpoints].sort((a, b) => b[1].bytes - a[1].bytes).map(([address, v]) => ({ address, name: c.names.get(address), ...v })),
    conversations: [...c.flows].sort((a, b) => b.bytes - a.bytes),
    dns: [...dnsQ].map(([k, v]) => ({ question: k, type: v.type, queries: v.count, answers: [...v.answers] })),
    tls, http, dhcp, names: [...c.names].map(([address, name]) => ({ address, name })),
    hardware: c.hardware, os: c.os, application: c.application, comments: c.comments, notes: c.notes,
  };
}

/** Packets that match a simple filter: words like tcp, udp, dns, http, tls, arp, an address, port:443, flow:3, or text in the summary line. */
export function filterPackets(c: Capture, filter: string): Packet[] {
  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return c.packets;
  return c.packets.filter((p) => words.every((w) => {
    const m = /^(port|flow|src|dst|host):(.+)$/.exec(w);
    if (m) { const v = m[2]; if (m[1] === 'port') return String(p.sport) === v || String(p.dport) === v; if (m[1] === 'flow') return String(p.flow) === v; if (m[1] === 'src') return p.src?.toLowerCase() === v; if (m[1] === 'dst') return p.dst?.toLowerCase() === v; return p.src?.toLowerCase() === v || p.dst?.toLowerCase() === v; }
    return p.layers.includes(w) || p.src?.toLowerCase() === w || p.dst?.toLowerCase() === w || p.info.toLowerCase().includes(w);
  }));
}
