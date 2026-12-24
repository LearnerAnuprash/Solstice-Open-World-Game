import * as THREE from 'three';
import { seededRandom } from '../core/math.js';
import { PRINTS } from './Brands.js';
import type { City } from './City.js';
import type { Rect } from './Interiors.js';
import {
  PRODUCE,
  Shopfitter,
  TRAY,
  basketStack,
  breadBasket,
  candyRack,
  carrierBag,
  coffeeMachine,
  cups,
  curtain,
  doughnutStand,
  folded,
  gumballs,
  handbag,
  hat,
  helmet,
  hotDogRoller,
  hung,
  iceChest,
  mopBucket,
  pendant,
  produceTray,
  shoe,
  slushMachine,
  tools,
  vest,
  vise,
  type Garment,
  type Good,
} from './Stock.js';

/** Paint and panelling on the inside of a shop's back and side walls, `from` to `to` high. */
function panel(
  s: Shopfitter,
  area: Rect,
  material: THREE.Material,
  from: number,
  to: number,
  out = 0,
) {
  const y = (from + to) / 2,
    h = to - from,
    t = 0.02 + out;
  const inside = 0.15 + t / 2;
  const w = area.maxX - area.minX - 0.3,
    d = area.maxZ - area.minZ - 0.3;
  const cx = (area.minX + area.maxX) / 2,
    cz = (area.minZ + area.maxZ) / 2;
  s.slab(material, cx, y, area.minZ + inside, w, h, t);
  s.slab(material, area.minX + inside, y, cz, t, h, d);
  s.slab(material, area.maxX - inside, y, cz, t, h, d);
}
/** A real gun laid out for sale: its slot in WEAPONS, and how it lies (see Armoury). */
export interface ArmsSpot {
  slot: number;
  x: number;
  y: number;
  z: number;
  angle: number;
  /** Tipped back (radians) to lie flat, where it is not hung on a wall. */
  lay?: number;
  scale?: number;
}
const seedOf = (id: string) => [...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7);

