import * as THREE from 'three';
import {
  FAIR,
  FOODS,
  GAMES,
  LAUNCH,
  RIDES,
  SIGNS,
  STALL,
  fairAt,
  rideById,
  type RideId,
} from '../../../shared/fair.js';
import { seededRandom } from '../../core/math.js';
import type { City } from '../City.js';
import { Kit, board, lettering, type Place } from './Kit.js';
import {
  CASHEW,
  SILVER,
  SYRUP,
  balloon,
  barfi,
  floss,
  jalebi,
  leafPlate,
  momo,
  plush,
  popped,
  puri,
  selroti,
} from './Treats.js';

export const RED = 0xd4252f,
  CREAM = 0xfff1d6,
  GOLD = 0xf0b429,
  TEAL = 0x1f9c93,
  NAVY = 0x24407c,
  PINK = 0xec5c9a,
  LEAF = 0x3f9b4f,
  PURPLE = 0x7b46b0,
  WOOD = 0x8a5a34,
  DARKWOOD = 0x5a3820,
  STEEL = 0xb9c2c9,
  IRON = 0x33383f;
export const FLAGS = [RED, GOLD, TEAL, PINK, 0x3d78d8, LEAF, 0xf07c26] as const;
export const LAMPS = [0xffd27a, 0xff6a5e, 0x7fe0ff, 0xffd27a, 0x9dff8f, 0xff9ff0] as const;
const STALL_COLORS: readonly (readonly [number, number])[] = [
  [RED, CREAM],
  [TEAL, CREAM],
  [GOLD, 0xb8322c],
  [0x2f62b8, CREAM],
  [PINK, CREAM],
  [LEAF, 0xf7e08a],
  [PURPLE, 0xf7d774],
  [0xe8702a, CREAM],
  [0x2aa3c4, 0xfff5b8],
  [0xb3283a, 0xf2c14b],
];
const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Somewhere to sit, on the ground's level: which way the sitter looks, and how high it is. */
export interface Seat {
  x: number;
  z: number;
  angle: number;
  /** At a table, or on a bench. */
  table: boolean;
}
export interface Grounds {
  /** Built around the fountain, y 0 on the ground. */
  group: THREE.Group;
  seats: Seat[];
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

export function buildGrounds(city: City): Grounds {
  const group = new THREE.Group();
  group.name = 'Solstice Mela';
  group.position.set(FAIR.x, FAIR.elevation, FAIR.z);
  // Big things in big cells; small things in cells left out from further off (see Fairground).
  const kit = new Kit(48),
    fine = new Kit(24);
  const seats: Seat[] = [];
  /** Something solid: middle and size, from the fountain; `top` when it can be cleared. */
  const solid = (x: number, z: number, w: number, d: number, top?: number, bottom = 0) => {
    const at = fairAt(x, z);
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
  const site = { city, kit, fine, seats, solid };
  paving(city);
  fence(site);
  gate(site);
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
  kit.build(group, { name: 'Fair' });
  const near = new THREE.Group();
  near.name = 'Fair close up';
  fine.build(near, { name: 'Fair close up', shadows: false });
  group.add(near);
  return { group, seats };
}
interface Site {
  city: City;
  kit: Kit;
  fine: Kit;
  seats: Seat[];
  solid(x: number, z: number, w: number, d: number, top?: number, bottom?: number): void;
}

// ----- the ground --------------------------------------------------------------------------

function paving(city: City) {
  const { pavers, dirt, grass, sand } = city.materials;
  const flat = (w: number, d: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
  const round = (r: number) => new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2);
  const lay = (g: THREE.BufferGeometry, m: THREE.Material, x: number, z: number, y: number) => {
    const at = fairAt(x, z);
    city.batch.add(g, m, at.x, FAIR.elevation + y, at.z);
  };
  // Trodden earth under everything, lawn left in the park and round the edges.
  lay(flat(176, 34), dirt!, 3, 0, 0.02);
  lay(flat(118, 34), dirt!, 27, -34, 0.021);
  lay(flat(100, 34), dirt!, 0, 33, 0.022);
  lay(flat(120, 20), dirt!, 12, -62, 0.023);
  lay(flat(74, 24), dirt!, -38, 60, 0.024);
  // Brick: the avenue, the circle round the fountain, and the ways off it.
  lay(flat(82, 14.6), pavers!, -54, 0, 0.045);
  lay(round(17.5), pavers!, 0, 0, 0.05);
  lay(flat(48, 14.6), pavers!, 39, 0, 0.046);
  lay(flat(7, 52), pavers!, -11, -36, 0.047);
  lay(flat(7, 40), pavers!, -9, 33, 0.047);
  lay(flat(7, 34), pavers!, 41, -30, 0.047);
  lay(flat(66, 6), pavers!, -45, 43.5, 0.048);
  lay(flat(84, 6), pavers!, 6, -47, 0.048);
  lay(flat(38, 6), pavers!, -46, -45.5, 0.049);
  // Out to the road, and somewhere to leave a car.
  lay(flat(62, 12), dirt!, -125, 0, 0.03);
  lay(flat(32, 74), dirt!, -119, 0, 0.026);
  lay(flat(10, 8), sand!, -86, -42, 0.05);
  lay(round(5), grass!, 0, 0, 0.06);
}

function fence({ kit, solid }: Site) {
  const { halfX, halfZ } = FAIR;
  const side = (x0: number, z0: number, x1: number, z1: number) => {
    const length = Math.hypot(x1 - x0, z1 - z0),
      count = Math.round(length / 3.1);
    const ry = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      kit.in({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, ry }, () => {
        const w = length / count;
        const color = FLAGS[i % FLAGS.length]!;
        kit.box(w - 0.12, 0.09, 0.05, CREAM, 0, 0.42, 0);
        kit.box(w - 0.12, 0.09, 0.05, CREAM, 0, 1.36, 0);
        for (let k = 0; k < 9; k++) {
          const x = -w / 2 + ((k + 0.5) / 9) * w;
          const tall = 1.52 + 0.24 * Math.sin((k / 8) * Math.PI);
          kit.box(0.17, tall, 0.03, k % 2 ? CREAM : color, x, tall / 2 + 0.05, 0.03);
          kit.box(0.12, 0.12, 0.03, k % 2 ? CREAM : color, x, tall + 0.05, 0.03, {
            rz: Math.PI / 4,
          });
        }
        kit.cyl(0.075, 0.085, 2.1, 0xf6e7c0, -w / 2, 1.05, 0, 8);
        kit.ball(0.12, GOLD, -w / 2, 2.18, 0, 'gloss');
        kit.bulb(-w / 2, 2.36, 0, LAMPS[i % LAMPS.length], (i % 4) / 4, 0.2);
      });
    }
    solid((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.3, Math.abs(z1 - z0) + 0.3);
  };
  side(-halfX, -halfZ, halfX, -halfZ);
  side(halfX, -halfZ, halfX, halfZ);
  side(halfX, halfZ, -halfX, halfZ);
  side(-halfX, halfZ, -halfX, FAIR.gate.half + 2.6);
  side(-halfX, -FAIR.gate.half - 2.6, -halfX, -halfZ);
}

function onionDome(kit: Kit, x: number, y: number, z: number, r: number, color: number) {
  const profile: [number, number][] = [
    [0.72, 0],
    [0.98, 0.22],
    [1.04, 0.55],
    [0.9, 0.95],
    [0.55, 1.35],
    [0.22, 1.65],
    [0.08, 1.95],
    [0.03, 2.2],
  ];
  kit.lathe(
    profile.map(([a, b]) => [a * r, b * r]),
    (px, _y, pz) => (Math.floor((Math.atan2(pz, px) / Math.PI) * 6 + 6) % 2 ? color : CREAM),
    { x, y, z },
    'gloss',
  );
  kit.cyl(0.74 * r, 0.8 * r, 0.16 * r, GOLD, x, y, z, 18, 'gloss');
  kit.ball(0.1 * r, GOLD, x, y + 2.24 * r, z, 'gloss');
  kit.cyl(0.01, 0.03 * r, 0.5 * r, GOLD, x, y + 2.5 * r, z, 6, 'gloss');
}

function gate({ kit, fine, solid }: Site) {
  const x = -FAIR.halfX;
  for (const side of [-1, 1]) {
    const z = side * 9.2;
    solid(x, z, 3.4, 3.4);
    kit.in({ x, z }, () => {
      kit.box(3.4, 0.7, 3.4, 0xb8322c, 0, 0.35, 0);
      kit.box(3, 7.6, 3, 0xf7e4b8, 0, 4.4, 0);
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        kit.cyl(0.2, 0.22, 7.7, RED, a * 1.5, 4.45, b * 1.5, 10, 'gloss');
        for (let i = 0; i < 14; i++)
          kit.bulb(a * 1.72, 1 + i * 0.53, b * 1.72, 0xffd27a, (i % 4) / 4, 0.13);
        onionDome(kit, a * 1.5, 8.5, b * 1.5, 0.34, TEAL);
      }
      kit.box(3.7, 0.4, 3.7, GOLD, 0, 8.25, 0, {}, 'gloss');
      // Arched niches with painted flowers on each face.
      for (let f = 0; f < 4; f++)
        kit.in({ ry: (f * Math.PI) / 2 }, () => {
          for (const h of [2.6, 5.6]) {
            kit.box(1.5, 1.9, 0.08, TEAL, 0, h, 1.51);
            kit.cyl(0.75, 0.75, 0.08, TEAL, 0, h + 0.95, 1.51, 20, 'matt', { rx: Math.PI / 2 });
            for (let p = 0; p < 8; p++) {
              const a = (p / 8) * Math.PI * 2;
              fine.ball(
                0.17,
                p % 2 ? PINK : 0xf07c26,
                Math.cos(a) * 0.34,
                h + 0.2 + Math.sin(a) * 0.34,
                1.56,
                'matt',
                1,
              );
            }
            fine.ball(0.17, GOLD, 0, h + 0.2, 1.58, 'gloss');
          }
        });
      onionDome(kit, 0, 8.45, 0, 1.45, RED);
    });
  }
  // The arch between them, scalloped underneath, and the name both ways.
  const curve = (t: number) => 6.1 + 1.5 * Math.sin(Math.PI * t);
  for (let i = 0; i < 24; i++) {
    const t = (i + 0.5) / 24,
      z = -7.7 + 15.4 * t;
    const low = curve(t) - 0.35 * Math.abs(Math.sin(t * Math.PI * 8));
    kit.box(0.7, 9.6 - low, 15.4 / 24 + 0.01, i % 2 ? RED : 0xf7e4b8, x, (9.6 + low) / 2, z);
    kit.bulb(x - 0.4, low + 0.12, z, 0xffd27a, (i % 3) / 3, 0.15);
    kit.bulb(x + 0.4, low + 0.12, z, 0xffd27a, (i % 3) / 3, 0.15);
  }
  kit.box(0.95, 0.35, 15.6, GOLD, x, 9.7, 0, {}, 'gloss');
  const name = board('SOLSTICE MELA', '#a11a2b');
  for (const side of [-1, 1])
    kit.marquee(
      'gate',
      name,
      9.4,
      2.35,
      { x: x + side * 0.55, y: 8.75, ry: (side * Math.PI) / 2 },
      0.3,
    );
  for (const z of [-5, 0, 5]) onionDome(kit, x, 9.85, z, z ? 0.6 : 0.95, z ? TEAL : GOLD);
  // Marigold garlands hanging in the arch.
  for (let i = 0; i < 9; i++) {
    const z = -6 + i * 1.5,
      top = curve((z + 7.7) / 15.4) - 0.1;
    const long = 1 + 0.6 * Math.abs(i - 4) * 0.35;
    for (let k = 0; k < long / 0.11; k++)
      fine.bead(0.075, k % 5 === 4 ? 0xfff3d0 : k % 2 ? 0xf59a18 : 0xf2700f, x, top - k * 0.11, z);
  }
  // Bollards: people walk between them, cars do not.
  for (let i = -3; i <= 3; i++) {
    const z = i * 1.9;
    kit.cyl(0.13, 0.16, 0.95, RED, x, 0.47, z, 12, 'gloss');
    kit.cyl(0.135, 0.135, 0.12, CREAM, x, 0.72, z, 12);
    kit.ball(0.17, GOLD, x, 1.02, z, 'gloss');
    solid(x, z, 0.3, 0.3);
  }
  // Ticket kiosks outside, and the board with everything on it just inside.
  for (const side of [-1, 1])
    kit.in({ x: x - 5, z: side * 13, ry: -Math.PI / 2 }, () => {
      kiosk(kit, fine, 'TICKETS', side > 0 ? TEAL : PINK);
      solid(x - 5, side * 13, 2.4, 2.4);
    });
  const map = (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = '#fbf0d2';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#a11a2b';
    g.fillRect(0, 0, w, 74);
    lettering(g, 'WHAT IS ON', w / 2, 40, 44, w - 40, '#ffe9a8', '#5b1220');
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
  kit.in({ x: x + 7, z: 9.4, ry: -Math.PI / 2 + 0.5 }, () => {
    kit.box(3.3, 2.7, 0.14, DARKWOOD, 0, 2, 0);
    kit.sign('board of rides', map, 3.05, 2.4, { y: 2, z: 0.08 }, 3);
    for (const s of [-1, 1]) kit.cyl(0.09, 0.09, 3.5, DARKWOOD, s * 1.72, 1.75, 0, 8);
    kit.box(3.9, 0.12, 0.7, RED, 0, 3.5, 0);
  });
  solid(x + 7, 9.4, 1.8, 3);
}

/** A little round-roofed booth; its window toward +z. */
export function kiosk(kit: Kit, fine: Kit, text: string, color: number, narrow = 2) {
  const w = narrow;
  kit.box(w, 1, w, color, 0, 0.5, 0);
  kit.box(w + 0.16, 0.08, w + 0.3, CREAM, 0, 1.04, 0.04);
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const)
    kit.box(0.12, 1.5, 0.12, CREAM, a * (w / 2 - 0.06), 1.8, b * (w / 2 - 0.06));
  kit.box(w, 1.5, 0.06, color, 0, 1.8, -w / 2 + 0.03);
  for (let i = -2; i <= 2; i++) kit.box(0.03, 0.96, 0.03, GOLD, (i * w) / 6, 0.5, w / 2 + 0.02);
  kit.box(w + 0.5, 0.1, w + 0.5, GOLD, 0, 2.6, 0, {}, 'gloss');
  kit.lathe(
    [
      [w * 0.78, 0],
      [w * 0.52, 0.35],
      [w * 0.22, 0.8],
      [0.04, 1.35],
    ],
    (x, _y, z) => (Math.floor((Math.atan2(z, x) / Math.PI) * 8 + 8) % 2 ? color : CREAM),
    { y: 2.64 },
    'cloth',
    16,
  );
  kit.ball(0.1, GOLD, 0, 4.02, 0, 'gloss');
  kit.marquee(text, board(text, hex(color)), w, w / 4, { y: 2.9, z: w / 2 + 0.22 }, 0.22);
  fine.box(0.32, 0.2, 0.22, 0x2b2f36, w * 0.24, 1.18, 0.3);
  fine.box(0.24, 0.02, 0.15, CREAM, -w * 0.16, 1.09, w * 0.42, { ry: 0.2 });
  fine.cyl(0.05, 0.05, 0.05, RED, -w * 0.32, 1.1, w * 0.4, 12);
}

function lampPost(kit: Kit, x: number, z: number, h = 4.2) {
  kit.in({ x, z }, () => {
    kit.cyl(0.13, 0.2, 0.5, 0x24463f, 0, 0.25, 0, 10);
    kit.cyl(0.055, 0.075, h, 0x24463f, 0, h / 2, 0, 8);
    kit.ring(0.12, 0.025, GOLD, { y: h * 0.6 }, 'gloss', Math.PI * 2, 12);
    for (const s of [-1, 1]) {
      kit.tube(
        [
          [0, h - 0.5, 0],
          [s * 0.35, h - 0.2, 0],
          [s * 0.55, h - 0.05, 0],
        ],
        0.03,
        0x24463f,
        'matt',
        8,
      );
      kit.ball(0.19, 0xfff0c4, s * 0.58, h + 0.14, 0, 'glow');
      kit.bulb(s * 0.58, h + 0.14, 0, 0xffd9a0, 0, 0.42);
      kit.cyl(0.02, 0.13, 0.14, 0x24463f, s * 0.58, h + 0.38, 0, 8);
    }
    kit.ball(0.08, GOLD, 0, h + 0.05, 0, 'gloss');
  });
}

function avenue({ kit, solid }: Site) {
  // Poles both sides with bulbs zigzagging over, bunting straight across.
  const pole = (x: number, z: number) => {
    kit.cyl(0.07, 0.09, 6.4, CREAM, x, 3.2, z, 8);
    kit.ball(0.14, GOLD, x, 6.45, z, 'gloss');
    for (let i = 0; i < 6; i++) kit.cyl(0.078, 0.078, 0.35, RED, x, 0.8 + i * 1, z, 8);
    solid(x, z, 0.2, 0.2);
  };
  const line = [-87, -75, -63, -51, -39, -27];
  line.forEach((x, i) => {
    pole(x, -7.9);
    pole(x, 7.9);
    kit.bunting([x, 6.1, -7.9], [x, 6.1, 7.9], 0.9, FLAGS);
    const next = line[i + 1];
    if (next === undefined) return;
    kit.string([x, 6.35, -7.9], [next, 6.35, 7.9], 0.8, LAMPS);
    kit.string([x, 6.35, 7.9], [next, 6.35, -7.9], 0.8, LAMPS);
  });
  const east = [20, 31, 42, 53];
  east.forEach((x, i) => {
    pole(x, -7.4);
    pole(x, 7.4);
    kit.bunting([x, 6.1, -7.4], [x, 6.1, 7.4], 0.9, FLAGS);
    const next = east[i + 1];
    if (next === undefined) return;
    kit.string([x, 6.35, -7.4], [next, 6.35, 7.4], 0.8, LAMPS);
    kit.string([x, 6.35, 7.4], [next, 6.35, -7.4], 0.8, LAMPS);
  });
  for (const [x, z] of [
    [-15, -52],
    [-7, -30],
    [-15, -24],
    [-5, 24],
    [-13, 40],
    [-40, 46.8],
    [-70, 40],
    [36.5, -36],
    [45.5, -24],
    [12, -50],
    [45, -50],
    [-56, -48.8],
    [-60, -22],
    [60, 14],
    [24, 40],
  ] as const) {
    lampPost(kit, x, z);
    solid(x, z, 0.3, 0.3);
  }
}

// ----- stalls ------------------------------------------------------------------------------

const PRODUCE = [0xd23a2a, 0xe8b23a, 0x7fa63a, 0xb0507f, 0xf0ead8, 0xe07a2c] as const;

/** The frame every stall shares: posts, counter, walls, a striped roof and its name in lights. */
function shell(
  { kit, fine, solid }: Site,
  index: number,
  side: 1 | -1,
  name: string,
  open = false,
) {
  const { width: w, depth: d } = STALL;
  const colors = STALL_COLORS[(index * 3 + (side > 0 ? 0 : 4)) % STALL_COLORS.length]!;
  const [main, second] = colors;
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    kit.cyl(0.055, 0.055, 2.8, CREAM, a * (w / 2 - 0.08), 1.4, b * (d / 2 - 0.08), 8);
    for (let i = 0; i < 5; i++)
      kit.cyl(0.06, 0.06, 0.26, main, a * (w / 2 - 0.08), 0.35 + i * 0.52, b * (d / 2 - 0.08), 8);
  }
  // Back and sides of cloth in broad stripes.
  const bands = 9;
  for (let i = 0; i < bands; i++) {
    const c = i % 2 ? second : main;
    kit.box(
      w / bands,
      2.7,
      0.03,
      c,
      -w / 2 + ((i + 0.5) / bands) * w,
      1.4,
      -d / 2 + 0.05,
      {},
      'cloth',
    );
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++)
      kit.box(
        0.03,
        2.7,
        d / 5,
        i % 2 ? main : second,
        s * (w / 2 - 0.05),
        1.4,
        -d / 2 + (i + 0.5) * (d / 5),
        {},
        'cloth',
      );
  if (!open) {
    kit.box(w - 0.1, 0.92, 0.5, main, 0, 0.46, d / 2 - 0.35);
    kit.box(w + 0.1, 0.07, 0.78, 0xc58d54, 0, 0.955, d / 2 - 0.33);
    // Swags of cloth and gold studs on the front.
    for (let i = 0; i < 6; i++) {
      const x0 = -w / 2 + 0.08 + (i / 6) * (w - 0.16),
        x1 = x0 + (w - 0.16) / 6;
      kit.scallop([x0, 0.92, d / 2 - 0.075], [x1, 0.92, d / 2 - 0.075], 0.42, second);
      fine.bead(0.045, GOLD, x0, 0.88, d / 2 - 0.06, 'gloss');
    }
    kit.box(w - 0.06, 0.09, 0.54, GOLD, 0, 0.09, d / 2 - 0.35, {}, 'gloss');
  }
  kit.canopy(w + 0.7, d + 0.9, 0.95, colors, 2.78);
  kit.marquee(
    name,
    board(name, hex(main === GOLD ? 0xb8322c : main)),
    4,
    1,
    { y: 3.55, z: d / 2 + 0.5 },
    0.27,
  );
  for (const s of [-1, 1]) kit.cyl(0.03, 0.03, 0.9, CREAM, s * 1.7, 3, d / 2 + 0.38, 6);
  // A lantern and a string of bulbs inside.
  for (const s of [-1, 1]) {
    kit.lathe(
      [
        [0.05, -0.2],
        [0.17, -0.1],
        [0.2, 0.02],
        [0.17, 0.14],
        [0.05, 0.22],
      ],
      s > 0 ? 0xffb347 : 0xff6f61,
      { x: s * 1.3, y: 2.5, z: 0.3 },
      'glow',
      12,
    );
    kit.bulb(s * 1.3, 2.5, 0.3, 0xffc980, 0, 0.3);
  }
  for (let i = 0; i < 11; i++)
    kit.bulb(-w / 2 + (i / 10) * w, 2.72, d / 2 + 0.44, LAMPS[i % LAMPS.length], (i % 4) / 4, 0.13);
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
function heap(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  n: number,
  size: number,
  colors: readonly number[],
  seed = 1,
) {
  const rng = seededRandom(seed);
  kit.lathe(
    [
      [r, 0],
      [r * 0.72, h * 0.45],
      [r * 0.3, h * 0.85],
      [0.001, h],
    ],
    colors[0]!,
    { x, y, z },
    'matt',
    12,
  );
  for (let i = 0; i < n; i++) {
    const q = Math.sqrt(rng()),
      a = rng() * 6.28;
    kit.bead(
      size * (0.7 + rng() * 0.6),
      colors[Math.floor(rng() * colors.length)]!,
      x + Math.cos(a) * r * q,
      y + h * (1 - q * q) + size * 0.2,
      z + Math.sin(a) * r * q,
    );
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
  const goods: Record<string, () => void> = {
    barfi: () => {
      // A glass case of sweets on three shelves, and pyramids of laddu on top of the counter.
      for (let s = 0; s < 3; s++) {
        const y = top + 0.02 + s * 0.17,
          z = front + 0.12 - s * 0.16;
        fine.box(3.4, 0.012, 0.3, 0xe6eef0, -0.4, y - 0.008, z, {}, 'gloss');
        for (let t = 0; t < 6; t++) {
          const x = -1.84 + t * 0.57;
          tray(fine, x, y, z, 0.5, 0.26, s === 1 ? 0xd9b25a : STEEL);
          const color = [CASHEW, 0xb8cf86, 0xe7b27a, 0xf0a7b4, 0x8f5a34, 0xf4efe2][
            (t + s * 2) % 6
          ]!;
          for (let a = 0; a < 7; a++)
            for (let b = 0; b < 4; b++)
              if (rng() > 0.12)
                barfi(
                  fine,
                  x - 0.2 + a * 0.066 + (b % 2) * 0.02,
                  y + 0.006,
                  z - 0.09 + b * 0.055,
                  0,
                  color,
                );
          for (let a = 0; a < 5; a++)
            barfi(fine, x - 0.14 + a * 0.066, y + 0.026, z - 0.03, 0.1, color);
        }
      }
      for (const [x, c] of [
        [1.65, 0xf29a1c],
        [2.12, 0xe0781a],
      ] as const)
        for (let layer = 0; layer < 5; layer++)
          for (let i = 0; i < 5 - layer; i++)
            for (let k = 0; k < 5 - layer; k++)
              fine.bead(
                0.036,
                c,
                x - 0.14 + (i + layer / 2) * 0.07,
                top + 0.036 + layer * 0.056,
                front - 0.12 + (k + layer / 2) * 0.07,
              );
      pot(fine, 1.9, top, front - 0.42, 0.17, 0.16, SILVER, 0xc98a3a);
      for (let i = 0; i < 9; i++)
        fine.bead(
          0.036,
          0x7a3415,
          1.9 + Math.cos(i * 2.4) * 0.1,
          top + 0.15,
          front - 0.42 + Math.sin(i * 2.4) * 0.1,
          'gloss',
        );
    },
    jalebi: () => {
      stove(kit, -1.4, 0.2);
      // A wide iron pan of oil with coils frying in it.
      kit.lathe(
        [
          [0.02, 0],
          [0.34, 0.03],
          [0.47, 0.14],
          [0.5, 0.15],
        ],
        IRON,
        { x: -1.4, y: 0.82, z: 0.2 },
        'gloss',
      );
      kit.cyl(0.42, 0.42, 0.012, 0xd98a1a, -1.4, 0.94, 0.2, 24, 'gloss');
      for (let i = 0; i < 8; i++)
        jalebi(
          fine,
          -1.4 + Math.cos(i * 2.4) * 0.09 * Math.sqrt(i + 1),
          0.945,
          0.2 + Math.sin(i * 2.4) * 0.09 * Math.sqrt(i + 1),
          i,
          1.25,
          2.4,
        );
      tray(fine, 0.35, top, front, 1.5, 0.52, 0xd9b25a);
      for (let layer = 0; layer < 5; layer++)
        for (let i = 0; i < 15 - layer * 3; i++) {
          const spread = 0.62 - layer * 0.12;
          jalebi(
            fine,
            0.35 + (rng() * 2 - 1) * spread,
            top + 0.012 + layer * 0.018,
            front + (rng() * 2 - 1) * (0.2 - layer * 0.03),
            i * 1.7,
            1.05,
            2.4,
          );
        }
      pot(fine, 1.75, top, front, 0.24, 0.17, 0xb87333, SYRUP);
    },
    momo: () => {
      stove(kit, -1.3, 0.3);
      for (const [x, n] of [
        [-1.3, 4],
        [0.9, 3],
        [1.55, 2],
      ] as const)
        for (let i = 0; i < n; i++) {
          const y = (x < 0 ? 0.82 : top) + i * 0.13,
            z = x < 0 ? 0.3 : front;
          fine.cyl(0.29, 0.29, 0.115, 0xcfa468, x, y + 0.06, z, 20);
          fine.ring(0.292, 0.012, 0x8a5f2e, { x, y: y + 0.02, z }, 'matt', 6.284, 20);
          fine.ring(0.292, 0.012, 0x8a5f2e, { x, y: y + 0.105, z }, 'matt', 6.284, 20);
          if (i === n - 1)
            for (let k = 0; k < 14; k++) {
              const a = k * 2.4,
                r = 0.058 * Math.sqrt(k + 0.4);
              momo(fine, x + Math.cos(a) * r, y + 0.118, z + Math.sin(a) * r);
            }
        }
      for (let i = 0; i < 4; i++)
        fine.in({ x: -0.55 + i * 0.32, y: top, z: front + 0.12 }, () => {
          leafPlate(fine, 0.1);
          for (let k = 0; k < 6; k++)
            momo(fine, Math.cos(k * 1.05) * 0.05, 0.007, Math.sin(k * 1.05) * 0.05);
        });
      for (const [x, c] of [
        [0.35, 0xc92a18],
        [0.47, 0xd98a1a],
        [-0.8, 0x6c8f2e],
      ] as const) {
        fine.cyl(0.035, 0.04, 0.16, c, x, top + 0.08, front - 0.15, 10, 'gloss');
        fine.cyl(0.006, 0.02, 0.05, CREAM, x, top + 0.185, front - 0.15, 8);
      }
    },
    chatpate: () => {
      const bowls = [
        0xf3dfae, 0xb0507f, 0xd23a2a, 0x7fa63a, 0xe8c36a, 0xf0ead8, 0x8d5a2a, 0x4f8a3a,
      ];
      bowls.forEach((c, i) => {
        const x = -1.9 + (i % 4) * 0.58,
          z = front + 0.12 - Math.floor(i / 4) * 0.34;
        pot(fine, x, top, z, 0.17, 0.11, i % 2 ? STEEL : 0xd9b25a, c);
        heap(fine, x, top + 0.09, z, 0.14, 0.1, 34, 0.013, [c, c, 0xe9d29a], i + 5);
      });
      heap(
        fine,
        1.1,
        top,
        front - 0.05,
        0.42,
        0.34,
        220,
        0.016,
        [0xf3dfae, 0xf7e9c6, 0xe8cd8d],
        40,
      );
      for (let i = 0; i < 7; i++) {
        fine.bead(
          0.034,
          i % 2 ? 0xe9d43a : 0xa6bf3a,
          1.7 + (i % 3) * 0.075,
          top + 0.034 + Math.floor(i / 5) * 0.05,
          front - 0.1 + Math.floor(i / 3) * 0.075,
          'gloss',
        );
      }
      for (let i = 0; i < 6; i++)
        fine.add(
          new THREE.ConeGeometry(0.045, 0.16, 10, 1, true),
          0xe7e1cf,
          {
            x: 1.75 + (i % 3) * 0.1,
            y: top + 0.08,
            z: front + 0.17 - Math.floor(i / 3) * 0.1,
            rx: Math.PI,
          },
          'cloth',
        );
      // Strings of snack packets and chillies hung from the roof.
      for (let s = 0; s < 6; s++)
        for (let k = 0; k < 6; k++)
          fine.box(
            0.17,
            0.2,
            0.05,
            FLAGS[(s + k) % 7]!,
            -2 + s * 0.8,
            2.5 - k * 0.21,
            front - 0.25 - (s % 2) * 0.1,
            { ry: ((s * k) % 3) * 0.2 },
            'gloss',
          );
    },
    panipuri: () => {
      // A glass-sided box heaped with crisp shells.
      fine.box(1.5, 0.03, 0.62, 0xd9b25a, -0.9, top + 0.02, front - 0.04, {}, 'gloss');
      for (let layer = 0; layer < 7; layer++)
        for (let i = 0; i < 60 - layer * 8; i++) {
          const w = 0.7 - layer * 0.075,
            d = 0.27 - layer * 0.032;
          puri(
            fine,
            -0.9 + (rng() * 2 - 1) * w,
            top + 0.055 + layer * 0.034,
            front - 0.04 + (rng() * 2 - 1) * d,
          );
        }
      for (const s of [-1, 1])
        fine.box(0.02, 0.4, 0.62, 0xd9b25a, -0.9 + s * 0.75, top + 0.22, front - 0.04, {}, 'gloss');
      pot(kit, 0.45, top, front - 0.05, 0.27, 0.36, 0xb87333, 0x5d7c2a);
      pot(kit, 1.08, top, front - 0.05, 0.22, 0.3, STEEL, 0x7a3d1a);
      pot(fine, 1.62, top, front, 0.18, 0.13, STEEL, 0xe4c987);
      heap(fine, 1.62, top + 0.11, front, 0.15, 0.09, 50, 0.017, [0xe4c987, 0xd9b36a, 0x5f8a34], 8);
      for (let i = 0; i < 7; i++)
        fine.in({ x: 2.05, y: top + i * 0.006, z: front }, () => leafPlate(fine, 0.1));
    },
    selroti: () => {
      stove(kit, -1.5, 0.2);
      pot(kit, -1.5, 0.82, 0.2, 0.42, 0.16, IRON, 0xc98a2a);
      for (let i = 0; i < 4; i++)
        selroti(
          fine,
          -1.5 + (i % 2 ? 0.16 : -0.16),
          0.965,
          0.2 + (i > 1 ? 0.16 : -0.16),
          {},
          0.075,
        );
      for (let s = 0; s < 4; s++) {
        fine.cyl(0.016, 0.016, 0.62, WOOD, -0.3 + s * 0.42, top + 0.31, front - 0.12, 8);
        fine.cyl(0.13, 0.13, 0.02, WOOD, -0.3 + s * 0.42, top + 0.01, front - 0.12, 14);
        for (let k = 0; k < 14 - s * 2; k++)
          selroti(
            fine,
            -0.3 + s * 0.42 + (rng() - 0.5) * 0.02,
            top + 0.02 + k * 0.034,
            front - 0.12 + (rng() - 0.5) * 0.02,
            { ry: k },
            0.085,
          );
      }
      tray(fine, 1.75, top, front, 0.75, 0.5, 0xd9b25a);
      for (let i = 0; i < 16; i++)
        selroti(
          fine,
          1.5 + (i % 4) * 0.15,
          top + 0.015 + Math.floor(i / 8) * 0.03,
          front - 0.15 + (Math.floor(i / 4) % 2) * 0.22,
          { rx: 0.25 },
          0.07,
        );
    },
    candyfloss: () => {
      // The spinner: a drum with a ring of pink inside.
      kit.cyl(0.5, 0.42, 0.2, 0xe7edf0, -1.2, top + 0.1, front - 0.12, 26, 'gloss');
      kit.ring(0.5, 0.03, STEEL, { x: -1.2, y: top + 0.2, z: front - 0.12 }, 'gloss');
      kit.ring(0.36, 0.085, 0xffb4d6, { x: -1.2, y: top + 0.2, z: front - 0.12 });
      kit.cyl(0.07, 0.09, 0.13, STEEL, -1.2, top + 0.24, front - 0.12, 12, 'gloss');
      const colors = [0xff9fcb, 0x9fd4ff, 0xffe08a, 0xc9a6ff];
      for (let i = 0; i < 12; i++) {
        const x = -0.35 + (i % 6) * 0.47,
          z = front - 0.02 - Math.floor(i / 6) * 0.36;
        floss(fine, x, top - 0.02 + Math.floor(i / 6) * 0.22, z, colors[i % 4], 1, 0.98);
      }
      kit.box(2.9, 0.05, 0.62, 0xf7c6dc, 0.85, top + 0.02, front - 0.12);
      for (let i = 0; i < 9; i++)
        floss(fine, -2 + i * 0.5, 2.05, front - 0.45, colors[(i + 2) % 4], 1, 0.9);
      fine.box(4.4, 0.04, 0.05, CREAM, 0, 2.05, front - 0.45);
    },
    popcorn: () => {
      kit.in({ x: -0.9, z: front - 0.1, y: top - 0.05 }, () => {
        kit.box(1.15, 0.16, 0.7, RED, 0, 0.08, 0, {}, 'gloss');
        kit.box(1.2, 0.2, 0.74, RED, 0, 1.12, 0, {}, 'gloss');
        kit.box(1.3, 0.05, 0.84, GOLD, 0, 1.24, 0, {}, 'gloss');
        for (const [a, b] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const)
          kit.cyl(0.02, 0.02, 0.88, GOLD, a * 0.56, 0.6, b * 0.33, 8, 'gloss');
        pot(kit, 0.2, 0.62, 0, 0.17, 0.17, STEEL, 0xfbe7ad);
        kit.cyl(0.01, 0.01, 0.3, STEEL, 0.2, 0.92, 0, 6, 'gloss');
        for (let i = 0; i < 330; i++) {
          const x = (rng() * 2 - 1) * 0.52,
            z = (rng() * 2 - 1) * 0.29;
          popped(fine, x, 0.18 + rng() * (0.28 - Math.abs(x + 0.2) * 0.26), z, rng() * 6, 2.1);
        }
        kit.box(1, 0.02, 0.5, 0xffe9b8, 0, 1.01, 0, {}, 'glow');
        kit.sign('POPCORN', board('POPCORN', '#d4252f'), 1.1, 0.19, { y: 1.12, z: 0.375 });
      });
      for (let i = 0; i < 10; i++)
        fine.in(
          { x: 0.35 + (i % 5) * 0.36, y: top, z: front + 0.12 - Math.floor(i / 5) * 0.26 },
          () => {
            fine.add(
              new THREE.CylinderGeometry(0.075, 0.055, 0.22, 14, 1, true),
              (x, _y, z) => (Math.floor((Math.atan2(z, x) / Math.PI) * 7 + 7) % 2 ? RED : 0xfff7ea),
              { y: 0.11 },
              'cloth',
            );
            for (let k = 0; k < 24; k++)
              popped(
                fine,
                Math.cos(k * 2.4) * 0.014 * Math.sqrt(k),
                0.22 + (1 - k / 24) * 0.04,
                Math.sin(k * 2.4) * 0.014 * Math.sqrt(k),
                k,
                1.5,
              );
          },
        );
    },
    kulfi: () => {
      // Clay pots packed in ice, and a fan of kulfi on sticks.
      kit.box(1.9, 0.3, 0.6, 0x9fd0dc, -1, top + 0.15, front - 0.08, {}, 'gloss');
      heap(
        fine,
        -1,
        top + 0.29,
        front - 0.08,
        0.28,
        0.1,
        90,
        0.035,
        [0xe4f3f7, 0xcfe8ef, 0xffffff],
        21,
      );
      for (let i = 0; i < 6; i++)
        fine.lathe(
          [
            [0.05, 0],
            [0.1, 0.07],
            [0.09, 0.15],
            [0.06, 0.18],
            [0.075, 0.2],
          ],
          0xb5643a,
          { x: -1.7 + i * 0.28, y: top + 0.28, z: front - 0.08 + (i % 2) * 0.14 },
          'matt',
          12,
        );
      const tones = [0xdfe3ae, 0xf6c98a, 0xf3b6c4, 0xf3e8cf];
      for (let i = 0; i < 16; i++)
        fine.in(
          { x: 0.35 + (i % 8) * 0.24, y: top, z: front + 0.1 - Math.floor(i / 8) * 0.24, rx: 0.12 },
          () => {
            fine.box(0.014, 0.12, 0.005, 0xd9b98a, 0, 0.06, 0);
            fine.cyl(0.02, 0.032, 0.15, tones[i % 4]!, 0, 0.18, 0, 12, 'gloss');
          },
        );
      kit.box(1.95, 0.06, 0.45, WOOD, 1.2, top + 0.02, front - 0.02);
    },
    chiya: () => {
      stove(kit, -1.5, 0.3);
      for (const [x, y, z, s] of [
        [-1.5, 0.82, 0.3, 1.3],
        [-0.55, top, front - 0.1, 1],
        [0.05, top, front - 0.14, 0.85],
      ] as const)
        kit.in({ x, y, z, sx: s, sy: s, sz: s }, () => {
          kit.lathe(
            [
              [0.13, 0],
              [0.19, 0.05],
              [0.19, 0.16],
              [0.1, 0.24],
              [0.09, 0.26],
              [0.02, 0.3],
            ],
            x < -1 ? 0x8d949a : 0xc9a24a,
            {},
            'gloss',
          );
          kit.ball(0.024, IRON, 0, 0.32, 0);
          kit.tube(
            [
              [0.16, 0.08, 0],
              [0.26, 0.14, 0],
              [0.29, 0.25, 0],
            ],
            0.022,
            x < -1 ? 0x8d949a : 0xc9a24a,
            'gloss',
          );
          kit.tube(
            [
              [-0.12, 0.24, 0],
              [-0.08, 0.4, 0],
              [0.08, 0.4, 0],
              [0.12, 0.24, 0],
            ],
            0.012,
            IRON,
          );
        });
      for (let i = 0; i < 18; i++) {
        const x = 0.6 + (i % 6) * 0.2,
          z = front + 0.14 - Math.floor(i / 6) * 0.2;
        fine.cyl(0.042, 0.034, 0.11, i < 11 ? 0xb8794a : 0xdfe9ea, x, top + 0.055, z, 12, 'gloss');
        fine.ring(0.042, 0.004, 0xeef4f5, { x, y: top + 0.11, z }, 'gloss', 6.284, 12);
      }
      for (let i = 0; i < 4; i++) {
        fine.cyl(
          0.09,
          0.09,
          0.22,
          [0xcdb58a, 0x8b5a2e, 0x6f8f4a, 0xb0432e][i]!,
          -2.1 + i * 0.24,
          1.72,
          -1.6,
          14,
          'gloss',
        );
        fine.cyl(0.092, 0.092, 0.03, IRON, -2.1 + i * 0.24, 1.84, -1.6, 14);
      }
      kit.box(2.2, 0.05, 0.3, WOOD, -1.7 + 0.35, 1.6, -1.62);
    },
  };
  kit.in(stallPlace(index, 1), () =>
    fine.in(stallPlace(index, 1), () => {
      shell(site, index, 1, name);
      goods[id]!();
      // A shelf of jars at the back, and the price.
      kit.box(4.4, 0.05, 0.32, WOOD, 0, 1.25, -1.7);
      for (let i = 0; i < 12; i++)
        fine.cyl(
          0.075,
          0.075,
          0.2,
          PRODUCE[(i + index) % PRODUCE.length]!,
          -2 + i * 0.36,
          1.38,
          -1.7,
          10,
          'gloss',
        );
      const price = FOODS[index]!;
      fine.sign(
        `price ${price.id}`,
        (g, w, h) => {
          g.fillStyle = '#23302b';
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
            '#23302b',
          );
        },
        1.2,
        0.3,
        { x: -1.75, y: 0.55, z: STALL.depth / 2 + 0.0 },
      );
    }),
  );
}

function gameStall(site: Site, id: string, name: string, index: number) {
  const { kit, fine } = site;
  const front = STALL.depth / 2 - 0.33;
  const open = id === 'striker' || id === 'hoops';
  kit.in(stallPlace(index, -1), () =>
    fine.in(stallPlace(index, -1), () => {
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
      if (id === 'burja') {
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
    }),
  );
}
/** One of langur burja's six signs, drawn big: a flag, a crown, a brick and three suits. */
export function signFace(g: CanvasRenderingContext2D, w: number, h: number, index: number) {
  g.fillStyle = index % 2 ? '#fbe8c0' : '#fff7e4';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#7a1c22';
  g.lineWidth = 10;
  g.strokeRect(6, 6, w - 12, h - 12);
  const red = index === 0 || index === 1 || index === 2;
  g.fillStyle = red ? '#cf1f2b' : '#1b1d24';
  g.strokeStyle = g.fillStyle;
  const x = w / 2,
    y = h / 2,
    s = h * 0.34;
  g.beginPath();
  if (index === 0) {
    g.fillRect(x - s, y - s, s * 0.14, s * 2);
    g.moveTo(x - s * 0.86, y - s);
    g.lineTo(x + s, y - s * 0.4);
    g.lineTo(x - s * 0.86, y + s * 0.2);
    g.fill();
  } else if (index === 1) {
    g.moveTo(x - s, y + s * 0.7);
    for (const [a, b] of [
      [-1, -0.6],
      [-0.5, 0.1],
      [0, -1],
      [0.5, 0.1],
      [1, -0.6],
      [1, 0.7],
    ] as const)
      g.lineTo(x + a * s, y + b * s);
    g.fill();
  } else if (index === 2) {
    g.moveTo(x, y - s);
    g.lineTo(x + s * 0.72, y);
    g.lineTo(x, y + s);
    g.lineTo(x - s * 0.72, y);
    g.fill();
  } else {
    const lobe = (a: number, b: number, r: number) => {
      g.beginPath();
      g.arc(x + a * s, y + b * s, r * s, 0, Math.PI * 2);
      g.fill();
    };
    if (index === 3) {
      // Paan: a heart.
      g.fillStyle = '#cf1f2b';
      lobe(-0.42, -0.3, 0.47);
      lobe(0.42, -0.3, 0.47);
      g.beginPath();
      g.moveTo(x - s * 0.84, y - s * 0.05);
      g.lineTo(x, y + s);
      g.lineTo(x + s * 0.84, y - s * 0.05);
      g.fill();
    } else {
      if (index === 4) {
        lobe(-0.4, 0.2, 0.44);
        lobe(0.4, 0.2, 0.44);
        g.beginPath();
        g.moveTo(x - s * 0.82, y + s * 0.02);
        g.lineTo(x, y - s);
        g.lineTo(x + s * 0.82, y + s * 0.02);
        g.fill();
      } else {
        lobe(0, -0.5, 0.42);
        lobe(-0.46, 0.18, 0.42);
        lobe(0.46, 0.18, 0.42);
      }
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + s * 0.4, y + s);
      g.lineTo(x - s * 0.4, y + s);
      g.fill();
    }
  }
}

function prizeStall({ kit, fine, solid }: Site) {
  const { x, z } = PRIZE_STALL;
  kit.in({ x, z }, () =>
    fine.in({ x, z }, () => {
      kit.box(6, 0.95, 0.7, PURPLE, 0, 0.475, 1.65);
      kit.box(6.2, 0.07, 0.9, GOLD, 0, 0.98, 1.65, {}, 'gloss');
      kit.box(6, 2.9, 0.08, 0x3a2360, 0, 1.45, -1.9);
      for (const s of [-1, 1]) kit.box(0.08, 2.9, 3.6, 0x4c2f7d, s * 3, 1.45, -0.1);
      kit.canopy(6.8, 4.8, 1.1, [PURPLE, 0xf7d774], 2.9);
      kit.marquee('PRIZES', board('PRIZES', '#5d3292'), 4.6, 1.15, { y: 3.75, z: 2.5 }, 0.27);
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
    }),
  );
  solid(x, z + 0.05, 6.2, 4.1);
}
function rocketStall({ kit, fine, solid }: Site) {
  const { x, z } = ROCKET_STALL;
  kit.in({ x, z }, () =>
    fine.in({ x, z }, () => {
      kit.box(4.6, 0.95, 0.7, 0x1d2a55, 0, 0.475, 1.65);
      kit.box(4.8, 0.07, 0.9, RED, 0, 0.98, 1.65);
      kit.box(4.6, 2.8, 0.08, 0x141d3d, 0, 1.4, -1.6);
      kit.canopy(5.4, 4.4, 1, [0x1d2a55, 0xf2c14b], 2.85);
      for (const a of [-1, 1])
        for (const b of [-1, 1]) kit.cyl(0.05, 0.05, 2.85, CREAM, a * 2.25, 1.42, b * 1.7, 8);
      kit.marquee('FIREWORKS', board('FIREWORKS', '#1d2a55'), 4, 1, { y: 3.6, z: 2.35 }, 0.27);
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
    }),
  );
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
      [0xf59a18, 0xf2700f, 0xf7d117, 0xe0455c, 0xfff3e0][Math.floor((q / r) * 5)]!,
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
    'matt',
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
      'matt',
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
    'matt',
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
    lampPost(kit, x, z, 4.6);
    solid(x, z, 0.3, 0.3);
    const b = a + Math.PI / 3;
    kit.string([x, 4.6, z], [Math.cos(b) * 16.4, 4.6, Math.sin(b) * 16.4], 1, LAMPS);
    kit.bunting([x, 4.2, z], [Math.cos(b) * 16.4, 4.2, Math.sin(b) * 16.4], 1.1, FLAGS);
  }
}

