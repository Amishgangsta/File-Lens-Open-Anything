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
 * Presses the controls of a page one at a time and writes down what a visitor would see happen. The website scan does this in both of its browsers.
 */
import { reason, type PageInteraction } from '../src/core/website';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** This long for one page: the only brake, so that a page without end comes to one. */
const TIME = 600000;
/** At most this many controls are listed on a page. */
const LISTED = 2000;
/** How long the page may take to answer. */
const ANSWER = 8000;

// What a control is by itself, wherever it stands: with it the same one is found again after the page was loaded afresh. `bareOf` leaves the digits out: they count up.
const WHO = `const labelOf = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '').trim().replace(/\\s+/g, ' ').slice(0, 200);
  const whoIs = (el) => JSON.stringify([el.tagName, el.type || '', !!el.form, ...['role', 'name', 'href', 'data-testid', 'data-test'].map((a) => el.getAttribute(a) || ''), labelOf(el)]);
  const bareOf = (el) => JSON.stringify([el.tagName, el.type || '', !!el.form, el.getAttribute('role') || '', labelOf(el).replace(/\\d+/g, '')]);`;
export type Control = { i: number; label: string; kind: string; who: string; bare: string; id: string; near: string };
/** What may tell apart controls of one description. */
const WAYS = ['who', 'id', 'near'] as const;
type Way = (typeof WAYS)[number];
/** How a control is found again, the surest likeness first: everything the same, then less and less, at last just as one of the same kind. */
const LIKE: Way[][] = [['who', 'id', 'near'], ['id'], ['who', 'near'], ['who'], ['near'], []];
/**
 * Keeps a register of the controls of one page over all its loads. What was seen in two loads holds: where it differs, it is another control. What is
 * made up anew at every load (an id, a running number) never holds, says nothing and does not have the same control pressed again.
 */
export function everyControl() {
  type Known = { c: Control; /** It, in the latest list. */ here?: Control; loads: number; turn?: boolean };
  const book: Known[] = [], seen = new Map<string, Set<number>>(), running = new Set<string>(); let load = 0;
  const key = (c: Control, way: Way) => JSON.stringify([c.bare, way, c[way]]);
  // Worked out once for each list: a big page compares millions of pairs.
  const held = new Map<Control, Record<Way, boolean>>(), holds = (c: Control, way: Way) => (seen.get(key(c, way))?.size ?? 0) > 1;
  const differ = (a: Control, b: Control, way: Way) => a[way] !== b[way] && !(way === 'who' && running.has(a.bare)) && (held.get(a)![way] || held.get(b)![way]);
  // The same id outweighs the text around it, which may change.
  const can = (a: Control, b: Control) => a.bare === b.bare && !differ(a, b, 'who') && ((!!a.id && a.id === b.id) || (!differ(a, b, 'id') && !differ(a, b, 'near')));
  return {
    /** The page as listed twice without a load or a press between: a label whose numbers ran on by themselves (a countdown) does not tell its control apart. */
    runs(early: Control[], late: Control[]): void {
      for (const c of late) if (early.some((o) => o.i === c.i && o.bare === c.bare && o.id === c.id && o.who !== c.who)) running.add(c.bare);
    },
    /** What the page has now. `again`: it was not loaded since the last time. */
    met(now: Control[], again = false): void {
      if (!again) load++;
      for (const c of now) for (const way of WAYS) seen.set(key(c, way), (seen.get(key(c, way)) ?? new Set()).add(load));
      held.clear(); for (const c of [...now, ...book.map((k) => k.c)]) held.set(c, { who: holds(c, 'who'), id: holds(c, 'id'), near: holds(c, 'near') });
      const left = new Set(now); for (const k of book) k.here = undefined;
      for (const ways of LIKE) for (const k of book) if (!k.here) for (const c of left) if (ways.every((w) => (c[w] || ways.length === 3) && c[w] === k.c[w]) && can(k.c, c)) { k.here = c; left.delete(c); break; }
      for (const k of book) if (k.here) { k.c = k.here; if (!again) k.loads++; }
      for (const c of left) book.push({ c, here: c, loads: 1 });
    },
    /** The next one to press of those in the latest list. With `wait`, one seen in one load only waits for the next: then it is known what of it holds. */
    next(now: Control[], wait = false): Control | undefined {
      const open = new Map(book.filter((k) => k.here && !k.turn).map((k) => [k.here, k]));
      return now.find((c) => (open.get(c)?.loads ?? 0) > 1) ?? (wait ? undefined : now.find((c) => open.has(c)));
    },
    /** This one has had its turn: pressed, or given up. */
    done(c: Control): void { const k = book.find((x) => x.here === c); if (k) k.turn = true; },
    /** How many have not had their turn. */
    left: (): number => book.filter((k) => !k.turn).length,
    /** Those of them that are not there now. */
    gone: (): Control[] => book.filter((k) => !k.turn && !k.here).map((k) => k.c),
    all: (): number => book.length,
  };
}
// May this be pressed? One check for the list and for the moment of the click: seen, switched on, sends no form (not itself, not as a part or the label of a button that does), and does not say it signs out, deletes, buys or pays. A link must still lead to a place on this page.
const MAY = `const bad = /(log ?out|sign ?out|delete|remove|buy|purchase|checkout|\\bpay\\b|place order|unsubscribe|cancel (my )?account)/i;
  const sel = 'button, [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], summary, [aria-expanded], [aria-haspopup], [aria-controls], a[href^="#"]:not([href="#"]), input[type=checkbox], input[type=radio], [onclick]';
  const mayPress = (el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el), part = el.closest('button, input, label'), by = part && (part.control || part);
    return el.matches(sel) && r.width >= 2 && r.height >= 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.disabled && !el.matches(':disabled') && !(by && by.form && /^(submit|image)$/.test(by.type)) && !bad.test(labelOf(el));
  };`;
