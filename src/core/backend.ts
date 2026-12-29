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
 * The back end behind a website, mapped from a scan: its servers, every API call it made (grouped, with what each
 * answered), the outside companies it uses (payments, sign-in, age check, bot check, storage, hosting, tracking),
 * the AI providers and models named in its scripts (with routes and costs), and its prices. Every item says where it
 * was found. A copy can then rebuild the back end too, as a local stand-in, not just the look.
 * What the servers do inside, out of sight, is not visible and is not guessed.
 */
import { askedByTheSite, siteOf } from './website';

export type BackendRequest = { url: string; method: string; type: string; status?: number; mimeType?: string; pageUrl?: string; otherFrame?: boolean | 'unknown'; /** Never left: File Lens held it back while it pressed a control. */ held?: true };
/** A JSON answer the site sent (from network.har), for the shape of each API call's answer. */
export type BackendAnswer = { url: string; method: string; status: number; requestBody?: string; body: string };
export type BackendInput = { startUrl: string; requests: BackendRequest[]; scripts: Array<{ file: string; text: string }>; answers?: BackendAnswer[] };

export type ServiceKind = 'payments' | 'sign-in' | 'age check' | 'bot check' | 'storage and media' | 'hosting' | 'analytics' | 'advertising' | 'monitoring' | 'fonts' | 'support chat' | 'email' | 'database' | 'AI';
export type BackendServer = { host: string; own: boolean; requests: number; role: string };
export type BackendApiCall = { name: string; group: string; style: 'tRPC' | 'GraphQL' | 'REST'; method: string; host: string; count: number; /** How many of them File Lens held back. */ held?: number; status?: number; pages: string[]; answerShape?: string; sample?: string };
export type BackendService = { name: string; kind: ServiceKind; seenIn: string[] };
export type BackendModel = { id: string; name?: string; provider?: string; model?: string; route?: string; cost?: string; enabled?: boolean; extra?: string; source: string };
export type BackendPrice = { label: string; values: Record<string, string | number>; source: string };
export type BackendPack = { label: string; amounts: number[]; source: string };
export type BackendMap = {
  site: string;
  builtWith: Array<{ name: string; source: string }>;
  servers: BackendServer[];
  api: BackendApiCall[];
  services: BackendService[];
  aiProviders: Array<{ name: string; models: number; source: string }>;
  aiModels: BackendModel[];
  prices: BackendPrice[];
  packs: BackendPack[];
};

// ── Catalogues ──────────────────────────────────────────────────────────────

