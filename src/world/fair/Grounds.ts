import * as THREE from 'three';
import {
  FAIR,
  FOODS,
  GAMES,
  LAUNCH,
  RIDES,
  inFair,
  SIGNS,
  STALL,
  fairAt,
  rideById,
  type RideId,
} from '../../../shared/fair.js';
import { seededRandom } from '../../core/math.js';
import type { City } from '../City.js';
import { Lawn, TURF_GROUND } from './Lawn.js';
import { Kit, banner, board, lettering, type Place } from './Kit.js';
import {
  AZURE,
  GILT,
  GLAZE,
  GRANITE,
  GREENTILE,
  GREYTILE,
  JADE,
  LACQUER,
  TIMBER,
  brackets,
  column,
  hall,
  lantern,
  lanternLine,
  lattice,
  roof,
} from './Palace.js';
import { buildOldTown, lanternPost, plum } from './OldTown.js';
import {
  BAMBOO,
  COBALT,
  PORCELAIN,
  TEA,
  balloon,
  basket,
  bun,
  floss,
  haw,
  jianbing,
  lid,
  mooncake,
  noodleBowl,
  plate,
  plush,
  skewer,
  soupDumpling,
  sugarDragon,
  tanghulu,
  teacup,
} from './Treats.js';

export const RED = 0xb8261f,
  CREAM = 0xf3e6c8,
  GOLD = GILT,
  TEAL = 0x2a7f78,
  NAVY = 0x1f3a66,
  PINK = 0xe58aa8,
  LEAF = 0x3c7d4c,
  PURPLE = 0x6a3f86,
  WOOD = 0x8a5a34,
  DARKWOOD = 0x4a2c1c,
  STEEL = 0xb9c2c9,
  IRON = 0x33383f;
export const FLAGS = [RED, GOLD, JADE, 0xd9622b, AZURE, 0xe8b84a, 0x9c2f3c] as const;
export const LAMPS = [0xffc070, 0xff6a3a, 0xffd890, 0xffb050] as const;
/** The stalls' glazed roofs, and the lacquer under each. */
const STALL_COLORS: readonly (readonly [number, number])[] = [
  [GREENTILE, LACQUER],
  [GREYTILE, 0x7a2b1e],
  [GLAZE, LACQUER],
  [0x2c5a86, 0x5b2a1c],
];

/** Somewhere to sit, on the ground's level: which way the sitter looks, and how high it is. */
export interface Seat {
  x: number;
  z: number;
  angle: number;
  /** At a table, or on a bench. */
  table: boolean;
}
export interface Grounds {
  plan: Plan[];
  /** Built around the fountain, y 0 on the ground. */
  group: THREE.Group;
  seats: Seat[];
  grass: Lawn;
}
/** The prize counter and the firework stand, facing the east avenue. */
export const PRIZE_STALL = { x: 22, z: -12 },
  ROCKET_STALL = { x: 32, z: -12 };
/** Where the photographs hang: the middle of the wall, which faces the avenue (−z). */
export const PHOTO_FRAME = { x: 36, z: 12.5, width: 22, columns: 9, rows: 2, cell: 2.35 };
export const PHOTO_BOOTH = { x: 21, z: 12 };
export const STAGE = { x: 62, z: -72, width: 15, depth: 8, height: 1.15, floor: { x: 62, z: -58 } };
export const FOUNTAIN = 5.2;

/** A stall's own frame: its counter toward +z, wherever it stands. */
export const stallPlace = (index: number, side: 1 | -1): Place => ({
  x: STALL.first + index * STALL.step,
  z: side * STALL.row,
  ry: side > 0 ? Math.PI : 0,
});

/** What the maps show of the city: middles and sizes, in the world. */
export interface Plan {
  x: number;
  z: number;
  w: number;
  d: number;
  kind: 'roof' | 'water' | 'lawn';
}
export function buildGrounds(city: City): Grounds {
  const group = new THREE.Group();
  group.name = 'Lantern City';
  group.position.set(FAIR.x, FAIR.elevation, FAIR.z);
  // Big things in big cells; small things in cells left out from further off (see Fairground).
  const kit = new Kit(48),
    fine = kit.finer(24);
  const seats: Seat[] = [];
  /** Something solid: middle and size, from the fountain; `top` when it can be cleared. */
  const plan: Plan[] = [];
  const solid = (x: number, z: number, w: number, d: number, top?: number, bottom = 0) => {
    const at = fairAt(x, z);
    // Anything the size of a building is on the map.
    if (w * d > 14 && !bottom) plan.push({ x: at.x, z: at.z, w, d, kind: 'roof' });
    city.colliders.push({
      minX: at.x - w / 2,
      maxX: at.x + w / 2,
      minZ: at.z - d / 2,
      maxZ: at.z + d / 2,
      ...(top === undefined
        ? {}
        : { minY: FAIR.elevation + bottom - 0.2, maxY: FAIR.elevation + top }),
    });
  };
  /** A floor to stand on, `y` over the ground. */
  const floor = (x: number, z: number, w: number, d: number, y: number) => {
    const at = fairAt(x, z);
    city.surfaces.add({
      minX: at.x - w / 2,
      maxX: at.x + w / 2,
      minZ: at.z - d / 2,
      maxZ: at.z + d / 2,
      y: FAIR.elevation + y,
    });
  };
  const water = (x: number, z: number, w: number, d: number, y: number) => {
    plan.unshift({ ...fairAt(x, z), w, d, kind: 'water' });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), POOL);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const lawn = (x: number, z: number, w: number, d: number) => {
    const at = fairAt(x, z);
    plan.unshift({ ...at, w, d, kind: 'lawn' });
    city.batch.add(
      new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
      TURF_GROUND,
      at.x,
      FAIR.elevation + 0.055,
      at.z,
    );
  };
  const site = { city, kit, fine, seats, solid, floor, water, lawn };
  // Whatever grew here before the walls went up.
  for (const [x, z] of [
    [30, -110],
    [150, -90],
    [190, -88],
    [17, -160],
    [240, -60],
    [230, -40],
    [140, -20],
    [240, 60],
    [220, 100],
  ] as const) {
    const at = fairAt(x, z);
    city.clearPlants(at.x, at.z, 26);
  }
  city.clearWild((p) => inFair(p, 7));
  for (const ride of RIDES) {
    const at = fairAt(ride.x, ride.z);
    city.clearPlants(at.x, at.z, 13);
  }
  paving(site);
  buildOldTown(site);
  entrance(site);
  northSquare(site);
  teaGarden(site);
  avenue(site);
  FOODS.forEach((food, i) => foodStall(site, food.id, food.stall, i));
  GAMES.forEach((game, i) => gameStall(site, game.id, game.name, i));
  plaza(site);
  prizeStall(site);
  rocketStall(site);
  park(site);
  foodCourt(site);
  photoWall(site);
  stage(site);
  boothsAndQueues(site);
  services(site);
  trees(city);
  const grass = new Lawn(plan, kit);
  group.add(grass.mesh);
  kit.build(group, { name: 'Fair' });
  const near = new THREE.Group();
  near.name = 'Fair close up';
  fine.build(near, { name: 'Fair close up', shadows: false });
  group.add(near);
  return { group, seats, plan, grass };
}
/** Still, dark water: a canal or a pond. */
const POOL = new THREE.MeshStandardMaterial({
  color: 0x2f5f58,
  roughness: 0.08,
  metalness: 0.35,
  transparent: true,
  opacity: 0.88,
});
export interface Site {
  city: City;
  kit: Kit;
  fine: Kit;
  seats: Seat[];
  solid(x: number, z: number, w: number, d: number, top?: number, bottom?: number): void;
  /** Somewhere to stand, a height over the ground; and still water; and grass. */
  floor(x: number, z: number, w: number, d: number, y: number): void;
  water(x: number, z: number, w: number, d: number, y: number): void;
  lawn(x: number, z: number, w: number, d: number): void;
}

// ----- the ground --------------------------------------------------------------------------

function paving({ city, kit, lawn }: Site) {
  const { west, east, north, south } = FAIR;
  // Granite flags from wall to wall, in slabs of slightly different grey.
  const slabs = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    step: number,
    tones: readonly number[],
  ) => {
    const nx = Math.max(1, Math.round((x1 - x0) / step)),
      nz = Math.max(1, Math.round((z1 - z0) / step));
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        const a = x0 + ((x1 - x0) * i) / nx,
          b = x0 + ((x1 - x0) * (i + 1)) / nx;
        const c = z0 + ((z1 - z0) * k) / nz,
          d = z0 + ((z1 - z0) * (k + 1)) / nz;
        kit.in({ x: (a + b) / 2, z: (c + d) / 2, y }, () =>
          kit.quads(
            [
              [
                [(a - b) / 2, 0, (c - d) / 2],
                [(b - a) / 2, 0, (c - d) / 2],
              ],
              [
                [(a - b) / 2, 0, (d - c) / 2],
                [(b - a) / 2, 0, (d - c) / 2],
              ],
            ],
            tones[(i * 7 + k * 5 + i * k) % tones.length]!,
            'stone',
          ),
        );
      }
  };
  const flags = [0x646059, 0x6a665e, 0x5e5b55, 0x666258];
  slabs(west, north, east, south, 0.02, 11, flags);
  // The processional ways: paler stone edged in dark, and carpets of brick at the doors.
  const way = (x0: number, z0: number, x1: number, z1: number, y = 0.045) => {
    slabs(x0, z0, x1, z1, y, 5.5, [0x7d766b, 0x827c70, 0x787265]);
    const along = x1 - x0 > z1 - z0;
    for (const s of [0, 1]) {
      const at = along ? (s ? z1 : z0) : s ? x1 : x0;
      if (along) kit.box(x1 - x0, 0.05, 0.4, 0x42413e, (x0 + x1) / 2, y - 0.01, at, {}, 'stone');
      else kit.box(0.4, 0.05, z1 - z0, 0x42413e, at, y - 0.01, (z0 + z1) / 2, {}, 'stone');
    }
  };
  way(west - 11, -6.6, -12, 6.6);
  way(12, -6.6, 102.5, 6.6);
  way(121.6, -2.2, 186, 10.2);
  way(12.5, north - 11, 21.5, -48, 0.05);
  way(-14.4, -50, -7.6, -12, 0.052);
  way(-12.6, 12, -5.6, 48, 0.052);
  way(37.5, -48, 44.5, -7, 0.05);
  way(121.6, -33, 187, -26.6);
  way(121.6, 37, 187, 43.4);
  way(173.6, -61, 182.4, -47, 0.05);
  const round = (r: number, y: number, tone: number, x = 0, z = 0) =>
    kit.lathe(
      [
        [r, 0],
        [0.01, 0.001],
      ],
      tone,
      { x, z, y },
      'stone',
      56,
    );
  round(17.8, 0.056, 0x42413e);
  round(17.4, 0.06, 0x80796d);
  round(9.2, 0.064, 0x79352a);
  round(8.8, 0.068, 0x777166);
  round(18.4, 0.05, 0x42413e, 206, 4);
  round(18, 0.055, 0x80796d, 206, 4);
  // Lawns: the children's park, and strips along the walls.
  lawn(-76, -51, 36, 62);
  lawn(-60, 82.5, 68, 13);
  lawn(35, 84, 120, 11);
  const sand = fairAt(-86, -42),
    lot = fairAt(-122, 0);
  const flat = (w: number, d: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
  city.batch.add(flat(10, 8), city.materials.sand!, sand.x, FAIR.elevation + 0.09, sand.z);
  // Out to the road, and somewhere to leave a car.
  city.batch.add(flat(32, 74), city.materials.dirt!, lot.x, FAIR.elevation + 0.026, lot.z);
  const road = fairAt(-130, 0);
  city.batch.add(flat(50, 12), city.materials.dirt!, road.x, FAIR.elevation + 0.03, road.z);
}

/** Ticket kiosks before the great gate, and the board with everything on it inside. */
function entrance({ kit, fine, solid }: Site) {
  const x = FAIR.west;
  for (const side of [-1, 1]) {
    kit.in({ x: x - 13, z: side * 15, ry: -Math.PI / 2 }, () =>
      kiosk(kit, fine, 'TICKETS', side > 0 ? GREENTILE : GLAZE),
    );
    solid(x - 13, side * 15, 2.4, 2.4);
  }
  const map = (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = '#fbf0d2';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#7c1512';
    g.fillRect(0, 0, w, 74);
    lettering(g, '游乐指南  WHAT IS ON', w / 2, 40, 44, w - 40, '#ffe9a8', '#5b1220');
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    RIDES.forEach((ride, i) => {
      const y = 100 + i * 23;
      g.font = '700 21px system-ui, sans-serif';
      g.fillStyle = '#3a2017';
      g.fillText(ride.name, 24, y);
      g.textAlign = 'right';
      g.fillText(ride.price ? `$${ride.price}` : 'free', w - 24, y);
      g.textAlign = 'left';
    });
  };
  kit.in({ x: x + 9, z: 9.6, ry: -Math.PI / 2 + 0.5 }, () => {
    kit.box(3.4, 2.8, 0.14, LACQUER, 0, 2, 0, {}, 'gloss');
    kit.sign('board of rides', map, 3.05, 2.4, { y: 2, z: 0.08 }, 3);
    for (const s of [-1, 1]) column(kit, s * 1.8, 0, 3.7, 0.1);
    roof(kit, 4.9, 1.5, 3.65, 0.6, { tile: GREENTILE, sweep: 0.24, roll: 0.24 });
  });
  solid(x + 9, 9.6, 1.8, 3);
}

