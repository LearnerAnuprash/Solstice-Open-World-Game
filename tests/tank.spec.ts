import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { Agents } from '../src/entities/Agents.js';
import { Character } from '../src/entities/Character.js';
import { ARMY_GREEN, GUN_HIGH, RELOAD, shove } from '../src/entities/Tank.js';
import { blank, separation } from '../src/core/Footprint.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { Combat, type ShellContext } from '../src/game/Combat.js';
import { Police, Wanted } from '../src/game/Police.js';
import type { Pedestrians } from '../src/entities/Pedestrians.js';
import { RemotePolice } from '../src/net/RemotePolice.js';
import { crewOf, missing, response } from '../shared/police.js';
import { armored, passengerSeats } from '../shared/protocol.js';
import { fakeCity } from './helpers/city.js';

/** The police tank: how it drives, aims and fires, and what it takes to stop it. */
const DT = 1 / 30;
const still = { throttle: 0, steer: 0, brake: false, boost: false };
const tank = () => new Vehicle(new THREE.Scene(), 1, 0x39434c, { x: 0, z: 0 }, 0, 'panzer');

function chase() {
  const scene = new THREE.Scene(),
    city = fakeCity({ resolveFootprint: () => false, countryRoads: [] });
  const agents = new Agents(scene, city),
    wanted = new Wanted();
  const police = new Police(scene, city, agents, wanted);
  const character = new Character(scene);
  character.position.set(0, 0.3, 0);
  wanted.report(5);
  police['spawn']('panzer', { x: 0, z: 50, angle: 0 });
  const unit = police.units.find((u) => u.kind === 'panzer')!;
  unit.car.position.set(0, 0, 50);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += DT) {
      character.vitals.health = 100;
      police.update(DT, character, null, t);
    }
  };
  return { scene, city, agents, wanted, police, character, unit, run };
}

test('only five stars bring a tank, and one at a time', () => {
  for (const level of [1, 2, 3, 4]) expect([...response(level)]).not.toContain('panzer');
  expect([...response(5)].filter((kind) => kind === 'panzer')).toHaveLength(1);
  expect(missing(5, ['panzer', 'interceptor', 'policebike', 'swat', 'interceptor'])).toBeNull();
  expect(crewOf('panzer', 5)).toHaveLength(2);
  expect(armored('panzer')).toBe(true);
  expect(passengerSeats('panzer')).toBe(1);
});

test('its tracks and turret are where they should be, and move', () => {
  const car = tank(),
    armor = car.armor!;
  car.mesh.updateMatrixWorld(true);
  const links = armor.part('LINKS') as THREE.InstancedMesh;
  const at = new THREE.Vector3(),
    m = new THREE.Matrix4();
  let low = Infinity;
  for (let i = 0; i < links.count; i++) {
    links.getMatrixAt(i, m);
    low = Math.min(low, at.setFromMatrixPosition(m).y);
  }
  expect(low).toBeGreaterThan(0);
  expect(low).toBeLessThan(0.08);
  // Turning on the spot runs the two tracks against each other.
  const z = (i: number) => {
    links.getMatrixAt(i, m);
    return at.setFromMatrixPosition(m).z;
  };
  const half = links.count / 2;
  const top = Array.from({ length: half }, (_, i) => i).find((i) => {
    links.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    return at.y > 0.9 && Math.abs(at.z) < 1;
  })!;
  const before = [z(top), z(top + half)];
  armor.update(0.05, 0, 1, true);
  const moved = [z(top) - before[0]!, z(top + half) - before[1]!];
  expect(moved[0]! * moved[1]!).toBeLessThan(0);
  // Forward, the top run goes ahead and the hull catches the bottom one up.
  const start = z(top);
  armor.update(0.05, 5, 0, true);
  expect(z(top)).toBeLessThan(start);
});

test('the gun comes round at its own pace, and fires where it points', () => {
  const car = tank(),
    armor = car.armor!;
  armor.aim(Math.PI / 2, 2);
  armor.update(0.5, 0, 0, true);
  expect(armor.yaw).toBeGreaterThan(0.3);
  expect(armor.yaw).toBeLessThan(0.6);
  for (let i = 0; i < 60; i++) armor.update(0.1, 0, 0, true);
  expect(armor.pitch).toBeCloseTo(GUN_HIGH, 3);
  const from = new THREE.Vector3(),
    way = new THREE.Vector3();
  armor.muzzle(from, way);
  // A quarter turn left of a nose along −z is −x.
  expect(way.x).toBeLessThan(-0.8);
  expect(way.y).toBeGreaterThan(0.4);
  expect(from.x).toBeLessThan(-4);
  expect(armor.fire()).toBe(true);
  expect(armor.fire()).toBe(false);
  armor.update(RELOAD + 0.01, 0, 0, true);
  expect(armor.fire()).toBe(true);
});

test('it turns on the spot and tops out slowly', () => {
  const world = fakeCity({ resolveFootprint: () => false });
  const car = tank();
  car.controlled = true;
  for (let i = 0; i < 60; i++) car.update(DT, { ...still, steer: 1 }, world);
  expect(Math.abs(car.angle)).toBeGreaterThan(0.6);
  expect(Math.hypot(car.position.x, car.position.z)).toBeLessThan(0.5);
  for (let i = 0; i < 400; i++) car.update(DT, { ...still, throttle: 1, boost: true }, world);
  expect(car.speed).toBeGreaterThan(12);
  expect(car.speed).toBeLessThan(18);
});

