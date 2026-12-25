import * as THREE from 'three';
import { clamp } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import { SUBURB } from '../../shared/homes.js';
import { FAIR, fairAway } from '../../shared/fair.js';
import { AIRPORT, SEABED, onAirport } from '../../shared/airport.js';
import { GORGE, TRACKS, distances, trackLine } from '../../shared/race.js';

/**
 * The whole map: Bay City on the west coast, its countryside, and beyond them the
 * Kestrel Peaks to the north, the Ironspine Range to the east and the Red Mesa desert to
 * the south, and to the west the bay with the airport's island. `CORE` is the region as it was first laid out; everything generated there
 * (villages, farms, forest) keeps its place, and the new land is grown around it.
 */
export const WORLD = Object.freeze({ minX: -1904, maxX: 3888, minZ: -3600, maxZ: 3104, step: 16 });
export const CORE = Object.freeze({ minX: -624, maxX: 2416, minZ: -2240, maxZ: 2240 });
export const VILLAGES = [
  { x: 1050, z: -900, name: 'PINE HOLLOW', elevation: 39 },
  { x: 1700, z: 1000, name: 'SUNDUST VILLAGE', elevation: 25 },
];
/**
 * Valleys the mountain roads climb through: the peaks either side are kept low along
 * them, so the road's grade stays drivable. Region builds the roads on these lines.
 */
export const PASSES: readonly (readonly [number, number])[][] = [
  // Kestrel Pass: north off the highland highway, up the valley, round a hairpin into
  // the range and over it to the lookout.
  [
    [1950, -1750],
    [2010, -1990],
    [2120, -2200],
    [2330, -2300],
    [2240, -2440],
    [2370, -2620],
    [2240, -2950],
    [2420, -3260],
  ],
  // Ironspine road: east from the desert highway into the range.
  [
    [2150, 100],
    [2560, 40],
    [2980, -160],
    [3360, 80],
    [3640, -120],
  ],
  // Red Mesa road: south from Sundust's loop into mesa country.
  [
    [2100, 1600],
    [2380, 2020],
    [2700, 2420],
    [2560, 2800],
    [2900, 2960],
  ],
];
/** Where the snow starts on the peaks. */
export const SNOW_LINE = 330;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function hash(ix: number, iz: number) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise in 0..1. */
function noise(x: number, z: number) {
  const ix = Math.floor(x),
    iz = Math.floor(z);
  const fx = x - ix,
    fz = z - iz;
  const u = fx * fx * (3 - 2 * fx),
    v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz),
    b = hash(ix + 1, iz),
    c = hash(ix, iz + 1),
    d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Ridged multifractal: sharp crests, worn valleys, finer detail high on the ridges. */
function ridged(x: number, z: number) {
  let sum = 0,
    amp = 0.5,
    f = 1 / 950,
    weight = 1;
  for (let o = 0; o < 5; o++) {
    let n = 1 - Math.abs(noise(x * f + o * 17.3, z * f - o * 9.1) * 2 - 1);
    n *= n * weight;
    weight = clamp(n * 2, 0, 1);
    sum += n * amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return sum / 0.97;
}
/** Flat-topped buttes with stepped flanks, for the desert. */
function mesas(x: number, z: number) {
  const n = noise(x / 520, z / 520) * 0.7 + noise(x / 190 + 40, z / 190) * 0.3;
  const shape = smooth(0.5, 0.62, n);
  const steps = Math.floor(n * 6) / 6;
  return shape * (0.65 + 0.35 * smooth(0, 1, (n - steps) * 6)) + 0.08 * noise(x / 60, z / 60);
}
/** Distance from a point to the nearest pass line, in meters. */
function passDistance(x: number, z: number) {
  let best = Infinity;
  for (const line of PASSES)
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1],
        [bx, bz] = line[i];
      const dx = bx - ax,
        dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  return best;
}
/** The new land outside the first region: ranges and mesas, zero inside CORE. */
function wilds(x: number, z: number) {
  const north = smooth(2150, 2750, -z),
    east = smooth(2300, 2950, x),
    south = smooth(2150, 2650, z);
  if (!north && !east && !south) return 0;
  // The roads' valleys: the range falls away to a fifth of its height along them.
  const valley = 1 - 0.8 * (1 - smooth(45, 210, passDistance(x, z)));
  let y = 0;
  if (north) y += north * (90 + 240 * ridged(x, z));
  if (east) y += east * (1 - 0.55 * north) * (70 + 250 * ridged(x + 3100, z - 1700));
  if (south) y += south * (1 - east) * (12 + 80 * mesas(x, z));
  return y * valley;
}
/**
 * West of the city: the land runs down into the bay, where a causeway leads out to the
 * airport's island, level from shore to shore.
 */