function park(site: Site) {
  const { kit, fine, solid } = site;
  kit.in({ x: -74, z: -20.5 }, () => {
    kit.marquee('CHILDRENS PARK', board("CHILDREN'S PARK", '#2f8a46'), 5.2, 1.3, { y: 3.3 }, 0.3);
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
      const colors = STALL_COLORS[(i + row * 3) % STALL_COLORS.length]!;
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
        kit.cyl(0.03, 0.03, 2.7, CREAM, 0, 1.35, 0, 8);
        kit.lathe(
          [
            [1.75, 2.28],
            [1.1, 2.52],
            [0.4, 2.78],
            [0.02, 2.9],
          ],
          (px, _y, pz) =>
            Math.floor((Math.atan2(pz, px) / Math.PI) * 5 + 5) % 2 ? colors[0] : colors[1],
          {},
          'cloth',
          20,
        );
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * 6.283,
            b = ((k + 1) / 10) * 6.283;
          kit.scallop(
            [Math.cos(a) * 1.75, 2.28, Math.sin(a) * 1.75],
            [Math.cos(b) * 1.75, 2.28, Math.sin(b) * 1.75],
            0.2,
            colors[k % 2]!,
          );
          kit.bulb(Math.cos(a) * 1.7, 2.3, Math.sin(a) * 1.7, 0xffd27a, (k % 4) / 4, 0.11);
        }
        // What people are in the middle of eating.
        fine.in({ x: -0.6, y: 0.78, z: 0.2 }, () => {
          leafPlate(fine, 0.11);
          for (let k = 0; k < 4; k++)
            momo(fine, Math.cos(k * 1.6) * 0.05, 0.007, Math.sin(k * 1.6) * 0.05);
        });
        fine.in({ x: 0.55, y: 0.78, z: -0.2 }, () => {
          leafPlate(fine, 0.11);
          for (let k = 0; k < 3; k++) jalebi(fine, k * 0.04 - 0.04, 0.008 + k * 0.006, 0, k);
        });
        for (const [px, pz] of [
          [0.2, 0.25],
          [-0.25, -0.24],
        ] as const)
          fine.cyl(0.034, 0.028, 0.09, 0xb8794a, px, 0.82, pz, 10, 'gloss');
      });
      solid(x, z, 2.3, 1.9, 0.8);
      for (const s of [-1, 1])
        for (const e of [-0.6, 0.6])
          site.seats.push({ x: x + e, z: z + s * 0.82, angle: s > 0 ? 0 : Math.PI, table: true });
    }
  // Bins, shaped like open-mouthed frogs, because children feed them.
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
    kit.canopy(width + 1.2, 2.4, 0.6, [TEAL, CREAM], 4.95);
    kit.marquee('PHOTO WALL', board('PHOTO WALL', '#1b7f78'), 6.4, 1.1, { y: 5.85, z: 1.05 }, 0.28);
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
        sky.addColorStop(0, '#3d6fc2');
        sky.addColorStop(0.55, '#f7b26a');
        sky.addColorStop(1, '#f9d9a0');
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);
        for (const [color, base, tall, step] of [
          ['#e8eef6', 0.62, 0.42, 90],
          ['#6d86ad', 0.72, 0.24, 64],
          ['#3f7a52', 0.88, 0.14, 120],
        ] as const) {
          g.fillStyle = color;
          g.beginPath();
          g.moveTo(0, h);
          for (let px = 0; px <= w + step; px += step / 2)
            g.lineTo(
              px,
              h * (base - ((px / (step / 2)) % 2 ? tall : tall * 0.3) * (0.7 + 0.3 * Math.sin(px))),
            );
          g.lineTo(w, h);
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
    kit.box(w, h, d, 0x2c2436, 0, h / 2, 0);
    kit.box(w, 0.05, d, 0x6d4a30, 0, h + 0.02, 0);
    for (let i = 0; i < 14; i++)
      kit.scallop(
        [-w / 2 + (i / 14) * w, h, d / 2 + 0.02],
        [-w / 2 + ((i + 1) / 14) * w, h, d / 2 + 0.02],
        0.8,
        i % 2 ? GOLD : RED,
      );
    // Truss: four towers and a grid on top with lights.
    const truss = (a: [number, number, number], b: [number, number, number]) => {
      const along = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const n = Math.max(2, Math.round(along.length() / 0.7));
      const p = 0.17;
      const off: [number, number, number][] =
        Math.abs(along.y) > 1
          ? [
              [p, 0, p],
              [-p, 0, p],
              [-p, 0, -p],
              [p, 0, -p],
            ]
          : Math.abs(along.x) > 1
            ? [
                [0, p, p],
                [0, -p, p],
                [0, -p, -p],
                [0, p, -p],
              ]
            : [
                [p, p, 0],
                [-p, p, 0],
                [-p, -p, 0],
                [p, -p, 0],
              ];
      const on = (t: number, o: [number, number, number]): [number, number, number] => [
        a[0] + along.x * t + o[0],
        a[1] + along.y * t + o[1],
        a[2] + along.z * t + o[2],
      ];
      off.forEach((o, k) => {
        kit.bar(on(0, o), on(1, o), 0.022, STEEL, 'gloss', 5);
        for (let i = 0; i < n; i++)
          kit.bar(on(i / n, o), on((i + 1) / n, off[(k + 1) % 4]!), 0.011, STEEL, 'gloss', 4);
      });
    };
    const top = 6.8;
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        truss([(a * w) / 2, 0, (b * d) / 2], [(a * w) / 2, top, (b * d) / 2]);
    for (const b of [-1, 1]) truss([-w / 2, top, (b * d) / 2], [w / 2, top, (b * d) / 2]);
    for (const a of [-1, 1]) truss([(a * w) / 2, top, -d / 2], [(a * w) / 2, top, d / 2]);
    for (let i = 0; i < 9; i++) {
      const px = -w / 2 + ((i + 0.5) / 9) * w;
      const c = [0xff5a6e, 0x5ac8ff, 0xffd257, 0xb07bff, 0x6dffa0][i % 5]!;
      kit.cyl(0.1, 0.16, 0.34, 0x17191e, px, top - 0.35, d / 2, 10, 'matt', { rx: 0.7 });
      kit.cyl(0.14, 0.14, 0.02, c, px, top - 0.48, d / 2 + 0.11, 12, 'glow', { rx: 0.7 });
      kit.bulb(px, top - 0.5, d / 2 + 0.13, c, (i % 3) / 3, 0.45);
    }
    kit.box(w - 0.6, 4.6, 0.1, 0x1a1428, 0, h + 2.4, -d / 2 + 0.3);
    kit.sign(
      'stage',
      (g, sw, sh) => {
        g.fillStyle = '#1a1230';
        g.fillRect(0, 0, sw, sh);
        for (let i = 0; i < 18; i++) {
          g.fillStyle = `hsl(${i * 20} 85% 58% / .8)`;
          g.beginPath();
          g.moveTo(sw / 2, sh);
          g.lineTo((i / 18) * sw * 1.6 - sw * 0.3, -10);
          g.lineTo(((i + 0.5) / 18) * sw * 1.6 - sw * 0.3, -10);
          g.fill();
        }
        lettering(g, 'MELA', sw / 2, sh * 0.42, 150, sw - 40, '#fff4cf', '#7a1457');
        lettering(g, 'LIVE TONIGHT', sw / 2, sh * 0.76, 54, sw - 80, '#ffd257', '#7a1457');
      },
      9,
      4.4,
      { y: h + 2.4, z: -d / 2 + 0.37 },
      2,
    );
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        kit.box(1.3, 1.25, 1, 0x15171b, s * (w / 2 + 1.1), 0.65 + k * 1.28, d / 2 - 0.6);
        for (const e of [-0.28, 0.28])
          kit.cyl(
            0.24,
            0.26,
            0.05,
            0x2b2f36,
            s * (w / 2 + 1.1) + e,
            0.65 + k * 1.28,
            d / 2 - 0.09,
            16,
            'gloss',
            { rx: Math.PI / 2 },
          );
      }
    }
    // Drums, a harmonium and two microphones.
    for (const [px, pz, r, c] of [
      [-2.6, -0.6, 0.3, 0xb5643a],
      [-1.9, -0.4, 0.22, SILVER],
      [-3.3, -0.4, 0.26, RED],
    ] as const) {
      kit.cyl(r, r * 0.86, r * 1.7, c, px, h + r * 0.9, pz, 18, 'gloss');
      kit.cyl(r * 0.95, r * 0.95, 0.02, CREAM, px, h + r * 1.76, pz, 18);
      kit.cyl(r * 0.38, r * 0.38, 0.022, 0x1b1b1b, px, h + r * 1.77, pz, 14);
    }
    kit.box(0.7, 0.3, 0.36, 0x8a4b26, 2.6, h + 0.6, -0.5, {}, 'gloss');
    kit.box(0.62, 0.02, 0.14, 0xf8f4ea, 2.6, h + 0.76, -0.38);
    kit.box(0.6, 0.45, 0.3, DARKWOOD, 2.6, h + 0.22, -0.5);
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
  for (const s of [-1, 1]) {
    solid(x + s * (w / 2 + 1.1), z + d / 2 - 0.6, 1.3, 1);
    solid(x + (s * w) / 2, z + d / 2, 0.5, 0.5);
  }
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
  // The dance floor: squares that light up.
  const f = STAGE.floor;
  for (let a = 0; a < 9; a++)
    for (let b = 0; b < 6; b++)
      kit.box(
        1.36,
        0.06,
        1.36,
        [0x8f1f3d, 0x15578a, 0x8f6d14, 0x4a2a94, 0x18744a][(a * 2 + b * 3) % 5]!,
        f.x - 5.6 + a * 1.4,
        0.07,
        f.z - 3.5 + b * 1.4,
        {},
        'glow',
      );
}

