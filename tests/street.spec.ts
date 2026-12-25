import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { StreetProps } from '../src/world/StreetProps.js';
import { CollisionWorld } from '../src/world/CollisionWorld.js';
import { Effects } from '../src/rendering/Effects.js';
import { local, type Footprint } from '../src/core/Footprint.js';
import type { Bounds } from '../src/core/types.js';
import { withoutPainting } from './helpers/city.js';
import { Pedestrians, type Foe } from '../src/entities/Pedestrians.js';
import { Agents } from '../src/entities/Agents.js';
import { Character } from '../src/entities/Character.js';
import { Traffic } from '../src/entities/Traffic.js';
import { thrownByCar } from '../src/entities/Tumble.js';
import { Coasting } from '../src/game/Coasting.js';
import { Gunmen } from '../src/game/Gunmen.js';
import { Pickups } from '../src/game/Pickups.js';
import { Shifts } from '../src/game/Shifts.js';
import {
  BANK_WALLS,
  GUNMAN_GUARD,
  LOT_WALLS,
  PATROL_CARS,
  STREET_PEOPLE,
  TRAFFIC_CARS,
  isPatrolman,
  pocketsOf,
} from '../shared/npcs.js';
import { PLACES } from '../server/coop.js';
import { fakeCity } from './helpers/city.js';

/** The street: run-overs, people who fight back, drivers, drops and those who take over. */
const DT = 1 / 60;
const street = () =>
  fakeCity({
    blocks: Array.from({ length: 8 }, () => ({ x: -490, z: 0, park: false })),
    resolveFootprint: () => false,
  });
function crowdOf(count = 1) {
  const scene = new THREE.Scene(),
    city = street();
  const crowd = new Pedestrians(scene, city, count);
  return { scene, city, crowd };
}
const foeAt = (x: number, z: number, extra: Partial<Foe> = {}): Foe => ({
  x,
  y: 0,
  z,
  speed: 0,
  dead: false,
  driving: false,
  ...extra,
});

test('a car throws people by its speed: a nudge puts them down, they get up and come for the driver', () => {
  /** How far, how high and how long a hit at `speed` throws someone. */
  const thrown = (speed: number) => {
    const { scene, crowd } = crowdOf();
    const walker = crowd.walkers[0];
    Object.assign(walker, { x: 0, z: -2 });
    const car = new Vehicle(scene, 0, 0xffffff, { x: 0, z: 0 });
    car.speed = speed;
    car.previousPosition.copy(car.position);
    crowd.foe = foeAt(0, 0, { driving: true, speed });
    crowd.hitVehicles([car], car);
    // Struck where they stood, not set down somewhere else.
    expect(Math.hypot(walker.x, walker.z + 2)).toBeLessThan(0.6);
    let height = 0,
      step = 0,
      time = 0;
    const from = { x: walker.x, z: walker.z };
    while (walker.tumble && walker.tumble.stage !== 'lying' && time < 12) {
      const before = { x: walker.x, z: walker.z };
      crowd.update(DT, { x: 0, z: 0 }, 0, 0);
      step = Math.max(step, Math.hypot(walker.x - before.x, walker.z - before.z));
      height = Math.max(height, walker.tumble?.height ?? 0);
      time += DT;
    }
    const distance = Math.hypot(walker.x - from.x, walker.z - from.z);
    return { walker, crowd, height, step, distance };
  };
  const slow = thrown(5),
    mid = thrown(12),
    fast = thrown(28);
  expect(slow.distance).toBeLessThan(mid.distance);
  expect(mid.distance).toBeLessThan(fast.distance);
  expect(fast.height).toBeGreaterThan(1);
  expect(slow.height).toBeLessThan(0.3);
  // No jumps: never further in a frame than the car itself could have thrown them.
  for (const [hit, speed] of [
    [slow, 5],
    [mid, 12],
    [fast, 28],
  ] as const)
    expect(hit.step).toBeLessThan(speed * 1.3 * DT + 0.02);
  expect(fast.walker.health).toBe(0);
  // The nudged one gets back up, angry, and hits back once the player is on foot.
  const { crowd, walker } = slow;
  expect(walker.health).toBeGreaterThan(60);
  crowd.walkers[0].gun = false;
  crowd.foe = foeAt(walker.x + 3, walker.z);
  let punches = 0;
  crowd.events = { punch: () => punches++ };
  for (let t = 0; t < 14; t += DT) crowd.update(DT, crowd.foe, 0, 0);
  expect(walker.tumble).toBeNull();
  expect(walker.mood).toBe('angry');
  expect(punches).toBeGreaterThan(3);
  // Trading blows, they keep an arm's length.
  expect(Math.hypot(walker.x - crowd.foe.x, walker.z - crowd.foe.z)).toBeGreaterThan(0.85);
});

