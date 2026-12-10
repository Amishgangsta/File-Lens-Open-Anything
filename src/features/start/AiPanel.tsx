// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// Free to use, copy, change and share, including commercially,
// as long as this copyright notice and the MIT license are kept.
// See the LICENSE file.
// ============================================================
import { useEffect, useRef, useState } from 'react';

const field = 'rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none disabled:opacity-50';
const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:bg-slate-800 disabled:opacity-40';
const ROLE_TITLE = { inspect: 'Tear down / inspect with', build: 'Put it back together with' } as const;

function aiLabel(s: AiStatus, id: AiHarnessId) {
  const a = s.ais.find((x) => x.id === id); if (!a) return id;
  const name = id === 'extra' ? `Extra slot: ${s.extra.name}` : a.name;
  const state = !a.installed ? 'not installed' : id === 'extra' ? (s.extra.keySaved ? 'key saved' : 'no key yet') : a.signedIn === true ? 'signed in' : a.signedIn === false ? 'not signed in' : 'installed';
  return `${name} — ${state}`;
}

/** One role: which AI and which model. */
function RoleRow({ role, status, onChange }: { role: 'inspect' | 'build'; status: AiStatus; onChange: (s: AiStatus) => void }) {
  const choice = status[role]; const ai = status.ais.find((a) => a.id === choice.harness);
  const [model, setModel] = useState(choice.model ?? ''); const [err, setErr] = useState('');
  const save = async (harness: AiHarnessId, m: string) => { const r = await window.electron!.aiSet(role, harness, m.trim() || null); if (r.ok) { setErr(''); onChange(r.result); } else setErr(r.error); };
  const listId = `ai-models-${role}`; const models = choice.harness === 'extra' ? [...new Set([...(status.extra.model ? [status.extra.model] : []), ...(ai?.models ?? [])])] : ai?.models ?? [];
  return (
    <div className="grid gap-1 md:grid-cols-[13rem_1fr_1fr] md:items-center">
      <span className="text-xs font-semibold text-slate-200">{ROLE_TITLE[role]}</span>
      <select className={field} value={choice.harness} onChange={(e) => { setModel(''); void save(e.target.value as AiHarnessId, ''); }}>
        {status.ais.map((a) => <option key={a.id} value={a.id}>{aiLabel(status, a.id)}</option>)}
      </select>
      <div className="flex gap-1">
        <input className={`${field} w-full`} list={listId} value={model} placeholder={ai?.modelHint ?? 'model'} onChange={(e) => setModel(e.target.value)} onBlur={() => { if (model.trim() !== (choice.model ?? '')) void save(choice.harness, model); }}
          onKeyDown={(e) => { if (e.key === 'Enter') void save(choice.harness, model); }} aria-label={`${ROLE_TITLE[role]}: model`} />
        <datalist id={listId}>{models.map((m) => <option key={m} value={m} />)}</datalist>
      </div>
      {err && <span className="text-[11px] text-red-300 md:col-span-3">{err}</span>}
      {ai && !ai.installed && <span className="text-[11px] text-amber-300 md:col-span-3">{choice.harness === 'extra' ? 'The extra slot runs through Claude Code, which is not installed here.' : `${ai.name} is not installed on this computer (${ai.plan}).`}</span>}
    </div>
  );
}

