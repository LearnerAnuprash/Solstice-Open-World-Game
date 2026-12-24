import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { CollisionWorld } from '../src/world/CollisionWorld.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { SPAWN } from '../src/core/config.js';
import type { Controls } from '../src/core/types.js';
import { fakeCity } from './helpers/city.js';
import { Dialogue, EARSHOT, SHOUTING } from '../src/game/Dialogue.js';
import { Traffic } from '../src/entities/Traffic.js';
import { keepSounding, reopenOutputs } from '../src/core/AudioOutput.js';
import { CREATURE_DENS, PATROL_CARS, VILLAGE_WALLS, trafficPlan } from '../shared/npcs.js';

const drive: Controls = { throttle: 1, steer: 0, boost: false, brake: false };

test('spatial collisions resolve corners, embedded positions, and negative grid cells', () => {
  const world = new CollisionWorld([{ minX: -73, maxX: -67, minZ: -10, maxZ: 10 }]);
  const embedded = { x: -70, z: 0 };
  expect(world.resolve(embedded, 1)).toBe(true);
  expect(embedded.x).toBe(-74);
  const corner = { x: -66.5, z: 10.5 };
  expect(world.resolve(corner, 1)).toBe(true);
  expect(Math.hypot(corner.x + 67, corner.z - 10)).toBeCloseTo(1, 5);
  expect(world.resolve({ x: 10, z: 10 }, 1)).toBe(false);
});

test('fixed-step car physics supports braking, reversing, nitro and recovery', () => {
  const car = new Vehicle(new THREE.Scene(), 0, 0xffffff, { x: 0, z: 0 });
  const world = new CollisionWorld([]);
  for (let i = 0; i < 180; i++) car.update(1 / 60, drive, world);
  expect(car.position.z).toBeLessThan(-25);
  expect(car.speed).toBeGreaterThan(30);
  for (let i = 0; i < 60; i++) car.update(1 / 60, { ...drive, boost: true }, world);
  expect(car.nitro).toBeLessThan(80);
  for (let i = 0; i < 180; i++) car.update(1 / 60, { ...drive, throttle: -1 }, world);
  expect(car.speed).toBeLessThan(0);
  car.teleport({ x: 5, z: 10 });
  expect(car.speed).toBe(0);
  expect(car.velocity.length()).toBe(0);
  expect(car.position.z).toBe(10);
});

test('fast vehicles do not tunnel through thin building boundaries', () => {
  const car = new Vehicle(new THREE.Scene(), 0, 0xffffff, { x: 0, z: 0 });
  const world = new CollisionWorld([{ minX: -10, maxX: 10, minZ: -21, maxZ: -20 }]);
  car.speed = 60;
  car.velocity.set(0, -60);
  let collisions = 0;
  for (let i = 0; i < 120; i++) {
    if (car.update(1 / 60, { ...drive, boost: true }, world)) collisions++;
    expect(car.position.z).toBeGreaterThanOrEqual(-18.5001);
  }
  expect(collisions).toBeGreaterThan(0);
});

// These verify gameplay rules without a GPU or a running animation loop.
import { Vitals, impactDamage } from '../src/game/Vitals.js';
import {
  Arsenal,
  BOW,
  FISTS,
  SHOP_STOCK,
  WEAPONS,
  kitPrice,
  packPrice,
  packRounds,
  packSale,
} from '../src/game/Weapons.js';
import { terrainHeight, biomeAt, WORLD } from '../src/world/Terrain.js';
import { StreetProps } from '../src/world/StreetProps.js';
import { VEHICLE_TYPES, type VehicleKind } from '../src/entities/VehicleTypes.js';
import { Pedestrians } from '../src/entities/Pedestrians.js';
import { City } from '../src/world/City.js';
import { Combat } from '../src/game/Combat.js';
import { Character } from '../src/entities/Character.js';
import { RoadGraph } from '../src/world/RoadGraph.js';

test('health has damage immunity, fatal impacts and full recovery; stamina exhausts and regenerates', () => {
  const vitals = new Vitals();
  expect(impactDamage(1)).toBe(0);
  // People are tough: half of every blow is shrugged off.
  vitals.damage(impactDamage(7));
  expect(vitals.health).toBe(85);
  vitals.damage(100);
  expect(vitals.health).toBe(85);
  vitals.update(1, false);
  vitals.damage(impactDamage(40));
  expect(vitals.dead).toBe(true);
  vitals.restore();
  expect(vitals.health).toBe(100);
  expect(vitals.immunity).toBe(3);
  // A full sprint lasts twice as long as it used to: over eight seconds.
  vitals.update(8, true);
  expect(vitals.stamina).toBeGreaterThan(0);
  vitals.update(1, true);
  expect(vitals.stamina).toBe(0);
  expect(vitals.exhausted).toBe(true);
  vitals.update(1, false);
  expect(vitals.exhausted).toBe(true);
  vitals.update(1, false);
  expect(vitals.exhausted).toBe(false);
});

test('weapons enforce semi/automatic fire, per-weapon ammo, reload timing and switching cancellation', () => {
  const arsenal = new Arsenal();
  // Bought guns, each with two magazines: one loaded and one spare.
  for (const slot of [1, 2]) {
    arsenal.buy(slot);
    arsenal.addAmmo(slot, packRounds(slot, 2));
  }
  arsenal.equip(1);
  expect(arsenal.update(0.1, true)).toBe(true);
  expect(arsenal.update(1, true)).toBe(false);
  expect(arsenal.ammo[1]).toBe(11);
  arsenal.reload();
  expect(arsenal.update(0.5, false)).toBe(false);
  expect(arsenal.ammo[1]).toBe(11);
  arsenal.equip(2);
  expect(arsenal.reloading).toBe(0);
  for (let i = 0; i < 35; i++) arsenal.update(0.12, true);
  expect(arsenal.ammo[2]).toBe(0);
  expect(arsenal.reloading).toBeGreaterThan(0);
  arsenal.update(2, false);
  expect(arsenal.ammo[2]).toBe(30);
  arsenal.equip(1);
  expect(arsenal.ammo[1]).toBe(11);
  arsenal.reload();
  arsenal.update(1.2, false);
  expect(arsenal.ammo[1]).toBe(12);
});

