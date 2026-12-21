#!/usr/bin/env node
// Unpack the user-supplied city packs from Assets_Reference/ into Assets_Reference/unpacked/,
// one folder per pack, for prepare-vehicles.mjs and prepare-scenery.mjs to convert.
// Only the members the game uses are written; the archives themselves stay untouched.
//
//   node scripts/unpack-supplied-assets.mjs
import { createExtractorFromFile } from 'node-unrar-js';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const reference = `${root}Assets_Reference/`;
const PACKS = [
  { name: 'cars', archive: 'Cars.zip', members: ['Models/Car_0?_Interior.glb', 'Textures/*.png'] },
  { name: 'vegetation', archive: 'Vegetation.zip', members: ['Vegetation/*'] },
  {
    name: 'house',
    archive: 'House.rar',
    members: [/^House\/(Models\/House(_Colliders)?\.fbx|Textures\/)/],
  },
  {
    name: 'pizzeria',
    archive: 'Pizzeria.rar',
    members: [/^Pizzeria\/Models\/Pizzeria_Scene\.glb$/],
  },
];

for (const pack of PACKS) {
  const archive = reference + pack.archive;
  if (!existsSync(archive)) {
    console.error(`Missing ${pack.archive} in Assets_Reference/; skipped.`);
    continue;
  }
  const target = `${reference}unpacked/${pack.name}/`;
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  if (pack.archive.endsWith('.zip')) {
    // unzip refuses absolute paths and ../ in member names.
    execFileSync('unzip', ['-q', '-o', archive, ...pack.members, '-d', target]);
  } else {
    const extractor = await createExtractorFromFile({ filepath: archive, targetPath: target });
    const wanted = (name) =>
      !name.includes('..') && !name.startsWith('/') && pack.members.some((m) => m.test(name));
    const { files } = extractor.extract({ files: (header) => wanted(header.name) });
    // The extractor is lazy: walking the list is what writes the files.
    for (const file of files) void file;
  }
  const count = readdirSync(target, { recursive: true }).length;
  console.log(`${pack.name.padEnd(10)} ${count} entries from ${pack.archive}`);
}