const HOST_SERVICES: Array<{ host: RegExp; name: string; kind: ServiceKind }> = [
  { host: /(^|\.)stripe\.(com|network)$/, name: 'Stripe', kind: 'payments' }, { host: /(^|\.)chargebee\.com$/, name: 'Chargebee', kind: 'payments' },
  { host: /(^|\.)paddle\.(com|net)$/, name: 'Paddle', kind: 'payments' }, { host: /(^|\.)paypal(objects)?\.com$/, name: 'PayPal', kind: 'payments' },
  { host: /(^|\.)braintree(gateway|-api)?\.com$/, name: 'Braintree', kind: 'payments' }, { host: /(^|\.)solidgate\.com$/, name: 'Solidgate', kind: 'payments' },
  { host: /(^|\.)upgate\.com$/, name: 'UpGate', kind: 'payments' }, { host: /(^|\.)nowpayments\.io$/, name: 'NOWPayments (crypto)', kind: 'payments' },
  { host: /(^|\.)lemonsqueezy\.com$/, name: 'Lemon Squeezy', kind: 'payments' }, { host: /(^|\.)adyen(payments)?\.com$/, name: 'Adyen', kind: 'payments' },
  { host: /(^|\.)checkout\.com$/, name: 'Checkout.com', kind: 'payments' }, { host: /(^|\.)ccbill\.com$/, name: 'CCBill', kind: 'payments' }, { host: /(^|\.)segpay\.com$/, name: 'Segpay', kind: 'payments' },
  { host: /^accounts\.google\.com$|(^|\.)gsi\.google/, name: 'Google sign-in', kind: 'sign-in' }, { host: /(^|\.)appleid\.apple\.com$/, name: 'Apple sign-in', kind: 'sign-in' },
  { host: /(^|\.)auth0\.com$/, name: 'Auth0', kind: 'sign-in' }, { host: /(^|\.)clerk\.(com|dev|accounts\.dev)$|(^|\.)clerk\./, name: 'Clerk', kind: 'sign-in' },
  { host: /(^|\.)identitytoolkit\.googleapis\.com$|(^|\.)securetoken\.googleapis\.com$/, name: 'Firebase Auth', kind: 'sign-in' }, { host: /(^|\.)cognito-[a-z-]+\.amazonaws\.com$/, name: 'Amazon Cognito', kind: 'sign-in' },
  { host: /(^|\.)supabase\.(co|in)$/, name: 'Supabase', kind: 'database' }, { host: /(^|\.)firebaseio\.com$|(^|\.)firestore\.googleapis\.com$/, name: 'Firebase database', kind: 'database' },
  { host: /(^|\.)convex\.cloud$/, name: 'Convex', kind: 'database' },
  { host: /(^|\.)agego\.com$/, name: 'AgeGO', kind: 'age check' }, { host: /(^|\.)yoti\.com$/, name: 'Yoti', kind: 'age check' }, { host: /(^|\.)veriff\.(com|me)$/, name: 'Veriff', kind: 'age check' },
  { host: /^challenges\.cloudflare\.com$/, name: 'Cloudflare Turnstile', kind: 'bot check' }, { host: /(^|\.)recaptcha\.net$|^www\.google\.com$/, name: 'Google reCAPTCHA (www.google.com)', kind: 'bot check' },
  { host: /(^|\.)hcaptcha\.com$/, name: 'hCaptcha', kind: 'bot check' },
  { host: /(^|\.)amazonaws\.com$|(^|\.)cloudfront\.net$/, name: 'Amazon S3 / CloudFront', kind: 'storage and media' }, { host: /(^|\.)r2\.(dev|cloudflarestorage\.com)$|^r2-/, name: 'Cloudflare R2', kind: 'storage and media' },
  { host: /(^|\.)imgix\.net$/, name: 'imgix', kind: 'storage and media' }, { host: /(^|\.)cloudinary\.com$/, name: 'Cloudinary', kind: 'storage and media' }, { host: /(^|\.)b-cdn\.net$|(^|\.)bunnycdn/, name: 'Bunny CDN', kind: 'storage and media' },
  { host: /(^|\.)mux\.com$/, name: 'Mux video', kind: 'storage and media' },
  { host: /(^|\.)vercel(-insights|-scripts)?\.(com|app)$|^vitals\.vercel/, name: 'Vercel', kind: 'hosting' }, { host: /(^|\.)netlify\.(app|com)$/, name: 'Netlify', kind: 'hosting' },
  { host: /(^|\.)google-analytics\.com$|^analytics\.google\.com$/, name: 'Google Analytics', kind: 'analytics' }, { host: /(^|\.)googletagmanager\.com$/, name: 'Google Tag Manager', kind: 'analytics' },
  { host: /(^|\.)posthog\.com$/, name: 'PostHog', kind: 'analytics' }, { host: /(^|\.)mixpanel\.com$/, name: 'Mixpanel', kind: 'analytics' }, { host: /(^|\.)amplitude\.com$/, name: 'Amplitude', kind: 'analytics' },
  { host: /(^|\.)segment\.(com|io)$/, name: 'Segment', kind: 'analytics' }, { host: /(^|\.)clarity\.ms$/, name: 'Microsoft Clarity', kind: 'analytics' }, { host: /(^|\.)hotjar\.(com|io)$/, name: 'Hotjar', kind: 'analytics' },
  { host: /(^|\.)doubleclick\.net$|(^|\.)googlesyndication\.com$|(^|\.)googleadservices\.com$/, name: 'Google Ads / DoubleClick', kind: 'advertising' }, { host: /(^|\.)facebook\.(com|net)$/, name: 'Meta Pixel', kind: 'advertising' },
  { host: /(^|\.)analytics\.tiktok\.com$/, name: 'TikTok Pixel', kind: 'advertising' }, { host: /(^|\.)ads-twitter\.com$/, name: 'X Ads', kind: 'advertising' }, { host: /(^|\.)reddit(static)?\.com$/, name: 'Reddit Pixel', kind: 'advertising' },
  { host: /(^|\.)datadoghq\.(com|eu)$/, name: 'Datadog', kind: 'monitoring' }, { host: /(^|\.)sentry\.io$|(^|\.)ingest\.sentry/, name: 'Sentry', kind: 'monitoring' },
  { host: /(^|\.)nr-data\.net$|(^|\.)newrelic\.com$/, name: 'New Relic', kind: 'monitoring' }, { host: /(^|\.)logrocket\.(com|io)$|(^|\.)lr-ingest/, name: 'LogRocket', kind: 'monitoring' },
  { host: /(^|\.)typekit\.net$/, name: 'Adobe Fonts (Typekit)', kind: 'fonts' }, { host: /^fonts\.(googleapis|gstatic)\.com$/, name: 'Google Fonts', kind: 'fonts' },
  { host: /(^|\.)intercom(cdn)?\.(io|com)$/, name: 'Intercom', kind: 'support chat' }, { host: /(^|\.)crisp\.chat$/, name: 'Crisp', kind: 'support chat' }, { host: /(^|\.)zdassets\.com$|(^|\.)zendesk\.com$/, name: 'Zendesk', kind: 'support chat' },
  { host: /^api\.openai\.com$/, name: 'OpenAI', kind: 'AI' }, { host: /^api\.anthropic\.com$/, name: 'Anthropic', kind: 'AI' }, { host: /(^|\.)openrouter\.ai$/, name: 'OpenRouter', kind: 'AI' },
  { host: /(^|\.)replicate\.(com|delivery)$/, name: 'Replicate', kind: 'AI' }, { host: /(^|\.)fal\.(run|ai|media)$/, name: 'fal.ai', kind: 'AI' }, { host: /(^|\.)wavespeed\.ai$/, name: 'WaveSpeed', kind: 'AI' },
  { host: /(^|\.)together\.(xyz|ai)$/, name: 'Together AI', kind: 'AI' }, { host: /^api\.x\.ai$/, name: 'xAI', kind: 'AI' }, { host: /^generativelanguage\.googleapis\.com$/, name: 'Google Gemini', kind: 'AI' },
  { host: /(^|\.)elevenlabs\.io$/, name: 'ElevenLabs', kind: 'AI' }, { host: /(^|\.)runpod\.(io|net)$/, name: 'RunPod', kind: 'AI' },
];

