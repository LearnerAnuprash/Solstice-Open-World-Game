import * as THREE from 'three';
import type { City } from './City.js';
import { FACADE_STYLES, type FacadeName } from './FacadeTextures.js';

/**
 * Street architecture. Each archetype has its own massing and details instead of a single
 * box: glass towers step back and carry crowns, brick walk-ups have shopfronts, cornices,
 * fire escapes and water tanks, Ocean Drive's stucco blocks have rounded corners and
 * eyebrow ledges, Eastside warehouses have loading doors.
 */
export type Archetype = 'glassTower' | 'roundTower' | 'office' | 'walkup' | 'deco' | 'warehouse';

const BOX = new THREE.BoxGeometry(1, 1, 1);
/** Triangular prism along z with its ridge up, for roof lights and pediments. */
export const PRISM = new THREE.CylinderGeometry(1, 1, 1, 3, 1).rotateX(-Math.PI / 2);
const snap = (value: number, step: number) => Math.max(step * 2, Math.round(value / step) * step);

export function storefrontHeight(style: FacadeName) {
  return FACADE_STYLES[style].floor + 1.2;
}

function register(
  city: City,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  collide = true,
) {
  city.buildings.push({ x, z, width: w, depth: d, height: h, kind: 'tower' });
  if (collide)
    city.colliders.push({
      minX: x - w / 2 - 0.3,
      maxX: x + w / 2 + 0.3,
      minZ: z - d / 2 - 0.3,
      maxZ: z + d / 2 + 0.3,
    });
}

/** Flat roof with a parapet and a scatter of mechanical equipment. */
function roof(
  city: City,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  rng: () => number,
  tank = false,
) {
  const m = city.materials;
  city.box(x, h + 0.05, z, w - 0.2, 0.1, d - 0.2, m.roofing);
  for (const side of [-1, 1]) {
    city.box(x + (side * (w - 0.3)) / 2, h + 0.55, z, 0.3, 1.1, d, m.trim);
    city.box(x, h + 0.55, z + (side * (d - 0.3)) / 2, w, 1.1, 0.3, m.trim);
  }
  const units = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < units; i++) {
    const ux = x + (rng() - 0.5) * (w - 6),
      uz = z + (rng() - 0.5) * (d - 6);
    city.box(ux, h + 0.65, uz, 2.2, 1.3, 1.4, m.metal);
    city.batch.add(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 14), m.dark, ux - 0.45, h + 1.33, uz);
    city.batch.add(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 14), m.dark, ux + 0.55, h + 1.33, uz);
  }
  if (rng() > 0.5) city.box(x + w * 0.22, h + 1.5, z - d * 0.2, 4, 3, 3.5, m.trim);
  if (tank) city.waterTank(x - w * 0.22, h, z + d * 0.18, 1.5 + rng() * 0.4);
}

/** Street-level shop windows along one face (+z by default), with awnings and a sign. */
function shopfront(
  city: City,
  x: number,
  z: number,
  w: number,
  d: number,
  style: FacadeName,
  rng: () => number,
  face: 1 | -1 = 1,
) {
  const m = city.materials;
  const height = storefrontHeight(style),
    front = z + (face * d) / 2;
  city.batch.add(BOX, m.storefront, x, height / 2, front + face * 0.18, w + 0.4, height, 0.36);
  const awning = city.awnings[Math.floor(rng() * city.awnings.length)];
  const count = Math.max(1, Math.floor(w / 9));
  for (let i = 0; i < count; i++) {
    const ax = x - w / 2 + (w / count) * (i + 0.5);
    if (rng() > 0.35)
      city.batch.add(
        BOX,
        awning,
        ax,
        height - 1.25,
        front + face * 1.15,
        w / count - 1.2,
        0.1,
        2,
        0,
        0,
      );
  }
  const sign = city.signMaterials[Math.floor(rng() * city.signMaterials.length)];
  city.box(x, height - 0.45, front + face * 0.4, Math.min(w * 0.6, 12), 0.9, 0.12, sign);
}

/** Cornice and belt course in a lighter trim. */
function cornice(city: City, x: number, z: number, w: number, d: number, y: number) {
  const m = city.materials;
  city.box(x, y - 0.35, z, w + 0.9, 0.7, d + 0.9, m.trim);
  city.box(x, y - 0.95, z, w + 0.4, 0.25, d + 0.4, m.trim);
}

