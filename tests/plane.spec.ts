import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import type { Controls } from '../src/core/types.js';
import { Skydive } from '../src/entities/Skydive.js';
import type { PlaneFlight } from '../src/entities/PlaneFlight.js';
import { Traffic } from '../src/entities/Traffic.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { City } from '../src/world/City.js';
import { AIRPORT, DESERT_STRIP, onRunway } from '../shared/airport.js';
import { MISSIONS } from '../server/coop.js';
import { withoutPainting } from './helpers/city.js';

let city: City;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
});
const still: Controls = { throttle: 0, steer: 0, boost: false, brake: false };
const { runway } = AIRPORT;

/** A plane at the south end of the runway, pointing north, or wherever it is put. */
function craft(at: { x: number; z: number } = { x: runway.x, z: runway.toZ - 30 }, angle = 0) {
  const vehicle = new Vehicle(new THREE.Scene(), 1, 0x1d6f8a, at, angle, 'plane');
  vehicle.controlled = true;
  const air = vehicle.air as PlaneFlight;
  const step = (held: Partial<Controls> = {}) =>
    vehicle.update(1 / 60, { ...still, ...held }, city);
  const fly = (seconds: number, held: Partial<Controls> = {}) => {
    for (let t = 0; t < seconds; t += 1 / 60) step(held);
  };
  /** Already flying, this high and at this speed. */
  const aloft = (height: number, speed: number) => {
    vehicle.position.y = height;
    air.grounded = false;
    air.power = 1;
    air.gear = 0;
    air.lever = 0.5;
    air.airspeed = speed;
    vehicle.velocity.set(-Math.sin(vehicle.angle) * speed, -Math.cos(vehicle.angle) * speed);
  };
  return { vehicle, air, step, fly, aloft };
}

test('it takes off from the real runway with room to spare, and folds its wheels', () => {
  const { vehicle, air, step, fly } = craft();
  fly(3);
  for (let i = 0; i < 60 * 40 && air.grounded; i++) step({ throttle: 1, brake: true });
  expect(air.grounded).toBe(false);
  expect(onRunway(vehicle.position.x, vehicle.position.z)).toBe(true);
  expect(runway.toZ - vehicle.position.z).toBeLessThan(500);
  fly(8, { throttle: 1, brake: true });
  expect(vehicle.position.y).toBeGreaterThan(60);
  expect(air.gear).toBe(0);
  expect(air.condition).toBe(100);
});

test('it holds its height with the keys let go, and banks round a turn', () => {
  const { vehicle, air, fly, aloft } = craft({ x: 0, z: 0 });
  aloft(300, 70);
  fly(6);
  expect(Math.abs(vehicle.position.y - 300)).toBeLessThan(25);
  const heading = vehicle.angle;
  fly(5, { steer: 1 });
  expect(air.roll).toBeGreaterThan(0.6);
  expect(vehicle.angle - heading).toBeGreaterThan(1.1);
  fly(3);
  expect(Math.abs(air.roll)).toBeLessThan(0.1);
});

test('too slow it stalls and drops its nose, and the dive gets it flying again', () => {
  const { vehicle, air, step, fly, aloft } = craft({ x: 0, z: 0 });
  aloft(500, 60);
  fly(1, { throttle: -1 });
  let stalled = false;
  for (let i = 0; i < 60 * 30 && !stalled; i++) {
    step({ throttle: -1, brake: true });
    stalled = air.stalled;
  }
  expect(stalled).toBe(true);
  fly(2);
  expect(air.pitch).toBeLessThan(-0.1);
  fly(9, { throttle: 1 });
  expect(air.stalled).toBe(false);
  expect(vehicle.position.y).toBeGreaterThan(150);
});

