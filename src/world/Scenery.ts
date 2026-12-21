import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { City } from './City.js';
import type { Venue } from './Venues.js';
import { SHADOW_CHUNK, SHADOW_PROXY, shadowOnly } from './StaticBatch.js';

/**
 * Photographed city buildings from the supplied packs (public/assets/scenery, made by
 * scripts/prepare-scenery.mjs): brownstone walk-ups with their shop fronts painted over as
 * homes, Slice of the Bay, a narrow pizzeria with its kitchen, counter and booths, and the
 * furnished houses of Solstice Heights (see world/Homes).
 *
 * Lots are laid out with the city, so walls, the map and sight lines know them from the
 * start; the models are put in once they have loaded (`dressScenery`). Every brownstone in
 * the city is merged into one mesh per surface, so a street of them costs a few draws, and
 * their shadows are cast by plain copies cut into cells, drawn only near the player like
 * the rest of the city's.
 */

/**
 * Each row house's width (x, along the street), height and depth (z), its facade toward
 * +z, as prepare-scenery.mjs printed them.
 */
export const ROW_HOUSES = {
  '03': [12.55, 13.51, 18.67],
  '04': [10.25, 11.64, 16.14],
  '05': [12.38, 13.53, 15.99],
  '06': [10.22, 11.87, 16.6],
  '07': [12.03, 13.06, 15.02],
  '08': [14.09, 18.48, 19.55],
  '11': [11.72, 14.56, 14.27],
  '15': [13.38, 13.52, 17.97],
  '16': [14.29, 18.36, 18.63],
  '19': [12.7, 12.82, 13.74],
  '21': [11.2, 13.83, 12.33],
} as const;
export type RowHouseType = keyof typeof ROW_HOUSES;
export const ROW_HOUSE_TYPES = Object.keys(ROW_HOUSES) as RowHouseType[];

/** The pizzeria's footprint, in the same frame. */
export const PIZZERIA_SIZE = [10.15, 11.54, 20.53] as const;

/** A converted model standing in the city: which one, where, and turned how far. */
export interface SceneryLot {
  model: string;
  x: number;
  y: number;
  z: number;
  angle: number;
  /** A house for sale: its lot id (shared/homes.ts). */
  home?: string;
}

/** Models sit on the pavement (its top is 0.26 m), not in it. */
const BASE = 0.24;

/** A point of a model's frame in the world: `facing` +1 keeps +z toward +z, -1 turns it. */
const toWorld = (x: number, z: number, facing: 1 | -1, lx: number, lz: number) => ({
  x: x + facing * lx,
  z: z + facing * lz,
});

/** A box of the model's frame, as world bounds. */
export function rect(
  x: number,
  z: number,
  facing: 1 | -1,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
) {
  const a = toWorld(x, z, facing, minX, minZ),
    b = toWorld(x, z, facing, maxX, maxZ);
  return {
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z),
  };
}

/** Walkers and cars go round it; bullets, cameras and sight lines stop at it. */
export function solid(
  city: City,
  r: ReturnType<typeof rect>,
  minY: number,
  maxY: number,
  walk = true,
) {
  if (walk) city.colliders.push({ ...r, minY, maxY });
  city.solids.push({ ...r, minY, maxY });
}

/**
 * A brownstone at (x, z), its facade toward the street on the `facing` side in z.
 * Returns its width.
 */
export function placeRowHouse(
  city: City,
  type: RowHouseType,
  x: number,
  z: number,
  facing: 1 | -1,
) {
  const [w, h, d] = ROW_HOUSES[type];
  const r = rect(x, z, facing, -w / 2, w / 2, -d / 2, d / 2);
  // The stoops and the cornice stand proud of the wall: the box stops a little short.
  solid(city, rect(x, z, facing, -w / 2, w / 2, -d / 2, d / 2 - 0.9), 0, h);
  city.buildings.push({
    x,
    z,
    width: r.maxX - r.minX,
    depth: r.maxZ - r.minZ,
    height: h,
    kind: 'apartment',
    hollow: false,
    roof: h,
  });
  city.sceneryLots.push({ model: `ROW_${type}`, x, y: BASE, z, angle: facing > 0 ? 0 : Math.PI });
  return w;
}

/**
 * Slice of the Bay at (x, z), its shop front toward `facing`. The pizzeria fills the left
 * half of the ground floor (seen from the street); the right half and the flats above are
 * closed. Its places come from the converted model's own measurements.
 */
