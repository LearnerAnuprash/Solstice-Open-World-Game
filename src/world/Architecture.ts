import * as THREE from 'three';
import type { City } from './City.js';
import type { Rect } from './Interiors.js';
import { FACADE_STYLES, type FacadeName } from './FacadeTextures.js';
import { addLadder } from './Ladders.js';
import { terrainHeight } from './Terrain.js';

/**
 * Street architecture. Each archetype has its own massing and details instead of a single
 * box: glass towers step back and carry crowns, brick walk-ups have cornices, fire escapes
 * and water tanks, Ocean Drive's stucco blocks have rounded corners and eyebrow ledges,
 * Eastside warehouses have loading doors.
 *
 * The street storey is closed: a stone base, and a lobby door under a canopy facing the
 * nearest street. Every roof can be reached and walked on: fire escapes up the walk-ups,
 * caged ladders up the low blocks and warehouses, and a stairwell to the roof of the
 * offices and towers.
 *
 * `rng` is the city blocks' own sequence (see City.createBlocks).
 */
export type Archetype = 'glassTower' | 'roundTower' | 'office' | 'walkup' | 'deco' | 'warehouse';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const FAN = new THREE.CylinderGeometry(0.5, 0.5, 0.06, 14);
/** Triangular prism along z with its ridge up, for roof lights and pediments. */
export const PRISM = new THREE.CylinderGeometry(1, 1, 1, 3, 1).rotateX(-Math.PI / 2);
const snap = (value: number, step: number) => Math.max(step * 2, Math.round(value / step) * step);

export function storefrontHeight(style: FacadeName) {
  return FACADE_STYLES[style].floor + 1.2;
}

/** Which street a lot's shops face (in z), and which side of it the alley is (in x). */
function orient(x: number, z: number) {
  const block = (v: number) => Math.round((v + 490) / 140) * 140 - 490;
  return {
    face: (z >= block(z) ? 1 : -1) as 1 | -1,
    alley: (x >= block(x) ? -1 : 1) as 1 | -1,
  };
}

/** List a building for the map and for sight lines; hollow ones list their parts as solids. */
function register(
  city: City,
  x: number,
  z: number,
  w: number,
  d: number,
  height: number,
  roof: number,
  hollow = true,
) {
  city.buildings.push({ x, z, width: w, depth: d, height, kind: 'tower', hollow, roof });
}

/** In the way of walkers between two heights, and of bullets and cameras. */
function block(
  city: City,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  minY: number,
  maxY: number,
  solid = true,
) {
  city.colliders.push({ minX, maxX, minZ, maxZ, minY, maxY });
  if (solid) city.solids.push({ minX, maxX, minY, maxY, minZ, maxZ });
}

/** A box of building from y0 to y1, solid up to `top` (its roof deck). */
function mass(
  city: City,
  x: number,
  z: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  material: THREE.Material,
  top = y1,
) {
  city.box(x, (y0 + y1) / 2, z, w, y1 - y0, d, material);
  block(city, x - w / 2, x + w / 2, z - d / 2, z + d / 2, y0, top);
}

const overlaps = (r: Rect, x: number, z: number, hw: number, hd: number) =>
  r.minX < x + hw && r.maxX > x - hw && r.minZ < z + hd && r.maxZ > z - hd;

/**
 * Flat roof with a parapet and a scatter of mechanical equipment, all of it walkable or in
 * the way. With `access`, the housing on it is a stair head with a door; its doorstep is
 * returned. Equipment that would block a ladder's landing (`keep`) is left off.
 */
