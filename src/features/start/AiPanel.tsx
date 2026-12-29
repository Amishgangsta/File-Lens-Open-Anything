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
import { currentLanguage, tr } from '../../locales/ui';
import { useEffect, useRef, useState } from 'react';
import { FromInside } from '../../app/CleanRoom';
import { MarkdownView } from './TextContents';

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
      {ai && !ai.installed && <span className="text-[11px] text-amber-300 md:col-span-3">{choice.harness === 'extra' ? tr("The extra slot runs through Claude Code, which is not installed here.") : `${ai.name} is not installed on this computer (${ai.plan}).`}</span>}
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
  if (!api) return <p className="text-xs text-slate-400">{tr("Available in the File Lens desktop app.")}</p>;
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
        <p className="font-semibold text-slate-200">{tr("Your AI programs")}</p>
        <p className="text-[11px] text-slate-400">{tr("File Lens uses the subscription you already have in each program; nothing is limited or metered by File Lens.")}</p>
        <table className="mt-1 w-full text-[11px]">
          <tbody>{status.ais.map((a) => (
            <tr key={a.id} className="border-t border-slate-800">
              <td className="py-1 pr-2 text-slate-100">{a.id === 'extra' ? `Extra slot (${status.extra.name})` : a.name}</td>
              <td className="pr-2 text-slate-400">{a.plan}</td>
              <td className={a.installed ? 'text-emerald-300' : 'text-slate-500'}>{a.installed ? `${a.version ?? 'installed'}${a.id === 'extra' ? '' : a.signedIn === true ? ' · signed in' : a.signedIn === false ? ' · not signed in' : ''}` : tr("not installed")}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="rounded border border-slate-700/60 p-2">
        <p className="font-semibold text-slate-200">{tr("Extra slot")}</p>
        <p className="text-[11px] text-slate-400">{tr("OpenRouter (any of its models) or any other address that speaks the Anthropic API — DeepSeek, Kimi, a local Ollama — with your key. It runs through Claude Code.")}</p>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          <label>{tr("Name")}<input className={`${field} mt-1 w-full`} value={extra.name} onChange={(e) => setExtra({ ...extra, name: e.target.value })} onBlur={() => void saveExtra({ name: extra.name || null })} /></label>
          <label>{tr("Address")}<input className={`${field} mt-1 w-full font-mono`} value={extra.address} onChange={(e) => setExtra({ ...extra, address: e.target.value })} onBlur={() => void saveExtra({ address: extra.address || null })} placeholder="https://openrouter.ai/api" /></label>
          <label>{tr("Model")}<input className={`${field} mt-1 w-full font-mono`} list="ai-extra-models" value={extra.model} onChange={(e) => setExtra({ ...extra, model: e.target.value })} onBlur={() => void saveExtra({ model: extra.model || null })} placeholder={tr("anthropic/claude-opus-5-5")} />
            <datalist id="ai-extra-models">{(status.ais.find((a) => a.id === 'extra')?.models ?? []).map((m) => <option key={m} value={m} />)}</datalist></label>
          <label>{tr("Key") + " "}{status.extra.keySaved && <span className="text-emerald-300">{tr("(saved)")}</span>}
            <div className="mt-1 flex gap-1">
              <input type="password" autoComplete="off" className={`${field} w-full font-mono`} value={extra.key} onChange={(e) => setExtra({ ...extra, key: e.target.value })} placeholder={status.extra.keySaved ? 'saved — type to replace' : 'your key'} />
              <button className={btn} disabled={!extra.key.trim()} onClick={() => void saveExtra({ key: extra.key })}>{tr("Save")}</button>
              {status.extra.keySaved && <button className={btn} onClick={() => void saveExtra({ key: null })}>{tr("Remove")}</button>}
            </div></label>
        </div>
      </div>
      {err && <p className="text-[11px] text-red-300">{err}</p>}
      <button className={btn} onClick={load}>{tr("Look again")}</button>
    </div>
  );
}

type Step = { at: number; kind: 'tool' | 'text'; text: string; detail?: string };
const clock = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** What the AI is doing, live: clock, steps, its plan with ticks, and every step with its time. */
function Progress({ steps, plan, started, ended, busy }: { steps: Step[]; plan: Array<{ text: string; state: 'todo' | 'doing' | 'done' }>; started: number; ended: number | null; busy: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!busy) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [busy]);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (busy) end.current?.scrollIntoView({ block: 'nearest' }); }, [steps.length, busy]);
  const tools = steps.filter((s) => s.kind === 'tool').length; const last = steps[steps.length - 1];
  return (
    <div className="rounded border border-slate-700 bg-slate-950 p-2">
      <div className="flex flex-wrap items-center gap-x-3 text-[11px]">
        {busy ? <span className="flex items-center gap-1 font-semibold text-cyan-300"><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-cyan-400" />{tr("Working")}</span> : <span className="font-semibold text-emerald-300">{tr("Finished")}</span>}
        <span className="font-mono text-slate-200">{clock((ended ?? now) - started)}</span>
        <span className="text-slate-400">{tools}{" " + tr("tool")}{tools === 1 ? '' : 's'}{" " + tr("used ·") + " "}{steps.length}{" " + tr("step")}{steps.length === 1 ? '' : 's'}</span>
        {busy && last && <span className="truncate text-slate-300">{tr("now:") + " "}{last.kind === 'tool' ? last.text : last.text.slice(0, 80)}</span>}
        {busy && !last && <span className="text-slate-400">{tr("starting the AI and File Lens's tools…")}</span>}
      </div>
      {plan.length > 0 && <ul className="mt-2 space-y-0.5 text-[11px]">{plan.map((p, k) => <li key={k} className={p.state === 'done' ? 'text-emerald-300' : p.state === 'doing' ? 'text-cyan-200' : 'text-slate-400'}>{p.state === 'done' ? '✓' : p.state === 'doing' ? '▸' : '○'} {p.text}</li>)}</ul>}
      <div className="mt-2 max-h-72 overflow-auto font-mono text-[11px]">
        {steps.map((st, k) => <div key={k} className="flex gap-2"><span className="shrink-0 text-slate-600">{clock(st.at - started)}</span>
          {st.kind === 'tool' ? <span className="text-amber-200">▸ {st.text}{st.detail ? <span className="text-slate-500"> {st.detail}</span> : null}</span> : <span className="whitespace-pre-wrap font-sans text-slate-300">{st.text}</span>}</div>)}
        <div ref={end} />
      </div>
    </div>
  );
}

