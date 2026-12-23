import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import type { Controls } from '../src/core/types.js';
import { Traffic } from '../src/entities/Traffic.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { City } from '../src/world/City.js';
import { AIRPORT } from '../shared/airport.js';
import { withoutPainting } from './helpers/city.js';

let city: City;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
});
const still: Controls = { throttle: 0, steer: 0, boost: false, brake: false };
const keys = (held: Partial<Controls> = {}): Controls => ({ ...still, ...held });
const pad = { x: AIRPORT.helipads[0]!.x, z: AIRPORT.helipads[0]!.z };

function craft(at: { x: number; z: number } = pad, angle = -Math.PI / 2) {
  const vehicle = new Vehicle(new THREE.Scene(), 1, 0xb3271e, at, angle, 'helicopter');
  vehicle.controlled = true;
  const air = vehicle.air!;
  const fly = (seconds: number, held: Partial<Controls> = {}) => {
    let hits = 0;
    for (let t = 0; t < seconds; t += 1 / 60) if (vehicle.update(1 / 60, keys(held), city)) hits++;
    return hits;
  };
  /** Off the ground and up to this height, then hovering. */
  const climb = (height: number) => {
    fly(3.5);
    for (let i = 0; i < 6000 && vehicle.position.y < height; i++)
      vehicle.update(1 / 60, keys({ brake: true }), city);
    fly(2);
  };
  return { vehicle, air, fly, climb };
}

test('the rotor has to spin up before it leaves the ground', () => {
  const { vehicle, air, fly } = craft();
  const pads = vehicle.position.y;
  fly(1.5, { brake: true });
  expect(air.grounded).toBe(true);
  expect(vehicle.position.y).toBeCloseTo(pads, 1);
  fly(4, { brake: true });
  expect(air.grounded).toBe(false);
  expect(vehicle.position.y).toBeGreaterThan(pads + 8);
});

test('let go of everything and it hovers where it is', () => {
  const { vehicle, air, fly, climb } = craft();
  climb(60);
  const before = vehicle.position.clone();
  fly(8);
  expect(vehicle.position.distanceTo(before)).toBeLessThan(1);
  fly(8, { throttle: 1 });
  expect(vehicle.speed).toBeGreaterThan(35);
  expect(air.pitch).toBeLessThan(-0.3);
  fly(14);
  expect(Math.abs(vehicle.speed)).toBeLessThan(3);
  expect(Math.abs(vehicle.verticalSpeed)).toBeLessThan(0.3);
});

test('it tilts, turns and slides the way the keys say', () => {
  const { vehicle, air, fly, climb } = craft(pad, 0);
  climb(80);
  const { x, z } = vehicle.position;
  fly(4, { throttle: 1 });
  expect(vehicle.position.z).toBeLessThan(z - 30);
  expect(Math.abs(vehicle.position.x - x)).toBeLessThan(2);
  fly(8);
  const angle = vehicle.angle;
  fly(1, { steer: 1 });
  expect(vehicle.angle).toBeGreaterThan(angle + 0.5);
  fly(3);
  vehicle.angle = 0;
  const side = vehicle.position.x;
  fly(3, { slide: 1 });
  expect(vehicle.position.x).toBeLessThan(side - 8);
  expect(air.roll).toBeGreaterThan(0.2);
});

test('descending at a hover always lands softly, and undamaged', () => {
  const { vehicle, air, fly, climb } = craft();
  climb(50);
  fly(20, { boost: true });
  expect(air.grounded).toBe(true);
  expect(air.condition).toBe(100);
  expect(vehicle.speed).toBe(0);
});

/** The tallest tower downtown. */
const tallest = () =>
  city.buildings
    .filter((b) => b.kind === 'tower')
    .sort((a, b) => (b.roof ?? 0) - (a.roof ?? 0))[0]!;

