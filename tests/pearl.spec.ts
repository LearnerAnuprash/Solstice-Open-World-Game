import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { FAIR, inFair } from '../shared/fair.js';
import {
  CLUES,
  ERRAND,
  LANTERNS,
  PEARL_RING,
  PEARL_START,
  light,
  poemOf,
  poemOrder,
} from '../shared/pearl.js';
import { City } from '../src/world/City.js';
import { withoutPainting } from './helpers/city.js';

test('the poem: every order can come up, and only its own order lights the lanterns', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) seen.add(poemOrder(Math.random).join(''));
  expect(seen.size).toBe(24);
  const order = [2, 0, 3, 1];
  expect(poemOf(order)).toBe(
    'First what sleeps on one leg, then what flowers in the snow. After it what runs and has no feet, and last what grows and wanes each month',
  );
  let so = { lit: 0, mistakes: 0 };
  so = light(so, order, 2);
  // One that is lit already is no mistake.
  expect(light(so, order, 2)).toEqual({ lit: 1, mistakes: 0 });
  expect(light(so, order, 1)).toEqual({ lit: 0, mistakes: 1 });
  for (const i of [0, 3, 1]) so = light(so, order, i);
  expect(so).toEqual({ lit: LANTERNS.length, mistakes: 0 });
});

test('every place of the errand is inside the walls with room to stand, and there is time', () => {
  let city!: City;
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
  const places = [PEARL_START, ERRAND.dropped, PEARL_RING, ...LANTERNS, ...CLUES];
  for (const at of places) {
    expect(inFair(at)).toBe(true);
    const y = city.groundAt(at.x, at.z, FAIR.elevation + 0.7, 1);
    // Room for somebody to stand within the mark.
    const free = [0, 1, 2, 3, 4, 5, 6, 7].some((k) => {
      const p = { x: at.x + Math.cos(k * 0.785) * 1.3, z: at.z + Math.sin(k * 0.785) * 1.3 };
      return !city.collision.resolve(p, 0.4, y);
    });
    expect(free, JSON.stringify(at)).toBe(true);
  }
  // The last run at a jog, round what is in the way, leaves some seconds and not many.
  const run = Math.hypot(PEARL_RING.x - ERRAND.dropped.x, PEARL_RING.z - ERRAND.dropped.z);
  expect((run * 1.3) / 7.8).toBeLessThan(ERRAND.drums);
  expect(run / 7.8).toBeGreaterThan(ERRAND.drums * 0.4);
});
