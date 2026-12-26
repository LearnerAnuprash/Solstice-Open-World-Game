import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { Kit, thin } from '../src/world/fair/Kit.js';
import { Carousel } from '../src/world/airport/Hall.js';
import { City } from '../src/world/City.js';
import { doing } from '../src/world/fair/People.js';
import { RoadGraph } from '../src/world/RoadGraph.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { CORE, WORLD, terrainHeight } from '../src/world/Terrain.js';
import { AIRPORT, DESERT_STRIP, SEA_LEVEL, ashore, onAirport } from '../shared/airport.js';
import { MISSIONS } from '../server/coop.js';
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

test('from afar a model loses its small parts and keeps its large ones', () => {
  const kit = new Kit(100);
  kit.box(0.05, 0.05, 0.05, 0xffffff, 1, 1, 1);
  kit.box(8, 4, 8, 0xffffff, 4, 2, 4);
  const [mesh] = kit.build(new THREE.Group());
  thin(mesh!, 5);
  expect(mesh!.geometry.drawRange.count, 'all of it from nearby').toBe(Infinity);
  thin(mesh!, 300);
  expect(mesh!.geometry.drawRange.count, 'only the large box from afar').toBe(36);
  const { max, min } = new THREE.Box3().setFromBufferAttribute(
    new THREE.BufferAttribute(
      new Float32Array(
        Array.from({ length: 36 }, (_, i) => {
          const at = mesh!.geometry.index!.getX(i),
            p = mesh!.geometry.attributes.position!;
          return [p.getX(at), p.getY(at), p.getZ(at)];
        }).flat(),
      ),
      3,
    ),
  );
  expect(max.x - min.x).toBeCloseTo(8);
});

test('the baggage belt goes all the way round without a gap', () => {
  const belt = new Carousel(1.7, 6);
  let last = { ...belt.where(0) };
  for (let i = 1; i <= 400; i++) {
    const next = { ...belt.where(i / 400) };
    expect(Math.hypot(next.x - last.x, next.z - last.z)).toBeLessThan(0.08);
    last = next;
  }
});

test('the desert strip is level and clear from end to end, and off the roads', () => {
  const { x, z, long, half } = DESERT_STRIP;
  const level = city.groundAt(x, z);
  for (let dx = -long / 2; dx <= long / 2; dx += 10)
    for (const dz of [-half, 0, half])
      expect(Math.abs(city.groundAt(x + dx, z + dz) - level)).toBeLessThan(0.3);
  const inTheWay = city.colliders.filter(
    (c) =>
      c.maxX > x - long / 2 - 50 &&
      c.minX < x + long / 2 + 50 &&
      c.maxZ > z - half + 1 &&
      c.minZ < z + half - 1,
  );
  expect(inTheWay).toEqual([]);
  // Nothing low planes would fly through, collider or not.
  expect(city.vegetation.clearAround(x, z, 20)).toEqual([]);
  for (const road of city.countryRoads)
    for (const p of road)
      expect(Math.abs(p.x - x) < long / 2 + 15 && Math.abs(p.z - z) < half + 30).toBe(false);
});

test('travellers go round the terminal without walking into anything, or each other', () => {
  const [place] = city.gatherings;
  const { people, origin } = place!;
  expect(people.length).toBeGreaterThan(90);
  const { terminal: t } = AIRPORT;
  const walls = city.colliders.filter(
    (c) => c.maxX > t.minX - 2 && c.minX < t.maxX + 12 && c.maxZ > t.minZ && c.minZ < t.maxZ,
  );
  const stuck = new Set<string>(),
    close = new Set<string>();
  // Where missions have the crew do something in here is left clear.
  const marks = MISSIONS.flatMap((job) => job.script?.stages ?? [])
    .flatMap((stage) => ('places' in stage ? stage.places : []))
    .filter((m) => m.x > t.minX && m.x < t.maxX && m.z > t.minZ && m.z < t.maxZ && (m.y ?? 0) < 5);
  expect(marks.length).toBeGreaterThan(0);
  const blocked = new Set<string>();
  let leaps = 0,
    cases = 0;
  const before = people.map(() => ({ x: NaN, z: NaN }));
  for (let clock = 0; clock < 1200; clock += 0.5) {
    const now = people.map((person) => {
      const out = doing();
      person.at(clock, out);
      return out;
    });
    now.forEach((a, i) => {
      if (a.luggage !== null) cases++;
      const last = before[i]!;
      if (Math.hypot(a.x - last.x, a.z - last.z) > 1.2) leaps++;
      Object.assign(last, { x: a.x, z: a.z });
      if (people[i]!.staff || a.act === 'sit') return;
      const x = origin.x + a.x,
        z = origin.z + a.z,
        y = origin.y + a.y;
      const hit = walls.find(
        (c) =>
          x > c.minX - 0.12 &&
          x < c.maxX + 0.12 &&
          z > c.minZ - 0.12 &&
          z < c.maxZ + 0.12 &&
          y + 1.5 > (c.minY ?? -99) &&
          y + 0.3 < (c.maxY ?? 99),
      );
      if (hit) stuck.add(`${i} ${a.act} ${x.toFixed(1)},${z.toFixed(1)}`);
    });
    // Nobody stands, or sits, in someone else.
    for (const mark of marks)
      if (now.some((a) => Math.hypot(origin.x + a.x - mark.x, origin.z + a.z - mark.z) < 0.9))
        blocked.add(mark.label ?? 'a mark');
    const resting = now.filter((a) => a.act !== 'walk');
    resting.forEach((a, i) => {
      for (const b of resting.slice(i + 1))
        if (Math.hypot(a.x - b.x, a.z - b.z) < 0.5)
          close.add(`${(origin.x + a.x).toFixed(1)},${(origin.z + a.z).toFixed(1)}`);
    });
  }
  expect([...stuck].slice(0, 20)).toEqual([]);
  expect([...close].slice(0, 20)).toEqual([]);
  expect([...blocked]).toEqual([]);
  expect(leaps).toBe(0);
  expect(cases).toBeGreaterThan(1000);
});
