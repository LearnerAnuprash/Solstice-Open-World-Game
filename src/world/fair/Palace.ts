import * as THREE from 'three';
import type { Kit } from './Kit.js';

/**
 * How Lantern City is built: tiled roofs with swept-up corners, bracketed eaves, lattice,
 * brick walls with battlements, gate towers, archways, pagodas and shop houses. Everything
 * is put up in a frame of its own, facing +z, its middle at the origin.
 */
export const LACQUER = 0xa8231f,
  VERMILION = 0xc8372a,
  GILT = 0xd9a637,
  JADE = 0x2f7d62,
  GLAZE = 0xd99a2b,
  GREENTILE = 0x2f6b4a,
  GREYTILE = 0x5a6064,
  BLUETILE = 0x2c5a86,
  BRICK = 0x8d8f8c,
  GRANITE = 0xb9b4a8,
  LIME = 0xe9e1cf,
  TIMBER = 0x5c3520,
  AZURE = 0x24598f;
const TAU = Math.PI * 2;

export interface RoofStyle {
  tile?: number;
  /** How far the corners sweep up, m. */
  sweep?: number;
  /** Length of the ridge as a part of the width; 0 comes to a point. */
  ridge?: number;
  /** Beasts, ridge ends and rafters: for roofs seen from near. */
  rich?: boolean;
  /** Distance between the rolls of tile, m. */
  roll?: number;
}
type P3 = [number, number, number];

/**
 * A hipped roof over `w` by `d` (to the eaves), its eaves at `y`, `rise` high: concave, tiled
 * in rolls that run down to round ends, with ridges along every edge.
 */
export function roof(
  kit: Kit,
  w: number,
  d: number,
  y: number,
  rise: number,
  {
    tile = GREYTILE,
    sweep = Math.min(w, d) * 0.075,
    ridge,
    rich = true,
    roll = 0.36,
  }: RoofStyle = {},
) {
  const long = w >= d;
  const crest = (ridge ?? (long ? Math.max(0, 1 - (d / w) * 0.72) : 0)) * w * 0.5;
  /** A point of the slope on one side: `s` along the eave, `t` up from eave to ridge. */
  const slope = (half: number, deep: number, top: number, s: number, t: number, lift = 0): P3 => {
    const wide = half * (1 - t) + top * t;
    const u = Math.min(1, Math.abs(s) / Math.max(0.001, wide));
    return [
      s,
      y + rise * (0.36 * t + 0.64 * t ** 2.1) + sweep * u ** 5 * (1 - t) ** 2.2 + lift,
      deep * (1 - t),
    ];
  };
  const dark = (c: number, k: number) =>
    (Math.round(((c >> 16) & 255) * k) << 16) |
    (Math.round(((c >> 8) & 255) * k) << 8) |
    Math.round((c & 255) * k);
  const under = dark(tile, 0.55);
  for (let side = 0; side < 4; side++) {
    const across = side % 2 === 0;
    const half = across ? w / 2 : d / 2,
      deep = across ? d / 2 : w / 2 - crest,
      top = across ? crest : 0;
    kit.in({ ry: (side * Math.PI) / 2 }, () =>
      kit.in({ z: across ? 0 : crest }, () => {
        const cols = Math.max(6, Math.min(16, Math.round(half * 1.4))),
          rows = 5;
        const uv: number[] = [];
        const at: P3[][] = [];
        for (let r = 0; r <= rows; r++) {
          const t = r / rows,
            wide = half * (1 - t) + top * t;
          at.push(
            Array.from({ length: cols + 1 }, (_, c) => {
              // More corners toward the ends, where it sweeps up.
              const k = (c / cols) * 2 - 1;
              const s = Math.sign(k) * (1 - (1 - Math.abs(k)) ** 1.5) * wide;
              const p = slope(half, deep, top, s, t);
              uv.push(p[0], t * Math.hypot(deep, rise));
              return p;
            }),
          );
        }
        kit.quads(
          [...at].reverse(),
          under,
          'tile',
          undefined,
          [...uvRows(uv, cols + 1)].reverse().flat(),
        );
        // Rolls of round tile up the slope, each with its disc at the eave.
        const n = Math.max(2, Math.floor((half * 2) / roll));
        const step = (half * 2) / n;
        for (let i = 0; i < n; i++) {
          const s = -half + (i + 0.5) * step;
          const up = Math.min(1, (half - Math.abs(s)) / Math.max(0.01, half - top));
          const lines = Math.max(1, Math.round(up * 4));
          const strip: P3[][] = [],
            laid: number[] = [];
          for (let r = lines; r >= 0; r--) {
            const t = (r / lines) * up;
            const p = slope(half, deep, top, s, t);
            const g = step * 0.27;
            strip.push([
              [p[0] - g, p[1] + 0.005, p[2]],
              [p[0], p[1] + g * 1.25, p[2] + g * 0.3],
              [p[0] + g, p[1] + 0.005, p[2]],
            ]);
            const l = t * Math.hypot(deep, rise);
            laid.push(s - g, l, s, l, s + g, l);
          }
          kit.quads(strip, tile, 'tile', undefined, laid);
          if (rich) {
            const p = slope(half, deep, top, s, 0);
            kit.cyl(
              step * 0.28,
              step * 0.28,
              0.05,
              tile,
              p[0],
              p[1] + step * 0.1,
              p[2] + 0.02,
              7,
              'gloss',
              { rx: Math.PI / 2 },
            );
          }
        }
        // The board behind the tiles' ends and the painted soffit, with its rafters.
        const edge: P3[][] = [],
          soffit: P3[][] = [];
        for (let c = 0; c <= cols; c++) {
          const p = at[0]![c]!;
          edge.push([
            [p[0], p[1] - 0.16, p[2] - 0.03],
            [p[0], p[1] + 0.01, p[2] - 0.01],
          ]);
          const k = Math.min(1, (deep * 0.36) / deep);
          const inner = slope(half, deep, top, p[0] * (1 - k * 0.6), k);
          soffit.push([
            [p[0], p[1] - 0.13, p[2] - 0.04],
            [inner[0], y - 0.08, inner[2]],
          ]);
        }
        kit.quads(edge, JADE, 'cloth');
        kit.quads(soffit, LACQUER, 'cloth');
        if (rich)
          for (let i = 0; i < n; i += 2) {
            const s = -half + (i + 0.5) * step;
            const p = slope(half, deep, top, s, 0);
            kit.bar(
              [p[0], p[1] - 0.17, p[2] - 0.05],
              [s * 0.86, y - 0.1, deep * 0.72],
              0.04,
              i % 4 ? JADE : AZURE,
              'matt',
              4,
            );
          }
      }),
    );
  }
  // The hips, from the corners up to the ridge, and beasts filing up them.
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const hip = (t: number): P3 => {
        const p = slope(w / 2, d / 2, crest, (w / 2) * (1 - t) + crest * t, t, 0.09);
        return [a * p[0], p[1], b * p[2]];
      };
      const points = Array.from({ length: 7 }, (_, i) => hip(i / 6));
      const tip = hip(0);
      points.unshift([tip[0] + a * sweep * 0.35, tip[1] + sweep * 0.42, tip[2] + b * sweep * 0.35]);
      kit.tube(points, Math.max(0.05, Math.min(0.15, d * 0.014)), tile, 'gloss', 12, false, 6);
      if (rich)
        for (let i = 0; i < 4; i++) {
          const p = hip(0.08 + i * 0.07);
          kit.ball(0.07, GILT, p[0], p[1] + 0.13, p[2], 'gloss', 1.5);
          kit.bead(0.045, GILT, p[0] + a * 0.05, p[1] + 0.27, p[2] + b * 0.05, 'gloss');
        }
    }
  const peak = y + rise;
  if (crest > 0.2) {
    const thick = Math.min(1, 0.25 + Math.min(w, d) * 0.09);
    kit.box(
      crest * 2 + 0.3,
      0.34 * thick,
      0.2 * thick,
      tile,
      0,
      peak + 0.13 * thick,
      0,
      {},
      'gloss',
    );
    kit.box(
      crest * 2 + 0.36,
      0.07 * thick,
      0.3 * thick,
      GILT,
      0,
      peak + 0.32 * thick,
      0,
      {},
      'gloss',
    );
    // A dragon biting each end of the ridge.
    const small = Math.min(1, 0.22 + Math.min(w, d) * 0.085);
    for (const s of [-1, 1]) {
      kit.in({ x: s * crest, y: peak + 0.1, sx: small, sy: small, sz: small }, () => {
        kit.tube(
          [
            [s * -0.1, 0, 0],
            [s * 0.24, 0.25, 0],
            [s * 0.2, 0.68, 0],
            [s * -0.08, 0.8, 0],
            [s * -0.12, 0.6, 0],
          ],
          0.13,
          GILT,
          'gloss',
          12,
          false,
          6,
        );
      });
    }
  } else {
    kit.lathe(
      [
        [0.3, 0],
        [0.34, 0.12],
        [0.16, 0.26],
        [0.26, 0.46],
        [0.26, 0.6],
        [0.08, 0.84],
        [0.01, 1.2],
      ].map(([r, h]) => [r! * Math.min(1, rise * 0.5), h! * Math.min(1, rise * 0.5)] as const),
      GILT,
      { y: peak - 0.05 },
      'gloss',
      12,
    );
  }
}
function* uvRows(uv: number[], across: number) {
  for (let i = 0; i < uv.length; i += across * 2) yield uv.slice(i, i + across * 2);
}

