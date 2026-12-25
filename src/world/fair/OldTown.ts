import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from '../../core/math.js';
import { FAIR, fairAt } from '../../../shared/fair.js';
import type { Kit } from './Kit.js';
import { banner, board } from './Kit.js';
import type { Site } from './Grounds.js';
import {
  BRICK,
  GILT,
  GLAZE,
  GRANITE,
  GREENTILE,
  GREYTILE,
  LACQUER,
  TIMBER,
  VERMILION,
  WALL,
  archway,
  brackets,
  column,
  hall,
  lantern,
  lanternLine,
  lion,
  pagoda,
  roof,
  shophouse,
  wall,
} from './Palace.js';
import { BAMBOO, COBALT, PORCELAIN, basket, bun, lid } from './Treats.js';

/**
 * Lantern City inside its walls, but for the fairground on its west side: the walls and
 * gates, the canal and its bridges, the shopping streets, the pagoda, the temple and the
 * garden. All in meters from the fountain.
 */
export const CANAL = { x: 112, half: 4, bridges: [4, -62, 62] as const, wide: [9, 5, 5] as const };
export const PAGODA = { x: 206, z: 4, r: 5.2 };
export const TEMPLE = { x: 178, z: -116, w: 30, d: 15, terrace: 1.5, burner: { x: 178, z: -84 } };
export const POND = { x0: -70, x1: -20, z0: -132, z1: -102, x: -45, island: -118 };
export const DRUM_TOWER = { x: 206, z: 62 };
export const NORTH_GATE = { x: 17, half: 5 };
/** The streets of shop houses: where each row stands, and which way it faces. */
const ROWS: readonly { z: number; ry: number }[] = [
  { z: -8, ry: 0 },
  { z: 16, ry: Math.PI },
  { z: -17.6, ry: Math.PI },
  { z: -42, ry: 0 },
  { z: 28.4, ry: 0 },
  { z: 52, ry: Math.PI },
];
const SHOPS = { first: 131, step: 9.5, count: 6, w: 9.1, d: 9 };

const SPAN = 9.6,
  RISE = 2.2;
/** Behind the counter of each shop, and in front of it. */
export const SHOP_SPOTS = ROWS.flatMap(({ z, ry }) =>
  Array.from({ length: z < 0 ? SHOPS.count - 1 : SHOPS.count }, (_, i) => {
    const x = SHOPS.first + i * SHOPS.step,
      out = Math.cos(ry),
      f = SHOPS.d / 2;
    return { x, back: z + out * (f - 1.32), front: z + out * (f + 0.95), angle: ry };
  }),
);
/** How high a bridge's deck is over a place, m; 0 on the ground. */
export function bridgeAt(x: number, z: number) {
  const u = (x - CANAL.x) / SPAN;
  if (Math.abs(u) >= 1) return 0;
  const on = CANAL.bridges.some((at, i) => Math.abs(z - at) < CANAL.wide[i]! / 2);
  return on ? RISE * (1 - u * u) : 0;
}

export function buildOldTown(site: Site) {
  walls(site);
  westGate(site);
  northGate(site);
  canal(site);
  streets(site);
  pagodaSquare(site);
  drumTower(site);
  temple(site);
  garden(site);
}

// ----- walls and gates --------------------------------------------------------------------------

function walls({ kit, solid, city, floor }: Site) {
  const { west: W, east: E, north: N, south: S } = FAIR;
  const h = WALL.height,
    half = WALL.thick / 2;
  const run = (x0: number, z0: number, x1: number, z1: number, ry: number) => {
    const length = Math.hypot(x1 - x0, z1 - z0),
      n = Math.max(1, Math.round(length / 24));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = x0 + (x1 - x0) * t,
        z = z0 + (z1 - z0) * t;
      kit.in({ x, z, ry }, () => {
        wall(kit, length / n);
        // Banners and lanterns down the inside.
        const names = ['灯城大庙会', '国泰民安', '五谷丰登', '年年有余'];
        const word = names[(i + Math.round(Math.abs(ry) * 3)) % 4]!;
        kit.sign(`banner ${word}`, banner(word), 5.2, 1.3, {
          y: 5,
          z: half - 0.18,
          rz: Math.PI / 2,
          rx: -0.06,
        });
        for (const s of [-1, 1]) {
          kit.bar([s * 5, 6.4, half - 0.4], [s * 5, 6.5, half + 0.7], 0.05, 0x2a1a12);
          lantern(kit, s * 5, 6.5, half + 0.65, 0.95);
        }
      });
    }
    const along = Math.abs(x1 - x0) > 1;
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    solid(cx, cz, along ? length : 5.2, along ? 5.2 : length, h - 0.15);
    floor(cx, cz, along ? length : 3.6, along ? 3.6 : length, h);
    // Battlements to lean on.
    for (const s of [-1, 1]) {
      const inward = along ? Math.sign(-cz - 27) : Math.sign(70 - cx);
      const open = s === inward;
      const o = s * 1.75;
      const rail = (a: number, b: number) =>
        along
          ? solid((a + b) / 2, cz + o, b - a, 0.35, h + 1.3, h)
          : solid(cx + o, (a + b) / 2, 0.35, b - a, h + 1.3, h);
      const from = along ? Math.min(x0, x1) : Math.min(z0, z1),
        to = from + length;
      const gap = STAIRS.find(
        (g) =>
          g.along === along &&
          open &&
          g.top > from &&
          g.top < to &&
          Math.abs((along ? cz : cx) - g.wall) < 1,
      );
      if (gap) {
        rail(from, gap.top - 1.3);
        rail(gap.top + 1.3, to);
      } else rail(from, to);
    }
  };
  const w = W - half,
    e = E + half,
    n = N - half,
    s = S + half;
  run(w, n, w, -13, Math.PI / 2);
  run(w, 13, w, s, Math.PI / 2);
  run(e, n, e, s, -Math.PI / 2);
  run(w, s, e, s, Math.PI);
  run(w, n, NORTH_GATE.x - 13, n, 0);
  run(NORTH_GATE.x + 13, n, e, n, 0);
  // Corner towers.
  for (const x of [w, e])
    for (const z of [n, s]) {
      kit.in({ x, z }, () => {
        kit.box(9, h + 1.6, 9, BRICK, 0, (h + 1.6) / 2, 0, {}, 'brick');
        kit.box(9.4, 1.1, 9.4, GRANITE, 0, 0.55, 0, {}, 'stone');
        kit.box(9.5, 0.3, 9.5, GRANITE, 0, h + 1.5, 0, {}, 'stone');
        kit.in({ y: h + 1.6 }, () =>
          hall(kit, kit, 6.6, 6.6, 3.4, { storeys: 2, tile: GREENTILE, over: 1.1 }),
        );
      });
      solid(x, z, 9.2, 9.2);
    }
  // Stairs up to the wall walk.
  for (const { along, wall: at, foot, top } of STAIRS) {
    const steps = 36,
      dir = Math.sign(top - foot);
    const side = along ? at + Math.sign(-at) * (half + 0.95) : at + Math.sign(-at) * (half + 0.95);
    for (let i = 0; i < steps; i++) {
      const a = foot + dir * (i + 0.5) * (Math.abs(top - foot) / steps),
        y = ((i + 1) / steps) * h;
      const run = Math.abs(top - foot) / steps;
      const [x, z, sx, sz] = along ? [a, side, run, 1.9] : [side, a, 1.9, run];
      kit.box(sx, y, sz, BRICK, x, y / 2, z, {}, 'brick');
      kit.box(sx + 0.03, 0.06, sz + 0.05, GRANITE, x, y - 0.02, z, {}, 'stone');
      const p = fairAt(x, z);
      city.surfaces.add({
        minX: p.x - sx / 2 - 0.02,
        maxX: p.x + sx / 2 + 0.02,
        minZ: p.z - sz / 2,
        maxZ: p.z + sz / 2,
        y: FAIR.elevation + y,
      });
      // Nobody walks in underneath, and there is a rail on the open side.
      if (y > 0.6) solid(x, z, sx, sz, y - 0.35);
      const o = Math.sign(-at) * 1;
      if (y > 0.6)
        solid(
          along ? x : side + o,
          along ? side + o : z,
          along ? sx : 0.12,
          along ? 0.12 : sz,
          y + 1,
          y - 0.3,
        );
      if (i % 4 === 0)
        kit.box(
          0.09,
          1,
          0.09,
          LACQUER,
          along ? x : side + o * 0.95,
          y + 0.5,
          along ? side + o * 0.95 : z,
          {},
          'gloss',
        );
    }
    const o = side + Math.sign(-at) * 0.95;
    kit.bar(
      along ? [foot, 1.2, o] : [o, 1.2, foot],
      along ? [top, h + 1, o] : [o, h + 1, top],
      0.05,
      LACQUER,
      'gloss',
    );
    // The landing through the parapet.
    const p = along ? { x: top + dir, z: side } : { x: side, z: top + dir };
    kit.box(2.2, h, 2.2, BRICK, p.x, h / 2, p.z, {}, 'brick');
    solid(p.x, p.z, 2.2, 2.2, h - 0.15);
    floor(p.x, p.z, 2.6, 2.6, h);
    solid(
      along ? p.x : o + 0.05 * Math.sign(-at),
      along ? o : p.z,
      along ? 2.2 : 0.15,
      along ? 0.15 : 2.2,
      h + 1,
      h,
    );
  }
}
/** Flights up to the walls: along x or z, against which wall, from where to where. */
const STAIRS = [
  { along: false, wall: FAIR.west - 2.5, foot: -92, top: -112 },
  { along: true, wall: FAIR.north - 2.5, foot: 40, top: 60 },
  { along: true, wall: FAIR.south + 2.5, foot: 150, top: 170 },
] as readonly {
  along: boolean;
  wall: number;
  foot: number;
  top: number;
}[];