// Marks the controls a visitor can press and lists them. `near`, the text around it, is worked out for each: one that had others like it may stand alone after the next load.
export const PROBE_LIST = `(() => {
  ${WHO}
  ${MAY}
  document.querySelectorAll('[data-fl-probe]').forEach((e) => e.removeAttribute('data-fl-probe'));
  const items = [], found = [], texts = new Map();
  for (const el of document.querySelectorAll(sel)) {
    if (!mayPress(el)) continue;
    el.setAttribute('data-fl-probe', String(items.length));
    found.push(el);
    items.push({ i: items.length, label: labelOf(el).slice(0, 60) || el.tagName.toLowerCase(), kind: el.getAttribute('role') || (el.tagName === 'INPUT' ? el.type : el.tagName.toLowerCase()), who: whoIs(el), bare: bareOf(el), id: el.id || '', near: '' });
    if (items.length >= ${LISTED}) break;
  }
  const plain = (t) => (t || '').replace(/\\s+/g, ' ').trim();
  // No further up than where there is much text: that is no longer around one control, and reading it for each of them takes too long on a big page.
  const textOf = (el) => { if (!texts.has(el)) texts.set(el, (el.textContent || el.innerText || '').length > 2000 ? null : plain(el.innerText)); return texts.get(el); };
  items.forEach((item, n) => {
    const el = found[n], own = plain(el.innerText) || labelOf(el);
    for (let e = el.parentElement, up = 0; e && e !== document.body && up < 6; e = e.parentElement, up++) {
      const all = textOf(e); if (all === null) break;
      const rest = plain(all.replace(own, ''));
      if (rest) { item.near = plain(rest.replace(/\\d+/g, '')).slice(0, 80); break; }
    }
  });
  return items;
})()`;
// What a visitor can see now: visible text pieces, open dialogs, open/closed states, scroll place.
export const PROBE_SNAP = `(() => {
  const texts = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode()) && texts.length < 3000) {
    const t = (n.textContent || '').trim().replace(/\\s+/g, ' '); if (!t) continue;
    const el = n.parentElement; if (!el) continue; const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    let shut = false; for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) { const sm = el.closest('summary'); if (!d.open && !(sm && sm.parentElement === d)) { shut = true; break; } } if (shut) continue;
    texts.push(t.slice(0, 80));
  }
  return { url: location.href, texts, expanded: [...document.querySelectorAll('[aria-expanded]')].map((e) => e.getAttribute('aria-expanded')).join(','),
    dialogs: document.querySelectorAll('[role=dialog]:not([hidden]), dialog[open], [aria-modal=true]').length, y: Math.round(scrollY), ...(self.__fl || {}) };
})()`;
export type ProbeSnap = { url: string; texts: string[]; expanded: string; dialogs: number; y: number; /** What `SILENT` stopped since the control was pressed. */ opened?: string; to?: string };
// The last look, in the same step as the click: still the same control, and still one that may be pressed. `counts`: a number in its label runs faster than
// the list can be made (tried twice already), so the digits of the label, and nothing else, may differ.
// Says how far down the page was when it was pressed, or why it was not.
const click = (c: Control, counts: boolean) => `(() => { ${WHO} ${MAY} const el = document.querySelector('[data-fl-probe="${c.i}"]'); if (!el) return 'it was not there any more'; if (${counts ? `bareOf(el) !== ${JSON.stringify(c.bare)} || whoIs(el).slice(0, whoIs(el).lastIndexOf(',"')) !== ${JSON.stringify(c.who.slice(0, c.who.lastIndexOf(',"')))}` : `whoIs(el) !== ${JSON.stringify(c.who)}`} || (el.id || '') !== ${JSON.stringify(c.id)}) return 'another one stood in its place'; if (!mayPress(el)) return 'it may not be pressed any more'; self.__fl = {}; el.scrollIntoView({ block: 'center', behavior: 'instant' }); const y = Math.round(scrollY); el.click(); return y; })()`;
/**
 * What the browser can not hold back by itself, or not well, is stopped in the page, in each of its frames: a live connection that is open already says
 * nothing more, and a new window or a visit elsewhere is written down instead.
 */