/** A row of bracket sets under the eaves, along x, holding up a painted beam. */
export function brackets(kit: Kit, w: number, y: number, z: number, size = 0.5) {
  kit.box(w, size * 0.5, size * 0.36, AZURE, 0, y - size * 0.3, z, {}, 'gloss');
  kit.box(w, size * 0.08, size * 0.4, GILT, 0, y - size * 0.03, z, {}, 'gloss');
  kit.box(w, size * 0.08, size * 0.4, GILT, 0, y - size * 0.56, z, {}, 'gloss');
  const n = Math.max(2, Math.round(w / (size * 2)));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) / n) * w;
    kit.box(
      size * 0.7,
      size * 0.2,
      size * 0.05,
      i % 2 ? JADE : VERMILION,
      x,
      y - size * 0.3,
      z + size * 0.19,
      {},
      'gloss',
    );
    kit.box(size * 0.3, size * 0.18, size * 0.32, JADE, x, y + size * 0.1, z);
    kit.box(size * 0.95, size * 0.15, size * 0.18, AZURE, x, y + size * 0.27, z);
    kit.box(size * 0.18, size * 0.15, size * 0.95, AZURE, x, y + size * 0.27, z + size * 0.2);
    for (const s of [-1, 0, 1])
      kit.box(size * 0.2, size * 0.13, size * 0.22, JADE, x + s * size * 0.4, y + size * 0.42, z);
    kit.box(size * 1.25, size * 0.13, size * 0.18, JADE, x, y + size * 0.55, z + size * 0.42);
  }
}
/** A lacquered column on its stone drum. */
export function column(kit: Kit, x: number, z: number, h: number, r = 0.2, y = 0, color = LACQUER) {
  kit.cyl(r * 1.35, r * 1.6, 0.22, GRANITE, x, y + 0.11, z, 12, 'stone');
  kit.cyl(r * 0.94, r, h - 0.2, color, x, y + 0.2 + (h - 0.2) / 2, z, 14, 'gloss');
  kit.cyl(r * 1.02, r * 1.02, 0.09, GILT, x, y + h - 0.45, z, 14, 'gloss');
}
/** A lattice screen: a frame, a grid of thin bars and paper behind it that lights up. */
export function lattice(
  kit: Kit,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  {
    color = LACQUER,
    solid = 0.28,
    fine = kit,
  }: { color?: number; solid?: number; fine?: Kit } = {},
) {
  const f = 0.07;
  for (const s of [-1, 1])
    kit.box(f, h, 0.09, color, x + s * (w / 2 - f / 2), y + h / 2, z, {}, 'gloss');
  for (const t of [f / 2, h * solid, h - f / 2])
    kit.box(w, f, 0.09, color, x, y + t, z, {}, 'gloss');
  kit.box(w - f, h * solid, 0.04, color, x, y + (h * solid) / 2, z - 0.01, {}, 'gloss');
  fine.box(w * 0.55, h * solid * 0.45, 0.03, GILT, x, y + (h * solid) / 2, z + 0.02, {}, 'gloss');
  const from = h * solid,
    tall = h - from;
  kit.box(w - f, tall, 0.012, 0xc9a566, x, y + from + tall / 2, z, {}, 'silk');
  // The bold bars show from across the street, the fine ones between them only close by.
  const up = y + from + tall / 2;
  for (const s of [-1, 1]) {
    kit.box(0.035, tall, 0.045, color, x + s * w * 0.27, up, z);
    kit.box(w - f, 0.035, 0.045, color, x, up + s * tall * 0.27, z);
  }
  kit.box(w * 0.36, 0.035, 0.045, color, x, up + tall * 0.12, z);
  kit.box(w * 0.36, 0.035, 0.045, color, x, up - tall * 0.12, z);
  const nx = Math.max(2, Math.round(w / 0.2)),
    ny = Math.max(2, Math.round(tall / 0.2));
  for (let i = 1; i < nx; i++)
    fine.box(0.018, tall, 0.025, color, x - w / 2 + (i / nx) * w, y + from + tall / 2, z);
  for (let i = 1; i < ny; i++) fine.box(w, 0.018, 0.025, color, x, y + from + (i / ny) * tall, z);
}
/** A lantern 1 from the middle out, its silk bowed in a little between twelve ribs. */
const GREAT_LANTERN = (() => {
  const RIBS = 12,
    around = RIBS * 4,
    rows = 12;
  const g = new THREE.CylinderGeometry(1, 1, 1, around, rows, true);
  const at = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const a = Math.atan2(at.getZ(i), at.getX(i)),
      up = at.getY(i) * 2;
    const h = Math.sin(up * 0.96) / Math.sin(0.96);
    const r = 0.42 + 0.58 * Math.sqrt(Math.max(0, 1 - Math.abs(h) ** 2.3));
    const bow = 1 - 0.045 * Math.abs(Math.sin((a * RIBS) / 2)) * (1 - h * h * 0.6);
    at.setXYZ(i, Math.cos(a) * r * bow, h * 0.82, Math.sin(a) * r * bow);
  }
  g.computeVertexNormals();
  return g;
})();
/** A silk lantern hanging from (x, y, z), `s` across, lit after dark. */
export function lantern(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  s = 0.5,
  color = 0xe0281f,
  drop = 0.18,
) {
  const r = s / 2,
    mid = y - drop - r * 0.95;
  kit.bar([x, y, z], [x, y - drop, z], 0.008, 0x2a1a12, 'matt', 3);
  // The great ones are seen from close under them: silk drawn in between a dozen ribs.
  if (s > 0.55) kit.add(GREAT_LANTERN, color, { x, y: mid, z, sx: r, sy: r, sz: r }, 'silk');
  else
    kit.lathe(
      [
        [r * 0.42, -r * 0.82],
        [r * 0.72, -r * 0.66],
        [r * 0.93, -r * 0.36],
        [r, 0],
        [r * 0.93, r * 0.36],
        [r * 0.72, r * 0.66],
        [r * 0.42, r * 0.82],
      ],
      color,
      { x, y: mid, z },
      'silk',
      16,
    );
  for (const e of [-1, 1])
    kit.cyl(r * 0.45, r * 0.45, r * 0.16, GILT, x, mid + e * r * 0.86, z, 8, 'gloss');
  kit.cyl(r * 0.14, r * 0.2, r * 0.95, GILT, x, mid - r * 1.45, z, 5, 'cloth');
  kit.bulb(x, mid, z, color === 0xe0281f ? 0xff6a3a : 0xffc070, 0, s * 0.9);
}
/** Lanterns on a line between two points. */
export function lanternLine(kit: Kit, a: P3, b: P3, sag: number, n: number, s = 0.42) {
  const on = (t: number): P3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
    a[2] + (b[2] - a[2]) * t,
  ];
  for (let i = 0; i < 6; i++) kit.bar(on(i / 6), on((i + 1) / 6), 0.012, 0x20242a, 'matt', 3);
  for (let i = 0; i < n; i++) {
    const p = on((i + 0.5) / n);
    lantern(kit, p[0], p[1], p[2], s, i % 3 === 1 ? 0xf0a52a : 0xe0281f, 0.08);
  }
}
/** A stone lion on a plinth, facing +z; `s` its height in meters without it. */
export function lion(kit: Kit, x: number, z: number, ry: number, s = 1.5) {
  const c = 0xc9c3b5;
  kit.in({ x, z, ry }, () => {
    kit.box(s * 0.8, 0.5, s * 1.1, GRANITE, 0, 0.25, 0, {}, 'stone');
    kit.box(s * 0.9, 0.12, s * 1.2, c, 0, 0.54, 0, {}, 'stone');
    kit.in({ y: 0.6, sx: s, sy: s, sz: s }, () => {
      kit.in({ y: 0.32, z: -0.1, rx: -0.55 }, () => kit.ball(0.27, c, 0, 0, 0, 'plaster', 1.35));
      kit.ball(0.24, c, 0, 0.17, -0.22, 'plaster');
      kit.ball(0.23, c, 0, 0.5, 0.14, 'plaster', 1.1);
      kit.ball(0.225, c, 0, 0.78, 0.19, 'plaster');
      kit.box(0.24, 0.13, 0.17, c, 0, 0.75, 0.39, {}, 'plaster');
      kit.box(0.2, 0.06, 0.13, 0x5a1d16, 0, 0.675, 0.39);
      kit.box(0.23, 0.06, 0.15, c, 0, 0.63, 0.37, {}, 'plaster');
      kit.bead(0.05, c, 0, 0.83, 0.47, 'plaster');
      for (const e of [-1, 1]) {
        kit.bead(0.042, 0x2a2a28, e * 0.1, 0.86, 0.375, 'gloss');
        kit.box(0.12, 0.035, 0.06, c, e * 0.1, 0.915, 0.37, { rz: e * 0.25 }, 'plaster');
        kit.cyl(0.02, 0.07, 0.12, c, e * 0.19, 0.93, 0.16, 6, 'plaster', { rz: -e * 0.5 });
        kit.tube(
          [
            [e * 0.15, 0.5, 0.16],
            [e * 0.17, 0.28, 0.27],
            [e * 0.16, 0.05, 0.3],
          ],
          0.075,
          c,
          'plaster',
          8,
          false,
          7,
        );
        kit.ball(0.09, c, e * 0.16, 0.05, 0.36, 'plaster', 0.7);
        kit.ball(0.15, c, e * 0.2, 0.14, -0.1, 'plaster', 1.1);
        kit.ball(0.085, c, e * 0.24, 0.05, 0.05, 'plaster', 0.7);
      }
      // The mane: rows of tight curls.
      for (let row = 0; row < 5; row++)
        for (let i = 0; i < 11; i++) {
          const a = Math.PI * (0.04 + (i / 10) * 0.92) + Math.PI / 2 - Math.PI * 0.5,
            t = row / 4;
          kit.bead(
            0.055,
            c,
            Math.cos(a) * (0.23 + 0.03 * Math.sin(t * 3)),
            0.98 - t * 0.55 - Math.abs(Math.cos(a)) * 0.05,
            0.17 - Math.sin(a) * (0.12 + t * 0.14),
            'plaster',
          );
        }
      kit.ball(0.14, GILT, 0.16, 0.08, 0.42, 'gloss');
      kit.tube(
        [
          [0, 0.2, -0.42],
          [0, 0.42, -0.5],
          [0, 0.6, -0.4],
        ],
        0.07,
        c,
        'plaster',
        8,
        false,
        6,
      );
    });
  });
}

