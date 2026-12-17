import * as THREE from 'three';
import type { City } from './City.js';
import { WORLD, VILLAGES, terrainHeight, biomeAt, BIOME_COLORS } from './Terrain.js';
import { SUBURB } from '../../shared/homes.js';
import { Neighborhood } from './Homes.js';
import { PRISM } from './Architecture.js';
import { seededRandom } from '../core/math.js';
import { buildGunStall } from './Venues.js';

type Biome = ReturnType<typeof biomeAt>;
const LAYER: Record<Biome, number> = {
  city: 0,
  countryside: 0,
  forest: 1,
  desert: 2,
  highlands: 3,
};

/** Rough rocks: noise-displaced icosahedra, textured with a photographed rock face. */
function rockGeometry(seed: number) {
  const rng = seededRandom(seed);
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const position = geometry.attributes.position;
  const v = new THREE.Vector3();
  const bumps = Array.from({ length: 5 }, () =>
    new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(),
  );
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    let r = 1;
    for (const bump of bumps) r += Math.max(0, v.dot(bump)) ** 3 * 0.35 * (rng() * 0.3 + 0.7);
    r *= 0.85 + rng() * 0.12;
    v.multiplyScalar(r);
    v.y = Math.max(-0.3, v.y * 0.75);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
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

export function createRegion(city: City) {
  const width = WORLD.maxX - WORLD.minX,
    depth = WORLD.maxZ - WORLD.minZ;
  const geometry = new THREE.PlaneGeometry(width, depth, width / WORLD.step, depth / WORLD.step);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((WORLD.maxX + WORLD.minX) / 2, 0, 0);
  const positions = geometry.attributes.position,
    colors: number[] = [],
    splat: number[] = [];
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      z = positions.getZ(i);
    positions.setY(i, terrainHeight(x, z) - 0.04);
    color.setHex(BIOME_COLORS[biomeAt({ x, z })]);
    color.multiplyScalar(0.94 + 0.06 * Math.sin(x * 0.04) * Math.cos(z * 0.03));
    colors.push(color.r, color.g, color.b);
    // Blend ground layers across biome borders by sampling the neighborhood.
    const weights = [0, 0, 0, 0];
    for (const dx of [-24, 0, 24])
      for (const dz of [-24, 0, 24]) weights[LAYER[biomeAt({ x: x + dx, z: z + dz })]] += 1;
    splat.push(...weights.map((w) => w / 9));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  // Steep ground shows rock whatever the biome.
  const normals = geometry.attributes.normal;
  for (let i = 0; i < positions.count; i++) {
    const steep = THREE.MathUtils.smoothstep(1 - normals.getY(i), 0.06, 0.2);
    for (let k = 0; k < 3; k++) splat[i * 4 + k] *= 1 - steep;
    splat[i * 4 + 3] = Math.min(1, splat[i * 4 + 3] + steep);
  }
  geometry.setAttribute('splat', new THREE.Float32BufferAttribute(splat, 4));
  const terrainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  city.terrainMaterial = terrainMaterial;
  const mesh = new THREE.Mesh(geometry, terrainMaterial);
  mesh.receiveShadow = true;
  city.scene.add(mesh);

  const routes = [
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
    [
      [560, 280],
      [720, 280],
      [930, 500],
      [1210, 720],
      [1700, 1000],
      [2060, 1200],
      [2100, 1600],
      [1780, 1860],
      [1200, 1700],
      [680, 1250],
      [280, 900],
      [280, 560],
    ],
    [
      [2170, -1500],
      [2220, -900],
      [2020, -400],
      [2150, 100],
      [1900, 560],
      [1700, 1000],
    ],
    // Solstice Heights avenue, continuing the city's 140 street east to the homes.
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
  for (const route of routes) {
    const curve = new THREE.CatmullRomCurve3(
      route.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      false,
      'centripetal',
    );
    const samples = curve.getSpacedPoints(Math.ceil(curve.getLength() / 5));
    city.countryRoads.push(samples.map((p) => ({ x: p.x, z: p.z })));
    const vertices: number[] = [],
      uvs: number[] = [],
      indices: number[] = [];
    let travelled = 0;
    samples.forEach((p, i) => {
      const prev = samples[Math.max(0, i - 1)],
        next = samples[Math.min(samples.length - 1, i + 1)];
      const angle = Math.atan2(next.x - prev.x, next.z - prev.z);
      if (i) travelled += p.distanceTo(samples[i - 1]);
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
      if (i % 4 === 0) {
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
    const roadMesh = new THREE.Mesh(road, city.materials.countryRoad);
    roadMesh.receiveShadow = true;
    city.scene.add(roadMesh);
  }
  city.neighborhood = new Neighborhood(city);
  const nearRoad = (x: number, z: number, clearance: number) =>
    city.countryRoads.some((road) => road.some((p) => Math.hypot(p.x - x, p.z - z) < clearance));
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
  countryside(city, nearRoad);
  // Dense woodland: Pine Hollow is a real forest, not a scattering of trees.
  for (let i = 0; i < 9000; i++) {
    const x = WORLD.minX + 30 + city.random() * (width - 60),
      z = WORLD.minZ + 30 + city.random() * (depth - 60);
    if (biomeAt({ x, z }) !== 'forest' || nearRoad(x, z, 14)) continue;
    if (VILLAGES.some((v) => Math.hypot(x - v.x, z - v.z) < 145)) continue;
    const roll = city.random();
    if (roll < 0.7) city.plant('conifer', x, z, 0.75 + city.random() * 0.6);
    else if (roll < 0.85) city.plant('broadleaf', x, z, 0.8 + city.random() * 0.4);
    else city.plant('shrub', x, z, 0.8 + city.random() * 0.7);
  }
  const rocks = [0, 1, 2].map((seed) => rockGeometry(seed + 11));
  for (let i = 0; i < 1500; i++) {
    const x = WORLD.minX + 30 + city.random() * (width - 60),
      z = WORLD.minZ + 30 + city.random() * (depth - 60);
    const biome = biomeAt({ x, z });
    if (biome === 'city' || VILLAGES.some((v) => Math.hypot(x - v.x, z - v.z) < 145)) continue;
    if (nearRoad(x, z, 18) || city.reserved.some((r) => Math.hypot(r.x - x, r.z - z) < r.radius))
      continue;
    const roll = city.random();
    if (biome === 'forest') {
      if (roll < 0.82) city.plant('conifer', x, z, 0.8 + city.random() * 0.55);
      else city.plant('broadleaf', x, z, 0.8 + city.random() * 0.4);
      if (city.random() > 0.5) city.plant('shrub', x + 3, z + 2, 0.8 + city.random() * 0.6);
    } else if (biome === 'countryside') {
      if (roll < 0.55) city.plant('broadleaf', x, z, 0.75 + city.random() * 0.5);
      else if (roll < 0.85) city.plant('shrub', x, z, 1 + city.random() * 0.8);
      else city.plant('conifer', x, z, 0.6 + city.random() * 0.3);
    } else if (biome === 'desert' && roll < 0.55) {
      if (roll < 0.3) city.plant('cactus', x, z, 0.8 + city.random() * 0.5);
      else city.plant('shrub', x, z, 0.6 + city.random() * 0.4);
    } else if (biome === 'highlands' && roll < 0.35) {
      city.plant('conifer', x, z, 0.6 + city.random() * 0.4);
    } else {
      const size = 1.2 + city.random() * 3.6;
      const y = terrainHeight(x, z);
      city.batch.add(
        rocks[i % 3],
        city.materials.rock,
        x,
        y + size * 0.15,
        z,
        size,
        size * 0.8,
        size * 1.1,
        city.random() * 6,
      );
      city.colliders.push({
        minX: x - size * 0.75,
        maxX: x + size * 0.75,
        minZ: z - size * 0.75,
        maxZ: z + size * 0.75,
      });
    }
  }
}

/**
 * Working countryside: farmsteads with barns, silos, crop fields and hay; power lines
 * along the eastern highway; wind turbines on the northern ridge; roadside billboards.
 */
function countryside(city: City, nearRoad: (x: number, z: number, clearance: number) => boolean) {
  const m = city.materials;
  const barnRed = new THREE.MeshStandardMaterial({ color: 0xa8483a, roughness: 0.9 });
  barnRed.userData.uv = { u: 2, v: 2 };
  city.materials.barn = barnRed;
  const hay = new THREE.MeshStandardMaterial({ color: 0xd6b25e, roughness: 1 });
  const crop = new THREE.MeshStandardMaterial({ color: 0x6f9a3e, roughness: 1 });
  const wheat = new THREE.MeshStandardMaterial({ color: 0xc9b46a, roughness: 1 });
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
    city.colliders.push({ minX: bx - 7.2, maxX: bx + 7.2, minZ: bz - 10.2, maxZ: bz + 10.2 });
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
    const material = farm.x > 1000 ? wheat : crop;
    city.box(fieldX, terrainHeight(fieldX, fieldZ) + 0.04, fieldZ, fw, 0.06, fd, m.dirt);
    for (let r = -fd / 2 + 1; r < fd / 2; r += 1.6)
      city.box(
        fieldX,
        terrainHeight(fieldX, fieldZ + r) + 0.25,
        fieldZ + r,
        fw - 2,
        0.45,
        0.6,
        material,
      );
    for (let p = -fw / 2; p <= fw / 2; p += 4) {
      for (const side of [-1, 1]) {
        const px = fieldX + p,
          pz = fieldZ + (side * fd) / 2 + side;
        city.box(px, terrainHeight(px, pz) + 0.7, pz, 0.18, 1.4, 0.18, m.planks);
      }
    }
    for (const side of [-1, 1]) {
      const pz = fieldZ + (side * fd) / 2 + side;
      for (const h of [0.6, 1.1])
        city.box(fieldX, terrainHeight(fieldX, pz) + h, pz, fw, 0.1, 0.06, m.planks);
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
    if (nearRoad(x, z, 8.5)) {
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
    for (const dx of [-4, 4]) city.box(x + dx, y + 4, z, 0.3, 8, 0.3, m.metal);
    city.box(x, y + 9.5, z, 14, 4, 0.3, city.sign(text, color));
    city.colliders.push({ minX: x - 4.3, maxX: x + 4.3, minZ: z - 0.4, maxZ: z + 0.4 });
  }
}
