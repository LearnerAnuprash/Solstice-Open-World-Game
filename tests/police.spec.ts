import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { Agents } from '../src/entities/Agents.js';
import { Character } from '../src/entities/Character.js';
import { CarDoors } from '../src/entities/Doors.js';
import { markedGeometry } from '../src/entities/Livery.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { Police, Wanted } from '../src/game/Police.js';
import { WEAPONS } from '../src/game/Weapons.js';
import { RemotePolice } from '../src/net/RemotePolice.js';
import { LIMITS, passengerSeats } from '../shared/protocol.js';
import {
  crewOf,
  isPolice,
  missing,
  OFFICER_KITS,
  POLICE_KINDS,
  response,
} from '../shared/police.js';
import { fakeCity } from './helpers/city.js';

/** The police fleet: who comes at each star, how they fight, and what others see of it. */
const DT = 1 / 30;
function chase(level: number) {
  const scene = new THREE.Scene(),
    city = fakeCity({ resolveFootprint: () => false, countryRoads: [] });
  const agents = new Agents(scene, city),
    wanted = new Wanted();
  const police = new Police(scene, city, agents, wanted);
  const character = new Character(scene);
  character.position.set(0, 0.3, 0);
  wanted.report(level);
  const run = (seconds: number, car: Vehicle | null = null) => {
    for (let t = 0; t < seconds; t += DT) {
      character.vitals.health = 100;
      police.update(DT, character, car, t);
      agents.update(DT, character, car, car?.position ?? character.position);
    }
  };
  return { scene, city, agents, wanted, police, character, run };
}

test('the snapshot limits know every kind of unit and officer', () => {
  expect(LIMITS.copKinds).toBe(POLICE_KINDS.length);
  expect(LIMITS.copKits).toBe(OFFICER_KITS.length);
  expect(isPolice('interceptor')).toBe(true);
  expect(isPolice('ferrari')).toBe(false);
  expect(passengerSeats('policebike')).toBe(1);
});

test('more stars bring bikes, then interceptors, then the tactical team', () => {
  const sent = [1, 2, 3, 4, 5].map((level) => new Set<string>(response(level)));
  expect([...sent[0]!]).toEqual(['police']);
  expect(sent[1]!.has('policebike')).toBe(true);
  expect(sent[1]!.has('interceptor')).toBe(false);
  expect(sent[2]!.has('interceptor')).toBe(true);
  expect(sent[2]!.has('swat')).toBe(false);
  expect(sent[3]!.has('swat')).toBe(true);
  expect(missing(2, ['police'])).toBe('policebike');
  expect(missing(2, ['policebike', 'police'])).toBeNull();
  expect(missing(5, ['interceptor', 'policebike'])).toBe('panzer');
  expect(missing(5, ['panzer', 'interceptor', 'policebike', 'swat'])).toBe('interceptor');
  // Everyone they bring has a real weapon and fits in one snapshot.
  for (let level = 1; level <= 5; level++) {
    const crew = response(level).flatMap((kind) => crewOf(kind, level));
    expect(crew.length).toBeLessThanOrEqual(LIMITS.copOfficers);
    for (const kit of crew) expect(WEAPONS[OFFICER_KITS[kit]!.carries]!.kind).toBe('gun');
  }
});

test('at four stars every kind of unit arrives and gets out with its own gear', () => {
  const { police, run } = chase(4);
  run(60);
  expect(new Set(police.units.map((u) => u.kind))).toEqual(
    new Set(['police', 'policebike', 'interceptor', 'swat']),
  );
  const swat = police.units.find((u) => u.kind === 'swat')!;
  expect(swat.deployed).toBe(true);
  expect(swat.officers.map((o) => o.carries).sort()).toEqual([2, 2, 2, 3]);
  expect(swat.officers[0]!.maxHealth).toBeGreaterThan(200);
  const bike = police.units.find((u) => u.kind === 'policebike')!;
  expect(bike.officers).toHaveLength(1);
  expect(bike.car.parked).toBe(true);
  expect(police.driven).not.toContain(bike.car);
});