/**
 * A length of city wall along x, `length` long, its foot at the origin, its outside toward
 * −z: battered brick on a stone footing, a paved walk on top and battlements.
 */
export const WALL = { height: 9, thick: 5, batter: 0.55, parapet: 1.35 };
export function wall(kit: Kit, length: number, height = WALL.height) {
  const { thick: d, batter: b } = WALL;
  const L = length / 2;
  const parts = Math.max(1, Math.round(length / 24));
  for (let i = 0; i < parts; i++) {
    const x0 = -L + (i / parts) * length,
      x1 = -L + ((i + 1) / parts) * length;
    for (const s of [-1, 1]) {
      const z0 = s * (d / 2),
        z1 = s * (d / 2 - b);
      const face = (
        y0: number,
        y1: number,
        color: number,
        finish: 'brick' | 'stone',
        out: number,
      ) => {
        const za = z0 + (z1 - z0) * (y0 / height) + s * out,
          zb = z0 + (z1 - z0) * (y1 / height) + s * out;
        const row: P3[][] = [
          [
            [x0, y1, zb],
            [x1, y1, zb],
          ],
          [
            [x0, y0, za],
            [x1, y0, za],
          ],
        ];
        kit.quads(s > 0 ? row : row.reverse(), color, finish);
      };
      face(1.1, height, BRICK, 'brick', 0);
      face(0, 1.1, GRANITE, 'stone', 0.1);
      kit.box(x1 - x0, 0.1, 0.2, GRANITE, (x0 + x1) / 2, 1.13, s * (d / 2 - 0.02), {}, 'stone');
      kit.box(
        x1 - x0,
        0.22,
        0.24,
        GRANITE,
        (x0 + x1) / 2,
        height - 0.55,
        s * (d / 2 - b + 0.06),
        {},
        'stone',
      );
    }
    kit.box(x1 - x0, 0.14, d - b * 2, 0xa09a8c, (x0 + x1) / 2, height - 0.07, 0, {}, 'stone');
    kit.box(
      x1 - x0,
      0.6,
      0.45,
      BRICK,
      (x0 + x1) / 2,
      height + 0.3,
      -(d / 2 - b - 0.22),
      {},
      'brick',
    );
    kit.box(
      x1 - x0,
      0.75,
      0.32,
      BRICK,
      (x0 + x1) / 2,
      height + 0.37,
      d / 2 - b - 0.16,
      {},
      'brick',
    );
    kit.box(
      x1 - x0,
      0.1,
      0.42,
      GRANITE,
      (x0 + x1) / 2,
      height + 0.78,
      d / 2 - b - 0.16,
      {},
      'stone',
    );
  }
  const teeth = Math.round(length / 2.4);
  for (let i = 0; i < teeth; i++) {
    const x = -L + ((i + 0.5) / teeth) * length;
    kit.box(1.5, 0.85, 0.45, BRICK, x, height + 1.02, -(d / 2 - b - 0.22), {}, 'brick');
    kit.box(1.62, 0.1, 0.57, GRANITE, x, height + 1.48, -(d / 2 - b - 0.22), {}, 'stone');
    kit.box(0.26, 0.3, 0.02, 0x262523, x, height + 0.98, -(d / 2 - b + 0.012));
  }
}
/** An open hall of columns under one or more roofs: what stands on a gate, or in a garden. */
export function hall(
  kit: Kit,
  fine: Kit,
  w: number,
  d: number,
  h: number,
  {
    storeys = 1,
    tile = GREYTILE,
    walls = true,
    color = LACQUER,
    over = 1.5,
  }: { storeys?: number; tile?: number; walls?: boolean; color?: number; over?: number } = {},
) {
  let y = 0;
  for (let s = 0; s < storeys; s++) {
    const k = 1 - s * 0.16,
      W = w * k,
      D = d * k,
      H = h * (s ? 0.72 : 1);
    const nx = Math.max(2, Math.round(W / 3)),
      nz = Math.max(1, Math.round(D / 3));
    for (let i = 0; i <= nx; i++)
      for (const e of [-1, 1]) column(kit, -W / 2 + (i / nx) * W, (e * D) / 2, H, 0.17, y, color);
    for (let i = 1; i < nz; i++)
      for (const e of [-1, 1]) column(kit, (e * W) / 2, -D / 2 + (i / nz) * D, H, 0.17, y, color);
    if (walls) {
      for (const e of [-1, 1])
        kit.in({ y, ry: e > 0 ? 0 : Math.PI }, () => {
          for (let i = 0; i < nx; i++)
            lattice(kit, W / nx - 0.36, H - 0.75, -W / 2 + ((i + 0.5) / nx) * W, 0.1, D / 2, {
              color,
              fine,
            });
        });
      for (const e of [-1, 1])
        kit.in({ y, ry: (e * Math.PI) / 2 }, () => {
          for (let i = 0; i < nz; i++)
            lattice(kit, D / nz - 0.36, H - 0.75, -D / 2 + ((i + 0.5) / nz) * D, 0.1, W / 2, {
              color,
              fine,
            });
        });
    }
    for (const e of [0, 1, 2, 3])
      kit.in({ ry: (e * Math.PI) / 2 }, () =>
        brackets(e % 2 ? fine : kit, e % 2 ? D : W, y + H - 0.3, (e % 2 ? W : D) / 2, 0.5),
      );
    const last = s === storeys - 1;
    const rise = last ? D * 0.42 : 1.1;
    roof(kit, W + over * 2, D + over * 2, y + H + 0.12, last ? rise + over * 0.4 : 1.35, {
      tile,
      ...(last ? {} : { ridge: ((W + over * 2) * 0.86 - 0) / (W + over * 2) }),
    });
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        lantern(kit, a * (W / 2 + over * 0.6), y + H + 0.1, b * (D / 2 + over * 0.6), 0.6);
    y += H + (last ? 0 : 1.05);
    if (!last) {
      // The balcony the next floor stands on.
      kit.box(W * 0.94, 0.3, D * 0.94, TIMBER, 0, y, 0, {}, 'wood');
      y += 0.15;
    }
  }
  return y;
}
/** An archway over a street: four pillars, three bays, painted beams and stepped roofs. */
export function archway(kit: Kit, fine: Kit, w: number, h: number, tile = GLAZE) {
  const mid = w * 0.27,
    out = w * 0.5;
  for (const s of [-1, 1])
    for (const [x, tall] of [
      [mid, h],
      [out, h * 0.8],
    ] as const) {
      kit.cyl(0.3, 0.32, tall, LACQUER, s * x, tall / 2, 0, 16, 'gloss');
      kit.box(1, 0.55, 1.9, GRANITE, s * x, 0.27, 0, {}, 'stone');
      kit.box(0.8, 0.5, 1.5, GRANITE, s * x, 0.75, 0, {}, 'stone');
      for (const e of [-1, 1]) {
        kit.cyl(0.4, 0.4, 0.34, GRANITE, s * x, 1.2, e * 0.55, 16, 'stone', { rz: Math.PI / 2 });
        fine.cyl(0.24, 0.24, 0.36, 0xa7a194, s * x, 1.2, e * 0.55, 12, 'stone', {
          rz: Math.PI / 2,
        });
      }
      kit.cyl(0.34, 0.34, 0.12, GILT, s * x, tall - 0.5, 0, 16, 'gloss');
    }
  const bay = (x: number, wide: number, top: number, high: number, r: number) =>
    kit.in({ x }, () => {
      for (const [y, t, c] of [
        [top - 0.25, 0.42, AZURE],
        [top - high, 0.42, JADE],
      ] as const) {
        kit.box(wide, t, 0.4, c, 0, y, 0, {}, 'gloss');
        for (const e of [-1, 1]) {
          kit.box(wide * 0.36, t * 0.55, 0.44, VERMILION, 0, y, 0, {}, 'gloss');
          fine.box(wide, 0.035, 0.45, GILT, 0, y + e * t * 0.46, 0, {}, 'gloss');
          fine.box(0.08, t * 0.8, 0.45, GILT, e * wide * 0.2, y, 0, {}, 'gloss');
          fine.box(0.08, t * 0.8, 0.45, GILT, e * wide * 0.4, y, 0, {}, 'gloss');
        }
      }
      for (const e of [-1, 1])
        kit.in({ ry: e > 0 ? 0 : Math.PI }, () => brackets(kit, wide, top + 0.3, 0.1, 0.42));
      roof(kit, wide + 1.5, 2.3, top + 0.7, r, { tile, sweep: 0.42, roll: 0.3 });
    });
  bay(0, mid * 2, h, 1.75, 1.05);
  for (const s of [-1, 1]) bay((s * (mid + out)) / 2, out - mid, h * 0.8, 1.35, 0.8);
  for (const s of [-1, 1]) lantern(kit, s * mid * 0.6, h - 1.95, 0.3, 0.75);
}
/**
 * A many-sided tiled roof round the upright axis: eaves `R` out at `y`, closing to `r`,
 * `rise` higher, its corners swept up.
 */
