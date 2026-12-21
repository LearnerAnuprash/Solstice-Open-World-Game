#!/usr/bin/env node
// Download the freely licensed vehicle sources listed in vehicle-sources.mjs into
// Assets_Reference/vehicles/. Every download is checked against its pinned SHA-256, so
// the converted models are reproducible. Files that are already present are kept.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { VEHICLE_SOURCES } from './vehicle-sources.mjs';

const folder = new URL('../Assets_Reference/vehicles/', import.meta.url);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function download(url, expected) {
  const response = await fetch(url, { headers: { 'user-agent': 'solstice-asset-fetch/1.0' } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`${url} does not match its pinned checksum`);
  return bytes;
}

/** Read one stored or deflated member from a zip archive, via its central directory. */
function unzip(archive, member) {
  let end = archive.length - 22;
  while (end >= 0 && archive.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip archive');
  let entry = archive.readUInt32LE(end + 16);
  const count = archive.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    const method = archive.readUInt16LE(entry + 10);
    const size = archive.readUInt32LE(entry + 20);
    const nameLength = archive.readUInt16LE(entry + 28);
    const extra = archive.readUInt16LE(entry + 30) + archive.readUInt16LE(entry + 32);
    const local = archive.readUInt32LE(entry + 42);
    const name = archive.subarray(entry + 46, entry + 46 + nameLength).toString('utf8');
    if (name === member) {
      const start =
        local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
      const data = archive.subarray(start, start + size);
      return method === 0 ? Buffer.from(data) : inflateRawSync(data);
    }
    entry += 46 + nameLength + extra;
  }
  throw new Error(`${member} is not in the archive`);
}

const archives = new Map();
let fetched = 0;
for (const source of VEHICLE_SOURCES) {
  // User-supplied packs are not downloaded: unpack-supplied-assets.mjs unpacks them.
  if (source.supplied) continue;
  const target = new URL(source.file, folder);
  if (existsSync(target)) continue;
  mkdirSync(dirname(target.pathname), { recursive: true });
  if (source.zip) {
    if (!archives.has(source.zip.url)) {
      const cached = new URL(`kenney/${source.zip.url.split('/').pop()}`, folder);
      mkdirSync(dirname(cached.pathname), { recursive: true });
      const bytes = existsSync(cached)
        ? readFileSync(cached)
        : await download(source.zip.url, source.zip.sha256);
      if (!existsSync(cached)) writeFileSync(cached, bytes);
      archives.set(source.zip.url, bytes);
    }
    const archive = archives.get(source.zip.url);
    writeFileSync(target, unzip(archive, source.zip.member));
    const texture = new URL('kenney/Textures/colormap.png', folder);
    if (!existsSync(texture)) {
      mkdirSync(dirname(texture.pathname), { recursive: true });
      writeFileSync(texture, unzip(archive, 'Models/GLB format/Textures/colormap.png'));
      writeFileSync(new URL('kenney/License.txt', folder), unzip(archive, 'License.txt'));
    }
  } else writeFileSync(target, await download(source.url, source.sha256));
  fetched++;
  console.log(`Fetched ${source.title} by ${source.author} (${source.license})`);
}
console.log(
  fetched
    ? `Downloaded ${fetched} vehicle source(s) into Assets_Reference/vehicles/.`
    : 'All vehicle sources are already present.',
);
