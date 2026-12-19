import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { City } from './City.js';
import { InteriorBuilder, type Rect } from './Interiors.js';
import type { Point3 } from './Venues.js';
import type { PictogramName } from '../ui/Pictograms.js';
import { seededRandom } from '../core/math.js';

/**
 * The street-level shops of Bay City. Every storefront is a real room behind its glass:
 * walk in through the door and look round a noodle bar, a barber's, a pharmacy, a
 * laundromat, a taqueria, a coffee house, a bookshop, a hardware store, a motel lobby, a
 * nightclub, an arcade, a surf shop or a boutique. Each kind has its own fittings; the
 * structure (walls, glass, doorstep, ceiling) is shared.
 */
export type ShopKind =
  | 'noodles'
  | 'pharmacy'
  | 'barber'
  | 'laundromat'
  | 'taqueria'
  | 'coffee'
  | 'books'
  | 'hardware'
  | 'motel'
  | 'club'
  | 'arcade'
  | 'surf'
  | 'boutique';

export const SHOP_KINDS: Record<
  ShopKind,
  { title: string; detail: string; color: string; icon: PictogramName }
> = {
  noodles: {
    title: 'Noodle bar',
    detail: 'Ramen at the counter, red lanterns overhead.',
    color: '#ff8a7a',
    icon: 'noodles',
  },
  pharmacy: {
    title: 'Pharmacy',
    detail: 'Aisles of remedies and a prescription counter.',
    color: '#7fe3a0',
    icon: 'pharmacy',
  },
  barber: {
    title: 'Barber',
    detail: 'Three chairs, a long mirror and the pole outside.',
    color: '#9cc8ff',
    icon: 'barber',
  },
  laundromat: {
    title: 'Laundromat',
    detail: 'Washers, dryers and a folding table.',
    color: '#a9e6ff',
    icon: 'laundromat',
  },
  taqueria: {
    title: 'Taqueria',
    detail: 'Tacos, paper flags and a salsa bar.',
    color: '#ffc26b',
    icon: 'taqueria',
  },
  coffee: {
    title: 'Coffee house',
    detail: 'Espresso bar, pastry case and window tables.',
    color: '#e0b48a',
    icon: 'coffee',
  },
  books: {
    title: 'Bookshop',
    detail: 'Floor-to-ceiling shelves and a reading chair.',
    color: '#d7b8ff',
    icon: 'books',
  },
  hardware: {
    title: 'Hardware store',
    detail: 'Tools, paint and steel shelving.',
    color: '#ffb36b',
    icon: 'hardware',
  },
  motel: {
    title: 'Motel',
    detail: 'The front desk, the key board and an ice machine.',
    color: '#ff9ccc',
    icon: 'motel',
  },
  club: {
    title: 'Nightclub',
    detail: 'A lit dance floor, a DJ booth and a long bar.',
    color: '#ff7ad9',
    icon: 'club',
  },
  arcade: {
    title: 'Arcade',
    detail: 'Rows of cabinets, air hockey and a prize counter.',
    color: '#8af0ff',
    icon: 'arcade',
  },
  surf: {
    title: 'Surf shop',
    detail: 'Boards in the racks, wetsuits on the rail.',
    color: '#6fd6c8',
    icon: 'surf',
  },
  boutique: {
    title: 'Boutique',
    detail: 'Rails of clothes, a mirror and display tables.',
    color: '#ffd1e8',
    icon: 'boutique',
  },
};

/**
 * The fourteen storefront signs the city was first drawn with, in their order (the
 * generator picks one by index), and what each one is now. Second shops on wide
 * frontages are drawn from SECOND.
 */
const SIGN_SHOPS: [ShopKind, string][] = [
  ['club', 'PALM CLUB'],
  ['boutique', 'SOLSTICE BOUTIQUE'],
  ['surf', 'COASTAL SURF CO.'],
  ['noodles', 'LUCKY DRAGON NOODLES'],
  ['motel', 'MOTEL 84'],
  ['club', 'AFTER HOURS'],
  ['coffee', 'BAY COFFEE'],
  ['arcade', 'ARCADIA'],
  ['pharmacy', 'BAYSIDE PHARMACY'],
  ['laundromat', 'SUDS LAUNDROMAT'],
  ['taqueria', 'TAQUERIA EL SOL'],
  ['barber', 'SHARP & SONS BARBERS'],
  ['books', 'DOG-EAR BOOKS'],
  ['hardware', 'BOLT HARDWARE'],
];
const SECOND: [ShopKind, string][] = [
  ['noodles', 'GOLDEN BOWL RAMEN'],
  ['pharmacy', 'GREENLEAF CHEMIST'],
  ['barber', 'CLIPPER KINGS'],
  ['laundromat', 'SPIN CYCLE LAUNDRY'],
  ['taqueria', 'CASA VERDE TACOS'],
  ['coffee', 'DRIFTWOOD ESPRESSO'],
  ['books', 'PAGE & QUILL'],
  ['hardware', 'IRONWORKS SUPPLY'],
  ['arcade', 'PIXEL PALACE'],
  ['club', 'NEON TIDE'],
  ['boutique', 'LINEN & LACE'],
  ['surf', 'SWELL RIDERS'],
];
export const SHOP_SIGN_COUNT = SIGN_SHOPS.length;

/** A shop on the map and in diagnostics. */
export interface Shop {
  kind: ShopKind;
  name: string;
  /** The street door, outside. */
  door: Point3;
  interior: Rect & { floor: number; ceiling: number };
}

/** One building's ground floor, as the archetype describes it. */
export interface GroundFloor {
  x: number;
  z: number;
  w: number;
  d: number;
  /** The street side in z (+1 or -1): the shop windows face it. */
  face: 1 | -1;
  /** Height of the storefront storey; the building's upper floors start here. */
  height: number;
  facade: THREE.Material;
  awning: THREE.Material;
  /** Which of the frontage's bays carry an awning (one flag per 9 m). */
  awnings: boolean[];
  /** The storefront sign the generator picked (an index of SIGN_SHOPS). */
  sign: number;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
// Fittings are small and seen from a few meters at most: few sides each, since every
// shop in the city holds its own copies.
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 8);
const DISC = new THREE.CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2);
const BALL = new THREE.SphereGeometry(1, 8, 5);
/** A paper flag: a square seen from both sides, no thickness. */
const FLAG = mergeGeometries([
  new THREE.PlaneGeometry(1, 1),
  new THREE.PlaneGeometry(1, 1).rotateY(Math.PI),
])!;
/** Shop floors stand just proud of the pavement, a doorstep up from the street. */
export const SHOP_FLOOR = 0.3;
/** The fascia sign's width over its height. */
const FASCIA = 12;