export function roundRoof(
  kit: Kit,
  R: number,
  r: number,
  y: number,
  rise: number,
  { tile = GLAZE, sides = 8, sweep = R * 0.1, roll = 0.4 } = {},
) {
  const flat = Math.cos(Math.PI / sides),
    tan = Math.tan(Math.PI / sides);
  for (let i = 0; i < sides; i++)
    kit.in({ ry: (i / sides) * TAU, y }, () => {
      const at = (u: number, t: number, lift = 0): P3 => {
        const d = (R * (1 - t) + r * t) * flat;
        return [
          u * d * tan,
          rise * (0.38 * t + 0.62 * t ** 2) + sweep * Math.abs(u) ** 5 * (1 - t) ** 2 + lift,
          d,
        ];
      };
      const long = Math.hypot(R - r, rise);
      const rows: P3[][] = [],
        laid: number[] = [];
      for (let k = 6; k >= 0; k--)
        rows.push(
          Array.from({ length: 9 }, (_, c) => {
            const p = at(c / 4 - 1, k / 6);
            laid.push(p[0], (k / 6) * long);
            return p;
          }),
        );
      kit.quads(rows, tile, 'tile', undefined, laid);
      const half = R * flat * tan,
        inner = r * flat * tan;
      const n = Math.max(4, Math.round((half * 2) / roll)),
        g = roll * 0.25;
      for (let c = 0; c < n; c++) {
        const x = -half + ((c + 0.5) / n) * half * 2;
        const top = Math.min(1, (half - Math.abs(x)) / Math.max(0.01, half - inner));
        const uv: number[] = [];
        const strip = [1, 0.66, 0.33, 0].map((k) => {
          const t = k * top,
            p = at(x / (half * (1 - t) + inner * t || 1), t);
          uv.push(0, t * long, 0.1, t * long, 0.2, t * long);
          return [
            [p[0] - g, p[1] + 0.01, p[2]],
            [p[0], p[1] + g * 1.3, p[2] + 0.03],
            [p[0] + g, p[1] + 0.01, p[2]],
          ] as P3[];
        });
        kit.quads(strip, tile, 'tile', undefined, uv);
        const p = at(x / half, 0);
        kit.cyl(g * 1.15, g * 1.15, 0.05, tile, p[0], p[1] + 0.04, p[2] + 0.02, 7, 'gloss', {
          rx: Math.PI / 2,
        });
      }
      for (const [low, color] of [
        [0.18, JADE],
        [0.3, GILT],
      ] as const)
        kit.quads(
          Array.from({ length: 9 }, (_, c) => {
            const p = at(c / 4 - 1, 0);
            return [
              [p[0], p[1] - low, p[2] - 0.03 - low * 0.2],
              [p[0], p[1] - low + 0.19, p[2] - 0.01 - low * 0.2],
            ] as P3[];
          }),
          color,
          'cloth',
        );
      kit.quads(
        Array.from({ length: 9 }, (_, c) => {
          const p = at(c / 4 - 1, 0),
            q = at(c / 4 - 1, 0.4);
          return [
            [p[0], p[1] - 0.16, p[2] - 0.03],
            [q[0], -0.1, q[2]],
          ] as P3[];
        }),
        LACQUER,
        'cloth',
      );
      const w = Math.max(0.05, R * 0.013);
      kit.tube(
        [0, 0.25, 0.5, 0.75, 1].map((t) => at(1, t, w)),
        w,
        tile,
        'gloss',
        10,
        false,
        6,
      );
      const tip = at(1, 0, 0.06);
      kit.tube(
        [
          tip,
          [tip[0] * 1.04, tip[1] + sweep * 0.3, tip[2] * 1.04],
          [tip[0] * 1.05, tip[1] + sweep * 0.7, tip[2] * 1.05],
        ],
        w,
        GILT,
        'gloss',
        6,
        false,
        6,
      );
    });
}
/** The gilt gourd on the point of a round roof, `s` its height. */
export function finial(kit: Kit, y: number, s: number) {
  kit.lathe(
    [
      [0.24, 0],
      [0.27, 0.1],
      [0.12, 0.2],
      [0.24, 0.38],
      [0.2, 0.52],
      [0.08, 0.6],
      [0.14, 0.72],
      [0.04, 0.84],
      [0.004, 1],
    ].map(([r, h]) => [r! * s, h! * s] as const),
    GILT,
    { y },
    'gloss',
    16,
  );
}
/** A pagoda of eight sides and `storeys` floors, `r` to a corner at the foot. */
export function pagoda(kit: Kit, fine: Kit, r: number, storeys: number, tile = GREENTILE) {
  const N = 8;
  kit.cyl(r * 1.5, r * 1.56, 0.9, GRANITE, 0, 0.45, 0, N, 'stone');
  kit.cyl(r * 1.52, r * 1.52, 0.12, 0xd3cdbf, 0, 0.94, 0, N, 'stone');
  let y = 1;
  for (let s = 0; s < storeys; s++) {
    const R = r * (1 - s * 0.085),
      H = 4.1 - s * 0.24;
    const flat = R * Math.cos(Math.PI / N),
      side = 2 * R * Math.sin(Math.PI / N);
    kit.cyl(R * 0.97, R * 0.97, H, 0xe6dcc6, 0, y + H / 2, 0, N, 'plaster', { ry: Math.PI / N });
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      kit.in({ ry: a, y }, () => {
        lattice(kit, side * 0.52, H * 0.68, 0, 0.08, flat + 0.02, { fine });
        kit.box(side * 1.02, 0.36, 0.2, AZURE, 0, H - 0.28, flat, {}, 'gloss');
        fine.box(side, 0.05, 0.24, GILT, 0, H - 0.08, flat, {}, 'gloss');
        fine.box(side, 0.05, 0.24, GILT, 0, H - 0.48, flat, {}, 'gloss');
        if (s) {
          // A rail round each gallery.
          for (const h of [0.45, 0.9])
            kit.box(side * 1.16, 0.06, 0.06, LACQUER, 0, h, flat + 0.5, {}, 'gloss');
          for (let k = 0; k < 6; k++)
            fine.box(0.05, 0.9, 0.05, LACQUER, -side * 0.5 + (k / 5) * side, 0.45, flat + 0.5);
        }
        // Each side's slope of the roof.
        const eave = flat + 1.75 - s * 0.08,
          half = eave * Math.tan(Math.PI / N);
        const inHalf = (flat + 0.1) * Math.tan(Math.PI / N);
        const rise = 1.25;
        const at = (u: number, t: number): P3 => {
          const wide = half * (1 - t) + inHalf * t;
          return [
            u * wide,
            H + rise * (0.35 * t + 0.65 * t * t) + 0.62 * Math.abs(u) ** 5 * (1 - t) ** 2,
            eave + (flat + 0.1 - eave) * t,
          ];
        };
        const rows: P3[][] = [],
          laid: number[] = [];
        for (let k = 4; k >= 0; k--)
          rows.push(
            Array.from({ length: 9 }, (_, c) => {
              const p = at((c / 8) * 2 - 1, k / 4);
              laid.push(p[0], (k / 4) * 2);
              return p;
            }),
          );
        kit.quads(rows, tile, 'tile', undefined, laid);
        const n = Math.max(5, Math.round((half * 2) / 0.42));
        for (let c = 0; c < n; c++) {
          const x = -half + ((c + 0.5) / n) * half * 2;
          const top = Math.min(1, (half - Math.abs(x)) / (half - inHalf));
          const q = (t: number) => at(x / (half * (1 - t) + inHalf * t), t);
          const strip = [1, 0.5, 0].map((k) => {
            const p = q(k * top);
            return [
              [p[0] - 0.09, p[1] + 0.01, p[2]],
              [p[0], p[1] + 0.12, p[2] + 0.03],
              [p[0] + 0.09, p[1] + 0.01, p[2]],
            ] as P3[];
          });
          kit.quads(
            strip,
            tile,
            'tile',
            undefined,
            [1, 0.5, 0].flatMap((k) => [0, k * top * 2, 0.1, k * top * 2, 0.2, k * top * 2]),
          );
        }
        kit.quads(
          Array.from({ length: 9 }, (_, c) => {
            const p = at((c / 8) * 2 - 1, 0);
            return [
              [p[0], p[1] - 0.14, p[2] - 0.02],
              [p[0], p[1] + 0.01, p[2]],
            ] as P3[];
          }),
          JADE,
          'cloth',
        );
        kit.quads(
          Array.from({ length: 9 }, (_, c) => {
            const u = (c / 8) * 2 - 1;
            const p = at(u, 0);
            return [
              [p[0], p[1] - 0.12, p[2] - 0.03],
              [u * inHalf, H - 0.02, flat],
            ] as P3[];
          }),
          LACQUER,
          'cloth',
        );
        const corner = (t: number) => at(1, t);
        kit.tube(
          [0, 0.3, 0.65, 1].map((t) => {
            const p = corner(t);
            return [p[0], p[1] + 0.07, p[2]] as P3;
          }),
          0.085,
          tile,
          'gloss',
          8,
          false,
          5,
        );
        const c = corner(0);
        lantern(kit, c[0] * 0.97, c[1] - 0.05, c[2] * 0.97, 0.42);
        for (let k = 1; k < 7; k++) kit.bulb(...at((k / 7) * 2 - 1, 0), 0xffc070, k / 7, 0.16);
      });
    }
    y += H + 1.2;
  }
  // The last roof comes to a point, under a mast of rings.
  const R = r * (1 - storeys * 0.085) + 1.2;
  kit.lathe(
    [
      [R, 0],
      [R * 0.6, 0.6],
      [R * 0.28, 1.5],
      [0.25, 3],
    ],
    tile,
    { y: y - 0.5, ry: Math.PI / N },
    'gloss',
    N,
  );
  kit.cyl(0.05, 0.13, 6, GILT, 0, y + 5, 0, 8, 'gloss');
  for (let i = 0; i < 7; i++)
    kit.ring(0.72 - i * 0.075, 0.07, GILT, { y: y + 3.1 + i * 0.5 }, 'gloss', TAU, 18);
  kit.ball(0.32, GILT, 0, y + 8, 0, 'gloss');
  return y + 8;
}
/** A shop house of two floors: an open shop below, a balcony and lattice above. */
export function shophouse(
  kit: Kit,
  fine: Kit,
  w: number,
  d: number,
  seed: number,
  name: { draw: (g: CanvasRenderingContext2D, w: number, h: number) => void; key: string },
  goods: (kit: Kit, w: number) => void,
) {
  const tile = [GREYTILE, GREYTILE, GREENTILE, GREYTILE, BLUETILE][seed % 5]!;
  const timber = [LACQUER, 0x6b3a22, 0x7c2a1f, 0x4c3426][seed % 4]!;
  const plaster = [LIME, 0xe2d6bd, 0xd8cdb8, 0xcfc9ba][(seed * 3) % 4]!;
  const h = 3.5 + (seed % 3) * 0.12,
    up = 2.9;
  const f = d / 2;
  // The body, brick below and plaster above, the shop left open for its first two meters.
  kit.box(w, h, d - 2.2, BRICK, 0, h / 2, -1.1, {}, 'brick');
  for (const s of [-1, 1])
    kit.box(0.24, h, 2.2, BRICK, s * (w / 2 - 0.12), h / 2, f - 1.1, {}, 'brick');
  kit.box(w, up, d - 1.1, plaster, 0, h + 0.2 + up / 2, -0.55, {}, 'plaster');
  kit.box(w, 0.3, d, timber, 0, h + 0.05, 0, {}, 'wood');
  kit.box(w - 0.4, 0.06, 2.2, 0x8a7a66, 0, 0.05, f - 1.1, {}, 'wood');
  for (const s of [-1, 1]) column(kit, s * (w / 2 - 0.28), f + 0.05, h, 0.14, 0, timber);
  brackets(fine, w - 0.4, h - 0.12, f + 0.05, 0.36);
  // The counter, shelves behind it and what is for sale.
  kit.box(w - 1.7, 0.86, 0.55, timber, -0.35, 0.43, f - 0.65, {}, 'wood');
  kit.box(w - 1.6, 0.06, 0.7, 0xa87443, -0.35, 0.9, f - 0.65, {}, 'wood');
  for (let i = 0; i < 3; i++)
    kit.box(w - 1, 0.05, 0.4, 0x8a5a34, 0, 1.2 + i * 0.62, f - 1.95, {}, 'wood');
  fine.in({ z: f }, () => goods(fine, w));
  // Panelled in timber inside, a painted scroll in the middle.
  kit.box(w - 0.5, h - 0.3, 0.06, 0x8a5b35, 0, h / 2, f - 2.17, {}, 'wood');
  for (let i = 0; i <= 6; i++)
    kit.box(0.09, h - 0.3, 0.05, timber, (i / 6 - 0.5) * (w - 0.6), h / 2, f - 2.12, {}, 'wood');
  kit.box(w * 0.7, 0.05, 1.2, 0xffd9a0, 0, h - 0.22, f - 1.1, {}, 'glow');
  // Upstairs: a gallery with a rail, and lattice windows.
  const y = h + 0.2;
  kit.box(w, 0.1, 0.5, timber, 0, y, f + 0.05, {}, 'wood');
  for (const t of [0.42, 0.86])
    kit.box(w - 0.2, 0.06, 0.06, timber, 0, y + t, f + 0.24, {}, 'wood');
  for (let i = 0; i <= 9; i++)
    fine.box(
      0.05,
      0.86,
      0.05,
      timber,
      -w / 2 + 0.12 + (i / 9) * (w - 0.24),
      y + 0.43,
      f + 0.24,
      {},
      'wood',
    );
  const bays = Math.max(3, Math.round(w / 1.5));
  for (let i = 0; i < bays; i++)
    lattice(kit, w / bays - 0.14, up - 0.5, -w / 2 + ((i + 0.5) / bays) * w, y + 0.08, f - 1.06, {
      color: timber,
      fine,
    });
  for (const s of [-1, 1])
    kit.cyl(0.09, 0.09, up, timber, s * (w / 2 - 0.2), y + up / 2, f + 0.1, 10, 'gloss');
  roof(kit, w + 1.1, d + 1.7, y + up + 0.08, d * 0.3, {
    tile,
    ridge: 0.92,
    sweep: 0.42,
    roll: 0.42,
    rich: false,
  });
  // A little skirt of tiles over the shop, the name, and a banner down the side.
  kit.in({ y: h - 0.02, z: f + 0.55, rx: 0.42 }, () => {
    kit.box(w + 0.2, 0.06, 1.05, tile, 0, 0, 0, {}, 'gloss');
    const n = Math.round(w / 0.42);
    for (let i = 0; i < n; i++)
      kit.cyl(0.07, 0.07, 1.06, tile, -w / 2 + ((i + 0.5) / n) * w, 0.05, 0, 5, 'gloss', {
        rx: Math.PI / 2,
      });
  });
  kit.box(w * 0.62, 0.82, 0.1, 0x2a1712, 0, h + 0.62, f + 0.4, { rx: 0.1 }, 'gloss');
  kit.sign(name.key, name.draw, w * 0.58, w * 0.145, { y: h + 0.62, z: f + 0.462, rx: 0.1 });
  for (const s of [-1, 1])
    lantern(kit, s * (w / 2 - 0.75), h - 0.28, f + 0.75, 0.5, seed % 3 ? 0xe0281f : 0xf0a52a);
}