/** The corner store: aisles, a cold wall, a greengrocer's stand, hot food and the till. */
export function fitStore(
  city: City,
  area: Rect,
  cx: number,
  cz: number,
  floor: number,
  id: string,
) {
  const m = city.materials;
  const s = new Shopfitter(city, floor, seededRandom(seedOf(id)));
  panel(s, area, m.cream!, 0, 3.9);
  panel(s, area, m.sage!, 2.62, 3.35, 0.01);
  panel(s, area, m.yellow!, 2.54, 2.6, 0.02);
  panel(s, area, m.walnut!, 0, 0.14, 0.02);
  // Aisles, each side stocked with its own things and labelled along the shelf edge.
  const aisles: [number, readonly Good[], readonly Good[]][] = [
    [-7.5, ['tin', 'tin', 'box'], ['box']],
    [-4.5, ['box', 'tin'], ['bottle', 'tin']],
    [-1.5, ['bottle', 'can'], ['box', 'tin', 'can']],
  ];
  for (const [dx, west, east] of aisles) {
    const x = cx + dx;
    s.solid(x - 0.5, x + 0.5, cz - 5, cz + 1.4, 1.95);
    s.slab(m.dark, x, 0.07, cz - 1.8, 0.94, 0.14, 6.4);
    s.slab(m.white, x, 1, cz - 1.8, 0.05, 1.9, 6.4);
    for (const end of [-1, 1]) s.slab(m.metal, x, 1, cz - 1.8 + end * 3.2, 0.9, 1.94, 0.05);
    for (const [level, y] of [0.16, 0.62, 1.08, 1.54].entries()) {
      const deep = level === 0 ? 0.94 : 0.78;
      s.slab(m.white, x, y - 0.015, cz - 1.8, deep, 0.03, 6.4);
      for (const side of [-1, 1] as const) {
        s.slab(
          level % 2 ? m.yellow : m.white,
          x + side * (deep / 2 + 0.008),
          y - 0.02,
          cz - 1.8,
          0.014,
          0.055,
          6.4,
        );
        for (let k = 0; k < 9; k++)
          s.slab(
            m.pink,
            x + side * (deep / 2 + 0.018),
            y - 0.02,
            cz - 4.7 + k * 0.72,
            0.006,
            0.04,
            0.09,
          );
        s.shelf(
          'z',
          x + side * (deep / 2 - 0.08),
          y,
          cz - 4.93,
          cz + 1.33,
          (side * Math.PI) / 2,
          side < 0 ? west : east,
          0.42,
        );
      }
    }
    // The end of the aisle: a promotion stacked by the case.
    s.poster(PRINTS.sale, x, 1.62, cz + 1.46, 0.6, 0.42, 0);
    s.shelf('x', cz + 1.72, 0.32, x - 0.42, x + 0.42, 0, ['can'], 0.3);
    s.shelf('x', cz + 1.72, 0.62, x - 0.42, x + 0.42, 0, ['can'], 0.3);
    s.shelf('x', cz + 1.72, 0.92, x - 0.42, x + 0.42, 0, ['bottle'], 0.3);
    s.slab(m.yellow, x, 0.15, cz + 1.62, 0.9, 0.3, 0.36);
    for (const y of [0.6, 0.9]) s.slab(m.yellow, x, y, cz + 1.62, 0.9, 0.025, 0.36);
  }

  // The cold wall: lit cabinets behind glass doors.
  const x0 = area.minX + 0.4,
    x1 = cx + 4,
    back = area.minZ + 0.3,
    front = area.minZ + 1.2;
  s.solid(x0, x1, back, front, 2.4);
  const middle = (x0 + x1) / 2,
    long = x1 - x0;
  s.slab(m.cooler, middle, 1.2, back + 0.05, long, 2.1, 0.04);
  s.slab(m.dark, middle, 0.11, (back + front) / 2, long, 0.22, 0.9);
  s.slab(m.dark, middle, 2.4, (back + front) / 2, long, 0.3, 0.9);
  s.slab(m.lightPanel, middle, 2.235, front - 0.12, long - 0.1, 0.03, 0.06);
  for (const x of [x0, x1]) s.slab(m.metal, x, 1.25, (back + front) / 2, 0.06, 2.5, 0.92);
  const colds: (readonly Good[])[] = [['bottle'], ['can'], ['bottle', 'can'], ['bottle']];
  colds.forEach((kinds, level) => {
    const y = 0.26 + level * 0.49;
    s.slab(m.chrome, middle, y - 0.012, back + 0.42, long - 0.1, 0.02, 0.62);
    s.shelf('x', front - 0.26, y, x0 + 0.08, x1 - 0.05, 0, kinds, 0.4);
  });
  const doors = Math.round(long / 0.9),
    wide = long / doors;
  for (let i = 0; i < doors; i++) {
    const x = x0 + (i + 0.5) * wide;
    s.slab(m.glass, x, 1.23, front, wide - 0.06, 1.98, 0.025);
    s.slab(m.dark, x - wide / 2, 1.23, front, 0.05, 2.02, 0.05);
    s.slab(m.chrome, x + wide / 2 - 0.1, 1.25, front + 0.05, 0.025, 0.55, 0.025);
  }
  s.slab(m.dark, x1, 1.23, front, 0.05, 2.02, 0.05);
  city.addSign('ICE COLD DRINKS', '#8fe0ff', middle, floor + 2.86, area.minZ + 0.42, 5.4, 0.55, 0);

  // Fruit and vegetables down the right-hand wall, three tiers under a striped awning.
  const wall = area.maxX - 0.2,
    standFrom = cz - 5.9,
    trays = 11,
    standTo = standFrom + trays * (TRAY.width + 0.02);
  s.solid(wall - 1.5, wall, standFrom - 0.05, standTo + 0.05, 1.3);
  const long2 = standTo - standFrom,
    mid = (standFrom + standTo) / 2;
  for (const [tier, [depth, y]] of (
    [
      [1.18, 0.42],
      [0.74, 0.74],
      [0.3, 1.06],
    ] as const
  ).entries()) {
    s.slab(m.planks, wall - depth + 0.02, (y - 0.12) / 2, mid, 0.46, y - 0.12, long2);
    for (let i = 0; i < trays; i++) {
      const kind = PRODUCE[(i * 5 + tier * 7 + seedOf(id)) % PRODUCE.length]!;
      s.put(
        produceTray(kind),
        wall - depth,
        y,
        standFrom + (i + 0.5) * (TRAY.width + 0.02),
        -Math.PI / 2,
      );
    }
  }
  city.stock.add(
    new THREE.BoxGeometry(1.5, 0.05, long2 + 0.2),
    m.awning,
    wall - 0.72,
    floor + 2.5,
    mid,
    1,
    1,
    1,
    0,
    -0.24,
  );
  for (const z of [standFrom, standTo]) s.slab(m.wood, wall - 1.4, 1.17, z, 0.06, 2.34, 0.06);
  city.addSign('FRESH TODAY', '#c9f58c', wall - 0.06, floor + 3.05, mid, 3.4, 0.5, -Math.PI / 2);

  // An island of the season's best in the open floor.
  s.solid(cx + 1.05, cx + 2.95, cz - 3.5, cz - 1.7, 0.9);
  s.slab(m.oak!, cx + 2, 0.3, cz - 2.6, 1.7, 0.6, 1.5);
  s.slab(m.sage!, cx + 2, 0.62, cz - 2.6, 1.86, 0.06, 1.7);
  (['pumpkin', 'melon', 'apple', 'corn', 'cabbage', 'orange'] as const).forEach((kind, i) => {
    const face = i < 3 ? 0 : Math.PI;
    s.put(
      produceTray(kind),
      cx + 1.38 + (i % 3) * 0.62,
      0.76,
      cz - 2.6 + (i < 3 ? 0.4 : -0.4),
      face,
    );
  });
  // Bread on a rack between the aisles and the greens.
  s.solid(cx + 4.3, cx + 5.7, cz - 2.2, cz - 1.5, 1.5);
  for (const [level, kind] of (['loaf', 'roll', 'stick'] as const).entries()) {
    const y = 0.28 + level * 0.45;
    s.slab(m.wood, cx + 5, y - 0.02, cz - 1.85, 1.4, 0.04, 0.6);
    for (const dx of [-0.34, 0.34]) s.put(breadBasket(kind), cx + 5 + dx, y, cz - 1.85);
  }
  for (const dx of [-0.7, 0.7])
    for (const dz of [-0.28, 0.28])
      s.slab(m.wood, cx + 5 + dx, 0.8, cz - 1.85 + dz, 0.05, 1.6, 0.05);
  s.slab(m.wood, cx + 5, 1.6, cz - 1.85, 1.46, 0.05, 0.62);
  s.cartons(PRINTS.crate, cx + 5.2, cz - 4.7, 0.62, 0.36, 0.44, 2, 0.1);

  // Hot food and coffee along the window.
  const barZ = area.maxZ - 0.72,
    bar0 = area.minX + 0.5,
    bar1 = cx - 3.4;
  s.solid(bar0, bar1, barZ - 0.36, barZ + 0.36, 0.96);
  s.slab(m.wood, (bar0 + bar1) / 2, 0.45, barZ, bar1 - bar0, 0.9, 0.66);
  s.slab(m.marble, (bar0 + bar1) / 2, 0.93, barZ, bar1 - bar0 + 0.06, 0.05, 0.74);
  for (let x = bar0 + 0.5; x < bar1; x += 0.95)
    s.slab(m.dark, x, 0.45, barZ - 0.34, 0.86, 0.74, 0.015);
  const goods = [
    coffeeMachine(),
    coffeeMachine(),
    slushMachine(),
    hotDogRoller(),
    doughnutStand(),
    cups(),
  ];
  goods.forEach((item, i) => s.put(item, bar0 + 0.5 + i * 0.95, 0.955, barZ, Math.PI, 1, i < 4));
  s.slab(m.glass, bar0 + 0.5 + 4 * 0.95, 1.26, barZ, 0.7, 0.6, 0.44);
  s.poster(PRINTS.menu, area.minX + 0.2, 1.95, area.maxZ - 1.6, 1.1, 1.1, Math.PI / 2);

  // By the door: ices under glass, baskets, papers and a gumball machine.
  s.solid(area.maxX - 2.75, area.maxX - 0.4, area.maxZ - 1.5, area.maxZ - 0.5, 0.95);
  s.put(iceChest(), area.maxX - 1.58, 0, area.maxZ - 1, Math.PI, 1, true);
  s.slab(m.glass, area.maxX - 1.58, 0.89, area.maxZ - 1, 2.24, 0.02, 0.86);
  s.put(basketStack(), cx + 3.0, 0, cz + 6.35);
  s.put(gumballs(), area.maxX - 0.55, 0, cz + 2.6, 0, 1, true);
  s.solid(area.maxX - 0.75, area.maxX - 0.35, cz + 2.4, cz + 2.8, 1.3);
  s.slab(m.dark, area.maxX - 0.4, 0.85, cz + 4, 0.25, 1.7, 1.5);
  for (let row = 0; row < 3; row++)
    for (let k = 0; k < 4; k++)
      s.poster(
        [PRINTS.news, PRINTS.waves, PRINTS.fashion][(row + k) % 3]!,
        area.maxX - 0.54 - (2 - row) * 0.04,
        0.5 + row * 0.46,
        cz + 3.46 + k * 0.36,
        0.26,
        0.34,
        -Math.PI / 2,
      );
  s.slab(m.dark, cx + 4.8, 0.012, cz + 5.7, 2.1, 0.02, 1.3);

  // The till: sweets facing the queue, and more behind the clerk.
  s.put(candyRack(), cx - 0.35, 1.1, cz + 3.98, Math.PI);
  s.put(cups(), cx + 2.2, 1.1, cz + 4.2, Math.PI, 0.9);
  s.shelf('x', cz + 3.86, 1.1, cx + 1.45, cx + 2.05, Math.PI, ['can'], 0.3);
  s.slab(m.pink, cx + 1, 0.55, cz + 3.79, 3.9, 0.12, 0.02);
  s.put(mopBucket(), cx + 7.2, 0, cz - 6.3, 0.5);
}

