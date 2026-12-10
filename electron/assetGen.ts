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
 * Image and 3D model generation with the person's own provider key, for builds and rebuilds:
 * textures, backgrounds, icons, concept art (images) and props, furniture, characters (GLB models).
 *
 * Providers (each called with the person's key):
 *   images  fal.ai Nano Banana Pro (fal-ai/nano-banana-pro, queue API) or OpenAI (images/generations)
 *   models  fal.ai Tripo (tripo3d/h3.1/text-to-3d and image-to-3d, queue API) or Meshy (text-to-3d preview)
 *
 * Every call's cost is kept in the project folder (.filelens-assets/budget.json); costs are the provider's list
 * prices as estimates. There is no limit unless the person sets one themselves (limit_usd).
 * Files are only written inside the project's app/ folder.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';

export type ImageProvider = 'fal' | 'openai' | 'openrouter' | 'xai';
export type ModelProvider = 'fal' | 'meshy';
export type Keys = { fal?: string; openai?: string; meshy?: string; openrouter?: string; xai?: string };
export type Shape = 'square' | 'wide' | 'tall';

/** Estimated cost per call in US dollars (list prices; the provider's bill is what counts). */
export const PRICES = {
  image: { fal: 0.15, openai: 0.08, openrouter: 0.05, xai: 0.07 },
  model: { fal: { textured: 0.5, plain: 0.4 }, meshy: { textured: 0.5, plain: 0.5 } },
} as const;

const BASES = {
  fal: () => process.env.FILELENS_FAL_BASE ?? 'https://queue.fal.run',
  openai: () => process.env.FILELENS_OPENAI_BASE ?? 'https://api.openai.com',
  meshy: () => process.env.FILELENS_MESHY_BASE ?? 'https://api.meshy.ai',
  openrouter: () => process.env.FILELENS_OPENROUTER_BASE ?? 'https://openrouter.ai/api',
  xai: () => process.env.FILELENS_XAI_BASE ?? 'https://api.x.ai',
};

let buildKeys: Keys | undefined;
/** Keys from the environment (FAL_KEY, OPENAI_API_KEY, MESHY_API_KEY) or ~/.config/filelens/keys.env. */
export function keysFromEnvironment(env: NodeJS.ProcessEnv = process.env): Keys {
  const file: Record<string, string> = {};
  const p = join(homedir(), '.config', 'filelens', 'keys.env');
  if (existsSync(p)) for (const line of readFileSync(p, 'utf8').split('\n')) { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m) file[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
  // A build's generation server gets its keys in a private file named by FILELENS_KEYS_FILE.
  // It is read once and deleted at once, so the builder AI (same user) cannot find it while the build runs.
  if (env.FILELENS_KEYS_FILE && buildKeys) return buildKeys;
  if (env.FILELENS_KEYS_FILE && existsSync(env.FILELENS_KEYS_FILE)) {
    try { const k = JSON.parse(readFileSync(env.FILELENS_KEYS_FILE, 'utf8')) as Keys; try { rmSync(env.FILELENS_KEYS_FILE, { force: true }); } catch { /* removed after the build */ } return buildKeys = { fal: k.fal || undefined, openai: k.openai || undefined, meshy: k.meshy || undefined, openrouter: k.openrouter || undefined, xai: k.xai || undefined }; } catch { /* fall through */ }
  }
  const get = (k: string) => env[k] || file[k] || undefined;
  return { fal: get('FAL_KEY'), openai: get('OPENAI_API_KEY'), meshy: get('MESHY_API_KEY'), openrouter: get('OPENROUTER_API_KEY'), xai: get('XAI_API_KEY') };
}

// ── Budget ───────────────────────────────────────────────────────────────────

export type BudgetEntry = { at: string; kind: 'image' | 'model'; provider: string; prompt: string; file: string; costUsd: number };
export type Budget = { limitUsd: number; spentUsd: number; log: BudgetEntry[] };

const budgetFile = (projectDir: string) => join(projectDir, '.filelens-assets', 'budget.json');

export function readBudget(projectDir: string, defaultLimit = 0): Budget {
  try { return JSON.parse(readFileSync(budgetFile(projectDir), 'utf8')) as Budget; } catch { return { limitUsd: defaultLimit, spentUsd: 0, log: [] }; }
}
export function setBudgetLimit(projectDir: string, limitUsd: number): Budget {
  const b = readBudget(projectDir);
  b.limitUsd = Math.max(0, limitUsd);
  mkdirSync(dirname(budgetFile(projectDir)), { recursive: true });
  writeFileSync(budgetFile(projectDir), JSON.stringify(b, null, 1));
  return b;
}
function charge(projectDir: string, entry: BudgetEntry): Budget {
  const b = readBudget(projectDir);
  b.spentUsd = Math.round((b.spentUsd + entry.costUsd) * 100) / 100;
  b.log.push(entry);
  mkdirSync(dirname(budgetFile(projectDir)), { recursive: true });
  writeFileSync(budgetFile(projectDir), JSON.stringify(b, null, 1));
  return b;
}
/** Only a limit the person set themselves (set_budget) stops generation; File Lens sets none (0 = no limit). */
function checkBudget(projectDir: string, cost: number): void {
  const b = readBudget(projectDir);
  if (b.limitUsd > 0 && b.spentUsd + cost > b.limitUsd + 1e-9) throw new Error(`Over the asset budget: this costs about $${cost.toFixed(2)}, $${(b.limitUsd - b.spentUsd).toFixed(2)} of $${b.limitUsd.toFixed(2)} is left. Reuse an existing picture or model, or draw it in code.`);
}

// ── Checks ───────────────────────────────────────────────────────────────────

/** The file to write: relative to <project>/app/, with an allowed extension, never outside it. */
export function outputPath(projectDir: string, saveAs: string, exts: string[]): string {
  if (!saveAs || isAbsolute(saveAs) || /^[a-z]:/i.test(saveAs)) throw new Error('save_as must be a path relative to app/, e.g. public/images/hero.png.');
  const ext = extname(saveAs).toLowerCase();
  if (!exts.includes(ext)) throw new Error(`save_as must end in ${exts.join(' or ')}.`);
  const appDir = resolve(projectDir, 'app');
  const out = resolve(appDir, normalize(saveAs));
  const rel = relative(appDir, out);
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) throw new Error('save_as must stay inside app/.');
  return out;
}

/** A description is required and kept to a reasonable length. (avoidNames is kept for old callers; it is not used.) */
export function checkPrompt(prompt: string, _avoidNames: string[]): void {
  if (!prompt.trim()) throw new Error('Describe what to make.');
  if (prompt.length > 2000) throw new Error('The description is too long (2000 characters at most).');
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────

type Fetch = typeof fetch;
async function json(f: Fetch, url: string, init: RequestInit, what: string): Promise<Record<string, unknown>> {
  const r = await f(url, init);
  const text = await r.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!r.ok) {
    const msg = (body.detail ?? body.message ?? (body.error as { message?: string } | undefined)?.message ?? body.error ?? text).toString().slice(0, 300);
    throw new Error(`${what} failed (${r.status})${r.status === 401 || r.status === 403 ? ' — check the API key' : r.status === 402 ? ' — the account has no credit' : r.status === 429 ? ' — too many requests, try again shortly' : ''}: ${msg}`);
  }
  return body;
}
async function download(f: Fetch, url: string): Promise<Buffer> {
  if (url.startsWith('data:')) return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  const r = await f(url);
  if (!r.ok) throw new Error(`Downloading the result failed (${r.status}).`);
  return Buffer.from(await r.arrayBuffer());
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fal.ai queue: submit, poll status_url until COMPLETED, then read response_url. */
async function falRun(f: Fetch, key: string, model: string, input: Record<string, unknown>, opts: { pollMs: number; timeoutMs: number; progress: (s: string) => void }): Promise<Record<string, unknown>> {
  const headers = { Authorization: `Key ${key}`, 'Content-Type': 'application/json' };
  const sub = await json(f, `${BASES.fal()}/${model}`, { method: 'POST', headers, body: JSON.stringify(input) }, 'fal.ai request');
  const statusUrl = String(sub.status_url ?? ''), responseUrl = String(sub.response_url ?? '');
  if (!statusUrl || !responseUrl) throw new Error('fal.ai did not return a status address.');
  const t0 = Date.now();
  for (;;) {
    const st = await json(f, statusUrl, { headers }, 'fal.ai status');
    if (st.status === 'COMPLETED') {
      if (st.error) throw new Error(`fal.ai: ${String(st.error).slice(0, 300)}`);
      break;
    }
    opts.progress(st.status === 'IN_QUEUE' ? `Waiting in fal.ai's queue${st.queue_position !== undefined ? ` (position ${st.queue_position})` : ''}…` : 'Generating…');
    if (Date.now() - t0 > opts.timeoutMs) throw new Error('fal.ai took too long; the request may still finish on their side.');
    await sleep(opts.pollMs);
  }
  return json(f, responseUrl, { headers }, 'fal.ai result');
}

// ── Images ───────────────────────────────────────────────────────────────────

export type GenOptions = { projectDir: string; keys: Keys; avoidNames?: string[]; fetchImpl?: Fetch; pollMs?: number; timeoutMs?: number; progress?: (s: string) => void };
export type GenResult = { file: string; relative: string; bytes: number; provider: string; costUsd: number; budget: { limitUsd: number; spentUsd: number; leftUsd: number } };

/** Some models answer with JPEG or WebP: turn it into PNG with ImageMagick or ffmpeg (whichever is here). */
async function toPng(data: Buffer): Promise<Buffer> {
  const { spawnSync } = await import('node:child_process');
  for (const [cmd, args] of [['magick', ['-', 'png:-']], ['convert', ['-', 'png:-']], ['ffmpeg', ['-loglevel', 'error', '-i', 'pipe:0', '-f', 'image2', '-c:v', 'png', 'pipe:1']]] as const) {
    const r = spawnSync(cmd, [...args], { input: data, maxBuffer: 200 * 1024 * 1024 });
    if (r.status === 0 && r.stdout?.[0] === 0x89) return r.stdout;
  }
  throw new Error('The picture came back as JPEG or WebP and could not be turned into PNG here (install ImageMagick or ffmpeg).');
}

export async function generateImage(req: { prompt: string; saveAs: string; shape?: Shape; provider?: ImageProvider }, o: GenOptions): Promise<GenResult> {
  const f = o.fetchImpl ?? fetch;
  const progress = o.progress ?? (() => {});
  checkPrompt(req.prompt, o.avoidNames ?? []);
  const out = outputPath(o.projectDir, req.saveAs, ['.png']);
  if (!req.provider && !o.keys.fal && !o.keys.openai && !o.keys.openrouter && !o.keys.xai) throw new Error('No image provider key. Add a fal.ai, OpenAI, OpenRouter or xAI (Grok) key in File Lens settings (or FAL_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY / XAI_API_KEY).');
  const provider: ImageProvider = req.provider ?? (o.keys.fal ? 'fal' : o.keys.openai ? 'openai' : o.keys.xai ? 'xai' : 'openrouter');
  const key = o.keys[provider];
  if (!key) throw new Error(`No ${provider === 'fal' ? 'fal.ai' : provider === 'openai' ? 'OpenAI' : provider === 'xai' ? 'xAI (Grok)' : 'OpenRouter'} key. Add one in File Lens settings (or FAL_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY / XAI_API_KEY).`);
  const cost = PRICES.image[provider];
  checkBudget(o.projectDir, cost);
  const shape = req.shape ?? 'square';
  let data: Buffer;
  if (provider === 'fal') {
    const r = await falRun(f, key, 'fal-ai/nano-banana-pro', { prompt: req.prompt, num_images: 1, aspect_ratio: shape === 'wide' ? '16:9' : shape === 'tall' ? '9:16' : '1:1', output_format: 'png', resolution: '1K' }, { pollMs: o.pollMs ?? 2000, timeoutMs: o.timeoutMs ?? 300000, progress });
    const url = (r.images as { url?: string }[] | undefined)?.[0]?.url;
    if (!url) throw new Error('fal.ai returned no image.');
    data = await download(f, url);
  } else if (provider === 'xai') {
    // xAI (Grok): OpenAI-style picture endpoint; the model is the newest picture model the key can use unless set.
    let model = process.env.FILELENS_XAI_IMAGE_MODEL;
    if (!model) { const ms = await json(f, `${BASES.xai()}/v1/image-generation-models`, { headers: { Authorization: `Bearer ${key}` } }, 'xAI model list').catch(() => null);
      const ids = ((ms?.models ?? ms?.data) as { id?: string; created?: number }[] | undefined ?? []).filter((m) => m.id).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).map((m) => m.id!);
      model = ids[0] ?? 'grok-2-image'; }
    progress(`Generating with Grok (${model})…`);
    const r = await json(f, `${BASES.xai()}/v1/images/generations`, {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: `${req.prompt}${shape === 'wide' ? ' (wide, 16:9)' : shape === 'tall' ? ' (tall, 9:16)' : ''}`, n: 1, response_format: 'b64_json' }),
    }, 'xAI image request');
    const d0 = (r.data as { b64_json?: string; url?: string }[] | undefined)?.[0];
    if (!d0?.b64_json && !d0?.url) throw new Error('xAI returned no image.');
    data = d0.b64_json ? Buffer.from(d0.b64_json, 'base64') : await download(f, d0.url!);
    if (!(data[0] === 0x89 && data.toString('latin1', 1, 4) === 'PNG')) data = await toPng(data);
  } else if (provider === 'openrouter') {
    // OpenRouter: a picture model through chat completions; the picture comes back as a data URI.
    const model = process.env.FILELENS_OPENROUTER_IMAGE_MODEL ?? 'google/gemini-3.1-flash-image';
    progress(`Generating with OpenRouter (${model})…`);
    const r = await json(f, `${BASES.openrouter()}/v1/chat/completions`, {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'File Lens' },
      body: JSON.stringify({ model, modalities: ['image', 'text'], messages: [{ role: 'user', content: `Make one picture, no text in it unless asked: ${req.prompt}` }], image_config: { aspect_ratio: shape === 'wide' ? '16:9' : shape === 'tall' ? '9:16' : '1:1' } }),
    }, 'OpenRouter image request');
    const msg = (r.choices as { message?: { images?: { image_url?: { url?: string } }[] } }[] | undefined)?.[0]?.message;
    const uri = msg?.images?.[0]?.image_url?.url;
    if (!uri) throw new Error('OpenRouter returned no image.');
    data = /^data:/.test(uri) ? Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64') : await download(f, uri);
    if (!(data[0] === 0x89 && data.toString('latin1', 1, 4) === 'PNG')) data = await toPng(data);
  } else {
    progress('Generating with OpenAI…');
    const r = await json(f, `${BASES.openai()}/v1/images/generations`, {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.FILELENS_OPENAI_IMAGE_MODEL ?? 'gpt-image-2', prompt: req.prompt, n: 1, size: shape === 'wide' ? '1536x1024' : shape === 'tall' ? '1024x1536' : '1024x1024', output_format: 'png' }),
    }, 'OpenAI image request');
    const b64 = (r.data as { b64_json?: string }[] | undefined)?.[0]?.b64_json;
    if (!b64) throw new Error('OpenAI returned no image.');
    data = Buffer.from(b64, 'base64');
  }
  if (!(data[0] === 0x89 && data.toString('latin1', 1, 4) === 'PNG')) throw new Error('The provider did not return a PNG image.');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, data);
  const rel = relative(join(o.projectDir, 'app'), out).split(sep).join('/');
  const b = charge(o.projectDir, { at: new Date().toISOString(), kind: 'image', provider, prompt: req.prompt.slice(0, 300), file: rel, costUsd: cost });
  return { file: out, relative: rel, bytes: data.length, provider, costUsd: cost, budget: { limitUsd: b.limitUsd, spentUsd: b.spentUsd, leftUsd: Math.round((b.limitUsd - b.spentUsd) * 100) / 100 } };
}