test('rifles fire in bursts, and nobody hits what is far overhead', () => {
  const { agents, character, city } = chase(4);
  void city;
  const shots: number[] = [];
  let now = 0;
  agents.events = { shot: () => shots.push(now) };
  const officer = agents.spawn({
    role: 'police',
    x: 12,
    y: 0,
    z: 0,
    kit: OFFICER_KITS[3],
  });
  officer.mode = 'fight';
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += DT, now += DT) {
      character.vitals.health = 100;
      agents.update(DT, character, null, character.position);
    }
  };
  run(12);
  expect(shots.length).toBeGreaterThan(9);
  const gaps = shots.slice(1).map((t, i) => t - shots[i]!);
  expect(gaps.filter((g) => g < 0.2).length).toBeGreaterThan(gaps.length / 2);
  expect(gaps.some((g) => g > 1)).toBe(true);
  shots.length = 0;
  character.position.y = 120;
  run(6);
  expect(shots).toHaveLength(0);
});

test('a car knocks a motorcycle officer off the bike', () => {
  const { scene, police, wanted, agents } = chase(2);
  void wanted;
  const spawned: Vehicle[] = [];
  police.onVehicle = (vehicle, added) => added && spawned.push(vehicle);
  const player = new Vehicle(scene, 1, 0xff0000, { x: 0, z: 0 }, 0, 'suv');
  player.controlled = true;
  const character = new Character(scene);
  for (let t = 0; t < 14 && !police.units.some((u) => u.kind === 'policebike'); t += DT)
    police.update(DT, character, player, t);
  const unit = police.units.find((u) => u.kind === 'policebike')!;
  expect(unit.deployed).toBe(false);
  unit.car.position.copy(player.position);
  unit.car.position.z -= 2.5;
  unit.car.speed = 0;
  player.speed = 20;
  player.velocity.set(0, -20);
  police.collide(player);
  expect(unit.deployed).toBe(true);
  expect(unit.officers).toHaveLength(1);
  expect(unit.officers[0]!.tumble).toBeTruthy();
  expect(agents.list).toContain(unit.officers[0]);
  expect(player.speed).toBeGreaterThan(15);
});

test('others see the right vehicle and change it when the unit changes', () => {
  const scene = new THREE.Scene();
  const remote = new RemotePolice(scene, null);
  remote.apply({ cars: [10, 0, 5, 1, 12, 1, 30, 0, 5, 1, 0, 3], officers: [] });
  expect(remote.cars.map((c) => c.car.kind)).toEqual(['policebike', 'swat']);
  const before = scene.children.length;
  remote.apply({ cars: [30, 0, 5, 1, 0, 3], officers: [] });
  expect(remote.cars.map((c) => c.car.kind)).toEqual(['swat']);
  expect(scene.children.length).toBe(before - 1);
  remote.clear();
});

test('the police bike has its lights, its boxes, and seats like any bike', () => {
  const bike = new Vehicle(new THREE.Scene(), 1, 0xffffff, { x: 0, z: 0 }, 0, 'policebike');
  expect(bike.bike).toBeTruthy();
  expect(bike.wheels).toHaveLength(2);
  expect(bike.emergencyLights).toHaveLength(4);
  bike.siren = true;
  const lit = () =>
    bike.emergencyLights.map(
      (l) => (l.material as THREE.MeshStandardMaterial).emissiveIntensity > 1,
    );
  bike.animate(0.05);
  const first = lit();
  bike.animate(0.125);
  expect(first).not.toEqual(lit());
  expect(first[0]).toBe(first[2]);
  // The street bike keeps its own paint.
  const lime = new Vehicle(new THREE.Scene(), 2, 0xffffff, { x: 0, z: 0 }, 0, 'motorcycle');
  expect(lime.emergencyLights).toHaveLength(0);
  expect(lime.color).not.toBe(bike.color);
});

test('markings stay on a door that is cut out and opened', () => {
  const source = new THREE.BoxGeometry(2, 1, 4.4, 1, 1, 1).translate(0, 0.7, 0);
  const marked = markedGeometry(source);
  expect(markedGeometry(source)).toBe(marked);
  expect(marked).not.toBe(source);
  const model = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(new THREE.Mesh(source, new THREE.MeshStandardMaterial({ name: 'paint' })));
  model.add(inner);
  const car = new Vehicle(new THREE.Scene(), 1, 0xffffff, { x: 0, z: 0 }, 0, 'interceptor');
  car.useModel(model);
  const door = new CarDoors().prepare(car)![-1];
  const panel = door.hinge.children[0] as THREE.Mesh;
  const at = panel.geometry.getAttribute('markAt'),
    position = panel.geometry.getAttribute('position');
  expect(at.itemSize).toBe(4);
  for (let i = 0; i < at.count; i++) expect(at.getZ(i)).toBeCloseTo(position.getZ(i), 4);
});