/** A gate through the wall, its outside toward −z: a brick mass pierced by an arch, a hall on top. */
function gatehouse(kit: Kit, fine: Kit, name: string) {
  const H = 11.4,
    D = 11,
    half = 5,
    w = 13;
  const arch = (x: number) => 4.2 + 3.7 * Math.sqrt(Math.max(0, 1 - (x / half) ** 2));
  for (const s of [-1, 1]) {
    kit.box(w - half, H, D, BRICK, s * ((w + half) / 2), H / 2, 0, {}, 'brick');
    kit.box(
      w - half + 0.24,
      1.3,
      D + 0.3,
      GRANITE,
      s * ((w + half) / 2 + 0.05),
      0.65,
      0,
      {},
      'stone',
    );
  }
  for (const s of [-1, 1]) {
    const face: [number, number, number][][] = [[], []],
      rim: [number, number, number][][] = [];
    for (let i = 0; i <= 24; i++) {
      const x = -half * Math.cos((i / 24) * Math.PI);
      face[0]!.push([x, H, (s * D) / 2]);
      face[1]!.push([x, arch(x), (s * D) / 2]);
      const n = Math.hypot(x / half, (arch(x) - 4.2) / 3.7) || 1;
      const ox = (x / half / n) * 0.55,
        oy = ((arch(x) - 4.2) / 3.7 / n) * 0.55;
      rim.push([
        [x, arch(x), s * (D / 2 + 0.06)],
        [x + ox, arch(x) + oy, s * (D / 2 + 0.06)],
      ]);
    }
    kit.quads(s > 0 ? face : [face[1]!, face[0]!], BRICK, 'brick');
    kit.quads(s > 0 ? rim.map((r) => [r[1]!, r[0]!]) : rim, GRANITE, 'stone');
    kit.marquee(
      name,
      board(name, '#5c1410'),
      8.4,
      2.1,
      { y: 9.55, z: s * (D / 2 + 0.2), ry: s > 0 ? 0 : Math.PI },
      0.26,
    );
    for (const e of [-1, 1]) {
      lantern(kit, e * 5.9, 9.4, s * (D / 2 + 0.7), 1.5);
      kit.bar(
        [e * 5.9, 9.4, s * (D / 2 + 0.75)],
        [e * 5.9, 9.7, s * (D / 2 - 0.1)],
        0.07,
        0x2a1a12,
      );
      const word = e > 0 ? '灯火万家' : '迎春纳福';
      kit.sign(`banner ${word}`, banner(word), 6.4, 1.6, {
        x: e * 10,
        y: 5.1,
        z: s * (D / 2 + 0.04),
        ry: s > 0 ? 0 : Math.PI,
        rz: Math.PI / 2,
      });
    }
  }
  const vault: [number, number, number][][] = [];
  for (let i = 0; i <= 18; i++) {
    const x = -half * Math.cos((i / 18) * Math.PI);
    vault.push([
      [x, arch(x), D / 2],
      [x, arch(x), -D / 2],
    ]);
  }
  kit.quads(vault, 0x777a78, 'brick');
  // The doors, folded back against the tunnel's sides, studded nine by nine.
  for (const s of [-1, 1]) {
    kit.box(0.22, 5.2, 4.4, LACQUER, s * (half - 0.14), 2.7, 1.8, {}, 'gloss');
    for (let a = 0; a < 9; a++)
      for (let b = 0; b < 9; b++)
        fine.bead(0.085, GILT, s * (half - 0.27), 0.55 + a * 0.53, -0.15 + b * 0.49, 'gloss');
    kit.cyl(0.3, 0.3, 0.1, GILT, s * (half - 0.3), 2.7, 0.25, 16, 'gloss', { rz: Math.PI / 2 });
    kit.ring(
      0.24,
      0.035,
      GILT,
      { x: s * (half - 0.4), y: 2.5, z: 0.25, rz: Math.PI / 2 },
      'gloss',
      Math.PI * 2,
      20,
    );
  }
  for (const z of [-3, 1, 4]) lantern(kit, 0, 7.8, z, 0.85);
  kit.box(w * 2 + 0.4, 0.35, D + 0.4, GRANITE, 0, H - 0.1, 0, {}, 'stone');
  for (const s of [-1, 1]) {
    for (let i = 0; i < 12; i++)
      kit.box(
        1.5,
        0.9,
        0.45,
        BRICK,
        -w + (i + 0.5) * 2.17,
        H + 0.5,
        s * (D / 2 - 0.1),
        {},
        'brick',
      );
    for (let i = 0; i < 4; i++)
      kit.box(0.45, 0.9, 1.5, BRICK, s * (w - 0.1), H + 0.5, -D / 2 + 1.6 + i * 2.6, {}, 'brick');
  }
  kit.in({ y: H }, () => hall(kit, fine, 19, 6.2, 4.4, { storeys: 2, tile: GLAZE, over: 1.6 }));
}
function westGate(site: Site) {
  const { kit, fine, solid } = site;
  const x = FAIR.west - 5.5;
  const place = { x, z: 0, ry: Math.PI / 2 };
  kit.in(place, () => gatehouse(kit, fine, 'LANTERN CITY'));
  for (const s of [-1, 1]) solid(x, s * 9, 11.2, 8);
  solid(x, 0, 11.2, 10, 14, 8.2);
  // Bollards: people walk between them, cars do not.
  for (let i = -2; i <= 2; i++) {
    kit.cyl(0.16, 0.2, 0.9, GRANITE, x - 2, 0.45, i * 1.9, 12, 'stone');
    kit.ball(0.2, GRANITE, x - 2, 0.98, i * 1.9, 'stone');
    solid(x - 2, i * 1.9, 0.36, 0.36);
  }
  for (const s of [-1, 1]) {
    lion(kit, x - 9, s * 7.4, -Math.PI / 2, 2.2);
    solid(x - 9, s * 7.4, 2.4, 2);
  }
}
function northGate(site: Site) {
  const { kit, fine, solid } = site;
  const z = FAIR.north - 5.5,
    { x } = NORTH_GATE;
  const place = { x, z };
  kit.in(place, () => gatehouse(kit, fine, 'NORTH GATE'));
  for (const s of [-1, 1]) solid(x + s * 9, z, 8, 11.2);
  solid(x, z, 10, 11.2, 14, 8.2);
  for (let i = -2; i <= 2; i++) {
    kit.cyl(0.16, 0.2, 0.9, GRANITE, x + i * 1.9, 0.45, z - 2, 12, 'stone');
    kit.ball(0.2, GRANITE, x + i * 1.9, 0.98, z - 2, 'stone');
    solid(x + i * 1.9, z - 2, 0.36, 0.36);
  }
  for (const s of [-1, 1]) {
    lion(kit, x + s * 7.4, z - 9, Math.PI, 2.2);
    solid(x + s * 7.4, z - 9, 2, 2.4);
  }
}

// ----- the canal --------------------------------------------------------------------------------------

