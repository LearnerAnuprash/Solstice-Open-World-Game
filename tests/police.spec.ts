import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { seededRandom } from '../src/core/math.js';
import { Agents } from '../src/entities/Agents.js';
import { Character } from '../src/entities/Character.js';
import { CarDoors } from '../src/entities/Doors.js';
import { markedGeometry } from '../src/entities/Livery.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { Police, Wanted } from '../src/game/Police.js';
import { WEAPONS } from '../src/game/Weapons.js';
import { AirPursuit, SCRAMBLE } from '../src/game/AirPursuit.js';
import { FADES, LIES } from '../src/entities/Agents.js';
import { RemotePolice } from '../src/net/RemotePolice.js';
import { LIMITS, passengerSeats } from '../shared/protocol.js';
import {
  airResponse,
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

test('once it is over they stop shooting, walk back, drive off, and are after them again if need be', () => {
  const { police, wanted, agents, character, run } = chase(3);
  run(25);
  const officers = police.officers.filter((o) => o.mode === 'fight');
  expect(officers.length).toBeGreaterThan(2);
  let shots = 0;
  agents.events = { shot: () => shots++ };
  wanted.clear();
  run(1);
  shots = 0;
  // Standing right among them, nobody fires.
  run(6);
  expect(shots).toBe(0);
  expect(police.officers.some((o) => o.mode === 'fight' || o.mode === 'arrest')).toBe(false);
  expect(police.units.every((u) => u.leaving && !u.car.siren)).toBe(true);
  // Wanted again before they have gone: the same units turn round.
  const before = police.units.length;
  expect(before).toBeGreaterThan(0);
  wanted.report(3);
  run(8);
  expect(police.units.some((u) => u.leaving)).toBe(false);
  expect(shots).toBeGreaterThan(0);
  wanted.clear();
  character.position.set(0, 0.3, 0);
  run(80);
  expect(police.units).toHaveLength(0);
});

test('officers whose car is stolen are still police: they stop when it is over too', () => {
  const { police, wanted, agents, run } = chase(2);
  run(20);
  const unit = police.units.find((u) => u.officers.length)!;
  const officer = unit.officers[0]!;
  unit.car.controlled = true;
  run(0.2);
  expect(police.units).not.toContain(unit);
  expect(police.officers).toContain(officer);
  wanted.clear();
  run(0.2);
  let shots = 0;
  agents.events = { shot: () => shots++ };
  run(6);
  expect(shots).toBe(0);
  expect(officer.mode).not.toBe('fight');
});

test('a patrol car that comes across a wanted player joins the chase, and goes back after', () => {
  const { scene, police, wanted, run } = chase(1);
  const patrol = new Vehicle(scene, 5, 0xffffff, { x: 40, z: 0 }, 0, 'police');
  const news: boolean[] = [];
  police.patrols = () => (patrol.mesh.parent ? [patrol] : []);
  police.onPatrol = (car, joined) => {
    news.push(joined);
    if (joined) car.mesh.removeFromParent();
    else scene.add(car.mesh);
  };
  run(0.6);
  expect(news).toEqual([true]);
  const unit = police.units.find((u) => u.patrol === patrol)!;
  expect(unit.car.siren).toBe(true);
  expect(Math.hypot(unit.car.position.x - 40, unit.car.position.z)).toBeLessThan(12);
  run(8);
  expect(unit.officers.length).toBeGreaterThan(0);
  wanted.clear();
  run(90);
  expect(news).toEqual([true, false]);
  // Nobody is wanted: it drives past.
  run(3);
  expect(police.units).toHaveLength(0);
});

test('wave after wave: those who are killed are replaced, and five stars get worse', () => {
  const { police, agents, run } = chase(5);
  let arrived = 0;
  police.onVehicle = (_car, added) => added && arrived++;
  for (let wave = 0; wave < 4; wave++) {
    run(22);
    for (const officer of [...police.officers]) agents.hit(officer, 1000);
  }
  expect(arrived).toBeGreaterThan(10);
  expect(police.heat).toBe(1);
  run(1);
  expect(response(5, 3).length).toBeGreaterThan(response(5).length);
  expect(response(5, 3).filter((k) => k === 'swat').length).toBe(3);
});

test('the dead lie a while, fade, and are gone', () => {
  const { agents, character } = chase(1);
  const officer = agents.spawn({ role: 'police', x: 3, y: 0, z: 0, temporary: true });
  agents.hit(officer, 1000);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += DT) agents.update(DT, character, null, character.position);
  };
  run(LIES - 1);
  expect(agents.list).toContain(officer);
  run(FADES + 1.5);
  expect(agents.list).not.toContain(officer);
});

test('a bullet that does not kill leaves them on their feet', () => {
  const { agents } = chase(1);
  const guard = agents.spawn({ role: 'guard', x: 3, y: 0, z: 0, health: 200 });
  agents.hit(guard, 110, 1, 0);
  expect(guard.tumble).toBeNull();
  expect(guard.flinch).toBeTruthy();
  agents.hit(guard, 110, 1, 0);
  expect(guard.tumble).toBeTruthy();
});

