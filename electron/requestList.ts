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
import { siteOf, type CapturedRequest } from '../src/core/website';

/**
 * What the pages of the hidden browser asked for. It is told in two ways, and neither is enough by itself:
 * - the browser's network events. What a page asks for in its first moments they tell only when the answer comes, and not at all when it comes at once
 *   (a server on this computer or in the same house), and they know nothing of what happens inside frames that run in a process of their own;
 * - the session, which sees every request begin and end and which frame it was, but not which kind of data request, and nothing that came out of the
 *   page's own memory.
 * So both are brought together, and each request counts once. Both have a name of their own for every page that was opened, also when it is the same page
 * again: the browser a number for the document, the session one for the window's frame. Which belong together the page's own document says, which both of
 * them tell of. A request is looked for only within its visit; there the same address at the same moment is the same request.
 */
/** 'asked': the site's page asked for it and the answer is another site's, a frame's document from another address. */
type Own = boolean | 'asked';
type Row = CapturedRequest & {
  _headers?: Record<string, string>; _at: number;
  /** The browser's events told its beginning, not only its answer. */ _begun?: boolean;
  /** Answered from the page's memory or by a service worker: the session knows nothing of it. */ _inside?: boolean;
  /** Requests of more than one visit could have been this one, and its own visit was not known: it takes none of them. */ _apart?: boolean;
  /** In the list from the session alone, but an answer that may have been its own has gone to another request: no late answer joins it. */ _closed?: boolean;
  /** The browser's number for the document that asked. */ _by?: string; /** The frame the browser says asked. */ _in?: string; /** The browser's word on whether it is the site's own. */ _own?: Own; /** A preflight: the request it was sent ahead of. */ _for?: Row; /** What that document itself came with: the browser's name for the frame it is in. */ _document?: string;
};
/** Whose request the session saw. `told`: the browser's events can tell of it as well. `page`: the session's name for the page around it. `top`: the page itself asked, not a frame in it. */
export interface Whose { otherFrame: CapturedRequest['otherFrame']; told: boolean; page?: string; top?: boolean }
/** A request as the session saw it. `row` is what goes into the list when the browser's events never tell of it. */
interface Asked { row: Row; told: boolean; top: boolean; start: number; end?: number; /** The page's own document. */ main: boolean; /** The browser's own inspector asked, not the page. */ inspector: boolean; /** Not known when the session can't name the page. */ visit?: number }
type Events = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** What Electron's session tells about a request that begins, and about one that ended. */
export interface Begun { id: number; url: string; method: string; resourceType: string }
export interface Ended extends Begun { statusCode?: number; responseHeaders?: Record<string, string[]> }

/** A frame: the address of what is in it, its origin when the browser names it, and the frame around it. */
export interface Frame { url: string; origin?: string; parent: Frame | null }
/** The site of an address or an origin. */
export const siteAt = (address: string): string | null => { try { const u = new URL(address); return /^(https?|wss?):$/.test(u.protocol) ? siteOf(u.hostname) : u.protocol === 'blob:' ? siteAt(u.origin) : null; } catch { return null; } };
/**
 * Was this asked for inside a frame of another site, or inside any frame within such a one? A frame in a sandbox belongs to no site, so it counts as one,
 * and so does a frame nobody can name. A frame's own `document` is asked for by the page that put the frame there, as long as nothing else was in it.
 */
export function insideOtherSite(frame: Frame | null | undefined, document = false): boolean {
  if (!frame) return true;
  if (document && frame.parent && /^(about:|$)/.test(frame.url)) frame = frame.parent;
  let top = frame; while (top.parent) top = top.parent;
  const own = siteAt(top.url);
  for (let f = frame; f.parent; f = f.parent) {
    if (f.origin === undefined && /^(about:|javascript:|$)/.test(f.url)) continue; // without an address of its own it has the origin of the frame around it
    if (siteAt(f.origin ?? f.url) !== own) return true;
  }
  return false;
}