/** Names that, written as a provider in a site's scripts, mean a payment company. */
const PAYMENT_NAMES: Record<string, string> = { stripe: 'Stripe', chargebee: 'Chargebee', paddle: 'Paddle', paypal: 'PayPal', braintree: 'Braintree', solidgate: 'Solidgate', upgate: 'UpGate', nowpayments: 'NOWPayments (crypto)', coinbase: 'Coinbase Commerce (crypto)', lemonsqueezy: 'Lemon Squeezy', adyen: 'Adyen', checkout: 'Checkout.com', ccbill: 'CCBill', segpay: 'Segpay', verotel: 'Verotel', epoch: 'Epoch', recurly: 'Recurly', sticky: 'sticky.io (subscription billing)', applepay: 'Apple Pay', googlepay: 'Google Pay', xsolla: 'Xsolla' };

/** Words that mark an AI model, maker or provider. */
const AI_WORDS = /\b(gpt-?[\w.]*|o[134](-mini)?|claude[\w.-]*|gemini[\w.-]*|imagen|veo[\w.-]*|llama[\w.-]*|mistral[\w.-]*|mixtral|qwen[\w.-]*|deepseek[\w.-]*|grok[\w.-]*|flux[\w.-]*|sdxl|stable[- ]?diffusion|wan[- ]?\d[\w.-]*|seedream[\w.-]*|seedance[\w.-]*|kling[\w.-]*|minimax[\w.-]*|hailuo|sora|runway|luma|pika|hunyuan[\w.-]*|ltx[\w.-]*|z-image[\w.-]*|ideogram|recraft|dall-?e[\w.-]*|whisper|elevenlabs|bytedance|alibaba|wavespeed|replicate|fal-ai|together|openrouter|fireworks|groq|deepinfra|novita|runpod|openai|anthropic|xai|dashscope|mulerouter|self-hosted|comfyui|lora)\b/i;
const MODEL_KEYS = /^(providerModelPath|modelPath|model|modelId|modelName|baseModel|engine|route|costMultiplier|coinCost|creditCost|credits|checkpoint|usesLoras)$/;
const PRICE_KEYS = /^(monthly|yearly|annual|annually|weekly|quarterly|price|prices|amount|unitAmount|unit_amount|priceMonthly|priceYearly|monthlyPrice|yearlyPrice|annualPrice|perMonth|originalMonthly|originalPrice|yearlyMonthlyRate|salePrice|trialPrice)$/i;
/** Objects that describe the signed-in person. */
const PERSON_KEY = /^(user|me|viewer|account|currentUser|current_user|profile|owner|customer)$/i;
/** Fields that name a person wherever they appear. */
const PERSONAL_NAME = /^(username|user_name|userName|nickname|fullName|full_name|firstName|first_name|lastName|last_name|displayName|avatar|avatarUrl|avatar_url|picture|photoUrl|photo_url)$/i;
/** Profile pictures from sign-in providers. */
const PICTURE_URL = /googleusercontent\.com|gravatar\.com|graph\.facebook\.com|pbs\.twimg\.com\/profile|avatars\.githubusercontent|cdn\.discordapp\.com\/avatars/i;
const SECRET_KEY = /token|secret|password|passwd|email|session|cookie|auth|apikey|api_key|phone|card|iban|ssn|address|^ip$|signature/i;