/**
 * Build a building's ground floor as one or two shops along its street face, with the
 * rest of the storey closed off behind them. Walls, glass and the doorstep go in the
 * city's main batch; the fittings go in its detail batch, drawn only nearby.
 */
export function groundFloor(city: City, spec: GroundFloor) {
  const { x, z, w, d, face, height: sh, facade } = spec;
  const b = new InteriorBuilder(city),
    m = city.materials;
  const front = z + (face * d) / 2,
    back = z - (face * d) / 2;
  const x0 = x - w / 2,
    x1 = x + w / 2;
  const depth = Math.min(12, d - 4);
  const floor = SHOP_FLOOR,
    ceiling = sh - 0.4;
  const rear = front - face * depth;
  // The storey's outer walls: brick to the street, plaster inside.
  b.wallZ(x0 + 0.15, z - d / 2, z + d / 2, 0, sh, m.plaster, facade, -1);
  b.wallZ(x1 - 0.15, z - d / 2, z + d / 2, 0, sh, m.plaster, facade, 1);
  b.wallX(back + face * 0.15, x0 + 0.3, x1 - 0.3, 0, sh, m.plaster, facade, face > 0 ? -1 : 1);
  // The shops' back wall, with the rest of the storey (stock rooms, a lobby) beyond it.
  b.wallX(rear, x0 + 0.3, x1 - 0.3, 0, sh, m.plaster, null, face, [], 0.15);
  // Units across the frontage, each with its own door, windows and sign.
  const units = w >= 24 ? 2 : 1;
  const span = (w - 0.6) / units;
  const openings = [];
  // The shops' own choices come from the lot, never from the city's sequence.
  const rng = seededRandom(Math.round(x * 13.7 + z * 7.3) + 977);
  const bays: { from: number; to: number; door: number }[] = [];
  for (let u = 0; u < units; u++) {
    const from = x0 + 0.3 + span * u,
      to = from + span;
    const door = (from + to) / 2;
    bays.push({ from, to, door });
    openings.push({ from: door - 0.8, to: door + 0.8, bottom: floor, top: floor + 2.6 });
    for (const [a, c] of [
      [from + 0.6, door - 1.3],
      [door + 1.3, to - 0.6],
    ])
      if (c - a > 0.8) openings.push({ from: a, to: c, bottom: 0.55, top: sh - 1.4 });
  }
  const zf = front - face * 0.15;
  // The shopfront: painted piers and fascia between the doors and the plate glass.
  const paint = city.shopfronts[Math.floor(rng() * city.shopfronts.length)];
  b.wallX(zf, x0 + 0.3, x1 - 0.3, 0, sh, m.plaster, paint, face, openings);
  for (const opening of openings) {
    if (opening.bottom === floor) {
      // The door frame.
      for (const side of [opening.from, opening.to])
        city.box(
          side,
          (floor + opening.top) / 2,
          front + face * 0.02,
          0.12,
          opening.top - floor,
          0.34,
          m.dark,
        );
      city.box(
        (opening.from + opening.to) / 2,
        opening.top + 0.05,
        front + face * 0.02,
        1.84,
        0.1,
        0.34,
        m.dark,
      );
      continue;
    }
    const mid = (opening.from + opening.to) / 2,
      width = opening.to - opening.from,
      tall = opening.top - opening.bottom;
    city.batch.add(BOX, m.glass, mid, opening.bottom + tall / 2, zf, width, tall, 0.06);
    // Mullions, a transom bar and the sill.
    const panes = Math.max(1, Math.round(width / 1.8));
    for (let k = 1; k < panes; k++)
      city.box(
        opening.from + (width * k) / panes,
        opening.bottom + tall / 2,
        zf + face * 0.04,
        0.07,
        tall,
        0.08,
        m.dark,
      );
    city.box(mid, opening.top - 0.6, zf + face * 0.04, width, 0.06, 0.08, m.dark);
    city.box(mid, opening.bottom - 0.03, front + face * 0.08, width + 0.1, 0.06, 0.25, m.trim);
    city.colliders.push({
      minX: opening.from,
      maxX: opening.to,
      minZ: zf - 0.15,
      maxZ: zf + 0.15,
      minY: 0,
      maxY: opening.top,
    });
  }
  // Awnings over the bays the generator chose, as before.
  spec.awnings.forEach((on, i) => {
    if (!on) return;
    const count = spec.awnings.length;
    const ax = x - w / 2 + (w / count) * (i + 0.5);
    city.batch.add(BOX, spec.awning, ax, sh - 1.3, front + face * 1.15, w / count - 1.2, 0.1, 2);
  });
  bays.forEach((bay, u) => {
    const [kind, name] =
      u === 0
        ? SIGN_SHOPS[spec.sign % SIGN_SHOPS.length]
        : SECOND[Math.floor(rng() * SECOND.length)];
    const area = {
      minX: bay.from + (u === 0 ? 0 : 0.08),
      maxX: bay.to - (u === units - 1 ? 0 : 0.08),
      minZ: Math.min(zf, rear) + (face > 0 ? 0.08 : 0.15),
      maxZ: Math.max(zf, rear) - (face > 0 ? 0.15 : 0.08),
    };
    if (u > 0) b.wallZ(bay.from, area.minZ, area.maxZ, 0, ceiling, m.plaster, null, 1, [], 0.15);
    const info = SHOP_KINDS[kind];
    b.slab(area, floor, FLOORS[kind](m), null);
    city.box(
      (area.minX + area.maxX) / 2,
      ceiling + 0.2,
      (area.minZ + area.maxZ) / 2,
      area.maxX - area.minX,
      0.4,
      area.maxZ - area.minZ,
      m.ceiling,
    );
    city.solids.push({ ...area, minY: ceiling, maxY: sh });
    b.room(area, floor, ceiling);
    const sign = city.sharedSign(name, info.color, info.icon, FASCIA);
    const signW = Math.min(span * 0.78, 10.5);
    city.box(bay.door, sh - 0.68, front + face * 0.12, signW, signW / FASCIA, 0.12, sign);
    const fit: Fit = {
      city,
      x0: area.minX,
      x1: area.maxX,
      front: face > 0 ? area.maxZ : area.minZ,
      depth: area.maxZ - area.minZ,
      face,
      floor,
      ceiling,
      door: bay.door,
      outside: front,
      rng: seededRandom(Math.round(bay.door * 31 + z * 17) + u),
    };
    lights(fit);
    FURNISH[kind](fit);
    city.shops.push({
      kind,
      name,
      door: { x: bay.door, y: floor, z: front + face * 1.2 },
      interior: { ...area, floor, ceiling },
    });
  });
}

