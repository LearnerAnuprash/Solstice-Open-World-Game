import { onStrip } from '../../shared/airport.js';
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { plantField } from './Crops.js';
import { buildDuelRing } from './DuelRing.js';
import { Fairground } from './fair/Fairground.js';
import type { City } from './City.js';
import {
  WORLD,
  CORE,
  VILLAGES,
  PASSES,
  SNOW_LINE,
  terrainHeight,
  roadSamples,
  biomeAt,
} from './Terrain.js';
import { SUBURB } from '../../shared/homes.js';
import { SOUTH_LOOP, TRACKS, trackLine } from '../../shared/race.js';
import { paintGround } from './GroundPaint.js';
import { buildRaceTracks, inBridgeSpan, underCave } from './RaceTrack.js';
import { buildSuburb } from './Suburb.js';
import { PRISM } from './Architecture.js';
import { seededRandom } from '../core/math.js';
import { buildGunStall } from './Venues.js';
import type { Species } from './Vegetation.js';
import { buildAirport } from './Airport.js';
import { buildBackcountry } from './Backcountry.js';

/** Inside the region as it was first laid out (see CORE). */
const inCore = (x: number, z: number) =>
  x >= CORE.minX && x <= CORE.maxX && z >= CORE.minZ && z <= CORE.maxZ;

/**
 * A boulder a meter or so in radius: broken along a dozen planes, its edges worn round, the
 * faces pitted, and as solid below the ground as above it, so none shows a flat underside
 * on a slope. The photographed rock face is laid on each side straight, not wrapped.
 */
export function rockGeometry(seed: number) {
  const rng = seededRandom(seed);
  const toward = (y: number) => {
    const a = rng() * Math.PI * 2,
      flat = Math.sqrt(1 - y * y);
    return new THREE.Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat);
  };
  const planes = Array.from({ length: 13 }, (_, i) => ({
    normal: toward(-0.85 + (1.75 * (i + rng() * 0.6)) / 13),
    far: 0.74 + rng() * 0.24,
  }));
  const waves = Array.from({ length: 9 }, (_, i) => ({
    way: toward(rng() * 2 - 1).multiplyScalar(3 + i * 1.7),
    phase: rng() * 6.3,
    high: 0.034 / (1 + i * 0.32),
  }));
  const whole = mergeVertices(
    new THREE.IcosahedronGeometry(1, 5).deleteAttribute('uv').deleteAttribute('normal'),
    1e-3,
  );
  const position = whole.attributes.position!;
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).normalize();
    // How far out the nearest broken face is; high powers leave the edges only a little round.
    let near = 0;
    for (const { normal, far } of planes) near += Math.max(0, v.dot(normal) / far) ** 14;
    let r = Math.min(1.25, near ** (-1 / 14));
    for (const { way, phase, high } of waves) r += Math.sin(v.dot(way) + phase) * high;
    v.multiplyScalar(r);
    position.setXYZ(i, v.x, v.y * (v.y > 0 ? 0.8 : 1), v.z);
  }
  whole.computeVertexNormals();
  const geometry = whole.toNonIndexed();
  const corners = geometry.attributes.position!,
    uv = new Float32Array(corners.count * 2);
  const [a, b, c, n] = Array.from({ length: 4 }, () => new THREE.Vector3()) as [
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
  ];
  for (let i = 0; i < corners.count; i += 3) {
    a.fromBufferAttribute(corners, i);
    b.fromBufferAttribute(corners, i + 1);
    c.fromBufferAttribute(corners, i + 2);
    n.crossVectors(v.subVectors(b, a), c.clone().sub(a));
    const [x, y, z] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    [a, b, c].forEach((p, k) => {
      const [s, t] = y > x && y > z ? [p.x, p.z] : x > z ? [p.z, p.y] : [p.x, p.y];
      uv.set([s * 0.75, t * 0.75], (i + k) * 2);
    });
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // The batch's own mapping is for flat walls: on a round thing far out it is all noise.
  geometry.userData.keepUV = true;
  return geometry;
}

/** Pine Hollow's gunsmith: a stall by the road, its counter turned to face it. */
function villageGunsmith(city: City, x: number, z: number) {
  let nearest = { x, z: z + 1 },
    best = Infinity;
  for (const road of city.countryRoads)
    for (const p of road) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < best) [best, nearest] = [d, p];
    }
  const dx = nearest.x - x,
    dz = nearest.z - z;
  const facing =
    Math.abs(dx) > Math.abs(dz) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dz) };
  return buildGunStall(city, x, z, facing, 'HOLLOW GUNSMITH', 'gunshop-village');
}