function canal(site: Site) {
  const { kit, fine, solid, floor, water } = site;
  const { x, half } = CANAL;
  const z0 = FAIR.north + 0.5,
    z1 = FAIR.south - 0.5;
  water(x, (z0 + z1) / 2, half * 2, z1 - z0, 0.34);
  solid(x, (z0 + z1) / 2, half * 2 + 0.9, z1 - z0, 0.72);
  const parts = 10;
  for (let i = 0; i < parts; i++) {
    const a = z0 + ((z1 - z0) * i) / parts,
      l = (z1 - z0) / parts;
    for (const s of [-1, 1]) {
      kit.box(0.5, 0.62, l, GRANITE, x + s * (half + 0.2), 0.31, a + l / 2, {}, 'stone');
      kit.box(0.66, 0.1, l, 0xcfc9bc, x + s * (half + 0.2), 0.66, a + l / 2, {}, 'stone');
    }
  }
  CANAL.bridges.forEach((z, i) => {
    const w = CANAL.wide[i]!;
    const deck = (dx: number) => RISE * (1 - (dx / SPAN) ** 2);
    const n = 32;
    const top: [number, number, number][][] = [],
      sides: Record<number, [number, number, number][][]> = { [-1]: [], 1: [] };
    for (let k = 0; k <= n; k++) {
      const dx = -SPAN + (k / n) * SPAN * 2;
      top.push([
        [dx, deck(dx) + 0.01, w / 2],
        [dx, deck(dx) + 0.01, -w / 2],
      ]);
      const under = Math.abs(dx) < 3.7 ? 0.1 + 1.55 * Math.sqrt(1 - (dx / 3.7) ** 2) : 0;
      for (const s of [-1, 1])
        sides[s]!.push(
          s > 0
            ? [
                [dx, under, (w / 2) * s],
                [dx, deck(dx) + 0.05, (w / 2) * s],
              ]
            : [
                [dx, deck(dx) + 0.05, (w / 2) * s],
                [dx, under, (w / 2) * s],
              ],
        );
    }
    kit.in({ x, z }, () => {
      kit.quads(top, 0xbdb6a6, 'stone');
      for (const s of [-1, 1]) {
        kit.quads(sides[s]!, GRANITE, 'stone');
        for (let k = 0; k <= 12; k++) {
          const dx = -SPAN + 0.5 + (k / 12) * (SPAN * 2 - 1);
          const zs = s * (w / 2 - 0.12);
          kit.box(0.2, 1.05, 0.2, 0xd2ccbf, dx, deck(dx) + 0.5, zs, {}, 'stone');
          kit.ball(0.13, 0xd2ccbf, dx, deck(dx) + 1.13, zs, 'stone', 1.3);
          if (k === 12) break;
          const ex = dx + (SPAN * 2 - 1) / 12;
          for (const [low, high] of [
            [0.12, 0.6],
            [0.76, 0.9],
          ] as const) {
            const row: [number, number, number][][] = [
              [
                [dx, deck(dx) + high, zs],
                [ex, deck(ex) + high, zs],
              ],
              [
                [dx, deck(dx) + low, zs],
                [ex, deck(ex) + low, zs],
              ],
            ];
            kit.quads(row, 0xd2ccbf, 'cloth');
          }
        }
        for (const e of [-1, 0, 1]) {
          const dx = e * 6;
          kit.cyl(0.05, 0.06, 3, LACQUER, dx, deck(dx) + 1.5, s * (w / 2 - 0.12), 8, 'gloss');
          lantern(kit, dx, deck(dx) + 3, s * (w / 2 - 0.12), 0.6);
        }
      }
    });
    for (let k = 0; k < 38; k++) {
      const dx = -SPAN + ((k + 0.5) / 38) * SPAN * 2;
      floor(x + dx, z, (SPAN * 2) / 38 + 0.04, w, deck(dx) + 0.01);
      for (const s of [-1, 1])
        solid(x + dx, z + s * (w / 2 - 0.12), 0.52, 0.26, deck(dx) + 1.1, deck(dx));
    }
  });
  // Moored boats with lit cabins, lotus, and willows' lanterns along the quays.
  for (const [z, ry] of [
    [-100, 0.05],
    [-34, -0.04],
    [34, 0.03],
    [78, 0],
  ] as const)
    boat(kit, fine, x + (z % 4 ? 1.6 : -1.6), z, ry);
  const rng = seededRandom(88);
  for (let i = 0; i < 70; i++) {
    const z = z0 + 4 + rng() * (z1 - z0 - 8),
      dx = (rng() < 0.5 ? -1 : 1) * (2.4 + rng() * 1.2);
    if (CANAL.bridges.some((b) => Math.abs(b - z) < 6)) continue;
    lotus(fine, x + dx, 0.36, z, 0.25 + rng() * 0.25, rng() < 0.35, i);
  }
  for (let z = z0 + 8; z < z1; z += 12)
    for (const s of [-1, 1]) {
      if (CANAL.bridges.some((b) => Math.abs(b - z) < 6)) continue;
      lampost(site, x + s * (half + 1.1), z);
    }
}
function lampost({ kit, solid }: Site, x: number, z: number) {
  kit.in({ x, z }, () => {
    kit.box(0.42, 0.35, 0.42, GRANITE, 0, 0.17, 0, {}, 'stone');
    kit.cyl(0.06, 0.08, 3.1, LACQUER, 0, 1.7, 0, 8, 'gloss');
    kit.box(1.3, 0.09, 0.09, LACQUER, 0, 3.15, 0, {}, 'gloss');
    roof(kit, 1.7, 0.7, 3.22, 0.3, { rich: false, sweep: 0.12, roll: 0.24 });
    for (const s of [-1, 1]) lantern(kit, s * 0.48, 3.12, 0, 0.46, 0xe0281f, 0.1);
  });
  solid(x, z, 0.36, 0.36);
}
export const lanternPost = lampost;
function lotus(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  r: number,
  flower: boolean,
  seed: number,
) {
  kit.in({ x, y, z, ry: seed }, () => {
    const rows: [number, number, number][][] = [[], []];
    for (let i = 0; i <= 14; i++) {
      const a = 0.18 + (i / 14) * (Math.PI * 2 - 0.36);
      rows[0]!.push([0, 0.005, 0]);
      rows[1]!.push([Math.cos(a) * r, 0.02 + 0.02 * Math.sin(a * 5), -Math.sin(a) * r]);
    }
    kit.quads(rows, (px, _y, pz) => (Math.hypot(px, pz) < r * 0.2 ? 0x8fb35a : 0x3f7d3c), 'cloth');
    if (!flower) return;
    kit.cyl(0.012, 0.014, 0.3, 0x5a8a40, r * 0.6, 0.15, 0, 5);
    for (let ring = 0; ring < 3; ring++)
      for (let i = 0; i < 7; i++)
        kit.in({ x: r * 0.6, y: 0.3, ry: ((i + ring * 0.5) / 7) * Math.PI * 2 }, () =>
          kit.in({ rx: 0.25 + ring * 0.42 }, () =>
            kit.ball(0.034, ring ? 0xf08fb8 : 0xfbd9e6, 0, 0.085, 0.02, 'dough', 2.5),
          ),
        );
    kit.cyl(0.03, 0.018, 0.04, 0xe7c247, r * 0.6, 0.34, 0, 8);
  });
}
function boat(kit: Kit, fine: Kit, x: number, z: number, ry: number) {
  kit.in({ x, y: 0.3, z, ry }, () => {
    const at = (t: number) => ({
      w: 0.95 * (1 - Math.abs(t) ** 2.6 * 0.75),
      y: 0.12 + 0.62 * t * t,
    });
    for (const s of [-1, 1]) {
      const rows: [number, number, number][][] = [];
      for (let i = 0; i <= 16; i++) {
        const t = (i / 16) * 2 - 1,
          p = at(t);
        rows.push([
          [s * p.w * 0.62, p.y - 0.2, t * 3.4],
          [s * p.w * 0.95, p.y + 0.12, t * 3.4],
          [s * p.w, p.y + 0.36, t * 3.4],
        ]);
      }
      kit.quads(rows, TIMBER, 'cloth');
      kit.tube(
        rows.filter((_, i) => i % 2 === 0).map((r) => r[2]!),
        0.05,
        LACQUER,
        'gloss',
        20,
      );
    }
    kit.box(1.5, 0.05, 5, 0x9a6a3c, 0, 0.26, 0, {}, 'wood');
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        kit.cyl(0.05, 0.05, 1.7, LACQUER, a * 0.72, 1.1, b * 1.25, 8, 'gloss');
    roof(kit, 2.1, 3.4, 1.95, 0.6, { tile: GREENTILE, sweep: 0.25, roll: 0.24, rich: false });
    for (const s of [-1, 1]) {
      lantern(kit, 0, 1.95, s * 1.85, 0.42);
      fine.box(0.08, 0.5, 2.3, 0xe7c98a, s * 0.72, 1.62, 0, {}, 'silk');
      kit.box(0.35, 0.3, 2.1, LACQUER, s * 0.5, 0.42, 0, {}, 'gloss');
    }
  });
}