test('four in ten carry a pistol, everyone a little cash, and the armed shoot back', () => {
  const pockets = Array.from({ length: STREET_PEOPLE }, (_, i) => pocketsOf(i));
  const share = pockets.filter((p) => p.gun).length / STREET_PEOPLE;
  expect(share).toBeGreaterThan(0.33);
  expect(share).toBeLessThan(0.47);
  expect(pockets.every((p) => p.cash >= 10 && p.cash <= 12)).toBe(true);
  const { crowd } = crowdOf();
  const walker = crowd.walkers[0];
  Object.assign(walker, { x: 0, z: -8, gun: true });
  crowd.foe = foeAt(0, 0);
  let shots = 0,
    punches = 0;
  crowd.events = { shot: () => shots++, punch: () => punches++ };
  crowd.hit(0, 15, 0, -1);
  for (let t = 0; t < 8; t += DT) crowd.update(DT, crowd.foe, 0, 0);
  expect(shots).toBeGreaterThan(3);
  expect(punches).toBe(0);
  // Another player's game draws the same fight from the numbers this one shares.
  const other = crowdOf().crowd;
  other.applyBrawlers(crowd.brawlers());
  for (let t = 0; t < 1; t += DT) other.update(DT, { x: 0, z: 0 }, 0, 0);
  expect(other.walkers[0].x).toBeCloseTo(walker.x, 0);
  expect(other.walkers[0].z).toBeCloseTo(walker.z, 0);
  expect(other.walkers[0].mine).toBe(false);
});

test('every car in traffic has a driver, who can be dragged out once and is replaced', () => {
  const { crowd } = crowdOf(3);
  crowd.addDrivers(TRAFFIC_CARS, PATROL_CARS);
  expect(crowd.count).toBe(3);
  expect(crowd.walkers).toHaveLength(3 + TRAFFIC_CARS);
  const traffic = new Traffic(new THREE.Scene());
  for (const { vehicle } of traffic.drivers) {
    const index = crowd.driverOf(vehicle.id);
    expect(index).toBeGreaterThanOrEqual(3);
    // At the wheel they are not on the street, so nothing there can hit them.
    expect(crowd.walkers[index].away).toBe(true);
  }
  const car = traffic.drivers.find((d) => d.vehicle.kind !== 'police')!.vehicle;
  const index = crowd.driverOf(car.id);
  const from = new THREE.Vector3(-0.4, 0.5, 0),
    to = new THREE.Vector3(-1.8, 0, 0);
  const events: unknown[] = [];
  crowd.onEvent = (event) => events.push(event);
  crowd.foe = foeAt(-1.5, 1);
  expect(crowd.eject(index, from, to, 0)).toBe(true);
  expect(crowd.walkers[index].away).toBe(false);
  expect(events).toHaveLength(1);
  for (let t = 0; t < 4; t += DT) crowd.update(DT, { x: 0, z: 0 }, 0, 0);
  expect(['angry', 'fleeing']).toContain(crowd.walkers[index].mood);
  // Patrol cars are driven by officers, who are all armed.
  const officer = crowd.driverOf(PATROL_CARS[0]) - 3 + STREET_PEOPLE;
  expect(isPatrolman(officer)).toBe(true);
  expect(pocketsOf(officer, true).gun).toBe(true);
});

test('jumping out: a sideways roll beside where they let go, and the car rolls on until it stops', () => {
  const scene = new THREE.Scene(),
    city = street();
  const character = new Character(scene);
  character.position.set(0, 0.3, 0);
  // Out of the left door at 14 m/s, heading along −z.
  character.bail(0, -1, 14);
  expect(character.vitals.health).toBeLessThan(95.1);
  expect(character.vitals.health).toBeGreaterThan(90);
  let turned = 0;
  let time = 0;
  while (character.tumble && time < 10) {
    character.tumbleFrame(DT, city);
    turned = Math.max(turned, Math.abs(character.acting?.roll ?? 0));
    time += DT;
  }
  expect(time).toBeGreaterThan(1);
  expect(time).toBeLessThan(2.4);
  expect(turned).toBeGreaterThan(Math.PI * 3);
  // To the side they got out on, and not an inch along the road.
  expect(character.position.x).toBeLessThan(-1.8);
  expect(character.position.x).toBeGreaterThan(-4);
  expect(Math.abs(character.position.z)).toBeLessThan(0.1);
  // Flat out it costs a tenth of what health there is, never more, and never kills.
  character.vitals.health = 50;
  character.bail(0, 1, 90);
  expect(character.vitals.health).toBeCloseTo(45);
  // The empty car keeps its momentum and slows by itself.
  const car = new Vehicle(scene, 0, 0xffffff, { x: 0, z: 0 });
  car.speed = 14;
  car.velocity.set(0, -14);
  const news: number[] = [];
  const coasting = new Coasting(
    city,
    () => false,
    () => undefined,
  );
  coasting.onRoll = (rolling) => news.push(rolling.speed);
  coasting.release(car);
  coasting.update(DT);
  expect(car.speed).toBeGreaterThan(13);
  let last = car.speed;
  for (time = 0; coasting.cars.length && time < 40; time += DT) {
    coasting.update(DT);
    expect(car.speed).toBeLessThanOrEqual(last + 0.001);
    last = car.speed;
  }
  expect(car.position.z).toBeLessThan(-15);
  expect(time).toBeGreaterThan(3);
  expect(car.parked).toBe(true);
  expect(car.speed).toBe(0);
  expect(news.at(-1)).toBe(0);
});

