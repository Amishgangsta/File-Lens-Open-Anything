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
import { tr } from '../../locales/ui';
import { useEffect, useMemo, useState } from 'react';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { filterPackets, hostPort, readCapture, summariseCapture, type Capture, type Packet } from '../../core/pcap';
import { captureEvidence } from './captureEvidence';

const tabBtn = (on: boolean) => `rounded px-2 py-1 ${on ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`;
const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const th = 'py-1 pr-3 text-left font-normal text-slate-500';
const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1048576).toFixed(1)} MiB`);
const PAGE = 500;

function hexDump(b: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 16) {
    const row = b.subarray(i, i + 16);
    out.push(`${i.toString(16).padStart(4, '0')}  ${Array.from(row, (x) => x.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${Array.from(row, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')}`);
  }
  return out.join('\n');
}

function PacketDetail({ p, data, c }: { p: Packet; data: Uint8Array; c: Capture }) {
  const f = p.flow ? c.flows[p.flow - 1] : undefined;
  const rows: [string, string][] = [
    ['Packet', `${p.n} · ${p.time} · interface ${c.interfaces[p.iface]?.name ?? p.iface} (${c.interfaces[p.iface]?.linkName ?? '?'}) · ${p.len} bytes${p.caplen < p.len ? ` (${p.caplen} kept)` : ''}`],
    ['Layers', p.layers.join(' / ')],
  ];
  if (p.src) rows.push(['From → to', `${hostPort(p.src, p.sport)} → ${hostPort(p.dst ?? '', p.dport)}${c.names.get(p.src) ? ` (${c.names.get(p.src)}` : ''}${c.names.get(p.dst ?? '') ? `${c.names.get(p.src) ? ', ' : ' ('}${c.names.get(p.dst!)})` : c.names.get(p.src) ? ')' : ''}`]);
  if (p.ttl !== undefined) rows.push(['TTL / hop limit', String(p.ttl)]);
  if (p.vlan) rows.push(['VLAN', p.vlan.join(' / ')]);
  if (p.fragment) rows.push(['Fragment', p.fragment]);
  if (p.tcp) rows.push(['TCP', `flags ${p.tcp.flags} · seq ${p.tcp.seq} · ack ${p.tcp.ack} · window ${p.tcp.win} · payload ${p.tcp.payload} bytes`]);
  if (p.dns) rows.push(['DNS', `${p.dns.response ? 'answer' : 'query'} id 0x${p.dns.id.toString(16)}${p.dns.rcode ? ` error ${p.dns.rcode}` : ''}: ${p.dns.questions.map((q) => `${q.type} ${q.name}`).join(', ')}${p.dns.answers.length ? ` → ${p.dns.answers.map((a) => `${a.name} ${a.type} ${a.value} (ttl ${a.ttl})`).join('; ')}` : ''}`]);
  if (p.dhcp) rows.push(['DHCP', `${p.dhcp.type} · client ${p.dhcp.client}${p.dhcp.hostname ? ` · name ${p.dhcp.hostname}` : ''}${p.dhcp.requested ? ` · asks ${p.dhcp.requested}` : ''}${p.dhcp.yiaddr ? ` · given ${p.dhcp.yiaddr}` : ''}`]);
  if (f) rows.push(['Conversation', `#${f.id} ${f.proto} ${hostPort(f.a, f.aPort)} → ${hostPort(f.b, f.bPort)}${f.app ? ` · ${f.app}` : ''}${f.sni ? ` · ${f.sni}` : ''}`]);
  if (p.comment) rows.push(['Comment', p.comment]);
  return (
    <div className="mt-2 grid gap-3 rounded border border-slate-700 p-3 xl:grid-cols-[minmax(0,1fr)_auto]">
      <table className="text-[11px]"><tbody>{rows.map(([k, v]) => <tr key={k} className="align-top"><td className="pr-3 text-slate-500">{k}</td><td className="break-words font-mono text-slate-200">{v}</td></tr>)}</tbody></table>
      <pre className="max-h-72 overflow-auto rounded bg-slate-950 p-2 font-mono text-[10px] leading-4 text-slate-300">{hexDump(data.subarray(p.at, p.at + p.caplen))}</pre>
    </div>
  );
}

function TsharkPanel({ path }: { path?: string }) {
  const api = window.electron;
  const [info, setInfo] = useState<{ tshark: string | null; tsharkVersion: string | null; note?: string } | null>(null);
  const [fields, setFields] = useState('ip.src ip.dst dns.qry.name tls.handshake.extensions_server_name http.request.full_uri');
  const [filter, setFilter] = useState(''); const [decodeAs, setDecodeAs] = useState(''); const [twoPass, setTwoPass] = useState(false);
  const [res, setRes] = useState<{ fields: string[]; rows: { frame: number; values: Record<string, string[]> }[]; matched: number; shown: number } | null>(null);
  const [find, setFind] = useState(''); const [found, setFound] = useState<{ field?: string; name: string; type?: string }[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { let on = true; if (api) void api.tsharkInfo().then((r) => { if (on && r.ok) setInfo(r.result); }); return () => { on = false; }; }, [api]);
  if (!api || !path) return <p className="mt-2 text-slate-400">{tr("tshark fields need the desktop app and a file on disk.")}</p>;
  if (info && !info.tshark) return <p className="mt-2 text-slate-400">{info.note}</p>;
  const run = async () => {
    setBusy(true); setErr('');
    const r = await api.tsharkFields(path, fields.split(/[\s,]+/).filter(Boolean), { filter: filter.trim() || undefined, decodeAs: decodeAs.split(/\s*;\s*|\n/).map((x) => x.trim()).filter(Boolean), twoPass, limit: 5000 });
    setBusy(false); if (r.ok) setRes(r.result); else setErr(r.error);
  };
  const look = async () => { const r = await api.tsharkCatalog('fields', find, ''); if (r.ok) setFound(r.result.items.slice(0, 200)); else setErr(r.error); };
  return (
    <div className="mt-2 space-y-2">
      <p className="text-slate-400">{info?.tsharkVersion}{" " + tr("· runs without network and with name lookups off.")}</p>
      <label className="block">{tr("Fields")}<input className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" value={fields} onChange={(e) => setFields(e.target.value)} /></label>
      <div className="grid gap-2 md:grid-cols-2">
        <label>{tr("Display filter")}<input className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" placeholder={tr("dns || tls.handshake.type == 1")} value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
        <label>{tr("Decode as (; between rules)")}<input className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" placeholder={tr("tcp.port==8888,http")} value={decodeAs} onChange={(e) => setDecodeAs(e.target.value)} /></label>
      </div>
      <div className="flex items-center gap-3"><button className={btn} disabled={busy} onClick={run}>{busy ? tr("Running tshark…") : tr("Get these fields")}</button><label className="flex items-center gap-2"><input type="checkbox" checked={twoPass} onChange={(e) => setTwoPass(e.target.checked)} />{" " + tr("Two passes (for filters that need reassembly)")}</label></div>
      {err && <p className="text-red-300">{err}</p>}
      {res && <div className="max-h-[60vh] overflow-auto"><p className="text-slate-500">{res.shown}{" " + tr("of") + " "}{res.matched}{" " + tr("matching packet(s)")}</p>
        <table className="w-full font-mono text-[11px]"><thead><tr><th className={th}>{tr("Packet")}</th>{res.fields.map((f) => <th key={f} className={th}>{f}</th>)}</tr></thead>
          <tbody>{res.rows.map((r) => <tr key={r.frame} className="border-t border-slate-800 align-top"><td className="pr-3 text-slate-500">{r.frame}</td>{res.fields.map((f) => <td key={f} className="whitespace-nowrap pr-3">{r.values[f].join(', ')}</td>)}</tr>)}</tbody></table></div>}
      <div className="flex items-center gap-2 pt-2"><input className="w-64 rounded border border-slate-700 bg-slate-900 px-2 py-1" placeholder={tr("Find a field name (e.g. user agent)")} value={find} onChange={(e) => setFind(e.target.value)} /><button className={btn} disabled={!find.trim()} onClick={look}>{tr("Find fields")}</button></div>
      {found.length > 0 && <div className="max-h-48 overflow-auto font-mono text-[11px]">{found.map((f) => <div key={f.field}><button className="text-cyan-300 underline" onClick={() => setFields((x) => `${x} ${f.field}`.trim())}>{f.field}</button> <span className="text-slate-500">{f.name}{f.type ? ` (${f.type})` : ''}</span></div>)}</div>}
    </div>
  );
}

export function CaptureInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; c?: Capture; data?: Uint8Array }>({ loading: true });
  const [tab, setTab] = useState<'overview' | 'conversations' | 'names' | 'packets' | 'tshark'>('overview');
  const [filter, setFilter] = useState(''); const [page, setPage] = useState(0); const [sel, setSel] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let b: Uint8Array;
        if (file) b = new Uint8Array(await file.arrayBuffer());
        else { const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!read) throw new Error('The file is not available.'); b = new Uint8Array(read.buffer); }
        const c = readCapture(b);
        if (!alive) return;
        setState({ loading: false, c, data: b }); onEvidence(captureEvidence(target, c));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const s = useMemo(() => (state.c ? summariseCapture(state.c) : null), [state.c]);
  const hits = useMemo(() => (state.c ? filterPackets(state.c, filter) : []), [state.c, filter]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the capture…")}</p></Card>;
  if (state.error || !state.c || !s) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const c = state.c;
  const showFlow = (id: number) => { setFilter(`flow:${id}`); setPage(0); setSel(null); setTab('packets'); };
  const maxProto = Math.max(1, ...s.protocols.map((p) => p.packets));
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Network capture")}</h3>
      <p className="mt-1">{c.format} {c.version} · {c.total.toLocaleString()}{" " + tr("packets ·") + " "}{bytes(c.bytes)} · {s.seconds.toFixed(3)} s{c.first !== undefined ? ` · ${new Date(c.first * 1000).toISOString().replace('T', ' ').slice(0, 19)} UTC` : ''} · {c.flows.length}{" " + tr("conversations")}</p>
      {(s.application || s.os || s.hardware) && <p className="text-slate-400">{tr("Recorded with") + " "}{[s.application, s.os, s.hardware].filter(Boolean).join(' · ')}</p>}
      {s.comments.map((x) => <p key={x} className="text-slate-400">{tr("Comment:") + " "}{x}</p>)}
      {c.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
      <div className="mt-3 flex flex-wrap items-center gap-1">
        {([['overview', 'Overview'], ['conversations', `Conversations (${c.flows.length})`], ['names', `Names and sites (${s.dns.length + s.tls.length + s.http.length})`], ['packets', `Packets (${c.total.toLocaleString()})`], ['tshark', 'tshark fields']] as const).map(([k, l]) => <button key={k} className={tabBtn(tab === k)} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'overview' && <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div><p className="text-slate-500">{tr("Protocols (by top layer)")}</p>{s.protocols.map((p) => <div key={p.name} className="mt-1 flex items-center gap-2"><span className="w-20 font-mono">{p.name}</span><div className="h-2 rounded bg-amber-500/60" style={{ width: `${(p.packets / maxProto) * 60}%` }} /><span className="text-slate-400">{p.packets}</span></div>)}
          <p className="mt-3 text-slate-500">{tr("Interfaces")}</p>{c.interfaces.map((i, k) => <div key={k}>{i.name ?? `#${k}`}: {i.linkName}{i.description ? ` (${i.description})` : ''} · {i.packets}{" " + tr("packets · snaplen") + " "}{i.snaplen}</div>)}</div>
        <div><p className="text-slate-500">{tr("Endpoints (most bytes first)")}</p>
          <table className="w-full font-mono text-[11px]"><thead><tr><th className={th}>{tr("Address")}</th><th className={th}>{tr("Name")}</th><th className={th}>{tr("Packets")}</th><th className={th}>{tr("Bytes")}</th></tr></thead>
            <tbody>{s.endpoints.slice(0, 50).map((e) => <tr key={e.address} className="border-t border-slate-800"><td className="pr-3"><button className="text-cyan-300 underline" onClick={() => { setFilter(`host:${e.address}`); setPage(0); setTab('packets'); }}>{e.address}</button></td><td className="pr-3 text-slate-400">{e.name ?? ''}</td><td className="pr-3">{e.packets}</td><td>{bytes(e.bytes)}</td></tr>)}</tbody></table></div>
      </div>}

      {tab === 'conversations' && <div className="mt-3 max-h-[70vh] overflow-auto"><table className="w-full font-mono text-[11px]"><thead><tr><th className={th}>#</th><th className={th}>{tr("Proto")}</th><th className={th}>{tr("From (started it)")}</th><th className={th}>{tr("To")}</th><th className={th}>{tr("App")}</th><th className={th}>{tr("Packets →/←")}</th><th className={th}>{tr("Bytes")}</th><th className={th}>{tr("Duration")}</th></tr></thead>
        <tbody>{s.conversations.slice(0, 2000).map((f) => <tr key={f.id} className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/40" onClick={() => showFlow(f.id)}><td className="pr-3 text-cyan-300">{f.id}</td><td className="pr-3">{f.proto}</td><td className="pr-3">{hostPort(f.a, f.aPort)}</td><td className="pr-3">{hostPort(f.b, f.bPort)}{c.names.get(f.b) ? <span className="text-slate-500"> {c.names.get(f.b)}</span> : null}</td><td className="pr-3 text-emerald-300">{f.app ?? ''}{f.sni ? ` ${f.sni}` : ''}</td><td className="pr-3">{f.aToB}/{f.bToA}</td><td className="pr-3">{bytes(f.bytes)}</td><td>{(f.last - f.first).toFixed(3)} s{f.rst ? " " + tr("· reset") : f.fin ? " " + tr("· closed") : ''}</td></tr>)}</tbody></table></div>}

      {tab === 'names' && <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div><p className="text-slate-500">{tr("DNS lookups")}</p>{s.dns.length ? s.dns.map((d) => <div key={d.question} className="font-mono">{d.question}{d.answers.length ? <span className="text-emerald-300"> → {d.answers.join(', ')}</span> : <span className="text-slate-500">{" " + tr("(no answer seen)")}</span>}</div>) : <div className="text-slate-500">{tr("none")}</div>}
          {s.dhcp.length > 0 && <><p className="mt-3 text-slate-500">{tr("DHCP (devices)")}</p>{s.dhcp.map((d) => <div key={d.n} className="font-mono">{d.type} {d.client}{d.hostname ? ` "${d.hostname}"` : ''}{d.requested ? ` asks ${d.requested}` : ''}{d.yiaddr ? ` → ${d.yiaddr}` : ''}</div>)}</>}</div>
        <div><p className="text-slate-500">{tr("Encrypted sites (TLS)")}</p>{s.tls.length ? s.tls.map((t) => <div key={t.flow} className="font-mono"><button className="text-cyan-300 underline" onClick={() => showFlow(t.flow)}>#{t.flow}</button> {t.sni ?? '(no server name)'} <span className="text-slate-500">{hostPort(t.server, t.port)}{t.version ? ` · ${t.version}` : ''}{t.alpn ? ` · ${t.alpn.join('/')}` : ''}</span></div>) : <div className="text-slate-500">{tr("none")}</div>}
          <p className="mt-3 text-slate-500">{tr("Web requests (HTTP)")}</p>{s.http.length ? s.http.map((h, i) => <div key={i} className="break-all font-mono"><button className="text-cyan-300 underline" onClick={() => showFlow(h.flow)}>#{h.flow}</button> {h.method} {h.host ?? h.server}{h.uri}{h.status ? <span className="text-emerald-300"> → {h.status}</span> : null}{h.userAgent ? <span className="text-slate-500"> · {h.userAgent}</span> : null}</div>) : <div className="text-slate-500">{tr("none")}</div>}</div>
      </div>}

      {tab === 'packets' && <div className="mt-3">
        <div className="flex items-center gap-2"><input className="w-96 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" placeholder={tr("tls port:443 · dns example · host:10.0.0.1 · flow:3")} value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); setSel(null); }} /><span className="text-slate-500">{hits.length.toLocaleString()}{" " + tr("match")}</span>
          {hits.length > PAGE && <><button className={btn} disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button><span>{page * PAGE + 1}–{Math.min(hits.length, (page + 1) * PAGE)}</span><button className={btn} disabled={(page + 1) * PAGE >= hits.length} onClick={() => setPage(page + 1)}>›</button></>}</div>
        <div className="mt-2 max-h-[55vh] overflow-auto"><table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>{tr("No.")}</th><th className={th}>{tr("Time")}</th><th className={th}>{tr("From")}</th><th className={th}>{tr("To")}</th><th className={th}>{tr("Len")}</th><th className={th}>{tr("Info")}</th></tr></thead>
          <tbody>{hits.slice(page * PAGE, (page + 1) * PAGE).map((p) => <tr key={p.n} className={`cursor-pointer border-t border-slate-800 ${sel === p.n ? 'bg-amber-500/15' : 'hover:bg-slate-800/40'}`} onClick={() => setSel(p.n)}><td className="pr-3 text-slate-500">{p.n}</td><td className="whitespace-nowrap pr-3">{c.first !== undefined ? (p.ts - c.first).toFixed(6) : p.time}</td><td className="pr-3">{p.src ?? ''}</td><td className="pr-3">{p.dst ?? ''}</td><td className="pr-3">{p.len}</td><td className="break-all">{p.info}</td></tr>)}</tbody></table></div>
        {sel !== null && c.packets[sel - 1] && state.data && <PacketDetail p={c.packets[sel - 1]} data={state.data} c={c} />}
      </div>}

      {tab === 'tshark' && <TsharkPanel path={target.path} />}
    </Card>
  );
}
