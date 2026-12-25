import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { terrainHeight } from '../src/world/Terrain.js';
import { ANIMALS } from '../src/entities/Horse.js';
import { Wildlife } from '../src/entities/Wildlife.js';
import { ANIMAL_KINDS, coatOf } from '../src/entities/animals/Coats.js';
import {
  WILD,
  WILDLIFE,
  WILD_FIELDS,
  WildAct,
  WildlifeSim,
  huntable,
  type Beast,
  type WildKind,
} from '../shared/wildlife.js';
import { DESERT_STRIP } from '../shared/airport.js';
import { CONTRACT, HUNT_START, OLD_SCAR, tally } from '../shared/hunt.js';
import { withoutPainting } from './helpers/city.js';

let city!: City;
test.beforeAll(async () => {
  withoutPainting(() => (city = new City(new THREE.Scene())));
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) =>
    new Response(readFileSync(`public${url}`))) as unknown as typeof fetch;
  await ANIMALS.load('/assets/');
  globalThis.fetch = real;
  ANIMALS.prepare();
});
const seeded = () => {
  let s = 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const of = (sim: WildlifeSim, kind: WildKind) => sim.beasts.find((b) => b.kind === kind)!;
const person = (x: number, z: number) => ({ id: 'me', x, z, dead: false });
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

test('every animal lives in the open, on dry land, in a coat of its own kind', () => {
  expect(WILDLIFE.length).toBeLessThan(256);
  for (const kind of ANIMAL_KINDS)
    if (kind !== 'horse') expect(WILDLIFE.some((s) => s.kind === kind)).toBe(true);
  for (const spec of WILDLIFE) {
    const at = { x: spec.x, z: spec.z };
    const name = `${spec.kind} ${spec.i} at ${spec.x.toFixed(0)}, ${spec.z.toFixed(0)}`;
    expect(coatOf(spec.kind, spec.coat).name, name).toBe(spec.coat);
    expect(terrainHeight(at.x, at.z), name).toBeGreaterThan(0.3);
    expect(
      city.resolve(at, 0.5, 0, 0, terrainHeight(at.x, at.z)),
      `${name}: inside something`,
    ).toBe(false);
  }
});
test('no herd grazes on the strip in the desert, where planes come down', () => {
  for (const beast of new WildlifeSim(seeded()).beasts) {
    // They turn for home at 1.3 times their range.
    const range = WILD[beast.kind].roam * 1.3;
    for (let x = DESERT_STRIP.x - 150; x <= DESERT_STRIP.x + 150; x += 10)
      expect(gap(beast.home, { x, z: DESERT_STRIP.z }), beast.kind).toBeGreaterThan(
        range + DESERT_STRIP.half,
      );
  }
});
test('a deer lifts its head, then bolts, and comes home in the end', () => {
  const sim = new WildlifeSim(seeded());
  const deer = of(sim, 'deer');
  const near = person(deer.x + 34, deer.z);
  sim.step(0.1, [near]);
  expect(deer.act).toBe(WildAct.alert);
  near.x = deer.x + 15;
  for (let i = 0; i < 40; i++) sim.step(0.1, [near]);
  expect(gap(deer, near)).toBeGreaterThan(38);
  for (let i = 0; i < 1500; i++) sim.step(0.1, [person(deer.home.x + 150, deer.home.z)]);
  expect(gap(deer, deer.home)).toBeLessThan(WILD.deer.roam * 1.6);
});
test('a gunshot clears the woods', () => {
  const sim = new WildlifeSim(seeded());
  const deer = of(sim, 'deer');
  sim.scare({ x: deer.x + 60, z: deer.z }, 75);
  expect(deer.fear).toBeGreaterThan(0);
});
test('a lion stalks, charges and mauls, but not anyone it cannot reach', () => {
  for (const safe of [false, true]) {
    const sim = new WildlifeSim(seeded());
    const lion = of(sim, 'lion');
    const prey = { ...person(lion.x + 24, lion.z), safe };
    let hurt = 0;
    for (let i = 0; i < 200; i++) for (const m of sim.step(0.05, [prey])) hurt += m.damage;
    if (safe) expect(hurt).toBe(0);
    else expect(hurt).toBeGreaterThan(WILD.lion.damage);
  }
});
test('elephants leave people alone until one of them is hurt', () => {
  const sim = new WildlifeSim(seeded());
  const herd = sim.beasts.filter((b) => b.kind === 'elephant');
  const near = person(herd[0]!.home.x + 60, herd[0]!.home.z);
  let hurt = 0;
  for (let i = 0; i < 200; i++) hurt += sim.step(0.05, [near]).length;
  expect(hurt).toBe(0);
  sim.hit(herd[0]!.i, 50, near);
  expect(herd.filter((b) => b.target === 'me').length).toBeGreaterThan(1);
  for (let i = 0; i < 260; i++) hurt += sim.step(0.05, [near]).length;
  expect(hurt).toBeGreaterThan(0);
});
test('a dog comes up and sits; it and the cats and goats cannot be hurt', () => {
  const sim = new WildlifeSim(seeded());
  const dog = of(sim, 'dog');
  const friend = person(dog.x + 9, dog.z);
  for (let i = 0; i < 60; i++) sim.step(0.1, [friend]);
  expect(gap(dog, friend)).toBeLessThan(2.6);
  expect(dog.act).toBe(WildAct.happy);
  for (const kind of ['dog', 'cat', 'goat'] as const) {
    const pet = of(sim, kind);
    expect(huntable(kind)).toBe(false);
    expect(sim.hit(pet.i, 999, friend)).toBe(false);
    expect(pet.health).toBe(WILD[kind].health);
  }
});
test('the dead are replaced once nobody is about', () => {
  const sim = new WildlifeSim(seeded());
  const deer = of(sim, 'deer');
  expect(sim.hit(deer.i, 500, person(deer.x, deer.z))).toBe(true);
  for (let i = 0; i < 1700; i++) sim.step(0.1, [person(deer.x + 20, deer.z)]);
  expect(deer.health).toBe(0);
  sim.step(0.1, [person(deer.x + 200, deer.z)]);
  expect(deer.health).toBe(WILD.deer.health);
});
test('what the server reports is what the other side draws', () => {
  const sim = new WildlifeSim(seeded());
  const deer = of(sim, 'deer');
  const list = sim.snapshot(deer);
  expect(list.length % WILD_FIELDS).toBe(0);
  const here = new Wildlife(new THREE.Scene(), city);
  here.report(list);
  expect(here.remote).toBe(true);
  const copy = here.sim.beasts[deer.i]!;
  expect(gap(copy, deer)).toBeLessThan(0.02);
  const eye = new THREE.Vector3(deer.x + 5, terrainHeight(deer.x, deer.z) + 1, deer.z);
  here.update(1 / 60, eye, { dead: false, safe: false }, null, eye);
  expect(here.drawn).toBeGreaterThan(0);
  const sent: number[][] = [];
  here.onHit = (i, damage) => sent.push([i, damage]);
  expect(here.hit(deer.i, 20)).toEqual({ down: false, note: 'HIT' });
  expect(sent).toEqual([[deer.i, 20]]);
  expect(here.hit(of(sim, 'dog').i, 20)).toBe(null);
});
test('a shot at the head, the flank and the legs finds each of them', () => {
  const here = new Wildlife(new THREE.Scene(), city);
  for (const kind of ['deer', 'lion', 'elephant'] as const) {
    const beast = of(here.sim, kind);
    Object.assign(beast, { angle: 0, speed: 0, act: WildAct.stand, mind: 99, goal: null });
    const eye = new THREE.Vector3(beast.x + 31, terrainHeight(beast.x, beast.z) + 1.5, beast.z);
    for (let i = 0; i < 30; i++) {
      Object.assign(beast, { angle: 0, act: WildAct.stand, mind: 99, goal: null });
      here.update(1 / 60, eye, { dead: true, safe: true }, null, eye);
    }
    const { animal } = (here as unknown as { shown: Map<number, { animal: never }> }).shown.get(
      beast.i,
    )! as unknown as { animal: { bone(name: string): THREE.Object3D; root: THREE.Object3D } };
    animal.root.updateWorldMatrix(true, true);
    const zone = (bone: string) => {
      const at = animal.bone(bone).getWorldPosition(new THREE.Vector3());
      const from = at.clone().add(new THREE.Vector3(20, 0, 0));
      const point = new THREE.Vector3();
      return here.raycast(new THREE.Ray(from, new THREE.Vector3(-1, 0, 0)), 100, false, point);
    };
    expect(zone('head'), kind).toMatchObject({ id: beast.i, zone: 'head' });
    expect(zone('chest'), kind).toMatchObject({ id: beast.i, zone: 'body' });
    expect(zone('foreCR'), kind).toMatchObject({ id: beast.i, zone: 'legs' });
    const over = new THREE.Vector3(beast.x + 20, terrainHeight(beast.x, beast.z) + 9, beast.z);
    expect(
      here.raycast(
        new THREE.Ray(over, new THREE.Vector3(-1, 0, 0)),
        100,
        false,
        new THREE.Vector3(),
      ),
    ).toBe(null);
  }
});
test('the contract: three deer first, and only then does Old Scar count', () => {
  const scar = { kind: 'lion', coat: OLD_SCAR } as Beast,
    doe = { kind: 'deer', coat: 'doe' } as Beast;
  let so = tally({ deer: 0, scar: false }, scar);
  expect(so).toEqual({ deer: 0, scar: false });
  for (let i = 0; i < CONTRACT.deer; i++) so = tally(so, doe);
  expect(tally(so, { ...scar, coat: 'tawny' }).scar).toBe(false);
  expect(tally(so, scar).scar).toBe(true);
  // There is enough to hunt where the contract sends people, and it is not on the doorstep.
  const herd = WILDLIFE.filter((s) => s.kind === 'deer' && gap(s, CONTRACT.herd) < 40);
  expect(herd.length).toBeGreaterThanOrEqual(CONTRACT.deer);
  expect(WILDLIFE.some((s) => s.coat === OLD_SCAR && gap(s, CONTRACT.pride) < 40)).toBe(true);
  expect(gap(HUNT_START, CONTRACT.pride)).toBeGreaterThan(WILD.lion.leash);
  const sim = new WildlifeSim(seeded());
  for (const s of herd) sim.hit(s.i, 999, person(0, 0));
  sim.restock('deer', CONTRACT.herd);
  expect(herd.every((s) => sim.beasts[s.i]!.health > 0)).toBe(true);
});
