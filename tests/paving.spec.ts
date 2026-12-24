import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { Character } from '../src/entities/Character.js';
import { withoutPainting } from './helpers/city.js';
import { Input } from '../src/core/Input.js';

const DT = 1 / 60;
const idle = () =>
  Object.assign(Object.create(Input.prototype) as Input, {
    keys: new Set<string>(),
    firing: false,
  });
const scene = new THREE.Scene();
let city: City;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(scene);
  });
});

test('pavements, lawns and plazas are stood on where they are drawn', () => {
  // The middle of a road, its pavement, a park's lawn and the path across it.
  expect(city.groundAt(-420, 90)).toBeCloseTo(0, 2);
  expect(city.groundAt(-405, 90)).toBeCloseTo(0.26, 2);
  expect(city.groundAt(-230, 100)).toBeCloseTo(0.41, 2);
  expect(city.groundAt(-210, 100)).toBeCloseTo(0.47, 2);
  // Whatever stands on a pavement stands on top of it.
  const lamp = city.props.objects.find((p) => p.kind === 'lamp' && p.x > -500)!;
  expect(city.groundAt(lamp.x, lamp.z)).toBeGreaterThan(0.2);
  const walker = new Character(scene);
  walker.position.set(-405, 0.3, 90);
  for (let i = 0; i < 30; i++) walker.update(DT, idle(), city, 0);
  expect(walker.position.y - 0.3).toBeCloseTo(0.26, 2);
});

test('a car rides up a kerb and down again without being thrown', () => {
  for (const pace of [6, 25, 60]) {
    const car = new Vehicle(scene, 1, 0xffffff, { x: -420, z: 60 }, -Math.PI / 2, 'sports');
    car.controlled = true;
    let highest = 0,
      steepest = 0,
      landing = 0,
      last = car.position.y;
    for (let i = 0; i < 600 && car.position.x < -380; i++) {
      car.velocity.set(pace, 0);
      car.update(DT, idle(), city);
      highest = Math.max(highest, car.position.y);
      steepest = Math.max(steepest, Math.abs(car.position.y - last));
      landing = Math.max(landing, car.landingImpact);
      last = car.position.y;
    }
    expect(highest, `at ${pace} m/s`).toBeLessThan(0.6);
    expect(highest).toBeGreaterThan(0.28);
    expect(steepest).toBeLessThan(0.32);
    expect(landing).toBeLessThan(5);
  }
});
