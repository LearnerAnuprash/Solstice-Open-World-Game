import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { Agents } from '../src/entities/Agents.js';
import { Character } from '../src/entities/Character.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { Taxi, fareFor, kerbside } from '../src/game/Taxi.js';
import { ROADS } from '../src/core/config.js';
import { fakeCity } from './helpers/city.js';

/** Taxi work: one fare after another while the light is on. */
const DT = 1 / 30;

function shift() {
  const scene = new THREE.Scene();
  const venues = [
    { x: -300, z: -300, name: 'Nite Owl Market' },
    { x: 300, z: 300, name: 'Threads & Co.' },
  ];
  const city = fakeCity({ venues, landmarks: [] });
  const agents = new Agents(scene, city);
  const character = new Character(scene);
  const car = new Vehicle(scene, 0, 0xffffff, { x: 10, z: 60 }, 0, 'taxi');
  const camera = new THREE.PerspectiveCamera();
  const paid: number[] = [];
  const said: string[] = [];
  let level = 0;
  const taxi = new Taxi({
    scene,
    city,
    agents,
    assets: () => null,
    wanted: () => level,
    roadLength: (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z),
    say: (_name, _look, text) => said.push(text),
    toast: () => undefined,
    earn: (amount) => paid.push(amount),
    door: () => undefined,
    chime: () => undefined,
  });
  const run = (seconds: number, driving: Vehicle | null = car) => {
    for (let t = 0; t < seconds; t += DT) {
      taxi.update(DT, driving, camera);
      agents.update(DT, character, null, character.position);
    }
  };
  const pullUp = () => {
    const at = taxi.target!;
    car.position.set(at.x, 0, at.z);
    car.speed = 0;
  };
  return { taxi, car, agents, paid, said, run, pullUp, police: (n: number) => (level = n) };
}

test('fares come one after another while the light is on, and each one pays', () => {
  const { taxi, car, paid, said, run, pullUp, agents } = shift();
  run(5);
  expect(taxi.meter).toBeNull();
  taxi.toggle(car);
  for (let fare = 1; fare <= 3; fare++) {
    run(6);
    expect(taxi.stage.is).toBe('pickup');
    expect(agents.list.some((a) => a.tag === 'fare')).toBe(true);
    // Driving past does not count: only stopping beside them.
    pullUp();
    car.speed = 12;
    run(1);
    expect(taxi.stage.is).toBe('pickup');
    car.speed = 0;
    run(8);
    expect(taxi.stage.is).toBe('ride');
    expect(said.at(-1)).toContain(taxi.meter!.place);
    run(20);
    pullUp();
    run(0.2);
    expect(paid).toHaveLength(fare);
    expect(paid.at(-1)).toBeGreaterThan(50);
    expect(taxi.streak).toBe(fare);
  }
  taxi.toggle(car);
  expect(taxi.meter).toBeNull();
  run(20);
  // Everyone it carried has walked off, and nobody else calls.
  expect(agents.list.filter((a) => a.tag === 'fare')).toHaveLength(0);
  expect(paid).toHaveLength(3);
});

test('police, a wreck of a ride and an empty driver’s seat all cost fares', () => {
  const { taxi, car, paid, run, pullUp, police } = shift();
  taxi.toggle(car);
  police(2);
  run(10);
  expect(taxi.stage.is).toBe('looking');
  police(0);
  run(4);
  pullUp();
  run(8);
  expect(taxi.stage.is).toBe('ride');
  // They get out at the first stop once the sirens start, and pay nothing.
  police(2);
  run(1);
  expect(taxi.stage.is).toBe('looking');
  expect(paid).toHaveLength(0);
  // Leaving the cab for good ends the shift.
  run(30, null);
  expect(taxi.on).toBe(false);
});

test('quick, smooth rides tip best, and stops are by the kerb between crossings', () => {
  const quick = fareFor(600, 40, 0, 0),
    slow = fareFor(600, 200, 0, 0),
    rough = fareFor(600, 40, 1, 0);
  expect(quick.base).toBe(slow.base);
  expect(quick.tip).toBeGreaterThan(quick.base * 0.4);
  expect([slow.tip, rough.tip]).toEqual([0, 0]);
  expect(fareFor(600, 40, 0, 50).bonus).toBeLessThanOrEqual(quick.base / 2 + 1);
  for (let x = -600; x <= 600; x += 37)
    for (let z = -600; z <= 600; z += 41) {
      const stop = kerbside({ x, z }, 'here');
      const off = (v: number) => Math.min(...ROADS.map((r) => Math.abs(r - v)));
      const along = Math.max(off(stop.curb.x), off(stop.curb.z)),
        across = Math.min(off(stop.curb.x), off(stop.curb.z));
      expect(across).toBeCloseTo(9.5);
      expect(along).toBeGreaterThanOrEqual(26);
    }
});
