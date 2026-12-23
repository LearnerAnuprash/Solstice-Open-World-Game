import * as THREE from 'three';
import type { City } from './City.js';
import type { Position2D } from '../core/types.js';
import { ground, terrainHeight } from './Terrain.js';
import { paintGround } from './GroundPaint.js';
import { seededRandom } from '../core/math.js';
import {
  BRIDGE,
  CAVE,
  FINISH_LINE,
  ROUTES,
  START_LINE,
  TRACKS,
  along,
  distances,
  heading,
  routeOf,
  trackLine,
  type Gate,
  type RouteId,
} from '../../shared/race.js';

/**
 * What stands on the Sundust Run's course all the time: the cave bored through the hill, the
 * broken bridge over its gorge, the rocks on the ridge, the signs at the split and the
 * arches at the start and finish. (Ramps, crowds and arrows come out for a race: see
 * game/RaceDay.) The roads themselves are laid by Region and graded by Terrain.
 */

/** How far either side of the cave's middle the hill is put back over it (m). */
const LID = 48;
const caveLine = trackLine(TRACKS[0]!).filter((p) => p.x <= CAVE.fromX && p.x >= CAVE.toX);
const caveS = distances(caveLine);
const caveLength = caveS[caveS.length - 1]!;

/** Under the hill the cave runs through, where nothing may stand on the graded ground. */
export function underCave(x: number, z: number) {
  if (x > CAVE.fromX + 4 || x < CAVE.toX - 24 || z < 1440 || z > 1640) return false;
  return caveLine.some((p) => Math.hypot(p.x - x, p.z - z) < LID + 4);
}
/** Where the bridge stands in for the road. */
export const inBridgeSpan = (p: Position2D) =>
  Math.abs(p.z - BRIDGE.z) < 4 && p.x < BRIDGE.east - 2 && p.x > BRIDGE.west + 2;

export function buildRaceTracks(city: City, rocks: THREE.BufferGeometry[]) {
  buildCave(city, rocks);
  buildBridge(city);
  buildRidge(city, rocks);
  buildSigns(city);
}

