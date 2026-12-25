import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { inFair } from '../shared/fair.js';
import { City } from '../src/world/City.js';
import { Meadow } from '../src/world/Meadow.js';
import { nearPoints } from '../src/world/Region.js';
import { terrainHeight } from '../src/world/Terrain.js';
import { withoutPainting } from './helpers/city.js';

let city: City, meadow: Meadow;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
  meadow = new Meadow(city);
});
const around = (x: number, z: number) => {
  meadow.update({ x, y: terrainHeight(x, z), z }, 2, 0);
  return meadow.mesh.visible ? [...meadow.standing()] : [];
};

test('grass stands in the meadows and woods, the same on every visit, and not in town', () => {
  const first = around(560, 1100);
  expect(first.length).toBeGreaterThan(2500);
  expect(around(760, -1100).length).toBeGreaterThan(1200);
  const key = (list: typeof first) => list.map((c) => `${c.x},${c.z},${c.tall}`).sort();
  expect(key(around(560, 1100))).toEqual(key(first));
  expect(around(0, 0)).toHaveLength(0);
});

test('no grass on roads, in the fair, in the plowed fields or through a wall', () => {
  const onRoad = nearPoints(() => city.countryRoads);
  expect(city.sown.length).toBeGreaterThan(1);
  const places = [
    [820, -126],
    [1050, -850],
    [-300, 790],
    [-300, 730],
    ...city.sown.map((f) => [f.x, f.z]),
    ...city.sown.map((f) => [f.x + 10, f.z + 40]),
  ];
  let seen = 0;
  // Gathered and checked once: an `expect` for each of thousands of clumps takes minutes.
  const wrong: string[] = [];
  for (const [x, z] of places)
    for (const c of around(x!, z!)) {
      seen++;
      const spot = { x: c.x, z: c.z };
      const why = onRoad(c.x, c.z, 6)
        ? 'road'
        : inFair(c)
          ? 'fair'
          : city.sown.some((f) => Math.abs(c.x - f.x) < f.w / 2 && Math.abs(c.z - f.z) < f.d / 2)
            ? 'field'
            : city.collision.resolve(spot, 0.1, terrainHeight(c.x, c.z))
              ? 'wall'
              : '';
      if (why) wrong.push(`${why} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
    }
  expect(wrong).toEqual([]);
  expect(seen).toBeGreaterThan(3000);
});