/** A little pavilion to buy tickets at; its window toward +z. */
export function kiosk(kit: Kit, fine: Kit, text: string, tile: number, narrow = 2) {
  const w = narrow;
  kit.box(w, 0.3, w, GRANITE, 0, 0.15, 0, {}, 'stone');
  kit.box(w, 0.75, w, LACQUER, 0, 0.66, 0, {}, 'gloss');
  for (const s of [-1, 0, 1]) {
    fine.box(w * 0.27, 0.46, 0.03, 0x7c1512, s * w * 0.31, 0.66, w / 2 + 0.01, {}, 'gloss');
    fine.ring(
      0.13,
      0.014,
      GILT,
      { x: s * w * 0.31, y: 0.66, z: w / 2 + 0.03, rx: Math.PI / 2 },
      'gloss',
      6.284,
      18,
    );
  }
  kit.box(w + 0.16, 0.08, w + 0.3, 0x7a4526, 0, 1.06, 0.04, {}, 'wood');
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      kit.cyl(0.07, 0.07, 1.6, LACQUER, a * (w / 2 - 0.07), 1.85, b * (w / 2 - 0.07), 10, 'gloss');
  kit.box(w - 0.1, 1.5, 0.05, 0xe8dcc0, 0, 1.82, -w / 2 + 0.05, {}, 'plaster');
  for (const s of [-1, 1])
    kit.in({ ry: (s * Math.PI) / 2 }, () =>
      lattice(kit, w - 0.2, 1.5, 0, 1.08, w / 2 - 0.05, { fine, solid: 0.02 }),
    );
  brackets(fine, w, 2.6, w / 2, 0.2);
  roof(kit, w + 1.1, w + 1.1, 2.72, 1.05, { tile, sweep: 0.3, roll: 0.24 });
  kit.marquee(
    text,
    board(text, '#5c1410'),
    w * 1.1,
    (w * 1.1) / 4,
    { y: 2.98, z: w / 2 + 0.62 },
    0.22,
  );
  for (const s of [-1, 1])
    lantern(kit, s * (w / 2 + 0.38), 2.72, w / 2 + 0.38, 0.34, undefined, 0.08);
  // The till, a roll of tickets and an abacus.
  fine.box(0.32, 0.2, 0.22, 0x2b2f36, w * 0.24, 1.2, 0.3);
  fine.cyl(0.05, 0.05, 0.05, RED, -w * 0.36, 1.13, w * 0.4, 12);
  fine.box(0.34, 0.015, 0.18, DARKWOOD, -w * 0.08, 1.11, w * 0.4, {}, 'wood');
  for (let i = 0; i < 7; i++)
    for (let k = 0; k < 5; k++)
      fine.bead(
        0.012,
        k > 3 ? RED : 0x2a1a12,
        -w * 0.08 - 0.14 + i * 0.046,
        1.125,
        w * 0.4 - 0.06 + k * 0.027,
        'gloss',
      );
}

function avenue(site: Site) {
  const { kit, solid } = site;
  // Lacquered masts down both sides, lanterns zigzagging over between them.
  const mast = (x: number, z: number) => {
    kit.box(0.5, 0.5, 0.5, GRANITE, x, 0.25, z, {}, 'stone');
    kit.cyl(0.08, 0.11, 6.3, LACQUER, x, 3.4, z, 10, 'gloss');
    kit.cyl(0.12, 0.12, 0.1, GILT, x, 6.3, z, 10, 'gloss');
    kit.ball(0.16, GILT, x, 6.62, z, 'gloss', 1.2);
    const side = Math.sign(z);
    kit.box(0.07, 0.07, 1.1, LACQUER, x, 5.2, z - side * 0.5, {}, 'gloss');
    lantern(kit, x, 5.18, z - side * 0.95, 0.62);
    kit.in({ x: x + 0.13, y: 3.55, z }, () =>
      kit.sign('banner 灯城', banner('灯城庙会'), 1.9, 0.475, { ry: Math.PI / 2, rz: Math.PI / 2 }),
    );
    kit.in({ x: x - 0.13, y: 3.55, z }, () =>
      kit.sign('banner 灯城', banner('灯城庙会'), 1.9, 0.475, {
        ry: -Math.PI / 2,
        rz: Math.PI / 2,
      }),
    );
    solid(x, z, 0.46, 0.46);
  };
  const lines = (xs: readonly number[], z: number) =>
    xs.forEach((x, i) => {
      mast(x, -z);
      mast(x, z);
      const next = xs[i + 1];
      if (next === undefined) return;
      lanternLine(kit, [x, 6.2, -z], [next, 6.2, z], 0.8, 7, 0.46);
      lanternLine(kit, [x, 6.2, z], [next, 6.2, -z], 0.8, 7, 0.46);
    });
  lines([-87, -75, -63, -51, -39, -27], 7.9);
  lines([20, 31, 42, 53, 72, 86], 7.4);
  for (const [x, z] of [
    [-15.4, -52],
    [-6.6, -30],
    [-15.4, -24],
    [-4.6, 24],
    [-13.6, 40],
    [-40, 46.8],
    [-70, 40],
    [36.5, -36],
    [45.5, -24],
    [9, -50],
    [45, -50],
    [-56, -48.8],
    [-60, -22],
    [60, 14],
    [24, 40],
    [11.5, -70],
    [22.5, -84],
    [11.5, -98],
    [22.5, -112],
    [11.5, -126],
  ] as const)
    lanternPost(site, x, z);
}

/** The square of the dragon dance, north of the stage: halls round a paved court. */
export const DANCE = { x: 66, z: -108, r: 11 };
function northSquare(site: Site) {
  const { kit, fine, solid } = site;
  const { x, z } = DANCE;
  const place = (
    px: number,
    pz: number,
    ry: number,
    w: number,
    d: number,
    storeys: number,
    tile: number,
  ) => {
    const at = { x: px, z: pz, ry };
    kit.in(at, () => {
      kit.box(w + 1.6, 0.35, d + 1.6, GRANITE, 0, 0.17, 0, {}, 'stone');
      kit.in({ y: 0.35 }, () => hall(kit, fine, w, d, 4, { storeys, tile }));
    });
    const across = Math.abs(Math.sin(ry)) > 0.5;
    solid(px, pz, (across ? d : w) + 1.6, (across ? w : d) + 1.6);
  };
  place(x, -136, 0, 27, 8, 2, GREENTILE);
  place(x - 29, z, Math.PI / 2, 19, 6.5, 1, GREYTILE);
  place(x + 29.5, z, -Math.PI / 2, 19, 6.5, 1, GREYTILE);
  kit.lathe(
    [
      [DANCE.r + 3, 0],
      [0.01, 0.001],
    ],
    0x8f3f32,
    { x, z, y: 0.045 },
    'stone',
    56,
  );
  kit.lathe(
    [
      [DANCE.r + 2.4, 0],
      [0.01, 0.001],
    ],
    0x857d6e,
    { x, z, y: 0.05 },
    'stone',
    56,
  );
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    const px = x + Math.cos(a) * 17.5,
      pz = z + Math.sin(a) * 17.5;
    lanternPost(site, px, pz);
    lanternLine(
      kit,
      [px, 3.4, pz],
      [x + Math.cos(a + 1.047) * 17.5, 3.4, z + Math.sin(a + 1.047) * 17.5],
      0.9,
      7,
      0.4,
    );
  }
  // The great drum that calls the steps.
  kit.in({ x, z: z - 16.6, y: 0 }, () => {
    kit.cyl(0.8, 0.8, 1.1, LACQUER, 0, 1.3, 0, 24, 'gloss');
    kit.cyl(0.79, 0.79, 0.03, 0xe9d8b4, 0, 1.86, 0, 24);
    for (let i = 0; i < 22; i++)
      fine.bead(
        0.04,
        GILT,
        Math.cos((i / 22) * 6.283) * 0.8,
        1.76,
        Math.sin((i / 22) * 6.283) * 0.8,
        'gloss',
      );
    for (let i = 0; i < 4; i++)
      kit.bar(
        [Math.cos(i * 1.571) * 0.95, 0, Math.sin(i * 1.571) * 0.95],
        [Math.cos(i * 1.571) * 0.55, 1.2, Math.sin(i * 1.571) * 0.55],
        0.06,
        TIMBER,
        'wood',
      );
  });
  solid(x, z - 16.6, 1.9, 1.9);
}
/** A tea garden south of the shopping streets: a long house, plums and stone tables. */
function teaGarden(site: Site) {
  const { kit, fine, solid } = site;
  const at = { x: 153, z: 80, ry: Math.PI };
  kit.in(at, () => {
    kit.box(25.4, 0.35, 9.4, GRANITE, 0, 0.17, 0, {}, 'stone');
    kit.in({ y: 0.35 }, () => {
      hall(kit, fine, 24, 7.4, 4, { storeys: 2, tile: GREYTILE });
      kit.marquee(
        'TEA GARDEN',
        board('TEA GARDEN', '#173a2c', '#f6cf6a', '#081811', '听雨轩'),
        4.4,
        1.1,
        { y: 4.9, z: 5.4, rx: 0.08 },
        0.28,
      );
    });
  });
  solid(at.x, at.z, 25.6, 9.6);
  for (let i = 0; i < 4; i++) {
    const x = 138 + i * 10,
      z = 66;
    kit.cyl(0.62, 0.62, 0.1, 0xcfc8b8, x, 0.74, z, 20, 'stone');
    kit.cyl(0.24, 0.34, 0.7, GRANITE, x, 0.35, z, 12, 'stone');
    fine.in({ x: x - 0.12, y: 0.79, z }, () => teaSet(fine));
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * 6.283 + 0.785;
      const sx = x + Math.cos(a) * 1.1,
        sz = z + Math.sin(a) * 1.1;
      kit.lathe(
        [
          [0.17, 0],
          [0.24, 0.22],
          [0.18, 0.44],
          [0.01, 0.45],
        ],
        PORCELAIN,
        { x: sx, z: sz },
        'china',
        16,
      );
      for (const y of [0.05, 0.4])
        fine.ring(0.19, 0.012, COBALT, { x: sx, y, z: sz }, 'china', 6.284, 18);
      site.seats.push({ x: sx, z: sz, angle: Math.atan2(sx - x, sz - z), table: true });
    }
    solid(x, z, 1.3, 1.3, 0.8);
    if (i < 3) plum(site, x + 5, z + 1.5, 20 + i);
  }
  lanternPost(site, 134, 61);
  lanternPost(site, 172, 61);
}
/** A pot and four cups, round (0, 0, 0). */
function teaSet(kit: Kit) {
  kit.lathe(
    [
      [0.04, 0],
      [0.075, 0.03],
      [0.085, 0.07],
      [0.05, 0.11],
      [0.035, 0.115],
    ],
    PORCELAIN,
    {},
    'china',
    18,
  );
  kit.cyl(0.03, 0.045, 0.02, COBALT, 0, 0.122, 0, 14, 'china');
  kit.bead(0.012, COBALT, 0, 0.14, 0, 'china');
  kit.tube(
    [
      [0.07, 0.04, 0],
      [0.12, 0.07, 0],
      [0.14, 0.11, 0],
    ],
    0.012,
    PORCELAIN,
    'china',
    8,
  );
  kit.tube(
    [
      [-0.07, 0.09, 0],
      [-0.125, 0.09, 0],
      [-0.12, 0.04, 0],
      [-0.075, 0.03, 0],
    ],
    0.008,
    PORCELAIN,
    'china',
    12,
  );
  for (let i = 0; i < 4; i++) {
    const a = i * 1.571 + 0.6;
    kit.in({ x: Math.cos(a) * 0.24 + 0.05, z: Math.sin(a) * 0.24 }, () => {
      kit.lathe(
        [
          [0.018, 0],
          [0.032, 0.015],
          [0.036, 0.04],
          [0.033, 0.04],
          [0.028, 0.012],
        ],
        PORCELAIN,
        {},
        'china',
        14,
      );
      kit.cyl(0.032, 0.032, 0.002, TEA, 0, 0.031, 0, 14, 'wet');
    });
  }
}

// ----- stalls ------------------------------------------------------------------------------

const PRODUCE = [0xa8231f, 0xd9a637, 0x3c7d4c, 0x6b3a22, 0xe9e1cf, 0xc8682a] as const;