test('gun shop prices follow one rule: empty guns, magazines one or two at a time, half-price ammo in a kit', () => {
  // The pistol: $400, 24 rounds for $100 ($500 together), or $450 as a kit.
  expect(WEAPONS[1].price).toBe(400);
  expect([packRounds(1, 1), packPrice(1, 1)]).toEqual([12, 55]);
  expect([packRounds(1, 2), packPrice(1, 2)]).toEqual([24, 100]);
  expect(kitPrice(1)).toBe(450);
  for (const slot of SHOP_STOCK) {
    const weapon = WEAPONS[slot];
    if (!weapon.magazinePrice) {
      expect(kitPrice(slot), weapon.name).toBe(0);
      continue;
    }
    // The bow is dearer than the pistol, and arrows cheaper than rounds.
    if (slot !== 1) expect(weapon.price, weapon.name).toBeGreaterThan(WEAPONS[1].price);
    // The other guns' ammunition costs more than the pistol's.
    if (slot !== 1 && slot !== BOW) {
      expect(packPrice(slot, 1), weapon.name).toBeGreaterThan(packPrice(1, 1));
    }
    // Two magazines at once cost less; the kit less again, but never less than the gun.
    expect(packPrice(slot, 2), weapon.name).toBeLessThan(2 * packPrice(slot, 1));
    expect(kitPrice(slot), weapon.name).toBeLessThan(weapon.price + packPrice(slot, 2));
    expect(kitPrice(slot), weapon.name).toBeGreaterThan(weapon.price);
  }
  // Near the most that can be carried, a pack sells only what fits, for its share.
  const arsenal = new Arsenal();
  arsenal.buy(1);
  expect(arsenal.addAmmo(1, 130)).toBe(130);
  expect(packSale(arsenal, 1, 2)).toEqual({ rounds: 2, price: 9 });
  arsenal.addAmmo(1, 2);
  expect(packSale(arsenal, 1, 1)).toEqual({ rounds: 0, price: 0 });
  // Ammunition is only sold for guns that are owned.
  expect(packSale(arsenal, 2, 1)).toEqual({ rounds: 0, price: 0 });
});

test('regional terrain keeps the city flat, changes elevation and grounds every vehicle class', () => {
  expect(terrainHeight(0, 0)).toBe(0);
  expect(terrainHeight(-555, 215)).toBe(0);
  expect(terrainHeight(1300, -1850)).toBeGreaterThan(75);
  expect(terrainHeight(1050, -900)).toBeCloseTo(39);
  expect(biomeAt({ x: 1800, z: 1200 })).toBe('desert');
  expect(biomeAt({ x: 1200, z: -1000 })).toBe('forest');
  expect((WORLD.maxX - WORLD.minX) * (WORLD.maxZ - WORLD.minZ)).toBeGreaterThan(13e6);
  const world = new CollisionWorld([]),
    scene = new THREE.Scene();
  const speeds = new Map<VehicleKind, number>();
  for (const kind of Object.keys(VEHICLE_TYPES) as VehicleKind[]) {
    // Aircraft have tests of their own.
    if (VEHICLE_TYPES[kind].role === 'air') continue;
    const car = new Vehicle(scene, 0, 0xffffff, { x: 1150, z: -1250 }, 0, kind);
    for (let i = 0; i < 120; i++) car.update(1 / 60, drive, world);
    expect(car.position.y).toBeCloseTo(terrainHeight(car.position.x, car.position.z) + 0.05);
    expect(Math.abs(car.mesh.rotation.x)).toBeGreaterThan(0.001);
    expect(car.wheels.length).toBe(
      { bike: 2, armor: 0, horse: 0 }[VEHICLE_TYPES[kind].role as string] ?? 4,
    );
    speeds.set(kind, car.speed);
  }
  // Supercars out-climb service vehicles, which out-climb the delivery van.
  expect(speeds.get('ferrari')!).toBeGreaterThan(speeds.get('police')!);
  expect(speeds.get('police')!).toBeGreaterThan(speeds.get('ambulance')!);
  expect(speeds.get('f40')!).toBeGreaterThan(speeds.get('van')!);
});

test("cars are shown under made-up names, never a carmaker's trademark", () => {
  const makers =
    /audi|ferrari|nissan|gt-?r\b|mazda|rx-?7|dodge|challenger|hemi|delorean|dmc|rolls|royce|kawasaki|ninja|zx-?10/i;
  for (const type of Object.values(VEHICLE_TYPES)) {
    expect(type.name).not.toMatch(makers);
    expect(type.drive).not.toMatch(makers);
  }
});

test('street props block pedestrians and slow cars, then topple once after a fast impact', () => {
  const props = new StreetProps();
  props.add('lamp', 0, 0);
  props.build(new THREE.Scene());
  const walking = { x: 0, z: 0 };
  expect(props.resolve(walking, 0.4)).toBe(true);
  // Pushed clear of the pole's real width (0.24 m), not a padded circle.
  expect(Math.hypot(walking.x, walking.z)).toBeCloseTo(0.52);
  const brushing = { x: 0.55, z: 0 };
  expect(props.resolve(brushing, 0.4)).toBe(false);
  expect(props.resolve({ x: 0, z: 0 }, 1.5, 3)).toBe(true);
  expect(props.objects[0].broken).toBe(false);
  expect(props.resolve({ x: 0, z: 0 }, 1.5, 30, 0)).toBe(false);
  expect(props.objects[0].broken).toBe(true);
  props.update(1);
  expect(props.objects[0].fall).toBeGreaterThan(1);
  expect(props.objects[0].z).toBeLessThan(0);
  expect(props.resolve({ x: 0, z: 0 }, 0.4)).toBe(false);
});

function crowdFixture() {
  const scene = new THREE.Scene();
  const city = fakeCity({
    blocks: Array.from({ length: 8 }, () => ({ x: -490, z: 0, park: false })),
  });
  const crowd = new Pedestrians(scene, city, 1);
  Object.assign(crowd.walkers[0], { x: 0, z: -4 });
  return { scene, city, crowd };
}

test('swept vehicle impacts injure slowly and kill at speed without frame-by-frame repeated damage', () => {
  const { scene, crowd } = crowdFixture();
  const car = new Vehicle(scene, 0, 0xffffff, { x: 0, z: -4 });
  car.speed = 7;
  crowd.hitVehicles([car]);
  expect(crowd.walkers[0].health).toBe(70);
  crowd.hitVehicles([car]);
  expect(crowd.walkers[0].health).toBe(70);
  crowd.walkers[0].hitCooldown = 0;
  car.speed = 30;
  car.previousPosition.set(0, 0.05, 0);
  car.position.z = -9;
  crowd.hitVehicles([car]);
  expect(crowd.walkers[0].health).toBe(0);
  crowd.update(1 / 60, { x: 100, z: 100 }, 0, 0);
  const matrix = new THREE.Matrix4();
  crowd.body.getMatrixAt(0, matrix);
  expect(new THREE.Vector3().setFromMatrixPosition(matrix).y).toBeLessThan(1);
});