/** Someone flying straight and level at `speed`, with the police's aircraft after them. */
function sky(level: number, heat: number, kind: 'plane' | 'helicopter', speed: number) {
  const scene = new THREE.Scene(),
    city = fakeCity({ countryRoads: [] });
  const air = new AirPursuit(scene, city);
  const character = new Character(scene);
  const prey = new Vehicle(scene, 1, 0xffffff, { x: 0, z: 0 }, 0, kind);
  prey.position.y = 180;
  prey.air!.grounded = false;
  prey.velocity.set(0, -speed);
  prey.speed = speed;
  let turn = 0;
  const run = (seconds: number, each: () => void = () => undefined) => {
    for (let t = 0; t < seconds; t += DT) {
      const angle = Math.atan2(-prey.velocity.x, -prey.velocity.y) + turn * DT;
      prey.velocity.set(-Math.sin(angle) * speed, -Math.cos(angle) * speed);
      prey.angle = angle;
      prey.position.x += prey.velocity.x * DT;
      prey.position.z += prey.velocity.y * DT;
      // Kept over the middle of the map.
      if (Math.abs(prey.position.z) > 1500 || Math.abs(prey.position.x) > 1500)
        prey.velocity.multiplyScalar(-1);
      air.update(DT, level, heat, character, prey, 0);
      each();
    }
  };
  return { air, prey, character, run, steer: (rate: number) => (turn = rate) };
}

test('whoever takes to the air is chased there: helicopters, then jets, more the longer it lasts', () => {
  expect(airResponse(1, 0, true)).toEqual({ policeheli: 1, policejet: 0 });
  expect(airResponse(2, 0, true).policeheli).toBe(2);
  expect(airResponse(5, 0, true)).toEqual({ policeheli: 2, policejet: 2 });
  expect(airResponse(5, 4, true)).toEqual({ policeheli: 3, policejet: 3 });
  expect(airResponse(3, 0, false)).toEqual({ policeheli: 0, policejet: 0 });
  expect(airResponse(4, 0, false).policeheli).toBe(1);
  const { air, prey, run } = sky(5, 0, 'helicopter', 45);
  let shots = 0;
  air.onShot = () => shots++;
  // Jets go home to rearm between attacks, so count the most there were at once.
  let jets = 0,
    near = Infinity,
    helis = 0,
    seen = 0,
    steps = 0;
  // The jets are still on the ground: that is the time to get away.
  run(SCRAMBLE - 1);
  expect(air.crafts.map((c) => c.kind)).toEqual(['policeheli', 'policeheli']);
  run(40, () => {
    for (const { kind, car } of air.flying)
      if (kind === 'policeheli') near = Math.min(near, car.position.distanceTo(prey.position));
    helis = Math.max(helis, air.flying.filter((c) => c.kind === 'policeheli').length);
    jets = Math.max(jets, air.flying.filter((c) => c.kind === 'policejet').length);
    steps++;
    if (air.sees(prey.position)) seen++;
  });
  expect(helis).toBe(2);
  expect(near).toBeLessThan(130);
  expect(jets).toBe(2);
  expect(shots).toBeGreaterThan(20);
  expect(prey.air!.condition).toBeLessThan(100);
  expect(seen / steps).toBeGreaterThan(0.4);
});

test('they can be shot down, fall, and are replaced', () => {
  const { air, run } = sky(2, 0, 'helicopter', 30);
  run(25);
  const craft = air.crafts[0]!;
  let crashed = 0;
  air.onCrash = () => crashed++;
  expect(air.hurt(craft, 100)).toBe(false);
  expect(air.hurt(craft, 200)).toBe(true);
  expect(air.flying).not.toContain(craft);
  run(25);
  expect(crashed).toBe(1);
  expect(air.crafts).not.toContain(craft);
  expect(air.flying).toHaveLength(2);
});

test('missiles hit someone who flies straight on, and flares fool them', () => {
  // The same dice every time: now and then a whole flight goes by without a hit.
  const dice = Math.random;
  Math.random = seededRandom(7);
  try {
    dogfight();
  } finally {
    Math.random = dice;
  }
});
function dogfight() {
  const straight = sky(5, 0, 'plane', 70);
  let hits = 0,
    fired = 0;
  const warned = new Set<string | null>();
  straight.air.onBurst = (_at, hit) => (hits += Number(hit));
  straight.air.onMissile = () => fired++;
  straight.air.onThreat = (threat) => warned.add(threat);
  straight.run(SCRAMBLE + 110, () => (straight.prey.air!.condition = 100));
  expect(fired).toBeGreaterThan(1);
  expect(hits).toBeGreaterThan(0);
  expect([...warned]).toEqual(expect.arrayContaining(['lock', 'missile']));
  const careful = sky(5, 0, 'plane', 70);
  let burnt = 0,
    launched = 0;
  careful.air.onBurst = (_at, hit) => (burnt += Number(hit));
  careful.air.onMissile = () => launched++;
  careful.run(SCRAMBLE + 110, () => {
    careful.prey.air!.condition = 100;
    careful.air.flareRest = 0;
    if (careful.air.threat === 'missile') careful.air.flares(careful.prey);
  });
  expect(launched).toBeGreaterThan(1);
  expect(burnt).toBe(0);
}

