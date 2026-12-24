import { BIOME_COLORS, WORLD, biomeAt } from './Terrain.js';

/** Spacing of the blended colors (m), and how far one kind of country runs into the next. */
const CELL = 32,
  REACH = 210;

const lattice = (i: number, j: number) => {
  const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
/** Smooth value noise, 0 to 1, about one feature to a unit. */
function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z);
  const u = x - i,
    v = z - j;
  const s = u * u * (3 - 2 * u),
    t = v * v * (3 - 2 * v);
  const a = lattice(i, j) + (lattice(i + 1, j) - lattice(i, j)) * s;
  const b = lattice(i, j + 1) + (lattice(i + 1, j + 1) - lattice(i, j + 1)) * s;
  return a + (b - a) * t;
}
/** Three octaves of it: patches with smaller patches in them. */
export const patches = (x: number, z: number) =>
  noise(x, z) * 0.57 + noise(x * 2.1 + 7, z * 2.1) * 0.29 + noise(x * 4.3, z * 4.3 + 3) * 0.14;

const cols = Math.ceil((WORLD.maxX - WORLD.minX) / CELL) + 2,
  rows = Math.ceil((WORLD.maxZ - WORLD.minZ) / CELL) + 2;
let grid: Float32Array | null = null;
/**
 * The country's color on a grid. The biomes are laid out in rectangles, so each point takes
 * the average of those around it, and looks from a place pushed about by noise: the borders
 * wander, and one kind of land fades into the next over a few hundred meters.
 */
function build() {
  const colors = new Float32Array(cols * rows * 3);
  const around: [number, number, number][] = [[0, 0, 2]];
  for (const [radius, count, weight] of [
    [0.4, 6, 1.4],
    [0.75, 9, 1],
    [1.1, 12, 0.55],
  ] as const)
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + radius * 9;
      around.push([Math.cos(a) * radius * REACH, Math.sin(a) * radius * REACH, weight]);
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = WORLD.minX + i * CELL,
        z = WORLD.minZ + j * CELL;
      // The town's own edge is a street, and stays put.
      const wild = Math.min(1, Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - 640) / 260));
      const px = x + (patches(x / 640, z / 640) - 0.5) * 1150 * wild,
        pz = z + (patches(x / 640 + 40, z / 640 + 9) - 0.5) * 1150 * wild;
      let r = 0,
        g = 0,
        b = 0,
        total = 0;
      for (const [dx, dz, weight] of around) {
        const color = BIOME_COLORS[biomeAt({ x: px + dx, z: pz + dz })];
        r += ((color >> 16) & 255) * weight;
        g += ((color >> 8) & 255) * weight;
        b += (color & 255) * weight;
        total += weight;
      }
      const k = (j * cols + i) * 3;
      colors[k] = r / total;
      colors[k + 1] = g / total;
      colors[k + 2] = b / total;
    }
  return colors;
}
/** The color of the land at (x, z), 0 to 255 a channel, written into `out`. */
export function landColor(x: number, z: number, out: number[]) {
  grid ??= build();
  const gx = Math.min(cols - 1.001, Math.max(0, (x - WORLD.minX) / CELL)),
    gz = Math.min(rows - 1.001, Math.max(0, (z - WORLD.minZ) / CELL));
  const i = Math.floor(gx),
    j = Math.floor(gz),
    u = gx - i,
    v = gz - j;
  const k = (j * cols + i) * 3,
    below = k + cols * 3;
  for (let c = 0; c < 3; c++)
    out[c] =
      (grid[k + c]! * (1 - u) + grid[k + 3 + c]! * u) * (1 - v) +
      (grid[below + c]! * (1 - u) + grid[below + 3 + c]! * u) * v;
  return out;
}