/** Ask the AI chosen for inspecting to tear the target down with File Lens's tools and answer. */
export function AskAi({ target, onBusy }: { target?: string; onBusy?: (b: { busy: boolean; started: number; tools: number } | null) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [path, setPath] = useState(target ?? ''); const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false); const [answer, setAnswer] = useState<AiAskEntry | null>(null); const [err, setErr] = useState('');
  const [steps, setSteps] = useState<Step[]>([]); const [plan, setPlan] = useState<Array<{ text: string; state: 'todo' | 'doing' | 'done' }>>([]);
  const [started, setStarted] = useState<number | null>(null); const [ended, setEnded] = useState<number | null>(null);
  const [history, setHistory] = useState<AiAskEntry[]>([]);
  useEffect(() => { void api?.aiAskHistory().then((h) => setHistory(h.slice(-20).reverse())); }, [api]);
  useEffect(() => api?.onAiEvent((ev) => {
    if (ev.type === 'plan') { setPlan(ev.steps); return; }
    if (ev.type === 'tool') setSteps((l) => [...l, { at: Date.now(), kind: 'tool' as const, text: ev.name.replace(/^mcp__filelens__/, ''), detail: ev.detail }].slice(-500));
    else if (ev.type === 'activity' && ev.text.trim()) setSteps((l) => [...l, { at: Date.now(), kind: 'text' as const, text: ev.text.trim() }].slice(-500));
  }), [api]);
  const toolCount = steps.filter((s) => s.kind === 'tool').length;
  useEffect(() => { onBusy?.(busy && started ? { busy, started, tools: toolCount } : null); }, [busy, started, toolCount, onBusy]);
  if (!api) return null;
  const ask = async () => {
    const t = Date.now(); setBusy(true); setErr(''); setSteps([]); setPlan([]); setAnswer(null); setStarted(t); setEnded(null);
    const r = await api.aiAsk(path.trim(), question.trim(), undefined, undefined, currentLanguage('ai'));
    setBusy(false); setEnded(Date.now()); if (r.ok) { setAnswer(r.result); setHistory((h) => [r.result, ...h].slice(0, 20)); } else setErr(r.error);
  };
  return (
    <div className="space-y-2 text-xs text-slate-300">
      <label className="block">{tr("Target (full path or website address)")}<input className={`${field} mt-1 w-full font-mono`} value={path} onChange={(e) => setPath(e.target.value)} disabled={busy} /></label>
      <label className="block">{tr("Question")}<textarea className={`${field} mt-1 w-full`} rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} disabled={busy} placeholder={tr("What does this program do? Which servers does it talk to? How does the % key work?")} /></label>
      <button className="rounded bg-cyan-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40" disabled={busy || !path.trim() || question.trim().length < 3} onClick={() => void ask()}>{busy ? tr("Tearing it down…") : tr("Ask")}</button>
      {err && <p className="select-text text-[11px] text-red-300">{err}</p>}
      {started && (busy ? <Progress steps={steps} plan={plan} started={started} ended={ended} busy={busy} />
        : <details open={!answer}><summary className="cursor-pointer text-[11px] text-slate-400">{tr("What the AI did (")}{steps.length}{" " + tr("steps,") + " "}{clock((ended ?? started) - started)})</summary><div className="mt-1"><Progress steps={steps} plan={plan} started={started} ended={ended} busy={false} /></div></details>)}
      {answer && <div className="rounded border border-slate-700 p-2"><p className="text-[11px] text-slate-500">{answer.ai}{answer.model ? ` · ${answer.model}` : ''} · {answer.seconds} s</p><p className="mt-1 whitespace-pre-wrap text-slate-100">{answer.answer}</p></div>}
      {history.length > 0 && <details><summary className="cursor-pointer text-[11px] text-slate-400">{tr("Earlier questions (")}{history.length})</summary>
        {history.map((h) => <div key={h.id} className="mt-2 border-t border-slate-800 pt-1"><p className="text-[11px] text-slate-500">{h.at.slice(0, 16).replace('T', ' ')} · {h.ai}{h.model ? ` · ${h.model}` : ''} · {h.target}</p><p className="text-slate-200">Q: {h.question}</p><p className="whitespace-pre-wrap text-slate-300">A: {h.answer}</p></div>)}</details>}
    </div>
  );
}