function roof(
  city: City,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  rng: () => number,
  tank = false,
  keep: Rect[] = [],
  access = false,
) {
  const m = city.materials;
  const deck = h + 0.1;
  city.box(x, h + 0.05, z, w - 0.2, 0.1, d - 0.2, m.roofing);
  city.surfaces.add({
    minX: x - w / 2 + 0.3,
    maxX: x + w / 2 - 0.3,
    minZ: z - d / 2 + 0.3,
    maxZ: z + d / 2 - 0.3,
    y: deck,
  });
  for (const side of [-1, 1]) {
    const ex = x + (side * (w - 0.3)) / 2,
      ez = z + (side * (d - 0.3)) / 2;
    city.box(ex, h + 0.55, z, 0.3, 1.1, d, m.trim);
    city.box(x, h + 0.55, ez, w, 1.1, 0.3, m.trim);
    block(city, ex - 0.15, ex + 0.15, z - d / 2, z + d / 2, h, h + 1.1);
    block(city, x - w / 2, x + w / 2, ez - 0.15, ez + 0.15, h, h + 1.1);
  }
  const hut = { x: x + w * 0.22, z: z - d * 0.2 };
  const clear = [...keep];
  if (access)
    clear.push({ minX: hut.x - 3.2, maxX: hut.x + 3.2, minZ: hut.z - 2.8, maxZ: hut.z + 4.2 });
  const units = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < units; i++) {
    const ux = x + (rng() - 0.5) * (w - 6),
      uz = z + (rng() - 0.5) * (d - 6);
    if (clear.some((r) => overlaps(r, ux, uz, 1.1, 0.7))) continue;
    city.box(ux, h + 0.65, uz, 2.2, 1.3, 1.4, m.metal);
    city.batch.add(FAN, m.dark, ux - 0.45, h + 1.33, uz);
    city.batch.add(FAN, m.dark, ux + 0.55, h + 1.33, uz);
    block(city, ux - 1.1, ux + 1.1, uz - 0.7, uz + 0.7, h, h + 1.3);
    city.surfaces.add({
      minX: ux - 1.1,
      maxX: ux + 1.1,
      minZ: uz - 0.7,
      maxZ: uz + 0.7,
      y: h + 1.3,
    });
  }
  let door: { x: number; y: number; z: number; angle: number } | null = null;
  if (rng() > 0.5 || access) {
    city.box(hut.x, h + 1.5, hut.z, 4, 3, 3.5, m.trim);
    block(city, hut.x - 2, hut.x + 2, hut.z - 1.75, hut.z + 1.75, h, h + 3);
    if (access) {
      city.box(hut.x, deck + 1.05, hut.z + 1.77, 1.05, 2.1, 0.06, m.dark);
      city.box(
        hut.x,
        deck + 2.35,
        hut.z + 1.79,
        1.3,
        0.28,
        0.04,
        city.sharedSign('ROOF', '#ffd98a'),
      );
      door = { x: hut.x, y: deck, z: hut.z + 2.6, angle: Math.PI };
    }
  }
  if (tank) {
    const tx = x - w * 0.22,
      tz = z + d * 0.18,
      r = 1.5 + rng() * 0.4;
    city.waterTank(tx, h, tz, r);
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const lx = tx + dx * r * 0.6,
        lz = tz + dz * r * 0.6;
      block(city, lx - 0.08, lx + 0.08, lz - 0.08, lz + 0.08, h, h + 2.3, false);
    }
    block(city, tx - r, tx + r, tz - r, tz + r, h + 2.2, h + 6.4);
  }
  return door;
}

/**
 * The street storey, closed: the facade carried down to a dressed stone base, and a lobby
 * door with a canopy and a lamp in the middle of the street face.
 */
function streetStorey(
  city: City,
  x: number,
  z: number,
  w: number,
  d: number,
  style: FacadeName,
  face: 1 | -1,
) {
  const m = city.materials;
  mass(city, x, z, w, d, 0, storefrontHeight(style), city.facades[style]);
  city.box(x, 0.6, z, w + 0.3, 1.2, d + 0.3, m.stone);
  const front = z + (face * d) / 2;
  city.box(x, 1.5, front + face * 0.12, 2.7, 3, 0.24, m.trim);
  city.box(x, 1.4, front + face * 0.2, 2.1, 2.7, 0.12, m.dark);
  city.box(x, 1.75, front + face * 0.27, 1.5, 1.5, 0.02, m.glass);
  city.box(x, 3.3, front + face * 0.95, 3.6, 0.16, 1.9, m.metal);
  city.box(x, 3.19, front + face * 0.95, 0.45, 0.06, 0.45, m.lamp);
}

/** Cornice and belt course in a lighter trim. */
function cornice(city: City, x: number, z: number, w: number, d: number, y: number) {
  const m = city.materials;
  city.box(x, y - 0.35, z, w + 0.9, 0.7, d + 0.9, m.trim);
  city.box(x, y - 0.95, z, w + 0.4, 0.25, d + 0.4, m.trim);
}

/**
 * A door to the stairs in the side of the street storey (on the alley face, at `z`), and
 * the way up from it to the roof's stair head.
 */
function stairs(
  city: City,
  wallX: number,
  alley: 1 | -1,
  z: number,
  top: { x: number; y: number; z: number; angle: number },
) {
  const m = city.materials;
  const ground = terrainHeight(wallX, z);
  city.box(wallX + alley * 0.04, ground + 1.12, z, 0.06, 2.2, 1.1, m.dark);
  city.box(
    wallX + alley * 0.06,
    ground + 2.5,
    z,
    0.04,
    0.3,
    1.2,
    city.sharedSign('ROOF', '#ffd98a'),
  );
  city.box(wallX + alley * 0.5, ground + 0.05, z, 1, 0.1, 1.6, m.stone);
  city.lifts.push({
    bottom: { x: wallX + alley * 0.9, y: ground, z, angle: -alley * (Math.PI / 2) },
    top,
    name: 'roof stairs',
  });
}