/** Cells of the terrain grid along a side of one tile (16 m each, so about a kilometer). */
const TERRAIN_TILE = 64;

/**
 * The ground cut into tiles that share one set of vertices, so the camera skips the tiles
 * out of view: as one mesh, the whole region was drawn whatever the view.
 */
function terrainTiles(geometry: THREE.BufferGeometry, columns: number, rows: number) {
  const index = geometry.index;
  if (!index) return [geometry];
  const source = index.array;
  const position = geometry.attributes.position;
  const point = new THREE.Vector3();
  const tiles: THREE.BufferGeometry[] = [];
  for (let tz = 0; tz < rows; tz += TERRAIN_TILE)
    for (let tx = 0; tx < columns; tx += TERRAIN_TILE) {
      const w = Math.min(TERRAIN_TILE, columns - tx),
        h = Math.min(TERRAIN_TILE, rows - tz);
      // A plane's index lists each grid cell's two triangles (six entries) row by row.
      const indices = new Uint32Array(w * h * 6);
      for (let row = 0; row < h; row++) {
        const start = ((tz + row) * columns + tx) * 6;
        indices.set(source.subarray(start, start + w * 6), row * w * 6);
      }
      const bounds = new THREE.Box3();
      for (let iz = tz; iz <= tz + h; iz++)
        for (let ix = tx; ix <= tx + w; ix++)
          bounds.expandByPoint(point.fromBufferAttribute(position, iz * (columns + 1) + ix));
      const tile = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes))
        tile.setAttribute(name, attribute);
      tile.setIndex(new THREE.BufferAttribute(indices, 1));
      tile.boundingBox = bounds;
      tile.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
      tiles.push(tile);
    }
  return tiles;
}

/** A fence board, stretched from post to post. */
const BOARD = new THREE.BoxGeometry(1, 1, 1);