const STEP_TEXT = { first: 'Each AI is answering on its own', review: 'Each AI is checking the other\'s answer', report: 'Writing the joint report', approval: 'Asking the second AI to approve it' } as const;

/** Joint Analysis: two AIs answer separately, check each other, and agree on one report (objections shown, never dropped). */
export function JointAi({ target }: { target?: string }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [picks, setPicks] = useState<[AiHarnessId, AiHarnessId] | null>(null);
  const [path, setPath] = useState(target ?? ''); const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false); const [step, setStep] = useState(''); const [tools, setTools] = useState<[number, number]>([0, 0]);
  const [result, setResult] = useState<AiJointEntry | null>(null); const [err, setErr] = useState(''); const [started, setStarted] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => { if (!busy) return; const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, [busy]);
  useEffect(() => { if (!busy && target) setPath(target); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void api?.aiStatus().then((r) => {
    if (!r.ok) return; setStatus(r.result);
    const ready = r.result.ais.filter((a) => a.installed && a.id !== 'extra' && a.signedIn !== false).map((a) => a.id);
    setPicks(null);
    const first = ready.includes(r.result.inspect.harness) ? r.result.inspect.harness : ready[0];
    const second = ready.find((id) => id !== first);
    if (first && second) setPicks([first, second]);
  }); }, [api]);
  useEffect(() => api?.onAiJointStep((ev) => {
    if ('step' in ev) setStep(`${STEP_TEXT[ev.step]} (${ev.ai})…`);
    else setTools((t) => (ev.tool === 0 ? [t[0] + 1, t[1]] : [t[0], t[1] + 1]));
  }), [api]);
  if (!api) return null;
  if (!status) return <p className="text-xs text-slate-400">{tr("Looking for the AI programs on this computer…")}</p>;
  const usable = status.ais.filter((a) => a.installed && a.id !== 'extra' && a.signedIn !== false);
  if (usable.length < 2 || !picks) return <p className="text-xs text-slate-400">{tr("Joint Analysis needs two AI programs installed and signed in on this computer.")}</p>;
  const run = async () => {
    setBusy(true); setErr(''); setResult(null); setStep(''); setTools([0, 0]); setStarted(Date.now());
    const r = await api.aiJoint(path.trim(), question.trim(), [{ harness: picks[0] }, { harness: picks[1] }], currentLanguage('ai'));
    setBusy(false); setStep(''); if (r.ok) setResult(r.result); else setErr(r.error);
  };
  const pick = (n: 0 | 1, id: AiHarnessId) => setPicks((p) => { const q = [...(p ?? picks)] as [AiHarnessId, AiHarnessId]; q[n] = id; return q; });
  return (
    <div className="space-y-2 text-xs text-slate-300">
      <div className="grid gap-2 md:grid-cols-2">
        {([0, 1] as const).map((n) => <label key={n} className="block">{n === 0 ? tr("First AI (writes the report)") : tr("Second AI (approves or objects)")}
          <select className={`${field} mt-1 w-full`} value={picks[n]} disabled={busy} onChange={(e) => pick(n, e.target.value as AiHarnessId)}>
            {usable.map((a) => <option key={a.id} value={a.id}>{aiLabel(status, a.id)}</option>)}
          </select></label>)}
      </div>
      <label className="block">{tr("Target (full path or website address)")}<input className={`${field} mt-1 w-full font-mono`} value={path} onChange={(e) => setPath(e.target.value)} disabled={busy} /></label>
      <label className="block">{tr("Question")}<textarea className={`${field} mt-1 w-full`} rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} disabled={busy} placeholder={tr("What does this program do? Which servers does it talk to?")} /></label>
      <button className="rounded bg-cyan-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40" disabled={busy || picks[0] === picks[1] || !path.trim() || question.trim().length < 3} onClick={() => void run()}>{busy ? tr("Working…") : tr("Run Joint Analysis")}</button>
      {picks[0] === picks[1] && <p className="text-[11px] text-amber-300">{tr("Choose two different AIs.")}</p>}
      {busy && <p className="text-[11px] text-cyan-200">{step || 'Starting…'} {clock(Date.now() - started)}{" " + tr("· File Lens tools used:") + " "}{tools[0]}{" " + tr("and") + " "}{tools[1]}</p>}
      {err && <p className="select-text text-[11px] text-red-300">{err}</p>}
      {result && <div className="rounded border border-slate-700 p-2">
        <p className="text-[11px] text-slate-500">{result.ais[0]}{" " + tr("and") + " "}{result.ais[1]} · {result.seconds}{" " + tr("s · saved in") + " "}{result.folder}</p>
        <p className={`mt-1 text-[11px] font-semibold ${result.approved ? 'text-emerald-300' : 'text-amber-300'}`}>{result.approved ? tr("Both AIs approved this report.") : `${result.ais[1]} did not approve this report. Its objections are below.`}</p>
        <div className="mt-2 max-h-[60vh] overflow-y-auto pr-2"><MarkdownView text={result.report} /></div>
        {!result.approved && <div className="mt-2 border-t border-slate-700 pt-2"><p className="text-[11px] font-semibold text-amber-300">{tr("Objections from") + " "}{result.ais[1]}</p><p className="whitespace-pre-wrap text-slate-200">{result.objections}</p></div>}
        <details className="mt-2"><summary className="cursor-pointer text-[11px] text-slate-400">{tr("The two first answers and the two reviews")}</summary>
          {[0, 1].map((n) => <div key={n} className="mt-2 border-t border-slate-800 pt-1"><p className="text-[11px] font-semibold text-slate-300">{result.ais[n]}{tr(": first answer")}</p><p className="whitespace-pre-wrap text-slate-300">{result.first[n]}</p>
            <p className="mt-1 text-[11px] font-semibold text-slate-300">{result.ais[n]}{tr(": review")}</p><p className="whitespace-pre-wrap text-slate-300">{result.reviews[n]}</p></div>)}
        </details>
        <p className="mt-2 text-[11px] text-slate-500">{tr("Agreement between two AIs is not proof. Check each finding against the evidence it cites.")}</p>
      </div>}
    </div>
  );
}