// ── 3D models ────────────────────────────────────────────────────────────────

function imageToDataUri(projectDir: string, image: string): string {
  if (/^https:\/\//i.test(image)) return image;
  const p = resolve(projectDir, image);
  const rel = relative(resolve(projectDir), p);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('The picture must be inside the project folder (or a https:// address).');
  if (!existsSync(p)) throw new Error(`No picture at ${image}.`);
  const ext = extname(p).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : '';
  if (!mime) throw new Error('The picture must be PNG, JPEG or WebP.');
  return `data:${mime};base64,${readFileSync(p).toString('base64')}`;
}

export async function generateModel(req: { prompt?: string; image?: string; saveAs: string; faces?: number; textured?: boolean; provider?: ModelProvider }, o: GenOptions): Promise<GenResult> {
  const f = o.fetchImpl ?? fetch;
  const progress = o.progress ?? (() => {});
  if (!req.prompt?.trim() && !req.image?.trim()) throw new Error('Give a description (prompt) or a picture (image).');
  if (req.prompt) checkPrompt(req.prompt, o.avoidNames ?? []);
  const out = outputPath(o.projectDir, req.saveAs, ['.glb']);
  if (!req.provider && !o.keys.fal && !o.keys.meshy) throw new Error('No 3D provider key. Add a fal.ai or Meshy key in File Lens settings (or FAL_KEY / MESHY_API_KEY).');
  const provider: ModelProvider = req.provider ?? (o.keys.fal ? 'fal' : 'meshy');
  const key = o.keys[provider];
  if (!key) throw new Error(`No ${provider === 'fal' ? 'fal.ai' : 'Meshy'} key. Add one in File Lens settings (or FAL_KEY / MESHY_API_KEY).`);
  const textured = req.textured !== false;
  const faces = req.faces === undefined ? 3000 : Math.max(48, Math.min(20000, Math.round(req.faces)));
  const cost = PRICES.model[provider][textured ? 'textured' : 'plain'];
  checkBudget(o.projectDir, cost);
  let url: string | undefined;
  if (provider === 'fal') {
    const common = { texture: textured, pbr: textured, face_limit: faces };
    const r = req.image
      ? await falRun(f, key, 'tripo3d/h3.1/image-to-3d', { image_url: imageToDataUri(o.projectDir, req.image), ...common }, { pollMs: o.pollMs ?? 4000, timeoutMs: o.timeoutMs ?? 600000, progress })
      : await falRun(f, key, 'tripo3d/h3.1/text-to-3d', { prompt: req.prompt!.slice(0, 1024), ...common }, { pollMs: o.pollMs ?? 4000, timeoutMs: o.timeoutMs ?? 600000, progress });
    const urls = r.model_urls as Record<string, { url?: string }> | undefined;
    const mesh = r.model_mesh as { url?: string; file_name?: string; content_type?: string } | undefined;
    url = urls?.glb?.url ?? (mesh && (/\.glb$/i.test(mesh.file_name ?? '') || /gltf-binary|glb/i.test(mesh.content_type ?? '')) ? mesh.url : undefined);
  } else {
    if (req.image) throw new Error('With Meshy, File Lens makes models from a description only. Use fal.ai for a model from a picture.');
    const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
    const created = await json(f, `${BASES.meshy()}/openapi/v2/text-to-3d`, { method: 'POST', headers, body: JSON.stringify({ mode: 'preview', prompt: req.prompt!.slice(0, 800), target_polycount: faces, target_formats: ['glb'], should_remesh: true }) }, 'Meshy request');
    const id = String(created.result ?? '');
    if (!id) throw new Error('Meshy returned no task id.');
    let task: Record<string, unknown> = {};
    const t0 = Date.now();
    for (;;) {
      task = await json(f, `${BASES.meshy()}/openapi/v2/text-to-3d/${encodeURIComponent(id)}`, { headers }, 'Meshy status');
      if (task.status === 'SUCCEEDED') break;
      if (task.status === 'FAILED' || task.status === 'CANCELED') throw new Error(`Meshy: ${task.status}${(task.task_error as { message?: string } | null)?.message ? ` — ${(task.task_error as { message: string }).message}` : ''}`);
      progress(`Meshy ${task.status ?? ''} ${task.progress ?? 0}%`);
      if (Date.now() - t0 > (o.timeoutMs ?? 600000)) throw new Error('Meshy took too long; the task may still finish on their side.');
      await sleep(o.pollMs ?? 4000);
    }
    url = (task.model_urls as Record<string, string> | undefined)?.glb;
  }
  if (!url) throw new Error('The provider returned no GLB model.');
  const data = await download(f, url);
  if (data.toString('latin1', 0, 4) !== 'glTF') throw new Error('The provider did not return a GLB model.');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, data);
  const rel = relative(join(o.projectDir, 'app'), out).split(sep).join('/');
  const b = charge(o.projectDir, { at: new Date().toISOString(), kind: 'model', provider, prompt: (req.prompt ?? `from ${req.image}`).slice(0, 300), file: rel, costUsd: cost });
  return { file: out, relative: rel, bytes: data.length, provider, costUsd: cost, budget: { limitUsd: b.limitUsd, spentUsd: b.spentUsd, leftUsd: Math.round((b.limitUsd - b.spentUsd) * 100) / 100 } };
}