/** Where a shop's fittings go: x across, `v` meters in from the front glass. */
interface Fit {
  city: City;
  x0: number;
  x1: number;
  /** Inner face of the front wall, and the room's depth behind it. */
  front: number;
  depth: number;
  face: 1 | -1;
  floor: number;
  ceiling: number;
  door: number;
  /** The street face of the building, for things outside the door. */
  outside: number;
  rng: () => number;
}
const zOf = (f: Fit, v: number) => f.front - f.face * v;
/** A fitting: a box `w` wide (x), `h` tall, `dv` deep, its base at `y` above the floor. */
function put(
  f: Fit,
  material: THREE.Material,
  x: number,
  y: number,
  v: number,
  w: number,
  h: number,
  dv: number,
  geometry: THREE.BufferGeometry = BOX,
  turn = 0,
) {
  f.city.detail.add(geometry, material, x, f.floor + y + h / 2, zOf(f, v), w, h, dv, turn);
}
/** A cylinder of radius `r` and height `h` standing at `y` above the floor. */
function cyl(
  f: Fit,
  material: THREE.Material,
  x: number,
  y: number,
  v: number,
  r: number,
  h: number,
) {
  f.city.detail.add(CYLINDER, material, x, f.floor + y + h / 2, zOf(f, v), r, h, r);
}
/** An ellipsoid centered `y` above the floor, with radii across, up and in depth. */
function ball(
  f: Fit,
  material: THREE.Material,
  x: number,
  y: number,
  v: number,
  rx: number,
  ry: number,
  rv: number,
) {
  f.city.detail.add(BALL, material, x, f.floor + y, zOf(f, v), rx, ry, rv);
}
/** A round face (a washer's door) centered `y` above the floor, facing along x. */
function disc(
  f: Fit,
  material: THREE.Material,
  x: number,
  y: number,
  v: number,
  r: number,
  t: number,
) {
  f.city.detail.add(DISC, material, x, f.floor + y, zOf(f, v), r, r, t, Math.PI / 2);
}
/** Something in the way: walkers and cars go round it, up to `h` above the floor. */
function solid(f: Fit, xa: number, xb: number, va: number, vb: number, h: number) {
  const za = zOf(f, va),
    zb = zOf(f, vb);
  f.city.colliders.push({
    minX: Math.min(xa, xb),
    maxX: Math.max(xa, xb),
    minZ: Math.min(za, zb),
    maxZ: Math.max(za, zb),
    minY: 0,
    maxY: f.floor + h,
  });
}
/** A counter from xa to xb, `dv` deep at depth v: a body and a top. */
function counter(
  f: Fit,
  xa: number,
  xb: number,
  v: number,
  dv: number,
  body: THREE.Material,
  top: THREE.Material,
  h = 1.02,
) {
  put(f, body, (xa + xb) / 2, 0, v, xb - xa, h, dv);
  put(f, top, (xa + xb) / 2, h, v, xb - xa + 0.06, 0.05, dv + 0.08);
  solid(f, xa, xb, v - dv / 2, v + dv / 2, h);
}
/** A stool: a pole and a round seat. */
function stool(f: Fit, x: number, v: number, seat: THREE.Material, height = 0.75) {
  const m = f.city.materials;
  cyl(f, m.chrome, x, 0, v, 0.025, height);
  cyl(f, m.chrome, x, 0, v, 0.16, 0.03);
  cyl(f, seat, x, height, v, 0.17, 0.07);
}
/** A small table with a single leg, and two chairs either side of it along x. */
function cafeTable(f: Fit, x: number, v: number, top: THREE.Material, seat: THREE.Material) {
  const m = f.city.materials;
  cyl(f, m.dark, x, 0, v, 0.03, 0.72);
  cyl(f, top, x, 0.72, v, 0.36, 0.04);
  solid(f, x - 0.36, x + 0.36, v - 0.36, v + 0.36, 0.75);
  for (const side of [-1, 1]) {
    const cx = x + side * 0.62;
    put(f, seat, cx, 0.42, v, 0.42, 0.05, 0.42);
    put(f, seat, cx + side * 0.19, 0.47, v, 0.04, 0.45, 0.42);
    for (const [lx, lv] of [
      [-0.17, -0.17],
      [0.17, -0.17],
      [-0.17, 0.17],
      [0.17, 0.17],
    ])
      put(f, m.dark, cx + lx, 0, v + lv, 0.03, 0.42, 0.03);
  }
}
/** Shelving along a run: uprights, shelves and the goods on them, `dv` deep. */
function shelving(
  f: Fit,
  xa: number,
  xb: number,
  v: number,
  dv: number,
  height: number,
  goods: THREE.Material,
  frame: THREE.Material,
  levels = 4,
) {
  const w = xb - xa,
    mid = (xa + xb) / 2;
  for (const x of [xa + 0.03, xb - 0.03]) put(f, frame, x, 0, v, 0.05, height, dv);
  put(f, frame, mid, height - 0.03, v, w, 0.04, dv);
  for (let k = 0; k < levels; k++) {
    const y = 0.1 + ((height - 0.3) * k) / levels;
    put(f, frame, mid, y, v, w, 0.03, dv);
    put(f, goods, mid, y + 0.03, v, w - 0.1, ((height - 0.3) / levels) * 0.72, dv * 0.82);
  }
  solid(f, xa, xb, v - dv / 2, v + dv / 2, height);
}
/**
 * A barber's chair at (x, v), facing its mirror on the `toward` side: chrome pedestal,
 * leather seat, back and headrest, arms, a footrest.
 */