// ----- the shopping streets ----------------------------------------------------------------------------

const SHOP_NAMES = [
  ['JADE & SILK', '玉锦坊'],
  ['PORCELAIN HOUSE', '青花瓷庄'],
  ['HERB HALL', '同春堂'],
  ['FAN MAKER', '扇子铺'],
  ['LANTERN SHOP', '灯笼店'],
  ['TEA MERCHANT', '茶叶庄'],
  ['INK & BRUSH', '文房四宝'],
  ['DUMPLING INN', '饺子馆'],
  ['KITE MASTER', '风筝坊'],
  ['SILVERSMITH', '银楼'],
  ['TAILOR WEI', '裁缝铺'],
  ['TOY CORNER', '玩具店'],
] as const;
/** What a shop sells, set out from the middle of its open front: the counter and three shelves. */
function goods(kind: number, seed: number) {
  const rng = seededRandom(900 + seed);
  const counter = 0.93;
  return (kit: Kit, w: number) => {
    const shelf = (each: (x: number, y: number, z: number, i: number) => void, gap: number) => {
      for (let s = 0; s < 3; s++)
        for (let x = -w / 2 + 0.8; x < w / 2 - 0.7; x += gap)
          each(x, 1.225 + s * 0.62, -1.9, Math.floor(rng() * 1000));
    };
    const top = (each: (x: number, y: number, z: number, i: number) => void, gap: number) => {
      let i = 0;
      for (let x = -w / 2 + 0.75; x < w / 2 - 1.3; x += gap) each(x, counter, -0.65, i++);
    };
    const bright = [0xc62f2a, 0xe0a32a, 0x2f7d62, 0x2c5a96, 0xd06a9a, 0x7b4b9a, 0xefe6d2];
    switch (kind) {
      case 0: // Rolls of silk.
        shelf((x, y, z, i) => {
          for (const k of [0, 1, 2])
            kit.cyl(
              0.075,
              0.075,
              0.36,
              bright[(i + k) % 7]!,
              x + (k === 2 ? 0.08 : k * 0.16),
              y + (k === 2 ? 0.215 : 0.08),
              z,
              12,
              'cloth',
              { rx: Math.PI / 2 },
            );
        }, 0.36);
        top(
          (x, y, z, i) => kit.box(0.5, 0.09, 0.42, bright[i % 7]!, x, y + 0.045, z, {}, 'cloth'),
          0.62,
        );
        break;
      case 1: // Porcelain.
      case 5: // Tea in caddies.
        shelf((x, y, z, i) => {
          const s = 0.75 + (i % 5) * 0.09;
          if (kind === 5) {
            kit.cyl(0.1, 0.1, 0.24, bright[i % 6]!, x, y + 0.12, z, 14, 'gloss');
            kit.cyl(0.06, 0.1, 0.06, GILT, x, y + 0.27, z, 14, 'gloss');
          } else
            kit.lathe(
              [
                [0.05, 0],
                [0.08, 0.05],
                [0.125, 0.18],
                [0.1, 0.29],
                [0.045, 0.34],
                [0.06, 0.42],
              ].map(([r, h]) => [r! * s, h! * s] as const),
              (_a, b, c) =>
                Math.sin(b * 90) * Math.sin(Math.atan2(c, _a) * 5) > 0.45 ? COBALT : PORCELAIN,
              { x, y, z },
              'china',
              16,
            );
        }, 0.32);
        top((x, y, z) => {
          kit.lathe(
            [
              [0.05, 0],
              [0.09, 0.04],
              [0.1, 0.1],
              [0.05, 0.15],
              [0.015, 0.17],
            ],
            PORCELAIN,
            { x, y, z },
            'china',
            16,
          );
          kit.ring(
            0.05,
            0.01,
            COBALT,
            { x: x - 0.12, y: y + 0.09, z, rx: Math.PI / 2 },
            'china',
            6.283,
            12,
          );
          for (const s of [0, 1])
            kit.cyl(
              0.03,
              0.02,
              0.045,
              PORCELAIN,
              x + 0.17 + s * 0.09,
              y + 0.022,
              z + 0.1,
              10,
              'china',
            );
        }, 0.62);
        break;
      case 2: // Drawers of herbs.
        shelf((x, y, z) => {
          kit.box(0.3, 0.5, 0.3, 0x6b3a22, x, y + 0.26, z, {}, 'wood');
          for (const h of [0.13, 0.38]) {
            kit.box(0.26, 0.2, 0.02, 0x8a5230, x, y + h, z + 0.155, {}, 'wood');
            kit.bead(0.018, GILT, x, y + h, z + 0.175, 'gloss');
          }
        }, 0.32);
        top((x, y, z, i) => {
          kit.cyl(0.16, 0.12, 0.07, BAMBOO, x, y + 0.035, z, 14, 'wood');
          for (let k = 0; k < 16; k++)
            kit.bead(
              0.022,
              [0xa8702c, 0xc62f2a, 0x6f7d3c][i % 3]!,
              x + Math.cos(k * 2.4) * 0.03 * Math.sqrt(k),
              y + 0.08,
              z + Math.sin(k * 2.4) * 0.03 * Math.sqrt(k),
            );
        }, 0.42);
        break;
      case 4: // Lanterns.
      case 11:
      case 8:
        shelf(
          (x, y, z, i) =>
            kind === 4
              ? lantern(kit, x, y + 0.5, z, 0.3, bright[i % 6]!, 0.03)
              : kit.ball(0.1, bright[i % 6]!, x, y + 0.12, z, 'gloss', 1.2),
          0.36,
        );
        top((x, y, z, i) => {
          kit.ball(0.09, bright[i % 6]!, x, y + 0.1, z, 'gloss');
          kit.ball(0.065, 0xf2d3b0, x, y + 0.23, z, 'gloss');
          kit.cyl(0.002, 0.07, 0.09, bright[(i + 2) % 6]!, x, y + 0.3, z, 8, 'gloss');
        }, 0.36);
        break;
      case 7: // Dumplings.
        shelf((x, y, z) => kit.in({ x, y, z }, () => basket(kit, 0.15, 0.09)), 0.36);
        top((x, y, z, i) => {
          for (let k = 0; k < 2 + (i % 3); k++)
            kit.in({ x, y: y + k * 0.09, z }, () => basket(kit, 0.17, 0.09));
          const h = y + (1 + (i % 3)) * 0.09 + 0.04;
          if (i % 2) kit.in({ x, y: h + 0.05, z }, () => lid(kit, 0.17));
          else
            for (let k = 0; k < 4; k++)
              bun(kit, x + Math.cos(k * 1.57) * 0.07, h, z + Math.sin(k * 1.57) * 0.07, 0.045);
        }, 0.46);
        break;
      default: // Fans, brushes and boxes.
        shelf((x, y, z, i) => {
          if (i % 3)
            kit.box(0.24, 0.12 + (i % 4) * 0.05, 0.26, bright[i % 7]!, x, y + 0.08, z, {}, 'gloss');
          else
            kit.quads(
              Array.from({ length: 9 }, (_, k) => {
                const a = 0.25 + (k / 8) * 2.64;
                return [
                  [x + Math.cos(a) * 0.05, y + 0.03 + Math.sin(a) * 0.05, z + 0.12],
                  [x + Math.cos(a) * 0.2, y + 0.03 + Math.sin(a) * 0.2, z + 0.12 + (k % 2) * 0.015],
                ] as const;
              }),
              bright[i % 7]!,
              'cloth',
            );
        }, 0.38);
        top((x, y, z, i) => {
          kit.box(0.34, 0.05, 0.26, 0x3a1d14, x, y + 0.025, z, {}, 'gloss');
          kit.box(0.28, 0.02, 0.2, bright[i % 7]!, x, y + 0.055, z, {}, 'cloth');
        }, 0.5);
    }
  };
}
function streets(site: Site) {
  const { kit, fine, solid } = site;
  const { first, step, count, w, d } = SHOPS;
  let n = 0;
  for (const { z, ry } of ROWS)
    // North of the main street the last plot is left open: the way to the temple.
    for (let i = 0; i < (z < 0 ? count - 1 : count); i++) {
      const x = first + i * step,
        seed = n * 7 + 3;
      const kind = n % SHOP_NAMES.length;
      const [english, characters] = SHOP_NAMES[kind]!;
      kit.in({ x, z, ry }, () =>
        shophouse(
          kit,
          fine,
          w,
          d,
          seed,
          {
            key: `shop ${english}`,
            draw: board(english, '#241310', '#f0c766', '#120805', characters),
          },
          goods(kind, n),
        ),
      );
      solid(x, z, w, d + 0.3);
      n++;
    }
  // Lanterns zigzagging over the streets, archways at their ends.
  for (const z of [4, -29.8, 40.2]) {
    const wide = z === 4 ? 6.9 : 6.6;
    for (let i = 0; i < 7; i++) {
      const x = first - 4.6 + i * step;
      lanternLine(kit, [x, 6.4, z - wide], [x + step / 2, 6.4, z + wide], 0.7, 5);
      lanternLine(kit, [x + step / 2, 6.4, z + wide], [x + step, 6.4, z - wide], 0.7, 5);
    }
  }
  for (const [x, z, wide, h] of [
    [100, 4, 13, 6.4],
    [190, 4, 12.4, 6.2],
    [125, -29.8, 12, 5.6],
    [125, 40.2, 12, 5.6],
  ] as const) {
    const place = { x, z, ry: Math.PI / 2 };
    kit.in(place, () => archway(kit, fine, wide, h, x === 100 ? GLAZE : GREENTILE));
    for (const s of [-1, 1]) {
      solid(x, z + s * wide * 0.27, 1.9, 1);
      solid(x, z + s * wide * 0.5, 1.9, 1);
    }
  }
  // The temple way: lanterns over it, and a pair of lions to pass between.
  for (let z = -13; z > -48; z -= 8.4)
    lanternLine(kit, [173.8, 5.8, z], [183.2, 5.8, z - 3], 0.6, 5);
  for (const s of [-1, 1]) {
    lion(kit, TEMPLE.x + s * 6.6, -52, Math.PI, 1.3);
    solid(TEMPLE.x + s * 6.6, -52, 1.5, 1.8);
  }
  // Carts and tubs down the middle, out of the way of the crowd.
  for (const [x, z, seed] of [
    [143, 40.4, 1],
    [162, 40, 2],
    [146, -30, 3],
    [167, -29.6, 4],
  ] as const) {
    cart(kit, fine, x, z, seed);
    solid(x, z, 2.6, 1.5);
  }
}
function cart(kit: Kit, fine: Kit, x: number, z: number, seed: number) {
  const rng = seededRandom(seed);
  kit.in({ x, z }, () => {
    kit.box(2.2, 0.1, 1.1, 0x7a4a2a, 0, 0.85, 0, {}, 'wood');
    for (const s of [-1, 1]) {
      kit.box(2.2, 0.3, 0.06, LACQUER, 0, 0.95, s * 0.55, {}, 'wood');
      kit.in({ x: -0.3, y: 0.52, z: s * 0.68, rx: Math.PI / 2 }, () => {
        kit.ring(0.5, 0.045, TIMBER, {}, 'wood', Math.PI * 2, 24);
        for (let i = 0; i < 5; i++)
          kit.box(0.96, 0.05, 0.045, TIMBER, 0, 0, 0, { ry: (i / 5) * Math.PI }, 'wood');
        kit.cyl(0.09, 0.09, 0.14, GILT, 0, 0, 0, 10, 'gloss');
      });
      kit.bar([1.1, 0.85, s * 0.42], [1.8, 0.62, s * 0.42], 0.035, TIMBER, 'wood');
      for (const e of [-1, 1]) kit.cyl(0.035, 0.035, 1.5, LACQUER, e * 1, 1.6, s * 0.5, 7, 'gloss');
    }
    roof(kit, 2.7, 1.7, 2.32, 0.5, {
      tile: [GREYTILE, GREENTILE][seed % 2]!,
      rich: false,
      sweep: 0.16,
      roll: 0.24,
    });
    for (const s of [-1, 1]) lantern(kit, s * 1.15, 2.35, 0.7, 0.36);
    // Fruit in baskets: persimmons, pears, lychees.
    for (let b = 0; b < 4; b++) {
      const bx = -0.75 + b * 0.5;
      fine.cyl(0.21, 0.16, 0.14, BAMBOO, bx, 0.98, 0.1, 14, 'wood');
      const c = [0xe07a22, 0xd9c84a, 0xb8303a, 0x8fb347][(b + seed) % 4]!;
      for (let i = 0; i < 22; i++) {
        const q = Math.sqrt(i / 22) * 0.17;
        fine.bead(
          0.045,
          c,
          bx + Math.cos(i * 2.4) * q,
          1.07 + (1 - i / 22) * 0.07 + rng() * 0.01,
          0.1 + Math.sin(i * 2.4) * q,
          'gloss',
        );
      }
    }
  });
}