export function buildPizzeria(city: City, x: number, z: number, facing: 1 | -1): Venue {
  const [w, h, d] = PIZZERIA_SIZE;
  const floor = BASE + 0.03,
    ceiling = BASE + 3.6;
  const box = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    minY: number,
    maxY: number,
    walk = true,
  ) => solid(city, rect(x, z, facing, minX, maxX, minZ, maxZ), minY, maxY, walk);
  // The closed half, the side and back walls, and the flats over the shop.
  box(0.01, w / 2, -d / 2, d / 2 - 0.9, 0, h);
  box(-w / 2, -4.72, -d / 2, d / 2 - 0.9, 0, h);
  box(-4.72, 0.01, -d / 2, -6.43, 0, h);
  box(-4.72, 0.01, -6.43, 9.45, ceiling, h, false);
  // The shop front: glass either side of the double door.
  box(-4.72, -3.16, 9.22, 9.45, 0, ceiling);
  box(-1.53, 0.01, 9.22, 9.45, 0, ceiling);
  box(-3.16, -1.53, 9.22, 9.45, BASE + 2.45, ceiling, false);
  // The counter and the drinks fridge, the kitchen behind them, and the booths.
  box(-4.72, -1.96, 1.79, 2.7, 0, BASE + 1.6);
  box(-0.97, 0.01, 0, 2.85, 0, BASE + 2.42);
  box(-4.7, -3.68, -6.43, -3.66, 0, BASE + 1.3);
  box(-4.68, -3.71, -3.6, -0.14, 0, BASE + 1.84);
  box(-0.97, 0.01, -6.43, -0.2, 0, BASE + 2.75);
  box(-4.69, -3.22, 4.65, 9.22, 0, BASE + 1.2);
  box(-1.48, 0.01, 4.68, 9.22, 0, BASE + 1.2);
  const interior = rect(x, z, facing, -4.72, 0.01, -6.43, 9.22);
  city.surfaces.add({ ...interior, y: floor });
  city.rooms.push({ ...interior, floor, ceiling });
  const outer = rect(x, z, facing, -w / 2, w / 2, -d / 2, d / 2);
  city.buildings.push({
    x,
    z,
    width: outer.maxX - outer.minX,
    depth: outer.maxZ - outer.minZ,
    height: h,
    kind: 'store',
    hollow: true,
    roof: h,
  });
  city.sceneryLots.push({ model: 'PIZZERIA', x, y: BASE, z, angle: facing > 0 ? 0 : Math.PI });
  const at = (lx: number, lz: number, y = floor) => ({ ...toWorld(x, z, facing, lx, lz), y });
  return {
    id: 'pizzeria-bay',
    kind: 'pizzeria',
    name: 'SLICE OF THE BAY',
    ...toWorld(x, z, facing, -2.35, d / 2 + 2),
    door: at(-2.35, 10.2),
    interior: { ...interior, floor, ceiling },
    staff: [{ role: 'clerk', ...at(-3.3, 1.05), angle: facing > 0 ? Math.PI : 0 }],
    counter: at(-3.3, 3.4),
  };
}

/**
 * A named part of a converted building (SHELL, INTERIOR, DOOR…). The glTF loader numbers
 * names that repeat in one file (the lookout's SHELL_1 after the cabin's SHELL).
 */
function partOf(model: THREE.Object3D, name: string) {
  return model.children.find((child) => child.name.replace(/_\d+$/, '') === name) ?? null;
}

/** A converted model's parts, ready to copy into place. */
interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
}
function partsOf(model: THREE.Object3D) {
  model.updateMatrixWorld(true);
  const inverse = model.matrixWorld.clone().invert();
  const parts: Part[] = [];
  model.traverse((object) => {
    if (object instanceof THREE.Mesh)
      parts.push({
        geometry: object.geometry,
        material: object.material as THREE.Material,
        matrix: inverse.clone().multiply(object.matrixWorld),
      });
  });
  return parts;
}

/**
 * Put the converted models on their lots. Row houses and the outsides of the houses (and
 * their gardens) are merged by surface across the city; the pizzeria keeps its own meshes,
 * and its fittings and each house's furnishings are drawn only from nearby. Returns each
 * house's front door leaf, by lot, for the owner to open.
 */