test('aimed gunfire hits pedestrians, respects range and cannot pass through buildings', () => {
  const { scene, crowd, city } = crowdFixture();
  const character = new Character(scene);
  character.position.set(0, 0.3, 0);
  character.arsenal.buy(1);
  character.arsenal.buy(0);
  character.equip(1);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 2, 5);
  // At the chest: a hand's breadth higher is the head.
  camera.lookAt(0, 1.15, -4);
  camera.updateMatrixWorld();
  const combat = new Combat(scene);
  expect(combat.fire(character, camera, crowd, city)).toBe(1);
  expect(crowd.walkers[0].health).toBe(62);
  city.buildings.push({ x: 0, z: -2, width: 4, depth: 0.2, height: 10 });
  expect(combat.fire(character, camera, crowd, city)).toBe(0);
  expect(crowd.walkers[0].health).toBe(62);
  city.buildings.length = 0;
  character.equip(0);
  expect(combat.fire(character, camera, crowd, city)).toBe(0);
  crowd.walkers[0].z = -1.6;
  expect(combat.fire(character, camera, crowd, city)).toBe(1);
});

import { Game } from '../src/game/Game.js';
import { Wanted } from '../src/game/Police.js';
import { Input } from '../src/core/Input.js';

test('death stops the car, then respawns at the nearest hospital with restored vitals', () => {
  const scene = new THREE.Scene();
  const character = new Character(scene);
  const car = new Vehicle(scene, 0, 0xffffff, { x: 1040, z: -890 });
  car.controlled = true;
  car.speed = 40;
  const game = Object.create(Game.prototype) as Game;
  const input = Object.assign(Object.create(Input.prototype) as Input, {
    keys: new Set(['KeyW']),
    orbit: 2,
    firing: true,
  });
  const hospitals = [
    { x: -490, z: 210, kind: 'hospital', entrance: { x: -490, z: 251 } },
    { x: 1050, z: -850, kind: 'hospital', entrance: { x: 1050, z: -809 } },
  ];
  Object.assign(game, {
    character,
    vehicle: car,
    vehicles: [car],
    input,
    deathHospital: null,
    city: { landmarks: hospitals, groundHeight: terrainHeight },
    camera: { angle: 0, snap() {} },
    hud: { toast() {} },
    cash: 1000,
    // Solo: the hospital bill is saved on this device at once.
    save: { write() {}, data: { outfits: [] } },
    progression: { xp: 0 },
    distance: 0,
    hour: 9,
    wanted: Object.assign(new Wanted(), { level: 3 }),
    police: { reset() {} },
    airPolice: { reset() {} },
    dialogue: { clear() {} },
    net: { broadcast() {} },
    climb: new Climb(),
    boarding: { car: null },
    grapple: { release() {} },
  });
  character.vitals.health = 0;
  character.vitals.stamina = 10;
  character.arsenal.buy(1);
  character.equip(1);
  character.arsenal.ammo[1] = 0;
  // Stolen cash still waiting on a getaway.
  Object.assign(game, { loot: 800 });
  expect(game['handleDeath'](1)).toBe(true);
  // They lie there for a while and fade before waking up at the hospital.
  expect(game.respawnTimer).toBeGreaterThan(5);
  expect(car.speed).toBe(0);
  expect(car.controlled).toBe(false);
  expect(car.parked).toBe(true);
  expect(input.keys.size).toBe(0);
  expect(character.vitals.dead).toBe(true);
  // A hospital bill of 10%, the loot is gone and the police stand down.
  expect(game.cash).toBe(900);
  expect(game['loot']).toBe(0);
  expect(game.wanted.level).toBe(0);
  game['handleDeath'](4);
  expect(character.vitals.dead).toBe(true);
  game['handleDeath'](3);
  expect(game.vehicle).toBe(null);
  expect(character.position.x).toBe(1050);
  expect(character.position.z).toBe(-809);
  expect(character.position.y).toBeCloseTo(terrainHeight(1050, -809) + 0.3);
  expect(character.vitals.health).toBe(100);
  expect(character.vitals.stamina).toBe(100);
  // Back on foot with fists drawn: the guns are gone, only swords would have stayed.
  expect(character.arsenal.slot).toBe(FISTS);
  expect(character.arsenal.owned.has(1)).toBe(false);
  expect(character.arsenal.ammo[1]).toBe(0);
  expect(character.mesh.visible).toBe(true);
});

test('walking is responsive, sprint exhausts, and jumping lands correctly on elevated terrain', () => {
  const character = new Character(new THREE.Scene());
  character.position.set(1000, terrainHeight(1000, -1100) + 0.3, -1100);
  const city = fakeCity();
  const input = Object.assign(Object.create(Input.prototype) as Input, {
    keys: new Set(['KeyW']),
    firing: false,
  });
  for (let i = 0; i < 60; i++) character.update(1 / 60, input, city, 0);
  // The ordinary pace is 65% of a sprint.
  expect(character.speed).toBeCloseTo(12 * 0.65, 1);
  input.keys.add('ShiftLeft');
  for (let i = 0; i < 60; i++) character.update(1 / 60, input, city, 0);
  expect(character.speed).toBeGreaterThan(10);
  expect(character.vitals.stamina).toBeLessThan(92);
  input.keys.clear();
  for (let i = 0; i < 60; i++) character.update(1 / 60, input, city, 0);
  character.jump();
  character.update(1 / 60, input, city, 0);
  expect(character.grounded).toBe(false);
  for (let i = 0; i < 120; i++) character.update(1 / 60, input, city, 0);
  expect(character.grounded).toBe(true);
  expect(character.position.y).toBeCloseTo(
    terrainHeight(character.position.x, character.position.z) + 0.3,
  );
});