// ----- pay booths, queues and the rest --------------------------------------------------------

const RIDE_COLORS: Partial<Record<RideId, number>> = {
  wheel: 0x2f62b8,
  ship: 0x8a3b1f,
  carousel: PINK,
  swing: TEAL,
  tower: 0x3b2f6b,
  cups: 0xe8702a,
  coaster: 0x1f7a4a,
  slide: RED,
  wall: 0xa3281f,
  dodgems: 0x24407c,
  castle: GOLD,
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
      fine.in({ x: kx, z: kz, ry: Math.atan2(-dx, -dz) }, () =>
        kiosk(kit, fine, ride.name.toUpperCase(), color, 1.7),
      ),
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
          kit.cyl(0.035, 0.045, 1, GOLD, p[0], 0.5, p[2], 8, 'gloss');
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
  // Toilets, first aid and the generator, along the back fence.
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
  kit.in({ x: 88, z: -78 }, () => {
    kit.box(4.2, 2, 2, 0xd8a020, 0, 1.3, 0);
    for (let i = 0; i < 9; i++) kit.box(0.08, 1.4, 0.04, IRON, -1.6 + i * 0.4, 1.3, 1.02);
    for (const s of [-1, 1])
      kit.cyl(0.42, 0.42, 0.25, 0x17191c, s * 1.3, 0.42, 1, 16, 'matt', { rx: Math.PI / 2 });
    kit.cyl(0.08, 0.08, 0.8, IRON, 1.4, 2.6, 0, 8);
  });
  solid(88, -78, 4.4, 2.4);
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
  // Hay bales by the car park.
  for (const [x, z] of [
    [-104, 24],
    [-104, 25.2],
    [-104, -26],
    [-104, -22],
  ] as const) {
    kit.box(0.6, 0.55, 1.1, 0xd9b45c, x, 0.28, z);
    solid(x, z, 0.6, 1.1, 0.55);
  }
}
/** Where the trees stand: round the fence, in the park and by the food court. */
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