test('it warns before it fires, and whoever keeps moving is not hit', () => {
  const { police, character, run } = chase();
  let warned = 0,
    clock = 0;
  const shots: { at: number; from: THREE.Vector3; way: THREE.Vector3 }[] = [];
  police.onTankAim = (_car, aiming) => {
    if (aiming && !shots.length) warned = clock;
  };
  police.onTankFire = (from, way) => {
    shots.push({ at: clock, from: from.clone(), way: way.clone() });
  };
  for (; clock < 14 && !shots.length; clock += DT) run(DT * 0.5);
  expect(shots).toHaveLength(1);
  const [shot] = shots;
  expect(shot!.at - warned).toBeGreaterThan(2);
  const miss = (x: number) => {
    const to = new THREE.Vector3(x, 1, character.position.z).sub(shot!.from);
    return to.addScaledVector(shot!.way, -to.dot(shot!.way)).length();
  };
  expect(miss(character.position.x)).toBeLessThan(1.5);
  // A jog of half a second and the shell's flight carries a runner out of the worst of it.
  expect(miss(character.position.x + 6)).toBeGreaterThan(4);
});

test('it does not shoot at what it cannot see', () => {
  const { police, city, run } = chase();
  city.rayDistance = () => 5;
  let fired = 0;
  police.onTankFire = () => fired++;
  run(8);
  expect(fired).toBe(0);
});

test('three straight hits finish it, and the next one takes a while', () => {
  const { police, unit, run } = chase();
  expect(police.hurtTank(unit.car, 34)).toBe(false);
  expect(police.hurtTank(unit.car, 34)).toBe(false);
  expect(police.hurtTank(unit.car, 34)).toBe(true);
  expect(police.units).not.toContain(unit);
  run(20);
  expect(police.units.some((u) => u.kind === 'panzer')).toBe(false);
});

test('a shell stops at a body or runs its course, and others’ shells hurt only the player', () => {
  const scene = new THREE.Scene(),
    combat = new Combat(scene);
  const character = new Character(scene);
  character.position.set(0, 0, -40);
  const blasts: { at: THREE.Vector3; mine: boolean }[] = [];
  combat.onBlast = (at, _power, mine) => blasts.push({ at: at.clone(), mine });
  let crimes = 0;
  combat.onHit = () => crimes++;
  const crowd = { walkers: [] } as unknown as Pedestrians;
  const context = (live: boolean): ShellContext => ({
    character,
    crowd,
    city: fakeCity(),
    power: 140,
    mine: false,
    live,
    body: (at, _way, range) => Math.min(range, Math.max(0, at.z + 39)),
  });
  const fly = (live: boolean) => {
    combat.shell(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), context(live));
    for (let i = 0; i < 90; i++) combat.update(DT);
  };
  fly(false);
  expect(blasts).toHaveLength(1);
  expect(blasts[0]!.at.z).toBeCloseTo(-39, 1);
  expect(character.vitals.health).toBe(100);
  combat.sheltered = () => true;
  fly(true);
  expect(character.vitals.health).toBe(100);
  combat.sheltered = null;
  fly(true);
  expect(character.vitals.health).toBeLessThan(70);
  expect(crimes).toBe(0);
  expect(combat.activeShells).toBe(0);
});

test('others see its gun turn', () => {
  const remote = new RemotePolice(new THREE.Scene(), null);
  const snapshot = { cars: [10, 0, 5, 1, 0, 0, 20, 0, 5, 0, 0, 4], officers: [], guns: [1, 0.2] };
  for (let i = 0; i < 90; i++) {
    remote.apply(snapshot);
    remote.update(DT, () => 0);
  }
  const armor = remote.cars[1]!.car.armor!;
  expect(armor.yaw).toBeCloseTo(1, 1);
  expect(armor.pitch).toBeCloseTo(0.2, 1);
});

test('a tank keeps rolling through a parked car, which ends up out of its way', () => {
  const car = tank();
  const other = new Vehicle(new THREE.Scene(), 2, 0xffffff, { x: 0.6, z: -9 }, Math.PI / 2);
  car.speed = 15;
  let slowest = 15;
  for (let i = 0; i < 240; i++) {
    car.position.z -= car.speed / 60;
    const push = separation(car.footprint(blank()), other.footprint(blank()));
    if (push) shove(car, other, push);
    slowest = Math.min(slowest, car.speed);
  }
  expect(slowest).toBeGreaterThan(7);
  expect(other.position.x).toBeGreaterThan(2);
  expect(separation(car.footprint(blank()), other.footprint(blank()))).toBeFalsy();
});
test("the army's tank is its own: no police lettering, no blue lights", () => {
  const army = new Vehicle(new THREE.Scene(), 1, ARMY_GREEN, { x: 0, z: 0 }, 0, 'panzer');
  const seen = (vehicle: Vehicle) => {
    const names = new Set<string>();
    vehicle.mesh.traverse((o) => {
      if (o instanceof THREE.Mesh && o.visible) names.add((o.material as THREE.Material).name);
    });
    return names;
  };
  expect(seen(tank()).has('letters')).toBe(true);
  expect(seen(army).has('letters')).toBe(false);
  expect(seen(army).has('camouflage')).toBe(true);
  expect(seen(army).has('plate')).toBe(false);
  expect(army.emergencyLights).toHaveLength(0);
});