test('the generated region has finite geometry, clear hospital entrances and connected driveable country roads', () => {
  // Texture painting is irrelevant to spatial generation; retain real Three.js geometry.
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  // Every drawing call is a no-op; only pixel reads need a real answer.
  const context = new Proxy(
    {
      getImageData(_x: number, _y: number, w: number, h: number) {
        return { data: new Uint8ClampedArray(w * h * 4) };
      },
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    } as Record<string | symbol, unknown>,
    { get: (target, key) => (key in target ? target[key] : () => undefined), set: () => true },
  );
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    },
  });
  try {
    const scene = new THREE.Scene(),
      city = new City(scene);
    expect(city.buildings.length).toBeGreaterThan(244);
    const kinds = new Set(city.buildings.map((b) => b.kind));
    for (const kind of [
      'tower',
      'house',
      'hospital',
      'school',
      'bank',
      'store',
      'apartment',
      'police',
    ])
      expect(kinds.has(kind as never), kind).toBe(true);
    // Walk-in venues: one bank, two gun shops, a clothes shop, Krosto Labs, the pizzeria,
    // three stores and the safehouse.
    expect(city.venues.map((v) => v.kind).sort()).toEqual([
      'bank',
      'clothes',
      'gunshop',
      'gunshop',
      'lab',
      'pizzeria',
      'safehouse',
      'store',
      'store',
      'store',
    ]);
    // The new places can be walked into and up to, and Dr. Krosto's rounds are clear.
    for (const venue of city.venues.filter((v) => v.kind === 'clothes' || v.kind === 'lab')) {
      expect(city.resolve({ ...venue.door }, 0.4), `${venue.name} door`).toBe(false);
      expect(city.resolve({ ...venue.counter }, 0.4), `${venue.name} counter`).toBe(false);
    }
    const lab = city.venues.find((v) => v.kind === 'lab')!.lab!;
    for (const spot of [lab.bench, lab.hood, lab.board, lab.aisle, lab.seat.via!])
      expect(city.resolve({ x: spot.x, z: spot.z }, 0.25), `lab ${spot.x},${spot.z}`).toBe(false);
    expect(city.venues.find((v) => v.kind === 'clothes')!.displays!.length).toBe(7);
    for (const hospital of city.landmarks.filter((l) => l.kind === 'hospital')) {
      const entrance = { ...hospital.entrance };
      expect(city.resolve(entrance, 0.4), `hospital at ${hospital.x},${hospital.z}`).toBe(false);
    }
    const blocked: string[] = [];
    for (const road of city.countryRoads)
      for (let i = 0; i < road.length; i++) {
        const point = { ...road[i] };
        if (city.resolve(point, 1.7))
          blocked.push(`${Math.round(road[i].x)},${Math.round(road[i].z)}`);
      }
    expect(blocked, 'country roads must not run through buildings, trees or rocks').toEqual([]);
    // Map routes follow the roads, from downtown out to both villages.
    const roads = new RoadGraph(city.countryRoads);
    const onRoad = (p: { x: number; z: number }) =>
      roads.snap(p).distance < 2 ||
      (Math.abs(p.x) <= 620 && Math.abs(p.z) <= 620 && city.blocks.length > 0);
    for (const goal of [
      { x: 1050, z: -900 },
      { x: 1700, z: 1000 },
      { x: 680, z: 1250 },
    ]) {
      const from = { x: -210, z: -150 };
      const route = roads.route(from, goal);
      expect(route.length, `route to ${goal.x},${goal.z}`).toBeGreaterThan(4);
      let length = 0;
      for (let i = 1; i < route.length; i++)
        length += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
      const straight = Math.hypot(goal.x - from.x, goal.z - from.z);
      expect(length).toBeGreaterThan(straight * 0.99);
      expect(length, 'no wild detours').toBeLessThan(straight * 1.9);
      for (const point of route.slice(1, -1)) expect(onRoad(point)).toBe(true);
    }
    // Online the server runs the creatures with the dens and village walls in
    // shared/npcs.ts: they must match this world. (If the villages change, regenerate both
    // from these colliders.)
    const villages = [
      { x: 1050, z: -900 },
      { x: 1700, z: 1000 },
    ];
    const within = (r: (typeof city.colliders)[number], v: { x: number; z: number }) =>
      Math.max(r.minX - v.x, v.x - r.maxX, 0) ** 2 + Math.max(r.minZ - v.z, v.z - r.maxZ, 0) ** 2 <
      250 ** 2;
    const tenth = (n: number) => Math.round(n * 10) / 10;
    const walls = city.colliders
      .filter((r) => villages.some((v) => within(r, v)))
      .filter((r) => (r.maxX - r.minX) * (r.maxZ - r.minZ) > 2.5)
      .map((r) => [r.minX, r.maxX, r.minZ, r.maxZ].map(tenth));
    expect(walls, 'shared/npcs.ts VILLAGE_WALLS').toEqual(VILLAGE_WALLS.map((w) => [...w]));
    for (const den of CREATURE_DENS) {
      expect(city.resolve({ x: den.x, z: den.z }, 3), `den at ${den.x},${den.z}`).toBe(false);
      const onRoad = city.countryRoads.some((road) =>
        road.some((q) => Math.hypot(q.x - den.x, q.z - den.z) < 10),
      );
      expect(onRoad, `den at ${den.x},${den.z} sits on a road`).toBe(false);
    }
    // Everyone starts on foot beside the car on Ocean Drive: that spot is clear.
    expect(city.resolve({ x: SPAWN.x - 3, z: SPAWN.z }, 0.6), 'spawn').toBe(false);
    for (const object of scene.children)
      if (object instanceof THREE.Mesh && !(object instanceof THREE.InstancedMesh)) {
        object.geometry.computeBoundingBox();
        expect(Number.isFinite(object.geometry.boundingBox!.max.y)).toBe(true);
      }
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('a close shotgun volley applies all pellets before the pedestrian falls', () => {
  const { scene, crowd, city } = crowdFixture();
  const character = new Character(scene);
  character.position.set(0, 0.3, 0);
  character.arsenal.buy(3);
  character.equip(3);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 2, 5);
  camera.lookAt(0, 1.5, -4);
  camera.updateMatrixWorld();
  const combat = new Combat(scene);
  expect(combat.fire(character, camera, crowd, city)).toBe(1);
  expect(crowd.walkers[0].health).toBe(0);
  expect(combat.lastHit).toBe('DOWN');
});

test('every player sees the same pedestrians: a shared clock places them, hits are shared, and they drift back', () => {
  const a = crowdFixture().crowd,
    b = crowdFixture().crowd;
  const far = { x: 5000, z: 5000 };
  for (const crowd of [a, b]) crowd.update(1 / 60, far, 0, 123.4);
  expect(b.walkers[0].x).toBeCloseTo(a.walkers[0].x, 5);
  expect(b.walkers[0].z).toBeCloseTo(a.walkers[0].z, 5);
  // What happens on one screen reaches the other through events.
  const sent: unknown[] = [];
  a.onEvent = (event) => sent.push(event);
  a.hit(0, 40, 1, 0);
  expect(sent).toEqual([{ kind: 'hit', i: 0, damage: 40, dx: 1, dz: 0 }]);
  b.apply(sent[0] as never);
  expect(b.walkers[0].health).toBe(a.walkers[0].health);
  // A scare sends people running ahead of the clock; calm again, they rejoin it.
  const c = crowdFixture().crowd;
  c.update(1 / 60, far, 0, 50);
  c.scare(c.walkers[0], 10, 3);
  for (let t = 0; t < 4; t += 1 / 30) c.update(1 / 30, far, 0, 50 + t);
  const reference = crowdFixture().crowd;
  reference.update(1 / 60, far, 0, 54);
  expect(Math.abs(c.walkers[0].progress - reference.walkers[0].progress)).toBeGreaterThan(1);
  for (let t = 4; t < 120; t += 1 / 30) c.update(1 / 30, far, 0, 50 + t);
  reference.update(1 / 60, far, 0, 170);
  expect(c.walkers[0].progress).toBeCloseTo(reference.walkers[0].progress, 1);
});