/** A mesh from a grid of points, `rows` × `columns`, seen from both sides or one. */
function sheet(rows: THREE.Vector3[][]) {
  const columns = rows[0]!.length;
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  rows.forEach((row, i) =>
    row.forEach((p, j) => {
      position.push(p.x, p.y, p.z);
      uv.push(j / 3, i / 1.5);
      if (i && j) {
        const d = i * columns + j;
        index.push(d - columns - 1, d - columns, d - 1, d - columns, d, d - 1);
      }
    }),
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The road is graded through the hill in a deep cutting (see Terrain); the hill is put back
 * over it as a lid at its natural height, with a rock bore underneath and a face at each end.
 */
function buildCave(city: City, rocks: THREE.BufferGeometry[]) {
  const rng = seededRandom(4471);
  const { half, height } = CAVE;
  const stone = city.materials.rock.clone();
  stone.side = THREE.DoubleSide;
  city.materials.cave = stone;
  const frame = (at: number) => {
    const p = along(caveLine, caveS, at),
      d = heading(caveLine, caveS, at);
    // u runs to the right of the way through.
    return { p, d, at: (u: number) => ({ x: p.x - d.z * u, z: p.z + d.x * u }) };
  };
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    city.scene.add(mesh);
  };
  // The hill over it, a grid square to the map so that it meets the ground around it.
  const step = 4;
  const zs = caveLine.map((p) => p.z);
  const z0 = Math.min(...zs) - LID,
    z1 = Math.max(...zs) + LID;
  const lidHeight = (x: number, z: number) => ground(x, z) - 0.04;
  const lid = new THREE.PlaneGeometry(
    CAVE.fromX - CAVE.toX,
    z1 - z0,
    Math.round((CAVE.fromX - CAVE.toX) / step),
    Math.round((z1 - z0) / step),
  );
  lid.rotateX(-Math.PI / 2);
  lid.translate((CAVE.fromX + CAVE.toX) / 2, 0, (z0 + z1) / 2);
  const points = lid.attributes.position!;
  /** How far under the ground around it the lid tucks in, toward its edges. */
  const tuck = (x: number, z: number) => {
    let nearest = Infinity;
    for (const p of caveLine) nearest = Math.min(nearest, Math.hypot(p.x - x, p.z - z));
    return THREE.MathUtils.smoothstep(nearest, LID - 10, LID) * 1.2;
  };
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i),
      z = points.getZ(i);
    points.setY(i, lidHeight(x, z) - tuck(x, z));
  }
  paintGround(lid);
  add(lid, city.terrainMaterial!, 'Cave hill');
  city.surfaces.add({
    minX: CAVE.toX,
    maxX: CAVE.fromX,
    minZ: z0,
    maxZ: z1,
    y: 0,
    height: (x, z) => lidHeight(x, z) - tuck(x, z),
  });
  // The bore: an arch, rough all along.
  const arch = 14;
  const rows: THREE.Vector3[][] = [];
  const count = Math.ceil(caveLength / 3.5);
  const mouth = (at: number, swell: number, k: number) => {
    const f = frame(at);
    const angle = (k / arch) * Math.PI;
    const reach = half + 0.55 + swell;
    // A flattened arch: upright at the foot, wide at the crown.
    const u = -Math.sign(Math.cos(angle)) * Math.abs(Math.cos(angle)) ** 0.55 * reach;
    const h = Math.sin(angle) ** 0.7 * (height + swell);
    const at2 = f.at(u);
    return new THREE.Vector3(at2.x, terrainHeight(f.p.x, f.p.z) - 0.4 + h, at2.z);
  };
  for (let i = 0; i <= count; i++) {
    const at = (caveLength * i) / count;
    rows.push(Array.from({ length: arch + 1 }, (_, k) => mouth(at, rng() * 0.9, k)));
  }
  add(sheet(rows), stone, 'Cave bore');
  // A rock face at each end, from the mouth up to the brow of the hill.
  for (const end of [0, caveLength]) {
    const f = frame(end),
      sill = terrainHeight(f.p.x, f.p.z) - 0.4;
    const x = end ? CAVE.toX : CAVE.fromX;
    const face: THREE.Vector3[][] = [[], [], [], []];
    for (let u = -LID; u <= LID; u += 1.5) {
      const z = f.p.z + u;
      const inside = Math.min(1, Math.abs(u) / (half + 0.55));
      const open = inside < 1 ? sill + (1 - inside ** 3.2) ** 0.45 * height : -Infinity;
      const low = Math.max(open, terrainHeight(x, z) - 0.6),
        high = Math.max(low, lidHeight(x, z) - tuck(x, z) + 0.5);
      face.forEach((row, k) => {
        const rough = k === 0 || k === 3 ? 0 : (rng() - 0.3) * 1.1;
        row.push(new THREE.Vector3(x + (end ? -rough : rough), low + ((high - low) * k) / 3, z));
      });
    }
    add(sheet(face), stone, 'Cave mouth');
  }
  // Walls to run into, all along, below the hill's own surface.
  for (let at = 0; at <= caveLength; at += 2) {
    const f = frame(at),
      y = terrainHeight(f.p.x, f.p.z);
    for (const side of [-1, 1]) {
      const c = f.at(side * (half + 1.5));
      const box = {
        minX: c.x - 1.2,
        maxX: c.x + 1.2,
        minZ: c.z - 1.2,
        maxZ: c.z + 1.2,
        minY: y - 2,
        maxY: y + height,
      };
      city.colliders.push(box);
      city.solids.push(box);
    }
  }
  // Lanterns on alternate walls, and crystals catching their light.
  for (let at = 5, k = 0; at < caveLength; at += 13, k++) {
    const f = frame(at),
      y = terrainHeight(f.p.x, f.p.z);
    const side = k % 2 ? 1 : -1;
    const l = f.at(side * (half - 0.3));
    city.box(l.x, y + 3.6, l.z, 0.12, 0.7, 0.12, city.materials.dark);
    city.box(l.x, y + 3.1, l.z, 0.42, 0.55, 0.42, city.materials.lamp);
    const c = f.at(-side * (half - 0.1));
    for (let n = 0; n < 4; n++) {
      const crystal = new THREE.ConeGeometry(0.16 + rng() * 0.16, 0.9 + rng() * 1.3, 5);
      crystal.rotateZ((rng() - 0.5) * 1.1);
      crystal.rotateX((rng() - 0.5) * 1.1);
      city.batch.add(
        crystal,
        k % 3 ? city.materials.cyan : city.materials.pink,
        c.x + (rng() - 0.5) * 0.8,
        y + 0.4,
        c.z + (rng() - 0.5) * 1.8,
      );
      crystal.dispose();
    }
  }
  // Fallen rocks either side of each mouth.
  for (const end of [0, caveLength])
    for (const side of [-1, 1])
      for (let n = 0; n < 3; n++) {
        const f = frame(end);
        const out = end ? 1 : -1;
        const c = f.at(side * (half + 3.2 + n * 2.6));
        rock(city, rocks[n % 3]!, c.x + f.d.x * out * 2.5, c.z + f.d.z * out * 2.5, 1.5 + rng());
      }
}

/** A rock on the ground that cars go round. */
function rock(city: City, geometry: THREE.BufferGeometry, x: number, z: number, size: number) {
  city.batch.add(
    geometry,
    city.materials.rock,
    x,
    terrainHeight(x, z) + size * 0.15,
    z,
    size,
    size * 0.95,
    size,
    x * 3 + z,
  );
  const r = size * 0.75;
  city.colliders.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
}