test('it lands on the runway: wheels down by themselves, and stops before the end', () => {
  const { vehicle, air, step, aloft } = craft({ x: runway.x, z: runway.toZ + 500 });
  aloft(70, 55);
  air.lever = 0.25;
  let touched: { x: number; z: number } | null = null;
  for (let i = 0; i < 60 * 60; i++) {
    // Down a steady slope to the threshold, throttle shut over it.
    const { position } = vehicle;
    const wanted = 1.6 + Math.max(0, position.z - (runway.toZ - 90)) * 0.115;
    const down = position.y > wanted;
    const target = position.z > runway.toZ ? 46 : 0;
    step({
      throttle: air.airspeed > target ? -1 : 1,
      boost: down && !air.grounded,
      steer: 0,
    });
    if (air.grounded && !touched) touched = { x: position.x, z: position.z };
    if (touched && Math.abs(vehicle.speed) < 0.5) break;
  }
  expect(touched && onRunway(touched.x, touched.z)).toBe(true);
  expect(air.gear).toBe(1);
  expect(air.condition).toBeGreaterThan(60);
  expect(Math.abs(vehicle.speed)).toBeLessThan(0.5);
  expect(onRunway(vehicle.position.x, vehicle.position.z)).toBe(true);
});

test('flown into the ground it is wrecked', () => {
  const { air, step, aloft } = craft({ x: 0, z: 700 });
  aloft(260, 70);
  for (let i = 0; i < 60 * 20 && !air.wrecked && !air.grounded; i++)
    step({ throttle: 1, boost: true });
  expect(air.wrecked).toBe(true);
});

test('taxi: it steers with its nose wheel and brakes', () => {
  const { vehicle, air, step, fly } = craft({ x: -1222, z: 200 });
  fly(3);
  for (let i = 0; i < 600 && vehicle.speed < 8; i++) step({ throttle: 1 });
  fly(1.4, { throttle: -1 });
  const heading = vehicle.angle;
  fly(0.4, { steer: 1 });
  expect(vehicle.angle).toBeGreaterThan(heading + 0.03);
  fly(4, { throttle: -1 });
  expect(Math.abs(vehicle.speed)).toBeLessThan(0.1);
  expect(air.grounded).toBe(true);
});

test('every parked aircraft stands clear of walls and of the others', () => {
  const traffic = new Traffic(new THREE.Scene());
  const craft = traffic.vehicles.filter((v) => v.air);
  expect(craft.map((v) => v.kind).sort()).toEqual([
    'helicopter',
    'helicopter',
    'helicopter',
    'plane',
    'plane',
    'plane',
  ]);
  for (const v of craft) {
    const hull = v.footprint();
    hull.halfWidth = v.kind === 'plane' ? 6.6 : 5.2;
    expect(city.resolveHull(hull, v.position.y, 3)).toBe(false);
    for (const other of craft)
      if (other !== v) expect(v.position.distanceTo(other.position)).toBeGreaterThan(14);
  }
});

test('the plane: every part that moves is there, in few enough draws', () => {
  const { vehicle } = craft();
  vehicle.mesh.updateMatrixWorld(true);
  let meshes = 0,
    triangles = 0;
  const box = new THREE.Box3();
  vehicle.body.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    meshes++;
    triangles += ((o.geometry as THREE.BufferGeometry).index?.count ?? 0) / 3;
    if (!o.name.startsWith('BLUR')) box.expandByObject(o, true);
  });
  const size = box.getSize(new THREE.Vector3());
  console.log(
    `plane: ${meshes} meshes, ${triangles} triangles, ${size.toArray().map((n) => n.toFixed(1))}`,
  );
  expect(meshes).toBeLessThan(65);
  expect(triangles).toBeLessThan(90000);
  expect(size.y).toBeLessThan(5);
  for (const name of ['PROP_L', 'PROP_R', 'GEAR_L', 'GEAR_R', 'GEAR_N', 'AILERON_L', 'ELEVATOR'])
    expect(vehicle.body.getObjectByName(name)).toBeTruthy();
});