test('online, traffic follows the server, and a car someone took goes back to its loop', () => {
  const traffic = new Traffic(new THREE.Scene());
  const plan = trafficPlan();
  const car = traffic.vehicles[0];
  // Offline and online alike, every city starts its traffic in the same places.
  expect(car.position.x).toBeCloseTo(plan[0].x, 5);
  expect(car.position.z).toBeCloseTo(plan[0].z, 5);
  const away = { x: 5000, z: 5000 };
  traffic.report([1, plan[0].x + 10, plan[0].z, 0.5, 0, 2]);
  expect(traffic.remote).toBe(true);
  for (let i = 0; i < 90; i++) traffic.update(1 / 30, away, null, 0);
  expect(car.position.x).toBeCloseTo(plan[0].x + 10, 1);
  expect(car.angle).toBeCloseTo(0.5, 2);
  expect(traffic.drivers[0].target).toBe(2);
  // A long way from where it was drawn: it jumps there rather than sliding across town.
  traffic.report([1, plan[0].x + 300, plan[0].z, 0.5, 0, 2]);
  traffic.update(1 / 30, away, null, 0);
  expect(car.position.x).toBeCloseTo(plan[0].x + 300, 3);
  // Taken, then let go: back on its loop at a corner, heading for the next one.
  traffic.restore(car);
  const corner = traffic.drivers[0].route.findIndex(
    (p) => Math.hypot(p.x - car.position.x, p.z - car.position.z) < 0.01,
  );
  expect(corner).toBeGreaterThanOrEqual(0);
  expect(traffic.drivers[0].target).toBe((corner + 1) % 4);
  // A parked street car goes back to its own spot.
  const parked = traffic.vehicles.find((v) => v.parked)!;
  const spot = { x: parked.position.x, z: parked.position.z };
  parked.teleport({ x: 0, z: 0 });
  traffic.restore(parked);
  expect(parked.position.x).toBeCloseTo(spot.x, 5);
  expect(parked.position.z).toBeCloseTo(spot.z, 5);
});

test('police cruisers patrol in traffic, and one taken off its loop is no longer on patrol', () => {
  const traffic = new Traffic(new THREE.Scene());
  const patrols = traffic.patrols;
  expect(patrols.map((car) => car.id).sort((a, b) => a - b)).toEqual([...PATROL_CARS]);
  expect(patrols.every((car) => car.kind === 'police')).toBe(true);
  expect(traffic.vehicles.filter((car) => car.kind === 'police' && !car.parked)).toHaveLength(
    PATROL_CARS.length,
  );
  patrols[0].controlled = true;
  expect(traffic.patrols).toHaveLength(PATROL_CARS.length - 1);
});

import { Vegetation } from '../src/world/Vegetation.js';
import { Climb, REACH, type ClimbEvent } from '../src/game/Climbing.js';
import { DAY, hourAt, parseState } from '../shared/protocol.js';
import { PHASE_HOURS, clockText, daylight } from '../src/core/Daylight.js';

test('trees: up the trunk, out along a branch, sitting, slipping, and back down', () => {
  const x = 1000,
    z = -1100,
    y = terrainHeight(x, z);
  const vegetation = new Vegetation();
  vegetation.add('broadleaf', x, y, z, 1);
  vegetation.add('shrub', x + 20, terrainHeight(x + 20, z), z, 1);
  const tree = vegetation.treeNear(x + 0.9, z, REACH)!;
  expect(tree.species).toBe('broadleaf');
  expect(tree.limbs[0].trunk).toBe(true);
  expect(tree.limbs[0].children.length).toBeGreaterThan(3);
  // Out of arm's reach, or only a shrub: nothing to climb.
  expect(vegetation.treeNear(x + 3, z, REACH)).toBeNull();
  expect(vegetation.treeNear(x + 20.5, z, REACH)).toBeNull();

  const character = new Character(new THREE.Scene());
  const city = fakeCity();
  const input = Object.assign(Object.create(Input.prototype) as Input, {
    keys: new Set<string>(),
    firing: false,
  });
  const climb = new Climb();
  const run = (seconds: number, ...keys: string[]) => {
    input.keys = new Set(keys);
    const events: (ClimbEvent | null)[] = [];
    for (let i = 0; i < seconds * 60 && climb.active; i++)
      events.push(climb.update(1 / 60, input, character, city, 0));
    return events;
  };
  character.position.set(x + 0.9, y + 0.3, z);
  expect(climb.grab(character, tree)).toBe(true);
  run(1.5, 'KeyW');
  expect(character.climbing!.height).toBeGreaterThan(0.8);
  expect(character.vitals.stamina).toBeLessThan(95);
  // Chest to the bark, upright on the trunk, out of walking physics.
  const out = Math.hypot(character.position.x - x, character.position.z - z);
  expect(out).toBeGreaterThan(tree.limbs[0].r0);
  expect(out).toBeLessThan(0.9);
  expect(Math.abs(character.climbing!.pitch)).toBeLessThan(0.1);
  // A, D: around the trunk.
  const side = climb.side;
  run(1, 'KeyA');
  expect(climb.side).toBeGreaterThan(side + 0.5);
  // Over the fork and out along a branch, lying on it, until it is too thin to hold.
  const events = run(12, 'KeyW');
  expect(tree.limbs[climb.limb].trunk).toBe(false);
  expect(events).toContain('thin');
  expect(character.climbing!.height).toBeGreaterThan(4.5);
  expect(Math.abs(character.climbing!.pitch)).toBeGreaterThan(0.3);
  // Sitting on it rests the arms.
  expect(climb.interact(character)).toBe('sit');
  const tired = character.vitals.stamina;
  run(1);
  expect(character.climbing!.perch).toBe(true);
  expect(character.vitals.stamina).toBeGreaterThan(tired + 8);
  // Others are told so, and the server takes it.
  const sent = parseState({ ...character.snapshot(), wanted: 0 })!;
  expect(sent.climb).toMatchObject({ perch: true });
  expect(sent.climb!.height).toBeGreaterThan(4);
  expect(climb.interact(character)).toBe('hold');
  // All the way back: along the branch, onto the trunk, down to the ground.
  expect(run(20, 'KeyS')).toContain('down');
  expect(climb.active).toBe(false);
  expect(character.climbing).toBeNull();
  expect(character.grounded).toBe(true);
  expect(character.position.y).toBeCloseTo(
    terrainHeight(character.position.x, character.position.z) + 0.3,
  );

  // Out of stamina on the trunk, the grip goes: a fall back to the ground.
  expect(climb.grab(character, tree, true)).toBe(true);
  run(2, 'KeyW');
  character.vitals.stamina = 2;
  expect(run(2, 'KeyW')).toContain('slip');
  expect(climb.active).toBe(false);
  for (let i = 0; i < 120; i++) character.update(1 / 60, input, city, 0);
  expect(character.grounded).toBe(true);
});