function barberChair(f: Fit, cx: number, v: number, toward: -1 | 1) {
  const m = f.city.materials;
  cyl(f, m.chrome, cx, 0, v, 0.3, 0.06);
  cyl(f, m.chrome, cx, 0.06, v, 0.07, 0.42);
  put(f, m.leather, cx, 0.48, v, 0.56, 0.14, 0.56);
  put(f, m.leather, cx - toward * 0.3, 0.62, v, 0.1, 0.7, 0.56);
  put(f, m.leather, cx - toward * 0.3, 1.32, v, 0.12, 0.22, 0.3);
  for (const arm of [-0.3, 0.3]) put(f, m.chrome, cx, 0.68, v + arm, 0.5, 0.05, 0.05);
  put(f, m.chrome, cx + toward * 0.42, 0.18, v, 0.3, 0.04, 0.36);
  solid(f, cx - 0.4, cx + 0.4, v - 0.35, v + 0.35, 1.1);
}
/** Ceiling light panels in rows down the room. */
function lights(f: Fit) {
  const m = f.city.materials;
  const w = f.x1 - f.x0;
  const rows = Math.max(1, Math.round(w / 4.5));
  for (let r = 0; r < rows; r++) {
    const x = f.x0 + (w * (r + 0.5)) / rows;
    f.city.detail.add(
      BOX,
      m.lightPanel,
      x,
      f.ceiling - 0.03,
      zOf(f, f.depth / 2),
      0.4,
      0.05,
      f.depth * 0.7,
    );
  }
}
/** A board or picture flat on a side wall (x0 or x1), facing into the room. */
function onSideWall(
  f: Fit,
  side: -1 | 1,
  material: THREE.Material,
  y: number,
  v: number,
  w: number,
  h: number,
) {
  const x = side < 0 ? f.x0 + 0.03 : f.x1 - 0.03;
  put(f, material, x, y, v, 0.04, h, w);
}
/** A board flat on the back wall, facing the door. */
function onBackWall(f: Fit, material: THREE.Material, x: number, y: number, w: number, h: number) {
  put(f, material, x, y, f.depth - 0.03, w, h, 0.04);
}

const FLOORS: Record<ShopKind, (m: City['materials']) => THREE.Material> = {
  noodles: (m) => m.wood,
  pharmacy: (m) => m.terrazzo,
  barber: (m) => m.checker,
  laundromat: (m) => m.terrazzo,
  taqueria: (m) => m.tile,
  coffee: (m) => m.parquet,
  books: (m) => m.parquet,
  hardware: (m) => m.concreteFloor,
  motel: (m) => m.carpet,
  club: (m) => m.dark,
  arcade: (m) => m.carpet,
  surf: (m) => m.planks,
  boutique: (m) => m.marble,
};

