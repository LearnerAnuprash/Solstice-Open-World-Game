import * as THREE from 'three';
import type { City } from './City.js';
import type { Position2D } from '../core/types.js';
import { WILDS_LAYOUT } from './WildsLayout.js';
import { CORE, SNOW_LINE, VILLAGES, biomeAt, terrainHeight } from './Terrain.js';
import { seededRandom } from '../core/math.js';
import { onStrip } from '../../shared/airport.js';

/**
 * The backcountry, from the supplied Vegetation pack: a log cabin out in the Southern Downs
 * and a fire lookout on a rise in the forest past Pine Hollow, each in a stand of the pack's
 * trees, and its trees, rocks, logs and brush through the forests, the farmland and up the
 * Kestrel Peaks (dusted with snow up high). Laid out with the city on its own random
 * numbers; drawn once the models load, a few draws for all of it (see `WildPlants`).
 */

/** One scattered plant, rock or log: a model of the pack's PLANTS (see prepare-scenery). */
export interface WildPiece {
  model: string;
  x: number;
  y: number;
  z: number;
  angle: number;
  scale: number;
}
type Point = { x: number; y: number; z: number };
/** The cabin or the lookout: where it stands and where to rest in it. */
export interface WildSite {
  kind: 'cabin' | 'lookout';
  name: string;
  x: number;
  y: number;
  z: number;
  bed: Point;
}

const GREEN_TREES = ['TREE_03', 'TREE_04', 'TREE_05', 'TREE_06', 'TREE_07', 'TREE_09'];
const SNOW_TREES = GREEN_TREES.map((name) => `SNOW${name}`);
const ROCKS = [
  'ROCK_00',
  'ROCK_02',
  'ROCK_03',
  'ROCK_04',
  'ROCK_05',
  'ROCK_06',
  'ROCK_07',
  'ROCK_09',
  'ROCK_10',
];
const SNOW_ROCKS = [
  'SNOWROCK_02',
  'SNOWROCK_03',
  'SNOWROCK_04',
  'SNOWROCK_06',
  'SNOWROCK_09',
  'SNOWROCK_10',
];
const LOGS = ['LOG_1', 'LOG_2', 'LOG_3', 'STUMP'];
const SNOW_LOGS = ['SNOWLOG_1', 'SNOWLOG_2', 'SNOWSTUMP'];
const BRUSH = ['BUSH_1', 'GRASS_5', 'GRASS_7'];
/** Each rock's footprint (m, unscaled): solid for walkers and cars when big enough. */
const ROCK_SIZE: Record<string, [number, number]> = {
  ROCK_00: [4.4, 4.2],
  ROCK_02: [11.3, 9.8],
  ROCK_03: [8.6, 9.3],
  ROCK_04: [5.5, 6.2],
  ROCK_05: [3.3, 2.7],
  ROCK_06: [4.7, 3.1],
  ROCK_07: [2.4, 1.6],
  ROCK_09: [14.1, 8.7],
  ROCK_10: [6.6, 4.6],
};
/**
 * One photo covers a rock the size of a van, so near to, it is a blur. Within a few steps the
 * relief of a real rock face is laid over it from three sides, coarse and then fine: it turns
 * the light, and darkens the cracks.
 */
