import * as THREE from 'three';
import type { City } from './City.js';
import { terrainHeight } from './Terrain.js';
import { RING } from '../../shared/duel.js';

/**
 * The Tidewater Ring, where crews cross swords: raked sand inside a ring of posts and rope
 * on the beach, open toward the road, with torches, banners, a rack of swords and benches
 * for whoever is watching. It is always there; `DuelDay` runs the fight in it.
 */
export function buildDuelRing(city: City) {
  const { x, z, radius } = RING;
  const floor = terrainHeight(x, z);
  const paint = (color: number, roughness = 0.9, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const sand = paint(0xb98f5a, 1),
    chalk = paint(0xf1ead8, 1),
    timber = paint(0x5b3b24, 0.85),
    rope = paint(0xd8c49a, 1),
    iron = paint(0x2c2f33, 0.45, 0.8),
    steel = paint(0xc9d2d8, 0.28, 0.9),
    stone = paint(0x8d877c, 0.95),
    red = paint(0x9c2226, 0.8),
    navy = paint(0x1f3a56, 0.8),
    gold = paint(0xd8a53a, 0.4, 0.7);
  red.side = navy.side = THREE.DoubleSide;
  const flame = new THREE.MeshBasicMaterial({ color: 0xffa132 }),
    core = new THREE.MeshBasicMaterial({ color: 0xffe9a3 });
  const { batch, detail } = city;
  const at = (angle: number, r: number) => ({
    x: x + Math.cos(angle) * r,
    z: z + Math.sin(angle) * r,
  });
  const block = (p: { x: number; z: number }, half: number) =>
    city.colliders.push({ minX: p.x - half, maxX: p.x + half, minZ: p.z - half, maxZ: p.z + half });
  const box = new THREE.BoxGeometry(1, 1, 1);

  // The floor: raked rings in the sand, a chalk line, and two swords crossed in the middle.
  const disc = (r: number) => new THREE.CircleGeometry(r, 64).rotateX(-Math.PI / 2);
  const band = (inner: number, outer: number) =>
    new THREE.RingGeometry(inner, outer, 72).rotateX(-Math.PI / 2);
  batch.add(disc(radius + 0.5), sand, x, floor + 0.035, z);
  const raked = paint(0xa67d4b, 1);
  for (let r = 2.6; r < radius - 0.6; r += 0.62)
    batch.add(band(r, r + 0.1), raked, x, floor + 0.05, z);
  batch.add(band(radius - 0.25, radius - 0.1), chalk, x, floor + 0.055, z);
  batch.add(band(1.75, 1.86), chalk, x, floor + 0.055, z);
  for (const turn of [Math.PI / 4, -Math.PI / 4]) {
    batch.add(box, chalk, x, floor + 0.05, z, 0.13, 0.02, 2.7, turn);
    const guard = { x: x + Math.sin(turn) * 0.75, z: z + Math.cos(turn) * 0.75 };
    batch.add(box, chalk, guard.x, floor + 0.05, guard.z, 0.6, 0.02, 0.1, turn);
  }

  // Stones round the edge, and posts with two ropes between them; the road side is the way in.
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.2 && Math.cos(a) > 0) continue;
    const p = at(a, radius + 0.72);
    const size = 0.34 + ((i * 7) % 5) * 0.035;
    batch.add(
      box,
      stone,
      p.x,
      floor + 0.09,
      p.z,
      size,
      0.26,
      size * 1.25,
      -a + ((i * 3) % 4) * 0.12,
    );
  }
  const POSTS = 14;
  const post = new THREE.CylinderGeometry(0.09, 0.11, 1.35, 10);
  const cap = new THREE.SphereGeometry(0.13, 12, 8);
  const cord = new THREE.CylinderGeometry(0.028, 0.028, 1, 6).rotateX(Math.PI / 2);
  for (let i = 0; i < POSTS; i++) {
    const a = ((i + 0.5) / POSTS) * Math.PI * 2;
    const p = at(a, radius + 0.35);
    batch.add(post, timber, p.x, floor + 0.67, p.z);
    batch.add(cap, gold, p.x, floor + 1.4, p.z);
    detail.add(new THREE.CylinderGeometry(0.125, 0.125, 0.1, 10), red, p.x, floor + 1.16, p.z);
    block(p, 0.12);
    if (i === POSTS - 1) continue;
    const next = at(((i + 1.5) / POSTS) * Math.PI * 2, radius + 0.35);
    // Each rope hangs a little: two straight pieces that meet lower in the middle.
    for (const height of [0.62, 1.08]) {
      const sag = 0.09;
      for (const [from, to, y0, y1] of [
        [p, { x: (p.x + next.x) / 2, z: (p.z + next.z) / 2 }, height, height - sag],
        [{ x: (p.x + next.x) / 2, z: (p.z + next.z) / 2 }, next, height - sag, height],
      ] as const) {
        const dx = to.x - from.x,
          dz = to.z - from.z,
          dy = y1 - y0;
        const length = Math.hypot(dx, dy, dz);
        const piece = cord
          .clone()
          .scale(1, 1, length)
          .rotateX(-Math.atan2(dy, Math.hypot(dx, dz)))
          .rotateY(Math.atan2(dx, dz));
        batch.add(piece, rope, (from.x + to.x) / 2, floor + (y0 + y1) / 2, (from.z + to.z) / 2);
      }
    }
  }

  // Torches at the four corners, and banners between them.
  for (let i = 0; i < 4; i++) {
    const p = at(Math.PI / 4 + (i * Math.PI) / 2, radius + 2.6);
    batch.add(new THREE.CylinderGeometry(0.07, 0.1, 2.5, 8), iron, p.x, floor + 1.25, p.z);
    batch.add(new THREE.CylinderGeometry(0.4, 0.2, 0.34, 12, 1, true), iron, p.x, floor + 2.6, p.z);
    batch.add(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 12), core, p.x, floor + 2.68, p.z);
    detail.add(new THREE.ConeGeometry(0.27, 0.85, 9), flame, p.x, floor + 3.08, p.z);
    detail.add(new THREE.ConeGeometry(0.14, 0.52, 8), core, p.x + 0.03, floor + 2.98, p.z + 0.02);
    for (let leg = 0; leg < 3; leg++) {
      const t = (leg / 3) * Math.PI * 2;
      batch.add(
        box,
        iron,
        p.x + Math.cos(t) * 0.2,
        floor + 0.08,
        p.z + Math.sin(t) * 0.2,
        0.42,
        0.1,
        0.08,
        -t,
      );
    }
    block(p, 0.3);
  }
  [Math.PI * 0.62, Math.PI * 0.86, Math.PI * 1.14, Math.PI * 1.38].forEach((a, i) => {
    const p = at(a, radius + 3.4);
    const cloth = i % 2 ? red : navy;
    batch.add(new THREE.CylinderGeometry(0.06, 0.08, 5.4, 8), timber, p.x, floor + 2.7, p.z);
    batch.add(new THREE.SphereGeometry(0.12, 10, 8), gold, p.x, floor + 5.45, p.z);
    const face = -a + Math.PI / 2;
    batch.add(box, timber, p.x, floor + 5.05, p.z, 1.3, 0.07, 0.07, face);
    // A long banner ending in two points.
    const shape = new THREE.Shape();
    shape.moveTo(-0.55, 0);
    shape.lineTo(0.55, 0);
    shape.lineTo(0.55, -3.1);
    shape.lineTo(0, -2.55);
    shape.lineTo(-0.55, -3.1);
    batch.add(new THREE.ShapeGeometry(shape), cloth, p.x, floor + 5, p.z, 1, 1, 1, face);
    detail.add(
      new THREE.RingGeometry(0.24, 0.31, 28),
      gold,
      p.x + Math.cos(a) * -0.03,
      floor + 3.7,
      p.z + Math.sin(a) * -0.03,
      1,
      1,
      1,
      face + Math.PI,
    );
    block(p, 0.1);
  });

  // Benches in two rows either side.
  for (const side of [-1, 1])
    for (const row of [0, 1]) {
      const bz = z + side * (radius + 3 + row * 1.15),
        height = 0.45 + row * 0.42;
      batch.add(box, timber, x, floor + height, bz, 7.5, 0.09, 0.5);
      for (const dx of [-3.2, 0, 3.2])
        batch.add(box, timber, x + dx, floor + height / 2, bz, 0.12, height, 0.42);
      city.colliders.push({
        minX: x - 3.75,
        maxX: x + 3.75,
        minZ: bz - 0.25,
        maxZ: bz + 0.25,
        minY: 0,
        maxY: floor + height,
      });
    }

  // The rack of blunt swords beside the way in.
  const rack = { x: x + radius + 1.6, z: z - 4.3 };
  for (const dz of [-1.1, 1.1])
    batch.add(box, timber, rack.x, floor + 0.65, rack.z + dz, 0.1, 1.3, 0.1);
  for (const y of [0.45, 1.05]) batch.add(box, timber, rack.x, floor + y, rack.z, 0.08, 0.09, 2.3);
  for (let i = 0; i < 6; i++) {
    const sz = rack.z - 0.85 + i * 0.34;
    detail.add(box, steel, rack.x + 0.09, floor + 0.62, sz, 0.02, 1.02, 0.055);
    detail.add(box, gold, rack.x + 0.09, floor + 1.14, sz, 0.05, 0.045, 0.21);
    detail.add(
      new THREE.CylinderGeometry(0.018, 0.018, 0.17, 6),
      timber,
      rack.x + 0.09,
      floor + 1.24,
      sz,
    );
    detail.add(new THREE.SphereGeometry(0.032, 8, 6), gold, rack.x + 0.09, floor + 1.34, sz);
  }
  block({ x: rack.x, z: rack.z - 0.6 }, 0.6);
  block({ x: rack.x, z: rack.z + 0.6 }, 0.6);

  // The arch over the way in.
  const gate = x + radius + 3.4;
  for (const dz of [-2.3, 2.3]) {
    batch.add(box, timber, gate, floor + 2, z + dz, 0.28, 4, 0.28);
    batch.add(box, stone, gate, floor + 0.2, z + dz, 0.55, 0.4, 0.55);
    block({ x: gate, z: z + dz }, 0.28);
  }
  batch.add(box, timber, gate, floor + 4.05, z, 0.3, 0.22, 5.6);
  city.addSign('TIDEWATER RING', '#ffd88a', gate, floor + 3.5, z, 4.2, 0.8, Math.PI / 2);
}
