import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { RaceProps, RAMPS } from '../src/world/RaceProps.js';
import { PracticeRace, RIVALS, SOLO } from '../src/game/PracticeRace.js';
import { RaceDriver } from '../src/game/RaceDriver.js';
import { RaceGuide } from '../src/game/RaceGuide.js';
import {
  BRIDGE,
  GATES_TOTAL,
  GRID,
  ROUTES,
  START_LINE,
  along,
  heading,
  routeOf,
} from '../shared/race.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import type { VehicleKind } from '../src/entities/VehicleTypes.js';
import { withoutPainting } from './helpers/city.js';
import { race } from './helpers/racer.js';

/** The Sundust Run, driven with the game's own cars over the real ground. */
let city: City;
let props: RaceProps;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
    props = new RaceProps(city);
  });
});

test('all three ways can be driven clean, and none is a sure win: the hardest is a little quicker', () => {
  for (const kind of ['sports', 'taxi', 'gtr', 'van'] satisfies VehicleKind[]) {
    const drives = ROUTES.map((route) => race(route, kind, city));
    for (const [i, drive] of drives.entries()) {
      expect(drive.finished, `${kind} ${ROUTES[i]!.id}`).toBe(true);
      expect(drive.hits, `${kind} ${ROUTES[i]!.id}`).toEqual([]);
    }
    const [coast, cave, bridge] = drives.map((d) => d.time) as [number, number, number];
    expect(bridge, kind).toBeLessThan(cave);
    // A few seconds either way: one mistake on the hard way gives it all back.
    expect(Math.abs(coast - bridge) / coast, kind).toBeLessThan(0.06);
  }
  const lengths = ROUTES.map((r) => r.length);
  expect(lengths[0]).toBeGreaterThan(lengths[1]! + 200);
  expect(lengths[1]).toBeGreaterThan(lengths[2]! + 200);
});

test('the broken bridge is cleared at speed, and dropped into without it', () => {
  const route = routeOf('bridge');
  const lip =
    route.s[route.line.findIndex((p) => Math.abs(p.z - BRIDGE.z) < 3 && p.x < BRIDGE.lip)]!;
  const far =
    route.s[route.line.findIndex((p) => Math.abs(p.z - BRIDGE.z) < 3 && p.x < BRIDGE.far)]!;
  const from = lip - 60;
  const fast = race(route, 'van', city, { from, to: far + 40, speed: 30 });
  expect(fast.finished).toBe(true);
  expect(fast.jump).toBeGreaterThan(BRIDGE.lip - BRIDGE.far - 2);
  // Rolling off the end slowly leaves a car at the bottom, not on the far side.
  const car = new Vehicle(new THREE.Scene(), 0, 0xffffff, { x: BRIDGE.lip + 3, z: BRIDGE.z });
  car.angle = Math.PI / 2;
  car.position.y = city.groundAt(car.position.x, BRIDGE.z, BRIDGE.y + 3) + 0.05;
  car.speed = 6;
  const roll = { throttle: 0, steer: 0, boost: false, brake: false };
  for (let i = 0; i < 240; i++) car.update(1 / 60, roll, city);
  expect(car.position.x).toBeLessThan(BRIDGE.lip);
  expect(car.position.y).toBeLessThan(BRIDGE.y - 7);
});

test('the ramps are only there during a race, and throw a car through their hoops', () => {
  for (const [i, ramp] of RAMPS.entries()) {
    const route = routeOf(ramp.route);
    const d = heading(route.line, route.s, ramp.at);
    const p = along(route.line, route.s, ramp.at);
    const x = p.x - d.z * ramp.side + d.x * (ramp.length - 0.3),
      z = p.z + d.x * ramp.side + d.z * (ramp.length - 0.3);
    props.show(false);
    const ground = city.groundAt(x, z, 60, 60);
    props.show(true);
    expect(city.groundAt(x, z, 60, 60) - ground).toBeGreaterThan(ramp.rise * 0.9);
    // Round it on the left the road is as it was.
    expect(city.groundAt(p.x + d.z * 2, p.z - d.x * 2, 60, 60) - ground).toBeLessThan(1.5);
    const lane = {
      ...route,
      line: route.line.map((q, k) => {
        const h = heading(route.line, route.s, route.s[k]!);
        return { x: q.x - h.z * ramp.side, z: q.z + h.x * ramp.side };
      }),
    };
    const drive = race(lane, 'gtr', city, { from: ramp.at - 60, to: ramp.at + 90, speed: 40 });
    expect(drive.jump).toBeGreaterThan(18);
    expect(drive.hits).toEqual([]);
    const hoop = props.hoops[i]!;
    expect(Math.hypot(hoop.x - x, hoop.z - z)).toBeLessThan(20);
  }
  props.show(false);
});

/** Drive the middle of a route from one distance to another, at 40 m/s. */
function follow(guide: RaceGuide, id: 'coast' | 'cave' | 'bridge', from: number, to: number) {
  const route = routeOf(id);
  const way = Math.sign(to - from);
  const alarms = new Set<string>();
  for (let at = from; way * (to - at) > 0; at += way * 2) {
    const p = along(route.line, route.s, at),
      d = heading(route.line, route.s, at);
    guide.update(0.05, p, d.x * 40 * way, d.z * 40 * way);
    if (guide.astray) alarms.add(guide.astray);
  }
  return alarms;
}