/** The frame every stall shares: lacquered posts, a carved counter, a tiled roof, its name in lights. */
function shell(
  { kit, fine, solid }: Site,
  index: number,
  side: 1 | -1,
  name: string,
  open = false,
) {
  const { width: w, depth: d } = STALL;
  const [tile, lacquer] = STALL_COLORS[(index + (side > 0 ? 0 : 2)) % STALL_COLORS.length]!;
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      column(kit, a * (w / 2 - 0.1), b * (d / 2 - 0.1), 2.85, 0.09, 0, lacquer);
  // Boards at the back and lattice at the sides.
  kit.box(w - 0.2, 2.7, 0.06, 0x6e452b, 0, 1.4, -d / 2 + 0.06, {}, 'wood');
  for (const s of [-1, 1])
    kit.in({ x: s * (w / 2 - 0.08), ry: (s * Math.PI) / 2 }, () => {
      lattice(kit, d * 0.42, 2.6, 0, 0.1, 0, { color: lacquer, fine, solid: 0.34 });
      kit.box(d * 0.29, 0.9, 0.05, lacquer, s * d * 0.33, 0.55, 0, {}, 'gloss');
    });
  if (!open) {
    kit.box(w - 0.1, 0.16, 0.56, GRANITE, 0, 0.08, d / 2 - 0.35, {}, 'stone');
    kit.box(w - 0.1, 0.78, 0.5, lacquer, 0, 0.53, d / 2 - 0.35, {}, 'gloss');
    kit.box(w + 0.1, 0.07, 0.78, 0x8f5a32, 0, 0.955, d / 2 - 0.33, {}, 'wood');
    // Carved panels along the front, each with a gilt cloud.
    const panels = 5;
    for (let i = 0; i < panels; i++) {
      const x = -w / 2 + 0.15 + ((i + 0.5) / panels) * (w - 0.3),
        z = d / 2 - 0.095;
      const wide = (w - 0.3) / panels - 0.1;
      kit.box(wide, 0.52, 0.02, 0x4a1812, x, 0.53, z, {}, 'gloss');
      for (const t of [-1, 1]) {
        fine.box(wide, 0.018, 0.03, GILT, x, 0.53 + t * 0.26, z, {}, 'gloss');
        fine.box(0.018, 0.52, 0.03, GILT, x + (t * wide) / 2, 0.53, z, {}, 'gloss');
      }
      if (i % 2) {
        for (const [a, b, r] of [
          [0, 0, 0.09],
          [-0.13, -0.03, 0.06],
          [0.13, -0.03, 0.06],
        ] as const)
          fine.ring(
            r,
            0.013,
            GILT,
            { x: x + a, y: 0.54 + b, z: z + 0.015, rx: Math.PI / 2 },
            'gloss',
            5,
            16,
          );
      } else {
        fine.ring(
          0.17,
          0.012,
          GILT,
          { x, y: 0.53, z: z + 0.015, rx: Math.PI / 2 },
          'gloss',
          6.284,
          24,
        );
        for (const [a, b] of [
          [0, 0.1],
          [0, -0.1],
          [0.1, 0],
          [-0.1, 0],
        ] as const)
          fine.box(
            Math.abs(b) * 1.6 + 0.02,
            Math.abs(a) * 1.6 + 0.02,
            0.012,
            GILT,
            x + a,
            0.53 + b,
            z + 0.015,
            {},
            'gloss',
          );
      }
    }
  }
  brackets(fine, w - 0.1, 2.68, d / 2 - 0.05, 0.3);
  roof(kit, w + 0.75, d + 1, 2.86, 1.15, { tile, sweep: 0.32, roll: 0.3 });
  kit.marquee(name, board(name, '#4c120e'), 3.8, 0.95, { y: 3.42, z: d / 2 + 0.6, rx: 0.08 }, 0.27);
  for (const s of [-1, 1]) {
    kit.bar([s * 1.6, 2.9, d / 2 + 0.42], [s * 1.6, 3.6, d / 2 + 0.42], 0.025, DARKWOOD);
    lantern(kit, s * (w / 2 - 0.1), 2.8, d / 2 + 0.4, 0.42, undefined, 0.08);
    lantern(kit, s * 1.3, 2.75, 0.2, 0.36, 0xf0a52a, 0.06);
  }
  const x = STALL.first + index * STALL.step,
    z = side * STALL.row;
  if (!open) solid(x, z, w, d);
  else solid(x, z + side * 0.5, w, d - 1);
}

/** Goods set out along the counter: a sheet-metal tray with a lip. */
function tray(kit: Kit, x: number, y: number, z: number, w: number, d: number, color = STEEL) {
  kit.box(w, 0.012, d, color, x, y, z, {}, 'gloss');
  for (const s of [-1, 1]) {
    kit.box(w, 0.035, 0.012, color, x, y + 0.015, z + (s * d) / 2, {}, 'gloss');
    kit.box(0.012, 0.035, d, color, x + (s * w) / 2, y + 0.015, z, {}, 'gloss');
  }
}
function pot(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  color: number,
  inside: number,
) {
  kit.lathe(
    [
      [r * 0.7, 0],
      [r, h * 0.25],
      [r * 0.95, h * 0.8],
      [r * 1.06, h],
      [r * 0.9, h * 0.97],
    ],
    color,
    { x, y, z },
    'gloss',
    18,
  );
  kit.cyl(r * 0.92, r * 0.92, 0.01, inside, x, y + h * 0.88, z, 18, 'gloss');
}
function stove(kit: Kit, x: number, z: number) {
  kit.box(0.7, 0.72, 0.6, 0x5c6167, x, 0.36, z, {}, 'gloss');
  kit.cyl(0.2, 0.2, 0.05, IRON, x, 0.74, z, 12);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.28;
    kit.cyl(
      0.001,
      0.018,
      0.07,
      0x5fb4ff,
      x + Math.cos(a) * 0.15,
      0.8,
      z + Math.sin(a) * 0.15,
      5,
      'glow',
    );
  }
}

