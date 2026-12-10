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
/** Entry point: `filelens mcp` runs the MCP server, `filelens mcp-assets --project <dir>` the builder's
 * generation server; anything else is the command line. */
if (process.argv[2] === 'mcp') {
  const { serve, listOnlyEssentials } = await import('./mcp');
  if (process.argv.includes('--essentials') || process.env.FILELENS_TOOLSETS === 'essentials') listOnlyEssentials();
  serve();
} else if (process.argv[2] === 'mcp-assets') {
  const { serve } = await import('./mcp');
  const { assetTools } = await import('./assetTools');
  const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const projectDir = arg('project');
  if (!projectDir) { process.stderr.write('mcp-assets needs --project <build folder>\n'); process.exit(2); }
  const { resolve } = await import('node:path');
  // Read the one-build key file now, at start-up, so it is deleted before the builder AI can run anything.
  if (process.env.FILELENS_KEYS_FILE) { const { keysFromEnvironment } = await import('../electron/assetGen'); keysFromEnvironment(); }
  serve(assetTools({
    projectDir: resolve(projectDir), avoidNames: (arg('avoid') ?? '').split('|').filter(Boolean),
    imageProvider: arg('image-provider') as 'fal' | 'openai' | undefined, modelProvider: arg('model-provider') as 'fal' | 'meshy' | undefined,
  }), { name: 'filelens_assets', title: 'File Lens assets', instructions: 'Makes original pictures (PNG) and 3D models (GLB) for the app being built. Use them only where a picture or model makes the app better; prefer CSS, SVG or code-drawn shapes for simple things. asset_budget shows what has been spent.' });
} else if (process.argv[2] === 'deep') {
  // Deep Lens (the Deep Lens tab's forensic cases) from the command line: filelens deep <command> …
  process.argv.splice(2, 1);
  await import('../electron/deeplens/cli');
} else {
  const { main } = await import('./cli');
  process.exitCode = await main(process.argv.slice(2));
}
export {};