function bay(x: number, z: number, land: number) {
  const out = CORE.minX - x;
  let y = land + (SEABED - land) * smooth(16, 130, out);
  const { island, causeway, elevation } = AIRPORT;
  if (x > island.maxX - 60) {
    const bank = 1 - smooth(16, 46, Math.abs(z - causeway.z));
    y += (elevation * smooth(0, 72, out) - y) * bank;
  }
  const dx = Math.max(island.minX - x, 0, x - island.maxX),
    dz = Math.max(island.minZ - z, 0, z - island.maxZ);
  return y + (elevation - y) * (1 - smooth(16, 62, Math.hypot(dx, dz)));
}
/** The natural ground, before the mountain roads and the race tracks are graded into it. */
export function ground(x: number, z: number) {
  const outskirts = smooth(625, 1080, Math.max(Math.abs(x), Math.abs(z)));
  const hills = 24 + 22 * Math.sin(x * 0.004 + z * 0.0018) + 15 * Math.sin(z * 0.006);
  const mountains = smooth(700, 1900, -z) * (110 + 65 * Math.sin(x * 0.003));
  let y =
    outskirts * Math.max(2, hills + mountains + 8 * Math.sin(x * 0.011) * Math.cos(z * 0.009));
  y += outskirts * wilds(x, z);
  // The highest peaks are rounded off below what the network carries for a car (500 m).
  if (y > 400) y = 400 + (y - 400) * 0.35;
  for (const village of VILLAGES) {
    const blend = 1 - smooth(120, 270, Math.hypot(x - village.x, z - village.z));
    y += (village.elevation - y) * blend;
  }
  // Solstice Heights, the player neighborhood, sits on level ground.
  const level = 1 - smooth(SUBURB.radius, SUBURB.blend, Math.hypot(x - SUBURB.x, z - SUBURB.z));
  y += (SUBURB.elevation - y) * level;
  // So does the fair; its field runs back into the hills over the next 60 m, and to the
  // city's streets on the north side over 24.
  const outside = Math.max(0, fairAway({ x, z }) - 8),
    run = z < FAIR.z + FAIR.north ? 24 : 60;
  if (outside < run) y += (FAIR.elevation - y) * (1 - smooth(0, run, outside));
  return x < CORE.minX ? bay(x, z, y) : y;
}
/** A road's center line, every 5 m along a smooth curve through its points. */
export function roadSamples(route: readonly (readonly number[])[]) {
  const curve = new THREE.CatmullRomCurve3(
    route.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );
  return curve.getSpacedPoints(Math.ceil(curve.getLength() / 5)).map((p) => ({ x: p.x, z: p.z }));
}

/**
 * The mountain roads are graded like real ones: a bed that rises and falls no steeper than
 * one in eight, cut into the slopes and built up on embankments where the land is steeper.
 * The ground takes the bed's height under the road and falls back to its own either side.
 */
const BED = { flat: 10, reach: 42, grade: 0.12, smoothing: 24, cell: 64, ends: 60 };
let beds: { x: number; z: number; y: number; s: number }[][] = [];
let bedCells: Map<number, number[]> | null = null;
const bedKey = (cx: number, cz: number) => (cx + 1024) * 2048 + (cz + 1024);
/**
 * The race tracks are graded to the heights planned for them (shared/race.ts), so one can
 * run through a hill or along a ridge; the bumps between are evened out.
 */