/** Steel fire escape: landings at every floor joined by ladders, on the +x face. */
function fireEscape(
  city: City,
  x: number,
  z: number,
  d: number,
  floors: number,
  floorHeight: number,
  base: number,
) {
  const m = city.materials;
  const span = Math.min(6, d * 0.4);
  for (let f = 0; f < floors; f++) {
    const y = base + f * floorHeight;
    city.box(x + 0.75, y, z, 1.5, 0.08, span, m.grate);
    city.box(x + 1.48, y + 0.5, z, 0.05, 1, span, m.dark);
    city.box(x + 0.75, y + 1, z - span / 2, 1.5, 0.05, 0.05, m.dark);
    city.box(x + 0.75, y + 1, z + span / 2, 1.5, 0.05, 0.05, m.dark);
    if (f < floors - 1) {
      const run = Math.hypot(floorHeight, span * 0.7);
      const ladder = BOX.clone()
        .scale(0.6, 0.06, run)
        .rotateX(-Math.atan2(floorHeight, span * 0.7));
      city.batch.add(ladder, m.dark, x + 1, y + floorHeight / 2, z);
      ladder.dispose();
    }
  }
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
  if (type === 'glassTower' || type === 'roundTower') {
    const podium = 7 + Math.floor(rng() * 2) * 3.8;
    const style: FacadeName = rng() > 0.5 ? 'concrete' : 'tiles';
    const w = snap(width, FACADE_STYLES[style].bay),
      d = snap(depth, FACADE_STYLES[style].bay);
    city.box(x, podium / 2, z, w, podium, d, city.facades[style]);
    shopfront(city, x, z, w, d, style, rng);
    city.box(x, podium + 0.2, z, w + 0.6, 0.4, d + 0.6, m.trim);
    register(city, x, z, w, d, podium);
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
      city.batch.add(
        new THREE.CylinderGeometry(radius + 0.4, radius + 0.4, 1.2, 32),
        m.trim,
        x,
        height + 0.6,
        z,
      );
      city.batch.add(
        new THREE.CylinderGeometry(radius * 0.6, radius * 0.7, 4, 24),
        rng() > 0.5 ? m.cyan : m.pink,
        x,
        height + 3.2,
        z,
      );
      register(city, x, z, radius * 2, radius * 2, height + 5, false);
      return;
    }
    const tw = w - 4 - Math.floor(rng() * 2) * 2,
      td = d - 4 - Math.floor(rng() * 2) * 2;
    const setback = height > 70 && rng() > 0.35 ? height * (0.6 + rng() * 0.15) : height;
    city.box(x, podium + (setback - podium) / 2, z, tw, setback - podium, td, glass);
    let topW = tw,
      topD = td;
    if (setback < height) {
      topW = tw - 6;
      topD = td - 6;
      city.box(x, setback + 0.2, z, tw + 0.3, 0.4, td + 0.3, m.trim);
      city.box(x, setback + (height - setback) / 2, z, topW, height - setback, topD, glass);
    }
    // Crown: lit band, mechanical penthouse and mast.
    city.box(x, height + 0.4, z, topW + 0.5, 0.8, topD + 0.5, m.trim);
    city.box(x, height + 1, z, topW * 0.7, 0.35, topD * 0.7, rng() > 0.5 ? m.pink : m.cyan);
    city.box(x, height + 3, z, topW * 0.5, 4, topD * 0.5, m.trim);
    city.box(x + 2, height + 9, z, 0.2, 10, 0.2, m.metal);
    register(city, x, z, tw, td, height + 5, false);
    return;
  }
  if (type === 'office') {
    const style: FacadeName = rng() > 0.5 ? 'concrete' : 'tiles';
    const w = snap(width, FACADE_STYLES[style].bay),
      d = snap(depth, FACADE_STYLES[style].bay);
    city.box(x, height / 2, z, w, height, d, city.facades[style]);
    shopfront(city, x, z, w, d, style, rng);
    const floor = FACADE_STYLES[style].floor;
    for (let y = storefrontHeight(style) + floor * 3; y < height - 2; y += floor * 3)
      city.box(x, y, z, w + 0.5, 0.35, d + 0.5, m.trim);
    roof(city, x, z, w, d, height, rng);
    register(city, x, z, w, d, height);
    return;
  }
  if (type === 'walkup') {
    const style: FacadeName = rng() > 0.45 ? 'redBrick' : 'paintedBrick';
    const spec = FACADE_STYLES[style];
    const w = snap(width, spec.bay),
      d = snap(depth, spec.bay);
    const floors = Math.max(3, Math.round((height - storefrontHeight(style)) / spec.floor));
    const h = storefrontHeight(style) + floors * spec.floor;
    city.box(x, h / 2, z, w, h, d, city.facades[style]);
    shopfront(city, x, z, w, d, style, rng);
    cornice(city, x, z, w, d, h + 0.6);
    // Corner quoins / pilasters.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        city.box(x + (sx * w) / 2, h / 2, z + (sz * d) / 2, 0.7, h, 0.7, m.trim);
    if (rng() > 0.35)
      fireEscape(city, x + w / 2, z - d * 0.1, d, floors, spec.floor, storefrontHeight(style));
    roof(city, x, z, w, d, h + 0.6, rng, rng() > 0.4);
    register(city, x, z, w, d, h + 1);
    return;
  }
  if (type === 'deco') {
    const style: FacadeName = 'stucco';
    const spec = FACADE_STYLES[style];
    const w = snap(width, spec.bay),
      d = snap(depth, spec.bay);
    const floors = Math.max(2, Math.round((height - storefrontHeight(style)) / spec.floor));
    const h = storefrontHeight(style) + floors * spec.floor;
    const radius = 4;
    // Main mass with the street corner rounded off.
    city.box(x - radius / 2, h / 2, z, w - radius, h, d, city.facades.stucco);
    city.box(
      x + w / 2 - radius / 2,
      h / 2,
      z - radius / 2,
      radius,
      h,
      d - radius,
      city.facades.stucco,
    );
    const corner = new THREE.CylinderGeometry(radius, radius, h, 16, 1, false, 0, Math.PI / 2);
    const uv = corner.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        (uv.getX(i) * Math.PI * radius) / 2 / (spec.bay * 4),
        (uv.getY(i) * h) / (spec.floor * 4),
      );
    corner.userData.keepUV = true;
    city.batch.add(corner, city.facades.stucco, x + w / 2 - radius, h / 2, z + d / 2 - radius);
    corner.dispose();
    shopfront(city, x - radius / 2, z, w - radius, d, style, rng);
    // Eyebrow ledges over each floor's windows, wrapping the façade.
    for (let f = 0; f < floors; f++) {
      const y = storefrontHeight(style) + f * spec.floor + spec.floor * 0.82;
      city.box(x - radius / 2, y, z + d / 2 + 0.3, w - radius, 0.14, 0.7, m.white);
    }
    city.box(x, h + 0.6, z, w + 0.3, 1.2, d + 0.3, m.white);
    // Vertical neon blade sign.
    city.box(
      x - w / 2 + 2,
      h * 0.55,
      z + d / 2 + 0.9,
      0.3,
      h * 0.5,
      1.4,
      rng() > 0.5 ? m.pink : m.cyan,
    );
    roof(city, x, z, w, d, h + 1.2, rng);
    register(city, x, z, w, d, h + 1);
    return;
  }
  // Warehouse
  const w = snap(width, 4),
    d = snap(depth, 4),
    h = Math.min(height, 12);
  city.box(x, h / 2, z, w, h, d, rng() > 0.5 ? city.facades.redBrick : m.corrugated);
  for (let i = -1; i <= 1; i += 2) {
    city.furniture.add({
      name: 'rollershutter_door',
      x: x + i * w * 0.22,
      y: 0,
      z: z + d / 2 + 0.05,
      angle: 0,
      width: 4.2,
    });
    city.box(x + i * w * 0.22, 0.6, z + d / 2 + 1.2, 5, 1.2, 2.2, m.curb);
  }
  // Sawtooth roof lights.
  for (let sx = -w / 2 + 3; sx < w / 2 - 2; sx += 6)
    city.batch.add(PRISM, m.corrugated, x + sx, h + 1, z, 2.6, 2, d - 2);
  register(city, x, z, w, d, h + 2);
}