export const SILENT = `(() => {
  if (!self.__flProtected) return false;
  if (self.__flSilent) return true;
  const opened = (u) => { let at = 'about:blank'; try { at = new URL(u || at, document.baseURI).href; } catch { /* no address */ } self.__fl = { ...self.__fl, opened: at }; };
  if (self.navigation && self === top) navigation.addEventListener('navigate', (e) => { if (e.destination.sameDocument || !e.cancelable) return; e.preventDefault(); self.__fl = { ...self.__fl, to: e.destination.url }; });
  const other = (t) => !!t && !/^_(self|parent|top)$/i.test(t) && ![...document.querySelectorAll('iframe[name]')].some((f) => f.name === t);
  const base = () => (document.querySelector('base[target]') || { target: '' }).target;
  self.open = (u) => { opened(u); return null; };
  self.addEventListener('click', (e) => { const a = e.composedPath().find((x) => (x.tagName === 'A' || x.tagName === 'AREA') && x.href); if (a && other(a.target || base())) { e.preventDefault(); opened(a.href); } }, true);
  self.addEventListener('submit', (e) => { const f = e.target, by = e.submitter; if (other((by && by.formTarget) || f.target || base())) { e.preventDefault(); opened(f.getAttribute('action')); } }, true);
  // submit() bypasses the submit event. Do not start a top-level navigation that can interrupt Firefox's click reply.
  const send = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    const target = this.target || base();
    if (other(target)) opened(this.getAttribute('action'));
    else if (self === top && (!target || /^_(self|parent|top)$/i.test(target)) && this.method !== 'dialog') self.__fl = { ...self.__fl, to: this.action };
    else send.call(this);
  };
  Object.defineProperty(self, '__flSilent', { value: true });
  return true;
})()`;
/** Installed in each new document of a disposable profile, before a script can keep a worker or a live sender. */
export const ALONE = `(() => {
  if (self.__flProtected) return;
  const lock = (object, key, value) => Object.defineProperty(object, key, { value, configurable: false, writable: false });
  class Idle extends EventTarget { postMessage() {} terminate() {} send() {} close() {} }
  lock(self, 'Worker', Idle);
  lock(self, 'SharedWorker', class extends Idle { constructor() { super(); this.port = new MessageChannel().port1; } });
  lock(self, 'WebSocket', Idle);
  lock(self, 'WebTransport', undefined);
  if (self.RTCDataChannel) lock(RTCDataChannel.prototype, 'send', () => {});
  if (self.ServiceWorkerContainer) lock(ServiceWorkerContainer.prototype, 'register', () => Promise.reject(new Error('Not now.')));
  lock(self, '__flProtected', true);
  // A frame added during a click needs protection before its first script runs.
  if (self !== top) ${SILENT};
})()`;
/** Takes the workers away that an earlier visit left there. Only where the visits are File Lens's own. */
export const NO_WORKERS = `(async () => { try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); } catch { /* there is none */ } return true; })()`;
const CONTROLLED = `(() => { try { return !!navigator.serviceWorker.controller; } catch { return false; } })()`;
const noHash = (u: string) => u.replace(/#.*$/, '');
const short = (e: unknown) => reason(e).replace(/\.$/, '');

/** What the browser itself notices while a control is pressed: a new window, a visit elsewhere that it stopped, and what it held back. */
export type Press = { to?: string; newWindow?: string; held: string[] };
/** How something that was held back is written down: without what stands behind the question mark, and with the host when it is another one. */
export const heldBack = (method: string, url: string, own: string): string => { try { const u = new URL(url); return `${method} ${u.hostname === own ? '' : u.host}${u.pathname}`; } catch { return method; } };
export type PressedPage = {
  /** Asks something inside the page; fails when no answer comes in time. */
  js: <T>(code: string, ms: number) => Promise<T>;
  /** True only if every other frame confirmed protection and the frame tree stayed the same. */
  inFrames: (code: string) => Promise<boolean>;
  /** Runs this before the page's own scripts whenever a page is loaded from now on. Gives back how to take it away again. */
  before: (code: string) => Promise<() => unknown>;
  /** The page's address now. */
  url: () => string;
  /** Hold back navigation and requests other than GET and HEAD. */
  hold: (on: boolean) => unknown;
  /** Leaves the page for an empty one. */
  leave: () => Promise<unknown>;
  /** Loads the page afresh; fails when it does not come back. */
  reload: () => Promise<unknown>;
  /** The browser writes into what it is given here; null: nothing is being pressed. */
  watch: (p: Press | null) => void;
  /** The person's own sign-in is used there: nothing at all is pressed. */
  signedIn?: boolean;
  /** Has the page a worker of its own? Its live connection can not be silenced. */
  workers: () => boolean;
};

/** A new profile for each page and each reset after a click. The first two loads compare controls in the same profile. */
export async function isolatedPress(open: () => Promise<PressedPage & { close: () => Promise<void> }>, progress: (label: string) => void) {
  let tab = await open(), reset = false, closed = false;
  try {
    return await pressControls({
      js: (code, ms) => tab.js(code, ms), url: () => tab.url(), watch: (p) => tab.watch(p),
      workers: () => tab.workers(), inFrames: (code) => tab.inFrames(code), hold: (on) => tab.hold(on),
      before: async (code) => { await tab.before(code); return () => {}; },
      leave: async () => { await tab.leave(); reset = true; },
      reload: async () => {
        if (reset) {
          closed = true; await tab.close();
          tab = await open(); closed = reset = false;
          await tab.before(ALONE);
        }
        await tab.reload();
      },
    }, progress);
  } finally { if (!closed) await tab.close(); }
}

/** What tells a control apart from others on the page with the same label and kind: the text around it, else its id, else which of how many. */
function apart(c: Control, all: Control[]): string | undefined {
  const twins = all.filter((x) => x.label === c.label && x.kind === c.kind), only = (k: 'near' | 'id') => !!c[k] && twins.filter((x) => x[k] === c[k]).length === 1;
  return twins.length < 2 ? undefined : only('near') ? c.near : only('id') ? `#${c.id}` : `${twins.indexOf(c) + 1}/${twins.length}`;
}

/** What each control did, and if not all of them were pressed, or what one did could not be seen: why. */
export async function pressControls(page: PressedPage, progress: (label: string) => void, time = TIME): Promise<{ did: PageInteraction[]; why?: string }> {
  // There a press would be made in the person's name, so the page is not even touched.
  if (page.signedIn) return { did: [], why: 'Nothing was pressed: you are signed in there.' };
  const { js, url, watch, hold } = page, did: PageInteraction[] = [], lost: string[] = [], book = everyControl(), tries = new Map<string, number>();
  let now: Control[] = [], full = false, end = '', fresh = false; // `fresh`: listed right after a load, and nothing pressed since
  const read = async () => { now = await js<Control[]>(PROBE_LIST, ANSWER); full ||= now.length >= LISTED; return now; };
  const list = async () => { book.met(await read(), true); };
  const load = async () => { await page.reload(); book.met(await read()); fresh = true; };
  /** Confirm protection before each press, including when the last click made no visible change. */
  const quiet = async (): Promise<string> => {
    const worker = 'a worker of the site runs there, and what it sends can not be held back';
    try {
      await hold(true);
      if (page.workers?.() || await js<boolean>(CONTROLLED, ANSWER)) return worker;
      if (await js<boolean>(SILENT, ANSWER) !== true) return 'the page did not confirm protection';
      if (await Promise.race([page.inFrames(SILENT), sleep(ANSWER)]) !== true) return 'a frame changed or did not confirm protection in time';
      return page.workers?.() === false ? '' : worker;
    } catch (e) { return `the page or a frame did not confirm protection (${short(e)})`; }
  };
  // What the page wants to send while it is left is held back with the rest. Then it may load whatever it needs.
  const leave = async () => { await page.leave(); await sleep(100); await hold(false); };
  const away = await page.before(ALONE);
  try {
    await js(NO_WORKERS, ANSWER);
    // Twice, to see what stays the same from one load to the next; and the second time once more after over a second, to see which numbers run by themselves.
    await load(); await page.reload();
    const early = await read(); await sleep(1100); const late = await read();
    book.runs(early, late); book.met(early); book.met(late, true); fresh = true;
    const until = Date.now() + time; let looks = 0;
    while (!end) {
      const c = book.next(now, fresh && looks < 2);
      // What is gone, or was seen in one load only, is looked for up to twice more when all the others have had their turn.
      if (!c && (looks === 2 || !book.left())) break;
      if (Date.now() > until) { end = `the time for one page (${time / 1000} s) was over`; break; }
      if (c) {
        const { label, kind } = c, near = apart(c, now), called = `"${label}"${near ? ` (${near})` : ''}`;
        let not = '', same = false;
        const seen: Press = { held: [] };
        try {
          const before = await js<ProbeSnap>(PROBE_SNAP, ANSWER);
          end = await quiet(); if (end) break;
          progress(label);
          watch(seen);
          const from = await js<number | string>(click(c, tries.get(`${c.i} ${c.bare}`) === 2), ANSWER);
          fresh &&= typeof from !== 'number';
          if (typeof from !== 'number') not = from || 'it could not be pressed';
          else {
            await sleep(800);
            watch(null);
            const after = await js<ProbeSnap>(PROBE_SNAP, ANSWER).catch(() => null), at = after?.url ?? url(); // no answer: perhaps the page was just being replaced
            const a = new Set(before.texts), b = new Set(after?.texts), opened = after?.opened || seen.newWindow, went = after?.to || seen.to;
            const appeared = after ? [...new Set(after.texts.filter((t) => !a.has(t)))].slice(0, 8) : [], disappeared = after ? [...new Set(before.texts.filter((t) => !b.has(t)))].slice(0, 8) : [];
            let result: PageInteraction['result'], to: string | undefined;
            if (opened) { result = 'new window'; to = opened; }
            else if (went) { result = 'went to'; to = went; }
            else if (noHash(at) !== noHash(before.url)) { result = 'went to'; to = at; }
            else if (at !== before.url) { result = 'jumped to'; to = at.slice(at.indexOf('#')); }
            else if (!after) throw new Error('the page did not answer afterwards');
            else if (after.dialogs > before.dialogs || (appeared.length && !disappeared.length)) result = 'opened';
            else if (disappeared.length && !appeared.length) result = 'closed';
            else if (appeared.length || disappeared.length || after.expanded !== before.expanded) result = 'changed';
            else if (after.y !== from) result = 'scrolled';
            else result = 'nothing seen';
            const moved = result === 'went to' || result === 'new window', held = [...new Set(seen.held)].slice(0, 8);
            did.push({ label, kind, ...(near ? { near } : {}), result, appeared: moved ? [] : appeared, disappeared: moved ? [] : disappeared, ...(to ? { to } : {}), ...(held.length ? { held } : {}) });
            same = !!after && at === before.url && !appeared.length && !disappeared.length && after.expanded === before.expanded && after.dialogs === before.dialogs; // the page is as it was
          }
        } catch (e) { lost.push(`${called}: ${short(e)}`); } finally { watch(null); }
        if (not) {
          // It changed just before the click: the list is made again. Three times for the same one, then it is given up. It is known by its place in the list, since its label may be what changes.
          const at = `${c.i} ${c.bare}`, n = (tries.get(at) ?? 0) + 1; tries.set(at, n);
          if (n === 3) { book.done(c); tries.delete(at); lost.push(`${called}: ${not}`); }
        } else { book.done(c); tries.delete(`${c.i} ${c.bare}`); }
        // Where the page is as it was, or nothing was clicked, it is not loaded again, but the list is made again: what stands around a control may be other now.
        if (not || same) { try { await list(); } catch (e) { end = `the page did not answer (${short(e)})`; } continue; }
      } else looks++;
      try { await leave(); await load(); } catch (e) { end = `the page did not come back (${short(e)})`; }
    }
  } finally { await leave().catch(() => undefined); await Promise.resolve(away()).catch(() => undefined); }
  const all = book.all();
  if (did.length >= all && !full && !lost.length) return { did };
  if (!end) lost.push(...book.gone().map((c) => `"${c.label}"${c.near ? ` (${c.near})` : ''} was gone`));
  const why = [end, full ? `only the first ${LISTED} controls of a page are listed` : '', ...lost.slice(0, 3), lost.length > 3 ? `and ${lost.length - 3} more like that` : ''].filter(Boolean);
  return { did, why: `${did.length} of ${all} were pressed: ${why.join('; ')}.` };
}
