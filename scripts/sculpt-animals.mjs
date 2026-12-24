/**
 * Bakes the animals into public/assets/animals/, one file each: `npm run assets:animals`
 * (add names to bake only those). Their anatomy is in scripts/animals/species.mjs.
 *
 * A file is a JSON header (its length first, as a 32-bit number) and then plain arrays.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { eye, finish, hair, loft, sculpt } from './animals/sculptor.mjs';
import { SPECIES } from './animals/species.mjs';

const folder = new URL('../public/assets/animals/', import.meta.url);
mkdirSync(folder, { recursive: true });
const wanted = process.argv.slice(2);

function pack(spec, bones, meshes) {
  const chunks = [];
  let offset = 0;
  const add = (array) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const at = offset;
    const padding = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, Buffer.alloc(padding));
    offset += bytes.length + padding;
    return at;
  };
  const extent = Math.max(...meshes.flatMap((m) => m.position.map(Math.abs)));
  const header = { name: spec.name, extent, bones, legs: spec.legs, meshes: [] };
  for (const m of meshes) {
    const count = m.position.length / 3;
    const weights = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      // Rounded so that they still add up to one.
      const w = m.weight.slice(i * 4, i * 4 + 4).map((v) => Math.round(v * 255));
      w[0] += 255 - w.reduce((a, b) => a + b, 0);
      weights.set(w, i * 4);
    }
    header.meshes.push({
      kind: m.kind,
      vertices: count,
      indices: m.index.length,
      position: add(Int16Array.from(m.position, (v) => Math.round((v / extent) * 32767))),
      normal: add(Int8Array.from(m.normal, (v) => Math.round(v * 127))),
      shade: add(Uint8Array.from(m.shade, (v) => Math.round(Math.min(1, v) * 255))),
      skin: add(Uint8Array.from(m.skin)),
      weight: add(weights),
      index: add(Uint16Array.from(m.index)),
      ...(m.part ? { part: add(Uint8Array.from(m.part)) } : {}),
      ...(m.uv ? { uv: add(Uint8Array.from(m.uv, (v) => Math.round(v * 255))) } : {}),
    });
    if (count > 65535) throw new Error(`${spec.name}: too many vertices`);
  }
  const text = Buffer.from(JSON.stringify(header));
  const lead = Buffer.alloc(4);
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  lead.writeUInt32LE(padded.length);
  return Buffer.concat([lead, padded, ...chunks]);
}

for (const [name, make] of Object.entries(SPECIES)) {
  if (wanted.length && !wanted.includes(name)) continue;
  const started = performance.now();
  const spec = { name, ...make() };
  // Bones as the game wants them: parents first, places relative to the parent.
  const bones = spec.bones.map(([bone, parent, x, f, u]) => ({
    name: bone,
    parent: parent ? spec.bones.findIndex(([n]) => n === parent) : -1,
    at: [x, u, -f],
  }));
  const raw = sculpt(spec);
  // Each eye sits in the skin wherever the skull ends up, just over half sunk.
  for (const e of spec.eyes ?? []) {
    const l = Math.hypot(...e.look);
    const way = e.look.map((v) => v / l);
    let at = e.at;
    for (let i = 0; i < 12; i++) {
      const gap = raw.field(at[0], at[2], -at[1]) + e.r * (e.sunk ?? 0.45);
      at = at.map((v, k) => v - way[k] * gap * 0.9);
    }
    e.at = at;
  }
  const meshes = [];
  for (const [kind, triangles] of [
    ['full', spec.triangles],
    ['plain', Math.round(spec.triangles / 7)],
  ]) {
    const mesh = await finish(raw, triangles, bones);
    for (const part of spec.hard ?? [])
      for (const mirror of part.mirror === false ? [false] : [false, true])
        loft(mesh, kind === 'plain' ? { ...part, sides: 5, steps: 1 } : part, mirror, bones);
    for (const e of spec.eyes ?? [])
      for (const mirror of [false, true]) eye(mesh, e, mirror, bones);
    meshes.push({ kind, ...mesh });
  }
  const locks = spec.locks?.(raw) ?? [];
  if (locks.length) meshes.push({ kind: 'hair', ...hair(raw, bones, locks) });
  const file = pack(spec, bones, meshes);
  writeFileSync(new URL(`${name}.bin`, folder), file);
  console.log(
    `${name}: ${meshes.map((m) => `${m.kind} ${m.index.length / 3}`).join(', ')} triangles, ` +
      `${Math.round(file.length / 1024)} KB, ${((performance.now() - started) / 1000).toFixed(1)} s`,
  );
}
