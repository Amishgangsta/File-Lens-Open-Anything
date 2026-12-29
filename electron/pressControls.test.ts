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
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ALONE, everyControl, heldBack, NO_WORKERS, pressControls, PROBE_LIST, PROBE_SNAP, SILENT, type Control, type Press, type ProbeSnap } from './pressControls';

beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
const HOME = 'https://a.test/', still: ProbeSnap = { url: HOME, texts: ['Shop', 'Menu'], expanded: '', dialogs: 0, y: 0 };
type Effect = { shows?: string[]; hides?: string[]; goes?: string; opens?: string; tells?: Partial<Press>; silent?: boolean; /** Why the click does not happen. */ not?: string; leaves?: string; /** How far down it stands, and how far down the page is after it was pressed. */ below?: number; ends?: number };
/** A control as the list gives it: its label alone, or with what else is known of it. */
type Item = string | (Partial<Control> & { label: string });
type Options = { frames?: () => Promise<boolean>; reload?: () => Promise<void>; signedIn?: boolean; workers?: boolean | (() => boolean); controlled?: boolean; /** The controls after each load, from the first one on; the last one stays. */ loads?: Item[][] };
const control = (item: Item, i: number): Control => { const c = typeof item === 'string' ? { label: item } : item; return { kind: 'button', who: c.label, bare: c.label.replace(/\d+/g, ''), id: '', near: '', ...c, i }; };
/** A page whose controls each have one effect, until it is loaded afresh. An effect goes by the control's id, else by its label. */
function page(effects: Record<string, Effect>, o: Options = {}) {
  let done: Effect = {}, watched: Press | null = null, loads = 0, holding = false, now: Control[] = []; const said: string[] = [], pressed: string[] = [], say = (what: string) => { said.push(`${what}${holding ? ' (held)' : ''}`); };
  const js = async <T,>(code: string): Promise<T> => {
    if (code === NO_WORKERS || code === SILENT) { say(code === SILENT ? 'silent' : 'no workers'); return true as T; }
    if (code.includes('serviceWorker.controller')) return !!o.controlled as T;
    if (code === PROBE_LIST) return (now = (o.loads ? o.loads[Math.min(loads, o.loads.length) - 1] : Object.keys(effects)).map(control)) as T;
    if (code === PROBE_SNAP) { if (done.silent) throw new Error('The page did not answer within 8 s.'); return { ...still, url: done.goes ?? HOME, y: done.ends ?? done.below ?? 0, ...(done.opens ? { opened: done.opens } : {}), ...(done.leaves ? { to: done.leaves } : {}), texts: [...still.texts.filter((t) => !done.hides?.includes(t)), ...(done.shows ?? [])] } as T; }
    const c = now[Number(/data-fl-probe="(\d+)"/.exec(code)![1])], e = effects[c.id || c.label] ?? {}; if (e.not) return e.not as T;
    expect(code).toContain(`whoIs(el) !== ${JSON.stringify(c.who)} || (el.id || '') !== ${JSON.stringify(c.id)}`);
    if (!holding) throw new Error('pressed without holding anything back'); pressed.push(c.id || c.label);
    done = e; Object.assign(watched!, e.tells); return (e.below ?? 0) as T;
  };
  const p = { js, url: () => done.goes ?? HOME, watch: (w: Press | null) => { watched = w; }, signedIn: o.signedIn, workers: () => typeof o.workers === 'function' ? o.workers() : !!o.workers,
    hold: (on: boolean) => { if (on !== holding) { holding = on; said.push(on ? 'hold' : 'let go'); } }, leave: async () => { say('leave'); done = {}; }, inFrames: async (code: string) => { if (code === SILENT) say('frames silent'); return o.frames ? o.frames() : true; }, before: async (code: string) => { if (code === ALONE) say('alone'); return () => say('not alone'); },
    reload: async () => { say('load'); if (loads++) await o.reload?.(); done = {}; } };
  return { press: async (time?: number) => { let over = false; const got = pressControls(p, () => {}, time).finally(() => { over = true; }); got.catch(() => {}); while (!over) await vi.advanceTimersByTimeAsync(1000); return got; }, loads: () => loads, said, pressed };
}