export function createRegion(city: City) {
  const width = WORLD.maxX - WORLD.minX,
    depth = WORLD.maxZ - WORLD.minZ;
  const geometry = new THREE.PlaneGeometry(width, depth, width / WORLD.step, depth / WORLD.step);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((WORLD.maxX + WORLD.minX) / 2, 0, (WORLD.maxZ + WORLD.minZ) / 2);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++)
    positions.setY(i, terrainHeight(positions.getX(i), positions.getZ(i)) - 0.04);
  paintGround(geometry);
  const terrainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  city.terrainMaterial = terrainMaterial;
  for (const tile of terrainTiles(geometry, width / WORLD.step, depth / WORLD.step)) {
    const mesh = new THREE.Mesh(tile, terrainMaterial);
    mesh.name = 'Terrain';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    city.scene.add(mesh);
  }

  const routes: (readonly (readonly number[])[])[] = [
    [
      [560, 0],
      [680, 0],
      [880, -180],
      [1200, -300],
      [1450, -620],
      [1050, -900],
      [1180, -1260],
      [1500, -1580],
      [1950, -1750],
      [2170, -1500],
    ],
    [
      [0, -560],
      [0, -700],
      [240, -950],
      [610, -1060],
      [1050, -900],
    ],
    // The southern loop, which the Sundust Run races round.
    SOUTH_LOOP,
    [
      [2170, -1500],
      [2220, -900],
      [2020, -400],
      [2150, 100],
      [1900, 560],
      [1700, 1000],
    ],
    // Solstice Heights avenue, continuing the city's 140 street east to the suburb.
    [
      [SUBURB.street.fromX, SUBURB.street.z],
      [(SUBURB.street.fromX + SUBURB.street.toX) / 2, SUBURB.street.z],
      [SUBURB.street.toX, SUBURB.street.z],
    ],
    [
      [-560, 560],
      [-560, 740],
      [-400, 1080],
      [-200, 1390],
      [280, 1600],
      [680, 1250],
    ],
  ];
  for (const route of routes) addRoad(city, roadSamples(route));
  // The mountain roads are laid after the old scenery (see below), but known from the
  // start so nothing is put down where they will run.
  const passes = PASSES.map((line) => roadSamples(line));
  const tracks = TRACKS.map((track) => trackLine(track));
  const alongPass = nearPoints(() => passes),
    alongTrack = nearPoints(() => tracks);
  // Nothing grows on the race tracks either, nor inside the hill over the cave.
  const onPass = (x: number, z: number, clearance: number) =>
    alongPass(x, z, clearance) || alongTrack(x, z, clearance) || underCave(x, z);
  buildSuburb(city);
  const nearRoad = nearPoints(() => city.countryRoads);
  for (const village of VILLAGES) {
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI * 2) / 12;
      const x = village.x + Math.cos(angle) * (85 + city.random() * 22);
      const z = village.z + Math.sin(angle) * (80 + city.random() * 25);
      if (nearRoad(x, z, 28)) continue;
      const civicZ = village.z + (village.x === 1050 ? 50 : 55);
      if (Math.abs(x - (village.x === 1050 ? 970 : village.x)) < 55 && Math.abs(z - civicZ) < 65)
        continue;
      const width = i % 3 === 0 ? 4 : 6,
        floors = i % 3 === 1 ? 2 : 1,
        scale = 1.45;
      city.villageLots.push({ x, z, width, floors, scale });
      city.buildings.push({
        x,
        z,
        width: width * scale,
        depth: 8 * scale,
        height: (floors * 3 + 5) * scale,
        kind: 'house',
      });
      city.colliders.push({
        minX: x - (width * scale) / 2,
        maxX: x + (width * scale) / 2,
        minZ: z - 4 * scale,
        maxZ: z + 4 * scale,
      });
      const crateX = x + (width / 2 + 1) * scale;
      city.colliders.push({
        minX: crateX - 0.6 * scale,
        maxX: crateX + 0.6 * scale,
        minZ: z + 2.4 * scale,
        maxZ: z + 3.6 * scale,
      });
      // The wagon and rear fence use the same collision world as city props.
      const wagonX = x + (width / 2 + 3) * scale;
      if ((city.villageLots.length - 1) % 3 === 0)
        city.colliders.push({
          minX: wagonX - 3.2 * scale,
          maxX: wagonX + scale,
          minZ: z - 2 * scale,
          maxZ: z,
        });
      city.colliders.push({
        minX: x - 4.8 * scale,
        maxX: x + 4.8 * scale,
        minZ: z - 6.2 * scale,
        maxZ: z - 5.8 * scale,
      });
      city.props.add('bin', x + 12, z + 9);
    }
  }
  city.landmark(970, -850, 'hospital');
  city.landmark(1700, 1055, 'school');
  city.venues.push(villageGunsmith(city, 1066, -888));
  countryside(city, nearRoad, onPass);
  // The original region is generated exactly as it always was: the same random numbers
  // in the same order, so its villages, forest and rocks stay where players know them
  // (and where the server's copy of the village walls expects them). Only what would sit
  // on a mountain road is left out, after its random numbers are drawn.
  const plant = (species: Species, x: number, z: number, scale: number) => {
    if (!onPass(x, z, 14)) city.plant(species, x, z, scale);
  };
  // Dense woodland: Pine Hollow is a real forest, not a scattering of trees.
  const coreWidth = CORE.maxX - CORE.minX,
    coreDepth = CORE.maxZ - CORE.minZ;
  for (let i = 0; i < 9000; i++) {
    const x = CORE.minX + 30 + city.random() * (coreWidth - 60),
      z = CORE.minZ + 30 + city.random() * (coreDepth - 60);
    if (biomeAt({ x, z }) !== 'forest' || nearRoad(x, z, 14)) continue;
    if (VILLAGES.some((v) => Math.hypot(x - v.x, z - v.z) < 145)) continue;
    const roll = city.random();
    if (roll < 0.7) plant('conifer', x, z, 0.75 + city.random() * 0.6);
    else if (roll < 0.85) plant('broadleaf', x, z, 0.8 + city.random() * 0.4);
    else plant('shrub', x, z, 0.8 + city.random() * 0.7);
  }
  const rocks = [0, 1, 2].map((seed) => rockGeometry(seed + 11));
  for (let i = 0; i < 1500; i++) {
    const x = CORE.minX + 30 + city.random() * (coreWidth - 60),
      z = CORE.minZ + 30 + city.random() * (coreDepth - 60);
    const biome = biomeAt({ x, z });
    if (biome === 'city' || VILLAGES.some((v) => Math.hypot(x - v.x, z - v.z) < 145)) continue;
    if (nearRoad(x, z, 18) || city.reserved.some((r) => Math.hypot(r.x - x, r.z - z) < r.radius))
      continue;
    const roll = city.random();
    if (biome === 'forest') {
      if (roll < 0.82) plant('conifer', x, z, 0.8 + city.random() * 0.55);
      else plant('broadleaf', x, z, 0.8 + city.random() * 0.4);
      if (city.random() > 0.5) plant('shrub', x + 3, z + 2, 0.8 + city.random() * 0.6);
    } else if (biome === 'countryside') {
      if (roll < 0.55) plant('broadleaf', x, z, 0.75 + city.random() * 0.5);
      else if (roll < 0.85) plant('shrub', x, z, 1 + city.random() * 0.8);
      else plant('conifer', x, z, 0.6 + city.random() * 0.3);
    } else if (biome === 'desert' && roll < 0.55) {
      if (roll < 0.3) plant('cactus', x, z, 0.8 + city.random() * 0.5);
      else plant('shrub', x, z, 0.6 + city.random() * 0.4);
    } else if (biome === 'highlands' && roll < 0.35) {
      plant('conifer', x, z, 0.6 + city.random() * 0.4);
    } else {
      const size = 1.2 + city.random() * 3.6;
      const turn = city.random() * 6;
      if (!onPass(x, z, 18) && !onStrip(x, z)) boulder(city, rocks[i % 3], x, z, size, turn);
    }
  }
  for (const road of passes) addRoad(city, road);
  tracks.forEach((line, i) => {
    city.raceTracks.push(line);
    // The ribbon starts clear of the loop's own, and stops for the broken bridge.
    const clear = line.filter((p) => !nearRoad(p.x, p.z, 7.5));
    const gap = clear.findIndex(inBridgeSpan);
    const pieces =
      TRACKS[i]!.id === 'bridge'
        ? [clear.slice(0, gap + 1), clear.slice(gap + clear.filter(inBridgeSpan).length - 1)]
        : [clear];
    for (const piece of pieces) layRoad(city, piece, city.materials.dirt, false);
  });
  const offRoad = (x: number, z: number, clearance: number) =>
    nearRoad(x, z, clearance) || alongTrack(x, z, clearance) || underCave(x, z);
  wilds(city, rocks, nearRoad);
  buildBackcountry(city, offRoad);
  buildRaceTracks(city, rocks);
  // Last of all, so that nothing already on the map moves for it.
  for (const road of buildAirport(city)) addRoad(city, roadSamples(road));
  buildDuelRing(city);
  city.fair = new Fairground(city);
}