/** A caged ladder up the alley face (at x = wallX) to the roof, at `z`. */
function serviceLadder(
  city: City,
  wallX: number,
  alley: 1 | -1,
  z: number,
  standoff: number,
  parapet: number,
  deck: number,
) {
  addLadder(city, {
    x: wallX + alley * standoff,
    z,
    nx: alley,
    nz: 0,
    bottom: terrainHeight(wallX, z),
    top: parapet,
    standoff,
    over: standoff + 1,
    caged: true,
    exit: { x: wallX - alley * 1.3, y: deck, z },
    name: 'service ladder',
  });
}

/**
 * A steel fire escape on the alley face (at x = wallX): a landing at every upper floor with
 * the walkway against the wall and the stairs in the outer half, all running the same way,
 * a drop ladder from the lowest landing to the street, and a roof ladder from the top one
 * with a gooseneck over the parapet.
 */
function fireEscape(
  city: City,
  wallX: number,
  alley: 1 | -1,
  zc: number,
  length: number,
  dir: 1 | -1,
  levels: number[],
  parapet: number,
  deck: number,
) {
  const m = city.materials;
  const DEPTH = 2.1,
    INNER = 1;
  const L = length,
    zA = zc - (dir * L) / 2;
  const top = levels[levels.length - 1];
  const at = (t: number, u: number) => ({ x: wallX + alley * u, z: zA + dir * t });
  const rect = (t0: number, t1: number, u0: number, u1: number): Rect => {
    const a = at(t0, u0),
      b = at(t1, u1);
    return {
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z),
      maxZ: Math.max(a.z, b.z),
    };
  };
  const bar = (r: Rect, y0: number, y1: number, material: THREE.Material = m.dark) =>
    city.ironwork.add(
      BOX,
      material,
      (r.minX + r.maxX) / 2,
      (y0 + y1) / 2,
      (r.minZ + r.maxZ) / 2,
      r.maxX - r.minX,
      y1 - y0,
      r.maxZ - r.minZ,
    );
  const plate = (r: Rect, y: number) => {
    bar(r, y - 0.06, y, m.grate);
    city.surfaces.add({ ...r, y });
  };
  const wall = (r: Rect, y0: number, y1: number) =>
    city.colliders.push({ ...r, minY: y0, maxY: y1 });
  // A railing along a run at one level: top rail, mid rail.
  const rail = (t0: number, t1: number, u0: number, u1: number, y: number) => {
    bar(rect(t0, t1, u0, u1), y + 0.97, y + 1.02);
    bar(rect(t0, t1, u0, u1), y + 0.5, y + 0.53);
  };
  const thin = 0.025;
  levels.forEach((y, k) => {
    // The walkway, a pad at each end, and a rail round the opening the stairs rise through
    // (on the lowest landing, the opening under the first flight).
    plate(rect(0, L, 0, INNER), y);
    plate(rect(0, 1, INNER, DEPTH), y);
    plate(rect(L - 1, L, INNER, DEPTH), y);
    rail(1, L - 1, INNER - thin, INNER + thin, y);
    wall(rect(1, L - 1, INNER - 0.03, INNER + 0.03), y, y + 1);
    for (const t of [1, L - 1])
      bar(rect(t - thin, t + thin, INNER - thin, INNER + thin), y, y + 1.02);
    // The outer edge and the two ends, with a gap at the bottom for the drop ladder.
    rail(0, k === 0 ? L - 1.15 : L, DEPTH - thin, DEPTH + thin, y);
    for (const t of [0, L]) rail(t - thin, t + thin, 0, DEPTH, y);
    // The beams carrying the landing back to the wall.
    for (const t of [0.05, L - 0.05]) bar(rect(t - 0.04, t + 0.04, 0, DEPTH), y - 0.2, y - 0.06);
  });
  for (const t of [0, L])
    for (const u of [DEPTH])
      bar(rect(t - 0.03, t + 0.03, u - 0.03, u + 0.03), levels[0] - 0.2, top + 1.02);
  wall(rect(0, L, DEPTH - 0.03, DEPTH + 0.03), levels[0] + 1.75, top + 1);
  wall(rect(0, L - 1.15, DEPTH - 0.03, DEPTH + 0.03), levels[0], levels[0] + 1);
  for (const t of [0, L]) wall(rect(t - 0.03, t + 0.03, 0, DEPTH), levels[0], top + 1);
  // The stairs: each one from the near end of a landing up to the far end of the next.
  const run = L - 2;
  for (let k = 0; k < levels.length - 1; k++) {
    const y0 = levels[k],
      rise = levels[k + 1] - y0;
    const slope = Math.atan2(rise, run),
      hyp = Math.hypot(rise, run);
    const steps = Math.max(4, Math.round(rise / 0.19));
    for (let s = 0; s < steps; s++) {
      const t = 1 + ((s + 0.5) * run) / steps;
      bar(
        rect(t - (run / steps) * 0.42, t + (run / steps) * 0.42, INNER + 0.05, DEPTH - 0.05),
        y0 + ((s + 1) * rise) / steps - 0.04,
        y0 + ((s + 1) * rise) / steps,
        m.grate,
      );
    }
    for (const [u, lift, size] of [
      [INNER + 0.03, 0, 0.22],
      [DEPTH - 0.03, 0, 0.22],
      [DEPTH - 0.03, 0.95, 0.04],
      [INNER + 0.03, 0.95, 0.04],
    ]) {
      const piece = BOX.clone()
        .scale(0.05, size, hyp)
        .rotateX(-dir * slope);
      const mid = at(L / 2, u);
      city.ironwork.add(piece, m.dark, mid.x, y0 + rise / 2 + lift, mid.z);
      piece.dispose();
    }
    const low = rect(1, L - 1, INNER, DEPTH);
    city.surfaces.add({
      ...low,
      y: dir > 0 ? y0 : y0 + rise,
      rise: dir > 0 ? rise : -rise,
      axis: 'z',
    });
  }
  // The drop ladder from the lowest landing to the pavement.
  // The way up, for whoever follows it: in off the drop ladder, along the walkway, up each
  // flight, and to the foot of the roof ladder.
  const mid = (INNER + DEPTH) / 2;
  const route: { x: number; y: number; z: number }[] = [];
  const go = (t: number, u: number, y: number) => route.push({ ...at(t, u), y });
  levels.forEach((y, k) => {
    go(L - 0.5, 0.5, y);
    if (k === levels.length - 1) go(L / 2, 0.55, y);
    else {
      go(0.5, 0.5, y);
      go(0.5, mid, y);
      go(L - 0.5, mid, levels[k + 1]);
    }
  });
  const foot = at(L - 0.55, DEPTH + 0.06);
  addLadder(city, {
    route,
    x: foot.x,
    z: foot.z,
    nx: alley,
    nz: 0,
    bottom: terrainHeight(foot.x, foot.z),
    top: levels[0],
    standoff: 0,
    exit: { ...at(L - 0.55, DEPTH - 0.75), y: levels[0] },
    name: 'fire escape ladder',
  });
  // The roof ladder from the top landing, over the parapet.
  const head = at(L / 2, 0.5);
  addLadder(city, {
    x: head.x,
    z: head.z,
    nx: alley,
    nz: 0,
    bottom: top,
    top: parapet,
    standoff: 0.5,
    over: 1.1,
    exit: { ...at(L / 2, -1.3), y: deck },
    name: 'roof ladder',
  });
  return rect(L / 2 - 1.5, L / 2 + 1.5, -3, 0);
}

