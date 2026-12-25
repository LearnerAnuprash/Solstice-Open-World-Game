import * as THREE from 'three';
import type { City } from './City.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const FLUTES = 20;

/** The shaft of a column, 1 high and 1 across the foot's radius: fluted, and swelling a little. */
function shaft() {
  const around = FLUTES * 6,
    rows = 10;
  const g = new THREE.CylinderGeometry(1, 1, 1, around, rows, true);
  const at = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const a = Math.atan2(at.getZ(i), at.getX(i)),
      t = at.getY(i) + 0.5;
    const swell = 1 - 0.16 * t ** 1.7;
    // Scooped between sharp edges, and run out plain at the foot and the neck.
    const run =
      THREE.MathUtils.smoothstep(t, 0, 0.03) * (1 - THREE.MathUtils.smoothstep(t, 0.95, 0.98));
    const r = swell * (1 - 0.075 * run * Math.abs(Math.sin((a * FLUTES) / 2)));
    at.setXYZ(i, Math.cos(a) * r, t - 0.5, Math.sin(a) * r);
  }
  g.computeVertexNormals();
  return g;
}
const lathe = (points: readonly (readonly [number, number])[]) =>
  new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    36,
  );
/** Two rolls with a hollow between them, under the shaft. */
const FOOT = lathe([
  [0, 0],
  [1.3, 0],
  [1.36, 0.06],
  [1.36, 0.14],
  [1.28, 0.2],
  [1.14, 0.22],
  [1.1, 0.28],
  [1.16, 0.34],
  [1.2, 0.4],
  [1.14, 0.46],
  [1, 0.5],
]);
/** Rings round the neck, and the cushion that spreads to carry the slab. */
const HEAD = lathe([
  [0.84, 0],
  [0.9, 0.02],
  [0.9, 0.08],
  [0.84, 0.1],
  [0.85, 0.26],
  [0.95, 0.28],
  [0.95, 0.33],
  [1.12, 0.44],
  [1.26, 0.56],
  [1.28, 0.64],
  [1.2, 0.7],
]);

export interface PorticoPlan {
  /** The middle of its front, and how far out the front of its beam stands. */
  x: number;
  front: number;
  /** The front of the wall behind it. */
  back: number;
  floor: number;
  /** The tops of the columns. */
  top: number;
  /** Half its width, and where the columns stand from the middle. */
  half: number;
  columns: readonly number[];
}
/** A classical front in stone: fluted columns, a beam with dentils, and a gabled pediment. */
export function buildPortico(city: City, plan: PorticoPlan) {
  const { x, front, back, floor, top, half, columns } = plan;
  const { stone, vault: metal } = city.materials as Record<string, THREE.Material>;
  const box = (
    px: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    w: number,
    material = stone!,
  ) => city.batch.add(BOX, material, px, (y0 + y1) / 2, (z0 + z1) / 2, w, y1 - y0, z1 - z0);
  const line = front - 1.6,
    r = 0.66;
  const pillar = shaft();
  for (const dx of columns) {
    const y0 = floor + 0.24,
      y1 = top - 0.26;
    box(x + dx, floor, y0, line - 0.95, line + 0.95, 1.9);
    city.batch.add(FOOT, stone!, x + dx, y0, line, r, r, r);
    city.batch.add(pillar, stone!, x + dx, (y0 + 0.33 + y1 - 0.45) / 2, line, r, y1 - y0 - 0.78, r);
    city.batch.add(HEAD, stone!, x + dx, y1 - 0.46, line, r, r, r);
    box(x + dx, y1, top, line - 0.9, line + 0.9, 1.8);
  }
  // The beam in three steps, the frieze where the name goes, then a row of dentils.
  box(x, top, top + 0.26, back, front - 0.12, half * 2 - 0.24);
  box(x, top + 0.26, top + 0.46, back, front - 0.06, half * 2 - 0.12);
  box(x, top + 0.46, top + 1.62, back, front, half * 2);
  for (let dx = -half + 0.2; dx <= half - 0.1; dx += 0.42)
    box(x + dx, top + 1.62, top + 1.84, front - 0.3, front + 0.22, 0.24);
  box(x, top + 1.62, top + 1.84, back, front - 0.02, half * 2);
  const ledge = top + 2.1,
    out = half + 0.55;
  box(x, top + 1.84, ledge, back, front + 0.5, out * 2);
  // The gable: a wall set back within two sloping cornices.
  const rise = 3.3,
    slope = Math.atan2(rise, out),
    length = Math.hypot(rise, out);
  const gable = new THREE.ExtrudeGeometry(
    new THREE.Shape([
      new THREE.Vector2(-out, 0),
      new THREE.Vector2(out, 0),
      new THREE.Vector2(0, rise),
    ]),
    { depth: front - 0.25 - back, bevelEnabled: false },
  );
  city.batch.add(gable, stone!, x, ledge, back);
  for (const side of [-1, 1])
    for (const [thick, lift, reach] of [
      [0.2, 0.02, 0.28],
      [0.24, 0.23, 0.55],
    ] as const)
      city.batch.add(
        BOX,
        stone!,
        x + (side * out) / 2 - side * Math.sin(slope) * -lift,
        ledge + rise / 2 + Math.cos(slope) * lift,
        (back + front + reach) / 2,
        length + 0.12,
        thick,
        front + reach - back,
        0,
        -side * slope,
      );
  // A rising sun in relief, for the bank's name.
  const sun = { y: ledge + 0.42, z: front - 0.25 };
  const disc = new THREE.CylinderGeometry(
    0.75,
    0.8,
    0.2,
    40,
    1,
    false,
    Math.PI / 2,
    Math.PI,
  ).rotateX(Math.PI / 2);
  city.batch.add(disc, metal ?? stone!, x, sun.y, sun.z + 0.1);
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI,
      long = i % 2 ? 0.55 : 0.95;
    city.batch.add(
      BOX,
      metal ?? stone!,
      x + Math.cos(a) * (0.98 + long / 2),
      sun.y + Math.sin(a) * (0.98 + long / 2),
      sun.z + 0.05,
      long,
      0.1,
      0.1,
      0,
      a,
    );
  }
}