test('nobody wanted any more: the aircraft go home', () => {
  const { air, character, prey, run } = sky(3, 0, 'helicopter', 0);
  run(25);
  expect(air.crafts.length).toBeGreaterThan(1);
  for (let t = 0; t < 60; t += DT) air.update(DT, 0, 0, character, prey, 0);
  expect(air.crafts).toHaveLength(0);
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

test('out of sight they only know where the player was, and a glimpse is not enough', () => {
  const wanted = new Wanted();
  wanted.report(3);
  const at = new THREE.Vector3(0, 0, 0),
    moving = new THREE.Vector2(10, 0);
  const pass = (seconds: number, seen: boolean) => {
    let over: string | null = null;
    for (let t = 0; t < seconds; t += DT) {
      at.x += moving.x * DT;
      over = wanted.update(DT, seen, at, moving) ?? over;
    }
    return over;
  };
  // The call that brought them says where for a while, seen or not.
  pass(10, false);
  expect(wanted.aware).toBe(true);
  pass(8, true);
  expect(wanted.known.distanceTo(at)).toBeLessThan(1);
  pass(8, false);
  expect(wanted.aware).toBe(false);
  expect(wanted.searching).toBe(true);
  // They guess the way, not the place.
  expect(wanted.known.x).toBeLessThan(at.x - 30);
  // A flash across a gap neither finds the player nor starts the search over.
  const before = wanted.unseen;
  pass(0.3, true);
  expect(wanted.unseen).toBeGreaterThanOrEqual(before);
  expect(wanted.aware).toBe(false);
  expect(pass(wanted.escapeTime, false)).toBe('lost');
  expect(wanted.level).toBe(0);
});

test('a helicopter that has lost someone looks where they were, not where they are', () => {
  const dice = Math.random;
  Math.random = seededRandom(5);
  try {
    const scene = new THREE.Scene();
    let hidden = false;
    const city = fakeCity({
      countryRoads: [],
      rayDistance: (_from: unknown, _way: unknown, reach: number) => (hidden ? 0 : reach),
    });
    const air = new AirPursuit(scene, city),
      wanted = new Wanted(),
      character = new Character(scene);
    wanted.report(4);
    let shots = 0,
      over: string | null = null;
    air.onShot = () => shots++;
    const run = (seconds: number, walk = 0) => {
      for (let t = 0; t < seconds; t += DT) {
        character.position.x += walk * DT;
        air.update(DT, wanted.level, 0, character, null, 0, wanted);
        over = wanted.update(DT, air.sees(character.position), character.position) ?? over;
      }
    };
    run(35);
    const craft = air.flying[0]!;
    expect(craft.car.position.distanceTo(character.position)).toBeLessThan(90);
    expect(shots).toBeGreaterThan(5);
    // Round a corner and away on foot: it goes on circling the corner.
    hidden = true;
    run(3);
    shots = 0;
    run(15, 11);
    expect(shots).toBe(0);
    expect(over).toBeNull();
    const { x, z } = craft.car.position;
    expect(Math.hypot(x - character.position.x, z - character.position.z)).toBeGreaterThan(
      Math.hypot(x - wanted.known.x, z - wanted.known.z),
    );
    run(12, 5);
    expect(over).toBe('lost');
  } finally {
    Math.random = dice;
  }
});

test('helicopters leave to refuel and jets to rearm, and they come back', () => {
  const { air, run } = sky(4, 0, 'helicopter', 0);
  let least = 9,
    most = 0,
    returned = false;
  run(140, () => {
    const here = air.flying.filter((c) => c.kind === 'policeheli').length;
    most = Math.max(most, here);
    if (most) least = Math.min(least, here);
    if (least === 0 && here) returned = true;
  });
  expect(most).toBeGreaterThan(0);
  expect(least).toBe(0);
  expect(returned).toBe(true);
});

test('a car chase comes in waves, with a moment to slip away between them', () => {
  const { police, character, run } = chase(3);
  const car = new Vehicle(new THREE.Scene(), 1, 0xffffff, { x: 0, z: 0 }, 0, 'coupe');
  car.speed = 30;
  car.velocity.set(0, -30);
  const states = new Set<boolean>();
  for (let i = 0; i < 50; i++) {
    run(1, car);
    character.position.copy(car.position);
    states.add(police.regrouping);
  }
  expect([...states].sort()).toEqual([false, true]);
});