test('seats: driver on the left, passenger mirrored, the back seats behind, a pillion behind the rider', () => {
  const scene = new THREE.Scene();
  const car = new Vehicle(scene, 0, 0xffffff, { x: 0, z: 0 }, 0, 'sedan');
  const [driver, passenger, left, right] = [0, 1, 2, 3].map((seat) =>
    car.seatEye(seat, new THREE.Vector3()),
  );
  expect(driver.x).toBeLessThan(0);
  expect(passenger.x).toBeCloseTo(-driver.x, 5);
  expect(passenger.z).toBeCloseTo(driver.z, 5);
  expect(left.x).toBeCloseTo(driver.x, 5);
  expect(right.x).toBeCloseTo(-driver.x, 5);
  expect(left.z).toBeGreaterThan(driver.z + 0.5);
  // The world eye still follows the body.
  car.teleport({ x: 10, z: 20 });
  car.body.updateWorldMatrix(true, false);
  const eye = car.eye(new THREE.Vector3(), true);
  expect(eye.x).toBeCloseTo(10 + passenger.x, 3);
  const bike = new Vehicle(scene, 1, 0xffffff, { x: 0, z: 0 }, 0, 'motorcycle');
  const rider = bike.seatEye(0, new THREE.Vector3()),
    pillion = bike.seatEye(1, new THREE.Vector3());
  // The pillion sits on the centre line behind the rider, a little higher up.
  expect(pillion.x).toBeCloseTo(rider.x, 5);
  expect(pillion.z).toBeGreaterThan(rider.z + 0.3);
  expect(pillion.y).toBeGreaterThan(rider.y);
});

test('the sport bike: fastest of all, its gears, lean, wheelie, stand, and falling with nobody on it', () => {
  const scene = new THREE.Scene(),
    world = new CollisionWorld([]);
  const bike = new Vehicle(scene, 1, 0xffffff, { x: 0, z: 0 }, 0, 'motorcycle');
  const rig = bike.bike!,
    box = bike.gearbox!;
  // Modelled in code: no download, both wheels turn, and it outruns every car.
  expect(VEHICLE_TYPES.motorcycle.model).toBeNull();
  expect(bike.wheels).toEqual([rig.front, rig.rear]);
  for (const type of Object.values(VEHICLE_TYPES))
    if (type !== VEHICLE_TYPES.motorcycle && type.role !== 'air')
      expect(VEHICLE_TYPES.motorcycle.speed).toBeGreaterThan(type.speed);
  // Parked: stand down and leaning a little on it; ridden: the stand goes up.
  bike.parked = true;
  for (let i = 0; i < 60; i++) bike.animate(1 / 60);
  expect(rig.stand.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.5);
  expect(bike.body.rotation.z).toBeGreaterThan(0.1);
  bike.parked = false;
  bike.controlled = true;
  // Away hard: the front lifts, the gears go up, the revs stay under the redline.
  let lifted = 0;
  const gears = new Set<number>();
  const spin = rig.rear.rotation.x;
  for (let i = 0; i < 240; i++) {
    bike.update(1 / 60, drive, world);
    lifted = Math.max(lifted, bike.body.rotation.x);
    gears.add(box.gear);
    expect(box.rpm).toBeLessThanOrEqual(14200);
  }
  expect(lifted).toBeGreaterThan(0.05);
  expect(gears.size).toBeGreaterThanOrEqual(3);
  expect(rig.rear.rotation.x).not.toBeCloseTo(spin);
  // Into a turn it leans in (a left turn leans left, positive about −z ahead).
  for (let i = 0; i < 90; i++) bike.update(1 / 60, { ...drive, steer: 1 }, world);
  expect(bike.body.rotation.z).toBeGreaterThan(0.3);
  // Off the throttle at speed: the overrun.
  for (let i = 0; i < 30; i++) bike.update(1 / 60, { ...drive, throttle: 0 }, world);
  expect(box.overrun).toBeGreaterThan(0);
  // Jumped off at speed: it goes over on its side.
  bike.controlled = false;
  bike.coasting = true;
  for (let i = 0; i < 90; i++) bike.animate(1 / 60);
  expect(rig.fallen).toBeGreaterThan(0.9);
  expect(Math.abs(bike.body.rotation.z)).toBeGreaterThan(1.2);
  // A pillion's aim crosses the wire; nobody else's does.
  const base = {
    x: 0,
    y: 0,
    z: 0,
    angle: 0,
    speed: 0,
    weapon: 1,
    aiming: false,
    dead: false,
    health: 100,
    wanted: 0,
  };
  const sent = parseState({ ...base, ride: 'player-1.1', aim: { yaw: 9, pitch: 0.2 } })!;
  expect(sent.aim).toEqual({ yaw: Math.PI, pitch: 0.2 });
  expect(parseState({ ...base, aim: { yaw: 1, pitch: 0 } })!.aim).toBeUndefined();
});

test('a car placed from network updates turns with its driver instead of sliding sideways', () => {
  const scene = new THREE.Scene();
  const car = new Vehicle(scene, 0, 0xffffff, { x: 0, z: 0 }, 0, 'sedan');
  car.angle = 1.2;
  car.orient(() => 0);
  expect(car.mesh.rotation.y).toBeCloseTo(1.2, 5);
  expect(car.mesh.rotation.x).toBeCloseTo(0, 5);
  // Uphill ahead: the nose lifts.
  car.angle = 0;
  car.orient((_x, z) => -z * 0.2);
  expect(car.mesh.rotation.x).toBeGreaterThan(0.1);
});

test('the world clock: a 48-minute day, 65% daylight and 35% night, blended smoothly', () => {
  // A game day passes in 48 real minutes, the same in every world from the same moment.
  expect(DAY.seconds).toBe(48 * 60);
  expect(hourAt(6, 0)).toBe(6);
  expect(hourAt(6, DAY.seconds / 4)).toBeCloseTo(12);
  expect(hourAt(23, DAY.seconds / 12)).toBeCloseTo(1);
  // Minute by minute through a day: night (by the sky) 35% of it, between sunset and sunrise.
  let night = 0;
  for (let minute = 0; minute < 1440; minute++) {
    const light = daylight(minute / 60);
    if (light.phase === 'night') night++;
    expect(light.night).toBeGreaterThanOrEqual(0);
    expect(light.night).toBeLessThanOrEqual(1);
  }
  expect(night / 1440).toBeCloseTo(0.35, 2);
  expect(daylight(DAY.sunset + 0.05).phase).toBe('night');
  expect(daylight(DAY.sunset - 0.05).phase).toBe('sunset');
  expect(daylight(DAY.sunrise + 0.05).phase).toBe('sunset');
  expect(daylight(13).phase).toBe('day');
  // No jumps: a game minute never changes the light by more than a little.
  for (let minute = 0; minute < 1440; minute++)
    expect(Math.abs(daylight((minute + 1) / 60).night - daylight(minute / 60).night)).toBeLessThan(
      0.03,
    );
  // The times Settings jumps to look like what they are named.
  for (const [phase, hour] of Object.entries(PHASE_HOURS)) expect(daylight(hour).phase).toBe(phase);
  expect(clockText(0)).toBe('00:00');
  expect(clockText(13.5)).toBe('13:30');
  expect(clockText(23.999)).toBe('23:59');
});

