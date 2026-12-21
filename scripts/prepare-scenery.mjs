#!/usr/bin/env node
// Convert the user-supplied city packs (unpacked by unpack-supplied-assets.mjs) into the
// game's scenery models in public/assets/scenery/. The conversion runs in headless Chrome
// (scenery-converter.browser.js), which decodes the packs' glTF, FBX and textures.
//
//   npm run assets:scenery              # all of them
//   node scripts/prepare-scenery.mjs pizzeria   # just these
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const folders = {
  '/three/': `${root}node_modules/three/`,
  '/supplied/': `${root}Assets_Reference/unpacked/`,
};
/** Output name, the converter's job and the source it reads (under /supplied/). */
export const SCENERY = [
  { name: 'rowhouses', kind: 'rowhouses', source: 'pizzeria/Pizzeria/Models/Pizzeria_Scene.glb' },
  { name: 'pizzeria', kind: 'pizzeria', source: 'pizzeria/Pizzeria/Models/Pizzeria_Scene.glb' },
  {
    name: 'house',
    kind: 'house',
    source: 'house/House/Models/House.fbx',
    textures: 'house/House/Textures/',
    layout: 'src/world/HouseLayout.ts',
    constant: 'HOUSE_LAYOUT',
    about: 'the supplied house',
    frame: "the house's lot frame (centered, front toward +z)",
  },
  {
    name: 'vegetation',
    kind: 'vegetation',
    source: 'vegetation/Vegetation/Models/Vegetation.fbx',
    textures: 'vegetation/Vegetation/Textures/',
    layout: 'src/world/WildsLayout.ts',
    constant: 'WILDS_LAYOUT',
    about: 'the supplied Vegetation pack (the log cabin and the fire lookout)',
    frame: "each building's own frame (centered, standing on y = 0)",
  },
];
const output = `${root}public/assets/scenery/`;
const types = {
  '.js': 'text/javascript',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
};
const page = `<!doctype html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module" src="/converter.js"></script>`;
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://local').pathname);
  if (path === '/') return response.end(page);
  let file = path === '/converter.js' ? `${root}scripts/scenery-converter.browser.js` : null;
  for (const [prefix, folder] of Object.entries(folders))
    if (!file && path.startsWith(prefix)) {
      const candidate = normalize(folder + path.slice(prefix.length));
      if (candidate.startsWith(normalize(folder)) && !candidate.includes(`${sep}..`))
        file = candidate;
    }
  // The house pack names some texture variants it does not include (Wood_15.jpg): the
  // base texture (Wood.jpg) or its first variant stands in, and a doubled extension is
  // tried (Gadgets.png.png).
  if (file && !existsSync(file) && path.startsWith('/supplied/')) {
    const match = /^(.*?)(_\d+)?(\.\w+)$/.exec(file);
    if (match)
      file =
        [`${match[1]}${match[3]}`, `${match[1]}_01${match[3]}`, `${file}.png`].find((candidate) =>
          existsSync(candidate),
        ) ?? file;
  }
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    if (path !== '/favicon.ico') console.error(`not found: ${path}`);
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {
    'content-type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
  });
  response.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

const wanted = process.argv.slice(2);
const jobs = SCENERY.filter((job) => !wanted.length || wanted.includes(job.name));
const missing = jobs.filter((job) => !existsSync(`${folders['/supplied/']}${job.source}`));
if (missing.length) {
  console.error(
    `Missing ${missing.map((job) => job.source).join(', ')}. Run: node scripts/unpack-supplied-assets.mjs`,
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
  tab.on('console', (message) => {
    if (message.type() === 'error') console.error('converter:', message.text().slice(0, 300));
  });
  await tab.goto(`http://127.0.0.1:${port}/`);
  await tab.waitForFunction(() => window.converterReady === true);
  mkdirSync(output, { recursive: true });
  for (const job of jobs) {
    const started = Date.now();
    const result = await tab.evaluate(
      (job) =>
        window.convertScenery({
          ...job,
          source: `/supplied/${job.source}`,
          textures: job.textures ? `/supplied/${job.textures}` : undefined,
        }),
      job,
    );
    const bytes = Buffer.from(result.glb, 'base64');
    writeFileSync(`${output}${job.name}.glb`, bytes);
    console.log(
      `${job.name.padEnd(12)} ${(bytes.length / 1024).toFixed(0).padStart(6)} KiB ` +
        `${String(Math.round(result.triangles)).padStart(7)} triangles  (${((Date.now() - started) / 1000).toFixed(1)} s)`,
    );
    console.log(`  ${JSON.stringify(result.info).slice(0, 400)}`);
    if (job.layout) {
      // The game lays the lots out before any model loads: their measurements go in source.
      writeFileSync(
        `${root}${job.layout}`,
        `// Generated by scripts/prepare-scenery.mjs from ${job.about}: do not edit.\n` +
          `// Meters, in ${job.frame}. Boxes are\n` +
          `// [minX, maxX, minZ, maxZ, minY, maxY].\n` +
          `export const ${job.constant} = ${JSON.stringify(result.layout)} as const;\n`,
      );
      execFileSync('npx', ['prettier', '--write', job.layout], { cwd: root, stdio: 'ignore' });
    }
  }
} finally {
  await browser.close();
  server.close();
}
writeFileSync(
  `${output}CREDITS.txt`,
  `Scenery converted by scripts/prepare-scenery.mjs from packs supplied by the project owner\n` +
    `(Assets_Reference/: Pizzeria.rar, House.rar, Vegetation.zip; see ASSETS.md). Shop signs in\n` +
    `the photographed facades were painted over; the models and photographs are the packs' own.\n`,
);