/** A frame as Electron's session names it. Asking a frame that is gone fails. */
type LiveFrame = Frame & { processId: number; routingId: number; parent: LiveFrame | null };
/** Whose request it is. Frames that the browser keeps in a process of their own count as another site's: it knows better than an address which names belong together. */
export function whoseRequest(d: { resourceType: string; frame?: LiveFrame | null }, page: number): Whose {
  try {
    let top = d.frame, told = true; for (; top?.parent; top = top.parent) if (top.processId !== page) told = false;
    const name = top ? `${top.processId}:${top.routingId}` : undefined, whose = (otherFrame: Whose['otherFrame'], byBrowser: boolean): Whose => ({ otherFrame, told: byBrowser, ...(name ? { page: name } : {}), ...(d.frame && !d.frame.parent ? { top: true } : {}) });
    if (d.resourceType === 'mainFrame') return whose(false, true);
    return top ? whose(!told || insideOtherSite(d.frame, d.resourceType === 'subFrame'), told) : whose('unknown', true);
  } catch { return { otherFrame: d.resourceType === 'mainFrame' ? false : 'unknown', told: true }; } // the frame is gone
}

/** The session's names for the kinds of request, in the browser's words. */
export const KINDS: Record<string, string> = { mainFrame: 'Document', subFrame: 'Document', stylesheet: 'Stylesheet', script: 'Script', image: 'Image', font: 'Font', xhr: 'XHR', media: 'Media', webSocket: 'WebSocket' };
const lower = (h: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
const key = (r: { url: string; method: string }) => `${r.method} ${r.url}`;
/** How long the browser's events may still be on their way after the session has seen a request end. */
export const ON_ITS_WAY = 300;
/** The two never tell of the same thing further apart than this, when nobody knows which visit it was. */
const SAME_MOMENT = 5000;
/** What File Lens stopped by itself. */
const STOPPED = 'net::ERR_BLOCKED_BY_CLIENT';
/** How far what the browser told is from what the session saw. */
const apart = (r: Row, a: Asked) => (r._begun ? Math.abs(r._at - a.start) : Math.max(0, a.start - r._at, r._at - (a.end ?? Infinity)));
/** Never: one the session saw with another status, and for a row told only by its answer one that began after that answer came. */
const can = (r: Row, a: Asked) => (r._begun || a.start <= r._at + ON_ITS_WAY) && (r.status === undefined || a.row.status === undefined || r.status === a.row.status);
/** Which is which, for one address: the nearest in time first. In a flood of the same address nobody can say; there only the number counts. `far`: not further apart than this. */
function sameOnes(rows: Row[], all: Asked[], far: number): [Row, Asked][] {
  if (rows.length * all.length > 40_000) { const n = Math.min(rows.length, all.length); return rows.slice(-n).map((r, i): [Row, Asked] => [r, all[all.length - n + i]]).filter(([r, a]) => can(r, a)); }
  const could = rows.flatMap((r) => all.map((a) => ({ r, a, d: apart(r, a) }))).filter((x) => x.d <= far && can(x.r, x.a)).sort((x, y) => x.d - y.d), taken = new Set<Row | Asked>();
  return could.filter(({ r, a }) => !taken.has(r) && !taken.has(a) && taken.add(r).add(a)).map(({ r, a }) => [r, a]);
}

export function requestList(page: () => string, now: () => number = Date.now) {
  const list: Row[] = [], byId = new Map<string, Row>(), open = new Map<number, Asked>();
  /** What the session saw and nobody has brought together with a row yet, by address. */
  const asked = new Map<string, Set<Asked>>(), /** What the session knows of a row. */ partner = new Map<Row, Asked>(), /** Rows only the session knew of, by address. */ filledIn = new Map<string, Row[]>();
  /** The address File Lens opened, for every visit. The first one is what was there before. */
  /**
   * The browser names the asking document with every request: the frames with the frame around each and the address of what is in it, and by the browser's
   * number of a document its frame and address. Frames of other sites and sandboxed ones it never tells of; data: frames it does.
   */
  const frames = new Map<string, { parent?: string; url?: string }>(), docs = new Map<string, { frame: string; url: string }>(); let top: string | undefined;
  const frameOf = (id: string) => frames.get(id) ?? frames.set(id, {}).get(id)!;
  /** Has nothing of its own in it: it belongs to the frame around it. */
  const blank = (url: string | undefined) => url === undefined || /^(about:|$)/.test(url);
  const visits = [page()], /** The visit, by the session's number of its document's request and by its name for the page. */ ofRequest = new Map<number, number>(), ofPage = new Map<string, number>();
  /** By the browser's number of a document: its visit, and whether what it asks for is asked inside another site's frame. */
  const ofDocument = new Map<string, number>(), others = new Map<string, Row['otherFrame']>(), /** By visit: the browser's number of the page's own document. */ itself = new Map<number, string>();
  /** The window's document as the browser last said, and by the number of a frame's document the window's at the moment it was first told of. */
  let winDoc: string | undefined; const under = new Map<string, string>();
  /** Numbers of documents that came to an address of their own. */ const arrived = new Set<string>();
  const note = (by: string, frame: string) => { if (frame !== top && winDoc && !under.has(by)) under.set(by, winDoc); };
  /** The visit of a document. A frame's document that nothing has placed belongs to the visit of the window's document it came under. */
  const visitBy = (by: string | undefined) => ofDocument.get(by ?? '') ?? ofDocument.get(under.get(by ?? '') ?? '');
  /** The browser's name for the window's own frame. Pages come and go in it. */
  let window: string | undefined;
  let inspecting = false, over = false, /** A document was asked for, and the page it came to has not asked for anything yet. */ fresh = true;
  /** A page the session names for the first time. When it was not asked for, it came out of a service worker. */
  const meet = (name: string) => { if (!fresh) visits.push(page()); fresh = false; ofPage.set(name, visits.length - 1); return visits.length - 1; };
  const visitOf = (r: Row) => partner.get(r)?.visit ?? visitBy(r._by);
  /** Brings rows and what the session saw together, address by address. `sure`: it is known which page the rows belong to. */
  function bring(rows: Row[], which: (a: Asked, r: Row) => boolean, far: number, sure = true) {
    const told = new Map<string, Row[]>(); for (const r of rows) if (!r._inside && !partner.has(r) && !(r._apart && visitBy(r._by) === undefined)) { const k = `${key(r)} ${r._by ?? ''}`, all = told.get(k); if (all) all.push(r); else told.set(k, [r]); }
    for (const same of told.values()) {
      const could = [...asked.get(key(same[0])) ?? []].filter((x) => x.told && which(x, same[0]));
      // Frames of the site and of others wanted the same: which of them this one was nobody can say.
      if (!sure && new Set(could.map((a) => a.row.otherFrame)).size > 1) for (const a of could) a.row.otherFrame = 'unknown';
      let mine = same;
      if (visitBy(same[0]._by) === undefined) { // a row of a visit nobody knows takes nothing when more than one visit could be meant, also counting what is in the list already
        const all = [...could, ...(filledIn.get(same[0].url) ?? []).map((x) => partner.get(x)!).filter((x) => x.told && key(x.row) === key(same[0]) && which(x, same[0]))];
        // A document that was told from its beginning is told by both at the same moment: there the nearest one is it.
        if (new Set(all.map((a) => a.visit)).size > 1) mine = same.filter((r) => (sure && r._begun) || !(r._apart = new Set(all.filter((a) => apart(r, a) <= far).map((a) => a.visit)).size > 1));
      }
      for (const [r, a] of sameOnes(mine, could, far)) {
        partner.set(r, a); asked.get(key(r))!.delete(a);
        if (r._by && a.visit !== undefined) { if (!ofDocument.has(r._by)) ofDocument.set(r._by, a.visit); if (a.main || (a.top && (r._in === undefined || r._in === top))) itself.set(a.visit, r._by); } // a written frame's document is not the page's
        if (a.main && r._document) window = r._document;
        if (r._by && (a.main || a.row.type !== 'Document') && !(a.row.otherFrame === 'unknown' && others.has(r._by))) others.set(r._by, a.row.otherFrame);
        if (!r._begun) { // told by its answer alone, it may as well have been the answer of one that is in the list already
          r._at = a.start;
          for (const x of filledIn.get(r.url) ?? []) if ((visitOf(x) ?? a.visit) === (a.visit ?? visitOf(x)) && (x.status ?? r.status) === (r.status ?? x.status)) x._closed = true;
        }
      }
    }
  }
  /** The documents come first: they say which visit the browser's numbers belong to. */
  const documents = () => bring(list.filter((r) => r._document !== undefined && !ofDocument.has(r._by!)), (a) => a.row.type === 'Document', SAME_MOMENT);
  function pair() {
    documents();
    const visit = (r: Row) => visitBy(r._by);
    /** Did the page itself ask in both, or a frame in it? */
    const same = (a: Asked, r: Row) => { const own = itself.get(a.visit!); // The first, empty document of a frame right in the window goes its parent's way to the network: what a script writes into it the session takes for the window's.
      const through = r._in !== undefined && frames.get(r._in)?.parent === top && !arrived.has(r._by ?? '');
      return own === undefined || a.top === (through || own === r._by); };
    bring(list.filter((r) => visit(r) !== undefined), (a, r) => a.visit === visit(r) && same(a, r), Infinity);
    bring(list.filter((r) => visit(r) !== undefined), (a) => a.visit === undefined, SAME_MOMENT); // the session could not name the page
    // A frame that was written by a script, and has no document of its own from the site, is known by the first thing in it that the session saw too. What the page
    // itself asked for is not in question there: its document is known.
    bring(list.filter((r) => visit(r) === undefined), (a, r) => (visit(r) === undefined || a.visit === visit(r)) && same(a, r), SAME_MOMENT, false);
    for (const [r, { row }] of partner) {
      if (r.status === undefined && !r.held) r.failed ??= row.failed; // a page that is left breaks off what it was still loading: that is no failure
      if (row.held) { r.held = true; delete r.failed; }
      r.status ??= row.status; r.mimeType ??= row.mimeType; r.bytes ??= row.bytes; r._headers ??= row._headers;
      const theirs = row.otherFrame === 'unknown' ? others.get(r._by ?? '') ?? (others.has(r._by ?? '') ? undefined : 'unknown') : row.otherFrame; // the document that asked says it as well
      if (theirs) r.otherFrame = theirs; else delete r.otherFrame;
    }
    // Of what came out of the page's memory, or from a service worker, the session has no word. The document that asked says whose it is; when that is not known
    // either, it stays unknown. What is in the window's own frame is the page.
    for (const r of list) if (window && r._document === window && !others.has(r._by!)) others.set(r._by!, undefined);
    for (const r of list) {
      if (!partner.has(r)) { const theirs = others.has(r._by ?? '') ? others.get(r._by!) : 'unknown'; if (theirs) r.otherFrame = theirs; else delete r.otherFrame; }
      const v = visitOf(r); if (v !== undefined) r.pageUrl = visits[v];
    }
    // The browser's word on who asked is surer than the pairing, also for a row that was brought together with nothing.
    for (const r of list) if (r.type !== 'Document') { r._own ??= told(r, false); if (r._own === true) delete r.otherFrame; else if (r._own === false) r.otherFrame = true; }
  }
  /** For something that is told now: what there is of the same address in the same visit. */
  const inVisit = (by: string | undefined) => { if (by && !ofDocument.has(by)) documents(); return visitBy(by); };
  const waiting = (url: string, visit?: number) => [...asked.get(`GET ${url}`) ?? []].filter((a) => visit === undefined || a.visit === undefined || a.visit === visit);
  /** Has the page that is open now loaded this already? */
  const loaded = (url: string, type: string, visit = visits.length - 1) => list.some((r) => r.url === url && r.type === type && visitOf(r) === visit) || waiting(url, visit).some((a) => a.row.type === type && !a.inspector);
  /** Is this frame, and every frame around it up to the window's, of the site? `url`: what is in the frame itself. */
  function ofSite(frame: string, url: string | undefined, site: string): boolean {
    for (let f = frame, at = url; f !== top; at = frames.get(f)?.url) {
      const around = frames.get(f)?.parent; if (!around || (!blank(at) && siteAt(at!) !== site)) return false;
      f = around;
    }
    return true;
  }
  /** What the browser's word says of a row. Undefined: it has said nothing of the document. */
  function told(r: Row, document: boolean, url?: string): Own | undefined {
    const doc = docs.get(r._by ?? ''), frame = r._in ?? doc?.frame; if (!frame || top === undefined) return undefined;
    if (frame === top) return true;
    const site = siteAt(frames.get(top)?.url ?? r.pageUrl ?? ''); if (!site) return undefined;
    if (document) { // a frame's own document: asked for by the frame around it while nothing was in the frame, else by what was in it. Its answer is the site's only from the site's own address.
      const before = frames.get(frame)?.url, around = frames.get(frame)?.parent;
      const asked = blank(before) ? !!around && ofSite(around, frames.get(around)?.url, site) : ofSite(frame, before, site);
      return asked && (siteAt(r.url) === site || 'asked');
    }
    // Only a frame written by a script is never said to have come to an address: it has that of the frame around it.
    // Without a document number, what is in the frame speaks for it.
    const node = frames.get(frame), at = url ?? doc?.url ?? (r._by ? undefined : node?.url) ?? (node?.parent && node.url === undefined ? 'about:blank' : undefined);
    return at === undefined ? undefined : ofSite(frame, at, site);
  }
  /** For after the last fillIn, by address: worked out once. */
  let ours: Map<string, boolean> | undefined;
  function surelyOurs(k: string): boolean {
    if (!ours) {
      const count = new Map<string, number>(); ours = new Map();
      for (const [r, a] of partner) { const at = key(r); count.set(at, (count.get(at) ?? 0) + 1); ours.set(at, ours.get(at) !== false && !a.row.otherFrame); }
      for (const r of list) if (!r._inside) { const at = key(r), left = (count.get(at) ?? 0) - 1; count.set(at, left); if (left < 0) ours.set(at, false); }
    }
    return ours.get(k) === true;
  }
  return {
    list,
    /** The entry for what the browser calls by this name now. A redirect goes on under the same name with a new entry. */
    rowOf: (id: string): Row | undefined => byId.get(id),
    /**
     * Is it the site's own? True only when that is certain, 'asked' when only the asking is, false when it is not or nobody can say, undefined when it is not decided yet: ask again. After the
     * last fillIn everything is decided. The browser's word is known when the request begins; only what it said nothing of waits.
     */
    own(r: Row | undefined): Own | undefined {
      if (!r) return false;
      if (r._for) return this.own(r._for);
      const seen = partner.get(r);
      // What only the session knew of is as it saw it. A frame's document from another address is that other one's.
      if (seen?.row === r) return !r.otherFrame && (seen.main || r.type !== 'Document' || siteAt(r.url) === siteAt(r.pageUrl ?? '') || 'asked');
      r._own ??= told(r, r.type === 'Document');
      if (r._own !== undefined || !over) return r._own;
      // The browser never said a word of it (a worker's, for instance): then what the list has decided after bringing it together with what the session saw.
      // Pairing goes by address and moment, so only where nobody else can be meant: the session saw every one of that address, and all of them as the site's.
      return !!seen && !r.otherFrame && surelyOurs(key(r)) && (seen.main || r.type !== 'Document' || siteAt(r.url) === siteAt(r.pageUrl ?? '') || 'asked');
    },
    headersOf: (id: string) => byId.get(id)?._headers,
    /** While the browser's own inspector is being switched on. It then reads the documents and style sheets of the page once more, which nobody on the page asked for. */
    set inspecting(on: boolean) { inspecting = on; },
    /** Returns true for what the inspector read: that is no request of the page. */
    onMessage(method: string, params: Events): boolean {
      const begin = (url: string, asMethod: string, begun: boolean): Row => { const r: Row = { url, method: asMethod, type: params.type ?? 'Other', pageUrl: page(), _at: now(), _begun: begun, _by: params.loaderId || undefined, _document: params.loaderId && params.requestId === params.loaderId ? params.frameId ?? '' : undefined }; byId.set(params.requestId, r); if (!over) list.push(r); return r; };
      let r = byId.get(params.requestId);
      if (method === 'Page.frameAttached') frameOf(params.frameId).parent = params.parentFrameId;
      else if (method === 'Page.frameNavigated') {
        const { id, parentId, loaderId, url } = params.frame, f = frameOf(id); if (parentId) f.parent = parentId; else top = id;
        f.url = url; docs.set(loaderId, { frame: id, url }); if (url !== 'about:blank') arrived.add(loaderId);
        if (id === top) winDoc = loaderId; else note(loaderId, id);
      } else if (method === 'Network.requestWillBeSent') {
        const row = begin(params.request.url, params.request.method, true), frame: string | undefined = params.frameId, document = params.type === 'Document' && params.requestId === params.loaderId;
        // A preflight comes with no frame of its own: the browser names the request it goes ahead of.
        if (params.initiator?.type === 'preflight') row._for = byId.get(params.initiator.requestId);
        row._in = frame || undefined; if (!frame) return false;
        if (document && top === undefined && !frames.get(frame)?.parent) top = frame; // the window is never put into another frame
        if (document && frame === top) { frameOf(frame).url = row.url; winDoc ??= params.loaderId; } else if (!document && params.loaderId) note(params.loaderId, frame);
        // A worker's script has no document number, and as documentURL its own address: that says nothing of who asked.
        const by: string | undefined = params.loaderId ? params.documentURL : undefined;
        if (!document && by !== undefined) { frameOf(frame).url ??= by; docs.set(params.loaderId, { frame, url: by }); }
        row._own = told(row, document, by);
      }
      else if (method === 'Network.responseReceived') {
        const { url, status, mimeType, headers, fromServiceWorker } = params.response;
        if (!r) { // told only by its answer
          const visit = inVisit(params.loaderId);
          // The inspector's own reading: at that moment, without a beginning, and of a document or style sheet this page has already loaded.
          if (inspecting && !params.hasExtraInfo && (params.type === 'Stylesheet' ? loaded(url, 'Stylesheet', visit) : params.type === 'Other' && loaded(url, 'Document', visit))) return true;
          // When the browser took very long to say so, it may be in the list already. It is joined with that row only when nothing is in doubt: only one row there could
          // be it, however long ago it ended (the same visit or one nobody knows, and no other status), its visit is known and the same, it ended a moment ago, and the
          // answer did not come out of a service worker. Otherwise it is a row of its own.
          const there = visit === undefined || fromServiceWorker || waiting(url, visit).some((a) => a.told) ? [] : (filledIn.get(url) ?? []).filter((x) => (visitOf(x) ?? visit) === visit && (x.status === undefined || x.status === status));
          const late = there.length === 1 && !there[0]._closed && visitOf(there[0]) === visit && now() - (partner.get(there[0])!.end ?? -Infinity) <= SAME_MOMENT ? there[0] : undefined;
          if (late) { filledIn.set(url, filledIn.get(url)!.filter((x) => x !== late)); byId.set(params.requestId, r = late); } else r = begin(url, 'GET', false);
        }
        if (fromServiceWorker) r._inside = true;
        r._in ??= params.frameId || undefined;
        r.status = status; r.mimeType = mimeType; r._headers = lower(headers);
        // The kind can be unknown when a request begins. The answer says it.
        if (params.type && params.type !== 'Other') r.type = params.type; else if (r.type === 'Other' && /^text\/css\b/i.test(mimeType ?? '')) r.type = 'Stylesheet';
      } else if (r && method === 'Network.requestServedFromCache') r._inside = true;
      else if (r && method === 'Network.loadingFinished') r.bytes = params.encodedDataLength;
      else if (r && method === 'Network.loadingFailed') { if (params.errorText === STOPPED) r.held = true; else r.failed = params.errorText; }
      return false;
    },
    onBegun(d: Begun, { otherFrame, told, page: name, top = false }: Whose): void {
      const main = d.resourceType === 'mainFrame'; let visit = name === undefined ? undefined : ofPage.get(name) ?? meet(name);
      if (main) { // the page that is still open asks for its successor
        visit = ofRequest.get(d.id) ?? visits.push(page()) - 1; ofRequest.set(d.id, visit); fresh = true;
      }
      if (over || !/^(https?|wss?):/i.test(d.url)) return;
      const type = KINDS[d.resourceType] ?? 'Other', url = d.url.split('#')[0], start = now();
      const inspector = inspecting && (type === 'Stylesheet' ? loaded(url, type, visit) : type === 'Other' && loaded(url, 'Document', visit));
      const a: Asked = { row: { url, method: d.method, type, pageUrl: visits[visit ?? visits.length - 1], _at: start, ...(otherFrame ? { otherFrame } : {}) }, told, top, start, main, inspector, visit }, k = key(a.row);
      open.set(d.id, a); if (!asked.has(k)) asked.set(k, new Set()); asked.get(k)!.add(a);
    },
    /** `whose` only counts for one that nobody saw begin. */
    onEnded(d: Ended, whose: Whose, failed?: string): void {
      if (!open.has(d.id)) this.onBegun(d, whose);
      const a = open.get(d.id); if (!a) return;
      // Before it loads a web font the browser looks whether it has it already. That look never left the computer; the real request comes after it.
      if (failed === 'net::ERR_CACHE_MISS') { open.delete(d.id); asked.get(key(a.row))!.delete(a); return; }
      const h = lower(d.responseHeaders), size = h['content-length'] ? Number(h['content-length']) : NaN; open.delete(d.id); a.end = now();
      Object.assign(a.row, { _headers: h, ...(d.statusCode ? { status: d.statusCode } : {}), ...(h['content-type'] ? { mimeType: h['content-type'].split(';')[0].trim() } : {}), ...(Number.isFinite(size) ? { bytes: size } : {}), ...(failed === STOPPED ? { held: true } : failed ? { failed } : {}) });
    },
    /** Puts what only the session saw into the list, where it belongs in time, and returns it. `last`: the list is closed after it, so nothing waits for a later time. */
    fillIn(last = false): Row[] {
      pair();
      const missing: Row[] = [];
      for (const all of asked.values()) for (const a of all) if (last || (a.end !== undefined && now() - a.end >= ON_ITS_WAY)) {
        all.delete(a); if (a.inspector) continue;
        missing.push(a.row); partner.set(a.row, a); filledIn.set(a.row.url, [...filledIn.get(a.row.url) ?? [], a.row]);
      }
      over = last; list.push(...missing); list.sort((x, y) => x._at - y._at); return missing;
    },
  };
}