function foodStall(site: Site, id: string, name: string, index: number) {
  const { kit, fine } = site;
  const front = STALL.depth / 2 - 0.33,
    top = 0.99;
  const rng = seededRandom(300 + index);
  const row = (n: number, x0: number, x1: number, each: (x: number, i: number) => void) => {
    for (let i = 0; i < n; i++) each(x0 + ((x1 - x0) * i) / Math.max(1, n - 1), i);
  };
  const goods: Record<string, () => void> = {
    tanghulu: () => {
      // The straw pole every seller carries, bristling with sticks, and a pan of syrup.
      for (const x of [-1.75, 1.85]) {
        kit.cyl(0.03, 0.03, 1.5, BAMBOO, x, top + 0.6, front - 0.1, 8, 'wood');
        kit.cyl(0.14, 0.14, 0.72, 0xd0a857, x, top + 0.85, front - 0.1, 14, 'cloth');
        for (const y of [0.52, 0.85, 1.18])
          fine.ring(0.143, 0.012, RED, { x, y: top + y, z: front - 0.1 }, 'cloth', 6.284, 14);
        for (let i = 0; i < 20; i++) {
          const a = i * 2.4;
          fine.in(
            {
              x: x + Math.cos(a) * 0.13,
              y: top + 0.56 + i * 0.031,
              z: front - 0.1 + Math.sin(a) * 0.13,
              ry: -a,
            },
            () => fine.in({ rz: -0.95 }, () => tanghulu(fine)),
          );
        }
      }
      tray(fine, 0.1, top, front - 0.02, 2.3, 0.5);
      row(9, -0.85, 1.05, (x, i) =>
        fine.in(
          { x, y: top + 0.03, z: front + 0.2, rx: -Math.PI / 2 + 0.05, rz: (i % 3) * 0.03 },
          () => tanghulu(fine),
        ),
      );
      stove(kit, -0.9, 0.05);
      pot(fine, -0.9, 0.8, 0.05, 0.27, 0.13, 0xb87333, 0xc98a2a);
      pot(fine, 1.1, top, front - 0.36, 0.2, 0.12, BAMBOO, 0x5a1010);
      for (let i = 0; i < 26; i++)
        haw(
          fine,
          1.1 + Math.cos(i * 2.4) * 0.033 * Math.sqrt(i),
          top + 0.115 + (1 - i / 26) * 0.03,
          front - 0.36 + Math.sin(i * 2.4) * 0.033 * Math.sqrt(i),
        );
    },
    jianbing: () => {
      // The round griddle with a crepe on it, batter, eggs, scallions and sauce.
      kit.cyl(0.46, 0.5, 0.2, 0x4a4d50, -1.35, top + 0.06, front - 0.06, 28, 'gloss');
      kit.cyl(0.44, 0.44, 0.03, 0x1c1d1f, -1.35, top + 0.17, front - 0.06, 32, 'gloss');
      fine.cyl(0.38, 0.38, 0.006, 0xe3b661, -1.35, top + 0.19, front - 0.06, 32, 'crust');
      fine.lathe(
        [
          [0.3, 0],
          [0.2, 0.004],
          [0.01, 0.004],
        ],
        0xf0c23e,
        { x: -1.32, y: top + 0.194, z: front - 0.04 },
        'dough',
        18,
      );
      for (let i = 0; i < 44; i++) {
        const a = i * 2.4,
          r = 0.047 * Math.sqrt(i);
        fine.bead(
          0.009,
          i % 4 ? 0x4c8f34 : 0x20150f,
          -1.35 + Math.cos(a) * r,
          top + 0.2,
          front - 0.06 + Math.sin(a) * r,
          'matt',
          0.5,
        );
      }
      fine.bar(
        [-1.05, top + 0.21, front - 0.02],
        [-0.72, top + 0.3, front + 0.16],
        0.01,
        BAMBOO,
        'wood',
      );
      fine.box(0.02, 0.012, 0.3, BAMBOO, -1.08, top + 0.205, front - 0.04, { ry: 0.5 }, 'wood');
      pot(fine, -0.45, top, front - 0.1, 0.16, 0.17, PORCELAIN, 0xecd9a6);
      pot(fine, -0.05, top, front - 0.1, 0.11, 0.12, PORCELAIN, 0x5a1c10);
      pot(fine, 0.24, top, front - 0.1, 0.11, 0.12, PORCELAIN, 0x4c8f34);
      for (let i = 0; i < 14; i++)
        fine.ball(
          0.029,
          i % 3 ? 0xe2b48a : 0xf1dcc0,
          0.62 + (i % 5) * 0.07,
          top + 0.03 + Math.floor(i / 10) * 0.045,
          front - 0.18 + (Math.floor(i / 5) % 2) * 0.075,
          'dough',
          1.25,
        );
      row(5, 1.25, 2.15, (x, i) =>
        fine.in({ x, y: top + 0.11, z: front + 0.02 - (i % 2) * 0.12, ry: 0.3 }, () =>
          jianbing(fine),
        ),
      );
    },
    xiaolongbao: () => {
      stove(kit, -1.4, 0.3);
      for (const [x, z, n, r] of [
        [-1.4, 0.3, 5, 0.31],
        [1.55, front - 0.06, 4, 0.27],
        [0.9, front - 0.1, 3, 0.27],
      ] as const) {
        const y = x < -1 ? 0.8 : top;
        for (let i = 0; i < n; i++) fine.in({ x, y: y + i * 0.105, z }, () => basket(fine, r, 0.1));
        if (x === 0.9)
          for (let k = 0; k < 8; k++) {
            const a = (k / 7) * 6.283,
              q = k === 7 ? 0 : r * 0.62;
            soupDumpling(
              fine,
              x + Math.cos(a) * q,
              y + (n - 1) * 0.105 + 0.035,
              z + Math.sin(a) * q,
              0.05,
            );
          }
        else fine.in({ x, y: y + n * 0.105, z }, () => lid(fine, r));
      }
      // Open baskets to choose from, vinegar and ginger.
      row(3, -0.75, 0.25, (x) => {
        fine.in({ x, y: top, z: front + 0.1 }, () => basket(fine, 0.17, 0.06));
        for (let k = 0; k < 6; k++) {
          const a = k * 1.2566,
            q = k === 5 ? 0 : 0.1;
          soupDumpling(fine, x + Math.cos(a) * q, top + 0.03, front + 0.1 + Math.sin(a) * q, 0.034);
        }
      });
      for (const x of [-0.5, -0.02]) {
        fine.lathe(
          [
            [0.035, 0],
            [0.045, 0.05],
            [0.04, 0.12],
            [0.014, 0.17],
            [0.016, 0.2],
          ],
          0x2a100a,
          { x, y: top, z: front - 0.22 },
          'gloss',
          14,
        );
        fine.in({ x: x + 0.2, y: top, z: front - 0.2 }, () => plate(fine, 0.07));
      }
    },
    baozi: () => {
      stove(kit, -1.4, 0.3);
      for (let i = 0; i < 4; i++)
        fine.in({ x: -1.4, y: 0.8 + i * 0.14, z: 0.3 }, () => basket(fine, 0.36, 0.135));
      fine.in({ x: -1.4, y: 1.36, z: 0.3 }, () => lid(fine, 0.36));
      for (const [x, n] of [
        [-0.45, 1],
        [0.5, 2],
        [1.5, 3],
      ] as const) {
        for (let i = 0; i < n; i++)
          fine.in({ x, y: top + i * 0.12, z: front - 0.03 }, () => basket(fine, 0.36, 0.115));
        const y = top + (n - 1) * 0.12 + 0.045;
        for (let k = 0; k < 9; k++) {
          const a = (k / 8) * 6.283,
            q = k === 8 ? 0 : 0.225;
          bun(fine, x + Math.cos(a) * q, y, front - 0.03 + Math.sin(a) * q, 0.075);
        }
      }
    },
    skewers: () => {
      // A long trough of charcoal with skewers across it.
      kit.box(2.5, 0.05, 0.42, 0x33373b, -0.75, top + 0.1, front - 0.02, {}, 'gloss');
      for (const s of [-1, 1]) {
        kit.box(2.5, 0.2, 0.025, 0x3d4247, -0.75, top + 0.18, front - 0.02 + s * 0.2, {}, 'gloss');
        for (const e of [-1, 1])
          kit.cyl(0.02, 0.02, 0.12, IRON, -0.75 + e * 1.15, top + 0.05, front + s * 0.16, 6);
      }
      for (let i = 0; i < 90; i++)
        fine.bead(
          0.03 + rng() * 0.02,
          0x2a2624,
          -1.95 + rng() * 2.4,
          top + 0.15,
          front - 0.18 + rng() * 0.32,
          'matt',
          0.8,
        );
      for (let i = 0; i < 60; i++)
        fine.bead(
          0.017 + rng() * 0.012,
          i % 3 ? 0xff5a1a : 0xffa23a,
          -1.95 + rng() * 2.4,
          top + 0.175,
          front - 0.18 + rng() * 0.32,
          'glow',
        );
      row(17, -1.88, 0.36, (x, i) =>
        fine.in({ x, y: top + 0.3, z: front + 0.24, rx: -Math.PI / 2, ry: i * 0.7 }, () =>
          skewer(fine),
        ),
      );
      tray(fine, 1.5, top, front, 1.1, 0.5);
      row(9, 1.08, 1.92, (x, i) =>
        fine.in(
          { x, y: top + 0.03 + (i % 2) * 0.02, z: front + 0.22, rx: -Math.PI / 2 + 0.03 },
          () => skewer(fine),
        ),
      );
      for (const [x, c] of [
        [0.7, 0xa8301a],
        [0.84, 0x9a6a2c],
        [0.98, 0xf2ecdc],
      ] as const)
        fine.cyl(0.05, 0.045, 0.1, c, x, top + 0.05, front - 0.22, 14, 'gloss');
    },
    noodles: () => {
      stove(kit, -1.5, 0.25);
      pot(kit, -1.5, 0.78, 0.25, 0.36, 0.4, STEEL, 0xe6d9a8);
      row(4, -0.75, 1.05, (x) => fine.in({ x, y: top, z: front + 0.06 }, () => noodleBowl(fine)));
      // Pulled noodles over a rail to dry, and flour on the board.
      fine.bar([-0.9, 2.2, front - 0.55], [1.7, 2.2, front - 0.55], 0.018, BAMBOO, 'wood');
      for (let i = 0; i < 72; i++) {
        const x = -0.8 + i * 0.034,
          l = 0.62 + rng() * 0.12;
        fine.tube(
          [
            [x, 2.2 - l, front - 0.5],
            [x + 0.005, 2.2, front - 0.52],
            [x, 2.225, front - 0.55],
            [x - 0.005, 2.2, front - 0.58],
            [x, 2.2 - l * 0.95, front - 0.6],
          ],
          0.0055,
          0xf0dfae,
          'dough',
          8,
          false,
          4,
        );
      }
      fine.box(0.8, 0.03, 0.5, 0xb98a56, 1.8, top + 0.015, front, {}, 'wood');
      for (let i = 0; i < 4; i++)
        fine.ball(
          0.07,
          0xf0e4c4,
          1.6 + (i % 2) * 0.2,
          top + 0.08,
          front - 0.1 + Math.floor(i / 2) * 0.18,
          'dough',
          0.75,
        );
      for (let i = 0; i < 6; i++)
        fine.lathe(
          [
            [0.04, 0],
            [0.09, 0.03],
            [0.1, 0.06],
          ],
          PORCELAIN,
          { x: -1, y: top + i * 0.022, z: front - 0.2 },
          'china',
          16,
        );
    },
    mooncake: () => {
      // Tiered lacquer trays, boxes with ribbons, and one cut open to show the yolk.
      for (let t = 0; t < 3; t++) {
        const y = top + t * 0.15,
          z = front + 0.14 - t * 0.19;
        fine.box(2.9, 0.02, 0.18, LACQUER, -0.75, y + 0.01, z, {}, 'gloss');
        fine.box(2.92, 0.03, 0.012, GILT, -0.75, y + 0.02, z + 0.09, {}, 'gloss');
        if (t) fine.box(2.8, 0.13, 0.02, 0x5a1611, -0.75, y - 0.07, z + 0.02, {}, 'gloss');
        row(19, -2.1, 0.6, (x, i) => mooncake(fine, x, y + 0.021, z, 0.058, 0, (i + t) % 6 === 5));
      }
      for (let i = 0; i < 7; i++) {
        const x = 1.15 + (i % 3) * 0.36,
          y = top + 0.07 + Math.floor(i / 3) * 0.14;
        fine.box(
          0.32,
          0.13,
          0.3,
          [LACQUER, 0x173a5c, 0x1f5a40][i % 3]!,
          x,
          y,
          front - 0.08,
          {},
          'gloss',
        );
        fine.box(0.33, 0.135, 0.03, GILT, x, y, front - 0.08, {}, 'gloss');
        fine.box(0.03, 0.135, 0.31, GILT, x, y, front - 0.08, {}, 'gloss');
      }
      fine.in({ x: 0.92, y: top, z: front + 0.16 }, () => plate(fine, 0.09));
      mooncake(fine, 0.92, top + 0.012, front + 0.16, 0.05, 1);
    },
    sugardragon: () => {
      // The marble slab the sugar is poured on, a spinner to choose by, and a rack of beasts.
      fine.box(1.15, 0.05, 0.6, 0xe9e5dc, -0.4, top + 0.025, front - 0.02, {}, 'china');
      fine.in({ x: -0.75, y: top + 0.055, z: front + 0.2, rx: -Math.PI / 2 }, () =>
        sugarDragon(fine),
      );
      pot(fine, 0.42, top, front - 0.12, 0.13, 0.12, 0xb87333, 0xb5651a);
      fine.bar(
        [0.42, top + 0.1, front - 0.12],
        [0.72, top + 0.3, front - 0.02],
        0.008,
        0xb87333,
        'gloss',
      );
      fine.cyl(0.33, 0.33, 0.03, 0xf0dcae, -1.7, top + 0.05, front - 0.02, 28, 'wood');
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 6.283;
        fine.bar(
          [-1.7, top + 0.07, front - 0.02],
          [-1.7 + Math.cos(a) * 0.32, top + 0.07, front - 0.02 + Math.sin(a) * 0.32],
          0.004,
          RED,
        );
        fine.bead(
          0.025,
          FLAGS[i % 7]!,
          -1.7 + Math.cos(a + 0.26) * 0.24,
          top + 0.07,
          front - 0.02 + Math.sin(a + 0.26) * 0.24,
          'gloss',
          0.4,
        );
      }
      fine.box(0.42, 0.012, 0.03, IRON, -1.7, top + 0.09, front - 0.02, { ry: 0.6 }, 'gloss');
      kit.box(1.5, 0.12, 0.3, 0xd0a857, 1.55, top + 0.06, front - 0.02, {}, 'wood');
      row(6, 0.95, 2.15, (x, i) =>
        fine.in({ x, y: top + 0.08, z: front + 0.02 - (i % 2) * 0.1 }, () => sugarDragon(fine)),
      );
    },
    candyfloss: () => {
      kit.cyl(0.5, 0.42, 0.2, 0xe7edf0, -1.2, top + 0.1, front - 0.12, 26, 'gloss');
      kit.ring(0.5, 0.03, STEEL, { x: -1.2, y: top + 0.2, z: front - 0.12 }, 'gloss');
      kit.ring(0.36, 0.085, 0xffb4d6, { x: -1.2, y: top + 0.2, z: front - 0.12 });
      kit.cyl(0.07, 0.09, 0.13, STEEL, -1.2, top + 0.24, front - 0.12, 12, 'gloss');
      kit.box(2.7, 0.14, 0.4, 0xd0a857, 0.95, top + 0.07, front - 0.1, {}, 'wood');
      const colors = [0xff9fcb, 0xffe08a, 0xc9a6ff, 0xffc2a0];
      for (let i = 0; i < 9; i++)
        floss(
          fine,
          -0.15 + (i % 5) * 0.55 + (i > 4 ? 0.27 : 0),
          top + 0.08 + (i > 4 ? 0.12 : 0),
          front - 0.02 - (i > 4 ? 0.2 : 0),
          colors[i % 4],
        );
    },
    chiya: () => {
      stove(kit, -1.5, 0.3);
      // Kettles of iron and copper, one of them on the fire.
      for (const [x, y, z, k, c] of [
        [-1.5, 0.8, 0.3, 1.35, 0xb87333],
        [-0.6, top, front - 0.14, 1, IRON],
        [-0.1, top, front - 0.18, 0.85, 0xb87333],
      ] as const)
        kit.in({ x, y, z, sx: k, sy: k, sz: k }, () => {
          kit.lathe(
            [
              [0.1, 0],
              [0.17, 0.03],
              [0.2, 0.1],
              [0.17, 0.18],
              [0.085, 0.235],
              [0.08, 0.25],
              [0.02, 0.28],
            ],
            c,
            {},
            'gloss',
            28,
          );
          kit.ball(0.02, IRON, 0, 0.29, 0, 'gloss');
          for (const h of [0.06, 0.15]) fine.ring(0.19, 0.005, GILT, { y: h }, 'gloss', 6.284, 28);
          kit.tube(
            [
              [0.17, 0.07, 0],
              [0.25, 0.11, 0],
              [0.28, 0.2, 0],
              [0.32, 0.22, 0],
            ],
            0.02,
            c,
            'gloss',
            14,
            false,
            8,
          );
          kit.tube(
            [
              [-0.14, 0.2, 0],
              [-0.12, 0.36, 0],
              [0, 0.41, 0],
              [0.12, 0.36, 0],
              [0.14, 0.2, 0],
            ],
            0.011,
            IRON,
            'gloss',
            18,
            false,
            6,
          );
        });
      for (let i = 0; i < 14; i++)
        fine.in({ x: 0.4 + (i % 7) * 0.2, y: top, z: front + 0.12 - Math.floor(i / 7) * 0.2 }, () =>
          teacup(fine, i < 9 ? 1 : 0),
        );
      fine.in({ x: 2.1, y: top, z: front }, () => teaSet(fine));
      // Bricks of tea in paper, and caddies.
      for (let i = 0; i < 5; i++)
        fine.cyl(
          0.13,
          0.13,
          0.04,
          i % 2 ? 0xe6d9b8 : 0xd9c79a,
          -2.15,
          top + 0.02 + i * 0.041,
          front,
          20,
          'cloth',
        );
    },
  };
  kit.in(stallPlace(index, 1), () => {
    shell(site, index, 1, name);
    goods[id]!();
    // A shelf of jars at the back, and the price.
    for (const y of [1.25, 1.85]) {
      kit.box(4.4, 0.05, 0.32, WOOD, 0, y, -1.7, {}, 'wood');
      for (let i = 0; i < 12; i++) {
        const c = PRODUCE[(i + index + (y > 1.5 ? 2 : 0)) % PRODUCE.length]!;
        fine.lathe(
          [
            [0.055, 0],
            [0.085, 0.05],
            [0.085, 0.14],
            [0.05, 0.19],
          ],
          c,
          { x: -2 + i * 0.36, y: y + 0.025, z: -1.7 },
          'gloss',
          12,
        );
        fine.cyl(
          0.052,
          0.056,
          0.03,
          i % 2 ? RED : 0xe2d2a6,
          -2 + i * 0.36,
          y + 0.225,
          -1.7,
          12,
          'cloth',
        );
      }
    }
    const price = FOODS[index]!;
    fine.sign(
      `price ${price.id}`,
      (g, w, h) => {
        g.fillStyle = '#2a120d';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#b98a50';
        g.lineWidth = 12;
        g.strokeRect(6, 6, w - 12, h - 12);
        lettering(
          g,
          `${price.name}  $${price.price}`,
          w / 2,
          h / 2,
          48,
          w - 60,
          '#fdf6df',
          '#120605',
        );
      },
      1.2,
      0.3,
      { x: -1.75, y: 0.55, z: STALL.depth / 2 - 0.05 },
    );
  });
}