test('a car taken from traffic does not drive itself on once its driver has jumped out', () => {
  /** Where it stops, with the city's traffic running or not. */
  const roll = (busy: boolean) => {
    const traffic = new Traffic(new THREE.Scene());
    const car = traffic.drivers.find((d) => d.vehicle.kind !== 'police')!.vehicle;
    const coasting = new Coasting(
      street(),
      () => false,
      () => undefined,
    );
    car.speed = 12;
    car.velocity.set(-Math.sin(car.angle) * 12, -Math.cos(car.angle) * 12);
    coasting.release(car);
    for (let t = 0; t < 30; t += DT) {
      if (busy) traffic.update(DT, { x: 5000, z: 5000 }, null, t);
      coasting.update(DT);
    }
    return car;
  };
  const alone = roll(false),
    inTraffic = roll(true);
  expect(inTraffic.parked).toBe(true);
  expect(inTraffic.speed).toBe(0);
  expect(inTraffic.position.x).toBeCloseTo(alone.position.x, 3);
  expect(inTraffic.position.z).toBeCloseTo(alone.position.z, 3);
});

test('a harder hit throws further, and the dead never get up', () => {
  const fly = (speed: number, dead: boolean) => {
    const body = { x: 0, z: 0 };
    const tumble = thrownByCar(speed, 0, -speed, dead);
    for (let t = 0; t < 15; t += DT) tumble.step(DT, body);
    return { stage: tumble.stage, distance: -body.z };
  };
  expect(fly(10, false).distance).toBeLessThan(fly(20, false).distance);
  expect(fly(20, false).stage).toBe('done');
  expect(fly(20, true).stage).toBe('lying');
});

test('cash and pistols lie where they fell until walked over, or for two minutes', () => {
  const taken: string[] = [];
  let full = true;
  const pickups = new Pickups(
    new THREE.Scene(),
    () => 0,
    (drop) => {
      if (drop.kind === 'gun' && full) return false;
      taken.push(`${drop.kind}${drop.amount}`);
      return true;
    },
  );
  pickups.drop('cash', 0, 0, 0, 11);
  pickups.drop('gun', 0.5, 0, 0, 12);
  const player = new THREE.Vector3(5, 0.3, 0);
  for (let t = 0; t < 2; t += DT) pickups.update(DT, player);
  expect(taken).toEqual([]);
  player.x = 0.3;
  pickups.update(DT, player);
  // No room for more rounds: the pistol stays.
  expect(taken).toEqual(['cash11']);
  full = false;
  for (let t = 0; t < 1.2; t += DT) pickups.update(DT, player);
  expect(taken).toEqual(['cash11', 'gun12']);
  expect(pickups.list).toHaveLength(0);
  pickups.drop('cash', 0, 0, 0, 10);
  for (let t = 0; t < 121; t += 0.5) pickups.update(0.5, null);
  expect(pickups.list).toHaveLength(0);
});

test('someone takes over from a dead shopkeeper after a while, and online when the server says', () => {
  const agents = new Agents(new THREE.Scene(), street());
  const shifts = new Shifts(agents);
  const clerk = () => agents.spawn({ role: 'clerk', x: 0, y: 0, z: 0, angle: 0, name: 'GUNSMITH' });
  const down: string[] = [];
  shifts.onDown = (id) => down.push(id);
  agents.events.killed = (agent) => shifts.killed(agent);
  const first = shifts.add('gunshop:0', clerk);
  agents.hit(first, 500, 0, 1);
  expect(first.mode).toBe('dead');
  expect(down).toEqual(['gunshop:0']);
  const standing = () => agents.list.filter((a) => a.mode !== 'dead').length;
  // Not while the player stands there watching, until it has been long enough.
  for (let t = 0; t < 100; t++) shifts.update(1, { x: 2, z: 2 });
  expect(standing()).toBe(0);
  shifts.update(1, { x: 80, z: 0 });
  expect(standing()).toBe(1);
  // Online the server keeps the time: dead for everyone, and back for everyone.
  shifts.shared = true;
  shifts.report(['gunshop:0']);
  expect(standing()).toBe(0);
  expect(down).toHaveLength(1);
  shifts.report([]);
  expect(standing()).toBe(1);
});