// ── Small helpers ───────────────────────────────────────────────────────────

const hostOf = (u: string): string => { try { return new URL(u).hostname; } catch { return ''; } };
const pathOf = (u: string): string => { try { return new URL(u).pathname; } catch { return u; } };
function plainValue(v: string): string | number | boolean {
  if (v === '!0' || v === 'true') return true;
  if (v === '!1' || v === 'false') return false;
  if (v.startsWith('"') || v.startsWith("'")) return v.slice(1, -1);
  const n = Number(v); return Number.isFinite(n) ? n : v;
}
/** The simple key/value pairs of one object literal in minified code (strings, numbers, true/false). */
function propsOf(body: string): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const m of body.matchAll(/(?:^|[,{])\s*([A-Za-z_$][\w$]*|"[^"]{1,60}")\s*:\s*("(?:[^"\\]|\\.){0,300}"|'(?:[^'\\]|\\.){0,300}'|-?\d+(?:\.\d+)?(?:e\d+)?|!0|!1|true|false)(?=\s*[,}]|$)/g)) {
    const k = m[1].replace(/^"|"$/g, ''); if (!(k in out)) out[k] = plainValue(m[2]);
  }
  return out;
}
/** Every small object literal (no braces inside) in a script, with the key or name it was written under. */
function* objectsIn(text: string): Generator<{ label?: string; body: string; at: number }> {
  const re = /(?:([A-Za-z_$][\w$]*|"[^"\n]{1,60}")\s*[:=]\s*)?\{([^{}]{8,1500})\}/g;
  for (let m = re.exec(text); m; m = re.exec(text)) yield { label: m[1]?.replace(/^"|"$/g, ''), body: m[2], at: m.index };
}
const NUMBERS = /^\d+(?:\.\d+)?(?:e\d+)?$/;
const where = (file: string, at: number) => `${file} (at character ${at})`;

/** A short shape of a JSON value: {a: string, b: number[], c: {…}}. */
export function jsonShape(v: unknown, depth = 0): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.length ? `${jsonShape(v[0], depth + 1)}[]` : '[]';
  if (typeof v === 'object') {
    if (depth >= 3) return '{…}';
    const e = Object.entries(v as Record<string, unknown>); if (!e.length) return '{}';
    const parts = e.slice(0, 14).map(([k, x]) => `${k}: ${jsonShape(x, depth + 1)}`);
    return `{ ${parts.join(', ')}${e.length > 14 ? `, …${e.length - 14} more` : ''} }`;
  }
  return typeof v;
}
/** The value with anything personal or secret hidden (tokens, emails, sessions, keys). */
export function hidePrivate(v: unknown, key = '', personal = false): unknown {
  if (SECRET_KEY.test(key)) return v === null || v === undefined ? v : '[hidden]';
  // Everything about the signed-in person (their name, picture, ids) is hidden, not only secrets.
  const mine = personal || PERSON_KEY.test(key);
  if (typeof v === 'string') return mine || PERSONAL_NAME.test(key) || PICTURE_URL.test(v) || /^eyJ[\w-]+\.[\w-]+/.test(v) || /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(v) ? '[hidden]' : v.length > 160 ? `${v.slice(0, 160)}…` : v;
  if (Array.isArray(v)) return v.slice(0, 3).map((x) => hidePrivate(x, '', mine));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, hidePrivate(x, k, mine)]));
  return v;
}
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

// ── API calls ───────────────────────────────────────────────────────────────