test('the guide knows which way was taken, never cries wolf, and sees a car turned round', () => {
  for (const route of ROUTES) {
    const guide = new RaceGuide();
    expect([...follow(guide, route.id, -0.5, route.length + 6)], route.id).toEqual([]);
    expect(guide.tracker.finished, route.id).toBe(true);
    expect(guide.tracker.passed).toBe(GATES_TOTAL);
    expect(guide.tracker.route).toBe(route.id);
    expect(guide.route.id).toBe(route.id);
  }
  for (const route of ROUTES) {
    const guide = new RaceGuide();
    const turned = route.splits + 500;
    follow(guide, route.id, -0.5, turned);
    expect(guide.astray).toBeNull();
    expect([...follow(guide, route.id, turned, turned - 120)], route.id).toEqual(['wrong-way']);
    expect([...follow(guide, route.id, turned - 60, turned + 60)].at(-1), route.id).not.toBe(
      'missed',
    );
    expect(guide.astray).toBeNull();
  }
});

test('R puts a car back where it was on the road, never ahead, and never past the jump', () => {
  const guide = new RaceGuide();
  follow(guide, 'cave', -0.5, 2300);
  let spot = guide.spot();
  let at = along(routeOf('cave').line, routeOf('cave').s, 2290);
  expect(Math.hypot(spot.x - at.x, spot.z - at.z)).toBeLessThan(8);
  const bridge = routeOf('bridge');
  const gap = bridge.s[bridge.line.findIndex((p) => Math.abs(p.z - BRIDGE.z) < 3 && p.x < 1546)]!;
  const fallen = new RaceGuide();
  follow(fallen, 'bridge', -0.5, gap);
  spot = fallen.spot();
  expect(spot.x).toBeGreaterThan(BRIDGE.lip + 60);
  expect(Math.abs(spot.z - BRIDGE.z)).toBeLessThan(6);
  // Facing the jump, on solid ground, with room to get up to speed.
  expect(-Math.sin(spot.angle)).toBeLessThan(-0.9);
  const run = race(bridge, 'van', city, {
    from: bridge.s[bridge.line.findIndex((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 3)]!,
    to: gap + 60,
  });
  expect(run.finished).toBe(true);
  expect(run.hits).toEqual([]);
  at = spot;
  fallen.moved(at);
  expect(fallen.astray).toBeNull();
});

test("the driver's count of gates falls back to the server's when it stays behind", () => {
  const guide = new RaceGuide();
  const { gate } = guide.tracker.next()[0]!;
  const near = { x: gate.x - gate.dx * 4, z: gate.z - gate.dz * 4 };
  guide.moved(near);
  guide.agree(0.1, 0);
  guide.update(0.1, { x: gate.x + gate.dx, z: gate.z + gate.dz }, gate.dx * 40, gate.dz * 40);
  expect(guide.tracker.passed).toBe(1);
  guide.agree(1, 0);
  expect(guide.tracker.passed).toBe(1);
  guide.agree(2, 0);
  expect(guide.tracker.passed).toBe(0);
});

/** Solo play with the player's car driven by the computer, at up to `pace` m/s. */
function practise(kind: VehicleKind, pace = Infinity) {
  const car = new Vehicle(new THREE.Scene(), 1, 0xffffff, START_LINE, 0, kind);
  const world = {
    scene: new THREE.Scene(),
    city,
    vehicle: car as Vehicle | null,
    focus: car.position,
    best: null as number | null,
    record: (seconds: number) => (world.best = seconds),
    dress: () => undefined,
    toast: () => undefined,
  };
  const practice = new PracticeRace(world);
  const driver = new RaceDriver(routeOf('coast'), car, { pace });
  let finish: { order: string[]; note: string } | null = null;
  practice.onDone = (racers, note) => (finish = { order: racers.map((r) => r.id), note });
  const run = () => {
    finish = null;
    car.teleport(START_LINE, 0);
    expect(practice.prompt()!.key).toBe('Y');
    expect(practice.start()).toBe(true);
    const grid = GRID[0]!;
    car.teleport(grid, grid.angle);
    driver.from(0);
    for (let i = 0; i < 300 * 60 && !finish; i++) {
      practice.update(1 / 60, true);
      if (practice.state && practice.clock >= practice.state.go)
        car.update(1 / 60, driver.drive(), city);
    }
    return finish as { order: string[]; note: string } | null;
  };
  return { practice, world, run };
}

test('a practice race: three drivers, one down each way, can be beaten, and the best time is kept', () => {
  const quick = practise('sports');
  const result = quick.run()!;
  expect(result.order[0]).toBe(SOLO);
  expect(result.order).toHaveLength(RIVALS.length + 1);
  expect(result.note).toContain('new best');
  expect(quick.world.best).toBeGreaterThan(80);
  expect(quick.practice.rivals).toEqual([]);
  // Dawdle and they win.
  expect(practise('sports', 30).run()!.order[0]).not.toBe(SOLO);
});

test('the practice drivers get round by themselves in any car', () => {
  for (const kind of ['sports', 'van', 'f40', 'compact'] satisfies VehicleKind[]) {
    const { practice, world } = practise(kind);
    practice.start();
    const went = practice.rivals.map((r) => r.state);
    let jumps = 0;
    const last = practice.rivals.map((r) => r.car.position.clone());
    for (let i = 0; i < 300 * 60 && went.some((r) => r.time === null); i++) {
      practice.update(1 / 60, true);
      practice.rivals.forEach((r, k) => {
        if (r.car.position.distanceTo(last[k]!) > 8) jumps++;
        last[k]!.copy(r.car.position);
      });
    }
    expect(
      went.map((r) => r.route),
      kind,
    ).toEqual(RIVALS.map((r) => r.route));
    expect(jumps, `${kind}: never put back on the road`).toBe(0);
    const times = went.map((r) => r.time!);
    expect(Math.max(...times) - Math.min(...times), kind).toBeLessThan(25);
    // Getting out calls it off, and a bike cannot start one.
    world.vehicle = null;
    practice.update(1 / 60, true);
    expect(practice.state).toBeNull();
    expect(practice.start()).toBe(false);
  }
});
