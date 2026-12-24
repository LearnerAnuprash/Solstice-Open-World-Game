import { HORSES, HORSE_CARS_FROM } from '../../shared/horses.js';
import { blank, separation } from '../core/Footprint.js';
import * as THREE from 'three';
import type { City } from '../world/City.js';
import { TRAFFIC_KINDS, type VehicleKind } from './VehicleTypes.js';
import { Vehicle } from './Vehicle.js';
import { ROADS, VEHICLE_COLORS } from '../core/config.js';
import { angleDelta, damp, distance2D, forward } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import { PATROL_CARS, TRAFFIC_CARS, TRAFFIC_FIELDS, trafficPlan } from '../../shared/npcs.js';
interface Driver {
  vehicle: Vehicle;
  route: Position2D[];
  target: number;
  cruise: number;
}
/** Where the server last said a traffic car was, and when (performance.now()). */
interface Sighting {
  x: number;
  z: number;
  angle: number;
  speed: number;
  at: number;
}

/**
 * The city's traffic: cars looping around blocks, braking for what is ahead and taking
 * turns at the lights. Offline this game drives them; online the server does, so every
 * player sees the same cars in the same places, and this only draws what it reports.
 */
export class Traffic {
  private readonly shapeA = blank();
  private readonly shapeB = blank();
  readonly drivers: Driver[] = [];
  readonly vehicles: Vehicle[] = [];
  private readonly sightings = new Map<Vehicle, Sighting>();
  /** Where each parked street car belongs. */
  private readonly spots = new Map<Vehicle, { x: number; z: number; angle: number }>();
  /** When the server last reported traffic (performance.now()); 0 before it ever has. */
  private reportedAt = 0;
  constructor(scene: THREE.Scene, count = TRAFFIC_CARS) {
    for (const lane of trafficPlan(count)) {
      const patrol = PATROL_CARS.includes(lane.id);
      const vehicle = new Vehicle(
        scene,
        lane.id,
        patrol ? 0xffffff : VEHICLE_COLORS[(lane.id - 1) % VEHICLE_COLORS.length],
        lane,
        lane.angle,
        patrol ? 'police' : TRAFFIC_KINDS[(lane.id - 1) % TRAFFIC_KINDS.length],
      );
      this.drivers.push({ vehicle, route: lane.route, target: lane.target, cruise: lane.cruise });
      this.vehicles.push(vehicle);
    }
    // Parked cars make the coastal promenade an easy place to switch rides.
    for (let i = 0; i < 7; i++) {
      const vehicle = new Vehicle(
        scene,
        count + 1 + i,
        VEHICLE_COLORS[(i + 2) % VEHICLE_COLORS.length],
        { x: -570, z: 190 - i * 65 },
        0,
        (
          ['sports', 'ferrari', 'f40', 'police', 'motorcycle', 'gtr', 'motorcycle'] as VehicleKind[]
        )[i],
      );
      vehicle.parked = true;
      this.vehicles.push(vehicle);
      this.spots.set(vehicle, { x: vehicle.position.x, z: vehicle.position.z, angle: 0 });
    }
    for (const [x, z, kind] of [
      [-520, 258, 'ambulance'],
      [1000, -800, 'ambulance'],
      [1050, -900, 'motorcycle'],
      [1700, 990, 'ferrari'],
    ] as const) {
      const car = new Vehicle(
        scene,
        100 + this.vehicles.length,
        kind === 'ferrari' ? 0xe63433 : 0xf2cc42,
        { x, z },
        0,
        kind,
      );
      car.parked = true;
      this.vehicles.push(car);
      this.spots.set(car, { x, z, angle: 0 });
    }
    this.hangar(scene);
    HORSES.forEach((spec, i) => {
      const horse = new Vehicle(scene, HORSE_CARS_FROM + i, spec.coat, spec, spec.angle, 'horse');
      horse.parked = true;
      this.vehicles.push(horse);
      this.spots.set(horse, { x: spec.x, z: spec.z, angle: spec.angle });
    });
  }
  /** Aircraft waiting on their stands: the city's, like its parked cars. */
  private hangar(scene: THREE.Scene) {
    for (const [x, z, angle, kind, color] of [
      [-1150, -350, -Math.PI / 2, 'helicopter', 0xb3271e],
      [-1150, -400, -Math.PI / 2, 'helicopter', 0x1d5fa8],
      [-1164, 284, Math.PI / 2, 'plane', 0x1d6f8a],
      [-1112, 400, Math.PI / 2, 'plane', 0xb8452a],
      [-1112, 416, Math.PI / 2, 'plane', 0x2f7d4f],
      [-1112, 384, Math.PI / 2, 'helicopter', 0xd8a02e],
    ] as const) {
      const craft = new Vehicle(scene, 100 + this.vehicles.length, color, { x, z }, angle, kind);
      craft.parked = true;
      this.vehicles.push(craft);
      this.spots.set(craft, { x, z, angle });
    }
  }
  /**
   * A street car someone had taken is the city's again: a parked one goes back to its spot,
   * a traffic car back onto its loop (the server's next report says exactly where). False
   * for cars that are not the city's.
   */
  restore(vehicle: Vehicle) {
    const spot = this.spots.get(vehicle);
    if (spot) {
      vehicle.teleport(spot, spot.angle);
      vehicle.parked = true;
      return true;
    }
    const driver = this.drivers.find((d) => d.vehicle === vehicle);
    if (!driver) return false;
    this.sightings.delete(vehicle);
    // The corner farthest from where it was left, heading for the next one.
    const from = driver.route.reduce((best, corner) =>
      distance2D(corner, vehicle.position) > distance2D(best, vehicle.position) ? corner : best,
    );
    const index = driver.route.indexOf(from);
    const to = driver.route[(index + 1) % driver.route.length];
    vehicle.teleport(from, Math.atan2(-(to.x - from.x), -(to.z - from.z)));
    driver.target = (index + 1) % driver.route.length;
    vehicle.parked = false;
    vehicle.controlled = false;
    return true;
  }
  /** Police cruisers out on patrol: in traffic, not taken by anyone. */
  get patrols() {
    return this.drivers
      .map((driver) => driver.vehicle)
      .filter(
        (car) =>
          car.kind === 'police' &&
          car.mesh.parent &&
          !car.controlled &&
          !car.coasting &&
          !car.netId,
      );
  }
  /** Online: the server is driving, and reported within the last few seconds. */
  get remote() {
    return this.reportedAt > 0 && performance.now() - this.reportedAt < 3000;
  }
  /** The server's traffic near this player (TRAFFIC_FIELDS numbers per car). */
  report(numbers: number[], now = performance.now()) {
    this.reportedAt = now;
    for (let i = 0; i + TRAFFIC_FIELDS <= numbers.length; i += TRAFFIC_FIELDS) {
      const [id, x, z, angle, speed, target] = numbers.slice(i, i + TRAFFIC_FIELDS);
      const driver = this.drivers[id - 1];
      if (!driver) continue;
      // Kept in step, so the game can drive on smoothly if the server goes quiet.
      driver.target = target % driver.route.length;
      this.sightings.set(driver.vehicle, { x, z, angle, speed, at: now });
    }
  }
  private followedAt = 0;
  /** Follow the server's cars: glide toward where each one should be by now. */
  private follow(dt: number, now: number) {
    // At least the real time since last: a slow frame rate mustn't leave the cars trailing.
    const glide = Math.max(dt, this.followedAt ? Math.min(1, (now - this.followedAt) / 1000) : 0);
    this.followedAt = now;
    for (const driver of this.drivers) {
      const car = driver.vehicle;
      const seen = this.sightings.get(car);
      if (!seen || car.controlled || car.coasting || car.netId || !car.mesh.parent) continue;
      car.previousPosition.copy(car.position);
      // Carry on along its heading for the moments since the report, but not for long.
      const ahead = Math.min(0.6, (now - seen.at) / 1000) * seen.speed;
      const step = forward(seen.angle);
      const x = seen.x + step.x * ahead,
        z = seen.z + step.z * ahead;
      if (Math.hypot(x - car.position.x, z - car.position.z) > 25) {
        car.position.x = x;
        car.position.z = z;
        car.angle = seen.angle;
      } else {
        car.position.x = damp(car.position.x, x, 8, glide);
        car.position.z = damp(car.position.z, z, 8, glide);
        car.angle += angleDelta(car.angle, seen.angle) * Math.min(1, glide * 8);
      }
      car.speed = seen.speed;
      car.alignToGround();
      car.animate(dt);
    }
  }
  update(
    dt: number,
    player: Position2D,
    playerVehicle: Vehicle | null,
    elapsed: number,
    city?: City,
  ) {
    // Shared cars (online) are moved by whoever drives them, not by traffic.
    for (const car of this.vehicles)
      if (car.parked && !car.controlled && !car.netId) car.animate(dt);
    const now = performance.now();
    if (this.remote) return this.follow(dt, now);
    // The server went quiet: drive on from where its cars were.
    if (this.sightings.size) {
      for (const driver of this.drivers)
        driver.vehicle.speed = this.sightings.get(driver.vehicle)?.speed ?? 0;
      this.sightings.clear();
    }
    for (const driver of this.drivers) {
      const car = driver.vehicle;
      // Its driver jumped out: it only has its momentum left.
      if (car.controlled || car.coasting || car.netId || !car.mesh.parent) continue;
      if (car.parked) {
        car.previousPosition.copy(car.position);
        car.animate(dt);
        continue;
      }
      car.previousPosition.copy(car.position);
      const target = driver.route[driver.target];
      const dist = distance2D(car.position, target);
      if (dist < 3) {
        driver.target = (driver.target + 1) % driver.route.length;
        continue;
      }
      const dx = target.x - car.position.x,
        dz = target.z - car.position.z;
      const desired = Math.atan2(-dx, -dz);
      car.angle += angleDelta(car.angle, desired) * Math.min(1, dt * 4);
      let goal = dist < 15 ? driver.cruise * 0.55 : driver.cruise;
      // A small look-ahead brake zone prevents ordinary rear-end pileups.
      const dirX = dx / dist,
        dirZ = dz / dist;
      for (const other of this.vehicles) {
        if (other === car || other === playerVehicle) continue;
        const ox = other.position.x - car.position.x,
          oz = other.position.z - car.position.z;
        const ahead = ox * dirX + oz * dirZ,
          lateral = Math.abs(ox * dirZ - oz * dirX);
        if (ahead > 0 && ahead < 12 && lateral < 2.7)
          goal = Math.min(goal, Math.max(0, (ahead - 5) * 1.4));
      }
      const px = player.x - car.position.x,
        pz = player.z - car.position.z;
      if (
        px * dirX + pz * dirZ > 0 &&
        distance2D(car.position, player) < 14 &&
        Math.abs(px * dirZ - pz * dirX) < 3.5
      )
        goal = 0;
      // Alternate the two traffic directions at each intersection.
      const vertical = Math.abs(dirZ) > 0.8;
      const nextCross = ROADS.find((road) => {
        const delta = vertical ? (road - car.position.z) * dirZ : (road - car.position.x) * dirX;
        return delta > 12 && delta < 22;
      });
      if (nextCross !== undefined && (Math.floor(elapsed / 10) % 2 === 0) !== vertical) goal = 0;
      car.speed = damp(car.speed, goal, 2.2, dt);
      const move = Math.min(dist, car.speed * dt);
      car.position.x += dirX * move;
      car.position.z += dirZ * move;
      if (city) {
        const shape = car.footprint(this.shapeA);
        if (city.resolveFootprint(shape, car.speed, car.angle)) car.speed *= 0.3;
        car.position.x = shape.x;
        car.position.z = shape.z;
      }
      car.alignToGround();
      car.animate(dt);
    }
  }
  /** The player's car against traffic, body against body, but for cars it is to `spare`. */
  resolvePlayer(vehicle: Vehicle, spare?: (other: Vehicle) => boolean): boolean {
    let hit = false;
    for (const other of this.vehicles) {
      if (other === vehicle || !other.mesh.parent) continue;
      if (distance2D(vehicle.position, other.position) > vehicle.length + other.length) continue;
      if (spare?.(other)) continue;
      if (Math.abs(vehicle.position.y - other.position.y) > 2) continue;
      const push = separation(vehicle.footprint(this.shapeA), other.footprint(this.shapeB));
      if (!push) continue;
      // A tank shoves whatever is in its way aside.
      if (vehicle.armor && !other.armor) {
        other.position.x -= push.x;
        other.position.z -= push.z;
        other.speed *= 0.3;
        vehicle.speed *= 0.97;
        hit = true;
        continue;
      }
      vehicle.position.x += push.x;
      vehicle.position.z += push.z;
      vehicle.speed *= -0.25;
      vehicle.velocity.multiplyScalar(-0.2);
      other.speed *= 0.3;
      hit = true;
    }
    return hit;
  }
}