/** A timber trestle over the gorge with its middle gone; the near end is a ramp. */
function buildBridge(city: City) {
  const m = city.materials;
  const { z, y, half, east, lip, far, west, ramp } = BRIDGE;
  const rng = seededRandom(9127);
  const foot = lip + ramp.length;
  city.surfaces.add({ minX: foot, maxX: east, minZ: z - half, maxZ: z + half, y });
  city.surfaces.add({
    minX: lip,
    maxX: foot,
    minZ: z - half,
    maxZ: z + half,
    y: y + ramp.rise,
    rise: -ramp.rise,
    axis: 'x',
  });
  city.surfaces.add({ minX: west, maxX: far, minZ: z - half, maxZ: z + half, y });
  const deck = (x: number) =>
    x > lip && x < foot ? y + (ramp.rise * (foot - x)) / ramp.length : y;
  // Planks across, the last of them broken off short and at odds.
  const plank = (x: number, short: number) => {
    const side = rng() > 0.5 ? 1 : -1;
    city.box(
      x,
      deck(x) - 0.1,
      z + (side * short) / 2,
      0.92,
      0.2,
      half * 2 + 0.3 - short,
      m.planks,
      (rng() - 0.5) * 0.02,
    );
  };
  for (let x = east - 0.5; x > lip; x -= 1) plank(x, 0);
  for (let x = far - 0.5; x > west; x -= 1) plank(x, 0);
  for (const [x, out] of [
    [lip, -1],
    [far, 1],
  ] as const)
    for (let k = 0; k < 7; k++) {
      // Splintered ends sticking out over the drop.
      const length = 0.6 + rng() * 1.6;
      const splinter = new THREE.BoxGeometry(length, 0.16, 0.5 + rng() * 0.5);
      splinter.rotateZ(out * -(0.1 + rng() * 0.35));
      city.batch.add(
        splinter,
        m.planks,
        x + (out * length) / 2,
        deck(x + 0.01) - 0.3,
        z - half + 0.8 + k * 1.55,
      );
      splinter.dispose();
    }
  // Beams under the deck, and trestles down to the gorge's bed.
  for (const [a, b] of [
    [foot, east],
    [west, far],
  ] as const)
    for (const dz of [-half + 0.5, 0, half - 0.5])
      city.box((a + b) / 2, y - 0.55, z + dz, b - a, 0.7, 0.4, m.wood);
  for (const x of [1575, 1566, 1556.5, 1535.5, 1526, 1516]) {
    const top = deck(x) - 0.2;
    for (const dz of [-half + 0.4, half - 0.4]) {
      const bottom = terrainHeight(x, z + dz) - 0.5;
      city.box(x, (top + bottom) / 2, z + dz, 0.5, top - bottom, 0.5, m.wood);
      city.colliders.push({
        minX: x - 0.3,
        maxX: x + 0.3,
        minZ: z + dz - 0.3,
        maxZ: z + dz + 0.3,
        maxY: y - 0.7,
        minY: bottom - 1,
      });
    }
    city.box(x, top - 0.3, z, 0.5, 0.5, half * 2, m.wood);
    const low = terrainHeight(x, z);
    if (top - low > 5) city.box(x, (top + low) / 2, z, 0.35, 0.35, half * 2, m.wood);
  }
  // Railings, to keep a car on what is left of it.
  for (const [a, b] of [
    [foot, east],
    [west, far],
  ] as const)
    for (const side of [-1, 1]) {
      const rz = z + side * (half + 0.1);
      for (const h of [0.55, 1.05]) city.box((a + b) / 2, y + h, rz, b - a, 0.16, 0.12, m.white);
      for (let x = a; x <= b; x += 2.4) city.box(x, y + 0.6, rz, 0.18, 1.2, 0.18, m.white);
      // In short lengths: the server keeps a list of the bigger walls this near the village.
      for (let x = a; x < b; x += 8)
        city.colliders.push({
          minX: x,
          maxX: Math.min(b, x + 8),
          minZ: rz - 0.12,
          maxZ: rz + 0.12,
          minY: y - 0.5,
          maxY: y + 1.2,
        });
    }
  // The ramp's edges, in warning stripes.
  for (const side of [-1, 1])
    for (let k = 0; k < 7; k++) {
      const x = lip + 1 + k * 2;
      city.box(
        x,
        deck(x) + 0.06,
        z + side * (half - 0.3),
        1.9,
        0.14,
        0.5,
        k % 2 ? m.yellow : m.dark,
      );
    }
}