/** The gunsmith's: a gun wall, glass cases, ammunition by the shelf and a workbench. */
export function fitGunShop(
  city: City,
  area: Rect,
  cx: number,
  cz: number,
  floor: number,
  counterZ: number,
  id: string,
): ArmsSpot[] {
  const m = city.materials;
  const s = new Shopfitter(city, floor, seededRandom(seedOf(id)));
  const arms: ArmsSpot[] = [];
  const gun = (
    slot: number,
    x: number,
    y: number,
    z: number,
    angle: number,
    more: Partial<ArmsSpot> = {},
  ) => arms.push({ slot, x, y: floor + y, z, angle, ...more });

  panel(s, area, m.teal!, 1.1, 3.6);
  panel(s, area, m.walnut!, 0, 1.06, 0.01);
  panel(s, area, m.oak!, 1.06, 1.13, 0.03);
  // The wall behind the counter: slatted oak, lit from above, with real guns on it.
  const wallZ = area.minZ + 0.22;
  for (let i = 0; i < 15; i++)
    s.slab(i % 2 ? m.oak : m.oakDark, cx, 0.95 + i * 0.165, wallZ, 11, 0.15, 0.05);
  s.slab(m.dark, cx, 3.42, wallZ + 0.16, 11.1, 0.12, 0.32);
  s.slab(m.lightPanel, cx, 3.35, wallZ + 0.2, 10.6, 0.03, 0.1);
  const rows: [number, number, number[]][] = [
    [2.95, 1.75, [5, 2, 3, 2, 5, 3]],
    [2.4, 1.75, [2, 6, 3, 5, 2, 3]],
    [1.88, 1.15, [4, 1, 4, 4, 1, 4, 1, 4, 1]],
  ];
  for (const [y, step, slots] of rows)
    slots.forEach((slot, i) => {
      const x = cx + (i - (slots.length - 1) / 2) * step;
      gun(slot, x, y, wallZ + 0.12, Math.PI / 2, { scale: slot === 1 ? 1.25 : 1.15 });
      for (const dx of [-0.2, 0.2])
        s.slab(m.chrome, x + dx * (slot === 1 ? 0.4 : 1), y - 0.03, wallZ + 0.07, 0.02, 0.05, 0.1);
      s.slab(m.white, x, y - 0.27, wallZ + 0.035, 0.2, 0.07, 0.01);
    });
  // Below it, ammunition by the box.
  s.slab(m.dark, cx, 0.4, wallZ + 0.2, 11, 0.8, 0.36);
  for (let i = 0; i < 24; i++)
    s.cartons(
      PRINTS.ammo,
      cx - 5.2 + i * 0.45,
      wallZ + 0.2,
      0.3,
      0.15,
      0.22,
      1 + ((i * 7) % 3),
      0,
      0.8,
    );

  // The glass case: pistols on green baize, lit from inside.
  const half = 4.2;
  s.solid(cx - half, cx + half, counterZ - 0.4, counterZ + 0.4, 1.08);
  s.slab(m.wood, cx, 0.24, counterZ, half * 2, 0.48, 0.8);
  s.slab(m.carpet, cx, 0.5, counterZ, half * 2 - 0.08, 0.04, 0.74);
  for (const [y, h] of [
    [0.49, 0.03],
    [1.055, 0.05],
  ] as const)
    for (const dz of [-0.4, 0.4]) s.slab(m.chrome, cx, y, counterZ + dz, half * 2 + 0.03, h, 0.035);
  for (const x of [-half, -half / 3, half / 3, half])
    for (const dz of [-0.4, 0.4]) s.slab(m.chrome, cx + x, 0.77, counterZ + dz, 0.035, 0.56, 0.035);
  s.slab(m.glass, cx, 0.78, counterZ + 0.4, half * 2, 0.54, 0.015);
  s.slab(m.glass, cx, 1.07, counterZ, half * 2, 0.02, 0.8);
  s.slab(m.lightPanel, cx, 1.035, counterZ - 0.34, half * 2 - 0.1, 0.02, 0.05);
  for (let i = 0; i < 9; i++) {
    const x = cx - 3.7 + i * 0.92;
    gun(i % 3 === 2 ? 4 : 1, x, 0.57, counterZ + 0.05, Math.PI / 2 + 0.35, {
      lay: Math.PI / 2,
      scale: i % 3 === 2 ? 0.95 : 1.5,
    });
    s.slab(m.white, x, 0.53, counterZ + 0.29, 0.14, 0.015, 0.06);
  }
  // A cleaning mat and a gun being worked on, on top.
  s.slab(m.dark, cx - 2.6, 1.085, counterZ, 1.3, 0.012, 0.5);
  gun(2, cx - 2.6, 1.13, counterZ, Math.PI / 2 + 0.12, { lay: Math.PI / 2 });
  s.cartons(PRINTS.ammo, cx + 2.4, counterZ - 0.1, 0.24, 0.12, 0.17, 3, 0.2, 1.08);
  s.cartons(PRINTS.ammo, cx + 2.75, counterZ + 0.08, 0.24, 0.12, 0.17, 1, -0.4, 1.08);
  city.furniture.add({
    name: 'CashRegister_01',
    x: cx + 3.5,
    y: floor + 1.08,
    z: counterZ,
    angle: Math.PI,
    height: 0.38,
  });

  // Shelves of ammunition and kit along the left wall.
  const left = area.minX + 0.2;
  s.solid(left, left + 0.55, cz + 0.2, cz + 3.6, 2.1);
  for (const y of [0.1, 0.6, 1.1, 1.6, 2.1])
    s.slab(m.metal, left + 0.27, y - 0.015, cz + 1.9, 0.52, 0.03, 3.4);
  for (const z of [0.2, 1.9, 3.6]) s.slab(m.dark, left + 0.27, 1.07, cz + z, 0.5, 2.14, 0.04);
  for (let level = 0; level < 3; level++)
    for (let i = 0; i < 9; i++)
      s.cartons(
        PRINTS.ammo,
        left + 0.3,
        cz + 0.45 + i * 0.36,
        0.26,
        0.15,
        0.3,
        1 + ((i + level) % 2),
        0,
        0.1 + level * 0.5,
      );
  for (let i = 0; i < 5; i++)
    s.put(
      helmet([0x4a5232, 0x2a2d31, 0x8a7650][i % 3]!),
      left + 0.3,
      1.6,
      cz + 0.55 + i * 0.66,
      Math.PI / 2,
    );
  // Vests on stands and crates by the window.
  for (const [i, color] of [0x4a5232, 0x2a2d31].entries()) {
    s.put(vest(color), area.maxX - 0.7, 0, cz + 1.2 + i * 0.95, -Math.PI / 2 - 0.2);
    s.solid(area.maxX - 0.95, area.maxX - 0.45, cz + 0.95 + i * 0.95, cz + 1.45 + i * 0.95, 1.6);
  }
  s.cartons(PRINTS.crate, area.maxX - 0.95, cz + 4.3, 1.1, 0.5, 0.7, 2);
  s.solid(area.maxX - 1.5, area.maxX - 0.4, cz + 3.95, cz + 4.65, 1);
  s.cartons(PRINTS.crate, area.minX + 0.95, cz + 4.6, 0.9, 0.42, 0.6, 1);
  // The workbench at the gunsmith's end.
  s.solid(area.maxX - 0.95, area.maxX - 0.2, cz - 3.6, cz - 0.6, 0.95);
  s.slab(m.oak, area.maxX - 0.55, 0.88, cz - 2.1, 0.75, 0.08, 3);
  for (const z of [-3.5, -0.7])
    for (const dx of [0.28, 0.84]) s.slab(m.wood, area.maxX - dx, 0.42, cz + z, 0.09, 0.84, 0.09);
  s.put(vise(), area.maxX - 0.6, 0.92, cz - 1.1, -Math.PI / 2);
  s.slab(m.oakDark, area.maxX - 0.2, 1.75, cz - 2.1, 0.04, 0.95, 2.4);
  for (const z of [-2.7, -1.55]) s.put(tools(), area.maxX - 0.23, 1.8, cz + z, -Math.PI / 2, 1.1);
  // A hunting bow on the wall, between the workbench and the targets.
  gun(10, area.maxX - 0.24, 2.1, cz + 0.4, 0);
  gun(3, area.maxX - 0.6, 0.97, cz - 2.4, 0.15, { lay: Math.PI / 2 });

  s.poster(PRINTS.target, area.maxX - 0.18, 2.35, cz + 3, 0.95, 0.95, -Math.PI / 2);
  s.poster(PRINTS.target, area.maxX - 0.18, 2.35, cz + 1.7, 0.95, 0.95, -Math.PI / 2);
  s.poster(PRINTS.ammo, area.minX + 0.18, 2.55, cz - 1.2, 1, 1, Math.PI / 2);
  // A worn rug from the door to the counter.
  s.slab(m.carpet, cx, 0.012, cz + 2.4, 2.4, 0.018, 4.6);
  return arms;
}
/** What lies on the village stall: `at(along, depth)` maps its own frame into the world. */
export function fitGunStall(
  city: City,
  y: number,
  at: (along: number, depth: number) => { x: number; z: number },
  rotation: number,
  id: string,
): ArmsSpot[] {
  const s = new Shopfitter(city, y, seededRandom(seedOf(id)));
  const arms: ArmsSpot[] = [];
  for (const [i, slot] of [2, 5, 3].entries()) {
    const p = at(0, -1.66);
    arms.push({ slot, ...p, y: y + 0.85 + i * 0.4, angle: rotation + Math.PI / 2 });
  }
  arms.push({ slot: 10, ...at(0.95, -1.62), y: y + 1.35, angle: rotation + Math.PI / 2 });
  for (const [along, slot, scale] of [
    [-0.85, 1, 1.3],
    [-0.35, 4, 1],
    [0.35, 0, 1.8],
  ] as const)
    arms.push({
      slot,
      ...at(along, 0.92),
      y: y + 1.13,
      angle: rotation + Math.PI / 2 + 0.3,
      lay: Math.PI / 2,
      scale,
    });
  for (const [along, depth, count] of [
    [0.85, 0.85, 3],
    [1.08, 0.95, 1],
  ] as const) {
    const p = at(along, depth);
    s.cartons(PRINTS.ammo, p.x, p.z, 0.22, 0.12, 0.16, count, rotation, 1.1);
  }
  for (const [along, count] of [
    [-1.05, 2],
    [1.05, 1],
  ] as const) {
    const p = at(along, -1.15);
    s.cartons(PRINTS.crate, p.x, p.z, 0.8, 0.4, 0.5, count, rotation);
  }
  const p = at(0.9, -0.95);
  s.put(helmet(0x4a5232), p.x, 0.42, p.z, rotation);
  return arms;
}