const API_PATH = /\/(api|trpc|graphql|gql|rpc|v\d+|rest|functions|_actions)(\/|$)/i;
function normalisePath(p: string): string {
  return p.split('/').map((s) => (/^\d+$/.test(s) || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s) || /^[0-9a-f]{16,}$/i.test(s) || (s.length > 24 && /\d/.test(s) && /^[\w-]+$/.test(s)) ? ':id' : s)).join('/');
}
type Call = { name: string; group: string; style: BackendApiCall['style'] };
function callsOf(r: BackendRequest, requestBody?: string): Call[] {
  const p = pathOf(r.url);
  const t = /\/trpc\/(.+)$/i.exec(p);
  if (t) return decodeURIComponent(t[1]).split(',').filter(Boolean).map((n) => ({ name: n, group: n.split('.')[0], style: 'tRPC' }));
  if (/graphql|\/gql(\/|$)/i.test(p)) {
    let op = /[?&]operationName=([^&]+)/.exec(r.url)?.[1];
    if (!op && requestBody) { try { const b = JSON.parse(requestBody) as { operationName?: string } | Array<{ operationName?: string }>; op = (Array.isArray(b) ? b.map((x) => x.operationName).filter(Boolean).join(',') : b.operationName) || undefined; } catch { /* not JSON */ } }
    return (op ? op.split(',') : ['(unnamed query)']).map((n) => ({ name: decodeURIComponent(n), group: 'graphql', style: 'GraphQL' }));
  }
  const n = normalisePath(p); const parts = n.split('/').filter(Boolean);
  return [{ name: `${r.method} ${n}`, group: parts[parts[0]?.toLowerCase() === 'api' ? 1 : 0] ?? '/', style: 'REST' }];
}

// ── The map ─────────────────────────────────────────────────────────────────

