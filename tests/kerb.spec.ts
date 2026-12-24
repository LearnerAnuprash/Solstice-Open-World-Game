import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { KerbCars, kerbPlan } from '../src/world/KerbCars.js';
import { Pedestrians } from '../src/entities/Pedestrians.js';
import type { Vehicle } from '../src/entities/Vehicle.js';
import { MISSIONS } from '../server/coop.js';
import { LIMITS } from '../shared/protocol.js';
import { STREET_PEOPLE, TRAFFIC_CARS } from '../shared/npcs.js';
import { ROADS } from '../src/core/config.js';
import { withoutPainting } from './helpers/city.js';

let city: City;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
});

test('cars are parked along the streets, clear of lanes, crossings, walls and meeting points', () => {
  const spots = kerbPlan(city);
  // A few to find, never a street lined with them.
  expect(spots.length).toBeGreaterThan(80);
  expect(spots.length).toBeLessThan(160);
  for (const spot of spots)
    expect(spots.filter((s) => Math.hypot(s.x - spot.x, s.z - spot.z) < 60).length).toBeLessThan(9);
  expect(spots).toEqual(kerbPlan(city));
  expect(new Set(spots.map((s) => s.id)).size).toBe(spots.length);
  expect(Math.max(...spots.map((s) => s.id))).toBeLessThan(6000);
  for (const spot of spots) {
    const [dx, dz] = [spot.x, spot.z].map((v) => Math.min(...ROADS.map((r) => Math.abs(v - r))));
    const across = Math.min(dx!, dz!),
      along = Math.max(dx!, dz!);
    // Traffic keeps to 5 m from the middle, and a car is 2.2 m wide.
    expect(across).toBeGreaterThan(11);
    expect(across).toBeLessThan(13);
    expect(along).toBeGreaterThan(24);
    for (const job of MISSIONS)
      expect(Math.hypot(job.start.x - spot.x, job.start.z - spot.z)).toBeGreaterThan(6);
  }
});

test('a parked car is real near the player, stays where it is left and goes home when forgotten', () => {
  const cars = new Set<Vehicle>();
  let busy: Vehicle | null = null,
    brought = 0;
  const kerb = new KerbCars(new THREE.Scene(), city, {
    add: (car) => {
      brought++;
      cars.add(car);
    },
    remove: (car) => cars.delete(car),
    busy: (car) => car === busy,
  });
  const spot = kerb.spots[50]!;
  const settle = (at: { x: number; z: number }) => {
    for (let i = 0; i < 40; i++) kerb.update(at);
  };
  const find = () => [...cars].find((car) => kerb.idOf(car) === spot.id);
  settle(spot);
  const car = find()!;
  expect(car).toBeDefined();
  expect(cars.size).toBeLessThan(45);
  // Standing anywhere, the same cars stay out: none comes and goes at the edge.
  for (const at of [spot, { x: -130, z: -239 }, { x: 40, z: 25 }, { x: 260, z: -310 }]) {
    settle(at);
    const near = kerb.spots.filter((s) => Math.hypot(s.x - at.x, s.z - at.z) < 54);
    for (const s of near) expect([...cars].some((c) => kerb.idOf(c) === s.id)).toBe(true);
    const before = brought;
    settle(at);
    expect(brought).toBe(before);
  }
  settle(spot);
  // Away and back: the same car, in its place.
  settle({ x: spot.x + 400, z: spot.z });
  expect(find()).toBeUndefined();
  settle(spot);
  expect(find()).toBe(car);
  // Driven a street away and left: still there, until the player is far from it.
  busy = car;
  car.teleport({ x: spot.x + 100, z: spot.z });
  settle(car.position);
  busy = null;
  settle(car.position);
  expect(find()).toBe(car);
  expect(car.position.x).toBeCloseTo(spot.x + 100);
  settle({ x: spot.x + 100, z: spot.z + 400 });
  expect(find()).toBeUndefined();
  // Another player takes it: gone here too, and back once they are done.
  settle(spot);
  kerb.take(spot.id);
  settle(spot);
  expect(find()).toBeUndefined();
  kerb.giveBack(spot.id);
  settle(spot);
  expect(find()!.position.x).toBeCloseTo(spot.x);
});

test('the crowd walks both ways, some stop to talk, and everyone finds their way back', () => {
  expect(LIMITS.pedestrians).toBe(STREET_PEOPLE + TRAFFIC_CARS);
  const crowd = new Pedestrians(new THREE.Scene(), city);
  const nobody = { x: 5000, z: 5000 };
  const run = (seconds: number, from: number) => {
    for (let t = 0; t < seconds * 30; t++) crowd.update(1 / 30, nobody, 0, from + t / 30);
    return from + seconds;
  };
  let clock = run(2, 0);
  const before = crowd.walkers.map(({ x, z }) => ({ x, z }));
  const still = crowd.walkers.filter((w) => w.still !== null);
  expect(still.length).toBeGreaterThan(60);
  expect(crowd.walkers.filter((w) => w.way < 0).length).toBeGreaterThan(60);
  clock = run(5, clock);
  crowd.walkers.forEach((w, i) => {
    const went = Math.hypot(w.x - before[i]!.x, w.z - before[i]!.z);
    if (w.still !== null) expect(went).toBeLessThan(0.01);
    else expect(went).toBeGreaterThan(1.5);
    // On the pavement, looking where they are going.
    expect(Math.max(Math.abs(w.x - w.cx), Math.abs(w.z - w.cz))).toBeGreaterThan(50);
  });
  // A pair stand face to face, a step apart.
  const [a, b] = [crowd.walkers[0]!, crowd.walkers[1]!];
  expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(1.05, 1);
  const toward = Math.atan2(-(b.x - a.x), -(b.z - a.z));
  expect(Math.cos(a.angle - toward)).toBeGreaterThan(0.95);
  expect(Math.cos(b.angle - toward)).toBeLessThan(-0.95);
  // A shot sends everyone running, and they come back to where the clock has them.
  const home = { x: a.x, z: a.z };
  crowd.scare(a, 30, 4);
  clock = run(3, clock);
  expect(Math.hypot(a.x - home.x, a.z - home.z)).toBeGreaterThan(5);
  run(40, clock);
  expect(Math.hypot(a.x - home.x, a.z - home.z)).toBeLessThan(0.05);
});