function trackBeds() {
  return TRACKS.map((track) => {
    const points = trackLine(track),
      s = distances(points);
    const planned = track.points.map(([x, z, y]) => {
      let best = 0;
      points.forEach((p, i) => {
        const q = points[best]!;
        if (Math.hypot(p.x - x, p.z - z) < Math.hypot(q.x - x, q.z - z)) best = i;
      });
      return { s: s[best]!, y };
    });
    const first = points[0]!,
      last = points[points.length - 1]!;
    planned.unshift({ s: 0, y: ground(first.x, first.z) });
    planned.push({ s: s[s.length - 1]!, y: ground(last.x, last.z) });
    const raw = s.map((at) => {
      const k = Math.max(
        1,
        planned.findIndex((q) => q.s >= at),
      );
      const a = planned[k - 1]!,
        b = planned[k]!;
      return a.y + ((b.y - a.y) * (at - a.s)) / (b.s - a.s || 1);
    });
    return points.map((p, i) => {
      const k = Math.min(6, i, points.length - 1 - i);
      let sum = 0;
      for (let j = i - k; j <= i + k; j++) sum += raw[j]!;
      return { x: p.x, z: p.z, y: sum / (2 * k + 1), s: s[i]! };
    });
  });
}
function gradeBeds() {
  beds = PASSES.map((line) => {
    const points = roadSamples(line);
    const natural = points.map((p) => ground(p.x, p.z));
    const n = points.length;
    // Even out the bumps, then hold every stretch to the grade: where the land climbs
    // faster the road lags below it (a cutting), where it drops faster, above (a bank).
    const y = natural.map((_, i) => {
      const k = Math.min(BED.smoothing, i, n - 1 - i);
      let sum = 0;
      for (let j = i - k; j <= i + k; j++) sum += natural[j];
      return sum / (2 * k + 1);
    });
    const run = (i: number) =>
      Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z) * BED.grade;
    for (let i = 1; i < n; i++) y[i] = clamp(y[i], y[i - 1] - run(i), y[i - 1] + run(i));
    let s = 0;
    return points.map((p, i) => {
      if (i) s += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
      return { x: p.x, z: p.z, y: y[i], s };
    });
  });
  beds.push(...trackBeds());
  const cells = new Map<number, number[]>();
  beds.forEach((points, road) => {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const x0 = Math.floor((Math.min(a.x, b.x) - BED.reach) / BED.cell),
        x1 = Math.floor((Math.max(a.x, b.x) + BED.reach) / BED.cell);
      const z0 = Math.floor((Math.min(a.z, b.z) - BED.reach) / BED.cell),
        z1 = Math.floor((Math.max(a.z, b.z) + BED.reach) / BED.cell);
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const key = bedKey(cx, cz);
          let list = cells.get(key);
          if (!list) cells.set(key, (list = []));
          list.push(road * 65536 + i);
        }
    }
  });
  bedCells = cells;
  return cells;
}
/** The gorge under the broken bridge, worn down through whatever ground is there. */
function carve(x: number, z: number, y: number) {
  const { line, flat, reach } = GORGE;
  let nearest = reach,
    floor = y;
  for (let i = 1; i < line.length; i++) {
    const [ax, az, ay] = line[i - 1]!,
      [bx, bz, by] = line[i]!;
    const dx = bx - ax,
      dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < nearest) [nearest, floor] = [d, ay + (by - ay) * t];
  }
  return y > floor ? floor + (y - floor) * smooth(flat, reach, nearest) : y;
}
function sample(x: number, z: number) {
  return carve(x, z, graded(x, z));
}
function graded(x: number, z: number) {
  const y = ground(x, z);
  const segments = (bedCells ?? gradeBeds()).get(
    bedKey(Math.floor(x / BED.cell), Math.floor(z / BED.cell)),
  );
  if (!segments) return y;
  let nearest = BED.reach,
    bed = y,
    ends = 0,
    flat = BED.flat;
  for (const segment of segments) {
    const points = beds[Math.floor(segment / 65536)],
      i = segment % 65536;
    const a = points[i - 1],
      b = points[i];
    const dx = b.x - a.x,
      dz = b.z - a.z;
    const along = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz),
      t = clamp(along, 0, 1);
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < nearest) {
      nearest = d;
      bed = a.y + (b.y - a.y) * t;
      // How far along from either end: where a road joins the others, the ground is left
      // as it is, for them as much as for it.
      const s = a.s + (b.s - a.s) * t;
      const beyond = (i === 1 && along < 0) || (i === points.length - 1 && along > 1);
      ends = beyond ? 0 : Math.min(s, points[points.length - 1].s - s);
      // Race tracks are level further out, so the ground is flat to the edges of the cave.
      flat = segment >= PASSES.length * 65536 ? 17 : BED.flat;
    }
  }
  const weight = (1 - smooth(flat, BED.reach, nearest)) * smooth(0, BED.ends, ends);
  return y + (bed - y) * weight;
}
/** The height at each corner of the mesh's grid, worked out the first time it is asked. */
const COLUMNS = (WORLD.maxX - WORLD.minX) / WORLD.step + 1;
const corners = new Float64Array(COLUMNS * ((WORLD.maxZ - WORLD.minZ) / WORLD.step + 1)).fill(NaN);
function corner(ix: number, iz: number) {
  const i = iz * COLUMNS + ix;
  let y = corners[i];
  if (Number.isNaN(y))
    y = corners[i] = sample(WORLD.minX + ix * WORLD.step, WORLD.minZ + iz * WORLD.step);
  return y;
}
/** Same triangle interpolation as the rendered mesh, including diagonal edges. */
export function terrainHeight(x: number, z: number): number {
  x = clamp(x, WORLD.minX, WORLD.maxX - 0.001);
  z = clamp(z, WORLD.minZ, WORLD.maxZ - 0.001);
  const ix = Math.floor((x - WORLD.minX) / WORLD.step),
    iz = Math.floor((z - WORLD.minZ) / WORLD.step);
  const u = (x - (ix * WORLD.step + WORLD.minX)) / WORLD.step,
    v = (z - (iz * WORLD.step + WORLD.minZ)) / WORLD.step;
  const a = corner(ix, iz),
    b = corner(ix + 1, iz);
  const c = corner(ix, iz + 1),
    d = corner(ix + 1, iz + 1);
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
export type Biome =
  'coast' | 'city' | 'countryside' | 'forest' | 'desert' | 'highlands' | 'mountains';
export function biomeAt({ x, z }: Position2D): Biome {
  if (Math.abs(x) < 625 && Math.abs(z) < 625) return 'city';
  if (x < CORE.minX) return onAirport(x, z) ? 'city' : 'coast';
  // Beyond the first region: the ranges, and the desert and downs to the south.
  if (z < CORE.minZ - 60 || x > CORE.maxX + 140) return 'mountains';
  if (z > CORE.maxZ) return x > 600 ? 'desert' : 'countryside';
  if (z < -1450) return 'highlands';
  if (x > 1250 && z > 200) return 'desert';
  if (z < -650 || (x > 1300 && z < 200)) return 'forest';
  return 'countryside';
}
export const BIOME_COLORS: Record<Biome, number> = {
  coast: 0xc8b790,
  city: 0x597b65,
  countryside: 0x7e965b,
  forest: 0x3f6b50,
  desert: 0xc4a575,
  highlands: 0x8c9290,
  mountains: 0x7f8384,
};
/** The named wilds beyond the first region, for the district label and the map. */
export function wildsName({ x, z }: Position2D) {
  if (x < CORE.minX) return onAirport(x, z, 20) ? AIRPORT.name : 'SOLSTICE BAY';
  if (z < CORE.minZ - 60) return 'KESTREL PEAKS';
  if (x > CORE.maxX + 140) return 'IRONSPINE RANGE';
  if (z > CORE.maxZ) return x > 600 ? 'RED MESA' : 'SOUTHERN DOWNS';
  return null;
}