import { CHARGE, MOVES, Melee, STRIKE, STYLES, WHOOSH, movePose } from '../src/game/Melee.js';

test('melee blows land once at their moment, chain into combos only when pressed again, and tire the arms', () => {
  const sword = WEAPONS[7];
  const melee = new Melee();
  let spent = 0;
  const spend = (amount: number) => (spent += amount);
  spent += melee.attack(sword, 100) ?? 0;
  expect(melee.move?.name).toBe('slash');
  const events: number[] = [];
  // Pressed again: the cut lands once, then the return cut follows from its chain point.
  for (let i = 0; i < 40 && melee.move?.name === 'slash'; i++) {
    melee.attack(sword, 100);
    events.push(melee.update(1 / 30, sword, 100, spend));
  }
  expect(events.filter((e) => e & WHOOSH)).toHaveLength(1);
  expect(events.filter((e) => e & STRIKE)).toHaveLength(1);
  expect(melee.move?.name).toBe('backhand');
  // The slash committed the body for its wind-up only: the blow landed at 0.42 s of the
  // clip, about a third of a second in.
  const strikeFrame = events.findIndex((e) => e & STRIKE);
  expect((strikeFrame + 1) / 30).toBeCloseTo(MOVES.slash.hit / MOVES.slash.rate, 1);
  // Let be: the return cut runs out and the combo starts over.
  for (let i = 0; i < 60 && melee.move; i++) melee.update(1 / 30, sword, 100, spend);
  expect(melee.move).toBeNull();
  melee.attack(sword, 100);
  expect(melee.move?.name).toBe('slash');
  expect(spent).toBe(MOVES.slash.stamina + MOVES.backhand.stamina);
  // Out of breath, a blow is slower and weaker.
  melee.reset();
  melee.attack(WEAPONS[9], 0);
  // Another run of punches, starting its own way.
  expect(melee.move?.name).toBe('jab');
  expect(melee.power).toBeLessThan(1);
});

test('a held blow winds up, and let go in the bright part of the bar it is a critical', () => {
  const dt = 1 / 60,
    fists = WEAPONS[9]!;
  const throwAfter = (seconds: number, weapon = fists) => {
    const melee = new Melee();
    melee.attack(weapon, 100);
    let wound = 0;
    for (let i = 0; i < 400 && wound < seconds; i++) {
      melee.hold(true, dt, weapon, 100);
      melee.update(dt, weapon, 100, () => {});
      wound = melee.charge ?? (wound ? seconds : 0);
    }
    melee.hold(false, dt, weapon, 100);
    return melee;
  };
  const early = throwAfter(0.3),
    right = throwAfter((CHARGE.perfect[0] + CHARGE.perfect[1]) / 2),
    late = throwAfter(1.4);
  expect([early.move?.name, early.critical]).toEqual(['uppercut', false]);
  expect([right.move?.name, right.critical]).toEqual(['uppercut', true]);
  expect(late.critical).toBe(false);
  expect(right.power).toBeGreaterThan(late.power * 1.5);
  expect(late.power).toBeGreaterThanOrEqual(early.power);
  // Held on and on, the arms give out and it is thrown for nothing.
  const tired = throwAfter(CHARGE.limit + 1);
  expect(tired.charge).toBeNull();
  expect(tired.power).toBeLessThan(1);
  expect(throwAfter(0.85, WEAPONS[7]!).move?.name).toBe('cleave');
  // A tap is only a jab.
  const tap = new Melee();
  tap.attack(fists, 100);
  tap.hold(true, dt, fists, 100);
  tap.hold(false, dt, fists, 100);
  expect(tap.move?.name).toBe('jab');
});

test('a guard raised in time parries, and opens the other side to a riposte; kicks break guards', () => {
  const character = new Character(new THREE.Scene());
  character.arsenal.level = 4;
  character.equip(7);
  character.position.set(0, 0.3, 0);
  const { melee, vitals } = character;
  const weapon = WEAPONS[7]!;
  const step = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) melee.update(1 / 60, weapon, 100, () => {});
  };
  const parries: number[] = [];
  character.onParry = (from) => parries.push(from.z);
  step(0.5);
  melee.guarding = true;
  step(0.1);
  expect(vitals.damage(60, 'melee', { x: 0, z: -1.5 })).toBe(false);
  expect(parries).toEqual([-1.5]);
  expect([vitals.health, vitals.stamina]).toEqual([100, 100]);
  // Straight back in: a critical.
  melee.guarding = false;
  melee.attack(weapon, 100);
  expect([melee.move?.name, melee.critical]).toEqual(['riposte', true]);
  step(1.5);
  // Held up for a while, it only blocks; dropping and raising it at once does not parry either.
  melee.guarding = true;
  step(0.6);
  expect(vitals.damage(10, 'melee', { x: 0, z: -1.5 })).toBe(true);
  melee.guarding = false;
  step(0.05);
  melee.guarding = true;
  step(0.05);
  expect(melee.parrying).toBe(false);
  expect(parries).toHaveLength(1);
  // A boot takes the breath out of a guard.
  vitals.immunity = 0;
  vitals.stamina = 60;
  vitals.damage(40, 'melee', { x: 0, z: -1.5, kick: true });
  expect(melee.guarding).toBe(false);
  // Whoever is parried cannot strike for a moment.
  melee.rebuffed();
  expect(melee.attack(weapon, 100)).toBeNull();
  step(1);
  expect(melee.attack(weapon, 100)).toBeGreaterThan(0);
});

test('kicks follow blows high, fly out of a run, and every style has its own chain', () => {
  const character = new Character(new THREE.Scene());
  character.equip(FISTS);
  character.position.set(0, 0.3, 0);
  const { melee } = character;
  character.kick();
  expect(melee.move?.name).toBe('frontkick');
  melee.reset();
  melee.attack(WEAPONS[9]!, 100);
  character.kick();
  for (let i = 0; i < 60 && melee.move?.name === 'jab'; i++)
    melee.update(1 / 60, WEAPONS[9]!, 100, () => {});
  expect(melee.move?.name).toBe('sidekick');
  melee.reset();
  character.sprinting = true;
  character.speed = 10;
  character.kick();
  expect(melee.move?.name).toBe('flykick');
  expect(character.grounded).toBe(false);
  // Out of a jump, a blade comes down with the body.
  melee.reset();
  character.arsenal.level = 4;
  character.equip(7);
  character.attack(true, 1 / 60);
  expect(melee.move?.name).toBe('plunge');
  for (const [i, style] of STYLES.entries()) {
    melee.reset();
    melee.style = i;
    const thrown: string[] = [];
    melee.attack(WEAPONS[7]!, 100);
    for (let n = 0; n < 400 && thrown.length < style.combo.length; n++) {
      if (melee.move && melee.move.name !== thrown.at(-1)) thrown.push(melee.move.name);
      melee.attack(WEAPONS[7]!, 100);
      melee.update(1 / 60, WEAPONS[7]!, 100, () => {});
    }
    expect(thrown).toEqual(style.combo);
  }
  // Coded poses run from 0 to 1 and land where the blow does.
  const { frontkick } = MOVES;
  expect(movePose(frontkick, 0).at).toBe(0);
  expect(movePose(frontkick, frontkick.hit).at).toBeCloseTo(0.45);
  expect(movePose(frontkick, frontkick.end).at).toBeCloseTo(1);
});

