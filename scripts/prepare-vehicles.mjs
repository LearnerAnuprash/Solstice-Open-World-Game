#!/usr/bin/env node
// Convert the downloaded vehicle sources into game-ready models in public/assets/vehicles/.
// The conversion itself runs in headless Chrome (vehicle-converter.browser.js); this
// script serves it the sources and three.js, then writes the results and a credits file.
//
//   npm run assets:vehicles            # fetch missing sources, then convert all
//   node scripts/prepare-vehicles.mjs ferrari f40   # convert only these kinds
import { createServer } from 'node:http';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { VEHICLE_SOURCES, vehicleCredits } from './vehicle-sources.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const folders = {
  '/three/': `${root}node_modules/three/`,
  '/sources/': `${root}Assets_Reference/vehicles/`,
  // User-supplied packs, unpacked by unpack-supplied-assets.mjs.
  '/supplied/': `${root}Assets_Reference/unpacked/`,
};
const output = `${root}public/assets/vehicles/`;
const types = {
  '.js': 'text/javascript',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
};
const page = `<!doctype html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module" src="/converter.js"></script>`;

const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://local').pathname);
  if (path === '/') return response.end(page);
  let file = path === '/converter.js' ? `${root}scripts/vehicle-converter.browser.js` : null;
  for (const [prefix, folder] of Object.entries(folders))
    if (!file && path.startsWith(prefix)) {
      const candidate = normalize(folder + path.slice(prefix.length));
      if (candidate.startsWith(normalize(folder)) && !candidate.includes(`${sep}..`))
        file = candidate;
    }
  if (!file || !existsSync(file)) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  response.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

const wanted = process.argv.slice(2);
const entries = VEHICLE_SOURCES.filter((entry) => !wanted.length || wanted.includes(entry.kind));
const sourcePath = (entry) =>
  `${folders[entry.supplied ? '/supplied/' : '/sources/']}${entry.file}`;
const missing = entries.filter((entry) => !existsSync(sourcePath(entry)));
if (missing.length) {
  console.error(
    `Missing sources for ${missing.map((m) => m.kind).join(', ')}. Run: node scripts/fetch-vehicle-assets.mjs` +
      ` (and node scripts/unpack-supplied-assets.mjs for the user-supplied cars)`,
  );
  process.exit(1);
}
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ??
  (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const browser = await chromium.launch({
  executablePath,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
try {
  const tab = await browser.newPage();
  tab.on('pageerror', (error) => console.error('converter:', error.message));
  await tab.goto(`http://127.0.0.1:${port}/`);
  await tab.waitForFunction(() => window.converterReady === true);
  mkdirSync(output, { recursive: true });
  for (const entry of entries) {
    const started = Date.now();
    const result = await tab.evaluate((source) => window.convertVehicle(source), entry);
    const bytes = Buffer.from(result.glb, 'base64');
    writeFileSync(`${output}${entry.kind}.glb`, bytes);
    console.log(
      `${entry.kind.padEnd(10)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KiB ` +
        `${String(result.triangles).padStart(6)} triangles  wheels ${result.wheels.join(' ') || 'none'}` +
        `  ${result.size.join(' × ')} m  roof ${result.roof.join(',')}  (${((Date.now() - started) / 1000).toFixed(1)} s)`,
    );
  }
} finally {
  await browser.close();
  server.close();
}

writeFileSync(`${output}CREDITS.txt`, vehicleCredits());