export function dressScenery(city: City, models: Map<string, THREE.Object3D>) {
  const doors = new Map<string, THREE.Object3D>();
  const merged = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const shadows = new Map<string, THREE.BufferGeometry[]>();
  const place = new THREE.Matrix4(),
    turn = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    one = new THREE.Vector3(1, 1, 1);
  const missing = new Set<string>();
  for (const lot of city.sceneryLots) {
    const model = models.get(lot.model);
    if (!model) {
      missing.add(lot.model);
      continue;
    }
    place.compose(
      new THREE.Vector3(lot.x, lot.y, lot.z),
      turn.setFromAxisAngle(up, lot.angle),
      one,
    );
    if (lot.model === 'PIZZERIA') {
      const copy = model.clone();
      copy.applyMatrix4(place);
      copy.traverse((object) => {
        if (object instanceof THREE.Mesh) object.castShadow = object.receiveShadow = true;
      });
      const inside = copy.getObjectByName('INTERIOR');
      // The shell keeps the sun out; the fittings under its ceiling need cast no shadow.
      inside?.traverse((object) => {
        if (object instanceof THREE.Mesh) object.castShadow = false;
      });
      if (inside) city.nearby.push({ object: inside, x: lot.x, z: lot.z, range: 70 });
      city.scene.add(copy);
      continue;
    }
    let parts = model;
    if (lot.model === 'HOUSE' || lot.model === 'CABIN' || lot.model === 'LOOKOUT') {
      // Furnishings: their own copy per building, drawn within 50 m.
      const inside = partOf(model, 'INTERIOR')!.clone();
      inside.applyMatrix4(place);
      inside.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = false;
          object.receiveShadow = true;
        }
      });
      city.scene.add(inside);
      city.nearby.push({ object: inside, x: lot.x, z: lot.z, range: 50 });
      // A house's front door opens for its owner; the cabin's stands open.
      const leaf = partOf(model, lot.model === 'HOUSE' ? 'FRONT_DOOR' : 'DOOR');
      if (leaf) {
        const door = leaf.clone();
        door.applyMatrix4(place);
        if (lot.model === 'CABIN') door.rotation.y += Math.PI / 2;
        door.traverse((object) => {
          if (object instanceof THREE.Mesh) object.castShadow = object.receiveShadow = true;
        });
        city.scene.add(door);
        if (lot.home) doors.set(lot.home, door);
      }
      // The shell (and a house's garden) join the merged scenery below.
      parts = new THREE.Group();
      for (const name of ['SHELL', 'GARDEN']) {
        const part = partOf(model, name);
        if (part) parts.add(part.clone());
      }
    }
    const cell = `${Math.floor(lot.x / SHADOW_CHUNK)},${Math.floor(lot.z / SHADOW_CHUNK)}`;
    for (const part of partsOf(parts)) {
      const geometry = part.geometry.clone().applyMatrix4(place.clone().multiply(part.matrix));
      if (!merged.has(part.material)) merged.set(part.material, []);
      merged.get(part.material)!.push(geometry);
      // Glass and leaves cast no solid shadow.
      const surface = part.material as THREE.MeshStandardMaterial;
      if (surface.transparent || surface.alphaTest > 0) continue;
      const caster = new THREE.BufferGeometry();
      caster.setAttribute('position', geometry.getAttribute('position'));
      if (geometry.index) caster.setIndex(geometry.index);
      if (!shadows.has(cell)) shadows.set(cell, []);
      shadows.get(cell)!.push(caster);
    }
  }
  for (const [material, geometries] of merged) {
    const geometry = mergeGeometries(geometries);
    geometries.forEach((g) => g.dispose());
    if (!geometry) continue;
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `Scenery • ${material.name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    const map = (material as THREE.MeshStandardMaterial).map;
    if (map) map.anisotropy = 4;
    city.scene.add(mesh);
  }
  for (const [key, geometries] of shadows) {
    const geometry = mergeGeometries(geometries);
    if (!geometry) continue;
    geometry.computeBoundingSphere();
    const caster = shadowOnly(new THREE.Mesh(geometry, SHADOW_PROXY));
    caster.name = `Row house shadows ${key}`;
    caster.matrixAutoUpdate = false;
    city.scene.add(caster);
    const [cx, cz] = key.split(',').map(Number);
    city.shadowCasters.push({
      mesh: caster,
      x: (cx! + 0.5) * SHADOW_CHUNK,
      z: (cz! + 0.5) * SHADOW_CHUNK,
    });
  }
  if (missing.size) console.warn(`Scenery models missing: ${[...missing].join(', ')}`);
  return doors;
}