/** Rocks strewn on the ridge past the bridge: a slalom, with room for a car between. */
const RIDGE_ROCKS: readonly (readonly [at: number, side: number])[] = [
  [660, -4.6],
  [725, -4.6],
  [800, 4.6],
  [832, -4.6],
  [1062, 4.8],
  [1090, -4.8],
];
function buildRidge(city: City, rocks: THREE.BufferGeometry[]) {
  const r = routeOf('bridge');
  RIDGE_ROCKS.forEach(([own, side], i) => {
    const at = r.splits + own;
    const p = along(r.line, r.s, at),
      d = heading(r.line, r.s, at);
    rock(city, rocks[i % 3]!, p.x - d.z * side, p.z + d.x * side, 1.15);
  });
}

const STARS = ['', '★', '★★', '★★★'];
/** A board across the road on two posts, read by whoever drives toward it. */
export interface Board {
  text: string;
  color: string;
}
export function gantry(
  city: City,
  line: Pick<Gate, 'x' | 'z' | 'dx' | 'dz'>,
  boards: readonly Board[],
  { width = 17, height = 6, both = false } = {},
) {
  const { x, z, dx, dz } = line;
  const base = terrainHeight(x, z);
  const angle = Math.atan2(-dx, -dz);
  const board = 1.7;
  const top = base + height + boards.length * board;
  for (const side of [-1, 1]) {
    const px = x - dz * side * (width / 2),
      pz = z + dx * side * (width / 2);
    const foot = terrainHeight(px, pz) - 0.5;
    city.box(px, (foot + top) / 2, pz, 0.4, top - foot, 0.4, city.materials.metal, angle);
    city.colliders.push({ minX: px - 0.3, maxX: px + 0.3, minZ: pz - 0.3, maxZ: pz + 0.3 });
  }
  boards.forEach((b, i) => {
    const y = top - board * (i + 0.5);
    // A board in front, and a dark back unless it reads from both sides.
    city.box(
      x - dx * 0.12,
      y,
      z - dz * 0.12,
      width,
      board - 0.12,
      0.2,
      city.sign(b.text, b.color, undefined, width / board),
      angle,
    );
    if (!both)
      city.box(x + dx * 0.1, y, z + dz * 0.1, width, board, 0.2, city.materials.dark, angle);
  });
}
/** The colour of each way round, on its signs, its arrows and the map. */
export const ROUTE_COLORS: Record<RouteId, string> = {
  coast: '#8ff0b0',
  cave: '#ffd166',
  bridge: '#ff7b6b',
};

function buildSigns(city: City) {
  gantry(city, START_LINE, [{ text: 'SUNDUST RUN · START', color: '#ffe1a8' }], {
    width: 19,
    both: true,
  });
  gantry(city, FINISH_LINE, [{ text: '🏁 FINISH 🏁', color: '#ffffff' }], {
    width: 19,
    both: true,
  });
  const [coast, cave, bridge] = ROUTES as [
    (typeof ROUTES)[number],
    (typeof ROUTES)[number],
    (typeof ROUTES)[number],
  ];
  const at = (r: (typeof ROUTES)[number], s: number) => {
    const p = along(r.line, r.s, s),
      d = heading(r.line, r.s, s);
    return { ...p, dx: d.x, dz: d.z };
  };
  // Well ahead of the split: all three ways, in the order they turn off.
  gantry(
    city,
    at(coast, coast.splits - 150),
    [
      { text: `1ST RIGHT ➔ ${bridge.name} ${STARS[bridge.stars]}`, color: ROUTE_COLORS.bridge },
      { text: `2ND RIGHT ➔ ${cave.name} ${STARS[cave.stars]}`, color: ROUTE_COLORS.cave },
      { text: `STRAIGHT ON ⬆ ${coast.name} ${STARS[coast.stars]}`, color: ROUTE_COLORS.coast },
    ],
    { width: 19 },
  );
  // And one over the mouth of each.
  for (const [r, s] of [
    [bridge, bridge.splits + 72],
    [cave, cave.splits + 72],
    [coast, cave.splits + 95],
  ] as const)
    gantry(
      city,
      at(r, s),
      [
        { text: r.name, color: ROUTE_COLORS[r.id] },
        { text: `${r.blurb} ${STARS[r.stars]}`, color: ROUTE_COLORS[r.id] },
      ],
      { width: 14.5, height: 5.2 },
    );
  // Fair warning before the jump, with the speed that clears it.
  const jump = bridge.line.findIndex((p) => Math.abs(p.z - BRIDGE.z) < 2 && p.x < 1668);
  gantry(
    city,
    at(bridge, bridge.s[jump]!),
    [{ text: 'BRIDGE OUT · JUMP AT 100 KM/H OR MORE', color: '#ff9d5c' }],
    { width: 14.5, height: 5.6 },
  );
}