test('the server walks its gunmen round the same walls, and past the same cash, as the game draws', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const context = new Proxy(
    {
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
      }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    } as Record<string | symbol, unknown>,
    { get: (target, key) => (key in target ? target[key] : () => undefined), set: () => true },
  );
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) },
  });
  let city: City;
  try {
    city = new City(new THREE.Scene());
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
  const bank = city.venues.find((v) => v.kind === 'bank')!;
  const vault = bank.vault!;
  // The stacks, in the order the server counts them.
  expect(vault.cash).toHaveLength(PLACES.stacks.length);
  vault.cash.forEach((point, i) => {
    expect(point.x).toBeCloseTo(PLACES.stacks[i].x, 1);
    expect(point.z).toBeCloseTo(PLACES.stacks[i].z, 1);
  });
  expect(vault.keypad.x).toBeCloseTo(PLACES.keypad.x, 1);
  expect(vault.keypad.z).toBeCloseTo(PLACES.keypad.z, 1);
  // Reinforcements run in from the street and up onto the bank's floor, a step higher.
  const agents = new Agents(new THREE.Scene(), city);
  const men = new Gunmen(agents, city, () => {});
  const row = (z: number) => [9, GUNMAN_GUARD, -211, z, 0, 4, 100, 1, 1, 0, 0];
  const player = { position: new THREE.Vector3(-211, 1.2, -190), vitals: {} } as Character;
  const seconds = (n: number) => {
    for (let i = 0; i < n * 60; i++) agents.update(1 / 60, player, null, player.position);
  };
  men.report(row(-150));
  seconds(0.5);
  expect(men.list[0].position.y).toBeLessThan(0.3);
  // On a slow machine they come several meters between frames, past the steps in between.
  men.report(row(-185));
  seconds(1);
  expect(men.list[0].position.y).toBeCloseTo(0.9, 1);
  /** Does the game stop someone standing here? */
  const blocked = (x: number, z: number, y: number) => {
    const at = { x, z };
    city.resolve(at, 0.05, 0, 0, y);
    return Math.hypot(at.x - x, at.z - z) > 0.001;
  };
  for (const [walls, y] of [
    [BANK_WALLS, 0.9],
    [LOT_WALLS, 0],
  ] as const)
    for (const [minX, maxX, minZ, maxZ] of walls)
      expect(
        blocked((minX + maxX) / 2, (minZ + maxZ) / 2, y),
        `a wall at ${minX}..${maxX}, ${minZ}..${maxZ}`,
      ).toBe(true);
  // Nobody is posted inside a wall.
  for (const spot of [...PLACES.guards, ...PLACES.backup])
    expect(blocked(spot.x, spot.z, 0.9), `a guard at ${spot.x}, ${spot.z}`).toBe(false);
  // Nor do the Kings come out of the house or the wall they come from behind.
  for (const spot of PLACES.kingsBackup)
    for (const p of [spot, spot.from])
      expect(blocked(p.x, p.z, 0.34), `a King at ${p.x}, ${p.z}`).toBe(false);
});

/** A car on flat ground in Bay City with nothing but `props` and `walls` around it. */
function carAmong(props: StreetProps, walls: Bounds[] = [], speed = 0) {
  const world = new CollisionWorld(walls);
  const car = new Vehicle(new THREE.Scene(), 1, 0xffffff, { x: 0, z: 0 }, 0, 'sedan');
  car.speed = speed;
  car.velocity.set(0, -speed);
  const city = {
    resolve: () => false,
    groundAt: () => 0,
    resolveFootprint: (shape: Footprint, pace?: number, heading?: number) => {
      const wall = world.resolveFootprint(shape);
      return props.resolveFootprint(shape, pace, heading) || wall;
    },
  };
  const go = (seconds: number, each: () => void = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      car.update(1 / 60, { throttle: 1, steer: 0, boost: false, brake: false }, city);
      props.update(1 / 60);
      each();
    }
  };
  return { car, go };
}

