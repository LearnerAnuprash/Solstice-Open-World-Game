import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { RoadGraph } from '../src/world/RoadGraph.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { CORE, WORLD, terrainHeight } from '../src/world/Terrain.js';
import { AIRPORT, SEA_LEVEL, ashore, onAirport } from '../shared/airport.js';
import { withoutPainting } from './helpers/city.js';

/** Bay City International: level where aircraft run, reached by road, open sea around it. */
let city: City;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
});

test('the airport is level, and nothing stands on its runway, taxiway or helipads', () => {
  const { island, runway, taxiway, helipads, elevation } = AIRPORT;
  for (let x = island.minX; x <= island.maxX; x += 10)
    for (let z = island.minZ; z <= island.maxZ; z += 10)
      expect(terrainHeight(x, z)).toBeCloseTo(elevation, 5);
  const clear = (minX: number, maxX: number, minZ: number, maxZ: number, what: string) => {
    const hit = city.colliders.find(
      (c) => c.maxX > minX && c.minX < maxX && c.maxZ > minZ && c.minZ < maxZ,
    );
    expect(hit, what).toBeUndefined();
  };
  for (const strip of [runway, taxiway])
    clear(
      strip.x - strip.width / 2,
      strip.x + strip.width / 2,
      strip.fromZ,
      strip.toZ,
      `strip at ${strip.x}`,
    );
  for (const pad of helipads) clear(pad.x - 10, pad.x + 10, pad.z - 10, pad.z + 10, 'helipad');
  // The way in to land from the south is over open water.
  for (let z = island.maxZ + 100; z < WORLD.maxZ; z += 50)
    expect(terrainHeight(runway.x, z)).toBeLessThan(SEA_LEVEL);
});

test('the bay is new ground: the city, the coast and the old map stay as they were', () => {
  for (let z = -600; z <= 600; z += 40) {
    expect(terrainHeight(CORE.minX, z)).toBe(0);
    expect(terrainHeight(-600, z)).toBe(0);
  }
  expect((CORE.minX - WORLD.minX) % WORLD.step).toBe(0);
  expect(city.district({ x: -800, z: 300 })).toBe('SOLSTICE BAY');
  expect(city.district({ x: -1200, z: 100 })).toBe('BAY CITY INTERNATIONAL');
});

test('a car drives from Ocean Drive over the causeway and through the gate to the runway', () => {
  const graph = new RoadGraph(city.countryRoads);
  const gate = AIRPORT.gates[1];
  const route = graph.route({ x: -555, z: 200 }, { x: AIRPORT.apron.maxX - 6, z: gate.z });
  expect(route?.length).toBeGreaterThan(5);
  const car = new Vehicle(new THREE.Scene(), 0, 0xffffff, { x: -590, z: 0 });
  car.teleport({ x: -590, z: 0 }, Math.PI / 2);
  const way = [
    [-990, 0],
    [-1010, 20],
    [-1010, 145],
    [-1030, gate.z],
    [-1100, gate.z],
    [-1200, gate.z],
    [-1290, gate.z],
  ];
  let reached = 0;
  for (let i = 0; i < 60 * 90 && reached < way.length; i++) {
    const [x, z] = way[reached]!;
    if (Math.hypot(x! - car.position.x, z! - car.position.z) < 7) reached++;
    const want = Math.atan2(-(x! - car.position.x), -(z! - car.position.z));
    const off = Math.atan2(Math.sin(want - car.angle), Math.cos(want - car.angle));
    const pace = Math.abs(off) > 0.3 ? 7 : 16;
    car.update(
      1 / 60,
      {
        throttle: car.speed < pace ? 0.7 : 0,
        steer: Math.max(-1, Math.min(1, off * 2.5)),
        boost: false,
        brake: car.speed > pace + 6,
      },
      city,
    );
  }
  expect(reached, `stopped at ${car.position.x.toFixed()},${car.position.z.toFixed()}`).toBe(
    way.length,
  );
});

test('the terminal is walked straight through, and its roof and the tower are reached', () => {
  const { terminal: t, tower } = AIRPORT;
  for (const z of [-20, 30, 80]) {
    const walker = { x: t.maxX + 8, z };
    for (let i = 0; i < 700 && walker.x > t.minX - 4; i++) {
      walker.x -= 0.1;
      city.resolve(walker, 0.4, 0, 0, AIRPORT.elevation);
    }
    expect(walker.x, `through the door at ${z}`).toBeLessThan(t.minX - 3.9);
  }
  const roof = city.ladders.find((l) => onAirport(l.x, l.z))!;
  expect(city.groundAt(roof.exit.x, roof.exit.z, roof.exit.y)).toBeCloseTo(roof.exit.y, 1);
  const lift = city.lifts.find((l) => l.name === 'control tower')!;
  expect(city.groundAt(lift.top.x, lift.top.z, lift.top.y)).toBeCloseTo(lift.top.y, 1);
  const standing = { x: lift.top.x, z: lift.top.z };
  expect(city.resolve(standing, 0.4, 0, 0, lift.top.y)).toBe(false);
  expect(Math.hypot(lift.top.x - tower.x, lift.top.z - tower.z)).toBeLessThan(8);
});

test('whoever ends up in the bay is put ashore on the nearest dry land', () => {
  for (const [x, z] of [
    [-800, 300],
    [-1500, 100],
    [-900, -40],
    [-1200, 900],
    [-700, -580],
    [-1880, 3000],
  ] as const) {
    const land = ashore(x, z);
    expect(terrainHeight(land.x, land.z), `from ${x},${z}`).toBeGreaterThan(SEA_LEVEL + 0.3);
  }
});
