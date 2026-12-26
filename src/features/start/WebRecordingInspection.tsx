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
import { ViewInPlainSight } from './ViewInPlainSight';
import { ExplainThis } from './ExplainThis';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { apiSurface, entryKind, filterEntries, maskHeader, maskUrl, readWebRecording, showBody, summariseRecording, type Header, type WebBody, type WebEntry, type WebRecording } from '../../core/netrec';
import { webRecordingEvidence } from './webRecordingEvidence';

const tabBtn = (on: boolean) => `rounded px-2 py-1 ${on ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`;
const th = 'py-1 pr-3 text-left font-normal text-slate-500';
const size = (n?: number) => (n === undefined ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const msText = (n?: number) => (n === undefined ? '' : n < 10 ? `${n.toFixed(1)} ms` : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(2)} s`);
const when = (t?: number) => (t === undefined ? '' : new Date(t).toLocaleString());
const statusColor = (e: WebEntry) => (e.error || e.status === 0 ? 'text-red-300' : (e.status ?? 0) >= 400 ? 'text-amber-300' : (e.status ?? 0) >= 300 ? 'text-cyan-200' : 'text-emerald-300');

function Headers({ h, secrets }: { h: Header[]; secrets: boolean }) {
  if (!h.length) return <p className="text-slate-500">{tr("none")}</p>;
  return <table className="w-full font-mono text-[11px]"><tbody>{h.map(([k, v], i) => <tr key={i} className="align-top"><td className="whitespace-nowrap pr-3 text-slate-400">{k}</td><td className="break-all">{secrets ? v : maskHeader(k, v)}</td></tr>)}</tbody></table>;
}
function Body({ b }: { b?: WebBody }) {
  const img = useMemo(() => (b?.bytes && /^image\//.test(b.mime ?? '') ? URL.createObjectURL(new Blob([b.bytes as BlobPart], { type: b.mime })) : undefined), [b]);
  useEffect(() => () => { if (img) URL.revokeObjectURL(img); }, [img]);
  if (!b) return <p className="text-slate-500">{tr("none")}</p>;
  return <div>
    <p className="text-slate-400">{size(b.size)}{b.wireSize !== undefined ? ` (${size(b.wireSize)} as sent)` : ''}{b.mime ? ` · ${b.mime}` : ''}{b.sha1 ? ` · resources/${b.sha1}` : ''}</p>
    {b.note && <p className="text-amber-300">{b.note}</p>}
    {img ? <img src={img} alt={tr("response body")} className="mt-1 max-h-64 max-w-full border border-slate-700 bg-slate-800" /> : (b.text !== undefined || b.bytes) && <pre className="mt-1 max-h-[40vh] overflow-auto whitespace-pre-wrap break-all rounded bg-slate-950 p-2 font-mono text-[11px]">{showBody(b, 100_000)}</pre>}
  </div>;
}
function Detail({ e, secrets }: { e: WebEntry; secrets: boolean }) {
  const t = e.timings ? Object.entries(e.timings).filter(([, v]) => v > 0) : [];
  const total = t.reduce((a, [, v]) => a + v, 0);
  const colors: Record<string, string> = { blocked: 'bg-slate-500', dns: 'bg-teal-400', connect: 'bg-orange-400', ssl: 'bg-purple-400', send: 'bg-sky-400', wait: 'bg-emerald-400', receive: 'bg-blue-400' };
  return <div className="space-y-3 rounded border border-slate-700 p-3">
    <div><span className="font-mono text-slate-100">{e.method}</span> <span className="break-all font-mono">{secrets ? e.url : maskUrl(e.url)}</span></div>
    <p><span className={statusColor(e)}>{e.status ?? ''} {e.statusText ?? ''}</span>{e.error ? <span className="text-red-300"> {e.error}</span> : null} · {e.httpVersion ?? ''} · {msText(e.time)}{" " + tr("· started") + " "}{when(e.start)}{e.serverIp ? ` · server ${e.serverIp}` : ''}{e.clientIp ? ` · client ${e.clientIp}` : ''}{e.process ? ` · program ${e.process}` : ''}{e.resourceType ? ` · ${e.resourceType}` : ''}</p>
    <p className="text-slate-500">{tr("From the file:") + " "}{e.source}</p>
    {total > 0 && <div><div className="flex h-3 w-full overflow-hidden rounded">{t.map(([k, v]) => <div key={k} className={colors[k] ?? 'bg-slate-400'} style={{ width: `${(v / total) * 100}%` }} title={`${k} ${msText(v)}`} />)}</div><p className="mt-1 text-slate-400">{t.map(([k, v]) => `${k} ${msText(v)}`).join(' · ')}</p></div>}
    {e.query.length > 0 && <div><h4 className="text-slate-400">{tr("Query")}</h4><Headers h={e.query} secrets={secrets} /></div>}
    <div className="grid gap-3 xl:grid-cols-2">
      <div><h4 className="text-slate-400">{tr("Request headers")}</h4><Headers h={e.reqHeaders} secrets={secrets} /><h4 className="mt-2 text-slate-400">{tr("Request body")}</h4><Body b={e.reqBody} /></div>
      <div><h4 className="text-slate-400">{tr("Response headers")}</h4><Headers h={e.resHeaders} secrets={secrets} /><h4 className="mt-2 text-slate-400">{tr("Response body")}</h4><Body b={e.resBody} /></div>
    </div>
    {e.messages && <div><h4 className="text-slate-400">{tr("WebSocket messages (")}{e.messages.length})</h4><div className="max-h-60 overflow-auto font-mono text-[11px]">{e.messages.slice(0, 1000).map((m, i) => <div key={i} className={m.dir === 'sent' ? 'text-sky-300' : 'text-emerald-300'}>{m.dir === 'sent' ? '→' : '←'} {m.text.slice(0, 500)}</div>)}</div></div>}
    {e.producer && <div><h4 className="text-slate-400">{tr("Other fields from the recording tool")}</h4><p className="break-all font-mono text-[11px]">{Object.entries(e.producer).map(([k, v]) => `${k}=${String(v)}`).join(' · ')}</p></div>}
  </div>;
}

export function WebRecordingInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; rec?: WebRecording }>({ loading: true });
  const [tab, setTab] = useState<'overview' | 'requests' | 'api' | 'actions' | 'quic'>('overview');
  const [find, setFind] = useState(''); const [pick, setPick] = useState<number | null>(null); const [secrets, setSecrets] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let b: Uint8Array;
        if (file) b = new Uint8Array(await file.arrayBuffer());
        else { const r = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!r) throw new Error('The file is not available.'); b = new Uint8Array(r.buffer); }
        const rec = await readWebRecording(b, target.name);
        if (alive) { setState({ loading: false, rec }); onEvidence(webRecordingEvidence(target, rec)); }
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
  }, [target.path, target.sha256, file]); // eslint-disable-line react-hooks/exhaustive-deps
  const rec = state.rec;
  const sum = useMemo(() => (rec ? summariseRecording(rec) : null), [rec]);
  const api = useMemo(() => (rec ? apiSurface(rec.entries) : []), [rec]);
  const shown = useMemo(() => (rec ? filterEntries(rec.entries, find) : []), [rec, find]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the recording…")}</p></Card>;
  if (state.error || !rec || !sum) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const sel = pick !== null ? rec.entries.find((e) => e.n === pick) : undefined;
  const tabs: [typeof tab, string][] = [['overview', 'Overview'], ['requests', `Requests (${rec.entries.length})`], ['api', `API surface (${api.filter((r) => r.kind === 'api').length})`]];
  if (rec.actions) tabs.push(['actions', `Actions and console (${rec.actions.length})`]);
  if (rec.quic) tabs.push(['quic', `QUIC connections (${rec.quic.length})`]);
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{rec.format}{rec.version ? ` · ${rec.version}` : ''}</h3>
      <p className="mt-1">{rec.creator ? `Made by ${rec.creator}` : tr("Maker not recorded")}{rec.browser ? ` · browser ${rec.browser}` : ''} · {sum.requests}{" " + tr("request")}{sum.requests === 1 ? '' : 's'} · {sum.hosts.length}{" " + tr("host")}{sum.hosts.length === 1 ? '' : 's'} · {size(sum.bytes)}{" " + tr("of responses")}{sum.from ? ` · ${when(sum.from)} to ${when(sum.to)}` : ''}</p>
      <p className="text-slate-400">{tr("Read by File Lens itself: no recorded address is contacted. Common sensitive fields are masked by default. Review the recording before sharing.")}</p>
      <ExplainThis path={target.path} />
      <ViewInPlainSight target={target} />
      {rec.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
      <div className="mt-3 flex flex-wrap items-center gap-1">{tabs.map(([k, l]) => <button key={k} className={tabBtn(tab === k)} onClick={() => setTab(k)}>{l}</button>)}
        <label className="ml-auto flex items-center gap-1 text-slate-400"><input type="checkbox" checked={secrets} onChange={(e) => setSecrets(e.target.checked)} />{" " + tr("Show secret values")}</label></div>

      {tab === 'overview' && <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div><h4 className="text-slate-400">{tr("Hosts")}</h4><table className="w-full"><tbody>{sum.hosts.slice(0, 40).map((h) => <tr key={h.host} className="border-t border-slate-800"><td className="py-0.5 pr-3 font-mono">{h.host || '(none)'}</td><td className="pr-3 text-slate-400">{h.requests}</td><td className="pr-3 text-slate-400">{size(h.bytes)}</td><td className="font-mono text-slate-500">{h.ips.join(' ')}</td></tr>)}</tbody></table></div>
        <div className="space-y-2">
          <p><span className="text-slate-400">{tr("Answers:")}</span> {Object.entries(sum.statuses).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>
          <p><span className="text-slate-400">{tr("Methods:")}</span> {Object.entries(sum.methods).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>
          <p><span className="text-slate-400">{tr("Kinds:")}</span> {Object.entries(sum.kinds).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>
          {sum.processes.length > 0 && <p><span className="text-slate-400">{tr("Programs:")}</span> {sum.processes.join(', ')}</p>}
          {sum.auth.length > 0 && <div><h4 className="text-slate-400">{tr("Credentials sent")}</h4>{sum.auth.map((a, i) => <p key={i} className="font-mono">{a.host} · {a.header}: {a.value}</p>)}</div>}
          {sum.cookies.length > 0 && <div><h4 className="text-slate-400">{tr("Cookies set")}</h4>{sum.cookies.slice(0, 30).map((c, i) => <p key={i} className="font-mono">{c.host} · {c.name}{c.flags ? ` (${c.flags})` : ''}</p>)}</div>}
          {sum.failed.length > 0 && <div><h4 className="text-red-300">{tr("Failed")}</h4>{sum.failed.slice(0, 20).map((f) => <p key={f.entry} className="break-all font-mono">{f.url}: {f.error}</p>)}</div>}
          {sum.slowest.length > 0 && <div><h4 className="text-slate-400">{tr("Slowest")}</h4>{sum.slowest.map((x) => <p key={x.entry} className="break-all font-mono">{msText(x.time)} {x.method} {x.url}</p>)}</div>}
        </div>
      </div>}

      {tab === 'requests' && <div className="mt-3 space-y-3">
        <input className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1" placeholder={tr("Filter: words, host:, status:404 or 4xx, method:post, type:api/image/script, mime:")} value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="max-h-[45vh] overflow-auto"><table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>#</th><th className={th}>{tr("Method")}</th><th className={th}>{tr("Status")}</th><th className={th}>{tr("Address")}</th><th className={th}>{tr("Kind")}</th><th className={th}>{tr("Size")}</th><th className={th}>{tr("Time")}</th></tr></thead>
          <tbody>{shown.slice(0, 3000).map((e) => <tr key={e.n} className={`cursor-pointer border-t border-slate-800 ${pick === e.n ? 'bg-amber-500/15' : 'hover:bg-slate-800/50'}`} onClick={() => setPick(e.n)}><td className="pr-3 text-slate-500">{e.n}</td><td className="pr-3">{e.method}</td><td className={`pr-3 ${statusColor(e)}`}>{e.error && !e.status ? tr("failed") : e.status ?? ''}</td><td className="max-w-[40rem] truncate pr-3" title={secrets ? e.url : maskUrl(e.url)}>{e.host}{secrets ? e.url.slice(e.url.indexOf(e.host) + e.host.length) : maskUrl(e.url).slice(maskUrl(e.url).indexOf(e.host) + e.host.length)}</td><td className="pr-3 text-slate-400">{e.protocol ?? entryKind(e)}</td><td className="pr-3 text-slate-400">{size(e.resBody?.size)}</td><td className="text-slate-400">{msText(e.time)}</td></tr>)}</tbody></table></div>
        {sel ? <Detail e={sel} secrets={secrets} /> : <p className="text-slate-500">{tr("Click a request to see its headers, bodies and timings.")}</p>}
      </div>}

      {tab === 'api' && <div className="mt-3 max-h-[70vh] overflow-auto"><p className="mb-2 text-slate-400">{tr("Requests grouped by method, origin and path (ids replaced by") + " "}{'{n}'}, {tr("{uuid}")}, {tr("{hex}")}, {tr("{token}")}{tr("). JSON bodies are shown as outlines without their values.")}</p>
        <table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>{tr("Kind")}</th><th className={th}>{tr("Route")}</th><th className={th}>{tr("Count")}</th><th className={th}>{tr("Answers")}</th><th className={th}>{tr("Query")}</th><th className={th}>{tr("Request body")}</th><th className={th}>{tr("Response")}</th></tr></thead>
          <tbody>{api.map((r) => <tr key={r.key} className="border-t border-slate-800 align-top"><td className="pr-3 text-slate-400">{r.kind}</td><td className="break-all pr-3"><span className="text-slate-100">{r.method}</span> {r.origin}{r.template}</td><td className="pr-3">{r.count}</td><td className="pr-3">{Object.entries(r.statuses).map(([k, v]) => `${k}×${v}`).join(' ')}</td><td className="pr-3">{r.queryKeys.join(', ')}</td><td className="max-w-[18rem] break-words pr-3 text-cyan-200">{r.requestOutline ?? ''}</td><td className="max-w-[22rem] break-words text-cyan-200">{r.responseOutline ?? r.mime ?? ''}</td></tr>)}</tbody></table></div>}

      {tab === 'actions' && rec.actions && <div className="mt-3 space-y-3">
        {rec.trace && <p>{rec.trace.browser}{" " + tr("on") + " "}{rec.trace.platform}{rec.trace.title ? ` · “${rec.trace.title}”` : ''}{rec.trace.viewport ? ` · ${rec.trace.viewport}` : ''} · {rec.trace.screenshots}{" " + tr("screenshots ·") + " "}{rec.trace.snapshots}{" " + tr("page snapshots")}</p>}
        <table className="w-full font-mono text-[11px]"><thead><tr><th className={th}>{tr("Action")}</th><th className={th}>{tr("Details")}</th><th className={th}>{tr("Time")}</th><th className={th}>{tr("Result")}</th></tr></thead>
          <tbody>{rec.actions.map((a) => <tr key={a.callId} className="border-t border-slate-800 align-top" title={a.source}><td className="pr-3 text-slate-100">{a.title}</td><td className="max-w-[30rem] break-all pr-3">{secrets ? a.params : a.params.replace(/(value|text)=[^,]*/g, (m) => (/pass|secret|token/i.test(a.title + a.params) ? `${m.split('=')[0]}=•••` : m))}</td><td className="pr-3">{msText(a.time)}</td><td className={a.error ? 'text-red-300' : 'text-emerald-300'}>{a.error ?? 'ok'}</td></tr>)}</tbody></table>
        {rec.console && rec.console.length > 0 && <div><h4 className="text-slate-400">{tr("Console (")}{rec.console.length})</h4>{rec.console.slice(0, 500).map((c, i) => <p key={i} className={`font-mono ${/error/.test(c.type) ? 'text-red-300' : /warn/.test(c.type) ? 'text-amber-300' : ''}`}>[{c.type}] {c.text}{c.where ? <span className="text-slate-500"> — {c.where}</span> : null}</p>)}</div>}
      </div>}

      {tab === 'quic' && rec.quic && <div className="mt-3 space-y-2">{rec.quic.map((c) => <div key={c.n} className="rounded border border-slate-800 p-2">
        <p className="text-slate-100">{tr("Connection") + " "}{c.odcid ?? c.n} · {c.vantage ?? '?'}{" " + tr("side")}{c.remote ? ` · ${c.local ?? '?'} → ${c.remote}` : ''}{c.version ? ` · version ${c.version}` : ''}{c.alpn ? ` · ${c.alpn}` : ''}</p>
        <p>{tr("Sent") + " "}{c.packetsSent}{" " + tr("packets (")}{size(c.bytesSent)}{tr(") · received") + " "}{c.packetsReceived} ({size(c.bytesReceived)}{tr(") · lost") + " "}{c.lost} · {c.requests}{" " + tr("HTTP/3 requests")}{c.closed ? ` · closed: ${c.closed}` : ''}</p>
        <p className="text-slate-500">{c.events}{" " + tr("events:") + " "}{Object.entries(c.eventNames).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${v}`).join(' · ')}</p></div>)}</div>}
    </Card>
  );
}