export function mapBackend(input: BackendInput): BackendMap {
  const startHost = hostOf(input.startUrl); const site = siteOf(startHost);
  const own = (h: string) => !!h && siteOf(h) === site;
  const requests = askedByTheSite(input.requests);

  // Servers
  const hostCount = new Map<string, { n: number; types: Set<string> }>();
  for (const r of requests) { const h = hostOf(r.url); if (!h) continue; const e = hostCount.get(h) ?? { n: 0, types: new Set<string>() }; e.n++; e.types.add(r.type); hostCount.set(h, e); }

  // API calls, with answers matched by address
  const answersBy = new Map<string, BackendAnswer[]>();
  for (const a of input.answers ?? []) { const k = `${a.method} ${a.url}`; answersBy.set(k, [...(answersBy.get(k) ?? []), a]); }
  const api = new Map<string, BackendApiCall>();
  for (const r of requests) {
    const h = hostOf(r.url);
    // An API call: an /api-like address, or a fetch that answered JSON (page data such as Next.js RSC is not).
    if (!own(h) || !(API_PATH.test(pathOf(r.url)) || (['XHR', 'Fetch', 'EventSource', 'WebSocket'].includes(r.type) && (r.type === 'WebSocket' || /json|event-stream/i.test(r.mimeType ?? ''))))) continue;
    if (r.type === 'Script' || r.type === 'Stylesheet' || r.type === 'Image' || r.type === 'Font' || r.type === 'Media' || r.type === 'Document') continue;
    const ans = answersBy.get(`${r.method} ${r.url}`)?.[0];
    const calls = callsOf(r, ans?.requestBody);
    let parsed: unknown; if (ans) { try { parsed = JSON.parse(ans.body); } catch { /* not JSON */ } }
    calls.forEach((c, i) => {
      const k = `${c.style} ${c.name}`;
      const e = api.get(k) ?? { ...c, method: r.method, host: h, count: 0, pages: [] };
      e.count++; if (r.held) e.held = (e.held ?? 0) + 1; if (r.status) e.status = r.status;
      const pg = r.pageUrl ? pathOf(r.pageUrl) : ''; if (pg && !e.pages.includes(pg) && e.pages.length < 6) e.pages.push(pg);
      if (!e.answerShape && parsed !== undefined) {
        // A tRPC batch answers with one entry per call, in order.
        const one: unknown = c.style === 'tRPC' && Array.isArray(parsed) ? parsed[i] : parsed;
        const res = c.style === 'tRPC' && one && typeof one === 'object' ? (one as { result?: { data?: unknown } }).result : undefined;
        const data = res ? ((res.data as { json?: unknown } | undefined)?.json ?? res.data) : one;
        if (data !== undefined) { e.answerShape = clip(jsonShape(data), 600); e.sample = clip(JSON.stringify(hidePrivate(data)), 700); }
      }
      api.set(k, e);
    });
  }

  // Outside services, by host and by name in the scripts
  const services = new Map<string, BackendService>();
  const addService = (name: string, kind: ServiceKind, seen: string) => { const s = services.get(name) ?? { name, kind, seenIn: [] }; if (!s.seenIn.includes(seen) && s.seenIn.length < 5) s.seenIn.push(seen); services.set(name, s); };
  for (const h of hostCount.keys()) for (const s of HOST_SERVICES) if (s.host.test(h)) { addService(s.name, s.kind, h); break; }

  // Scripts: how it is built, AI models, payment companies, prices and coin packs
  const builtWith = new Map<string, string>();
  const models = new Map<string, BackendModel>(); const prices = new Map<string, BackendPrice>(); const packs = new Map<string, BackendPack>();
  const BUILT: Array<[RegExp, string]> = [[/\/_next\/|__NEXT_DATA__|next-router/, 'Next.js (React)'], [/TURBOPACK/, 'Turbopack bundles'], [/\/api\/trpc\/|createTRPC|trpc/i, 'tRPC API'], [/VERCEL_(ENV|REGION|DEPLOYMENT_ID)/, 'Hosted on Vercel'], [/ai-o11y-|ai-gateway\.vercel|provider:"gateway"/, 'Vercel AI SDK with AI Gateway (routes AI requests to many companies)'], [/__NUXT__/, 'Nuxt (Vue)'], [/__svelte|svelte-[a-z0-9]{6}\b/, 'Svelte'], [/["'`][\w/.:-]*\/graphql\b["'`?]/, 'GraphQL'], [/supabase\.co/, 'Supabase'], [/firebaseapp\.com|initializeApp\(/, 'Firebase'], [/better-auth|betterAuth/i, 'Better Auth (sign-in)'], [/next-auth|nextauth/i, 'NextAuth (sign-in)'], [/posthog/i, 'PostHog (feature flags and analytics)'], [/launchdarkly/i, 'LaunchDarkly (feature flags)'], [/statsig/i, 'Statsig (feature flags)'], [/growthbook/i, 'GrowthBook (feature flags)']];
  // A script saved as scripts/<host>/…; inline scripts belong to the site.
  const ownScript = (file: string) => { const h = /^scripts\/([^/]+)\//.exec(file)?.[1]; return !h || h === 'inline' || !h.includes('.') || own(h); };
  for (const s of input.scripts) {
    if (ownScript(s.file)) for (const [re, name] of BUILT) if (!builtWith.has(name) && re.test(s.text)) builtWith.set(name, s.file);
    for (const m of s.text.matchAll(/provider\s*:\s*"([\w.-]{2,40})"/g)) { const p = PAYMENT_NAMES[m[1].toLowerCase().replace(/[-_.]/g, '')]; if (p) addService(p, 'payments', s.file); }
    for (const o of objectsIn(s.text)) {
      const p = propsOf(o.body); const keys = Object.keys(p);
      if (!keys.length) continue;
      const strings = Object.values(p).filter((v): v is string => typeof v === 'string');
      const modelish = keys.some((k) => MODEL_KEYS.test(k)) || (typeof p.provider === 'string' && AI_WORDS.test(p.provider));
      const providerIsPayment = typeof p.provider === 'string' && !!PAYMENT_NAMES[p.provider.toLowerCase().replace(/[-_.]/g, '')];
      if (modelish && !providerIsPayment && (strings.some((v) => AI_WORDS.test(v)) || AI_WORDS.test(o.label ?? '') || 'providerModelPath' in p || 'costMultiplier' in p)) {
        const id = String(p.id ?? o.label ?? p.model ?? p.name ?? '');
        if (id && !models.has(id) && !/^(e|t|o|i|r|n|a|s)$/.test(id)) {
          const costKey = keys.find((k) => /cost|credits|price/i.test(k));
          const used = new Set(['id', 'name', 'displayName', 'provider', 'providerModelPath', 'model', 'modelId', 'route', 'enabled', costKey ?? '']);
          const extra = keys.filter((k) => !used.has(k) && /duration|resolution|audio|lora|style|kind|type|seed|min|max/i.test(k)).slice(0, 5).map((k) => `${k} ${JSON.stringify(p[k])}`).join(', ');
          models.set(id, { id, name: (p.displayName ?? p.name) as string | undefined, provider: p.provider as string | undefined, model: (p.providerModelPath ?? p.model ?? p.modelId) as string | undefined, route: p.route as string | undefined, cost: costKey ? `${costKey} ${p[costKey]}` : undefined, enabled: typeof p.enabled === 'boolean' ? p.enabled : undefined, extra: extra || undefined, source: where(s.file, o.at) });
        }
      }
      const priceKeys = keys.filter((k) => PRICE_KEYS.test(k) && typeof p[k] === 'number');
      if (priceKeys.length >= 2 && priceKeys.some((k) => (p[k] as number) > 0) && priceKeys.some((k) => !Number.isInteger(p[k] as number))) {
        const values = Object.fromEntries(keys.filter((k) => typeof p[k] === 'number' || k === 'currency' || k === 'interval').map((k) => [k, p[k] as string | number]));
        const sig = JSON.stringify(values); if (![...prices.values()].some((x) => JSON.stringify(x.values) === sig)) prices.set(`${o.label ?? 'plan'} ${sig}`, { label: o.label && o.label.length > 1 ? o.label : 'plan', values, source: where(s.file, o.at) });
      }
    }
    for (const m of s.text.matchAll(/\[((?:\d+(?:\.\d+)?(?:e\d+)?,){1,7}\d+(?:\.\d+)?(?:e\d+)?)\]/g)) {
      const nums = m[1].split(',').filter((x) => NUMBERS.test(x)).map(Number);
      if (nums.length < 2 || nums.some((n) => n < 50) || nums.some((n, i) => i && n <= nums[i - 1]) || nums[nums.length - 1] < nums[0] * 2 || nums.every((n) => n >= 100 && n < 600 && Number.isInteger(n))) continue;
      const near = s.text.slice(Math.max(0, m.index - 160), m.index + m[0].length + 160);
      const word = /\b(dream)?(coin|credit|token|gem|diamond|point|star)s?\b/i.exec(near)?.[0];
      if (!word) continue;
      const k = nums.join(','); if (!packs.has(k)) packs.set(k, { label: word, amounts: nums, source: where(s.file, m.index) });
    }
  }

  // AI providers: named in models (provider, route, maker in the model path) and seen as hosts
  const prov = new Map<string, { models: number; source: string }>();
  const addProv = (n: string, source: string) => { const e = prov.get(n) ?? { models: 0, source }; e.models++; prov.set(n, e); };
  for (const m of models.values()) {
    if (m.provider) addProv(m.provider, m.source);
    if (m.route && m.route !== m.provider) addProv(`route: ${m.route}`, m.source);
    const maker = m.model?.includes('/') ? m.model.split('/')[0] : undefined; if (maker && maker !== m.provider) addProv(`model maker: ${maker}`, m.source);
  }
  for (const s of services.values()) if (s.kind === 'AI') prov.set(s.name, { models: prov.get(s.name)?.models ?? 0, source: s.seenIn[0] });

  const servers: BackendServer[] = [...hostCount.entries()].map(([host, e]) => {
    const svc = [...services.values()].find((s) => s.seenIn.includes(host));
    const types = [...e.types];
    const role = svc ? `${svc.name} (${svc.kind})` : own(host) ? ([...api.values()].some((a) => a.host === host) ? 'the site\'s API' : types.every((t) => /Image|Media/.test(t)) ? 'pictures and video' : types.every((t) => /Script|Stylesheet|Font/.test(t)) ? 'scripts and styles' : host === startHost ? 'the website' : types.join(', ')) : 'outside service';
    return { host, own: own(host), requests: e.n, role };
  }).sort((a, b) => Number(b.own) - Number(a.own) || b.requests - a.requests);

  return {
    site,
    builtWith: [...builtWith.entries()].map(([name, source]) => ({ name, source })),
    servers,
    api: [...api.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name)),
    services: [...services.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)),
    aiProviders: [...prov.entries()].map(([name, e]) => ({ name, ...e })).sort((a, b) => b.models - a.models),
    aiModels: [...models.values()],
    prices: [...prices.values()].slice(0, 40),
    packs: [...packs.values()].slice(0, 12),
  };
}

// ── As Markdown (BACKEND.md, the brief, the Back end tab) ────────────────────

const cell = (v: unknown) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
export function backendMarkdown(b: BackendMap): string {
  const out: string[] = [`# The back end behind ${b.site}`, '', 'Mapped by File Lens from what the site loaded, the API calls it made while File Lens used it, and its own scripts. What the servers do inside, out of sight, is not visible here.', ''];
  if (b.builtWith.length) out.push('## Built with', '', ...b.builtWith.map((x) => `- ${x.name} _(source: ${x.source})_`), '');
  const own = b.servers.filter((s) => s.own);
  out.push('## Its own servers', '', '| Server | Requests | Used for |', '|---|---|---|', ...own.map((s) => `| ${s.host} | ${s.requests} | ${cell(s.role)} |`), '');
  const groups = [...new Set(b.api.map((a) => a.group))];
  out.push(`## API calls (${b.api.length} kinds in ${groups.length} groups)`, '', 'Every kind of call the pages made to the site\'s own servers. Answer shapes come from the answers File Lens saw (personal values hidden).', '');
  for (const g of groups) {
    out.push(`### ${g}`, '');
    for (const a of b.api.filter((x) => x.group === g)) {
      out.push(`- **${a.name}** — ${a.style}, ${a.method} ${a.host}, called ${a.count}×${a.held ? ` (${a.held === a.count ? '' : `${a.held}× `}held back by File Lens while it pressed a control)` : ''}${a.status ? `, answered ${a.status}` : ''}${a.pages.length ? `, from ${a.pages.join(', ')}` : ''}`);
      if (a.answerShape) out.push(`  - answer: \`${a.answerShape}\``);
      if (a.sample) out.push(`  - example: \`${a.sample.replace(/`/g, "'")}\``);
    }
    out.push('');
  }
  if (b.aiProviders.length || b.aiModels.length) {
    out.push('## AI providers and routing', '');
    if (b.aiProviders.length) out.push('| Provider or route | Models | Found in |', '|---|---|---|', ...b.aiProviders.map((p) => `| ${cell(p.name)} | ${p.models} | ${cell(p.source)} |`), '');
    if (b.aiModels.length) out.push('### AI models named in the scripts', '', '| Model | Provider | Model path | Route | Cost | On | Other | Found in |', '|---|---|---|---|---|---|---|---|', ...b.aiModels.map((m) => `| ${cell(m.name ? `${m.name} (${m.id})` : m.id)} | ${cell(m.provider)} | ${cell(m.model)} | ${cell(m.route)} | ${cell(m.cost)} | ${m.enabled === undefined ? '' : m.enabled ? 'yes' : 'no'} | ${cell(m.extra)} | ${cell(m.source)} |`), '');
  }
  if (b.prices.length || b.packs.length) {
    out.push('## Prices', '');
    for (const p of b.prices) out.push(`- **${p.label}** — ${Object.entries(p.values).map(([k, v]) => `${k} ${v}`).join(', ')} _(source: ${p.source})_`);
    for (const p of b.packs) out.push(`- **${p.label} packs** — ${p.amounts.join(', ')} _(source: ${p.source})_`);
    out.push('');
  }
  const kinds = [...new Set(b.services.map((s) => s.kind))];
  if (kinds.length) {
    out.push('## Outside companies it uses', '');
    for (const k of kinds) out.push(`- **${k}:** ${b.services.filter((s) => s.kind === k).map((s) => `${s.name} _(${s.seenIn.join(', ')})_`).join('; ')}`);
    out.push('');
  }
  const outside = b.servers.filter((s) => !s.own);
  if (outside.length) out.push('## Every outside server', '', ...outside.map((s) => `- ${s.host} — ${s.requests} request(s), ${s.role}`), '');
  out.push('## Not visible from outside', '', '- What runs on the servers: the chat model, the database, the prompts, the queues, and which computers run self-hosted AI.', '- Prices set only on the server or on the payment pages.', '- Calls that only happen after signing in or paying, if File Lens did not get there.', '');
  return out.join('\n');
}

/** The JSON answers to the site's own API calls in a HAR log (bodies decoded, at most `limit` bytes in all). */
export function answersFromHar(har: { log?: { entries?: Array<{ request: { method: string; url: string; postData?: { text?: string } }; response: { status: number; content?: { mimeType?: string; text?: string; encoding?: string } } }> } }, startUrl: string, limit = 30 * 1024 * 1024): BackendAnswer[] {
  const site = siteOf(hostOf(startUrl)); const out: BackendAnswer[] = []; let total = 0; const seen = new Set<string>();
  for (const e of har.log?.entries ?? []) {
    const c = e.response.content; if (!c?.text || !/json/i.test(c.mimeType ?? '')) continue;
    const h = hostOf(e.request.url); if (!h || siteOf(h) !== site) continue;
    const k = `${e.request.method} ${e.request.url}`; if (seen.has(k)) continue;
    const body = c.encoding === 'base64' ? Buffer.from(c.text, 'base64').toString('utf8') : c.text;
    if (body.length > 400_000) continue;
    total += body.length; if (total > limit) break;
    seen.add(k); out.push({ url: e.request.url, method: e.request.method, status: e.response.status, requestBody: e.request.postData?.text, body });
  }
  return out;
}