// ----- the great buildings -------------------------------------------------------------------------------

function pagodaSquare(site: Site) {
  const { kit, fine, solid } = site;
  const { x, z, r } = PAGODA;
  kit.in({ x, z }, () => pagoda(kit, fine, r, 7));
  solid(x, z, r * 2.2, r * 3);
  solid(x, z, r * 3, r * 2.2);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const px = x + Math.cos(a) * 19.5,
      pz = z + Math.sin(a) * 19.5;
    if (px > 186.5) lampost(site, px, pz);
    if (i % 2 === 0) plum(site, x + Math.cos(a) * 24, z + Math.sin(a) * 22, i + 2);
  }
  for (const s of [-1, 1]) {
    lion(kit, x - 9.6, z + s * 4.2, -Math.PI / 2, 1.6);
    solid(x - 9.6, z + s * 4.2, 1.9, 1.5);
  }
}
function drumTower({ kit, fine, solid }: Site) {
  const { x, z } = DRUM_TOWER;
  kit.in({ x, z }, () => {
    kit.box(17, 7, 13, BRICK, 0, 3.5, 0, {}, 'brick');
    kit.box(17.4, 1.2, 13.4, GRANITE, 0, 0.6, 0, {}, 'stone');
    kit.box(17.5, 0.4, 13.5, GRANITE, 0, 6.95, 0, {}, 'stone');
    for (let k = 0; k < 4; k++)
      kit.in({ ry: (k * Math.PI) / 2 }, () => {
        const at = k % 2 ? 8.52 : 6.52;
        kit.box(3.4, 4, 0.2, LACQUER, 0, 2.6, at, {}, 'gloss');
        kit.ring(
          1.9,
          0.22,
          GRANITE,
          { y: 4.4, z: at + 0.05, rx: Math.PI / 2 },
          'stone',
          Math.PI * 2,
          32,
        );
        for (let a = 0; a < 5; a++)
          for (let b = 0; b < 6; b++)
            fine.bead(0.08, GILT, -1.3 + b * 0.52, 1 + a * 0.6, at + 0.12, 'gloss');
      });
    kit.in({ y: 7.1 }, () => {
      hall(kit, fine, 12, 8, 4, { storeys: 2, tile: GREENTILE, walls: false, over: 1.7 });
      // The drum itself, taller than a man, on its stand.
      kit.cyl(1.35, 1.35, 1.9, LACQUER, 0, 2, 0, 28, 'gloss', { rx: Math.PI / 2 });
      for (const s of [-1, 1]) {
        kit.cyl(1.32, 1.32, 0.04, 0xe9d8b4, 0, 2, s * 0.97, 28, 'matt', { rx: Math.PI / 2 });
        for (let i = 0; i < 28; i++)
          fine.bead(
            0.05,
            GILT,
            Math.cos((i / 28) * 6.283) * 1.35,
            2 + Math.sin((i / 28) * 6.283) * 1.35,
            s * 0.86,
            'gloss',
          );
      }
      for (const s of [-1, 1]) kit.box(0.2, 1.4, 1.6, TIMBER, s * 1, 0.7, 0, {}, 'wood');
    });
  });
  solid(x, z, 17.4, 13.4);
}
function temple(site: Site) {
  const { kit, fine, solid, floor } = site;
  const { x, z, w, d, terrace: h, burner } = TEMPLE;
  const W = w + 12,
    D = d + 11;
  kit.in({ x, z }, () => {
    kit.box(W, h, D, 0xd9d3c4, 0, h / 2, 0, {}, 'stone');
    kit.box(W + 0.3, 0.16, D + 0.3, 0xe8e3d6, 0, h - 0.06, 0, {}, 'stone');
    kit.in({ y: h }, () => {
      hall(kit, fine, w, d, 5.6, { storeys: 2, tile: GLAZE, over: 2 });
      kit.marquee(
        'HALL OF LANTERNS',
        board('HALL OF LANTERNS', '#16305e', '#f3d27a', '#0a1630', '万灯殿'),
        5.6,
        1.4,
        { y: 6.9, z: d / 2 + 2.3, rx: 0.1 },
        0.3,
      );
      for (const s of [-1, 1]) {
        kit.sign(`banner ${s}`, banner(s > 0 ? '风调雨顺' : '吉祥如意', '#7c1512'), 4, 1, {
          x: s * 4.6,
          y: 2.9,
          z: d / 2 + 0.24,
          rz: Math.PI / 2,
        });
      }
    });
    // A marble rail round the terrace, open at the stairs.
    const post = (px: number, pz: number) => {
      kit.box(0.24, 1.1, 0.24, 0xe8e3d6, px, h + 0.55, pz, {}, 'stone');
      kit.lathe(
        [
          [0.1, 0],
          [0.13, 0.1],
          [0.09, 0.24],
          [0.01, 0.32],
        ],
        0xe8e3d6,
        { x: px, y: h + 1.1, z: pz },
        'stone',
        10,
      );
    };
    const rail = (x0: number, z0: number, x1: number, z1: number) => {
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.2));
      for (let i = 0; i <= n; i++) post(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n);
      kit.box(
        Math.abs(x1 - x0) + 0.1,
        0.55,
        Math.abs(z1 - z0) + 0.1,
        0xddd7c8,
        (x0 + x1) / 2,
        h + 0.34,
        (z0 + z1) / 2,
        {},
        'stone',
      );
      kit.box(
        Math.abs(x1 - x0) + 0.14,
        0.12,
        Math.abs(z1 - z0) + 0.14,
        0xe8e3d6,
        (x0 + x1) / 2,
        h + 0.85,
        (z0 + z1) / 2,
        {},
        'stone',
      );
      solid(
        x + (x0 + x1) / 2,
        z + (z0 + z1) / 2,
        Math.abs(x1 - x0) + 0.25,
        Math.abs(z1 - z0) + 0.25,
        h + 1.1,
        h,
      );
    };
    const a = W / 2 - 0.2,
      b = D / 2 - 0.2;
    rail(-a, -b, a, -b);
    rail(-a, -b, -a, b);
    rail(a, -b, a, b);
    rail(-a, b, -4, b);
    rail(4, b, a, b);
    for (let i = 0; i < 7; i++) {
      const y = (h * (7 - i - 0.0)) / 7;
      kit.box(8, y, 0.42, 0xd9d3c4, 0, y / 2, D / 2 + 0.2 + i * 0.4, {}, 'stone');
      floor(x, z + D / 2 + 0.2 + i * 0.4, 8, 0.42, y);
    }
    for (const s of [-1, 1])
      kit.box(0.4, 0.9, 3.2, 0xe8e3d6, s * 4.2, 0.6, D / 2 + 1.3, { rx: 0.32 }, 'stone');
  });
  solid(x, z, W, D, h - 0.1);
  floor(x, z, W, D, h);
  solid(x, z, w + 0.6, d + 0.6, 12, h);
  // The burner: a great bronze tripod under a roof of its own, thick with incense.
  kit.in(burner, () => {
    const bronze = 0x6d5a36;
    kit.box(3, 0.35, 3, GRANITE, 0, 0.17, 0, {}, 'stone');
    kit.lathe(
      [
        [0.5, 0.75],
        [0.95, 0.95],
        [1.12, 1.35],
        [1.05, 1.7],
        [1.2, 1.8],
        [1.2, 1.9],
        [0.98, 1.88],
        [0.9, 1.5],
      ],
      bronze,
      {},
      'gloss',
      28,
    );
    kit.cyl(0.95, 0.95, 0.05, 0xb7ada0, 0, 1.74, 0, 24);
    for (let i = 0; i < 3; i++) {
      const t = (i / 3) * 6.283;
      kit.tube(
        [
          [Math.cos(t) * 0.7, 1, Math.sin(t) * 0.7],
          [Math.cos(t) * 0.95, 0.65, Math.sin(t) * 0.95],
          [Math.cos(t) * 0.85, 0.33, Math.sin(t) * 0.85],
        ],
        0.14,
        bronze,
        'gloss',
        8,
        false,
        8,
      );
    }
    for (const s of [-1, 1])
      kit.tube(
        [
          [s * 1.05, 1.7, 0.25],
          [s * 1.3, 2.3, 0.25],
          [s * 1.3, 2.3, -0.25],
          [s * 1.05, 1.7, -0.25],
        ],
        0.07,
        bronze,
        'gloss',
        12,
        false,
        6,
      );
    const rng = seededRandom(12);
    for (let i = 0; i < 70; i++) {
      const q = Math.sqrt(rng()) * 0.8,
        t = rng() * 6.283,
        tall = 0.25 + rng() * 0.4;
      fine.bar(
        [Math.cos(t) * q, 1.75, Math.sin(t) * q],
        [Math.cos(t) * q * 1.08, 1.75 + tall, Math.sin(t) * q * 1.08],
        0.007,
        0xa8342a,
        'matt',
        3,
      );
      fine.bead(
        0.011,
        0xff7a3a,
        Math.cos(t) * q * 1.08,
        1.75 + tall,
        Math.sin(t) * q * 1.08,
        'glow',
      );
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) column(kit, a * 2.1, b * 2.1, 3.7, 0.15);
    brackets(kit, 4.2, 3.55, 2.1, 0.36);
    kit.in({ ry: Math.PI }, () => brackets(kit, 4.2, 3.55, 2.1, 0.36));
    roof(kit, 6, 6, 3.95, 1.9, { tile: GLAZE });
  });
  solid(burner.x, burner.z, 3, 3, 2);
  for (const a of [-1, 1])
    for (const b of [-1, 1]) solid(burner.x + a * 2.1, burner.z + b * 2.1, 0.45, 0.45);
  // Halls down the sides, the bell and the drum by the gate.
  for (const s of [-1, 1]) {
    const side = { x: x + s * 41, z: -92, ry: (-s * Math.PI) / 2 };
    kit.in(side, () => hall(kit, fine, 20, 7, 3.8, { tile: GREYTILE }));
    solid(side.x, side.z, 7.6, 20.6);
    const p = { x: x + s * 24, z: -68 };
    kit.in(p, () => {
      kit.box(6.4, 0.5, 6.4, GRANITE, 0, 0.25, 0, {}, 'stone');
      kit.in({ y: 0.5 }, () =>
        hall(kit, fine, 4.6, 4.6, 3.6, { storeys: 1, tile: GREENTILE, walls: false, over: 1.3 }),
      );
      if (s > 0) {
        kit.lathe(
          [
            [0.75, 1.3],
            [0.7, 1.42],
            [0.6, 2.2],
            [0.5, 2.85],
            [0.2, 3.1],
            [0.08, 3.12],
          ],
          0x7a6a3c,
          {},
          'gloss',
          28,
        );
        for (const y of [1.5, 2.1, 2.7])
          kit.ring(0.72 - (y - 1.5) * 0.15, 0.025, 0x9a8648, { y }, 'gloss', Math.PI * 2, 28);
        kit.bar([0, 3.1, 0], [0, 4.2, 0], 0.05, 0x2a2a28);
        kit.cyl(0.1, 0.1, 1.7, TIMBER, -1.5, 1.8, 0, 10, 'wood', { rz: Math.PI / 2 });
      } else {
        kit.cyl(0.85, 0.85, 1.2, LACQUER, 0, 2.1, 0, 24, 'gloss', { rx: Math.PI / 2 });
        for (const e of [-1, 1])
          kit.cyl(0.83, 0.83, 0.03, 0xe9d8b4, 0, 2.1, e * 0.61, 24, 'matt', { rx: Math.PI / 2 });
        for (const e of [-1, 1]) kit.box(0.14, 1.6, 1, TIMBER, e * 0.7, 1.3, 0, {}, 'wood');
      }
    });
    solid(p.x, p.z, 6.4, 6.4);
    lion(kit, x + s * 7.6, -57, 0, 1.9);
    solid(x + s * 7.6, -57, 1.7, 2.1);
  }
  const front = { x, z: -62 };
  kit.in(front, () => archway(kit, fine, 13, 6.6, GLAZE));
  for (const s of [-1, 1]) {
    solid(x + s * 13 * 0.27, -62, 1, 1.9);
    solid(x + s * 6.5, -62, 1, 1.9);
    // The court's own wall, tiled along the top, with moon gates painted on.
    const from = x + s * 7.2,
      to = x + s * 50;
    const wide = Math.abs(to - from),
      mid = (from + to) / 2;
    kit.box(wide, 2.7, 0.4, VERMILION, mid, 1.35, -62, {}, 'plaster');
    kit.box(wide, 0.5, 0.5, GRANITE, mid, 0.25, -62, {}, 'stone');
    kit.in({ x: mid, z: -62 }, () =>
      roof(kit, wide + 0.4, 1.1, 2.75, 0.4, {
        tile: GLAZE,
        ridge: 0.98,
        rich: false,
        sweep: 0.1,
        roll: 0.3,
      }),
    );
    solid(mid, -62, wide, 0.6);
    for (const px of [9, 20, 31, 42])
      pine(site, x + s * px, -136 + (px % 2) * 2, 0.6 + (px % 3) * 0.1);
    pine(site, x + s * 30, -72, 0.5);
    for (const lz of [-74, -94]) lampost(site, x + s * 8, lz);
  }
}
function pine({ city }: Site, x: number, z: number, scale: number) {
  const at = fairAt(x, z);
  city.plant('conifer', at.x, at.z, scale);
}
/** One open flower, 1 across from the middle to a petal's edge: five round petals, cupped. */
const BLOSSOM = (() => {
  const position: number[] = [],
    normal: number[] = [];
  // Round each petal's rim: how far out, and how far to its side.
  const rim = [
    [0.34, -0.2],
    [0.74, -0.36],
    [1, -0.13],
    [1, 0.13],
    [0.74, 0.36],
    [0.34, 0.2],
  ] as const;
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2,
      c = Math.cos(a),
      s = Math.sin(a);
    const at = ([out, side]: readonly [number, number]) =>
      [c * out - s * side, 0.42 * out * out + side * side * 0.5, s * out + c * side] as const;
    for (let k = 0; k < rim.length - 1; k++)
      for (const [x, y, z] of [[0, 0, 0] as const, at(rim[k + 1]!), at(rim[k]!)]) {
        position.push(x, y, z);
        const l = Math.hypot(x * 0.7, 1, z * 0.7);
        normal.push((-x * 0.7) / l, 1 / l, (-z * 0.7) / l);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(new Array<number>((position.length / 3) * 2).fill(0), 2),
  );
  return g;
})();
/**
 * A scholar's rock, 1 or so from the middle out: limestone worn by a lake into hollows,
 * darker the deeper they go.
 */