test('a lamp post hit by a car is thrown clear, comes down and is never driven through', () => {
  for (const offset of [-0.8, -0.3, 0, 0.3, 0.8]) {
    const props = new StreetProps();
    props.add('lamp', offset, -14);
    props.build(new THREE.Scene());
    const heard: string[] = [];
    props.onNoise = (noise) => heard.push(noise.what);
    const { car, go } = carAmong(props, [], 24);
    const lamp = props.objects[0]!;
    let deepest = 0;
    go(4, () => {
      if (!lamp.broken) return;
      // The foot of the pole, wherever it has got to, is never inside the bodywork.
      const at = local(car.footprint(), lamp);
      const inside = Math.min(
        car.halfWidth - Math.abs(at.side),
        car.length / 2 - Math.abs(at.ahead),
      );
      deepest = Math.max(deepest, inside);
    });
    expect(lamp.broken).toBe(true);
    expect(deepest, `offset ${offset}`).toBeLessThan(0.12);
    expect(lamp.fall).toBeGreaterThan(1.4);
    expect(heard[0]).toBe('hit');
    expect(heard).toContain('land');
    expect(car.speed, 'it costs the car some speed, not all of it').toBeGreaterThan(18);
  }
});

test('what is knocked down is put back only when nobody is near', () => {
  const props = new StreetProps();
  props.add('lamp', 0, 0);
  props.build(new THREE.Scene());
  const lamp = props.objects[0]!;
  props.resolveFootprint({ x: 0, z: 1, angle: 0, halfLength: 2, halfWidth: 1 }, 20, 0);
  expect(lamp.broken).toBe(true);
  for (let i = 0; i < 200; i++) props.update(1, { x: 10, z: 10 });
  expect(lamp.broken).toBe(true);
  props.update(1, { x: 400, z: 0 });
  expect(lamp).toMatchObject({ broken: false, x: 0, z: 0, fall: 0 });
});

test('a car slips through any gap wider than itself, and rubs along a wall instead of bouncing', () => {
  const wide = new Vehicle(new THREE.Scene(), 1, 0xffffff, { x: 0, z: 0 }, 0, 'sedan').halfWidth;
  const gap = wide + 0.06;
  const walls = [
    { minX: -9, maxX: -gap, minZ: -60, maxZ: -20 },
    { minX: gap, maxX: 9, minZ: -60, maxZ: -20 },
  ];
  const through = carAmong(new StreetProps(), walls, 15);
  through.go(4);
  expect(through.car.position.z).toBeLessThan(-60);
  // Heading into a wall at a shallow angle, it keeps going along it.
  const along = carAmong(new StreetProps(), [{ minX: -9, maxX: -2, minZ: -200, maxZ: 20 }], 18);
  along.car.angle = 0.2;
  along.car.velocity.set(-Math.sin(0.2) * 18, -Math.cos(0.2) * 18);
  let slowest = 99;
  along.go(3, () => (slowest = Math.min(slowest, along.car.speed)));
  expect(slowest, 'never thrown back').toBeGreaterThan(12);
  expect(along.car.position.z).toBeLessThan(-40);
  // Square on, it still stops dead.
  const into = carAmong(new StreetProps(), [{ minX: -9, maxX: 9, minZ: -30, maxZ: -20 }], 18);
  let lowest = 99;
  into.go(1.4, () => (lowest = Math.min(lowest, into.car.speed)));
  expect(lowest).toBeLessThan(0);
});

test('hospitals and the school are solid only where they are drawn', () => {
  let city!: City;
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
  for (const place of city.landmarks.filter((l) => l.kind === 'hospital' || l.kind === 'school')) {
    const front = place.z + 27;
    for (const side of [-20, -7, 7, 20]) {
      const spot = { x: place.x + side, z: front + 1.6 };
      expect(city.resolve(spot, 0.4), `${place.name} porch at ${side}`).toBe(false);
    }
    expect(city.resolve({ x: place.x + 20, z: front - 0.5 }, 0.4), 'its wall').toBe(true);
    expect(city.resolve({ ...place.entrance }, 0.4), 'its entrance').toBe(false);
  }
});

test('a blast throws up fire, smoke and debris, and all of it is gone in time', () => {
  const effects = new Effects(new THREE.Scene());
  effects.ground = () => 0;
  effects.explosion(new THREE.Vector3(0, 0.5, 0));
  expect(effects.counts.particles).toBeGreaterThan(100);
  expect(effects.counts.chunks).toBeGreaterThan(10);
  for (let i = 0; i < 600; i++) effects.update(1 / 60, new THREE.Vector3(0, 2, 20));
  expect(effects.counts).toEqual({ particles: 0, chunks: 0 });
});