/**
 * A tower's plant room: clad in ribbed sheet, with louvres, a coping and the cooling fans on
 * top. Everything on its walls is flat to them, so the deck round it stays clear.
 */
function plantRoom(city: City, x: number, z: number, w: number, d: number, y0: number, y1: number) {
  const m = city.materials;
  city.box(x, (y0 + y1) / 2, z, w, y1 - y0, d, m.sheet);
  city.box(x, y0 + 0.2, z, w + 0.1, 0.4, d + 0.1, m.metal);
  city.box(x, y1, z, w + 0.24, 0.22, d + 0.24, m.metal);
  city.box(x, y1 + 0.115, z, w - 0.1, 0.03, d - 0.1, m.roofing);
  const middle = (y0 + y1) / 2 + 0.35;
  for (const side of [-1, 1])
    for (const along of [-0.3, 0.3]) {
      // Louvres: a dark opening behind slats.
      const lx = x + along * w,
        lz = z + along * d,
        fz = z + side * (d / 2 + 0.03),
        fx = x + side * (w / 2 + 0.03);
      city.box(lx, middle, fz, 2.6, 1.7, 0.06, m.dark);
      city.box(fx, middle, lz, 0.06, 1.7, 2.6, m.dark);
      for (let k = 0; k < 6; k++) {
        const y = middle - 0.7 + k * 0.28;
        city.box(lx, y, fz + side * 0.05, 2.6, 0.07, 0.08, m.chrome);
        city.box(fx + side * 0.05, y, lz, 0.08, 0.07, 2.6, m.chrome);
      }
    }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      city.box(x + (sx * w) / 2, (y0 + y1) / 2, z + (sz * d) / 2, 0.16, y1 - y0, 0.16, m.metal);
  // Cooling fans in a row, a duct between them and a vent pipe at the end.
  const fans = Math.max(2, Math.floor(w / 4));
  for (let i = 0; i < fans; i++) {
    const fx = x + ((i + 0.5) / fans - 0.5) * w;
    const fz = z - d * 0.2;
    city.box(fx, y1 + 0.75, fz, 2.4, 1.2, 2.4, m.sheet);
    city.batch.add(FAN, m.dark, fx, y1 + 1.4, fz, 2, 2, 2);
  }
  city.box(x, y1 + 0.45, z + d * 0.18, w * 0.8, 0.6, 0.8, m.chrome);
  city.box(x - w * 0.36, y1 + 0.9, z + d * 0.34, 0.24, 1.6, 0.24, m.metal);
}

