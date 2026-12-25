import { Wanted } from '../src/game/Police.js';
import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { trianglesOf, type Triangle } from '../src/rendering/FarCars.js';
import type { VehicleKind } from '../src/entities/VehicleTypes.js';
import { roundTruck } from '../src/game/CrewPlay.js';
import { City } from '../src/world/City.js';
import { dressWrecks } from '../src/world/Salvage.js';
import { truckAt } from '../shared/protocol.js';
import { LOT_WALLS } from '../shared/npcs.js';
import { withoutPainting } from './helpers/city.js';

test('the salvage yard: every wreck lies on the ground or on the one below, inside its collider', () => {
  let city!: City;
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
  const car = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 1.4, 4.2, 6, 6, 10).translate(0, 0.7, 0),
    new THREE.MeshStandardMaterial({ name: 'paint' }),
  );
  const bodies = new Map<VehicleKind, readonly Triangle[]>([['sedan', trianglesOf(car, true)]]);
  const before = city.nearby.length;
  dressWrecks(city, bodies);
  const [near, far] = city.nearby.slice(before);
  // Never both at once, and no gap between the two.
  expect(near!.range).toBe(far!.beyond);
  const boxes: { stack: string; low: number; high: number }[] = [];
  const at = new THREE.Matrix4();
  for (const mesh of near!.object.children as THREE.InstancedMesh[]) {
    mesh.geometry.computeBoundingBox();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, at);
      const box = mesh.geometry.boundingBox!.clone().applyMatrix4(at);
      const mid = box.getCenter(new THREE.Vector3());
      expect(city.collision.resolve({ x: mid.x, z: mid.z }, 0.2, 0.5)).toBe(true);
      const wreck = city.wrecks.find((w) => Math.hypot(w.x - mid.x, w.z - mid.z) < 0.35)!;
      boxes.push({ stack: String(wreck.stack), low: box.min.y, high: box.max.y });
    }
  }
  expect(boxes).toHaveLength(city.wrecks.length);
  for (const stack of new Set(boxes.map((b) => b.stack))) {
    let top = 0.34;
    for (const b of boxes.filter((b) => b.stack === stack).sort((a, b) => a.low - b.low)) {
      expect(b.low).toBeLessThan(top + 0.05);
      expect(b.low).toBeGreaterThan(top - 0.4);
      top = b.high;
    }
  }
});

test("the Kings' lot: its wall and crates stop bullets as they do on the server, its fence only feet", () => {
  let city!: City;
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
  for (const [x0, x1, z0, z1, low] of LOT_WALLS) {
    const x = (x0 + x1) / 2,
      z = (z0 + z1) / 2,
      thin = x1 - x0 < z1 - z0;
    // Across its thin side, at chest height.
    const from = new THREE.Vector3(thin ? x - 3 : x, 1.5, thin ? z : z - 3);
    const way = new THREE.Vector3(thin ? 1 : 0, 0, thin ? 0 : 1);
    const stopped = city.rayDistance(from, way, 6) < 6;
    expect(stopped, `shooting through ${x}, ${z}`).toBe(!low);
    const at = { x, z };
    city.resolve(at, 0.3, 0, 0, 0.34);
    expect(Math.hypot(at.x - x, at.z - z), `walking through ${x}, ${z}`).toBeGreaterThan(0.1);
  }
});

test('the armored truck takes its corners smoothly, and never far from where the server has it', () => {
  const truck = {
    route: [285, -275, 285, 275, 555, 275, 555, -275],
    s: 0,
    at: 0,
    speed: 19,
    stopped: false,
  };
  let before = roundTruck(truck, 1),
    turned = 0,
    astray = 0,
    jumped = 0;
  for (let t = 1; t < 90; t += 1 / 60) {
    const now = roundTruck(truck, t),
      real = truckAt(truck, t);
    const turn = now.angle - before.angle;
    turned = Math.max(turned, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
    jumped = Math.max(jumped, Math.hypot(now.x - before.x, now.z - before.z));
    astray = Math.max(astray, Math.hypot(now.x - real.x, now.z - real.z));
    before = now;
  }
  expect(turned).toBeLessThan(0.1);
  expect(jumped).toBeLessThan(0.4);
  expect(astray).toBeLessThan(3);
});

test('nobody shakes the police off while the alarm rings, and anyone can once it stops', () => {
  const wanted = new Wanted();
  for (let t = 0; t < 90; t += 0.1) {
    wanted.ringing(3);
    wanted.update(0.1, false);
  }
  expect(wanted.level).toBe(3);
  // They are outside, looking: the bell does not tell them where in there anyone is.
  expect(wanted.searching).toBe(true);
  let lost = false;
  for (let t = 0; t < 30 && !lost; t += 0.1) lost = wanted.update(0.1, false) === 'lost';
  expect(lost).toBe(true);
});