/**
 * Whether a place is within a distance of any of the roads' center points: a grid of the
 * points, rebuilt whenever more road has been laid since.
 */
export function nearPoints(roads: () => { x: number; z: number }[][]) {
  const CELL = 64;
  const key = (cx: number, cz: number) => (cx + 1024) * 2048 + (cz + 1024);
  const grid = new Map<number, { x: number; z: number }[]>();
  let indexed = -1;
  return (x: number, z: number, clearance: number) => {
    const list = roads();
    let size = 0;
    for (const road of list) size += road.length;
    if (size !== indexed) {
      grid.clear();
      for (const road of list)
        for (const p of road) {
          const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
          let cell = grid.get(k);
          if (!cell) grid.set(k, (cell = []));
          cell.push(p);
        }
      indexed = size;
    }
    const reach = Math.ceil(clearance / CELL),
      cx = Math.floor(x / CELL),
      cz = Math.floor(z / CELL);
    for (let i = cx - reach; i <= cx + reach; i++)
      for (let j = cz - reach; j <= cz + reach; j++) {
        const cell = grid.get(key(i, j));
        if (cell) for (const p of cell) if (Math.hypot(p.x - x, p.z - z) < clearance) return true;
      }
    return false;
  };
}

/** Lay a country road on the terrain: a 12 m ribbon with a dashed center line. */
function addRoad(city: City, samples: { x: number; z: number }[]) {
  city.countryRoads.push(samples);
  layRoad(city, samples, city.materials.countryRoad, true);
}
/** The ribbon itself, in asphalt or dirt. */
function layRoad(
  city: City,
  samples: { x: number; z: number }[],
  surface: THREE.Material,
  dashed: boolean,
) {
  const vertices: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  let travelled = 0;
  samples.forEach((p, i) => {
    const prev = samples[Math.max(0, i - 1)],
      next = samples[Math.min(samples.length - 1, i + 1)];
    const angle = Math.atan2(next.x - prev.x, next.z - prev.z);
    if (i) travelled += Math.hypot(p.x - samples[i - 1].x, p.z - samples[i - 1].z);
    for (const side of [-1, 1]) {
      const x = p.x + Math.cos(angle) * 6 * side,
        z = p.z - Math.sin(angle) * 6 * side;
      vertices.push(x, terrainHeight(x, z) + 0.06, z);
      uvs.push(side, travelled / 6);
    }
    if (i < samples.length - 1) {
      const n = i * 2;
      indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
    if (dashed && i % 4 === 0) {
      city.box(
        p.x,
        terrainHeight(p.x, p.z) + 0.1,
        p.z,
        0.16,
        0.04,
        3,
        city.materials.yellow,
        angle,
      );
    }
  });
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  road.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  road.setIndex(indices);
  road.computeVertexNormals();
  const roadMesh = new THREE.Mesh(road, surface);
  roadMesh.receiveShadow = true;
  city.scene.add(roadMesh);
}

/** A rock on the ground, half sunk, that walkers and cars go round. */
function boulder(
  city: City,
  geometry: THREE.BufferGeometry,
  x: number,
  z: number,
  size: number,
  turn: number,
  batch = city.batch,
) {
  const y = terrainHeight(x, z);
  batch.add(
    geometry,
    city.materials.rock,
    x,
    y + size * 0.15,
    z,
    size,
    size * 0.8,
    size * 1.1,
    turn,
  );
  city.colliders.push({
    minX: x - size * 0.75,
    maxX: x + size * 0.75,
    minZ: z - size * 0.75,
    maxZ: z + size * 0.75,
  });
}

/**
 * The land beyond the first region, with its own random numbers: pine forest up the
 * valleys of the Kestrel Peaks and the Ironspine Range below the tree line, scree and
 * boulders above it, cactus and scrub among the Red Mesa buttes, and the Kestrel Lookout
 * at the top of the pass.
 */
function wilds(
  city: City,
  rocks: THREE.BufferGeometry[],
  nearRoad: (x: number, z: number, clearance: number) => boolean,
) {
  const rng = seededRandom(7331);
  const slope = (x: number, z: number) =>
    Math.hypot(
      terrainHeight(x + 4, z) - terrainHeight(x - 4, z),
      terrainHeight(x, z + 4) - terrainHeight(x, z - 4),
    ) / 8;
  for (let i = 0; i < 16000; i++) {
    const x = CORE.minX + 40 + rng() * (WORLD.maxX - CORE.minX - 80),
      z = WORLD.minZ + 40 + rng() * (WORLD.maxZ - WORLD.minZ - 80);
    const roll = rng(),
      scale = rng();
    if (inCore(x, z) || nearRoad(x, z, 16)) continue;
    const biome = biomeAt({ x, z }),
      y = terrainHeight(x, z),
      steep = slope(x, z);
    if (biome === 'mountains') {
      // Pines thin out toward the tree line and give up on cliffs.
      const treeLine = 1 - THREE.MathUtils.smoothstep(y, 170, SNOW_LINE - 20);
      if (steep < 0.75 && roll < 0.62 * treeLine) city.plant('conifer', x, z, 0.7 + scale * 0.65);
      else if (roll > 0.9)
        boulder(city, rocks[i % 3], x, z, 1.5 + scale * 4.5, roll * 40, city.distant);
    } else if (biome === 'desert') {
      if (roll < 0.05) city.plant('cactus', x, z, 0.8 + scale * 0.6);
      else if (roll < 0.11) city.plant('shrub', x, z, 0.6 + scale * 0.5);
      else if (roll < 0.14)
        boulder(city, rocks[i % 3], x, z, 1.2 + scale * 3, roll * 40, city.distant);
    } else if (biome === 'countryside') {
      if (roll < 0.06) city.plant('broadleaf', x, z, 0.75 + scale * 0.5);
      else if (roll < 0.12) city.plant('shrub', x, z, 0.9 + scale * 0.7);
    } else if (roll < 0.25) city.plant('conifer', x, z, 0.7 + scale * 0.5);
  }
  lookout(city);
}

/**
 * The Kestrel Lookout, at the top of the pass road: a stone hut with a tin roof, a
 * railed viewing deck over the drop, and a radio mast with a lamp at the top.
 */
function lookout(city: City) {
  const m = city.materials;
  const end = PASSES[0][PASSES[0].length - 1];
  const x = end[0] + 26,
    z = end[1] - 4;
  const y = terrainHeight(x, z);
  // A level stone platform the hut and deck stand on, its front at the road.
  city.box(x, y - 1.2, z, 22, 3, 16, m.stone);
  city.surfaces.add({ minX: x - 11, maxX: x + 11, minZ: z - 8, maxZ: z + 8, y: y + 0.3 });
  city.colliders.push({
    minX: x - 11,
    maxX: x + 11,
    minZ: z - 8,
    maxZ: z + 8,
    minY: -1000,
    maxY: y + 0.3,
  });
  city.box(x - 4, y + 2, z - 3, 8, 3.4, 6, city.facades.stucco);
  city.colliders.push({ minX: x - 8, maxX: x, minZ: z - 6, maxZ: z, minY: y, maxY: y + 3.7 });
  city.solids.push({ minX: x - 8, maxX: x, minY: y, maxY: y + 3.7, minZ: z - 6, maxZ: z });
  const roof = PRISM.clone().rotateY(Math.PI / 2);
  city.batch.add(roof, m.corrugated, x - 4, y + 4.25, z - 3, 9, 1.3, 7);
  roof.dispose();
  city.box(x - 4, y + 1.3, z + 0.05, 1.1, 2.2, 0.12, m.wood);
  city.addSign('KESTREL LOOKOUT', '#ffe1a8', x - 4, y + 3.15, z + 0.08, 6.5, 0.7, 0);
  // The deck's railing, open on the road side.
  for (const [rx, rz, w, d] of [
    [x + 6, z - 7.9, 10, 0.08],
    [x + 10.9, z, 0.08, 16],
    [x + 6, z + 7.9, 10, 0.08],
  ]) {
    city.box(rx, y + 1.3, rz, w, 0.06, d, m.metal);
    city.box(rx, y + 0.8, rz, w, 0.04, d, m.metal);
    city.colliders.push({
      minX: rx - w / 2 - 0.05,
      maxX: rx + w / 2 + 0.05,
      minZ: rz - d / 2 - 0.05,
      maxZ: rz + d / 2 + 0.05,
      minY: y,
      maxY: y + 1.35,
    });
  }
  for (let k = 0; k <= 8; k++) {
    city.box(x + 1 + k * 1.24, y + 0.95, z - 7.9, 0.06, 1.3, 0.06, m.metal);
    city.box(x + 1 + k * 1.24, y + 0.95, z + 7.9, 0.06, 1.3, 0.06, m.metal);
  }
  for (let k = 0; k <= 12; k++)
    city.box(x + 10.9, y + 0.95, z - 7.9 + k * 1.32, 0.06, 1.3, 0.06, m.metal);
  city.bench(x + 6, z + 4);
  city.bench(x + 6, z - 4);
  // The radio mast: a lattice of four legs braced every few meters, a lamp at the top.
  const mx = x - 6,
    mz = z + 5,
    height = 34;
  for (const [dx, dz] of [
    [-0.8, -0.8],
    [0.8, -0.8],
    [-0.8, 0.8],
    [0.8, 0.8],
  ])
    city.box(mx + dx * 0.6, y + height / 2, mz + dz * 0.6, 0.12, height, 0.12, m.metal);
  for (let h = 2; h < height; h += 2.5) {
    city.box(mx, y + h, mz - 0.48, 1, 0.06, 0.06, m.metal);
    city.box(mx, y + h, mz + 0.48, 1, 0.06, 0.06, m.metal);
    city.box(mx - 0.48, y + h, mz, 0.06, 0.06, 1, m.metal);
    city.box(mx + 0.48, y + h, mz, 0.06, 0.06, 1, m.metal);
  }
  city.box(mx, y + height + 0.3, mz, 0.4, 0.6, 0.4, m.pink);
  city.colliders.push({ minX: mx - 0.6, maxX: mx + 0.6, minZ: mz - 0.6, maxZ: mz + 0.6 });
  city.buildings.push({ x: mx, z: mz, width: 1.2, depth: 1.2, height, kind: 'house' });
}

/**
 * Working countryside: farmsteads with barns, silos, crop fields and hay; power lines
 * along the eastern highway; wind turbines on the northern ridge; roadside billboards.
 */
function countryside(
  city: City,
  nearRoad: (x: number, z: number, clearance: number) => boolean,
  onPass: (x: number, z: number, clearance: number) => boolean,
) {
  const m = city.materials;
  const barnRed = new THREE.MeshStandardMaterial({ color: 0xa8483a, roughness: 0.9 });
  barnRed.userData.uv = { u: 2, v: 2 };
  city.materials.barn = barnRed;
  const hay = new THREE.MeshStandardMaterial({ color: 0xd6b25e, roughness: 1 });
  const farms = [
    { x: 840, z: 640, angle: 0.3 },
    { x: 260, z: 1180, angle: -0.2 },
    { x: -330, z: 900, angle: 0.5 },
    { x: 1420, z: 420, angle: 0 },
  ];
  for (const farm of farms) {
    if (nearRoad(farm.x, farm.z, 60)) continue;
    const y = terrainHeight(farm.x, farm.z);
    city.reserved.push({ x: farm.x, z: farm.z, radius: 70 });
    // Barn with a gabled roof, doors and a hayloft.
    const bx = farm.x,
      bz = farm.z;
    city.box(bx, y + 3.5, bz, 14, 7, 20, barnRed);
    const roof = PRISM.clone();
    city.batch.add(roof, m.corrugated, bx, y + 8.4, bz, 8.6, 2.8, 21);
    roof.dispose();
    city.box(bx, y + 2.6, bz + 10.05, 5, 5.2, 0.15, m.planks);
    city.box(bx, y + 8.2, bz + 10.05, 2, 1.6, 0.15, m.planks);
    city.colliders.push({ minX: bx - 7, maxX: bx + 7, minZ: bz - 10, maxZ: bz + 10.12 });
    city.buildings.push({ x: bx, z: bz, width: 14, depth: 20, height: 11, kind: 'house' });
    // Grain silos.
    for (const [sx, r, h] of [
      [bx + 11, 3, 15],
      [bx + 18, 2.4, 12],
    ]) {
      const silo = new THREE.CylinderGeometry(r, r, h, 20, 1, true);
      const uv = silo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 2, uv.getY(i) * (h / 3));
      silo.userData.keepUV = true;
      city.batch.add(silo, m.corrugated, sx, y + h / 2, bz - 4, 1, 1, 1);
      silo.dispose();
      city.batch.add(
        new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        m.metal,
        sx,
        y + h,
        bz - 4,
      );
      city.colliders.push({ minX: sx - r, maxX: sx + r, minZ: bz - 4 - r, maxZ: bz - 4 + r });
      city.buildings.push({
        x: sx,
        z: bz - 4,
        width: r * 2,
        depth: r * 2,
        height: h + r,
        kind: 'house',
      });
    }
    city.house(bx - 22, bz + 4, 14, 12);
    // Fields: plowed rows of crops beside the yard, fenced.
    const fieldX = bx - 10,
      fieldZ = bz - 45,
      fw = 60,
      fd = 40;
    plantField(city, {
      x: fieldX,
      z: fieldZ,
      w: fw,
      d: fd,
      crop: farm.x > 1000 || farm.x < 0 ? 'wheat' : 'maize',
    });
    // The fence goes up and down with the ground, post to post.
    for (const side of [-1, 1]) {
      const pz = fieldZ + (side * fd) / 2 + side;
      for (let p = -fw / 2; p <= fw / 2; p += 4) {
        const px = fieldX + p,
          py = terrainHeight(px, pz);
        city.box(px, py + 0.6, pz, 0.14, 1.4, 0.14, m.planks);
        if (p + 4 > fw / 2) continue;
        const next = terrainHeight(px + 4, pz);
        for (const h of [0.6, 1.1])
          city.batch.add(
            BOARD,
            m.planks,
            px + 2,
            (py + next) / 2 + h,
            pz,
            Math.hypot(4, next - py),
            0.1,
            0.05,
            0,
            Math.atan2(next - py, 4),
          );
      }
    }
    // Hay bales scattered in the yard.
    for (let k = 0; k < 9; k++) {
      const hx = bx + 10 + (k % 3) * 3.2,
        hz = bz + 14 + Math.floor(k / 3) * 3.2;
      city.batch.add(
        new THREE.CylinderGeometry(0.85, 0.85, 1.5, 16).rotateZ(Math.PI / 2),
        hay,
        hx,
        terrainHeight(hx, hz) + 0.85,
        hz,
      );
      city.colliders.push({ minX: hx - 0.8, maxX: hx + 0.8, minZ: hz - 0.85, maxZ: hz + 0.85 });
    }
    city.furniture.add({
      name: 'wooden_crate_01',
      x: bx - 6,
      y,
      z: bz + 12,
      angle: 0.3,
      width: 1.1,
    });
    city.furniture.add({ name: 'Barrel_01', x: bx - 7.5, y, z: bz + 13, angle: 0, height: 1 });
  }
  // Power lines beside the eastern highway: poles every ~60 m with sagging wires.
  const wires: number[] = [];
  const highway = city.countryRoads[0];
  let previous: THREE.Vector3[] | null = null;
  for (let i = 30; i < highway.length - 2; i += 12) {
    const p = highway[i],
      q = highway[i + 1];
    const a = Math.atan2(q.x - p.x, q.z - p.z);
    const x = p.x + Math.cos(a) * 11,
      z = p.z - Math.sin(a) * 11;
    if (nearRoad(x, z, 8.5) || onPass(x, z, 8.5)) {
      previous = null;
      continue;
    }
    const y = terrainHeight(x, z);
    city.box(x, y + 5.5, z, 0.32, 11, 0.32, m.planks, a);
    city.box(x, y + 10.4, z, 3.4, 0.2, 0.2, m.planks, a + Math.PI / 2);
    city.colliders.push({ minX: x - 0.16, maxX: x + 0.16, minZ: z - 0.16, maxZ: z + 0.16 });
    const tips = [-1.5, 0, 1.5].map(
      (o) => new THREE.Vector3(x + Math.sin(a) * o, y + 10.6, z + Math.cos(a) * o),
    );
    if (previous)
      for (let w = 0; w < 3; w++) {
        const from = previous[w],
          to = tips[w];
        for (let s = 0; s < 8; s++) {
          const t0 = s / 8,
            t1 = (s + 1) / 8;
          const sag = (t: number) => -Math.sin(t * Math.PI) * 1.4;
          wires.push(
            from.x + (to.x - from.x) * t0,
            from.y + (to.y - from.y) * t0 + sag(t0),
            from.z + (to.z - from.z) * t0,
            from.x + (to.x - from.x) * t1,
            from.y + (to.y - from.y) * t1 + sag(t1),
            from.z + (to.z - from.z) * t1,
          );
        }
      }
    previous = tips;
  }
  const wireGeometry = new THREE.BufferGeometry();
  wireGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  city.scene.add(
    new THREE.LineSegments(wireGeometry, new THREE.LineBasicMaterial({ color: 0x1c2024 })),
  );
  // Wind turbines along the northern ridge; rotors are animated by City.update.
  const blade = new THREE.MeshStandardMaterial({ color: 0xf0f2f2, roughness: 0.4 });
  for (let k = 0; k < 6; k++) {
    const x = 700 + k * 230,
      z = -1700 - (k % 2) * 140;
    if (nearRoad(x, z, 30)) continue;
    const y = terrainHeight(x, z);
    city.batch.add(new THREE.CylinderGeometry(1.1, 2.2, 60, 16), blade, x, y + 30, z);
    city.colliders.push({ minX: x - 2.2, maxX: x + 2.2, minZ: z - 2.2, maxZ: z + 2.2 });
    city.buildings.push({ x, z, width: 3, depth: 3, height: 60, kind: 'house' });
    const rotor = new THREE.Group();
    rotor.position.set(x, y + 61, z + 2.6);
    const nacelle = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 8), blade);
    nacelle.position.z = -2.6;
    rotor.add(nacelle);
    const spinner = new THREE.Group();
    for (let b = 0; b < 3; b++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 26, 0.3).translate(0, 13, 0), blade);
      arm.rotation.z = (b * Math.PI * 2) / 3;
      arm.castShadow = true;
      spinner.add(arm);
    }
    spinner.position.z = 1.6;
    rotor.add(spinner);
    rotor.rotation.y = -0.4;
    city.scene.add(rotor);
    city.turbines.push(spinner);
  }
  // Billboards along the main routes, advertising Bay City businesses.
  const ads: [number, number, string, string][] = [
    [760, -110, 'VISIT SOLSTICE BEACH', '#ffd08a'],
    [380, 760, 'BAYSIDE DELI · OPEN 24/7', '#9df1de'],
    [-470, 1150, 'BAY MEDICAL · WE CARE', '#ff9c9c'],
  ];
  for (const [x, z, text, color] of ads) {
    if (nearRoad(x, z, 10)) continue;
    const y = terrainHeight(x, z);
    // Two posts with the board high over them: a car fits between.
    for (const dx of [-4, 4]) {
      city.box(x + dx, y + 4, z, 0.3, 8, 0.3, m.metal);
      city.colliders.push({
        minX: x + dx - 0.15,
        maxX: x + dx + 0.15,
        minZ: z - 0.15,
        maxZ: z + 0.15,
      });
    }
    city.box(x, y + 9.5, z, 14, 4, 0.3, city.sign(text, color));
  }
}
