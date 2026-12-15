import { clamp } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import { SUBURB } from '../../shared/homes.js';

export const WORLD = Object.freeze({ minX: -624, maxX: 2416, minZ: -2240, maxZ: 2240, step: 16 });
export const VILLAGES = [
  { x: 1050, z: -900, name: 'PINE HOLLOW', elevation: 39 },
  { x: 1700, z: 1000, name: 'SUNDUST VILLAGE', elevation: 25 },
];
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function sample(x: number, z: number) {
  const outskirts = smooth(625, 1080, Math.max(Math.abs(x), Math.abs(z)));
  const hills = 24 + 22 * Math.sin(x * 0.004 + z * 0.0018) + 15 * Math.sin(z * 0.006);
  const mountains = smooth(700, 1900, -z) * (110 + 65 * Math.sin(x * 0.003));
  let y =
    outskirts * Math.max(2, hills + mountains + 8 * Math.sin(x * 0.011) * Math.cos(z * 0.009));
  for (const village of VILLAGES) {
    const blend = 1 - smooth(120, 270, Math.hypot(x - village.x, z - village.z));
    y += (village.elevation - y) * blend;
  }
  // Solstice Heights, the player neighborhood, sits on level ground.
  const level = 1 - smooth(SUBURB.radius, SUBURB.blend, Math.hypot(x - SUBURB.x, z - SUBURB.z));
  y += (SUBURB.elevation - y) * level;
  return y;
}
/** Same triangle interpolation as the rendered mesh, including diagonal edges. */
export function terrainHeight(x: number, z: number): number {
  x = clamp(x, WORLD.minX, WORLD.maxX - 0.001);
  z = clamp(z, WORLD.minZ, WORLD.maxZ - 0.001);
  const sx = Math.floor((x - WORLD.minX) / WORLD.step) * WORLD.step + WORLD.minX;
  const sz = Math.floor((z - WORLD.minZ) / WORLD.step) * WORLD.step + WORLD.minZ;
  const u = (x - sx) / WORLD.step,
    v = (z - sz) / WORLD.step;
  const a = sample(sx, sz),
    b = sample(sx + WORLD.step, sz);
  const c = sample(sx, sz + WORLD.step),
    d = sample(sx + WORLD.step, sz + WORLD.step);
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
export function biomeAt({ x, z }: Position2D) {
  if (Math.abs(x) < 625 && Math.abs(z) < 625) return 'city';
  if (z < -1450) return 'highlands';
  if (x > 1250 && z > 200) return 'desert';
  if (z < -650 || (x > 1300 && z < 200)) return 'forest';
  return 'countryside';
}
export const BIOME_COLORS = {
  city: 0x597b65,
  countryside: 0x7e965b,
  forest: 0x3f6b50,
  desert: 0xc4a575,
  highlands: 0x8c9290,
};