it('presses every control, says what each did and puts the page back only when it changed', async () => {
  const p = page({ Open: { shows: ['More'] }, Nothing: {}, About: { goes: HOME + 'about' }, Part: { goes: HOME + '#part' }, Window: { opens: 'https://b.test/' }, Popup: { tells: { newWindow: 'about:blank' } }, Away: { tells: { to: 'https://c.test/' } }, Next: { leaves: HOME + 'next' }, Below: { below: 900 }, Top: { below: 900, ends: 0 }, Close: { hides: ['Menu'] } });
  const { did, why } = await p.press(); expect(why).toBeUndefined();
  expect(did.map((d) => [d.label, d.result, d.to ?? [...d.appeared, ...d.disappeared].join()])).toEqual([['Open', 'opened', 'More'], ['Nothing', 'nothing seen', ''], ['About', 'went to', HOME + 'about'], ['Part', 'jumped to', '#part'], ['Window', 'new window', 'https://b.test/'], ['Popup', 'new window', 'about:blank'], ['Away', 'went to', 'https://c.test/'], ['Next', 'went to', HOME + 'next'], ['Below', 'nothing seen', ''], ['Top', 'scrolled', ''], ['Close', 'closed', 'Menu']]); // that File Lens brought it into view is not what it did
  expect(p.loads()).toBe(6); // twice before the first press, then after Open, About, Part, Close
});
it('holds everything back from before the first press until the page has been left, each time, and lets go for good at the end', async () => {
  const p = page({ Open: { shows: ['More'] }, Like: { tells: { held: ['POST /api/like', 'POST /api/like', 'POST b.test/count'] } } }), { did } = await p.press();
  expect(p.said).toEqual(['alone', 'no workers', 'load', 'load', 'hold', 'silent (held)', 'frames silent (held)', 'leave (held)', 'let go', 'load', 'hold', 'silent (held)', 'frames silent (held)', 'leave (held)', 'let go', 'not alone']);
  expect(did.map((d) => d.held)).toEqual([undefined, ['POST /api/like', 'POST b.test/count']]); // no word of it where nothing was held back
});
it('presses nothing at all where the person is signed in, and does not touch the page', async () => {
  const p = page({ Follow: {}, Menu: {} }, { signedIn: true });
  expect(await p.press()).toEqual({ did: [], why: 'Nothing was pressed: you are signed in there.' }); expect(p.said).toEqual([]); expect(p.pressed).toEqual([]);
});
it('presses nothing when a worker of the site could send what is held back', async () => {
  const p = page({ Menu: {} }, { controlled: true }); expect(await p.press()).toEqual({ did: [], why: '0 of 1 were pressed: a worker of the site runs there, and what it sends can not be held back.' }); expect(p.pressed).toEqual([]);
  const running = page({ Menu: {} }, { workers: true });
  expect((await running.press()).why).toMatch(/worker/); expect(running.pressed).toEqual([]);
});
it('leaves the controls alone if a frame never answers', async () => {
  const p = page({ Menu: {} }, { frames: () => new Promise(() => {}) });
  expect((await p.press()).why).toMatch(/frame/); expect(p.pressed).toEqual([]);
});
it('checks a replacement frame before pressing again even when the page looks unchanged', async () => {
  let checks = 0;
  const p = page({ Menu: {}, Next: {} }, { frames: async () => ++checks === 1 });
  expect((await p.press()).why).toMatch(/frame/); expect(p.pressed).toEqual(['Menu']);
});
it('stops when a worker starts while waiting for a frame', async () => {
  let running = false;
  const p = page({ Menu: {} }, { frames: async () => { running = true; return true; }, workers: () => running });
  expect((await p.press()).why).toMatch(/worker/); expect(p.pressed).toEqual([]);
});
const ids = (...all: string[]) => all.map((id) => ({ label: 'Save', id }));
it('takes another id for another control: both get their turn, and neither is taken for the other', async () => {
  const p = page({ 'save-draft': { shows: ['1'] }, publish: { shows: ['2'] } }, { loads: [ids('save-draft'), ids('save-draft'), ids('publish')] }), { did, why } = await p.press();
  expect(p.pressed).toEqual(['save-draft', 'publish']); expect(did.map((d) => d.appeared.join())).toEqual(['1', '2']); expect(why).toBeUndefined();
});
it('knows two alike again when they have changed places', async () => {
  const a = ids('a', 'b'), b = ids('b', 'a'), p = page({ a: { shows: ['A'] }, b: { shows: ['B'] } }, { loads: [a, a, b] }), { did } = await p.press();
  expect(p.pressed).toEqual(['a', 'b']); expect(did.map((d) => [d.near, d.appeared.join()])).toEqual([['#a', 'A'], ['#b', 'B']]);
});
it('does not press one twice because its id is made up anew at every load', async () => {
  const p = page({}, { loads: [ids('r1'), ids('r2'), ids('r3'), ids('r4')] }), { did, why } = await p.press();
  expect(did).toHaveLength(1); expect(why).toBeUndefined();
});
it('presses each of several that nothing tells apart once, by number', async () => {
  const p = page({ Add: { shows: ['x'] } }, { loads: [['Add', 'Add', 'Add']] }), { did, why } = await p.press();
  expect(did.map((d) => d.near)).toEqual(['1/3', '2/3', '3/3']); expect(why).toBeUndefined();
});
it('says which of several was pressed by the text around it', async () => {
  const two = [{ label: 'Read more', near: 'Winter coats' }, { label: 'Read more', near: 'Boots' }], { did } = await page({}, { loads: [two] }).press();
  expect(did.map((d) => d.near)).toEqual(['Winter coats', 'Boots']);
});
it('presses one that turns up later, and says of one that is gone that it was', async () => {
  const p = page({ One: { shows: ['1'] }, Two: { shows: ['2'] }, New: {} }, { loads: [['One', 'Two'], ['One', 'Two'], ['New', 'One']] }), { did, why } = await p.press();
  expect(p.pressed).toEqual(['One', 'New']); expect(did).toHaveLength(2); expect(why).toBe('2 of 3 were pressed: "Two" was gone.');
  expect(p.loads()).toBe(5); // two more looks for it
});
it('gives up on one that changes just before every click, with the reason, and presses the others', async () => {
  const p = page({ a: { not: 'it may not be pressed any more' }, b: {} }), { did, why } = await p.press();
  expect(did.map((d) => d.label)).toEqual(['b']); expect(why).toBe('1 of 2 were pressed: "a": it may not be pressed any more.'); expect(p.loads()).toBe(2);
});
it('presses all of a long page', async () => {
  const { did, why } = await page(Object.fromEntries(Array.from({ length: 48 }, (_, i) => [`control ${'x'.repeat(i)}`, {}]))).press();
  expect(did).toHaveLength(48); expect(why).toBeUndefined();
});
it('says that the time was over: ten minutes for a page', async () => {
  const five = { a: { shows: ['x'] }, b: { shows: ['x'] }, c: { shows: ['x'] }, d: {}, e: {} }, slow = (ms: number) => ({ reload: () => new Promise<void>((r) => setTimeout(r, ms)) });
  expect((await page(five, slow(40000)).press()).why).toBeUndefined();
  const { did, why } = await page(five, slow(250000)).press(); expect(did).toHaveLength(3); expect(why).toBe('3 of 5 were pressed: the time for one page (600 s) was over.');
});
it('does not call a page that gives no answer "closed", and does not lose a control without a word', async () => {
  const p = page({ Busy: { silent: true }, Gone: { not: 'it was not there any more' }, Fine: { shows: ['x'] } }), { did, why } = await p.press();
  expect(did.map((d) => [d.label, d.result])).toEqual([['Fine', 'opened']]); expect(why).toBe('1 of 3 were pressed: "Busy": the page did not answer afterwards; "Gone": it was not there any more.');
});
it('stops when the page does not come back', async () => {
  let n = 0;
  const p = page({ a: { shows: ['x'] }, b: {}, c: {} }, { reload: async () => { if (++n > 1) throw new Error('The page did not answer within 8 s.'); } }), { did, why } = await p.press();
  expect(did).toHaveLength(1); expect(why).toBe('1 of 3 were pressed: the page did not come back (The page did not answer within 8 s).'); expect(p.said.slice(-2)).toEqual(['leave', 'not alone']);
});
// The register of controls by itself, over many made-up pages: `me` is which control it really is.
const one = (label: string, x: Partial<Control> = {}): Control => ({ i: 0, label, kind: 'button', who: `["BUTTON","button",false,"","","","","","${label}"]`, bare: `["BUTTON","button",false,"","${label.replace(/\d+/g, '')}"]`, id: '', near: '', ...x });
type Truth = Control & { me: string };
const placed = (all: Truth[]) => all.map((x, i) => ({ ...x, i }));
/** Goes through the loads as the scan does. */
function story(page: (load: number) => Truth[], most = 200) {
  const book = everyControl(), pressed: string[] = [], met = new Set<string>(); let load = 1, looks = 0;
  const come = (n: number) => { const l = placed(page(n)); l.forEach((x) => met.add(x.me)); book.met(l); return l; }; come(0); let now = come(1);
  while (pressed.length < most) { const x = book.next(now, looks < 2) as Truth | undefined; if (!x && (looks === 2 || !book.left())) break; if (x) { pressed.push(x.me); book.done(x); } else looks++; now = come(++load); }
  return { pressed, gone: book.gone().map((x) => (x as Truth).me), all: book.all(), met: [...met].sort() };
}
let seed = 7; const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const mix = <T,>(a: T[]) => { const b = [...a]; for (let k = b.length - 1; k > 0; k--) { const j = rnd(k + 1); [b[k], b[j]] = [b[j], b[k]]; } return b; };
const aside: Truth = { ...one('Other'), me: 'o' }, extra: Truth = { ...one('More'), me: 'm' };
it('everyone who can be told apart and was there gets exactly one turn, in any order', () => {
  const wrong: string[] = [];
  for (let run = 0; run < 400 && wrong.length < 6; run++) {
    const size = 1 + rnd(5), way = rnd(3), all: Truth[] = [], from: number[] = [];
    for (let g = 0; g < 1 + rnd(3); g++) for (let k = 0; k < size; k++) { all.push({ ...one(way === 1 ? `G${'abc'[g]} ${k + 1}` : `G${'abc'[g]}`, way === 0 ? { id: `id-${g}-${k}` } : way === 2 ? { near: `text ${'vwxyz'[k]}` } : {}), me: `${g}${k}` }); from.push(rnd(2) ? 0 : rnd(4)); }
    const r = story((load) => mix(all.filter((_, k) => load >= from[k])));
    if (r.pressed.slice().sort().join(' ') !== r.met.join(' ') || r.gone.length) wrong.push(`run ${run} way ${way} size ${size} from ${from}: pressed ${r.pressed} gone ${r.gone} there ${r.met}`);
  }
  expect(wrong).toEqual([]);
});
it('of n that nothing tells apart n turns are taken, also with ids that are new at every load', () => {
  const wrong: string[] = []; let made = 0;
  for (let run = 0; run < 400 && wrong.length < 6; run++) {
    const size = 1 + rnd(5), from = rnd(3), fresh = !!rnd(2);
    const r = story((load) => (load >= from ? Array.from({ length: size }, (_, k) => ({ ...one('Same', fresh ? { id: `x${made++}` } : {}), me: `${k}` })) : [] as Truth[]).concat([aside]));
    if (r.pressed.filter((x) => x !== 'o').length !== size || r.gone.length || r.all !== size + 1) wrong.push(`run ${run} size ${size} from ${from} fresh ${fresh}: ${r.pressed} gone ${r.gone} all ${r.all}`);
  }
  expect(wrong).toEqual([]);
});
it('whoever is gone before their turn is named, and nobody else', () => {
  const wrong: string[] = [];
  for (let run = 0; run < 400 && wrong.length < 6; run++) {
    const size = 2 + rnd(4), by = rnd(3), all: Truth[] = Array.from({ length: size }, (_, k) => ({ ...one(by === 2 ? `Go ${k}` : 'Go', by === 1 ? { id: `id-${k}` } : by === 0 ? { near: `text ${'vwxyz'[k]}` } : {}), me: `${k}` })), lost = rnd(size), from = rnd(2) ? 0 : 2, till = 2 + rnd(3);
    const r = story((load) => (load >= from ? mix(all.filter((_, k) => k !== lost || load < till)) : [] as Truth[]).concat([aside]));
    const want = r.met.filter((x) => x !== 'o' && x !== `${lost}`).join(' '), had = r.pressed.includes(`${lost}`), was = r.met.includes(`${lost}`);
    if (r.pressed.filter((x) => x !== 'o' && x !== `${lost}`).sort().join(' ') !== want || new Set(r.pressed).size !== r.pressed.length || r.gone.join() !== (had || !was ? '' : `${lost}`)) wrong.push(`run ${run} by ${by} lost ${lost} from ${from} till ${till}: pressed ${r.pressed} gone ${r.gone} there ${r.met}`);
  }
  expect(wrong).toEqual([]);
});
it('ids that hold and ids made up at every load mixed, some missing now and then', () => {
  const wrong: string[] = []; let made = 0;
  for (let run = 0; run < 400 && wrong.length < 6; run++) {
    const firm = 1 + rnd(4), loose = rnd(3), from = rnd(3), all: Truth[] = Array.from({ length: firm }, (_, k) => ({ ...one('Go', { id: `id-${k}` }), me: `${k}` }));
    const r = story((load) => (load < from ? [] : mix(all.filter(() => load < from + 2 || rnd(6) > 0)).concat(Array.from({ length: loose }, (_, k) => ({ ...one('Go', { id: `x${made++}` }), me: `x${k}` })))).concat([aside]));
    const firmPressed = r.pressed.filter((x) => /^\d/.test(x)).sort().join(' '), want = all.map((x) => x.me).filter((x) => !r.gone.includes(x)).sort().join(' ');
    if (firmPressed !== want || r.pressed.filter((x) => x.startsWith('x')).length !== loose || r.gone.some((x) => r.pressed.includes(x))) wrong.push(`run ${run} firm ${firm} loose ${loose} from ${from}: pressed ${r.pressed} gone ${r.gone} all ${r.all}`);
  }
  expect(wrong).toEqual([]);
});
const swap = (x: Partial<Control>, y: Partial<Control>, l1 = 'Go', l2 = 'Go') => [{ ...one(l1, x), me: 'a' }, { ...one(l2, y), me: 'b' }] as const;
it('one that had its turn is replaced by another: that one is pressed too, or the first one is named', () => {
  for (const [a, b] of [swap({ id: 'save-draft' }, { id: 'publish' }), swap({ near: 'coats' }, { near: 'hats' }), swap({}, {}, 'Go 1', 'Go 2')]) for (const come of [0, 1, 2, 3]) for (const turn of [1, 2, 3, 4, 5, 6]) {
    const r = story((n) => [aside, extra, ...(n < come ? [] : n < come + turn ? [a] : [b])]);
    const lost = r.met.filter((x) => !r.pressed.includes(x) && !r.gone.includes(x)), twice = r.pressed.length !== new Set(r.pressed).size;
    // Seen in one load only, and in the next one there is another one instead: that can be the same one with something made up anew. Then one of the two is pressed.
    expect({ come, turn, lost, twice, a: a.id || a.near || a.label }).toEqual({ come, turn, lost: turn === 1 && r.met.includes('a') && r.met.includes('b') ? ['a'] : [], twice: false, a: a.id || a.near || a.label });
  }
});
it('ids new at every load, and a number tells them apart that change places', () => { let made = 0; for (const from of [0, 1, 2, 3]) { const r = story((n) => [aside, extra, ...(n < from ? [] : mix([{ ...one('Go 1', { id: `x${made++}` }), me: 'a' }, { ...one('Go 2', { id: `x${made++}` }), me: 'b' }]))]); expect(r.pressed.sort().join(' ')).toBe(r.met.join(' ')); } });
it('after a press without a load others stand there: they are pressed too', () => {
  const book = everyControl(), before = placed([1, 2, 3].map((k) => ({ ...one(`Photo ${k}`), me: `${k}` })).concat([{ ...one('Next'), me: 'n' }])), after = placed([4, 5, 6].map((k) => ({ ...one(`Photo ${k}`), me: `${k}` })).concat([{ ...one('Next'), me: 'n' }])), pressed: string[] = []; book.met(before); book.met(before); let now = before, fresh = true;
  for (let n = 0; n < 20; n++) { const x = book.next(now, fresh) as Truth | undefined; if (!x) break; pressed.push(x.me); book.done(x); if (x.me === 'n') now = after; fresh = false; book.met(now, true); }
  expect([pressed, book.left()]).toEqual([['1', '2', '3', 'n', '4', '5', '6'], 0]);
});
it('does not make a second control of one whose number runs on by itself, and keeps numbered ones apart', () => {
  const book = everyControl(), passed = (n: number) => placed([{ ...one(`Passed ${n}`), me: 'p' }]);
  book.runs(passed(1), passed(9)); book.met(passed(1)); const now = passed(1); book.met(now); // both loads happened to read the same
  book.done(now[0]); const later = passed(42); book.met(later);
  expect([book.next(later), book.all(), book.gone()]).toEqual([undefined, 1, []]);
});

