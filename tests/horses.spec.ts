import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { terrainHeight } from '../src/world/Terrain.js';
import { Vehicle, type VehicleWorld } from '../src/entities/Vehicle.js';
import { Animal } from '../src/entities/animals/Animal.js';
import { AnimalModel } from '../src/entities/animals/AnimalModels.js';
import { ANIMAL_KINDS, COATS, HORSE_COATS } from '../src/entities/animals/Coats.js';
import { Stable } from '../src/game/Stable.js';
import { HORSES, HORSE_CARS_FROM, HORSE_PRICE } from '../shared/horses.js';
import { passengerSeats } from '../shared/protocol.js';
import { withoutPainting } from './helpers/city.js';

const idle = { throttle: 0, steer: 0, boost: false, brake: false, idle: false };
const flat: VehicleWorld = { resolve: () => false, groundAt: () => 0 };
const model = (kind: (typeof ANIMAL_KINDS)[number]) => {
  const file = readFileSync(`public/assets/animals/${kind}.bin`);
  return new AnimalModel(
    kind,
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
    new THREE.MeshStandardMaterial(),
  );
};
const horse = () => new Vehicle(new THREE.Scene(), HORSE_CARS_FROM, 1, { x: 0, z: 0 }, 0, 'horse');
const run = (car: Vehicle, seconds: number, input: Partial<typeof idle>, world = flat) => {
  for (let t = 0; t < seconds; t += 1 / 60) car.update(1 / 60, { ...idle, ...input }, world);
};

test('a horse canters, gallops while it has the wind, and pulls up', () => {
  const car = horse();
  run(car, 5, { throttle: 1 });
  expect(car.speed).toBeCloseTo(11.5, 1);
  run(car, 3, { throttle: 1, boost: true });
  expect(car.speed).toBeGreaterThan(18);
  run(car, 14, { throttle: 1, boost: true });
  expect(car.speed).toBeLessThan(18.5);
  run(car, 2.5, { throttle: -1 });
  expect(car.speed).toBeLessThan(0.3);
  expect(car.speed).toBeGreaterThan(-1.5);
});
test('it turns on the spot, which no car does', () => {
  const car = horse();
  run(car, 1, { steer: 1 });
  expect(car.angle).toBeGreaterThan(1);
  expect(Math.hypot(car.position.x, car.position.z)).toBeLessThan(0.2);
});
test('it jumps from a canter, clears a fence and lands on its feet', () => {
  const car = horse();
  run(car, 4, { throttle: 1 });
  let top = 0;
  run(car, 1 / 60, { throttle: 1, brake: true });
  expect(car.airborne).toBe(true);
  for (let i = 0; i < 90; i++) {
    car.update(1 / 60, { ...idle, throttle: 1 }, flat);
    top = Math.max(top, car.position.y);
  }
  expect(top).toBeGreaterThan(1);
  expect(car.airborne).toBe(false);
  expect(car.speed).toBeGreaterThan(10);
});
test('two people ride it at most', () => expect(passengerSeats('horse')).toBe(1));

test('every horse stands in the open, in its own coat, on dry level ground', () => {
  let city!: City;
  withoutPainting(() => (city = new City(new THREE.Scene())));
  expect(new Set(HORSES.map((h) => h.coat)).size).toBe(HORSE_COATS.length);
  for (const spec of HORSES) {
    const y = terrainHeight(spec.x, spec.z);
    expect(y, spec.name).toBeGreaterThan(0.5);
    const spot = { x: spec.x, z: spec.z };
    expect(city.resolve(spot, 1.6, 0, 0, y), `${spec.name} is inside something`).toBe(false);
  }
  // One whistled for comes to its owner.
  const stable = new Stable(city, () => 'ANA');
  const car = horse();
  const at = new THREE.Vector3(
    HORSES[3]!.x,
    terrainHeight(HORSES[3]!.x, HORSES[3]!.z),
    HORSES[3]!.z,
  );
  const from = stable.setsOutFrom(null, at, 0);
  car.teleport(from, from.angle);
  expect(car.position.distanceTo(at)).toBeGreaterThan(30);
  stable.call(car);
  for (let i = 0; i < 60 * 25 && !car.parked; i++) stable.update(1 / 60, at);
  expect(car.parked).toBe(true);
  expect(Math.hypot(car.position.x - at.x, car.position.z - at.z)).toBeLessThan(6);
});
test('a horse is bought with a second T, and then carries nobody else', () => {
  const stable = new Stable(null as never, () => 'ANA');
  const car = horse();
  const bought: string[] = [];
  const said: string[] = [];
  stable.onBuy = (spec) => bought.push(spec.id);
  stable.buy(car, 1, HORSE_PRICE - 1, (text) => said.push(text));
  stable.buy(car, 1, HORSE_PRICE, (text) => said.push(text));
  expect(bought).toEqual([]);
  stable.buy(car, 2, HORSE_PRICE, (text) => said.push(text));
  expect(bought).toEqual(['horse-1']);
  expect(stable.mayRide(car)).toBe(true);
  stable.setOwners([{ horse: 'horse-1', owner: 'LEO' }]);
  expect(stable.mayRide(car)).toBe(false);
  stable.setOwners([{ horse: 'horse-1', owner: 'ANA' }]);
  expect(stable.mayRide(car)).toBe(true);
  expect(stable.mine?.name).toBe(HORSES[0]!.name);
});

for (const kind of ANIMAL_KINDS)
  test(`${kind}: feet stay on the ground at every pace, in every coat`, () => {
    const made = model(kind);
    const foot = new THREE.Vector3();
    for (const coat of COATS[kind]) expect(made.dress(coat).full.attributes.color).toBeTruthy();
    const animal = new Animal(made, COATS[kind][0]!);
    const pace = animal.leg;
    for (const speed of [0, 1, 2, 4, 8, 13].map((v) => v * pace)) {
      if (kind === 'elephant' && speed > 8) continue;
      for (let i = 0; i < 120; i++) animal.update(1 / 60, { speed });
      let lowest = Infinity,
        highest = -Infinity;
      for (let i = 0; i < 90; i++) {
        animal.update(1 / 60, { speed });
        animal.root.updateMatrixWorld(true);
        const feet = ['foreDL', 'foreDR', 'hindDL', 'hindDR'].map(
          (name) => animal.bone(name).getWorldPosition(foot).y,
        );
        lowest = Math.min(lowest, ...feet);
        highest = Math.max(highest, ...feet);
      }
      const rest = Math.min(
        ...made.bones.filter((b) => /^(fore|hind)D/.test(b.name)).map((b) => b.at[1]),
      );
      expect(lowest, `${speed} m/s`).toBeGreaterThan(rest - 0.05 * animal.leg);
      expect(Number.isFinite(highest)).toBe(true);
      expect(highest, `${speed} m/s`).toBeLessThan(animal.leg);
    }
  });
