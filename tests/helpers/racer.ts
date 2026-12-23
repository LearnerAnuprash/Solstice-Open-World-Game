import * as THREE from 'three';
import { Vehicle, type VehicleWorld } from '../../src/entities/Vehicle.js';
import type { VehicleKind } from '../../src/entities/VehicleTypes.js';
import { RaceDriver } from '../../src/game/RaceDriver.js';
import { along, type Route } from '../../shared/race.js';

/** How a drive down a route went. */
export interface Drive {
  time: number;
  /** Seconds on the stretch between two distances along the route. */
  between(from: number, to: number): number;
  hits: { x: number; z: number }[];
  /** The furthest the car strayed from the middle of the road (m). */
  widest: number;
  /** The longest stretch in the air (m). */
  jump: number;
  /** The slowest it went once up to speed (m/s). */
  slowest: number;
  finished: boolean;
}

/**
 * Drives a route the way a careful player would, with the game's own car physics: looks
 * ahead, brakes for the bends and keeps to the middle of the road.
 */
export function race(
  route: Route,
  kind: VehicleKind,
  world: VehicleWorld,
  { from = 0, to = route.length, boost = false, care = 0.8, speed = 0 } = {},
): Drive {
  const { line, s } = route;
  const start = along(line, s, from),
    next = along(line, s, from + 5);
  const car = new Vehicle(
    new THREE.Scene(),
    0,
    0xffffff,
    start,
    Math.atan2(-(next.x - start.x), -(next.z - start.z)),
    kind,
  );
  car.position.y = (world.groundAt?.(start.x, start.z, 1000, 0) ?? 0) + 0.05;
  if (world.groundAt) car.alignToGround((x, z) => world.groundAt!(x, z, car.position.y, 0.9));
  car.speed = speed;
  car.velocity.set(-Math.sin(car.angle) * speed, -Math.cos(car.angle) * speed);
  car.controlled = true;
  const driver = new RaceDriver(route, car, { care, boost });
  driver.from(from);
  const dt = 1 / 60;
  let time = 0,
    air = 0;
  const marks: [number, number][] = [[from, 0]];
  const drive: Drive = {
    time: 0,
    between: (a, b) => {
      const when = (d: number) => (marks.find(([m]) => m >= d) ?? marks[marks.length - 1]!)[1];
      return when(b) - when(a);
    },
    hits: [],
    widest: 0,
    jump: 0,
    slowest: Infinity,
    finished: false,
  };
  while (time < 400) {
    const controls = driver.drive();
    const { at } = driver;
    if (at >= to - 3) {
      drive.finished = true;
      break;
    }
    if (!car.airborne) drive.widest = Math.max(drive.widest, driver.aside);
    const speed = Math.abs(car.speed);
    const hit = car.update(dt, controls, world);
    if (hit) drive.hits.push({ x: car.position.x, z: car.position.z });
    air = car.airborne ? air + speed * dt : 0;
    drive.jump = Math.max(drive.jump, air);
    time += dt;
    if (time > 4) drive.slowest = Math.min(drive.slowest, car.speed);
    marks.push([at, time]);
  }
  drive.time = time;
  return drive;
}