/** Settings → AI: the subscription programs found here, the two choices and the extra slot. */
export function AiSettings({ compact, onChanged }: { compact?: 'build' | 'inspect'; onChanged?: () => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [status, setStatus] = useState<AiStatus | null>(null); const [err, setErr] = useState('');
  const [extra, setExtra] = useState({ name: '', address: '', model: '', key: '' });
  const load = () => { void api?.aiStatus().then((r) => { if (r.ok) { setStatus(r.result); setExtra({ name: r.result.extra.name, address: r.result.extra.address, model: r.result.extra.model ?? '', key: '' }); } else setErr(r.error); }); };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!api) return <p className="text-xs text-slate-400">Available in the File Lens desktop app.</p>;
  if (!status) return <p className="text-xs text-slate-400">{err || 'Looking for the AI programs on this computer…'}</p>;
  if (compact) return <RoleRow key={`${status[compact].harness}:${status[compact].model ?? ''}`} role={compact} status={status} onChange={(s) => { setStatus(s); onChanged?.(); }} />;
  const saveExtra = async (patch: Parameters<NonNullable<typeof api>['aiExtra']>[0]) => { const r = await api.aiExtra(patch); if (r.ok) { setErr(''); setStatus(r.result); setExtra((x) => ({ ...x, key: '' })); } else setErr(r.error); };
  return (
    <div className="space-y-3 text-xs text-slate-300">
      <div className="space-y-2">
        <RoleRow key={`i:${status.inspect.harness}:${status.inspect.model ?? ''}`} role="inspect" status={status} onChange={setStatus} />
        <RoleRow key={`b:${status.build.harness}:${status.build.model ?? ''}`} role="build" status={status} onChange={setStatus} />
      </div>
      <div>
        <p className="font-semibold text-slate-200">Your AI programs</p>
        <p className="text-[11px] text-slate-400">File Lens uses the subscription you already have in each program; nothing is limited or metered by File Lens.</p>
        <table className="mt-1 w-full text-[11px]">
          <tbody>{status.ais.map((a) => (
            <tr key={a.id} className="border-t border-slate-800">
              <td className="py-1 pr-2 text-slate-100">{a.id === 'extra' ? `Extra slot (${status.extra.name})` : a.name}</td>
              <td className="pr-2 text-slate-400">{a.plan}</td>
              <td className={a.installed ? 'text-emerald-300' : 'text-slate-500'}>{a.installed ? `${a.version ?? 'installed'}${a.id === 'extra' ? '' : a.signedIn === true ? ' · signed in' : a.signedIn === false ? ' · not signed in' : ''}` : 'not installed'}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="rounded border border-slate-700/60 p-2">
        <p className="font-semibold text-slate-200">Extra slot</p>
        <p className="text-[11px] text-slate-400">OpenRouter (any of its models) or any other address that speaks the Anthropic API — DeepSeek, Kimi, a local Ollama — with your key. It runs through Claude Code.</p>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          <label>Name<input className={`${field} mt-1 w-full`} value={extra.name} onChange={(e) => setExtra({ ...extra, name: e.target.value })} onBlur={() => void saveExtra({ name: extra.name || null })} /></label>
          <label>Address<input className={`${field} mt-1 w-full font-mono`} value={extra.address} onChange={(e) => setExtra({ ...extra, address: e.target.value })} onBlur={() => void saveExtra({ address: extra.address || null })} placeholder="https://openrouter.ai/api" /></label>
          <label>Model<input className={`${field} mt-1 w-full font-mono`} list="ai-extra-models" value={extra.model} onChange={(e) => setExtra({ ...extra, model: e.target.value })} onBlur={() => void saveExtra({ model: extra.model || null })} placeholder="anthropic/claude-opus-5-5" />
            <datalist id="ai-extra-models">{(status.ais.find((a) => a.id === 'extra')?.models ?? []).map((m) => <option key={m} value={m} />)}</datalist></label>
          <label>Key {status.extra.keySaved && <span className="text-emerald-300">(saved)</span>}
            <div className="mt-1 flex gap-1">
              <input type="password" autoComplete="off" className={`${field} w-full font-mono`} value={extra.key} onChange={(e) => setExtra({ ...extra, key: e.target.value })} placeholder={status.extra.keySaved ? 'saved — type to replace' : 'your key'} />
              <button className={btn} disabled={!extra.key.trim()} onClick={() => void saveExtra({ key: extra.key })}>Save</button>
              {status.extra.keySaved && <button className={btn} onClick={() => void saveExtra({ key: null })}>Remove</button>}
            </div></label>
        </div>
      </div>
      {err && <p className="text-[11px] text-red-300">{err}</p>}
      <button className={btn} onClick={load}>Look again</button>
    </div>
  );
}

/** Ask the AI chosen for inspecting to tear the target down with File Lens's tools and answer. */
export function AskAi({ target }: { target?: string }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [path, setPath] = useState(target ?? ''); const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false); const [lines, setLines] = useState<string[]>([]); const [answer, setAnswer] = useState<AiAskEntry | null>(null); const [err, setErr] = useState('');
  const [history, setHistory] = useState<AiAskEntry[]>([]);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => { void api?.aiAskHistory().then((h) => setHistory(h.slice(-20).reverse())); }, [api]);
  useEffect(() => api?.onAiEvent((ev) => setLines((l) => [...l, ev.type === 'tool' ? `▸ ${ev.name}${ev.detail ? ` ${ev.detail}` : ''}` : ev.type === 'activity' ? ev.text : ev.type === 'plan' ? `plan: ${ev.steps.map((s) => s.text).join(' · ')}` : ''].filter(Boolean).slice(-200))), [api]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [lines.length]);
  if (!api) return null;
  const ask = async () => {
    setBusy(true); setErr(''); setLines([]); setAnswer(null);
    const r = await api.aiAsk(path.trim(), question.trim());
    setBusy(false); if (r.ok) { setAnswer(r.result); setHistory((h) => [r.result, ...h].slice(0, 20)); } else setErr(r.error);
  };
  return (
    <div className="space-y-2 text-xs text-slate-300">
      <label className="block">Target (full path or website address)<input className={`${field} mt-1 w-full font-mono`} value={path} onChange={(e) => setPath(e.target.value)} disabled={busy} /></label>
      <label className="block">Question<textarea className={`${field} mt-1 w-full`} rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} disabled={busy} placeholder="What does this program do? Which servers does it talk to? How does the % key work?" /></label>
      <button className="rounded bg-cyan-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40" disabled={busy || !path.trim() || question.trim().length < 3} onClick={() => void ask()}>{busy ? 'Tearing it down…' : 'Ask'}</button>
      {err && <p className="text-[11px] text-red-300">{err}</p>}
      {(busy || lines.length > 0) && !answer && <div className="max-h-40 overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-400">{lines.map((l, i) => <div key={i}>{l}</div>)}<div ref={end} /></div>}
      {answer && <div className="rounded border border-slate-700 p-2"><p className="text-[11px] text-slate-500">{answer.ai}{answer.model ? ` · ${answer.model}` : ''} · {answer.seconds} s</p><p className="mt-1 whitespace-pre-wrap text-slate-100">{answer.answer}</p></div>}
      {history.length > 0 && <details><summary className="cursor-pointer text-[11px] text-slate-400">Earlier questions ({history.length})</summary>
        {history.map((h) => <div key={h.id} className="mt-2 border-t border-slate-800 pt-1"><p className="text-[11px] text-slate-500">{h.at.slice(0, 16).replace('T', ' ')} · {h.ai}{h.model ? ` · ${h.model}` : ''} · {h.target}</p><p className="text-slate-200">Q: {h.question}</p><p className="whitespace-pre-wrap text-slate-300">A: {h.answer}</p></div>)}</details>}
    </div>
  );
}

