import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { Character } from '../src/entities/Character.js';
import { Input } from '../src/core/Input.js';
import { Climb, type ClimbEvent } from '../src/game/Climbing.js';
import { onLadder, type Ladder } from '../src/world/Ladders.js';
import { SHOP_KINDS, SHOP_FLOOR } from '../src/world/Shops.js';
import { CORE, WORLD, PASSES, SNOW_LINE, terrainHeight } from '../src/world/Terrain.js';
import { biomeAt } from '../src/world/Terrain.js';

/**
 * The buildings of Bay City: shops and venues are walked into, roofs are climbed to, and
 * the land around the city runs on into the mountains. One city is generated for all.
 */
let city: City;
test.beforeAll(() => {
  // Texture painting is irrelevant to spatial generation; every drawing call is a no-op.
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
  try {
    city = new City(new THREE.Scene());
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

const keys = (...codes: string[]) =>
  Object.assign(Object.create(Input.prototype) as Input, { keys: new Set(codes), firing: false });
/** Someone standing with their feet at a point. */
function standAt(point: { x: number; y: number; z: number }) {
  const character = new Character(new THREE.Scene());
  character.position.set(point.x, point.y + 0.3, point.z);
  character.grounded = true;
  return character;
}
/**
 * Walk (never jump) toward a point for up to `seconds`, stopping within `near` of it; the
 * closest the walker got.
 */
function walkTo(character: Character, target: { x: number; z: number }, seconds = 6, near = 0.25) {
  const input = keys('KeyW');
  let best = Infinity;
  for (let i = 0; i < seconds * 60; i++) {
    const dx = target.x - character.position.x,
      dz = target.z - character.position.z;
    const d = Math.hypot(dx, dz);
    best = Math.min(best, d);
    if (d < near) break;
    character.update(1 / 60, input, city, Math.atan2(-dx, -dz));
  }
  return best;
}
const inside = (
  p: { x: number; z: number },
  r: { minX: number; maxX: number; minZ: number; maxZ: number },
  margin = 0,
) =>
  p.x > r.minX + margin && p.x < r.maxX - margin && p.z > r.minZ + margin && p.z < r.maxZ - margin;

test('every street shop is a walk-in room: through the door from the pavement without a jump', () => {
  expect(city.shops.length).toBeGreaterThan(300);
  // Every kind is somewhere in the city, under a name of its own.
  const kinds = new Set(city.shops.map((shop) => shop.kind));
  for (const kind of Object.keys(SHOP_KINDS)) expect(kinds.has(kind as never), kind).toBe(true);
  expect(new Set(city.shops.map((shop) => shop.name)).size).toBeGreaterThan(20);
  const stuck: string[] = [];
  for (const shop of city.shops) {
    const r = shop.interior;
    const face = shop.door.z > (r.minZ + r.maxZ) / 2 ? 1 : -1;
    const front = face > 0 ? r.maxZ : r.minZ;
    const target = { x: shop.door.x, z: front - face * 2.4 };
    const walker = standAt({
      x: shop.door.x,
      y: terrainHeight(shop.door.x, shop.door.z),
      z: shop.door.z,
    });
    const missed = walkTo(walker, target, 5);
    const feet = walker.position.y - 0.3;
    if (missed > 0.5 || !inside(walker.position, r) || Math.abs(feet - SHOP_FLOOR) > 0.05)
      stuck.push(`${shop.name} at ${Math.round(shop.door.x)},${Math.round(shop.door.z)}`);
  }
  expect(stuck, 'shops whose door could not be walked through').toEqual([]);
});

test('the bank, stores, gun shops, boutique, lab and safehouse are walked into without jumping', () => {
  expect(city.venues.length).toBeGreaterThan(5);
  const stuck: string[] = [];
  for (const venue of city.venues) {
    const r = venue.interior;
    const center = { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
    const walker = standAt({
      x: venue.door.x,
      y: city.groundAt(venue.door.x, venue.door.z, venue.door.y ?? 0),
      z: venue.door.z,
    });
    // Straight in from the door until a meter inside the room.
    const input = keys('KeyW');
    let entered = false;
    for (let i = 0; i < 8 * 60 && !entered; i++) {
      const dx = center.x - walker.position.x,
        dz = center.z - walker.position.z;
      walker.update(1 / 60, input, city, Math.atan2(-dx, -dz));
      entered = inside(walker.position, r, 1) && walker.grounded;
    }
    if (!entered) stuck.push(`${venue.name} (${venue.kind})`);
  }
  expect(stuck, 'venues that could not be walked into').toEqual([]);
});

test('every roof can be reached: each ladder and stair lets out on something to stand on', () => {
  expect(city.ladders.length).toBeGreaterThan(150);
  expect(city.lifts.length).toBeGreaterThan(20);
  const ground = (p: { x: number; y: number; z: number }) => city.groundAt(p.x, p.z, p.y);
  const clear = (p: { x: number; y: number; z: number }) =>
    !city.collision.resolve({ x: p.x, z: p.z }, 0.35, p.y);
  const bad: string[] = [];
  for (const ladder of city.ladders) {
    const foot = onLadder(ladder, ladder.bottom, new THREE.Vector3());
    if (Math.abs(ground({ x: foot.x, y: ladder.bottom, z: foot.z }) - ladder.bottom) > 0.05)
      bad.push(`${ladder.name} foot at ${Math.round(ladder.x)},${Math.round(ladder.z)}`);
    if (Math.abs(ground(ladder.exit) - ladder.exit.y) > 0.05 || !clear(ladder.exit))
      bad.push(`${ladder.name} top at ${Math.round(ladder.x)},${Math.round(ladder.z)}`);
    expect(ladder.top).toBeGreaterThan(ladder.bottom + 2);
    // Others see the climber at a height up the ladder the protocol carries up to 80 m.
    expect(ladder.top - ladder.bottom).toBeLessThan(80);
  }
  for (const lift of city.lifts)
    for (const end of [lift.bottom, lift.top])
      if (Math.abs(ground(end) - end.y) > 0.05 || !clear(end))
        bad.push(`stairs at ${Math.round(end.x)},${Math.round(end.z)},${Math.round(end.y)}`);
  expect(bad).toEqual([]);
  // Every street building has a way up to its roof.
  const ways = [
    ...city.ladders.map((ladder) => ladder.exit),
    ...city.lifts.map((lift) => lift.top),
  ];
  const unreachable = city.buildings
    .filter((b) => b.kind === 'tower' && b.roof !== undefined)
    .filter(
      (b) =>
        !ways.some(
          (p) =>
            Math.abs(p.x - b.x) < b.width / 2 + 1 &&
            Math.abs(p.z - b.z) < b.depth / 2 + 1 &&
            Math.abs(p.y - b.roof!) < 1.5,
        ),
    )
    .map((b) => `${Math.round(b.x)},${Math.round(b.z)}`);
  expect(unreachable, 'buildings with no way onto the roof').toEqual([]);
});

/** Climb a ladder from where the character is: W until off the top. */
function climb(character: Character, ladder: Ladder, fromTop = false, codes = ['KeyW']) {
  const hold = new Climb();
  hold.grabLadder(character, ladder, fromTop);
  const input = keys(...codes);
  const events: ClimbEvent[] = [];
  for (let i = 0; i < 60 * 40 && hold.active; i++) {
    const event = hold.update(1 / 60, input, character, city, 0);
    if (event) events.push(event);
  }
  return { hold, events };
}

test('up a walk-up by its fire escape: drop ladder, the stairs, the roof ladder, onto the roof', () => {
  const escape = city.ladders.find((ladder) => ladder.name === 'fire escape ladder')!;
  expect(escape.route?.length).toBeGreaterThan(4);
  const walker = standAt(onLadder(escape, escape.bottom, new THREE.Vector3()));
  walker.position.y = escape.bottom + 0.3;
  const up = climb(walker, escape);
  expect(up.events).toContain('off');
  expect(up.hold.active).toBe(false);
  expect(walker.position.y - 0.3).toBeCloseTo(escape.exit.y, 1);
  // The stairs: every flight to the top landing, walking all the way.
  for (const point of escape.route!) {
    expect(walkTo(walker, point, 6, 0.3), `to ${point.x},${point.y},${point.z}`).toBeLessThan(0.45);
    expect(walker.position.y - 0.3, `height at ${point.x},${point.z}`).toBeCloseTo(point.y, 0);
  }
  const roofLadder = city.ladders.find(
    (ladder) =>
      ladder.name === 'roof ladder' &&
      Math.hypot(ladder.x - walker.position.x, ladder.z - walker.position.z) < 1.5,
  )!;
  expect(roofLadder).toBeTruthy();
  const over = climb(walker, roofLadder);
  expect(over.events).toContain('off');
  expect(walker.position.y - 0.3).toBeCloseTo(roofLadder.exit.y, 1);
  // Standing on the roof: walk about on it without falling through.
  walker.update(1 / 60, keys(), city, 0);
  expect(walker.grounded).toBe(true);
  expect(walker.position.y - 0.3).toBeCloseTo(roofLadder.exit.y, 1);
  // And back down the way it came: from the roof onto the ladder, down to the landing.
  const down = climb(walker, roofLadder, true, ['KeyS']);
  expect(down.events).toContain('down');
  expect(walker.position.y - 0.3).toBeCloseTo(roofLadder.bottom, 1);
});

test('a caged service ladder goes all the way from the pavement to the roof', () => {
  const ladder = city.ladders.find((l) => l.caged && l.top - l.bottom > 10)!;
  expect(ladder).toBeTruthy();
  const walker = standAt(onLadder(ladder, ladder.bottom, new THREE.Vector3()));
  const { hold, events } = climb(walker, ladder, false, ['KeyW', 'ShiftLeft']);
  expect(events).toContain('off');
  expect(hold.active).toBe(false);
  expect(walker.position.y - 0.3).toBeCloseTo(ladder.exit.y, 1);
  expect(walker.vitals.stamina).toBeGreaterThan(0);
});

test('the map runs on into mountains: higher, snow-capped ranges with roads over the passes', () => {
  const area = (WORLD.maxX - WORLD.minX) * (WORLD.maxZ - WORLD.minZ);
  const core = (CORE.maxX - CORE.minX) * (CORE.maxZ - CORE.minZ);
  expect(area).toBeGreaterThan(core * 2);
  let peak = 0;
  for (let x = WORLD.minX; x < WORLD.maxX; x += 64)
    for (let z = WORLD.minZ; z < CORE.minZ; z += 64) peak = Math.max(peak, terrainHeight(x, z));
  expect(peak).toBeGreaterThan(SNOW_LINE);
  expect(peak, 'below what the network carries for a car').toBeLessThan(480);
  expect(biomeAt({ x: 1400, z: -3000 })).toBe('mountains');
  expect(city.district({ x: 1400, z: -3000 })).toBe('KESTREL PEAKS');
  // The passes are graded like mountain roads: the odd steep pitch, never a wall.
  for (const pass of PASSES) {
    const end = pass[pass.length - 1];
    const road = city.countryRoads.find((r) =>
      r.some((p) => Math.hypot(p.x - end[0], p.z - end[1]) < 30),
    );
    expect(road, `road over ${pass[0]}`).toBeTruthy();
    let steep = 0;
    for (let i = 1; i < road!.length; i++) {
      const a = road![i - 1],
        b = road![i];
      const grade =
        Math.abs(terrainHeight(b.x, b.z) - terrainHeight(a.x, a.z)) /
        Math.hypot(b.x - a.x, b.z - a.z);
      expect(grade, `grade at ${Math.round(b.x)},${Math.round(b.z)}`).toBeLessThan(0.2);
      if (grade > 0.15) steep++;
    }
    expect(steep / road!.length, `steep stretches over ${pass[0]}`).toBeLessThan(0.02);
  }
});