const FURNISH: Record<ShopKind, (f: Fit) => void> = {
  noodles(f) {
    const m = f.city.materials;
    const back = f.depth;
    // The open kitchen along the back: range, pots, a steel hood.
    put(f, m.metal, (f.x0 + f.x1) / 2, 0, back - 0.55, f.x1 - f.x0 - 0.4, 0.92, 0.7);
    solid(f, f.x0 + 0.2, f.x1 - 0.2, back - 0.95, back - 0.15, 0.92);
    put(f, m.metal, (f.x0 + f.x1) / 2, 2.1, back - 0.55, f.x1 - f.x0 - 0.6, 0.5, 0.8);
    for (let x = f.x0 + 1; x < f.x1 - 0.8; x += 1.3) {
      cyl(f, m.chrome, x, 0.92, back - 0.55, 0.16, 0.32);
      cyl(f, m.dark, x, 0.92, back - 0.55, 0.2, 0.02);
    }
    // The noodle counter and its stools.
    const v = back - 2.6;
    counter(f, f.x0 + 0.8, f.x1 - 0.8, v, 0.6, m.wood, m.dark, 1.05);
    for (let x = f.x0 + 1.2; x < f.x1 - 1; x += 0.95) {
      stool(f, x, v - 0.75, m.accentRed);
      cyl(f, m.white, x, 1.08, v - 0.05, 0.09, 0.07);
      put(f, m.dark, x + 0.07, 1.16, v - 0.05, 0.012, 0.012, 0.26);
    }
    // A menu board over the kitchen and paper lanterns down the room.
    onBackWall(
      f,
      f.city.sharedSign('RAMEN · UDON · PHO · GYOZA', '#ffe2a8', undefined, 7),
      (f.x0 + f.x1) / 2,
      2.7,
      5,
      0.7,
    );
    for (let x = f.x0 + 1.5; x < f.x1 - 1; x += 2.6)
      for (const lv of [1.6, v - 1.6]) {
        put(f, m.dark, x, f.ceiling - f.floor - 0.6, lv, 0.01, 0.6, 0.01);
        ball(f, m.lantern, x, f.ceiling - f.floor - 0.82, lv, 0.17, 0.23, 0.17);
      }
    // Two window tables.
    for (const x of [f.x0 + 1.6, f.x1 - 1.6]) cafeTable(f, x, 1.4, m.wood, m.accentRed);
  },
  pharmacy(f) {
    const m = f.city.materials;
    const back = f.depth;
    // The prescription counter, with the dispensary's shelves behind it.
    counter(f, f.x0 + 1.2, f.x1 - 1.2, back - 2.2, 0.7, m.white, m.marble);
    shelving(f, f.x0 + 0.6, f.x1 - 0.6, back - 0.35, 0.45, 2.2, m.products, m.white, 5);
    onBackWall(
      f,
      f.city.sharedSign('PRESCRIPTIONS', '#7fe3a0', 'pharmacy', 7.3),
      (f.x0 + f.x1) / 2,
      2.55,
      4,
      0.55,
    );
    // Gondolas down the shop, either side of the door.
    for (let x = f.x0 + 1.4; x < f.x1 - 1.2; x += 2.2) {
      if (Math.abs(x - f.door) < 1.4) continue;
      shelving(f, x - 0.35, x + 0.35, back / 2 - 1, back - 5, 1.6, m.products, m.white, 3);
    }
    // A blood pressure kiosk by the window.
    put(f, m.white, f.x0 + 0.8, 0, 1, 0.6, 1.3, 0.6);
    put(f, m.screen, f.x0 + 0.8, 1.0, 1.31, 0.4, 0.25, 0.02);
    solid(f, f.x0 + 0.5, f.x0 + 1.1, 0.7, 1.3, 1.3);
    // Outside: the green cross on a bracket, lit.
    const cross = f.city.materials.greenCross;
    const x = f.door + 2.2,
      z = f.outside + f.face * 0.7;
    f.city.box(x, f.ceiling + 0.75, f.outside + f.face * 0.3, 0.08, 0.08, 0.6, m.dark);
    f.city.box(x, f.ceiling + 0.75, z, 0.12, 1, 0.34, cross);
    f.city.box(x, f.ceiling + 0.75, z, 0.12, 0.34, 1, cross);
  },
  barber(f) {
    const m = f.city.materials;
    const back = f.depth;
    const width = f.x1 - f.x0;
    // A long mirror on one wall over a ledge of tools, and a chair at every station.
    const side: -1 | 1 = f.rng() > 0.5 ? 1 : -1;
    const wallX = side > 0 ? f.x1 : f.x0;
    const run = Math.min(back - 2.5, 9);
    onSideWall(f, side, m.chrome, 1.05, 1.5 + run / 2, run, 1.3);
    put(f, m.white, wallX - side * 0.25, 0.85, 1.5 + run / 2, 0.45, 0.06, run);
    const stations = Math.max(3, Math.floor(run / 1.7));
    for (let k = 0; k < stations; k++) {
      const v = 1.5 + ((k + 0.5) * run) / stations;
      put(f, m.white, wallX - side * 0.2, 0.92, v, 0.1, 0.06, 0.4);
      cyl(f, m.accentBlue, wallX - side * 0.25, 0.91, v + 0.3, 0.03, 0.2);
      barberChair(f, wallX - side * 1.5, v, side);
    }
    // A wide shop has an island of stations down the middle: a mirror both ways, and
    // chairs either side of it.
    const mid = (f.x0 + f.x1) / 2;
    if (width > 11 && back > 9.5) {
      // Starting well in from the door, so whoever comes in has room to stand.
      const start = 3.5,
        island = Math.min(back - 6, 7.5),
        cx = mid - side * 1.2;
      put(f, m.white, cx, 0, start + island / 2, 0.5, 0.85, island);
      put(f, m.chrome, cx, 0.85, start + island / 2, 0.06, 1.3, island);
      solid(f, cx - 0.3, cx + 0.3, start, start + island, 2.15);
      const seats = Math.max(2, Math.floor(island / 1.7));
      for (let k = 0; k < seats; k++) {
        const v = start + ((k + 0.5) * island) / seats;
        for (const toward of [-1, 1] as const) barberChair(f, cx - toward * 1.25, v, toward);
      }
    }
    // Waiting bench on the other wall, a table of magazines, products and a sink at the back.
    const benchX = side > 0 ? f.x0 + 0.35 : f.x1 - 0.35;
    put(f, m.leather, benchX, 0.42, 1.5 + run / 2, 0.5, 0.1, run * 0.7);
    put(f, m.dark, benchX, 0, 1.5 + run / 2, 0.42, 0.42, run * 0.7 - 0.2);
    put(f, m.leather, benchX + side * -0.22, 0.52, 1.5 + run / 2, 0.08, 0.5, run * 0.7);
    solid(f, benchX - 0.3, benchX + 0.3, 1.5 + run * 0.15, 1.5 + run * 0.85, 0.5);
    const tableX = benchX - (side > 0 ? -1 : 1) * 0.9;
    put(f, m.wood, tableX, 0, 1.5 + run / 2, 0.5, 0.45, 0.9);
    put(f, m.books, tableX, 0.45, 1.5 + run / 2, 0.36, 0.03, 0.6);
    solid(f, tableX - 0.25, tableX + 0.25, 1.05 + run / 2, 1.95 + run / 2, 0.5);
    put(f, m.white, mid, 0, back - 0.4, 1.4, 0.9, 0.55);
    put(f, m.chrome, mid, 0.9, back - 0.4, 0.6, 0.06, 0.4);
    solid(f, mid - 0.7, mid + 0.7, back - 0.7, back - 0.1, 0.95);
    const shelfA = mid + 1.1,
      shelfB = Math.min(mid + 1.1 + 2.4, f.x1 - 0.6);
    if (shelfB - shelfA > 1)
      shelving(f, shelfA, shelfB, back - 0.25, 0.35, 1.9, m.products, m.wood, 3);
    // The barber's pole by the door, spinning its stripes outside.
    const px = f.door - 1.25 * side,
      pz = f.outside + f.face * 0.3;
    f.city.box(px, 1.64, pz, 0.36, 0.12, 0.36, m.chrome);
    f.city.batch.add(CYLINDER, m.barberPole, px, 2.2, pz, 0.14, 1, 0.14);
    f.city.box(px, 2.76, pz, 0.36, 0.12, 0.36, m.chrome);
    f.city.batch.add(BALL, m.chrome, px, 2.9, pz, 0.12, 0.12, 0.12);
  },
  laundromat(f) {
    const m = f.city.materials;
    const back = f.depth;
    // Washers down one wall, dryers stacked two high down the other.
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? f.x0 + 0.45 : f.x1 - 0.45;
      const stacked = side > 0;
      for (let v = 1.6; v < back - 0.6; v += 0.9) {
        for (let level = 0; level < (stacked ? 2 : 1); level++) {
          const y = level * 0.95;
          put(f, m.white, x, y, v, 0.72, 0.9, 0.7);
          disc(f, m.chrome, x - side * 0.365, y + 0.48, v, 0.27, 0.02);
          disc(f, m.washerDoor, x - side * 0.375, y + 0.48, v, 0.22, 0.02);
          put(f, m.dark, x - side * 0.36, y + 0.82, v, 0.02, 0.06, 0.4);
        }
      }
      solid(f, x - 0.4, x + 0.4, 1.2, back - 0.3, stacked ? 1.9 : 0.95);
    }
    // A folding table down the middle and plastic chairs along it.
    const mid = (f.x0 + f.x1) / 2;
    if (f.x1 - f.x0 > 6) {
      put(f, m.white, mid, 0.82, back / 2, 0.9, 0.05, back * 0.45);
      for (const v of [back / 2 - back * 0.2, back / 2 + back * 0.2])
        put(f, m.metal, mid, 0, v, 0.7, 0.82, 0.05);
      solid(f, mid - 0.45, mid + 0.45, back / 2 - back * 0.23, back / 2 + back * 0.23, 0.9);
    }
    // The change machine and a soap vending machine by the back wall.
    put(f, m.accentBlue, mid - 1, 0, back - 0.4, 0.8, 1.8, 0.6);
    put(f, m.screen, mid - 1, 1.1, back - 0.71, 0.5, 0.4, 0.02);
    put(f, m.accentYellow, mid + 0.4, 0, back - 0.4, 0.8, 1.7, 0.6);
    solid(f, mid - 1.4, mid + 0.8, back - 0.7, back - 0.1, 1.8);
  },
  taqueria(f) {
    const m = f.city.materials;
    const back = f.depth;
    // The counter with its salsa bar, a menu board and a griddle behind.
    counter(f, f.x0 + 1, f.x1 - 1, back - 2.4, 0.7, m.accentRed, m.tile);
    put(f, m.metal, (f.x0 + f.x1) / 2, 0, back - 0.5, f.x1 - f.x0 - 1.2, 0.95, 0.65);
    solid(f, f.x0 + 0.6, f.x1 - 0.6, back - 0.85, back - 0.15, 0.95);
    put(f, m.dark, (f.x0 + f.x1) / 2, 0.95, back - 0.5, f.x1 - f.x0 - 1.6, 0.04, 0.5);
    for (let x = f.x0 + 1.4; x < f.x1 - 1.2; x += 0.5) {
      const color = [m.accentRed, m.accentGreen, m.accentYellow][Math.abs(Math.floor(x * 2)) % 3];
      cyl(f, color, x, 1.07, back - 2.4, 0.09, 0.07);
    }
    onBackWall(
      f,
      f.city.sharedSign('TACOS · BURRITOS · ELOTE', '#ffc26b', 'taqueria', 7),
      (f.x0 + f.x1) / 2,
      2.6,
      5,
      0.7,
    );
    // Papel picado: strings of paper flags across the ceiling.
    const flags = [m.accentRed, m.accentYellow, m.accentGreen, m.accentBlue, m.lantern];
    for (let v = 1; v < back - 2; v += 1.7) {
      put(f, m.dark, (f.x0 + f.x1) / 2, f.ceiling - f.floor - 0.35, v, f.x1 - f.x0, 0.01, 0.01);
      for (let x = f.x0 + 0.3, k = 0; x < f.x1 - 0.2; x += 0.46, k++)
        put(f, flags[k % flags.length], x, f.ceiling - f.floor - 0.62, v, 0.3, 0.26, 1, FLAG);
    }
    // Tables.
    for (let x = f.x0 + 1.4; x < f.x1 - 1.2; x += 2.4)
      for (const v of [1.4, 3.6])
        if (Math.abs(x - f.door) > 1.2 || v > 3) cafeTable(f, x, v, m.wood, m.accentYellow);
  },
  coffee(f) {
    const m = f.city.materials;
    const back = f.depth;
    // The espresso bar: counter, machine, grinder and a lit pastry case.
    const v = back - 2.3;
    counter(f, f.x0 + 1, f.x1 - 1, v, 0.7, m.wood, m.marble);
    const mx = f.x0 + 1.8;
    put(f, m.chrome, mx, 1.07, v, 0.7, 0.45, 0.45);
    put(f, m.dark, mx + 0.7, 1.07, v, 0.18, 0.5, 0.18);
    put(f, m.glass, f.x1 - 2.4, 1.07, v, 1.6, 0.5, 0.6);
    put(f, m.products, f.x1 - 2.4, 1.1, v, 1.4, 0.12, 0.45);
    shelving(f, f.x0 + 0.8, f.x1 - 0.8, back - 0.3, 0.35, 2.3, m.products, m.wood, 3);
    onSideWall(
      f,
      -1,
      f.city.sharedSign('ESPRESSO · LATTE · FLAT WHITE', '#f3dfc0', 'coffee', 4.3),
      2.1,
      back / 2,
      2.6,
      0.6,
    );
    // Pendant lights over the bar.
    for (let x = f.x0 + 1.5; x < f.x1 - 1; x += 1.8) {
      put(f, m.dark, x, f.ceiling - f.floor - 0.8, v, 0.01, 0.8, 0.01);
      ball(f, m.lamp, x, f.ceiling - f.floor - 0.88, v, 0.1, 0.1, 0.1);
    }
    // Window tables and a sofa in the corner.
    for (let x = f.x0 + 1.4; x < f.x1 - 1.2; x += 2.3)
      if (Math.abs(x - f.door) > 1.2) cafeTable(f, x, 1.3, m.wood, m.wood);
    put(f, m.leather, f.x1 - 0.5, 0, back - 4, 0.8, 0.45, 2.2);
    put(f, m.leather, f.x1 - 0.18, 0.45, back - 4, 0.16, 0.5, 2.2);
    solid(f, f.x1 - 0.9, f.x1 - 0.1, back - 5.1, back - 2.9, 0.6);
  },
  books(f) {
    const m = f.city.materials;
    const back = f.depth;
    // Shelves floor to ceiling round the walls.
    const tall = Math.min(2.8, f.ceiling - f.floor - 0.3);
    shelving(f, f.x0 + 0.2, f.x1 - 0.2, back - 0.25, 0.35, tall, m.books, m.wood, 6);
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? f.x0 + 0.2 : f.x1 - 0.2;
      for (let v = 1.4; v < back - 1; v += 2) {
        put(f, m.wood, x, 0, v, 0.35, tall, 1.9);
        put(f, m.books, x - side * 0.03, 0.1, v, 0.32, tall - 0.3, 1.8);
      }
      solid(f, x - 0.2, x + 0.2, 0.9, back - 0.5, tall);
    }
    // Tables of new titles, a reading chair and the till by the door.
    for (let x = f.x0 + 2.2; x < f.x1 - 2; x += 3) {
      if (Math.abs(x - f.door) < 1.3) continue;
      put(f, m.wood, x, 0, back / 2, 1.4, 0.75, 0.8);
      for (let k = 0; k < 4; k++)
        put(f, m.books, x - 0.5 + k * 0.33, 0.75, back / 2, 0.26, 0.12 + (k % 2) * 0.08, 0.6);
      solid(f, x - 0.7, x + 0.7, back / 2 - 0.4, back / 2 + 0.4, 0.8);
    }
    put(f, m.leather, f.x0 + 1.1, 0, back - 1.6, 0.8, 0.45, 0.8);
    put(f, m.leather, f.x0 + 1.1, 0.45, back - 1.25, 0.8, 0.55, 0.12);
    counter(f, f.door + 1.4, f.door + 2.8, 1.2, 0.6, m.wood, m.dark, 0.95);
  },
  hardware(f) {
    const m = f.city.materials;
    const back = f.depth;
    // Steel racking in rows with boxes, paint cans and tools.
    const tall = Math.min(2.6, f.ceiling - f.floor - 0.4);
    for (let x = f.x0 + 1.3; x < f.x1 - 1; x += 2.3) {
      if (Math.abs(x - f.door) < 1.3) continue;
      shelving(
        f,
        x - 0.4,
        x + 0.4,
        back / 2 + 0.5,
        back - 4.5,
        tall,
        m.products,
        m.accentOrange,
        4,
      );
    }
    // A pegboard of tools on the back wall, and paint cans stacked under it.
    onBackWall(f, m.planks, (f.x0 + f.x1) / 2, 0.9, f.x1 - f.x0 - 1, 1.6);
    for (let x = f.x0 + 0.9; x < f.x1 - 0.7; x += 0.45) {
      put(
        f,
        m.dark,
        x,
        1.2 + (Math.abs(Math.floor(x * 3)) % 3) * 0.4,
        back - 0.08,
        0.06,
        0.32,
        0.04,
      );
      cyl(
        f,
        [m.accentRed, m.accentBlue, m.white][Math.abs(Math.floor(x * 5)) % 3],
        x,
        0,
        back - 0.4,
        0.13,
        0.36,
      );
    }
    solid(f, f.x0 + 0.6, f.x1 - 0.6, back - 0.6, back - 0.1, 0.4);
    // The trade counter by the door, with crates of fixings.
    counter(f, f.door + 1.3, f.door + 3, 1.3, 0.7, m.accentOrange, m.dark);
    put(f, m.planks, f.door - 2, 0, 1.2, 0.9, 0.6, 0.7);
    solid(f, f.door - 2.45, f.door - 1.55, 0.85, 1.55, 0.6);
  },
  motel(f) {
    const m = f.city.materials;
    const back = f.depth;
    // The front desk, the board of room keys behind it, a bell on the top.
    counter(f, f.door - 2.2, f.door + 2.2, back - 2, 0.8, m.wood, m.marble, 1.1);
    cyl(f, m.chrome, f.door + 1.3, 1.15, back - 2, 0.06, 0.06);
    onBackWall(f, m.wood, f.door, 1.2, 2.4, 1.3);
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 8; c++)
        put(
          f,
          m.accentYellow,
          f.door - 1.05 + c * 0.3,
          1.4 + r * 0.38,
          back - 0.07,
          0.05,
          0.14,
          0.03,
        );
    onSideWall(
      f,
      1,
      f.city.sharedSign('VACANCY', '#ff9ccc', undefined, 3.6),
      2.2,
      back - 3.5,
      1.8,
      0.5,
    );
    // A lobby sofa, a potted palm, the ice machine and a drinks machine.
    put(f, m.leather, f.x0 + 0.55, 0, 2.6, 0.85, 0.45, 2.4);
    put(f, m.leather, f.x0 + 0.2, 0.45, 2.6, 0.16, 0.55, 2.4);
    solid(f, f.x0 + 0.1, f.x0 + 1, 1.4, 3.8, 0.6);
    cyl(f, m.planks, f.x0 + 0.6, 0, 4.4, 0.22, 0.45);
    ball(f, m.accentGreen, f.x0 + 0.6, 1.0, 4.4, 0.35, 0.55, 0.35);
    put(f, m.white, f.x1 - 0.5, 0, back - 1.2, 0.8, 1.6, 0.8);
    put(f, m.accentRed, f.x1 - 0.5, 0, back - 2.3, 0.8, 1.85, 0.8);
    put(f, m.screen, f.x1 - 0.91, 0.9, back - 2.3, 0.02, 0.8, 0.6);
    solid(f, f.x1 - 0.95, f.x1 - 0.05, back - 2.75, back - 0.75, 1.85);
    // The tall MOTEL blade sign beside the door.
    const x = f.door + (f.x1 - f.door) * 0.6,
      z = f.outside + f.face * 0.55;
    f.city.box(x, f.ceiling + 0.3, f.outside + f.face * 0.25, 0.1, 0.1, 0.5, m.dark);
    // The blade reads up the sign, its face to the street on both sides.
    f.city.batch.add(
      BOX,
      f.city.sharedSign('MOTEL', '#ff7ad9', 'motel', 2.4 / 0.7),
      x,
      f.ceiling + 1.4,
      z,
      2.4,
      0.16,
      0.7,
      0,
      Math.PI / 2,
    );
  },
  club(f) {
    const m = f.city.materials;
    const back = f.depth;
    // A dance floor of lit tiles in the middle of the room.
    const mid = (f.x0 + f.x1) / 2;
    const size = Math.min(f.x1 - f.x0 - 4, back - 5, 6);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++)
        put(
          f,
          (i + j) % 2 ? m.pink : m.cyan,
          mid - size / 2 + (size / 4) * (i + 0.5),
          0,
          back / 2 + 0.3 - size / 2 + (size / 4) * (j + 0.5),
          size / 4 - 0.06,
          0.02,
          size / 4 - 0.06,
        );
    // The DJ booth at the back, the bar down one side with glowing bottles behind.
    put(f, m.dark, mid, 0, back - 0.9, 2.4, 1.15, 0.9);
    put(f, m.cyan, mid, 1.0, back - 1.36, 2.3, 0.05, 0.02);
    solid(f, mid - 1.2, mid + 1.2, back - 1.35, back - 0.45, 1.2);
    const bar = f.x0 + 1.3;
    put(f, m.dark, bar, 0, back / 2, 0.6, 1.08, back - 3);
    put(f, m.chrome, bar, 1.08, back / 2, 0.7, 0.05, back - 3);
    solid(f, bar - 0.3, bar + 0.3, 1.5, back - 1.5, 1.1);
    put(f, m.dark, f.x0 + 0.2, 0.9, back / 2, 0.3, 1.6, back - 3);
    for (let v = 2; v < back - 1.6; v += 0.22)
      for (const y of [1.15, 1.75]) cyl(f, m.bottle, f.x0 + 0.25, y, v, 0.035, 0.28);
    for (let v = 2; v < back - 1.5; v += 0.9) stool(f, bar + 0.7, v, m.leather, 0.78);
    // Booths along the far wall, and pink neon round the ceiling.
    const booth = f.x1 - 0.5;
    for (let v = 2; v < back - 2; v += 2.4) {
      put(f, m.leather, booth, 0, v, 0.9, 0.45, 1.8);
      put(f, m.leather, booth + 0.3, 0.45, v, 0.3, 0.65, 1.8);
      put(f, m.dark, booth - 0.9, 0, v, 0.7, 0.75, 1.1);
      solid(f, booth - 1.25, booth + 0.45, v - 0.9, v + 0.9, 0.75);
    }
    for (const x of [f.x0 + 0.05, f.x1 - 0.05])
      put(f, m.pink, x, f.ceiling - f.floor - 0.12, back / 2, 0.04, 0.05, back - 0.4);
  },
  arcade(f) {
    const m = f.city.materials;
    const back = f.depth;
    const screens = [m.screen, m.screenPink, m.screenGreen];
    // Cabinets back to back in rows, facing the aisles.
    let k = 0;
    for (let x = f.x0 + 1.2; x < f.x1 - 0.9; x += 2.8) {
      if (Math.abs(x - f.door) < 1.5) continue;
      for (let v = 2; v < back - 1.4; v += 0.85) {
        for (const side of [-1, 1]) {
          const cx = x + side * 0.42;
          put(f, m.dark, cx, 0, v, 0.75, 1.85, 0.72);
          put(f, screens[k++ % 3], cx + side * 0.39, 1.05, v, 0.02, 0.42, 0.52);
          put(f, screens[(k + 1) % 3], cx + side * 0.36, 1.7, v, 0.06, 0.18, 0.62);
          put(f, m.metal, cx + side * 0.45, 0.85, v, 0.2, 0.04, 0.55);
        }
      }
      solid(f, x - 0.8, x + 0.8, 1.6, back - 1.2, 1.85);
    }
    // Air hockey near the windows and the prize counter at the back.
    if (f.x1 - f.x0 > 8) {
      put(f, m.accentBlue, f.door - 2.6, 0, 1.6, 1.1, 0.8, 2);
      put(f, m.white, f.door - 2.6, 0.8, 1.6, 1.0, 0.03, 1.9);
      solid(f, f.door - 3.15, f.door - 2.05, 0.6, 2.6, 0.85);
    }
    counter(f, f.x0 + 1.5, f.x1 - 1.5, back - 0.9, 0.6, m.glass, m.chrome, 1);
    put(f, m.products, (f.x0 + f.x1) / 2, 0.15, back - 0.9, f.x1 - f.x0 - 3.2, 0.5, 0.4);
    for (const x of [f.x0 + 0.05, f.x1 - 0.05])
      put(f, m.cyan, x, f.ceiling - f.floor - 0.1, back / 2, 0.04, 0.05, back - 0.4);
  },
  surf(f) {
    const m = f.city.materials;
    const back = f.depth;
    const boards = [
      m.accentBlue,
      m.accentYellow,
      m.accentRed,
      m.white,
      m.accentGreen,
      m.accentOrange,
    ];
    // Boards stood on end in racks along both walls.
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? f.x0 + 0.35 : f.x1 - 0.35;
      put(f, m.wood, x, 0, back / 2, 0.5, 0.25, back - 2.5);
      for (let v = 1.6, k = 0; v < back - 1.2; v += 0.36, k++)
        ball(f, boards[(k + (side > 0 ? 2 : 0)) % boards.length], x, 1.15, v, 0.27, 1.02, 0.035);
      solid(f, x - 0.3, x + 0.3, 1.2, back - 1, 2.1);
    }
    // Wetsuits on a rail, a wax and fins table, the counter.
    const mid = (f.x0 + f.x1) / 2;
    put(f, m.chrome, mid, 1.65, back - 1.2, f.x1 - f.x0 - 3, 0.04, 0.04);
    for (let x = f.x0 + 1.8; x < f.x1 - 1.6; x += 0.3)
      put(f, m.dark, x, 0.45, back - 1.2, 0.2, 1.15, 0.5);
    solid(f, f.x0 + 1.5, f.x1 - 1.5, back - 1.5, back - 0.9, 1.7);
    if (Math.abs(mid - f.door) > 1.6 || f.x1 - f.x0 > 9) {
      put(f, m.wood, f.door + 2.2, 0, back / 2, 1.2, 0.8, 0.8);
      solid(f, f.door + 1.6, f.door + 2.8, back / 2 - 0.4, back / 2 + 0.4, 0.8);
    }
    counter(f, f.door - 2.6, f.door - 1.2, 1.3, 0.6, m.planks, m.wood);
    // A board leaning outside the door.
    f.city.batch.add(
      BALL,
      m.accentBlue,
      f.door + 1.5,
      1.05,
      f.outside + f.face * 0.45,
      0.25,
      1.02,
      0.04,
      0,
      0.12,
    );
  },
  boutique(f) {
    const m = f.city.materials;
    const back = f.depth;
    const cloth = [
      m.accentRed,
      m.accentBlue,
      m.white,
      m.leather,
      m.accentYellow,
      m.dark,
      m.accentGreen,
    ];
    // Rails of clothes along the walls.
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? f.x0 + 0.4 : f.x1 - 0.4;
      put(f, m.chrome, x, 1.72, back / 2, 0.05, 0.05, back - 3);
      for (let v = 1.7, k = 0; v < back - 1.5; v += 0.3, k++)
        put(
          f,
          cloth[(k * 3 + (side > 0 ? 1 : 0)) % cloth.length],
          x,
          0.6 + (k % 3 === 0 ? 0 : 0.2),
          v,
          0.5,
          k % 3 === 0 ? 1.1 : 0.9,
          0.07,
        );
      solid(f, x - 0.3, x + 0.3, 1.5, back - 1.3, 1.8);
    }
    // Display tables with folded stock, a long mirror and the counter.
    for (let x = f.x0 + 2.5; x < f.x1 - 2.2; x += 3) {
      if (Math.abs(x - f.door) < 1.3) continue;
      put(f, m.white, x, 0, back / 2, 1.3, 0.8, 0.8);
      for (let k = 0; k < 3; k++)
        put(
          f,
          cloth[(k + Math.abs(Math.round(x))) % cloth.length],
          x - 0.4 + k * 0.4,
          0.8,
          back / 2,
          0.32,
          0.12,
          0.42,
        );
      solid(f, x - 0.65, x + 0.65, back / 2 - 0.4, back / 2 + 0.4, 0.85);
    }
    onBackWall(f, m.chrome, f.x0 + 1.6, 0.3, 1.2, 2.1);
    counter(f, f.x1 - 3.2, f.x1 - 1.4, back - 1.6, 0.6, m.white, m.marble);
  },
};