function gameStall(site: Site, id: string, name: string, index: number) {
  const { kit, fine } = site;
  const front = STALL.depth / 2 - 0.33;
  const open = id === 'striker' || id === 'hoops';
  kit.in(stallPlace(index, -1), () => {
    shell(site, index, -1, name, open);
    // Prizes hung under the roof: what everyone is really playing for.
    if (id !== 'striker')
      for (let i = 0; i < 6; i++)
        fine.in({ x: -2.1 + i * 0.84, y: 2.18, z: -1.5, ry: Math.PI + (i % 3) * 0.25 }, () =>
          plush(
            fine,
            0.38,
            [0xb47a45, 0xe58fb0, 0x79b4dd, 0xf0d070, 0xa98bd6, 0xf4f1ea][i]!,
            CREAM,
            [0xb47a45, 0xe58fb0, 0x79b4dd, 0xf0d070, 0xa98bd6, 0x23252b][i]!,
          ),
        );
    if (id === 'balloons') {
      kit.box(3.9, 1.5, 0.08, 0x2f5fa8, 0, 1.55, -1.72);
      for (let i = 0; i < 5; i++) kit.box(3.9, 0.04, 0.1, CREAM, 0, 0.82 + i * 0.36, -1.7);
    }
    if (id === 'cans') {
      kit.box(3.2, 0.95, 0.5, 0x3a6a4a, 0, 0.475, -1);
      kit.box(3.4, 0.06, 0.6, WOOD, 0, 0.98, -1);
      kit.box(4.6, 1.8, 0.05, 0x27324a, 0, 1.6, -1.8, {}, 'cloth');
    }
    if (id === 'rings') {
      kit.box(3.4, 0.6, 1.5, 0x7b3f98, 0, 0.3, -0.75);
      kit.box(3.5, 0.05, 1.6, CREAM, 0, 0.62, -0.75);
    }
    if (id === 'moles') {
      kit.box(3.1, 0.75, 1.3, 0xd98a2b, 0, 0.375, -0.1);
      kit.box(3.2, 0.06, 1.4, 0x5e8f3c, 0, 0.78, -0.1);
    }
    if (id === 'ducks') {
      kit.box(3.9, 0.62, 1.9, 0x2b7fb8, 0, 0.31, -0.35);
      for (const s of [-1, 1]) {
        kit.box(3.96, 0.14, 0.1, CREAM, 0, 0.67, -0.35 + s * 0.95);
        kit.box(0.1, 0.14, 1.96, CREAM, s * 1.93, 0.67, -0.35);
      }
    }
    if (id === 'hoohey') {
      // The cloth: six painted squares.
      SIGNS.forEach((sign, i) =>
        fine.sign(`sign ${sign}`, (g, w, h) => signFace(g, w, h, i), 0.62, 0.34, {
          x: -1.24 + (i % 3) * 0.66 + 0.58,
          y: 1.002,
          z: front - 0.17 + (i < 3 ? -0.17 : 0.19),
          rx: -Math.PI / 2,
        }),
      );
    }
  });
}
/** One of hoo hey how's six signs, brushed big: fish, prawn, crab, rooster, gourd and coin. */
export function signFace(g: CanvasRenderingContext2D, w: number, h: number, index: number) {
  g.fillStyle = index % 2 ? '#f6e3b8' : '#fff6e0';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#8c1d18';
  g.lineWidth = h * 0.05;
  g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h * 0.9);
  const color = ['#1d5c8c', '#c8402a', '#a8231f', '#b5451c', '#3c7d3a', '#b8841c'][index]!;
  g.fillStyle = g.strokeStyle = color;
  g.lineCap = g.lineJoin = 'round';
  const x = w / 2,
    y = h / 2,
    s = h * 0.36;
  const oval = (a: number, b: number, rx: number, ry: number, turn = 0) => {
    g.beginPath();
    g.ellipse(x + a * s, y + b * s, rx * s, ry * s, turn, 0, Math.PI * 2);
    g.fill();
  };
  const shape = (...points: (readonly [number, number])[]) => {
    g.beginPath();
    points.forEach(([a, b], i) =>
      i ? g.lineTo(x + a * s, y + b * s) : g.moveTo(x + a * s, y + b * s),
    );
    g.closePath();
    g.fill();
  };
  const stroke = (width: number, ...points: (readonly [number, number])[]) => {
    g.lineWidth = width * s;
    g.beginPath();
    const [first, ...rest] = points;
    g.moveTo(x + first![0] * s, y + first![1] * s);
    for (let i = 0; i < rest.length; i += 2) {
      const c = rest[i]!,
        e = rest[i + 1] ?? c;
      g.quadraticCurveTo(x + c[0] * s, y + c[1] * s, x + e[0] * s, y + e[1] * s);
    }
    g.stroke();
  };
  const eye = (a: number, b: number, r = 0.09) => {
    g.fillStyle = '#fff6e0';
    oval(a, b, r, r);
    g.fillStyle = '#17130f';
    oval(a, b, r * 0.5, r * 0.5);
    g.fillStyle = color;
  };
  if (index === 0) {
    oval(0.1, 0, 1, 0.52);
    shape([-0.7, 0], [-1.5, -0.62], [-1.25, 0], [-1.5, 0.62]);
    shape([-0.2, -0.45], [0.25, -0.92], [0.5, -0.4]);
    shape([-0.1, 0.45], [0.1, 0.85], [0.35, 0.42]);
    g.strokeStyle = '#f6e3b8';
    for (let r = 0; r < 3; r++)
      for (let k = 0; k < 3; k++)
        stroke(
          0.05,
          [-0.4 + k * 0.3, -0.28 + r * 0.24],
          [-0.22 + k * 0.3, -0.16 + r * 0.24],
          [-0.4 + k * 0.3, -0.04 + r * 0.24],
        );
    eye(0.76, -0.12, 0.12);
  } else if (index === 1) {
    for (let i = 0; i < 7; i++) {
      const a = -0.5 + i * 0.44;
      oval(
        Math.cos(a) * 0.62 - 0.1,
        Math.sin(a) * 0.62,
        0.34 - i * 0.03,
        0.27 - i * 0.022,
        a + 1.57,
      );
      stroke(
        0.05,
        [Math.cos(a) * 0.4 - 0.1, Math.sin(a) * 0.4],
        [Math.cos(a) * 0.1 - 0.1, Math.sin(a) * 0.2 + 0.1],
      );
    }
    shape([-0.72, 0.4], [-1.25, 0.1], [-1.05, 0.5], [-1.3, 0.85], [-0.66, 0.66]);
    stroke(0.05, [0.4, -0.6], [1.2, -1.2], [1.5, -0.2]);
    stroke(0.05, [0.35, -0.6], [0.2, -1.2], [1.2, -1.05]);
    eye(0.42, -0.5);
  } else if (index === 2) {
    oval(0, 0.12, 0.8, 0.52);
    for (const e of [-1, 1]) {
      for (let k = 0; k < 3; k++)
        stroke(
          0.1,
          [e * 0.6, 0.15 + k * 0.17],
          [e * 1.2, -0.05 + k * 0.25],
          [e * 1.35, 0.55 + k * 0.2],
        );
      stroke(0.14, [e * 0.6, -0.15], [e * 1.2, -0.25], [e * 1.05, -0.65]);
      oval(e * 1, -0.82, 0.3, 0.22, e * -0.8);
      g.fillStyle = '#fff6e0';
      shape([e * 0.95, -1.15], [e * 1.02, -0.8], [e * 1.2, -1.05]);
      g.fillStyle = color;
      stroke(0.06, [e * 0.22, -0.3], [e * 0.24, -0.5]);
      eye(e * 0.24, -0.56, 0.11);
    }
  } else if (index === 3) {
    oval(-0.05, 0.2, 0.62, 0.46, -0.25);
    oval(0.5, -0.38, 0.27, 0.3);
    shape([0.05, 0], [0.3, -0.6], [0.75, -0.3], [0.5, 0.35]);
    for (let k = 0; k < 4; k++)
      stroke(
        0.13,
        [-0.5, 0.1],
        [-1 - k * 0.06, -0.9 + k * 0.3],
        [-1.25 + k * 0.04, -0.2 + k * 0.25],
      );
    g.fillStyle = '#c8201a';
    for (const [a, b] of [
      [0.36, -0.72],
      [0.52, -0.8],
      [0.67, -0.7],
      [0.72, -0.08],
    ] as const)
      oval(a, b, 0.11, 0.14);
    g.fillStyle = '#d99a1c';
    shape([0.72, -0.48], [1.02, -0.35], [0.72, -0.26]);
    g.strokeStyle = '#d99a1c';
    for (const a of [-0.1, 0.15]) {
      stroke(0.07, [a, 0.6], [a, 0.95]);
      stroke(0.06, [a - 0.14, 1], [a, 0.92], [a + 0.18, 1]);
    }
    eye(0.56, -0.42);
  } else if (index === 4) {
    oval(0, 0.45, 0.6, 0.55);
    oval(0, -0.32, 0.37, 0.36);
    stroke(0.09, [0, -0.65], [0.05, -1], [0.3, -1.02]);
    g.fillStyle = '#c8201a';
    g.fillRect(x - 0.42 * s, y - 0.06 * s, 0.84 * s, 0.14 * s);
    g.strokeStyle = '#c8201a';
    stroke(0.06, [0.36, 0], [0.8, 0.1], [0.78, 0.6]);
    g.fillStyle = '#8dbb6a';
    oval(-0.2, 0.3, 0.1, 0.22, 0.4);
  } else {
    oval(0, 0, 0.92, 0.92);
    g.strokeStyle = '#fff0c0';
    g.lineWidth = 0.06 * s;
    g.beginPath();
    g.arc(x, y, 0.78 * s, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#fff6e0';
    g.fillRect(x - 0.24 * s, y - 0.24 * s, 0.48 * s, 0.48 * s);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${0.38 * s}px serif`;
    [...'招财进宝'].forEach((c, i) =>
      g.fillText(c, x + [0, 0, 0.5, -0.5][i]! * s, y + [-0.5, 0.52, 0, 0][i]! * s),
    );
  }
}

function prizeStall({ kit, fine, solid }: Site) {
  const { x, z } = PRIZE_STALL;
  kit.in({ x, z }, () => {
    kit.box(6, 0.95, 0.7, LACQUER, 0, 0.475, 1.65, {}, 'gloss');
    kit.box(6.2, 0.07, 0.9, GOLD, 0, 0.98, 1.65, {}, 'gloss');
    kit.box(6, 2.9, 0.08, 0x5b3420, 0, 1.45, -1.9, {}, 'wood');
    for (const s of [-1, 1]) kit.box(0.08, 2.9, 3.6, 0x5b3420, s * 3, 1.45, -0.1, {}, 'wood');
    kit.canopy(6.8, 4.8, 1.2, [GLAZE, LACQUER], 2.9);
    for (const a of [-1, 1])
      for (const b of [-1, 1]) column(kit, a * 2.95, b * 1.75 - 0.05, 2.9, 0.1);
    kit.marquee('PRIZES', board('PRIZES', '#5c1410'), 4.6, 1.15, { y: 3.75, z: 2.5 }, 0.27);
    for (let shelf = 0; shelf < 3; shelf++) {
      kit.box(5.8, 0.05, 0.6, WOOD, 0, 0.75 + shelf * 0.72, -1.5);
      for (let i = 0; i < 8; i++) {
        const c = [0xb47a45, 0xf4f1ea, 0xe58fb0, 0x79b4dd, 0xf0d070][(i + shelf * 2) % 5]!;
        fine.in({ x: -2.5 + i * 0.71, y: 0.78 + shelf * 0.72, z: -1.45, ry: Math.PI }, () =>
          plush(fine, i % 3 === 1 ? 0.6 : 0.42, c, CREAM, c === 0xf4f1ea ? 0x23252b : c),
        );
      }
    }
    for (let i = 0; i < 7; i++) {
      balloon(
        fine,
        2.3 + Math.cos(i * 0.9) * 0.3,
        2.95 + (i % 3) * 0.24,
        1.9 + Math.sin(i * 0.9) * 0.3,
        FLAGS[i]!,
      );
      fine.bar(
        [2.3, 1, 1.7],
        [2.3 + Math.cos(i * 0.9) * 0.3, 2.95 + (i % 3) * 0.24, 1.9 + Math.sin(i * 0.9) * 0.3],
        0.004,
        CREAM,
        'matt',
        3,
      );
    }
    kit.bulb(-1.6, 2.6, 0.6, 0xffc980, 0, 0.4);
    kit.bulb(1.6, 2.6, 0.6, 0xffc980, 0, 0.4);
  });
  solid(x, z + 0.05, 6.2, 4.1);
}
function rocketStall({ kit, fine, solid }: Site) {
  const { x, z } = ROCKET_STALL;
  kit.in({ x, z }, () => {
    kit.box(4.6, 0.95, 0.7, LACQUER, 0, 0.475, 1.65, {}, 'gloss');
    kit.box(4.8, 0.07, 0.9, RED, 0, 0.98, 1.65);
    kit.box(4.6, 2.8, 0.08, 0x5b3420, 0, 1.4, -1.6, {}, 'wood');
    kit.canopy(5.4, 4.4, 1.1, [0x2c5a86, LACQUER], 2.85);
    for (const a of [-1, 1]) for (const b of [-1, 1]) column(kit, a * 2.25, b * 1.7, 2.85, 0.09);
    kit.marquee('FIREWORKS', board('FIREWORKS', '#5c1410'), 4, 1, { y: 3.6, z: 2.35 }, 0.27);
    for (let i = 0; i < 22; i++) {
      const c = FLAGS[i % 7]!;
      fine.in(
        { x: -1.9 + (i % 11) * 0.36, y: 1.02, z: 1.5 + Math.floor(i / 11) * 0.28, rx: -0.12 },
        () => {
          fine.cyl(0.035, 0.035, 0.26, c, 0, 0.3, 0, 10);
          fine.cyl(0.002, 0.045, 0.1, i % 2 ? GOLD : CREAM, 0, 0.48, 0, 10);
          fine.cyl(0.006, 0.006, 0.5, 0xcfae78, 0.036, 0.22, 0, 5);
        },
      );
    }
    for (let i = 0; i < 9; i++)
      fine.box(
        0.36,
        0.26,
        0.26,
        FLAGS[(i + 2) % 7]!,
        -1.7 + (i % 5) * 0.8,
        0.15 + (i > 4 ? 0.27 : 0),
        -1.1,
      );
  });
  solid(x, z + 0.2, 4.8, 3.9);
}

// ----- the open spaces ---------------------------------------------------------------------

/** A slatted bench to sit two on, facing +z. */
function bench(site: Site, x: number, z: number, ry: number) {
  const { kit } = site;
  kit.in({ x, z, ry }, () => {
    for (let i = 0; i < 4; i++) kit.box(1.7, 0.035, 0.09, 0xa8703c, 0, 0.45, -0.17 + i * 0.12);
    for (let i = 0; i < 3; i++)
      kit.box(1.7, 0.09, 0.03, 0xa8703c, 0, 0.62 + i * 0.13, -0.27 - i * 0.02);
    for (const s of [-1, 1]) {
      kit.tube(
        [
          [s * 0.76, 0, 0.2],
          [s * 0.76, 0.42, 0.2],
          [s * 0.76, 0.43, -0.2],
          [s * 0.76, 0.98, -0.34],
        ],
        0.024,
        0x24463f,
        'matt',
        14,
      );
      kit.bar([s * 0.76, 0.43, -0.2], [s * 0.76, 0, -0.3], 0.024, 0x24463f);
      kit.tube(
        [
          [s * 0.76, 0.43, 0.2],
          [s * 0.76, 0.66, 0.16],
          [s * 0.76, 0.66, -0.24],
        ],
        0.02,
        0x24463f,
        'matt',
        8,
      );
    }
  });
  site.solid(x, z, 1.1, 1.1, 0.5);
  // Sitters look the way the bench does; a figure at angle a looks along (−sin a, −cos a).
  for (const s of [-0.42, 0.42])
    site.seats.push({
      x: x + Math.cos(ry) * s + Math.sin(ry) * 0.02,
      z: z - Math.sin(ry) * s + Math.cos(ry) * 0.02,
      angle: ry + Math.PI,
      table: false,
    });
}
function flowerBed(kit: Kit, x: number, z: number, r: number, seed: number) {
  const rng = seededRandom(seed);
  kit.ring(r, 0.09, 0xb9a68a, { x, z, y: 0.09 }, 'matt', 6.284, 24);
  kit.cyl(r, r, 0.12, 0x5a3f2a, x, 0.06, z, 24);
  for (let i = 0; i < r * r * 46; i++) {
    const a = rng() * 6.28,
      q = Math.sqrt(rng()) * (r - 0.12),
      h = 0.2 + rng() * 0.16;
    const px = x + Math.cos(a) * q,
      pz = z + Math.sin(a) * q;
    kit.cyl(0.004, 0.07, h, 0x4c8a3a, px, 0.1 + h / 2, pz, 4);
    kit.bead(
      0.055,
      [0xf7d6e0, 0xf08fb0, 0xd8486e, 0xb8263f, 0xf4c9d6][Math.floor((q / r) * 5)]!,
      px,
      0.12 + h,
      pz,
      'matt',
      0.7,
    );
  }
}
function plaza(site: Site) {
  const { kit, fine, solid } = site;
  // Three basins, the water itself moving elsewhere (see Fairground).
  const stone = 0xd9cbb0,
    shade = 0xbfae90;
  kit.lathe(
    [
      [FOUNTAIN, 0],
      [FOUNTAIN, 0.42],
      [FOUNTAIN + 0.14, 0.46],
      [FOUNTAIN + 0.14, 0.58],
      [FOUNTAIN - 0.3, 0.6],
      [FOUNTAIN - 0.36, 0.16],
      [0.2, 0.16],
    ],
    stone,
    {},
    'stone',
    48,
  );
  const bowl = (r: number, y: number) =>
    kit.lathe(
      [
        [r * 0.18, y - r * 0.45],
        [r * 0.62, y - r * 0.16],
        [r, y],
        [r * 1.03, y + 0.07],
        [r * 0.9, y + 0.07],
        [r * 0.55, y - 0.06],
        [0.05, y - 0.08],
      ],
      stone,
      {},
      'stone',
      32,
    );
  kit.lathe(
    [
      [1, 0.1],
      [0.72, 0.5],
      [0.44, 0.8],
      [0.5, 1.3],
      [0.3, 1.5],
    ],
    shade,
    {},
    'stone',
    20,
  );
  bowl(2.4, 1.75);
  kit.cyl(0.2, 0.32, 1.5, shade, 0, 2.3, 0, 16);
  bowl(1.3, 3.1);
  kit.cyl(0.1, 0.16, 0.7, shade, 0, 3.4, 0, 12);
  // A gilded lotus on top.
  for (let ring = 0; ring < 2; ring++)
    for (let i = 0; i < 8; i++)
      kit.in({ y: 3.75, ry: ((i + ring * 0.5) / 8) * Math.PI * 2 }, () =>
        kit.in({ z: 0.14 + ring * 0.12, y: 0.08 - ring * 0.05, rx: 0.5 + ring * 0.45 }, () =>
          kit.ball(0.1, ring ? PINK : GOLD, 0, 0.1, 0, 'gloss', 2),
        ),
      );
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    kit.bulb(
      Math.cos(a) * (FOUNTAIN + 0.2),
      0.5,
      Math.sin(a) * (FOUNTAIN + 0.2),
      [0x7fe0ff, 0xff9ff0, 0xffd27a][i % 3],
      (i % 4) / 4,
      0.16,
    );
  }
  solid(0, 0, FOUNTAIN * 1.72, FOUNTAIN * 1.72, 2);
  solid(0, 0, FOUNTAIN * 2.05, FOUNTAIN * 0.9, 2);
  solid(0, 0, FOUNTAIN * 0.9, FOUNTAIN * 2.05, 2);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const x = Math.cos(a) * 11.5,
      z = Math.sin(a) * 11.5;
    // Sat facing the water.
    if (i % 2) bench(site, x, z, Math.atan2(-x, -z));
    else {
      flowerBed(fine, x, z, 1.35, 60 + i);
      solid(x, z, 2.2, 2.2, 0.4);
    }
  }
  // Strings from the lamps round the circle up to a mast over the fountain's edge.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * 16.4,
      z = Math.sin(a) * 16.4;
    lanternPost(site, x, z);
    const b = a + Math.PI / 3;
    lanternLine(kit, [x, 3.5, z], [Math.cos(b) * 16.4, 3.5, Math.sin(b) * 16.4], 0.7, 7, 0.4);
  }
}

function park(site: Site) {
  const { kit, fine, solid } = site;
  kit.in({ x: -74, z: -20.5 }, () => {
    kit.marquee("CHILDREN'S PARK", board("CHILDREN'S PARK", '#1c4a34'), 5.2, 1.3, { y: 3.3 }, 0.3);
    for (const s of [-1, 1]) kit.cyl(0.09, 0.11, 3.9, 0xf07c26, s * 2.8, 1.95, 0, 10);
  });
  for (const s of [-1, 1]) solid(-74 + s * 2.8, -20.5, 0.3, 0.3);
  // A sandpit with buckets, spades and a castle.
  for (const [x, z, w, d] of [
    [-86, -46, 10.3, 0.3],
    [-86, -38, 10.3, 0.3],
    [-91, -42, 0.3, 8],
    [-81, -42, 0.3, 8],
  ] as const)
    kit.box(w, 0.24, d, 0xb98450, x, 0.12, z);
  kit.in({ x: -87.6, z: -42.8 }, () => {
    const sand = 0xd9bd8a;
    kit.box(1.2, 0.3, 1.2, sand, 0, 0.18, 0);
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        kit.cyl(0.13, 0.17, 0.6, sand, a * 0.55, 0.3, b * 0.55, 10);
        kit.cyl(0.01, 0.14, 0.18, sand, a * 0.55, 0.68, b * 0.55, 10);
      }
    kit.cyl(0.2, 0.24, 0.6, sand, 0, 0.5, 0, 12);
    fine.bar([0, 0.8, 0], [0, 1.15, 0], 0.008, WOOD);
    fine.quads(
      [
        [
          [0, 1.14, 0],
          [0, 0.98, 0],
        ],
        [
          [0.2, 1.06, 0],
          [0.2, 1.06, 0],
        ],
      ],
      RED,
      'cloth',
    );
  });
  for (const [x, z, c] of [
    [-84, -40.4, RED],
    [-85.2, -43.9, 0x3d78d8],
    [-82.6, -43, GOLD],
  ] as const) {
    fine.cyl(0.13, 0.09, 0.2, c, x, 0.14, z, 12, 'gloss');
    fine.bar([x + 0.3, 0.06, z], [x + 0.62, 0.09, z + 0.14], 0.014, WOOD);
    fine.box(0.12, 0.02, 0.15, c, x + 0.72, 0.08, z + 0.18, { ry: 0.5 });
  }
  // A climbing dome.
  kit.in({ x: -60, z: -60 }, () => {
    const R = 2.6;
    const at = (i: number, k: number): [number, number, number] => {
      const a = ((i + (k % 2) * 0.5) / 10) * Math.PI * 2,
        e = (k / 4) * (Math.PI / 2);
      return [Math.cos(a) * Math.cos(e) * R, Math.sin(e) * R, Math.sin(a) * Math.cos(e) * R];
    };
    for (let k = 0; k < 4; k++)
      for (let i = 0; i < 10; i++) {
        const c = FLAGS[(k + i) % 7]!;
        kit.bar(at(i, k), at(i + 1, k), 0.028, c, 'gloss');
        if (k < 4) {
          kit.bar(at(i, k), at(k % 2 ? i + 1 : i, k + 1), 0.028, c, 'gloss');
          kit.bar(at(i, k), at(k % 2 ? i : i - 1, k + 1), 0.028, c, 'gloss');
        }
      }
  });
  solid(-60, -60, 4.6, 4.6);
  // A small slide with its ladder.
  kit.in({ x: -76, z: -44 }, () => {
    kit.box(1.2, 0.08, 1.1, 0x3d78d8, 0, 1.7, 0);
    for (const a of [-1, 1])
      for (const b of [-1, 1]) kit.cyl(0.045, 0.045, 2.6, GOLD, a * 0.55, 1.3, b * 0.5, 8, 'gloss');
    kit.canopy(1.6, 1.5, 0.5, [RED, CREAM], 2.6);
    const path = [
      [0.55, 1.72],
      [1.2, 1.35],
      [2.1, 0.72],
      [2.9, 0.3],
      [3.5, 0.24],
    ] as const;
    kit.quads(
      path.map(([x, y]) => [
        [x, y, -0.32],
        [x, y, 0.32],
      ]),
      GOLD,
      'cloth',
    );
    for (const s of [-1, 1])
      kit.quads(
        path.map(([x, y]) => [
          [x, y, s * 0.32],
          [x, y + 0.2, s * 0.34],
        ]),
        RED,
        'cloth',
      );
    for (let i = 0; i < 5; i++)
      kit.bar(
        [-0.62 - (4 - i) * 0.12, 0.3 + i * 0.32, -0.3],
        [-0.62 - (4 - i) * 0.12, 0.3 + i * 0.32, 0.3],
        0.022,
        CREAM,
      );
    for (const s of [-1, 1]) kit.bar([-1.2, 0, s * 0.32], [-0.6, 2, s * 0.32], 0.03, TEAL);
    kit.box(0.08, 0.3, 0.7, TEAL, 3.4, 0.12, 0);
  });
  solid(-75, -44, 4.6, 1.3);
  // Animals on springs.
  for (const [x, z, c] of [
    [-66, -46, GOLD],
    [-64, -43.6, PINK],
    [-67.4, -42.6, 0x57a8e0],
  ] as const) {
    kit.in({ x, z, ry: x }, () => {
      for (let i = 0; i < 5; i++)
        kit.ring(0.11, 0.016, IRON, { y: 0.06 + i * 0.07 }, 'gloss', 6.284, 12);
      kit.ball(0.27, c, 0, 0.66, 0.05, 'gloss', 0.85);
      kit.ball(0.17, c, 0, 1, -0.3, 'gloss');
      kit.cyl(0.02, 0.05, 0.12, CREAM, 0, 1, -0.5, 8);
      for (const s of [-1, 1]) {
        fine.bead(0.026, 0x141414, s * 0.09, 1.06, -0.43, 'gloss');
        kit.ball(0.05, c, s * 0.12, 1.16, -0.26, 'gloss', 1.5);
      }
      kit.bar([-0.24, 0.92, -0.16], [0.24, 0.92, -0.16], 0.018, RED);
    });
    solid(x, z, 0.5, 0.5, 1);
  }
  for (const [x, z, ry] of [
    [-58, -27, -Math.PI / 2],
    [-58, -38, -Math.PI / 2],
    [-78, -53, Math.PI],
    [-90, -30, Math.PI / 2],
  ] as const)
    bench(site, x, z, ry);
  flowerBed(fine, -88, -24, 1.6, 31);
  flowerBed(fine, -60, -23, 1.2, 32);
}

function foodCourt(site: Site) {
  const { kit, fine, solid } = site;
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 6; i++) {
      const x = -82 + i * 9.4 + row * 3,
        z = 22 + row * 10.5;
      kit.in({ x, z }, () => {
        // A long table with a bench each side, under an umbrella.
        kit.box(2.3, 0.05, 0.8, 0xb77f49, 0, 0.75, 0);
        for (const s of [-1, 1]) {
          kit.box(2.3, 0.045, 0.32, 0xa8703c, 0, 0.45, s * 0.82);
          for (const e of [-1, 1]) {
            kit.bar([e * 0.95, 0.75, 0], [e * 0.95, 0, s * 0.75], 0.03, 0x7c5230);
            kit.box(0.06, 0.45, 0.24, 0x7c5230, e * 0.85, 0.22, s * 0.82);
          }
        }
        // An oiled-paper umbrella: ribs, a painted ring of plum blossom, a bamboo pole.
        const paper = [0xb8261f, 0xe0a13a, 0x2f7d62, 0xd98aa6][(i + row * 2) % 4]!;
        kit.cyl(0.03, 0.03, 2.8, BAMBOO, 0, 1.4, 0, 8, 'wood');
        kit.lathe(
          [
            [1.8, 2.2],
            [1.3, 2.4],
            [1.22, 2.43],
            [0.7, 2.62],
            [0.12, 2.82],
            [0.02, 2.86],
          ],
          (px, _y, pz) => {
            const q = Math.hypot(px, pz);
            return q > 1.12 && q < 1.5 ? 0xf4e4c0 : paper;
          },
          {},
          'cloth',
          24,
        );
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * 6.283;
          fine.bar(
            [Math.cos(a) * 1.78, 2.18, Math.sin(a) * 1.78],
            [Math.cos(a) * 0.1, 2.8, Math.sin(a) * 0.1],
            0.008,
            BAMBOO,
            'wood',
            4,
          );
          if (k % 2)
            fine.bar(
              [Math.cos(a) * 0.95, 2.48, Math.sin(a) * 0.95],
              [0, 2.1, 0],
              0.007,
              BAMBOO,
              'wood',
              4,
            );
        }
        kit.ball(0.05, GILT, 0, 2.9, 0, 'gloss');
        for (let k = 0; k < 4; k++)
          lantern(
            kit,
            Math.cos(k * 1.571 + 0.8) * 1.6,
            2.24,
            Math.sin(k * 1.571 + 0.8) * 1.6,
            0.26,
            undefined,
            0.05,
          );
        // What people are in the middle of eating.
        fine.in({ x: -0.6, y: 0.78, z: 0.2 }, () => noodleBowl(fine, 0.7));
        fine.in({ x: 0.55, y: 0.78, z: -0.2 }, () => {
          basket(fine, 0.15, 0.06);
          for (let k = 0; k < 5; k++)
            soupDumpling(
              fine,
              Math.cos(k * 1.2566) * 0.08,
              0.03,
              Math.sin(k * 1.2566) * 0.08,
              0.034,
            );
        });
        fine.in({ x: 0.05, y: 0.78, z: 0 }, () => teaSet(fine));
      });
      solid(x, z, 2.3, 1.9, 0.8);
      for (const s of [-1, 1])
        for (const e of [-0.6, 0.6])
          site.seats.push({ x: x + e, z: z + s * 0.82, angle: s > 0 ? 0 : Math.PI, table: true });
    }
  // Bins shaped like open-mouthed toads, for luck, because children feed them.
  for (const [x, z] of [
    [-60, 28],
    [-34, 26],
    [-14, 17],
    [15, -17],
    [48, 9],
    [-88, 9.5],
  ] as const) {
    kit.cyl(0.32, 0.36, 0.85, LEAF, x, 0.42, z, 16, 'gloss');
    kit.ball(0.36, LEAF, x, 0.92, z, 'gloss', 0.7);
    kit.box(0.42, 0.14, 0.2, 0x2a1512, x, 0.9, z + 0.24);
    for (const s of [-1, 1]) {
      kit.ball(0.1, CREAM, x + s * 0.17, 1.17, z + 0.14, 'gloss');
      fine.bead(0.045, 0x141414, x + s * 0.17, 1.19, z + 0.22, 'gloss');
    }
    solid(x, z, 0.6, 0.6, 1.1);
  }
}

function photoWall({ kit, fine, solid }: Site) {
  const { x, z, width } = PHOTO_FRAME;
  kit.in({ x, z, ry: Math.PI }, () => {
    kit.box(width + 0.4, 4.5, 0.22, 0x34231a, 0, 2.55, -0.14);
    for (let i = 0; i < Math.round(width / 0.4); i++)
      kit.box(
        0.37,
        4.3,
        0.03,
        i % 3 ? 0x6d4a30 : 0x7a5537,
        -width / 2 + 0.2 + i * 0.4,
        2.55,
        -0.02,
      );
    for (let i = 0; i <= 5; i++)
      kit.cyl(0.11, 0.13, 5, DARKWOOD, -width / 2 + (i / 5) * width, 2.5, -0.32, 8);
    kit.canopy(width + 1.2, 2.4, 0.8, [GREENTILE, LACQUER], 4.95);
    kit.marquee('PHOTO WALL', board('PHOTO WALL', '#5c1410'), 6.4, 1.1, { y: 5.85, z: 1.05 }, 0.28);
    for (let i = 0; i < 12; i++) {
      const px = -width / 2 + ((i + 0.5) / 12) * width;
      kit.cyl(0.03, 0.12, 0.2, IRON, px, 4.72, 0.75, 8, 'matt', { rx: -0.6 });
      kit.ball(0.06, 0xfff0c4, px, 4.62, 0.7, 'glow');
      kit.bulb(px, 4.6, 0.7, 0xffe3b0, 0, 0.3);
    }
    kit.string([-width / 2, 0.75, 0.1], [width / 2, 0.75, 0.1], 0.1, LAMPS, 0.6, 0.12);
  });
  solid(x, z + 0.2, width + 0.4, 0.7);
  // The booth: a curtain, a stool and a camera on a stand outside.
  const b = PHOTO_BOOTH;
  kit.in({ x: b.x, z: b.z, ry: Math.PI }, () => {
    kit.box(2.4, 2.5, 0.08, RED, 0, 1.25, -1);
    for (const s of [-1, 1]) kit.box(0.08, 2.5, 2, RED, s * 1.2, 1.25, 0);
    kit.box(2.6, 0.12, 2.2, GOLD, 0, 2.55, 0, {}, 'gloss');
    // A painted sky and hills to stand in front of.
    kit.sign(
      'backdrop',
      (g, w, h) => {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#e9d7ac');
        sky.addColorStop(0.55, '#f3e3bf');
        sky.addColorStop(1, '#f9d9a0');
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);
        // Mountains in ink, one behind another in the mist, a red sun and a pagoda.
        g.fillStyle = '#d8402a';
        g.beginPath();
        g.arc(w * 0.7, h * 0.24, h * 0.09, 0, Math.PI * 2);
        g.fill();
        for (let layer = 0; layer < 5; layer++) {
          const base = 0.5 + layer * 0.1;
          const mist = g.createLinearGradient(0, h * (base - 0.28), 0, h * (base + 0.12));
          const tone = 150 - layer * 26;
          mist.addColorStop(0, `rgba(${tone - 20},${tone},${tone + 6},.92)`);
          mist.addColorStop(1, 'rgba(240,226,196,.5)');
          g.fillStyle = mist;
          g.beginPath();
          g.moveTo(0, h);
          for (let px = 0; px <= w; px += 4) {
            const t = px / w;
            const peak =
              Math.abs(Math.sin(t * (5 + layer * 1.7) + layer * 2.1)) ** 1.6 * 0.2 +
              Math.sin(t * 31 + layer) * 0.012;
            g.lineTo(px, h * (base - peak));
          }
          g.lineTo(w, h);
          g.fill();
        }
        g.fillStyle = '#3a2420';
        for (let i = 0; i < 6; i++) {
          const wide = 0.1 - i * 0.012,
            y = h * (0.8 - i * 0.055);
          g.fillRect(w * 0.24 - wide * w * 0.3, y, wide * w * 0.6, h * 0.055);
          g.beginPath();
          g.moveTo(w * 0.24 - wide * w * 0.8, y + 4);
          g.quadraticCurveTo(w * 0.24, y - h * 0.045, w * 0.24 + wide * w * 0.8, y + 4);
          g.fill();
        }
      },
      2.3,
      2.3,
      { y: 1.3, z: -0.95 },
      4,
    );
    kit.cyl(0.2, 0.2, 0.06, DARKWOOD, 0.7, 0.5, -0.5, 14);
    kit.cyl(0.03, 0.05, 0.5, IRON, 0.7, 0.25, -0.5, 8);
    for (let i = 0; i < 5; i++)
      fine.box(
        0.09,
        2.1,
        0.07,
        i % 2 ? 0x8f1420 : 0xb81d2c,
        -1.08 + i * 0.085,
        1.4,
        1,
        {},
        'cloth',
      );
    kit.marquee(
      'PHOTO BOOTH',
      board('PHOTO BOOTH', '#b81d2c'),
      2.4,
      0.6,
      { y: 2.95, z: 1.08 },
      0.22,
    );
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * 6.283;
      kit.bar([1.9, 1.35, 2.6], [1.9 + Math.cos(a) * 0.4, 0, 2.6 + Math.sin(a) * 0.4], 0.02, IRON);
    }
    kit.box(0.26, 0.2, 0.2, 0x1d2025, 1.9, 1.46, 2.6);
    kit.cyl(0.07, 0.07, 0.14, 0x101215, 1.9, 1.46, 2.44, 14, 'gloss', { rx: Math.PI / 2 });
  });
  solid(b.x, b.z + 1, 2.5, 0.2);
  for (const s of [-1, 1]) solid(b.x + s * 1.2, b.z, 0.15, 2);
}

function stage({ kit, fine, solid, city }: Site) {
  const { x, z, width: w, depth: d, height: h } = STAGE;
  kit.in({ x, z }, () => {
    kit.box(w, h, d, GRANITE, 0, h / 2, 0, {}, 'stone');
    kit.box(w + 0.2, 0.16, d + 0.2, 0xcfc8b8, 0, h - 0.06, 0, {}, 'stone');
    kit.box(w - 0.4, 0.05, d - 0.4, 0x7d4a2c, 0, h + 0.02, 0, {}, 'wood');
    kit.box(w * 0.55, 0.02, d * 0.6, 0x9c1f1a, 0, h + 0.05, 0.8, {}, 'cloth');
    for (let i = 0; i < 7; i++) {
      kit.box(
        1.7,
        0.66,
        0.05,
        0x8f8a7c,
        -w / 2 + 1.05 + i * 2.15,
        h * 0.48,
        d / 2 + 0.01,
        {},
        'stone',
      );
      fine.ring(
        0.24,
        0.03,
        0xcfc8b8,
        { x: -w / 2 + 1.05 + i * 2.15, y: h * 0.48, z: d / 2 + 0.04, rx: Math.PI / 2 },
        'stone',
        6.284,
        22,
      );
    }
    // A theatre's own roof on four great columns, the back closed by a painted screen.
    kit.in({ y: h }, () => {
      for (const a of [-1, 1])
        for (const b of [-1, 1]) column(kit, a * (w / 2 - 0.5), b * (d / 2 - 0.5), 5.6, 0.26);
      for (const a of [-1, 1]) column(kit, a * (w / 2 - 4), -d / 2 + 0.5, 5.6, 0.2);
      brackets(kit, w - 0.6, 5.3, d / 2 - 0.5, 0.6);
      for (const e of [-1, 1])
        kit.in({ ry: (e * Math.PI) / 2 }, () => brackets(kit, d - 0.6, 5.3, w / 2 - 0.5, 0.6));
      roof(kit, w + 3.2, d + 3.2, 5.85, 3.3, { tile: GLAZE });
      kit.marquee(
        'stage name',
        board('LANTERN OPERA', '#16305e', '#f3d27a', '#0a1630', '灯城大戏台'),
        6.4,
        1.6,
        { y: 6.5, z: d / 2 + 1.1, rx: 0.1 },
        0.28,
      );
      for (let i = 0; i < 6; i++)
        lantern(kit, -w / 2 + 1.2 + i * ((w - 2.4) / 5), 5.5, d / 2 + 0.55, 0.72);
      // Silk swags across the front.
      for (let i = 0; i < 8; i++)
        kit.scallop(
          [-w / 2 + 0.7 + (i / 8) * (w - 1.4), 4.72, d / 2 - 0.42],
          [-w / 2 + 0.7 + ((i + 1) / 8) * (w - 1.4), 4.72, d / 2 - 0.42],
          0.75,
          i % 2 ? GILT : LACQUER,
        );
    });
    for (const s of [-1, 1])
      kit.in({ x: s * (w / 2 - 2.2), y: h, z: -d / 2 + 0.55 }, () =>
        lattice(kit, 3, 4.6, 0, 0, 0, { fine }),
      );
    kit.sign(
      'stage',
      (g, sw, sh) => {
        const glow = g.createRadialGradient(sw / 2, sh / 2, 20, sw / 2, sh / 2, sw * 0.6);
        glow.addColorStop(0, '#d8402a');
        glow.addColorStop(1, '#6d120f');
        g.fillStyle = glow;
        g.fillRect(0, 0, sw, sh);
        // Clouds in gilt, row over row, and a round moon with the theatre's name.
        g.strokeStyle = 'rgba(243,205,110,.55)';
        g.lineWidth = 3;
        for (let r = 0; r < 9; r++)
          for (let c = -1; c < 13; c++)
            for (const q of [0.5, 0.34, 0.18]) {
              g.beginPath();
              g.arc((c + (r % 2) * 0.5) * (sw / 11), sh - r * 20 + 10, q * (sw / 11), Math.PI, 0);
              g.stroke();
            }
        g.fillStyle = '#f3cd6e';
        g.beginPath();
        g.arc(sw / 2, sh * 0.44, sh * 0.34, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#8c1a14';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = `${sh * 0.42}px "Kaiti SC", KaiTi, "Noto Serif CJK SC", "Songti SC", SimSun, serif`;
        g.fillText('戏', sw / 2, sh * 0.45);
      },
      7,
      4.5,
      { y: h + 2.4, z: -d / 2 + 0.62 },
      2,
    );
    // Drums on stands, a hanging gong, a zither on its table and two microphones.
    for (const [px, pz, r] of [
      [-3.2, -1.2, 0.42],
      [-4.3, -0.9, 0.32],
    ] as const) {
      kit.lathe(
        [
          [r * 0.86, 0],
          [r, r * 0.55],
          [r * 0.86, r * 1.1],
        ],
        LACQUER,
        { x: px, y: h + 0.5, z: pz },
        'gloss',
        22,
      );
      kit.cyl(r * 0.85, r * 0.85, 0.02, 0xe9d8b4, px, h + 0.5 + r * 1.1, pz, 22);
      for (let i = 0; i < 18; i++)
        fine.bead(
          0.018,
          GILT,
          px + Math.cos(i * 0.349) * r * 0.88,
          h + 0.47 + r * 1.1,
          pz + Math.sin(i * 0.349) * r * 0.88,
          'gloss',
        );
      for (let i = 0; i < 4; i++)
        kit.bar(
          [px + Math.cos(i * 1.571) * r, h, pz + Math.sin(i * 1.571) * r],
          [px + Math.cos(i * 1.571) * r * 0.7, h + 0.55, pz + Math.sin(i * 1.571) * r * 0.7],
          0.025,
          TIMBER,
          'wood',
        );
    }
    for (const s of [-1, 1])
      kit.cyl(0.05, 0.05, 1.9, LACQUER, 4.2 + s * 0.7, h + 0.95, -1.4, 8, 'gloss');
    kit.box(1.7, 0.08, 0.1, LACQUER, 4.2, h + 1.9, -1.4, {}, 'gloss');
    kit.cyl(0.45, 0.45, 0.05, 0xc79a3c, 4.2, h + 1.25, -1.4, 28, 'gloss', { rx: Math.PI / 2 });
    kit.ball(0.12, 0xb98a30, 4.2, h + 1.25, -1.36, 'gloss', 1);
    kit.in({ x: 2.4, y: h, z: -0.5 }, () => {
      kit.quads(
        Array.from({ length: 7 }, (_, i) => {
          const a = (i / 6) * Math.PI;
          return [
            [-0.8, 0.66 + Math.sin(a) * 0.06, Math.cos(a) * 0.15],
            [0.8, 0.66 + Math.sin(a) * 0.06, Math.cos(a) * 0.13],
          ];
        }),
        0x5a2c1a,
        'gloss',
      );
      for (let i = 0; i < 13; i++)
        fine.bar(
          [-0.78, 0.74, -0.1 + i * 0.0165],
          [0.78, 0.74, -0.09 + i * 0.015],
          0.0015,
          0xe8e2d0,
          'gloss',
          3,
        );
      for (const s of [-1, 1]) kit.box(0.06, 0.62, 0.34, TIMBER, s * 0.6, 0.31, 0, {}, 'wood');
    });
    for (const px of [-0.8, 0.9]) {
      kit.cyl(0.015, 0.015, 1.5, IRON, px, h + 0.77, 2.2, 6);
      fine.ball(0.045, 0x2b2f36, px, h + 1.55, 2.2, 'gloss');
      kit.cyl(0.18, 0.2, 0.03, IRON, px, h + 0.03, 2.2, 14);
    }
  });
  const at = fairAt(x, z);
  city.surfaces.add({
    minX: at.x - w / 2,
    maxX: at.x + w / 2,
    minZ: at.z - d / 2,
    maxZ: at.z + d / 2,
    y: FAIR.elevation + h + 0.04,
  });
  solid(x, z, w, d, h - 0.05);
  for (const s of [-1, 1])
    for (const e of [-1, 1]) solid(x + s * (w / 2 - 0.5), z + e * (d / 2 - 0.5), 0.6, 0.6, 7, h);
  solid(x, z - d / 2 + 0.55, w - 1, 0.4, 6, h);
  // Steps up at the side.
  for (let i = 0; i < 4; i++) {
    const sz = z + d / 2 - 2.3;
    kit.box(
      0.34,
      (h * (i + 1)) / 5,
      1.6,
      0x4b3b2c,
      x - w / 2 - 0.34 * (4 - i) + 0.17,
      (h * (i + 1)) / 10,
      sz,
    );
    const p = fairAt(x - w / 2 - 0.34 * (4 - i) + 0.17, sz);
    city.surfaces.add({
      minX: p.x - 0.18,
      maxX: p.x + 0.18,
      minZ: p.z - 0.8,
      maxZ: p.z + 0.8,
      y: FAIR.elevation + (h * (i + 1)) / 5,
    });
  }
  // Where people dance: a carpet of dark and red stone laid like a chequerboard.
  const f = STAGE.floor;
  for (let a = 0; a < 9; a++)
    for (let b = 0; b < 6; b++)
      kit.box(
        1.36,
        0.06,
        1.36,
        (a + b) % 2 ? 0x7c3329 : 0xb9ae9a,
        f.x - 5.6 + a * 1.4,
        0.055,
        f.z - 3.5 + b * 1.4,
        {},
        'stone',
      );
}

// ----- pay booths, queues and the rest --------------------------------------------------------

const RIDE_COLORS: Partial<Record<RideId, number>> = {
  wheel: 0x2c5a86,
  ship: GREYTILE,
  carousel: GLAZE,
  swing: GREENTILE,
  tower: 0x2c5a86,
  cups: GLAZE,
  coaster: GREENTILE,
  slide: GREENTILE,
  wall: GREYTILE,
  dodgems: 0x2c5a86,
  castle: GLAZE,
};
/** Which way someone at a ride's booth looks: toward the ride. */
function boothPlace(id: RideId): Place & { dx: number; dz: number } {
  const ride = rideById(id)!;
  const dx = ride.x - ride.booth.x,
    dz = ride.z - ride.booth.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: ride.booth.x, z: ride.booth.z, dx: dx / length, dz: dz / length };
}
function boothsAndQueues({ kit, fine, solid }: Site) {
  for (const ride of RIDES) {
    const color = RIDE_COLORS[ride.id];
    if (color === undefined) continue;
    const { x = 0, z = 0, dx, dz } = boothPlace(ride.id);
    // The kiosk stands to the left of the way in, its window toward whoever walks up.
    const kx = x - dz * 3.1 + dx * 0.6,
      kz = z + dx * 3.1 + dz * 0.6;
    kit.in({ x: kx, z: kz, ry: Math.atan2(-dx, -dz) }, () =>
      kiosk(kit, fine, ride.name.toUpperCase(), color, 1.7),
    );
    solid(kx, kz, 1.8, 1.8);
    // Rails either side of the way in.
    for (const s of [-1, 1])
      for (let i = 0; i < 2; i++) {
        const a: [number, number, number] = [
          x - dz * s * 1.3 - dx * (i * 1.6),
          0,
          z + dx * s * 1.3 - dz * (i * 1.6),
        ];
        const b: [number, number, number] = [a[0] - dx * 1.6, 0, a[2] - dz * 1.6];
        for (const p of [a, b]) {
          kit.cyl(0.045, 0.055, 1, LACQUER, p[0], 0.5, p[2], 8, 'gloss');
          kit.ball(0.06, GOLD, p[0], 1.03, p[2], 'gloss');
        }
        for (const y of [0.55, 0.92])
          kit.bar([a[0], y, a[2]], [b[0], y, b[2]], 0.026, RED, 'gloss');
      }
    // How tall you must be to go on.
    if (ride.load) {
      kit.in({ x: x + dz * 2, z: z - dx * 2, ry: Math.atan2(-dx, -dz) }, () => {
        kit.box(0.5, 1.5, 0.05, CREAM, 0, 0.9, 0);
        kit.ball(0.2, 0xf2c79a, 0, 1.78, 0);
        kit.box(0.66, 0.07, 0.07, RED, 0.28, 1.35, 0.03);
        for (let k = 0; k < 6; k++) fine.box(0.16, 0.015, 0.06, IRON, -0.15, 0.35 + k * 0.17, 0.01);
      });
    }
  }
}
function services({ kit, fine, solid }: Site) {
  // Toilets, first aid and the generator, along the south wall.
  for (let i = 0; i < 6; i++) {
    const x = -90 + i * 1.7,
      z = 80;
    kit.box(1.5, 2.4, 1.5, i % 2 ? 0x2f7fb8 : 0x3a9a8a, x, 1.2, z);
    kit.box(1.6, 0.16, 1.6, CREAM, x, 2.45, z);
    kit.box(0.95, 1.95, 0.05, 0xe9eef0, x, 1.05, z - 0.77);
    fine.bead(0.04, IRON, x + 0.35, 1, z - 0.81, 'gloss');
  }
  solid(-85.75, 80, 10.2, 1.6);
  kit.in({ x: -72, z: 78.5, ry: Math.PI }, () => {
    kit.box(4, 2.4, 3, 0xf4f4ef, 0, 1.2, -0.2, {}, 'cloth');
    kit.canopy(4.8, 4, 0.9, [0xf4f4ef, 0xe2e6e6], 2.45);
    kit.box(1, 0.3, 0.05, RED, 0, 1.7, 1.33);
    kit.box(0.3, 1, 0.05, RED, 0, 1.7, 1.33);
  });
  solid(-72, 78.7, 4, 3);
  kit.in({ x: -62, z: 83 }, () => {
    kit.box(4.2, 2, 2, 0xd8a020, 0, 1.3, 0);
    for (let i = 0; i < 9; i++) kit.box(0.08, 1.4, 0.04, IRON, -1.6 + i * 0.4, 1.3, 1.02);
    for (const s of [-1, 1])
      kit.cyl(0.42, 0.42, 0.25, 0x17191c, s * 1.3, 0.42, 1, 16, 'matt', { rx: Math.PI / 2 });
    kit.cyl(0.08, 0.08, 0.8, IRON, 1.4, 2.6, 0, 8);
  });
  solid(-62, 83, 4.4, 2.4);
  // The mortars for the big show, roped off in the field outside.
  kit.in({ x: LAUNCH.x - FAIR.x, z: LAUNCH.z - FAIR.z }, () => {
    for (let r = 0; r < 4; r++) {
      kit.box(5, 0.35, 0.7, WOOD, 0, 0.2, -3 + r * 2);
      for (let i = 0; i < 9; i++)
        kit.cyl(
          0.13,
          0.13,
          0.9,
          i % 2 ? IRON : 0x6b2020,
          -2.1 + i * 0.52,
          0.6,
          -3 + r * 2,
          10,
          'matt',
          { rz: (i - 4) * 0.03 },
        );
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283,
        b = ((i + 1) / 12) * 6.283;
      kit.cyl(0.04, 0.04, 1, 0xf07c26, Math.cos(a) * 7, 0.5, Math.sin(a) * 7, 6);
      kit.bar(
        [Math.cos(a) * 7, 0.9, Math.sin(a) * 7],
        [Math.cos(b) * 7, 0.9, Math.sin(b) * 7],
        0.012,
        CREAM,
      );
    }
  });
}
/** Where the trees stand: along the walls, in the park and by the food court. */
const TREES: readonly (readonly [number, number, number])[] = [
  [-90, -79, 0.95],
  [-72, -79, 0.8],
  [-91, -56, 0.75],
  [-56, -76, 0.85],
  [-72, -37, 0.55],
  [-90, 18, 0.7],
  [-91, 36, 0.85],
  [-91, 52, 0.75],
  [-32, 40, 0.6],
  [-37, 78, 0.85],
  [-6, 80, 0.8],
  [20, 80, 0.9],
  [91, 12, 0.75],
  [91, -46, 0.8],
  [44, -80, 0.7],
  [10, -80, 0.85],
  [-20, -80, 0.85],
  [16, -26, 0.45],
  [48, -40, 0.5],
];
function trees(city: City) {
  for (const [x, z, scale] of TREES) {
    const at = fairAt(x, z);
    city.plant('broadleaf', at.x, at.z, scale);
  }
}