// The page's own part of it, run on a page made up of the little that it asks for.
type El = ReturnType<typeof element>;
function element(tagName: string, text: string, more: { type?: string; form?: object; disabled?: boolean; hidden?: boolean; attrs?: Record<string, string>; id?: string } = {}) {
  const attrs = new Map(Object.entries(more.attrs ?? {}));
  const el = { tagName, innerText: text, value: '', title: '', id: more.id ?? '', type: more.type ?? '', form: more.form ?? null, disabled: !!more.disabled, hidden: !!more.hidden, parentElement: null as { innerText: string; parentElement: null } | null, clicked: 0,
    getAttribute: (n: string) => attrs.get(n) ?? null, setAttribute: (n: string, v: string) => { attrs.set(n, v); }, removeAttribute: (n: string) => { attrs.delete(n); },
    matches: (sel: string) => sel !== ':disabled' && tagName === 'BUTTON', closest: () => (tagName === 'BUTTON' ? el : null), getBoundingClientRect: () => ({ width: el.hidden ? 0 : 20, height: 10 }), scrollIntoView: () => {}, click: () => { el.clicked++; } };
  return el;
}
function inPage<T>(code: string, all: El[]): T {
  const document = { body: null, querySelectorAll: (sel: string) => (sel === '[data-fl-probe]' ? [] : all), querySelector: (sel: string) => all.find((e) => e.getAttribute('data-fl-probe') === /="(\d+)"/.exec(sel)![1]) ?? null };
  return new Function('document', 'getComputedStyle', 'scrollY', 'self', `return ${code}`)(document, () => ({ visibility: 'visible', display: 'block' }), 0, {}) as T;
}
/** The script that pressControls sends to press the first of these. */
async function clickOf(all: El[]): Promise<string> {
  let sent = '';
  const got = pressControls({ js: async <T,>(code: string) => { if (code === PROBE_LIST) return inPage<T>(code, all); if (code === PROBE_SNAP) return still as T; if (code.includes('.click()')) { sent ||= code; return 0 as T; } return (code === SILENT) as T; }, url: () => HOME, watch: () => {}, hold: () => {}, leave: async () => {}, workers: () => false, inFrames: async () => true, before: async () => () => {}, reload: async () => {} }, () => {});
  await vi.advanceTimersByTimeAsync(20000); await got; return sent;
}
it('presses one whose number runs faster than the list can be made, at the third try, and only that one', async () => {
  const el = element('BUTTON', 'Passed 1'), sent: string[] = [];
  const got = pressControls({ js: async <T,>(code: string) => { if (code === PROBE_LIST) return inPage<T>(code, [el]); if (code === PROBE_SNAP) return still as T; if (code.includes('.click()')) { sent.push(code); return 'another one stood in its place' as T; } return (code === SILENT) as T; }, url: () => HOME, watch: () => {}, hold: () => {}, leave: async () => {}, workers: () => false, inFrames: async () => true, before: async () => () => {}, reload: async () => {} }, () => {});
  await vi.advanceTimersByTimeAsync(20000); await got;
  expect(sent).toHaveLength(3);
  const tried = (code: string, change: (e: El) => void = () => {}) => { const e = element('BUTTON', 'Passed 999'); e.setAttribute('data-fl-probe', '0'); change(e); inPage(code, [e]); return e.clicked; };
  expect(sent.map((code) => tried(code))).toEqual([0, 0, 1]);
  expect([(e: El) => { e.innerText = 'Failed 999'; }, (e: El) => { e.id = 'n'; }, (e: El) => { e.setAttribute('href', '/x'); }, (e: El) => { e.disabled = true; }].map((change) => tried(sent[2], change))).toEqual([0, 0, 0, 0]);
});
it('lists every control, also alike ones in the same spot, with the text around each', () => {
  const around = (text: string) => ({ innerText: text, parentElement: null }), all = [element('BUTTON', 'Add'), element('BUTTON', 'Add'), element('BUTTON', 'Buy'), element('BUTTON', 'Page 2'), element('BUTTON', 'Send', { type: 'submit', form: {} })];
  all[0].parentElement = around('Tea 100 g Add'); all[1].parentElement = around('Milk Add'); all[3].parentElement = around('Pages Page 2');
  expect(inPage<Control[]>(PROBE_LIST, all).map((c) => [c.label, c.near])).toEqual([['Add', 'Tea g'], ['Add', 'Milk'], ['Page 2', 'Pages']]);
});
it('looks once more in the same step as the click: still the same one, and still one that may be pressed', async () => {
  const make = () => element('BUTTON', 'Menu', { id: 'm' }), el = make(), code = await clickOf([el]);
  const tried = (change: (e: El) => void) => { const e = make(); e.setAttribute('data-fl-probe', '0'); change(e); const got = inPage<number | string>(code, [e]); return [got, e.clicked]; };
  expect(tried(() => {})).toEqual([0, 1]);
  const not = ['it may not be pressed any more', 0], other = ['another one stood in its place', 0];
  expect(tried((e) => { e.disabled = true; })).toEqual(not); expect(tried((e) => { e.hidden = true; })).toEqual(not);
  expect(tried((e) => { e.form = {}; e.type = 'submit'; })[1]).toBe(0);
  expect(tried((e) => { e.id = 'n'; })).toEqual(other); expect(tried((e) => { e.innerText = 'Delete'; })).toEqual(other);
});
it('writes down what was held back without what stands behind the question mark, and with the host when it is another one', () => {
  expect(heldBack('POST', 'https://a.test/api/like?token=secret#x', 'a.test')).toBe('POST /api/like'); expect(heldBack('POST', 'https://count.test:8443/v1?u=me', 'a.test')).toBe('POST count.test:8443/v1'); expect(heldBack('PUT', 'no address', 'a.test')).toBe('PUT');
});