function scholarRock(seed: number) {
  const rng = seededRandom(seed * 977 + 5);
  const ball = mergeVertices(
    new THREE.IcosahedronGeometry(1, 20).deleteAttribute('uv').deleteAttribute('normal'),
  );
  const at = ball.attributes.position as THREE.BufferAttribute;
  const pits = Array.from({ length: 34 }, () => ({
    to: new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize(),
    wide: 0.2 + rng() * 0.26,
    deep: 0.3 + rng() * 0.38,
  }));
  const p = new THREE.Vector3(),
    depth = new Float32Array(at.count);
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).normalize();
    let sunk = 0;
    for (const pit of pits) {
      const t = p.distanceTo(pit.to) / pit.wide;
      if (t < 1) sunk = Math.max(sunk, pit.deep * (1 - t * t) ** 1.4);
    }
    depth[i] = sunk;
    const lump =
      Math.sin(p.x * 3.1 + seed) * Math.sin(p.y * 3.7 + 1) * 0.18 +
      Math.sin(p.z * 4.3 - seed) * Math.sin(p.x * 5.1) * 0.1 +
      Math.sin(p.y * 13 + p.x * 6) * 0.018;
    // Narrow at the foot, broad above and leaning, as the best of them are.
    const waist = 0.62 + 0.42 * THREE.MathUtils.smoothstep(p.y, -0.8, 0.55);
    const r = 1 + lump - sunk;
    at.setXYZ(i, p.x * r * waist + p.y * 0.14, p.y * r * 1.55, p.z * r * waist * 0.8);
  }
  ball.computeVertexNormals();
  // The kit asks for a color by where a corner is: its depth is looked up from that.
  const key = (x: number, y: number, z: number) =>
    `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
  const shade = new Map<string, number>(),
    color = new THREE.Color(),
    dark = new THREE.Color(0x3c3d3a);
  for (let i = 0; i < at.count; i++) {
    // Rain has streaked it, and moss has taken to the foot.
    const y = at.getY(i);
    color.setHex(0xa9aaa2).multiplyScalar(0.9 + 0.1 * Math.sin(at.getX(i) * 9 + at.getZ(i) * 11));
    if (y < -0.7) color.lerp(new THREE.Color(0x5d6b45), Math.min(0.6, (-0.7 - y) * 0.9));
    color.lerp(dark, Math.min(1, depth[i]! * 2.1));
    shade.set(key(at.getX(i), y, at.getZ(i)), color.getHex());
  }
  return {
    shape: ball as THREE.BufferGeometry,
    color: (x: number, y: number, z: number) => shade.get(key(x, y, z)) ?? 0x8a8b84,
  };
}
/** A plum in blossom: crooked black boughs and a cloud of pink. */
export function plum({ kit, fine, solid }: Site, x: number, z: number, seed: number) {
  const rng = seededRandom(seed * 131 + 7);
  const petals = [0xf6b7cb, 0xef8fb0, 0xfbdce6];
  kit.in({ x, z, ry: seed }, () => {
    const bark = 0x3a2a24;
    kit.tube(
      [
        [0, 0, 0],
        [0.1, 0.7, 0.05],
        [-0.08, 1.4, 0.1],
        [0.05, 2.1, 0],
      ],
      0.13,
      bark,
      'wood',
      10,
      false,
      7,
    );
    for (let b = 0; b < 8; b++) {
      const a = b * 2.4,
        y0 = 1.3 + (b % 4) * 0.25,
        long = 1.2 + rng() * 0.8;
      const end: [number, number, number] = [
        Math.cos(a) * long,
        y0 + 0.9 + rng() * 1.1,
        Math.sin(a) * long,
      ];
      const mid: [number, number, number] = [end[0] * 0.5, y0 + 0.65, end[2] * 0.55];
      // Thinner past the middle, and thinner again to a tip.
      kit.tube(
        [[0, y0, 0], [mid[0] * 0.5, y0 + 0.36, mid[2] * 0.5], mid],
        0.05,
        bark,
        'wood',
        7,
        false,
        5,
      );
      kit.tube([mid, end], 0.032, bark, 'wood', 7, false, 3);
      const tip: [number, number, number] = [end[0] * 1.12, end[1] + 0.22, end[2] * 1.12];
      kit.bar(end, tip, 0.016, bark, 'wood', 5);
      // Twigs off the branch, set with open flowers and buds all the way along.
      for (let k = 0; k < 6; k++) {
        const t = 0.3 + (k / 5) * 0.7,
          turn = a + (k % 2 ? 1 : -1) * (0.5 + rng() * 0.9),
          reach = 0.45 + rng() * 0.4;
        const from: [number, number, number] =
          t < 0.5
            ? [mid[0] * t * 2, y0 + (mid[1] - y0) * t * 2, mid[2] * t * 2]
            : [
                mid[0] + (end[0] - mid[0]) * (t * 2 - 1),
                mid[1] + (end[1] - mid[1]) * (t * 2 - 1),
                mid[2] + (end[2] - mid[2]) * (t * 2 - 1),
              ];
        const to: [number, number, number] = [
          from[0] + Math.cos(turn) * reach,
          from[1] + 0.25 + rng() * 0.4,
          from[2] + Math.sin(turn) * reach,
        ];
        kit.bar(from, to, 0.012, bark, 'wood', 3);
        for (let i = 0; i < 17; i++) {
          const u = (i + 0.6) / 17,
            r = 0.034 + rng() * 0.03;
          kit.add(
            BLOSSOM,
            petals[(i + k) % 3]!,
            {
              x: from[0] + (to[0] - from[0]) * u + (rng() - 0.5) * 0.14,
              y: from[1] + (to[1] - from[1]) * u + (rng() - 0.3) * 0.12,
              z: from[2] + (to[2] - from[2]) * u + (rng() - 0.5) * 0.14,
              rx: (rng() - 0.5) * 2.4,
              rz: (rng() - 0.5) * 2.4,
              ry: rng() * 6,
              sx: r,
              sy: r,
              sz: r,
            },
            'cloth',
          );
        }
      }
    }
    for (let i = 0; i < 40; i++)
      fine.bead(0.022, petals[i % 3]!, (rng() - 0.5) * 4, 0.075, (rng() - 0.5) * 4, 'cloth', 0.15);
    kit.ring(0.75, 0.1, GRANITE, { y: 0.1 }, 'stone', Math.PI * 2, 16);
  });
  solid(x, z, 0.5, 0.5);
}

// ----- the garden ----------------------------------------------------------------------------------------------

function garden(site: Site) {
  const { kit, fine, solid, floor, water, lawn } = site;
  const { x0, x1, z0, z1, x, island } = POND;
  lawn(-45, -117, 94, 54);
  water((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.3);
  const edge = (cx: number, cz: number, w: number, d: number) => {
    kit.box(w, 0.5, d, GRANITE, cx, 0.25, cz, {}, 'stone');
    kit.box(w + 0.12, 0.1, d + 0.12, 0xd3cdbf, cx, 0.52, cz, {}, 'stone');
  };
  edge((x0 + x1) / 2, z0, x1 - x0 + 0.5, 0.5);
  edge(x0, (z0 + z1) / 2, 0.5, z1 - z0);
  edge(x1, (z0 + z1) / 2, 0.5, z1 - z0);
  edge((x0 + x - 1.5) / 2, z1, x - 1.5 - x0, 0.5);
  edge((x1 + x + 1.5) / 2, z1, x1 - x - 1.5, 0.5);
  const r = 5;
  const wet = (a: number, b: number, c: number, d: number) =>
    solid((a + b) / 2, (c + d) / 2, b - a, d - c, 0.6);
  wet(x0 - 0.3, x - r, z0 - 0.3, z1 + 0.3);
  wet(x + r, x1 + 0.3, z0 - 0.3, z1 + 0.3);
  wet(x - r, x + r, z0 - 0.3, island - r);
  wet(x - r, x - 1.5, island + r, z1 + 0.3);
  wet(x + 1.5, x + r, island + r, z1 + 0.3);
  // The walk out to the pavilion on its island.
  kit.box(r * 2, 0.62, r * 2, GRANITE, x, 0.31, island, {}, 'stone');
  floor(x, island, r * 2, r * 2, 0.62);
  const from = island + r,
    long = z1 - from + 1.2;
  kit.box(3, 0.16, long, 0x8a5a36, x, 0.54, from + long / 2 - 0.1, {}, 'wood');
  floor(x, from + long / 2 - 0.1, 3, long, 0.62);
  floor(x, z1 + 1.5, 3, 0.8, 0.31);
  kit.box(3, 0.3, 0.8, GRANITE, x, 0.15, z1 + 1.5, {}, 'stone');
  for (const s of [-1, 1]) {
    for (let i = 0; i <= 6; i++)
      kit.cyl(
        0.06,
        0.06,
        1.1,
        LACQUER,
        x + s * 1.42,
        1.1,
        from + 0.2 + (i / 6) * (long - 1),
        8,
        'gloss',
      );
    kit.box(0.08, 0.08, long - 1, LACQUER, x + s * 1.42, 1.55, from + long / 2 - 0.3, {}, 'gloss');
    kit.box(0.06, 0.06, long - 1, LACQUER, x + s * 1.42, 1.1, from + long / 2 - 0.3, {}, 'gloss');
    solid(x + s * 1.45, from + long / 2 - 0.3, 0.14, long - 1, 1.6, 0.4);
  }
  const pavilion = { x, y: 0.62, z: island };
  kit.in(pavilion, () => {
    hall(kit, fine, 6.4, 6.4, 3.6, { storeys: 2, tile: GREENTILE, walls: false, over: 1.4 });
    kit.cyl(0.8, 0.8, 0.1, GRANITE, 0, 0.75, 0, 20, 'stone');
    kit.cyl(0.25, 0.4, 0.72, GRANITE, 0, 0.36, 0, 12, 'stone');
  });
  for (const a of [-1, 1]) for (const b of [-1, 1]) solid(x + a * 3.2, island + b * 3.2, 0.5, 0.5);
  solid(x, island, 1.5, 1.5, 1.5);
  const rng = seededRandom(41);
  for (let i = 0; i < 90; i++) {
    const lx = x0 + 1 + rng() * (x1 - x0 - 2),
      lz = z0 + 1 + rng() * (z1 - z0 - 2);
    if (Math.abs(lx - x) < r + 1 && lz > island - r - 1) continue;
    lotus(fine, lx, 0.32, lz, 0.3 + rng() * 0.3, rng() < 0.4, i);
  }
  // Scholar's rocks: water-worn stone, full of holes.
  for (const [rx, rz, s] of [
    [-82, -110, 1.3],
    [-79, -127, 1],
    [-10, -112, 1.15],
    [-13, -130, 0.9],
  ] as const) {
    kit.in({ x: rx, z: rz, ry: rx }, () => {
      const rock = scholarRock(rx + rz);
      kit.add(rock.shape, rock.color, { y: 0.3 + 1.42 * s, sx: s, sy: s, sz: s }, 'plaster');
      kit.box(2.4 * s, 0.3, 2 * s, GRANITE, 0, 0.15, 0, {}, 'stone');
    });
    solid(rx, rz, 2.3 * s, 2 * s);
  }
  // Bamboo in clumps, plums in blossom, and lamps along the walk.
  for (const [bx, bz] of [
    [-88, -98],
    [-88, -140],
    [-4, -141],
    [-60, -141],
    [-30, -141],
  ] as const) {
    kit.in({ x: bx, z: bz }, () => {
      for (let i = 0; i < 17; i++) {
        const a = i * 2.4,
          q = 0.36 * Math.sqrt(i),
          tall = 4 + rng() * 2.6;
        const px = Math.cos(a) * q,
          pz = Math.sin(a) * q * 0.7,
          lean = 0.5 * rng();
        const top: [number, number, number] = [px * (1 + lean), tall, pz * (1 + lean)];
        kit.tube(
          [[px, 0, pz], [px * 1.05, tall * 0.6, pz * 1.05], top],
          0.045,
          i % 3 ? 0x6f9a3e : 0x8aa84a,
          'gloss',
          6,
          false,
          6,
        );
        for (let k = 0; k < 12; k++) {
          const h = tall * (0.45 + 0.55 * rng()),
            b = rng() * 6.283,
            t = h / tall;
          const lx = px * (1 + lean * t),
            lz = pz * (1 + lean * t);
          const l = 0.45 + rng() * 0.4;
          kit.quads(
            [
              [
                [lx, h, lz],
                [lx + 0.02, h, lz],
              ],
              [
                [lx + Math.cos(b) * l * 0.5 - 0.05, h - 0.02, lz + Math.sin(b) * l * 0.5],
                [lx + Math.cos(b) * l * 0.5 + 0.05, h, lz + Math.sin(b) * l * 0.5 + 0.05],
              ],
              [
                [lx + Math.cos(b) * l, h - 0.25, lz + Math.sin(b) * l],
                [lx + Math.cos(b) * l, h - 0.25, lz + Math.sin(b) * l],
              ],
            ],
            k % 2 ? 0x5f8f38 : 0x7ba548,
            'cloth',
          );
        }
      }
    });
    solid(bx, bz, 2.6, 1.8);
  }
  for (const [px, pz, s] of [
    [-77, -99.5, 1],
    [-60, -98.8, 2],
    [-31, -98.8, 3],
    [-8, -99.5, 4],
    [-86, -119, 5],
    [-6, -122, 6],
  ] as const)
    plum(site, px, pz, s);
  for (const px of [-52, -38, -68, -22]) lampost(site, px, -100.2);
}