test('a raised guard turns blows from ahead, gives way without stamina, and a roll slips them', () => {
  const scene = new THREE.Scene();
  const character = new Character(scene);
  character.arsenal.level = 4;
  character.equip(7);
  character.position.set(0, 0.3, 0);
  character.angle = 0;
  const vitals = character.vitals;
  const ahead = { x: 0, z: -2 },
    behind = { x: 0, z: 2 };
  character.melee.guarding = true;
  expect(vitals.damage(40, 'melee', ahead)).toBe(true);
  expect(vitals.health).toBeCloseTo(97);
  expect(vitals.stamina).toBeCloseTo(100 - 34 * 0.8);
  vitals.immunity = 0;
  vitals.damage(40, 'melee', behind);
  expect(vitals.health).toBeCloseTo(77);
  // Gunfire is not stopped by a blade.
  vitals.immunity = 0;
  vitals.damage(10, 'attack', ahead);
  expect(vitals.health).toBeCloseTo(72);
  // Spent: the guard breaks and most of the blow gets through.
  vitals.immunity = 0;
  vitals.stamina = 5;
  vitals.damage(20, 'melee', ahead);
  expect(vitals.health).toBeCloseTo(65);
  expect(character.melee.guarding).toBe(false);
  expect(character.melee.broken).toBeGreaterThan(0);
  // A dodge roll: untouchable by blades in its middle, and it costs stamina.
  vitals.stamina = 100;
  const input = Object.assign(Object.create(Input.prototype) as Input, { keys: new Set() });
  expect(character.dodge(input, 0)).toBe(true);
  expect(vitals.stamina).toBe(100 - MOVES.roll.stamina);
  character.melee.update(0.1, character.arsenal.weapon, 100, () => {});
  expect(character.melee.evading).toBe(true);
  vitals.immunity = 0;
  expect(vitals.damage(50, 'melee', ahead)).toBe(false);
  expect(vitals.health).toBeCloseTo(65);
});

test('a slash catches everyone across its arc, a thrust only the nearest, and walls stop both', () => {
  const scene = new THREE.Scene();
  const city = fakeCity({
    blocks: Array.from({ length: 8 }, () => ({ x: -490, z: 0, park: false })),
  });
  const crowd = new Pedestrians(scene, city, 2);
  const place = () => {
    Object.assign(crowd.walkers[0], { x: -1, z: -2, health: 100, down: 0 });
    Object.assign(crowd.walkers[1], { x: 1.2, z: -1.6, health: 100, down: 0 });
  };
  place();
  const character = new Character(scene);
  character.arsenal.level = 4;
  character.equip(7);
  character.position.set(0, 0.3, 0);
  character.angle = 0;
  const combat = new Combat(scene);
  expect(combat.strike(character, MOVES.slash, 1, crowd, city)).toBe(2);
  expect(crowd.walkers[0].health).toBe(30);
  expect(crowd.walkers[1].health).toBe(30);
  place();
  crowd.walkers[0].hitCooldown = crowd.walkers[1].hitCooldown = 0;
  expect(combat.strike(character, MOVES.thrust, 1, crowd, city)).toBe(1);
  place();
  crowd.walkers[0].hitCooldown = crowd.walkers[1].hitCooldown = 0;
  city.buildings.push({ x: 0, z: -0.8, width: 6, depth: 0.2, height: 4 });
  expect(combat.strike(character, MOVES.slash, 1, crowd, city)).toBe(0);
  expect(crowd.walkers[0].health).toBe(100);
});

test('a line stops when its speaker dies or is left behind, and what they had queued with it', () => {
  const said: string[] = [];
  let stops = 0,
    subtitle = '';
  const dialogue = new Dialogue(
    { say: (text) => (said.push(text), 5), stop: () => void stops++ },
    { subtitle: (_, text) => (subtitle = text) },
  );
  let away: number | null = 3;
  const walker = {
    name: 'WALKER',
    voice: { body: 'female' as const, seed: 0.4 },
    away: () => away,
  };
  dialogue.say(walker, 'Lovely morning.');
  dialogue.say(walker, 'And another thing.');
  dialogue.update(0.1);
  expect(subtitle).toBe('Lovely morning.');
  // Walked off: silence at once, and the second line is never heard.
  away = EARSHOT + 1;
  dialogue.update(0.1);
  expect(stops).toBe(1);
  expect(subtitle).toBe('');
  expect(dialogue.busy).toBe(false);
  // A shout carries further, but not from the dead.
  const shouting = { ...walker, voice: { ...walker.voice, urgent: true } };
  away = (EARSHOT + SHOUTING) / 2;
  dialogue.say(shouting, 'Help!');
  dialogue.update(0.1);
  expect(subtitle).toBe('Help!');
  away = null;
  dialogue.update(0.1);
  expect(subtitle).toBe('');
  // Someone else waiting to speak is not cut off with them, and a radio has no distance.
  away = 2;
  dialogue.say(walker, 'As I was saying');
  dialogue.say({ name: 'RADIO', voice: walker.voice }, 'Come in.');
  dialogue.update(0.1);
  away = null;
  dialogue.update(0.1);
  expect(subtitle).toBe('Come in.');
  expect(said).toEqual(['Lovely morning.', 'Help!', 'As I was saying', 'Come in.']);
});

test('sound comes back when opening the microphone takes the output away', async () => {
  class FakeContext extends EventTarget {
    state = 'running';
    currentTime = 0;
    calls: string[] = [];
    become(state: string) {
      this.state = state;
      this.dispatchEvent(new Event('statechange'));
    }
    suspend() {
      this.calls.push('suspend');
      this.become('suspended');
      return Promise.resolve();
    }
    resume() {
      this.calls.push('resume');
      if (this.state !== 'running') this.become('running');
      return Promise.resolve();
    }
  }
  const context = new FakeContext();
  const release = keepSounding(context as unknown as AudioContext);
  // Interrupted by the device: resumed at once.
  context.become('interrupted');
  expect(context.state).toBe('running');
  // Still "running", but into the old output: closed and opened again, exactly once.
  context.calls = [];
  reopenOutputs();
  await expect.poll(() => context.calls).toEqual(['suspend', 'resume']);
  expect(context.state).toBe('running');
  // Two changes in quick succession end up sounding too.
  reopenOutputs();
  reopenOutputs();
  await expect.poll(() => context.calls.length).toBe(6);
  expect(context.state).toBe('running');
  release();
  context.become('suspended');
  expect(context.state).toBe('suspended');
});