test('free fall is deadly fast; a canopy opened in time is a walk', () => {
  const fall = (openAt: number) => {
    const body = { position: new THREE.Vector3(0, 400, 0), angle: 0, fall: 0 };
    const dive = new Skydive(30, 0);
    let time = 0;
    while (body.position.y > 0 && time < 200) {
      if (body.position.y < openAt) dive.pull();
      dive.step(1 / 60, body, { throttle: body.position.y < 25 ? -1 : 0, steer: 0 }, 0);
      time += 1 / 60;
    }
    return { speed: -body.fall, time, drift: Math.hypot(body.position.x, body.position.z) };
  };
  expect(fall(0).speed).toBeGreaterThan(40);
  const safe = fall(150);
  expect(safe.speed).toBeLessThan(5);
  expect(safe.time).toBeGreaterThan(20);
  expect(safe.drift).toBeGreaterThan(80);
});

test('from the roof in Skyfall, the beach is in reach of a canopy opened early', () => {
  const body = { position: new THREE.Vector3(-262, 113, -310), angle: 0, fall: 0 };
  const { place } = MISSIONS.find(({ id }) => id === 'skyfall')!.script!.stages.at(-1) as {
    place: { x: number; z: number; radius: number };
  };
  body.angle = Math.atan2(-(place.x - body.position.x), -(place.z - body.position.z));
  const dive = new Skydive(-6, 0);
  dive.pull();
  while (body.position.y > 2) dive.step(1 / 60, body, { throttle: 0, steer: 0 }, body.angle);
  const flown = Math.hypot(body.position.x + 262, body.position.z + 310);
  expect(flown).toBeGreaterThan(Math.hypot(place.x + 262, place.z + 310) - place.radius);
});

/** Every stage of a crew mission flown in a plane, by its real physics, from standing. */
const flights = MISSIONS.flatMap(({ title, script }) => {
  const stages = script?.stages ?? [];
  const planes = new Set(
    stages.flatMap((s) => s.vehicles ?? []).flatMap((v) => (v.kind === 'plane' ? [v.key] : [])),
  );
  return stages.flatMap((stage, i) =>
    stage.do === 'fly' && planes.has(stage.vehicle) ? [{ title, stage, i }] : [],
  );
});
for (const { title, stage, i } of flights)
  test(`${title}, stage ${i + 1}: a plane can really fly through its gates`, () => {
    const [first] = stage.gates;
    // From the airport it takes off toward the first gate; from the desert, along the strip.
    const home = first!.x < -1000;
    const south = first!.z > 0;
    const { vehicle, air, step } = home
      ? craft({ x: runway.x, z: south ? runway.fromZ + 30 : runway.toZ - 30 }, south ? Math.PI : 0)
      : craft({ x: DESERT_STRIP.x + 90, z: DESERT_STRIP.z }, Math.PI / 2);
    let next = 0,
      seen = 0,
      from = vehicle.position.clone();
    for (let t = 0; t < 60 * 170 && next < stage.gates.length; t++) {
      const gate = stage.gates[next]!;
      const { position } = vehicle;
      const dx = gate.x - position.x,
        dz = gate.z - position.z,
        away = Math.hypot(dx, dz);
      const turn = Math.atan2(-dx, -dz) - vehicle.angle;
      const off = Math.atan2(Math.sin(turn), Math.cos(turn));
      const climb = (position.y - from.y) * 60;
      const want = ((gate.y! - position.y) / Math.max(away, 60)) * Math.max(air.airspeed, 1);
      from = position.clone();
      step({
        // Fast off the ground, then about 220 km/h: nobody threads gates flat out.
        throttle: air.grounded || air.airspeed < 60 ? 1 : air.airspeed > 64 ? -1 : 0,
        steer: air.grounded ? 0 : Math.max(-1, Math.min(1, off * 3)),
        brake: air.grounded ? air.airspeed > 38 : climb < want - 0.6,
        boost: !air.grounded && climb > want + 0.6,
      });
      expect(air.wrecked, `gate ${next} at ${position.x | 0}, ${position.z | 0}`).toBe(false);
      if (stage.radar) seen = position.y > stage.radar.y ? seen + 1 / 60 : 0;
      expect(seen, `seen by radar before gate ${next}`).toBeLessThan(stage.radar?.grace ?? 1);
      if (position.distanceTo(new THREE.Vector3(gate.x, gate.y, gate.z)) < gate.radius * 0.8)
        next++;
    }
    expect(next).toBe(stage.gates.length);
  });