export function buildArchetype(
  city: City,
  type: Archetype,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  rng: () => number,
) {
  const m = city.materials;
  const { face, alley } = orient(x, z);
  if (type === 'glassTower' || type === 'roundTower') {
    const podium = 7 + Math.floor(rng() * 2) * 3.8;
    const style: FacadeName = rng() > 0.5 ? 'concrete' : 'tiles';
    const w = snap(width, FACADE_STYLES[style].bay),
      d = snap(depth, FACADE_STYLES[style].bay);
    const sh = storefrontHeight(style);
    const wallX = x + (alley * w) / 2;
    streetStorey(city, x, z, w, d, style, face);
    const podiumTop = podium + 0.4;
    mass(city, x, z, w, d, sh, podium, city.facades[style], podiumTop);
    city.box(x, podium + 0.2, z, w + 0.6, 0.4, d + 0.6, m.trim);
    city.surfaces.add({
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      y: podiumTop,
    });
    // A railing round the podium roof, open where the ladder comes up.
    const ladderZ = z - face * (d / 2 - 2.5);
    for (const side of [-1, 1]) {
      const ex = x + (side * (w - 0.1)) / 2,
        ez = z + (side * (d - 0.1)) / 2;
      city.box(x, podiumTop + 1, ez, w, 0.06, 0.06, m.chrome);
      block(city, x - w / 2, x + w / 2, ez - 0.05, ez + 0.05, podiumTop, podiumTop + 1, false);
      const gap = side === alley ? [ladderZ - 0.6, ladderZ + 0.6] : null;
      const runs = gap
        ? [
            [z - d / 2, Math.min(gap[0], gap[1])],
            [Math.max(gap[0], gap[1]), z + d / 2],
          ]
        : [[z - d / 2, z + d / 2]];
      for (const [a, b] of runs) {
        city.box(ex, podiumTop + 1, (a + b) / 2, 0.06, 0.06, b - a, m.chrome);
        block(city, ex - 0.05, ex + 0.05, a, b, podiumTop, podiumTop + 1, false);
      }
      for (let p = -w / 2; p <= w / 2 + 0.01; p += 2.4) {
        city.box(x + p, podiumTop + 0.5, ez, 0.05, 1, 0.05, m.chrome);
      }
      for (let p = -d / 2; p <= d / 2 + 0.01; p += 2.4)
        if (!gap || Math.abs(z + p - ladderZ) > 0.7)
          city.box(ex, podiumTop + 0.5, z + p, 0.05, 1, 0.05, m.chrome);
    }
    serviceLadder(city, wallX, alley, ladderZ, 0.45, podiumTop + 1, podiumTop);
    register(city, x, z, w, d, podium, podiumTop);
    const glass = city.curtainWalls[Math.floor(rng() * city.curtainWalls.length)];
    if (type === 'roundTower') {
      const radius = Math.min(w, d) / 2 - 2.5;
      const geometry = new THREE.CylinderGeometry(radius, radius, height - podium, 32, 1, false);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(
          i,
          (uv.getX(i) * Math.PI * 2 * radius) / 12.8,
          (uv.getY(i) * (height - podium)) / 15.2,
        );
      geometry.userData.keepUV = true;
      city.batch.add(geometry, glass, x, podium + (height - podium) / 2, z);
      geometry.dispose();
      const deck = height + 1.2,
        edge = radius + 0.4;
      city.batch.add(new THREE.CylinderGeometry(edge, edge, 1.2, 32), m.trim, x, height + 0.6, z);
      const crown = rng() > 0.5 ? m.cyan : m.pink;
      city.batch.add(
        new THREE.CylinderGeometry(radius * 0.6, radius * 0.7, 4, 24),
        crown,
        x,
        height + 3.2,
        z,
      );
      // The round body, and its deck, as rectangles that fill the circle.
      for (const [a, b] of [
        [1, 0.41],
        [0.41, 1],
        [0.71, 0.71],
      ]) {
        block(
          city,
          x - radius * a,
          x + radius * a,
          z - radius * b,
          z + radius * b,
          podiumTop,
          deck,
        );
        city.surfaces.add({
          minX: x - edge * a * 0.97,
          maxX: x + edge * a * 0.97,
          minZ: z - edge * b * 0.97,
          maxZ: z + edge * b * 0.97,
          y: deck,
        });
      }
      const core = radius * 0.6;
      block(city, x - core, x + core, z - core, z + core, deck, deck + 4);
      // A glass balustrade round the deck, with a chrome rail.
      const balustrade = new THREE.CylinderGeometry(edge - 0.05, edge - 0.05, 1, 40, 1, true);
      city.batch.add(balustrade, m.glass, x, deck + 0.5, z);
      balustrade.dispose();
      const ring = new THREE.TorusGeometry(edge - 0.05, 0.035, 6, 48).rotateX(Math.PI / 2);
      city.batch.add(ring, m.chrome, x, deck + 1, z);
      ring.dispose();
      const posts = Math.ceil((Math.PI * 2 * edge) / 1.3);
      for (let i = 0; i < posts; i++) {
        const angle = (i / posts) * Math.PI * 2;
        const px = x + Math.cos(angle) * (edge - 0.05),
          pz = z + Math.sin(angle) * (edge - 0.05);
        block(city, px - 0.45, px + 0.45, pz - 0.45, pz + 0.45, deck, deck + 1, false);
      }
      // The stair door in the crown.
      city.box(x, deck + 1.05, z + core * 1.08, 1.1, 2.1, 0.08, m.dark);
      stairs(city, wallX, alley, z - face * (d / 2 - 6), {
        x,
        y: deck,
        z: z + core + 1.2,
        angle: Math.PI,
      });
      register(city, x, z, radius * 2, radius * 2, height + 5, deck);
      return;
    }
    const tw = w - 4 - Math.floor(rng() * 2) * 2,
      td = d - 4 - Math.floor(rng() * 2) * 2;
    const setback = height > 70 && rng() > 0.35 ? height * (0.6 + rng() * 0.15) : height;
    let topW = tw,
      topD = td;
    const deck = height + 0.8;
    city.box(x, podium + (setback - podium) / 2, z, tw, setback - podium, td, glass);
    block(
      city,
      x - tw / 2,
      x + tw / 2,
      z - td / 2,
      z + td / 2,
      podiumTop,
      setback < height ? setback + 0.4 : deck,
    );
    if (setback < height) {
      topW = tw - 6;
      topD = td - 6;
      city.box(x, setback + 0.2, z, tw + 0.3, 0.4, td + 0.3, m.trim);
      city.box(x, setback + (height - setback) / 2, z, topW, height - setback, topD, glass);
      block(city, x - topW / 2, x + topW / 2, z - topD / 2, z + topD / 2, setback + 0.4, deck);
      city.surfaces.add({
        minX: x - tw / 2,
        maxX: x + tw / 2,
        minZ: z - td / 2,
        maxZ: z + td / 2,
        y: setback + 0.4,
      });
    }
    // Crown: lit band, mechanical penthouse and mast, on a deck with a rail round it.
    const crownW = topW + 0.5,
      crownD = topD + 0.5;
    city.box(x, height + 0.4, z, crownW, 0.8, crownD, m.trim);
    city.surfaces.add({
      minX: x - crownW / 2,
      maxX: x + crownW / 2,
      minZ: z - crownD / 2,
      maxZ: z + crownD / 2,
      y: deck,
    });
    // Felt inside the coping, and a plinth whose edge is lit but whose top is walked on.
    city.box(x, deck + 0.01, z, crownW - 0.7, 0.03, crownD - 0.7, m.roofing);
    city.box(x, height + 0.975, z, topW * 0.7, 0.3, topD * 0.7, rng() > 0.5 ? m.pink : m.cyan);
    city.box(x, height + 1.15, z, topW * 0.7 + 0.16, 0.05, topD * 0.7 + 0.16, m.metal);
    city.box(x, height + 1.165, z, topW * 0.7 - 0.2, 0.05, topD * 0.7 - 0.2, m.roofing);
    city.surfaces.add({
      minX: x - topW * 0.35,
      maxX: x + topW * 0.35,
      minZ: z - topD * 0.35,
      maxZ: z + topD * 0.35,
      y: height + 1.175,
    });
    plantRoom(city, x, z, topW * 0.5, topD * 0.5, height + 1, height + 5);
    block(
      city,
      x - topW * 0.25,
      x + topW * 0.25,
      z - topD * 0.25,
      z + topD * 0.25,
      deck,
      height + 5,
    );
    city.box(x + 2, height + 9, z, 0.2, 10, 0.2, m.metal);
    for (const side of [-1, 1]) {
      const ex = x + (side * (crownW - 0.1)) / 2,
        ez = z + (side * (crownD - 0.1)) / 2;
      city.box(ex, deck + 1, z, 0.06, 0.06, crownD, m.chrome);
      city.box(x, deck + 1, ez, crownW, 0.06, 0.06, m.chrome);
      city.batch.add(BOX, m.glass, ex, deck + 0.5, z, 0.04, 1, crownD);
      city.batch.add(BOX, m.glass, x, deck + 0.5, ez, crownW, 1, 0.04);
      block(city, ex - 0.05, ex + 0.05, z - crownD / 2, z + crownD / 2, deck, deck + 1, false);
      block(city, x - crownW / 2, x + crownW / 2, ez - 0.05, ez + 0.05, deck, deck + 1, false);
    }
    city.box(x, deck + 1.05, z + topD * 0.25 + 0.03, 1.1, 2.1, 0.06, m.dark);
    stairs(city, wallX, alley, z - face * (d / 2 - 6), {
      x,
      y: height + 1.175,
      z: z + topD * 0.25 + 1,
      angle: Math.PI,
    });
    register(city, x, z, tw, td, height + 5, deck);
    return;
  }
  if (type === 'office') {
    const style: FacadeName = rng() > 0.5 ? 'concrete' : 'tiles';
    const w = snap(width, FACADE_STYLES[style].bay),
      d = snap(depth, FACADE_STYLES[style].bay);
    const sh = storefrontHeight(style);
    streetStorey(city, x, z, w, d, style, face);
    mass(city, x, z, w, d, sh, height, city.facades[style], height + 0.1);
    const floor = FACADE_STYLES[style].floor;
    for (let y = sh + floor * 3; y < height - 2; y += floor * 3)
      city.box(x, y, z, w + 0.5, 0.35, d + 0.5, m.trim);
    const door = roof(city, x, z, w, d, height, rng, false, [], true)!;
    stairs(city, x + (alley * w) / 2, alley, z - face * (d / 2 - 3), door);
    register(city, x, z, w, d, height, height + 0.1);
    return;
  }
  if (type === 'walkup') {
    const style: FacadeName = rng() > 0.45 ? 'redBrick' : 'paintedBrick';
    const spec = FACADE_STYLES[style];
    const w = snap(width, spec.bay),
      d = snap(depth, spec.bay);
    const sh = storefrontHeight(style);
    const floors = Math.max(3, Math.round((height - sh) / spec.floor));
    const h = sh + floors * spec.floor;
    streetStorey(city, x, z, w, d, style, face);
    mass(city, x, z, w, d, sh, h, city.facades[style], h + 0.7);
    cornice(city, x, z, w, d, h + 0.6);
    // Corner quoins / pilasters.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        city.box(x + (sx * w) / 2, h / 2, z + (sz * d) / 2, 0.7, h, 0.7, m.trim);
    // The old fire escape was optional; every walk-up has one now, but the draw stays.
    rng();
    const length = Math.min(8.4, d - 8);
    const zc = Math.max(
      z - d / 2 + length / 2 + 1.5,
      Math.min(z + d / 2 - length / 2 - 1.5, z - face * d * 0.15),
    );
    const levels = Array.from({ length: floors }, (_, k) => sh + k * spec.floor);
    const landing = fireEscape(
      city,
      x + (alley * w) / 2,
      alley,
      zc,
      length,
      face,
      levels,
      h + 1.7,
      h + 0.7,
    );
    roof(city, x, z, w, d, h + 0.6, rng, rng() > 0.4, [landing]);
    register(city, x, z, w, d, h + 1, h + 0.7);
    return;
  }
  if (type === 'deco') {
    const style: FacadeName = 'stucco';
    const spec = FACADE_STYLES[style];
    const w = snap(width, spec.bay),
      d = snap(depth, spec.bay);
    const sh = storefrontHeight(style);
    const floors = Math.max(2, Math.round((height - sh) / spec.floor));
    const h = sh + floors * spec.floor;
    const radius = 4;
    // The rounded corner is on the street corner: the street side in x faces away from the alley.
    const sx = -alley;
    const mainX = x - (sx * radius) / 2,
      mainW = w - radius;
    streetStorey(city, mainX, z, mainW, d, style, face);
    mass(city, mainX, z, mainW, d, sh, h, city.facades.stucco, h + 1.3);
    mass(
      city,
      x + sx * (w / 2 - radius / 2),
      z - (face * radius) / 2,
      radius,
      d - radius,
      0,
      h,
      city.facades.stucco,
      h + 1.3,
    );
    const start = sx > 0 ? (face > 0 ? 0 : Math.PI / 2) : face > 0 ? Math.PI * 1.5 : Math.PI;
    const corner = new THREE.CylinderGeometry(radius, radius, h, 16, 1, false, start, Math.PI / 2);
    const uv = corner.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        (uv.getX(i) * Math.PI * radius) / 2 / (spec.bay * 4),
        (uv.getY(i) * h) / (spec.floor * 4),
      );
    corner.userData.keepUV = true;
    const cx = x + sx * (w / 2 - radius),
      cz = z + face * (d / 2 - radius);
    city.batch.add(corner, city.facades.stucco, cx, h / 2, cz);
    corner.dispose();
    const cr = radius * 0.71;
    block(city, cx - cr, cx + cr, cz - cr, cz + cr, 0, h + 1.3);
    // Eyebrow ledges over each floor's windows, wrapping the façade.
    for (let f = 0; f < floors; f++) {
      const y = sh + f * spec.floor + spec.floor * 0.82;
      city.box(mainX, y, z + face * (d / 2 + 0.3), mainW, 0.14, 0.7, m.white);
    }
    city.box(x, h + 0.6, z, w + 0.3, 1.2, d + 0.3, m.white);
    // Vertical neon blade sign.
    city.box(
      x - sx * (w / 2 - 2),
      h * 0.55,
      z + face * (d / 2 + 0.9),
      0.3,
      h * 0.5,
      1.4,
      rng() > 0.5 ? m.pink : m.cyan,
    );
    const ladderZ = z - face * (d / 2 - 2.5);
    const wallX = x + (alley * w) / 2;
    serviceLadder(city, wallX, alley, ladderZ, 0.3, h + 2.3, h + 1.3);
    roof(city, x, z, w, d, h + 1.2, rng, false, [
      {
        minX: Math.min(wallX, wallX - alley * 3),
        maxX: Math.max(wallX, wallX - alley * 3),
        minZ: ladderZ - 1.5,
        maxZ: ladderZ + 1.5,
      },
    ]);
    register(city, x, z, w, d, h + 1, h + 1.3);
    return;
  }
  // Warehouse
  const w = snap(width, 4),
    d = snap(depth, 4),
    h = Math.min(height, 12);
  const deck = h + 0.1;
  city.box(x, h / 2, z, w, h, d, rng() > 0.5 ? city.facades.redBrick : m.corrugated);
  block(city, x - w / 2, x + w / 2, z - d / 2, z + d / 2, -50, deck);
  city.box(x, h + 0.05, z, w - 0.2, 0.1, d - 0.2, m.roofing);
  city.surfaces.add({
    minX: x - w / 2 + 0.2,
    maxX: x + w / 2 - 0.2,
    minZ: z - d / 2 + 0.2,
    maxZ: z + d / 2 - 0.2,
    y: deck,
  });
  for (const side of [-1, 1]) {
    const ex = x + (side * (w - 0.3)) / 2,
      ez = z + (side * (d - 0.3)) / 2;
    city.box(ex, h + 0.5, z, 0.3, 1, d, m.trim);
    city.box(x, h + 0.5, ez, w, 1, 0.3, m.trim);
    block(city, ex - 0.15, ex + 0.15, z - d / 2, z + d / 2, h, h + 1);
    block(city, x - w / 2, x + w / 2, ez - 0.15, ez + 0.15, h, h + 1);
  }
  for (let i = -1; i <= 1; i += 2) {
    city.furniture.add({
      name: 'rollershutter_door',
      x: x + i * w * 0.22,
      y: 0,
      z: z + face * (d / 2 + 0.05),
      angle: face > 0 ? 0 : Math.PI,
      width: 4.2,
    });
    city.box(x + i * w * 0.22, 0.6, z + face * (d / 2 + 1.2), 5, 1.2, 2.2, m.curb);
  }
  // Sawtooth roof lights.
  for (let sx = -w / 2 + 3; sx < w / 2 - 2; sx += 6) {
    city.batch.add(PRISM, m.corrugated, x + sx, h + 1, z, 2.6, 2, d - 2);
    block(city, x + sx - 1.1, x + sx + 1.1, z - d / 2 + 1, z + d / 2 - 1, h, h + 1.6);
  }
  serviceLadder(city, x + (alley * w) / 2, alley, z - face * (d / 2 - 2.5), 0.2, h + 1, deck);
  register(city, x, z, w, d, h + 2, deck, false);
}