function roughHew(material: THREE.Material, grain: THREE.Texture) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D grain;
         // Relief at a place, as a lean of the surface (xyz) and how deep in a crack it is (w).
         vec4 hewn(vec3 at, vec3 facing) {
           vec3 x = texture2D(grain, at.zy).xyz * 2.0 - 1.0,
             y = texture2D(grain, at.xz).xyz * 2.0 - 1.0,
             z = texture2D(grain, at.xy).xyz * 2.0 - 1.0;
           vec3 lean = vec3(0.0, x.y, x.x) * facing.x + vec3(y.x, 0.0, y.y) * facing.y
             + vec3(z.x, z.y, 0.0) * facing.z;
           return vec4(lean, 1.0 - dot(vec3(x.z, y.z, z.z), facing));
         }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         float nearness = 1.0 - smoothstep(14.0, 38.0, length(vViewPosition));
         if (nearness > 0.0) {
           vec3 place = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
           vec3 face = (vec4(normal, 0.0) * viewMatrix).xyz;
           vec3 facing = pow(abs(face), vec3(4.0));
           facing /= facing.x + facing.y + facing.z;
           vec4 cut = hewn(place * 0.42, facing) + hewn(place * 1.7 + 3.1, facing) * 0.6;
           normal = normalize(normal + (viewMatrix * vec4(cut.xyz, 0.0)).xyz * nearness * 0.75);
           diffuseColor.rgb *= mix(1.0, clamp(1.16 - cut.w * 1.5, 0.45, 1.2), nearness);
         }`,
      );
  };
}
/** How far away each kind is still drawn (m), and where trees switch to their light build. */
export const WILD_RANGE = { tree: 650, rock: 520, log: 220, brush: 120, treeDetail: 140 };
export const wildKind = (model: string) =>
  /TREE/.test(model)
    ? 'tree'
    : /ROCK/.test(model)
      ? 'rock'
      : /LOG|STUMP/.test(model)
        ? 'log'
        : 'brush';

type NearRoad = (x: number, z: number, clearance: number) => boolean;

/** How uneven the ground is under a square of side 2·half: the highest less the lowest. */
function unevenness(x: number, z: number, half: number) {
  let low = Infinity,
    high = -Infinity;
  for (const dx of [-half, 0, half])
    for (const dz of [-half, 0, half]) {
      const y = terrainHeight(x + dx, z + dz);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  return { low, high, spread: high - low };
}

/**
 * The best spot near `target` within `radius`: level enough under a `half`-wide square,
 * off the roads and clear of villages and anything reserved, scored by `score`.
 */
function findSite(
  city: City,
  nearRoad: NearRoad,
  target: Position2D,
  radius: number,
  half: number,
  allow: (x: number, z: number) => boolean,
  score: (x: number, z: number, y: number, r: number) => number,
) {
  let best: { x: number; z: number; score: number } | null = null;
  for (let r = 0; r <= radius; r += 12)
    for (let a = 0; a < Math.PI * 2; a += 12 / Math.max(r, 12)) {
      const x = target.x + Math.cos(a) * r,
        z = target.z + Math.sin(a) * r;
      if (!allow(x, z) || nearRoad(x, z, half + 18)) continue;
      if (VILLAGES.some((v) => Math.hypot(v.x - x, v.z - z) < 220)) continue;
      if (city.reserved.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + half + 10)) continue;
      const ground = unevenness(x, z, half);
      if (ground.spread > 1.2) continue;
      const value = score(x, z, ground.high, r) - ground.spread * 6;
      if (!best || value > best.score) best = { x, z, score: value };
    }
  return best ?? { x: target.x, z: target.z, score: 0 };
}

/** A box in a site's frame (no turn: the buildings stand square to the map). */
function put(
  city: City,
  x: number,
  y: number,
  z: number,
  box: readonly number[],
  minY: number,
  maxY: number,
) {
  const rect = { minX: x + box[0]!, maxX: x + box[1]!, minZ: z + box[2]!, maxZ: z + box[3]! };
  city.colliders.push({ ...rect, minY: y + minY, maxY: y + maxY });
  city.solids.push({ ...rect, minY: y + minY, maxY: y + maxY });
}

/** A stone footing under a building whose ground falls away beneath it. */
function footing(city: City, x: number, y: number, z: number, w: number, d: number) {
  const low = unevenness(x, z, Math.max(w, d) / 2).low;
  if (y - low < 0.1) return;
  city.box(x, (y + low) / 2 - 0.5, z, w, y - low + 1, d, city.materials.planks);
}

/** The log cabin, its door left open: a porch, one room, a bed and a stove. */
function buildCabin(city: City, x: number, z: number): WildSite {
  const L = WILDS_LAYOUT.cabin;
  const y = unevenness(x, z, 4.2).high - 0.05;
  city.clearPlants(x, z, 9);
  city.reserved.push({ x, z, radius: 12 });
  footing(city, x, y, z, 8.1, 5.9);
  for (const wall of L.walls) put(city, x, y, z, wall, wall[4], wall[5]);
  const floor = L.door[4];
  city.surfaces.add({
    minX: x + L.size[0],
    maxX: x + L.size[1],
    minZ: z + L.size[2],
    maxZ: z + L.size[3],
    y: y + floor,
  });
  put(city, x, y, z, L.bed, L.bed[4], L.bed[5] - 0.45);
  put(city, x, y, z, L.stove, L.stove[4], floor + 1);
  // The room keeps the camera under the roof.
  city.rooms.push({
    minX: x - 1.5,
    maxX: x + 3.5,
    minZ: z - 2.25,
    maxZ: z + 2.25,
    floor: y + floor,
    ceiling: y + 3.1,
  });
  city.buildings.push({ x, z, width: 7.9, depth: 5.5, height: 4, kind: 'house', hollow: true });
  city.sceneryLots.push({ model: 'CABIN', x, y, z, angle: 0 });
  return {
    kind: 'cabin',
    name: 'Hollis Creek Cabin',
    x,
    y,
    z,
    bed: { x: x + (L.bed[0] + L.bed[1]) / 2, y: y + floor, z: z + (L.bed[2] + L.bed[3]) / 2 },
  };
}

/** The fire lookout: legs, the stairs (a lift to the deck), the railed deck and the room. */
function buildLookout(city: City, x: number, z: number): WildSite {
  const L = WILDS_LAYOUT.lookout;
  const y = unevenness(x, z, 6).low;
  city.clearPlants(x, z, 13);
  city.reserved.push({ x, z, radius: 16 });
  for (const leg of L.legs)
    put(
      city,
      x,
      y,
      z,
      [leg[0] - 0.05, leg[1] + 0.05, leg[2] - 0.05, leg[3] + 0.05],
      0,
      L.floorY - 0.4,
    );
  put(city, x, y, z, L.stairFoot, 0, 2.4);
  const [dx0, dx1, dz0, dz1] = L.deck;
  const top = L.floorY;
  city.surfaces.add({ minX: x + dx0, maxX: x + dx1, minZ: z + dz0, maxZ: z + dz1, y: y + top });
  city.solids.push({
    minX: x + dx0,
    maxX: x + dx1,
    minZ: z + dz0,
    maxZ: z + dz1,
    minY: y + top - 0.3,
    maxY: y + top,
  });
  // The railing round the deck.
  for (const rail of [
    [dx0, dx1, dz0, dz0 + 0.1],
    [dx0, dx1, dz1 - 0.1, dz1],
    [dx0, dx0 + 0.1, dz0, dz1],
    [dx1 - 0.1, dx1, dz0, dz1],
  ])
    put(city, x, y, z, rail, top, top + 1.1);
  for (const wall of L.walls) put(city, x, y, z, wall, wall[4], wall[5]);
  const [rx0, rx1, rz0, rz1] = L.room;
  city.rooms.push({
    minX: x + rx0,
    maxX: x + rx1,
    minZ: z + rz0,
    maxZ: z + rz1,
    floor: y + top,
    ceiling: y + top + 2.7,
  });
  city.buildings.push({
    x,
    z,
    width: 11.6,
    depth: 9.2,
    height: L.height,
    kind: 'tower',
    hollow: true,
  });
  // Up the stairs and down again: they climb the +x side from its foot to the deck.
  const [, fx1, fz0, fz1] = L.stairFoot;
  city.lifts.push({
    // At the foot of the stairs, on the slope where it rises.
    bottom: {
      x: x + fx1 + 0.9,
      y: city.groundAt(x + fx1 + 0.9, z + (fz0 + fz1) / 2, y + 1),
      z: z + (fz0 + fz1) / 2,
      angle: Math.PI / 2,
    },
    top: {
      x: x + (L.door[0] + L.door[1]) / 2,
      y: y + top,
      z: z + (L.door[2] + dz1) / 2 + 0.2,
      angle: 0,
    },
    name: 'lookout stairs',
    prompts: { up: 'Climb the stairs to the lookout', down: 'Take the stairs down' },
  });
  city.sceneryLots.push({ model: 'LOOKOUT', x, y, z, angle: 0 });
  return {
    kind: 'lookout',
    name: 'Ember Ridge Lookout',
    x,
    y,
    z,
    bed: { x: x + (L.bed[0] + L.bed[1]) / 2, y: y + top, z: z + (L.bed[2] + L.bed[3]) / 2 },
  };
}

/**
 * Lay out the backcountry: the two buildings, then everything scattered, on its own random
 * numbers (the city's sequence is left alone, so nothing else moves).
 */
export function buildBackcountry(city: City, nearRoad: NearRoad) {
  const rng = seededRandom(9157);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)]!;
  // The cabin: out in the Southern Downs, level ground within reach of a road.
  const cabinSpot = findSite(
    city,
    nearRoad,
    { x: 220, z: 2620 },
    320,
    5,
    (x, z) => biomeAt({ x, z }) === 'countryside',
    (x, z, _y, r) => -r * 0.02 + (nearRoad(x, z, 160) ? 6 : 0),
  );
  const cabin = buildCabin(city, cabinSpot.x, cabinSpot.z);
  // The lookout: the highest level rise in the woods west of Pine Hollow.
  const towerSpot = findSite(
    city,
    nearRoad,
    { x: 760, z: -1130 },
    300,
    6.5,
    (x, z) => biomeAt({ x, z }) === 'forest',
    (_x, _z, y, r) => y - r * 0.03,
  );
  const lookout = buildLookout(city, towerSpot.x, towerSpot.z);
  city.wildSites.push(cabin, lookout);

  const taken = (x: number, z: number, clear: number) =>
    nearRoad(x, z, clear) ||
    VILLAGES.some((v) => Math.hypot(v.x - x, v.z - z) < 150) ||
    city.reserved.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius) ||
    city.wildSites.some((s) => Math.hypot(s.x - x, s.z - z) < 11);
  const place = (model: string, x: number, z: number, scale: number) => {
    const kind = wildKind(model);
    // Online the server walks the village creatures round the walls in shared/npcs.ts:
    // no boulder big enough to stop them goes near a village.
    if (kind === 'rock') {
      const [w, d] = ROCK_SIZE[model] ?? [2, 2];
      if (
        (Math.min(w, d) * scale) / 2 - 0.3 > 0.6 &&
        VILLAGES.some((v) => Math.hypot(v.x - x, v.z - z) < 270)
      )
        return;
    }
    // The bush strip is kept clear, and so is the way in to it from both ends.
    if (onStrip(x, z)) {
      // The turn it would have had, so that nothing after it moves.
      rng();
      return;
    }
    // Seated on the lowest ground under it, so nothing floats on a slope: rocks sunk in.
    const reach =
      kind === 'rock' ? ((ROCK_SIZE[model]?.[0] ?? 2) * scale) / 2.5 : kind === 'tree' ? 0.5 : 1.2;
    let y = terrainHeight(x, z);
    for (const [dx, dz] of [
      [reach, 0],
      [-reach, 0],
      [0, reach],
      [0, -reach],
      // A rock is as wide at its corners, whichever of them points downhill.
      ...(kind === 'rock'
        ? ([
            [reach, reach],
            [reach, -reach],
            [-reach, reach],
            [-reach, -reach],
          ] as const)
        : []),
    ] as const)
      y = Math.min(y, terrainHeight(x + dx, z + dz));
    city.wildPieces.push({
      model,
      x,
      y: kind === 'rock' ? y - 0.3 * scale : y - 0.05,
      z,
      angle: rng() * Math.PI * 2,
      scale,
    });
    if (kind === 'tree') {
      const r = 0.32 * scale;
      city.colliders.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
    } else if (kind === 'rock') {
      const [w, d] = ROCK_SIZE[model] ?? [2, 2];
      const half = (Math.min(w, d) * scale) / 2 - 0.3;
      if (half > 0.6)
        city.colliders.push({ minX: x - half, maxX: x + half, minZ: z - half, maxZ: z + half });
    }
  };
  // A stand of trees round each building, a clearing at its door.
  const grove = (site: WildSite, trees: number, inner: number, outer: number) => {
    for (let i = 0; i < trees * 3; i++) {
      const a = rng() * Math.PI * 2,
        r = inner + Math.sqrt(rng()) * (outer - inner);
      const x = site.x + Math.cos(a) * r,
        z = site.z + Math.sin(a) * r;
      if (nearRoad(x, z, 9)) continue;
      const roll = rng();
      if (roll < 0.45) place(pick(GREEN_TREES), x, z, 0.75 + rng() * 0.45);
      else if (roll < 0.62) place(pick(ROCKS.slice(4)), x, z, 0.5 + rng() * 0.6);
      else if (roll < 0.76) place(pick(LOGS), x, z, 0.7 + rng() * 0.4);
      else place(pick(BRUSH), x, z, 0.8 + rng() * 0.5);
    }
  };
  grove(cabin, 70, 14, 75);
  grove(lookout, 80, 16, 85);
  // Across the region and beyond: by biome and, in the peaks, by height.
  const step = 34;
  for (let gx = CORE.minX; gx < 3800; gx += step)
    for (let gz = -3500; gz < 3050; gz += step) {
      const x = gx + rng() * step,
        z = gz + rng() * step;
      const roll = rng(),
        size = rng();
      const biome = biomeAt({ x, z });
      if (biome === 'city' || biome === 'desert') continue;
      if (taken(x, z, 12)) continue;
      const y = terrainHeight(x, z);
      if (biome === 'forest') {
        if (roll < 0.1) place(pick(GREEN_TREES), x, z, 0.75 + size * 0.5);
        else if (roll < 0.2) place(pick(ROCKS), x, z, 0.35 + size * 0.5);
        else if (roll < 0.32) place(pick(LOGS), x, z, 0.7 + size * 0.5);
        else if (roll < 0.5) place(pick(BRUSH), x, z, 0.8 + size * 0.6);
      } else if (biome === 'mountains' || biome === 'highlands') {
        const snowy = y > SNOW_LINE - 70;
        if (y > SNOW_LINE + 120) {
          if (roll < 0.08) place(pick(SNOW_ROCKS), x, z, 0.4 + size * 0.7);
        } else if (roll < 0.09)
          place(pick(snowy ? SNOW_TREES : GREEN_TREES), x, z, 0.7 + size * 0.5);
        else if (roll < 0.17) place(pick(snowy ? SNOW_ROCKS : ROCKS), x, z, 0.35 + size * 0.6);
        else if (roll < 0.21) place(pick(snowy ? SNOW_LOGS : LOGS), x, z, 0.7 + size * 0.4);
      } else if (biome === 'countryside') {
        if (roll < 0.035) place(pick(GREEN_TREES), x, z, 0.8 + size * 0.45);
        else if (roll < 0.075) place(pick(ROCKS.slice(4)), x, z, 0.35 + size * 0.5);
        else if (roll < 0.09) place(pick(LOGS), x, z, 0.7 + size * 0.4);
      }
    }
}

/**
 * The scattered pieces, drawn with one BatchedMesh per surface: each piece is an instance
 * in every batch its model has a surface in. Every few steps the player takes, pieces out
 * of range are hidden and trees switch between their full and light builds.
 */
export class WildPlants {
  private readonly batches: {
    mesh: THREE.BatchedMesh;
    /** Per piece (index into `pieces`): its instance here, or -1. */
    instances: Int32Array;
    /** Per model: its full and its light geometry here. */
    geometries: Map<string, { near: number; far: number }>;
  }[] = [];
  private readonly lod: Uint8Array;
  private readonly shown: Uint8Array;
  constructor(
    scene: THREE.Scene,
    private readonly pieces: readonly WildPiece[],
    models: Map<string, THREE.Object3D>,
    /** Close-up relief for the rocks. */
    grain: THREE.Texture | null = null,
  ) {
    this.lod = new Uint8Array(pieces.length);
    this.shown = new Uint8Array(pieces.length).fill(2);
    // Each surface's geometries, by model (and its light `_FAR` build).
    const bySurface = new Map<THREE.Material, Map<string, THREE.BufferGeometry>>();
    const used = new Set(pieces.map((piece) => piece.model));
    for (const model of used)
      for (const name of [model, `${model}_FAR`]) {
        const node = models.get(name);
        node?.traverse((object) => {
          if (!(object instanceof THREE.Mesh)) return;
          const material = object.material as THREE.Material;
          if (!bySurface.has(material)) bySurface.set(material, new Map());
          bySurface.get(material)!.set(name, object.geometry as THREE.BufferGeometry);
        });
      }
    const matrix = new THREE.Matrix4(),
      turn = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0);
    for (const [material, geometries] of bySurface) {
      if (grain && material.name === 'Rocks') roughHew(material, grain);
      let vertices = 0,
        indices = 0;
      for (const geometry of geometries.values()) {
        vertices += geometry.attributes.position!.count;
        indices += geometry.index?.count ?? 0;
      }
      const members = pieces
        .map((piece, i) => (geometries.has(piece.model) ? i : -1))
        .filter((i) => i >= 0);
      if (!members.length) continue;
      const mesh = new THREE.BatchedMesh(members.length, vertices, indices, material);
      mesh.name = `Wilds • ${material.name}`;
      const ids = new Map<string, { near: number; far: number }>();
      for (const [name, geometry] of geometries) {
        const base = name.replace(/_FAR$/, '');
        const entry = ids.get(base) ?? { near: -1, far: -1 };
        const id = mesh.addGeometry(geometry);
        if (name.endsWith('_FAR')) entry.far = id;
        else entry.near = id;
        ids.set(base, entry);
      }
      for (const entry of ids.values()) if (entry.far < 0) entry.far = entry.near;
      const instances = new Int32Array(pieces.length).fill(-1);
      for (const i of members) {
        const piece = pieces[i]!;
        const entry = ids.get(piece.model)!;
        if (entry.near < 0) continue;
        const instance = mesh.addInstance(entry.near);
        matrix.compose(
          new THREE.Vector3(piece.x, piece.y, piece.z),
          turn.setFromAxisAngle(up, piece.angle),
          new THREE.Vector3(piece.scale, piece.scale, piece.scale),
        );
        mesh.setMatrixAt(instance, matrix);
        mesh.setVisibleAt(instance, false);
        instances[i] = instance;
      }
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      this.batches.push({ mesh, instances, geometries: ids });
    }
  }
  /** Show what is in range of `focus`, trees near it in full. */
  show(focus: Position2D) {
    const { pieces, lod, shown } = this;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]!;
      const kind = wildKind(piece.model);
      const d = Math.hypot(piece.x - focus.x, piece.z - focus.z);
      const visible =
        d < WILD_RANGE[kind] * (kind === 'rock' ? Math.min(1.6, 0.6 + piece.scale) : 1) ? 1 : 0;
      const near = kind === 'tree' && d < WILD_RANGE.treeDetail ? 0 : 1;
      if (visible === shown[i] && (!visible || near === lod[i])) continue;
      for (const batch of this.batches) {
        const instance = batch.instances[i]!;
        if (instance < 0) continue;
        if (visible !== shown[i]) batch.mesh.setVisibleAt(instance, visible === 1);
        if (visible && near !== lod[i]) {
          const ids = batch.geometries.get(piece.model)!;
          batch.mesh.setGeometryIdAt(instance, near === 0 ? ids.near : ids.far);
        }
      }
      shown[i] = visible;
      if (visible) lod[i] = near;
    }
  }
  get draws() {
    return this.batches.length;
  }
}