/** The AI window: the choices and the Ask box. */
export function AiPanel({ target, onClose, open = true, onBusy }: { target?: string; onClose: () => void; open?: boolean; onBusy?: (b: { busy: boolean; started: number; tools: number } | null) => void }) {
  // Closes only on a click that starts and ends outside the window, so dragging to select text never closes it.
  const downOutside = useRef(false);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose, open]);
  return (
    <div className={`${open ? 'flex' : 'hidden'} fixed inset-0 z-50 items-start justify-center overflow-auto bg-black/60 p-6`}
      onMouseDown={(e) => { downOutside.current = e.target === e.currentTarget; }}
      onMouseUp={(e) => { if (downOutside.current && e.target === e.currentTarget && !window.getSelection()?.toString()) onClose(); downOutside.current = false; }}>
      <div className="w-full max-w-4xl select-text rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-xl" role="dialog" aria-label="AI">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-slate-100">{tr('AI')}</h2><button className={btn} onClick={onClose}>{tr("Close")}</button></div>
        <div className="mt-3"><AiSettings /></div>
        <h3 className="mt-4 text-sm font-semibold text-slate-100">{tr("Ask the AI to tear it down")}</h3>
        <p className="text-[11px] text-slate-400">{tr("The AI chosen for tearing down uses every File Lens tool on the target and answers with the evidence. It only reads.")}</p>
        <div className="mt-2"><FromInside key={target ?? ''}><AskAi target={target} onBusy={onBusy} /></FromInside></div>
        <h3 className="mt-5 text-sm font-semibold text-slate-100">{tr("Joint Analysis")}</h3>
        <p className="text-[11px] text-slate-400">{tr("Two AIs answer the same question separately, check each other's answers against the evidence, and agree on one report. Disagreements are kept in the report. It only reads.")}</p>
        <div className="mt-2"><FromInside><JointAi target={target} /></FromInside></div>
      </div>
    </div>
  );
}