test('it lands on a tower roof, over a hundred meters up', () => {
  const tower = tallest();
  // Beside the stair hut in the middle.
  const spot = { x: tower.x - tower.width / 2 + 4.6, z: tower.z };
  const { vehicle, air, fly } = craft(spot, 0);
  vehicle.position.y = 150;
  air.grounded = false;
  air.power = 1;
  fly(4);
  expect(Math.hypot(vehicle.position.x - spot.x, vehicle.position.z - spot.z)).toBeLessThan(1);
  fly(40, { boost: true });
  expect(air.grounded).toBe(true);
  expect(air.condition).toBe(100);
  expect(vehicle.position.y).toBeCloseTo(tower.roof!, 0);
});

test('the one in the hangar lifts off and flies out under the roof unharmed', () => {
  const stand = new Traffic(new THREE.Scene()).vehicles.find(
    (v) => v.kind === 'helicopter' && v.position.z > 0,
  )!;
  const { vehicle, air, fly } = craft({ x: stand.position.x, z: stand.position.z }, stand.angle);
  const ground = vehicle.position.y;
  fly(3.5);
  for (let i = 0; i < 600 && vehicle.position.y < ground + 2; i++)
    vehicle.update(1 / 60, keys({ brake: true }), city);
  expect(vehicle.position.y).toBeLessThan(ground + 6);
  expect(fly(8, { throttle: 1 })).toBe(0);
  expect(vehicle.position.x).toBeLessThan(-1150);
  expect(air.condition).toBe(100);
});

test('flying into a building breaks it', () => {
  const tower = tallest();
  const { vehicle, air } = craft({ x: tower.x + tower.width / 2 + 130, z: tower.z }, Math.PI / 2);
  vehicle.position.y = tower.roof! - 12;
  air.grounded = false;
  air.power = 1;
  let struck = false;
  for (let i = 0; i < 900 && !struck; i++)
    struck = vehicle.update(1 / 60, keys({ throttle: 1 }), city);
  expect(struck).toBe(true);
  expect(vehicle.position.x).toBeGreaterThan(tower.x + tower.width / 2);
  expect(air.condition).toBeLessThan(30);
});

test('with nobody flying it falls, and blows up', () => {
  const { air, fly, climb } = craft();
  climb(70);
  fly(25, { idle: true });
  expect(air.wrecked).toBe(true);
});

test('it goes no higher than the ceiling, and a dive ends in the sea', () => {
  const { vehicle, air, fly } = craft({ x: -1700, z: 0 });
  vehicle.position.y = 610;
  air.grounded = false;
  air.power = 1;
  fly(8, { brake: true });
  expect(vehicle.position.y).toBeLessThan(635);
  vehicle.position.y = 6;
  fly(20, { boost: true });
  expect(air.ditched).toBe(true);
  expect(air.wrecked).toBe(false);
  vehicle.teleport(pad);
  expect(air.condition).toBe(100);
  expect(air.ditched).toBe(false);
});

test('the model: four seats, moving rotors and few enough draws', () => {
  const { vehicle } = craft();
  let meshes = 0,
    triangles = 0;
  vehicle.body.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    meshes++;
    const { index } = o.geometry as THREE.BufferGeometry;
    triangles += (index?.count ?? 0) / 3;
    const p = (o.geometry as THREE.BufferGeometry).getAttribute('position');
    for (let i = 0; i < p.count; i += 7) expect(Number.isFinite(p.getX(i) + p.getY(i))).toBe(true);
  });
  console.log(`helicopter: ${meshes} meshes, ${triangles} triangles`);
  expect(meshes).toBeLessThan(40);
  expect(triangles).toBeLessThan(90000);
  const eye = new THREE.Vector3();
  const seen = new Set([0, 1, 2, 3].map((seat) => vehicle.seatEye(seat, eye).toArray().join()));
  expect(seen.size).toBe(4);
  for (const name of ['ROTOR', 'TAIL_ROTOR', 'STICK', 'INSTRUMENTS'])
    expect(vehicle.body.getObjectByName(name)).toBeTruthy();
});