/** The clothes shop: rails, folding tables, shoes, bags and hats, mirrors and curtains. */
export function fitClothes(
  city: City,
  area: Rect,
  cx: number,
  cz: number,
  floor: number,
  ceiling: number,
  counterZ: number,
  id: string,
) {
  const m = city.materials;
  const rng = seededRandom(seedOf(id));
  const s = new Shopfitter(city, floor, rng);
  const palette: [number, number][] = [
    [0xd8cba8, 0x8a7650],
    [0x3b5f8a, 0xe8e2d2],
    [0x23232a, 0x6b6f78],
    [0x5c6b3a, 0x2f3820],
    [0xb89a6a, 0x5b3b24],
    [0xa13d2f, 0xf1e6cf],
    [0xf1f2ee, 0xb9bcc0],
    [0x2f5d56, 0xd9b26a],
    [0xd98f6c, 0x7a3b22],
    [0x6a5a86, 0xe8dff2],
  ];
  panel(s, area, m.blush!, 0, 3.8);
  panel(s, area, m.teal!, 2.95, 3.8, 0.01);
  panel(s, area, m.yellow!, 2.9, 2.95, 0.02);
  panel(s, area, m.cream!, 0, 0.2, 0.02);
  // Two rails on each side wall, sorted by kind, with a shelf of shoes above.
  const kinds: Garment[] = ['shirt', 'coat', 'dress', 'trousers'];
  let rail = 0;
  for (const side of [-1, 1]) {
    const x = cx + side * 7.3;
    for (const [from, to] of [
      [-3.6, -0.6],
      [0.2, 3.0],
    ] as const) {
      const kind = kinds[rail++]!;
      const length = to - from,
        mid = cz + (from + to) / 2;
      s.solid(x - 0.35, x + 0.35, cz + from, cz + to, 1.9);
      s.slab(m.chrome, x, 1.78, mid, 0.035, 0.035, length);
      for (const end of [from, to]) {
        s.slab(m.chrome, x, 0.89, cz + end, 0.035, 1.78, 0.035);
        s.slab(m.chrome, x, 0.02, cz + end, 0.5, 0.035, 0.05);
      }
      let color = Math.floor(rng() * palette.length);
      for (let z = from + 0.12, k = 0; z < to - 0.08; z += 0.115, k++) {
        if (k % 4 === 0) color = (color + 3) % palette.length;
        s.put(hung(kind, ...palette[color]!), x, 1.79, cz + z, (rng() - 0.5) * 0.16);
      }
      // Shoes, bags and hats on a lit shelf above.
      const shelfX = area.minX * (side < 0 ? 1 : 0) + area.maxX * (side > 0 ? 1 : 0) - side * 0.42;
      s.slab(m.wood, shelfX, 2.12, mid, 0.42, 0.045, length + 0.1);
      s.slab(m.lightPanel, shelfX, 2.09, mid, 0.05, 0.02, length);
      const pieces = Math.floor(length / 0.42);
      for (let i = 0; i < pieces; i++) {
        const z = cz + from + 0.24 + i * 0.42;
        const face = (-side * Math.PI) / 2;
        const [main, trim] = palette[(i * 3 + rail) % palette.length]!;
        if (rail % 2) s.put(shoe(main, 0xe8e2d2, i % 2 === 0), shelfX, 2.145, z, face, 1.15);
        else if (i % 2) s.put(handbag(main, 0xc9a24b), shelfX, 2.145, z, face, 1.1, true);
        else s.put(hat(main, trim), shelfX, 2.145, z, face, 0.95);
      }
    }
  }
  // Tables of folded knitwear either side of the way in.
  for (const side of [-1, 1]) {
    const x = cx + side * 4.5,
      z = cz + 1.7;
    s.solid(x - 0.8, x + 0.8, z - 0.5, z + 0.5, 0.85);
    s.slab(m.wood, x, 0.74, z, 1.6, 0.06, 1);
    s.slab(m.wood, x, 0.28, z, 1.4, 0.04, 0.84);
    for (const dx of [-0.7, 0.7])
      for (const dz of [-0.4, 0.4]) s.slab(m.dark, x + dx, 0.36, z + dz, 0.05, 0.72, 0.05);
    for (let i = 0; i < 8; i++) {
      const colors = palette[(i * 3 + (side > 0 ? 1 : 0)) % palette.length]!;
      const px = x - 0.57 + (i % 4) * 0.38,
        pz = z + (i < 4 ? -0.24 : 0.24);
      const high = 3 + ((i * 5) % 4);
      for (let k = 0; k < high; k++)
        s.put(
          folded(...colors),
          px,
          0.77 + k * 0.044,
          pz,
          (i < 4 ? Math.PI : 0) + (rng() - 0.5) * 0.08,
        );
    }
    for (let i = 0; i < 3; i++)
      s.put(
        shoe(palette[(i + 4) % 10]![0], 0x2a2d31, true),
        x - 0.42 + i * 0.42,
        0.3,
        z,
        side * 0.2,
      );
  }
  // Fitting rooms: oak walls, brass rails and velvet in folds.
  for (const k of [0, 1]) {
    const x0 = area.minX + 0.2 + k * 1.7;
    s.solid(x0 + 1.55, x0 + 1.65, area.minZ + 0.2, area.minZ + 1.9, 2.5);
    s.slab(m.wood, x0 + 1.6, 1.25, area.minZ + 1.05, 0.1, 2.5, 1.7);
    s.put(curtain(0x7a1f33, 1.45, 2.2), x0 + 0.78, 2.3, area.minZ + 1.9);
    s.slab(m.wood, x0 + 0.8, 2.55, area.minZ + 1.9, 1.7, 0.16, 0.12);
  }
  city.addSign(
    'FITTING ROOMS',
    '#ffd9b0',
    area.minX + 1.9,
    floor + 2.95,
    area.minZ + 1.9,
    2.6,
    0.32,
    0,
  );

  // The counter: oak and marble, bags to go, and a mirror in a brass frame behind.
  s.solid(cx + 1, cx + 5.2, counterZ - 0.4, counterZ + 0.4, 1.05);
  s.slab(m.wood, cx + 3.1, 0.5, counterZ, 4.2, 1, 0.8);
  for (let i = 0; i < 9; i++)
    s.slab(m.dark, cx + 1.22 + i * 0.47, 0.5, counterZ + 0.405, 0.025, 0.9, 0.012);
  s.slab(m.marble, cx + 3.1, 1.03, counterZ, 4.32, 0.06, 0.92);
  city.furniture.add({
    name: 'CashRegister_01',
    x: cx + 4.4,
    y: floor + 1.06,
    z: counterZ,
    angle: Math.PI,
    height: 0.38,
  });
  for (const [i, color] of [0xd98f6c, 0x23232a, 0x2f5d56].entries())
    s.put(carrierBag(color), cx + 1.4 + i * 0.3, 1.06, counterZ - 0.05 + (i % 2) * 0.1, i * 0.3);
  s.put(folded(...palette[7]!), cx + 2.9, 1.06, counterZ + 0.05, 0.1);
  s.slab(m.yellow, cx + 3.1, 1.95, area.minZ + 0.18, 3.5, 2.1, 0.04);
  s.slab(m.chrome, cx + 3.1, 1.95, area.minZ + 0.205, 3.36, 1.96, 0.02);
  // A tall mirror to look at yourself in, beside the fitting rooms.
  s.slab(m.wood, cx - 3.55, 1.15, area.minZ + 0.2, 0.95, 2.1, 0.06);
  s.slab(m.chrome, cx - 3.55, 1.15, area.minZ + 0.235, 0.82, 1.96, 0.015);
  s.poster(PRINTS.fashion, cx - 1.7, 2, area.minZ + 0.18, 1.3, 1.5, 0);
  s.poster(PRINTS.sale, cx - 0.2, 2.2, area.minZ + 0.18, 0.9, 0.9, 0);
  s.poster(PRINTS.fashion, area.minX + 0.18, 3.2, cz + 1.6, 1.1, 1.1, Math.PI / 2);
  s.poster(PRINTS.fashion, area.maxX - 0.18, 3.2, cz + 1.6, 1.1, 1.1, -Math.PI / 2);
  // Rugs, lamps over the counter and floor, and a sofa for whoever is waiting.
  s.slab(m.carpet, cx, 0.012, cz + 2.6, 2.2, 0.018, 5.4);
  s.slab(m.carpet, cx - 5.6, 0.012, cz - 3.4, 3.4, 0.018, 1.3);
  for (const dx of [1.7, 3.1, 4.5]) {
    s.put(pendant(0xc9a24b), cx + dx, ceiling - floor - 1.1, counterZ, 0, 1, true);
    s.slab(m.lightPanel, cx + dx, ceiling - floor - 1.19, counterZ, 0.16, 0.03, 0.16);
  }
  city.furniture.add({
    name: 'potted_plant_04',
    x: area.maxX - 0.7,
    y: floor,
    z: area.minZ + 0.8,
    angle: 1,
    height: 1.6,
  });
}