/** The AI window: the choices and the Ask box. */
export function AiPanel({ target, onClose, open = true }: { target?: string; onClose: () => void; open?: boolean }) {
  // Closes only on a click that starts and ends outside the window, so dragging to select text never closes it.
  const downOutside = useRef(false);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose, open]);
  return (
    <div className={`${open ? 'flex' : 'hidden'} fixed inset-0 z-50 items-start justify-center overflow-auto bg-black/60 p-6`}
      onMouseDown={(e) => { downOutside.current = e.target === e.currentTarget; }}
      onMouseUp={(e) => { if (downOutside.current && e.target === e.currentTarget && !window.getSelection()?.toString()) onClose(); downOutside.current = false; }}>
      <div className="w-full max-w-4xl select-text rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-xl" role="dialog" aria-label="AI">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-slate-100">AI</h2><button className={btn} onClick={onClose}>Close</button></div>
        <div className="mt-3"><AiSettings /></div>
        <h3 className="mt-4 text-sm font-semibold text-slate-100">Ask the AI to tear it down</h3>
        <p className="text-[11px] text-slate-400">The AI chosen for tearing down uses every File Lens tool on the target and answers with the evidence. It only reads.</p>
        <div className="mt-2"><AskAi key={target ?? ''} target={target} /></div>
      </div>
    </div>
  );
}
