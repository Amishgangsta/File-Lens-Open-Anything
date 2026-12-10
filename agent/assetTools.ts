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
 * Image and 3D model generation tools. In the full File Lens MCP server and command line they
 * take a project folder; in the builder's own server (`filelens mcp-assets --project <dir>`) the
 * project is fixed, so the builder can only write into the app it is building.
 */
import { resolve } from 'node:path';
import { generateImage, generateModel, keysFromEnvironment, readBudget, setBudgetLimit, type ImageProvider, type ModelProvider, type Shape } from '../electron/assetGen';
import type { Tool } from './tools';

const str = (description: string) => ({ type: 'string', description });
const SAFE = 'Describe original designs only: never ask for the original app\'s name, recognisable characters, logos or brand artwork.';

export function assetTools(fixed?: { projectDir: string; avoidNames: string[]; imageProvider?: ImageProvider; modelProvider?: ModelProvider }): Tool[] {
  const project = fixed ? {} : { project: str('The build folder (the one holding app/ and BRIEF.md).') };
  const dir = (a: Record<string, unknown>) => {
    if (fixed) return fixed.projectDir;
    if (typeof a.project !== 'string' || !a.project) throw new Error('Missing required argument: project');
    return resolve(a.project);
  };
  const opts = (a: Record<string, unknown>, progress: (s: string) => void) => ({ projectDir: dir(a), keys: keysFromEnvironment(), avoidNames: fixed?.avoidNames ?? [], progress });
  return [
    {
      name: fixed ? 'generate_image' : 'filelens_generate_image', cli: 'gen-image', title: 'Generate a picture (PNG) for the app',
      description: `Makes a picture with the person's own provider key (fal.ai Nano Banana Pro, OpenAI, xAI Grok, or OpenRouter: Gemini image by default) and saves it as a PNG inside app/: a texture, background, icon, illustration or concept art. shape: square (default), wide or tall. Costs about $0.08–0.15, counted against the project's asset budget; refused when over budget. ${SAFE}`,
      inputSchema: { type: 'object', properties: { ...project, prompt: str('What to draw, in detail (subject, style, colours, lighting).'), save_as: str('Where to save it, relative to app/, ending in .png (e.g. public/images/hero.png).'), shape: { type: 'string', enum: ['square', 'wide', 'tall'] }, provider: { type: 'string', enum: ['fal', 'openai', 'xai', 'openrouter'], description: 'Which service draws it (default: the first with a key: fal, openai, xai (Grok), openrouter).' } }, required: [...(fixed ? [] : ['project']), 'prompt', 'save_as'] },
      run: (a, progress) => generateImage({ prompt: String(a.prompt ?? ''), saveAs: String(a.save_as ?? ''), shape: a.shape as Shape | undefined, provider: fixed?.imageProvider ?? (a.provider as ImageProvider | undefined) }, opts(a, progress)),
    },
    {
      name: fixed ? 'generate_model' : 'filelens_generate_model', cli: 'gen-model', title: 'Generate a 3D model (GLB) for the app',
      description: `Makes a low-poly 3D model with the person's own key (fal.ai Tripo, or Meshy) from a description or from a picture in the project (or a https address), and saves it as .glb inside app/. faces caps the face count (48–20000, default 3000: 500–1500 small props, 2000–5000 furniture and vehicles, 6000–15000 main characters). textured (default true). Costs about $0.40–0.50 and takes a minute or two; counted against the project's asset budget. ${SAFE}`,
      inputSchema: { type: 'object', properties: { ...project, prompt: str('One original object, described in detail.'), image: str('A picture to turn into a model: a path inside the project or a https address.'), save_as: str('Where to save it, relative to app/, ending in .glb.'), faces: { type: 'integer', description: 'Most faces, 48–20000.' }, textured: { type: 'boolean', description: 'Colours and surfaces (default true).' } }, required: [...(fixed ? [] : ['project']), 'save_as'] },
      run: (a, progress) => generateModel({ prompt: a.prompt ? String(a.prompt) : undefined, image: a.image ? String(a.image) : undefined, saveAs: String(a.save_as ?? ''), faces: a.faces === undefined ? undefined : Number(a.faces), textured: a.textured === undefined ? undefined : a.textured === true || a.textured === 'true', provider: fixed?.modelProvider }, opts(a, progress)),
    },
    {
      name: fixed ? 'asset_budget' : 'filelens_asset_budget', cli: 'gen-budget', title: 'Asset budget: what has been spent and what is left',
      description: fixed ? 'Shows what this build has spent on pictures and models, and every one made (no limit unless the person set one).' : 'Shows the asset budget of a build folder; with limit_usd, sets the spending limit (only when the person asked).',
      inputSchema: { type: 'object', properties: { ...project, ...(fixed ? {} : { limit_usd: { type: 'number', description: 'New spending limit in US dollars.' } }) }, required: fixed ? [] : ['project'] },
      run: async (a) => {
        const d = dir(a);
        const b = !fixed && a.limit_usd !== undefined ? setBudgetLimit(d, Number(a.limit_usd)) : readBudget(d);
        const keys = keysFromEnvironment();
        return { ...b, leftUsd: Math.round((b.limitUsd - b.spentUsd) * 100) / 100, keys: { fal: !!keys.fal, openai: !!keys.openai, meshy: !!keys.meshy, openrouter: !!keys.openrouter, xai: !!keys.xai } };
      },
    },
  ];
}
