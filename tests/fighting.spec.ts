import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { Character } from '../src/entities/Character.js';
import { Pedestrians } from '../src/entities/Pedestrians.js';
import { ZONE_DAMAGE, zoneAt } from '../src/game/Combat.js';
import { Grapple, type GrappleWorld } from '../src/game/Grapple.js';
import { allowForDrop, arrowSpeed } from '../src/game/Combat.js';
import { BOW, FISTS, WEAPONS } from '../src/game/Weapons.js';
import type { City } from '../src/world/City.js';
import { fakeCity } from './helpers/city.js';

const SWORD = WEAPONS.findIndex((weapon) => weapon.kind === 'sword');
const level = (y: number, aside = 0) =>
  new THREE.Ray(new THREE.Vector3(aside, y, 10), new THREE.Vector3(0, 0, -1));

test('a shot counts by where it lands: the head most, the legs least', () => {
  expect(zoneAt(level(1.65), 0, 0, 0)).toBe('head');
  expect(zoneAt(level(1.65, 0.3), 0, 0, 0)).toBe('body');
  expect(zoneAt(level(1.2), 0, 0, 0)).toBe('body');
  expect(zoneAt(level(0.4), 0, 0, 0)).toBe('legs');
  expect(ZONE_DAMAGE.head).toBeGreaterThan(ZONE_DAMAGE.body * 2);
  expect(ZONE_DAMAGE.legs).toBeLessThan(ZONE_DAMAGE.body);
  // Someone unhurt goes down to fewer pistol rounds in the head than anywhere else.
  const rounds = (zone: 'head' | 'body' | 'legs') =>
    Math.ceil(100 / (WEAPONS[1]!.damage * ZONE_DAMAGE[zone]));
  expect(rounds('head')).toBeLessThan(rounds('body'));
  expect(rounds('body')).toBeLessThan(rounds('legs'));
});
test('dying costs every weapon but the swords, and what a mission lent goes back', () => {
  const { arsenal } = new Character(new THREE.Scene());
  arsenal.level = 9;
  arsenal.buy(1);
  arsenal.buy(2);
  arsenal.lend(BOW);
  arsenal.equip(2);
  expect(arsenal.loseAll()).toBe(true);
  arsenal.giveBack();
  expect(arsenal.available.map((slot) => WEAPONS[slot]!.kind).sort()).toEqual([
    'fists',
    'sword',
    'sword',
  ]);
  expect(arsenal.slot).toBe(FISTS);
  expect(arsenal.loseAll()).toBe(false);
});
test('B puts the sword on the back, and B again takes it in hand', () => {
  const character = new Character(new THREE.Scene());
  character.arsenal.level = 9;
  character.equip(SWORD);
  expect(character.sling()).toBe('back');
  const step = (character as unknown as { slingPose(dt: number): unknown }).slingPose.bind(
    character,
  );
  for (let i = 0; i < 90; i++) step(1 / 60);
  expect(character.arsenal.slot).toBe(FISTS);
  expect(character.back).toBe(SWORD);
  expect(character.sling()).toBe('hand');
  for (let i = 0; i < 90; i++) step(1 / 60);
  expect(character.arsenal.slot).toBe(SWORD);
  expect(character.back).toBe(null);
  character.equip(1);
});
test('someone in reach is taken hold of, kneed and thrown; nobody further off is', () => {
  const scene = new THREE.Scene();
  const city = fakeCity({
    blocks: Array.from({ length: 8 }, () => ({ x: -490, z: 0, park: false })),
  }) as City;
  const crowd = new Pedestrians(scene, city, 1);
  const character = new Character(scene);
  character.position.set(0, 0.3, 0);
  character.grounded = true;
  character.angle = 0;
  const struck: boolean[] = [];
  const grapple = new Grapple({
    character,
    crowd,
    agents: { list: [] } as unknown as GrappleWorld['agents'],
    city,
    player: () => null,
    throwPlayer: () => {},
    struck: (_held, heavy) => struck.push(heavy),
    seized: () => {},
    escaped: () => {},
  });
  const walker = crowd.walkers[0]!;
  Object.assign(walker, { x: 0, z: -4 });
  grapple.press(false);
  expect(grapple.active).toBe(false);
  character.melee.reset();
  Object.assign(walker, { x: 0, z: -1.2 });
  grapple.press(false);
  expect(grapple.active).toBe(true);
  character.melee.reset();
  grapple.update(1 / 60);
  expect(walker.grasp).toBeTruthy();
  character.melee.reset();
  grapple.press(false);
  character.meleeEvents = 1;
  for (let bit = 1; bit < 64 && grapple.active; bit <<= 1) {
    character.meleeEvents = bit;
    grapple.update(1 / 60);
  }
  expect(grapple.active).toBe(false);
  expect(struck).toEqual([true]);
  expect(walker.health).toBeLessThan(100);
  expect(walker.grasp).toBe(null);
});

test('an arrow loosed with the crosshair on something falls on it, near or far, up or down', () => {
  for (const draw of [0.6, 1])
    for (const far of [8, 26, 44, 60, 69])
      for (const up of [-6, 0, 6]) {
        const goal = new THREE.Vector3(0, up, -far);
        const at = new THREE.Vector3(),
          velocity = allowForDrop(goal.clone(), draw).multiplyScalar(arrowSpeed(draw));
        const dt = 1 / 240;
        while (at.z > goal.z) {
          velocity.y -= 9.8 * dt;
          at.addScaledVector(velocity, dt);
        }
        expect(Math.abs(at.y - up), `${far} m, ${up} up, drawn ${draw}`).toBeLessThan(0.3);
      }
});
