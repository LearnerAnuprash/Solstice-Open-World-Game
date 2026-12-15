import * as THREE from 'three';
import type { City } from '../world/City.js';
import { TRAFFIC_KINDS, type VehicleKind } from './VehicleTypes.js';
import { Vehicle } from './Vehicle.js';
import { ROADS, VEHICLE_COLORS } from '../core/config.js';
import { angleDelta, damp, distance2D, seededRandom } from '../core/math.js';
import type { Position2D } from '../core/types.js';
interface Driver {
  vehicle: Vehicle;
  route: Position2D[];
  target: number;
  cruise: number;
}

export class Traffic {
  readonly drivers: Driver[] = [];
  readonly vehicles: Vehicle[] = [];
  constructor(scene: THREE.Scene, count = 36) {
    const rng = seededRandom(241);
    for (let i = 0; i < count; i++) {
      const left = Math.floor(rng() * 7),
        top = Math.floor(rng() * 7);
      const right = Math.min(8, left + 1 + Math.floor(rng() * 3)),
        bottom = Math.min(8, top + 1 + Math.floor(rng() * 3));
      const route = [
        { x: ROADS[left] + 5, z: ROADS[bottom] - 5 },
        { x: ROADS[left] + 5, z: ROADS[top] + 5 },
        { x: ROADS[right] - 5, z: ROADS[top] + 5 },
        { x: ROADS[right] - 5, z: ROADS[bottom] - 5 },
      ];
      const target = i % 4,
        start = route[(target + 3) % 4],
        end = route[target],
        mix = rng();
      const point = { x: start.x + (end.x - start.x) * mix, z: start.z + (end.z - start.z) * mix };
      const angle = Math.atan2(-(end.x - start.x), -(end.z - start.z));
      const vehicle = new Vehicle(
        scene,
        i + 1,
        VEHICLE_COLORS[i % VEHICLE_COLORS.length],
        point,
        angle,
        TRAFFIC_KINDS[i % TRAFFIC_KINDS.length],
      );
      this.drivers.push({ vehicle, route, target, cruise: 10 + rng() * 7 });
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
    for (const driver of this.drivers) {
      const car = driver.vehicle;
      if (car.controlled || car.netId || !car.mesh.parent) continue;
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
      if (city?.resolve(car.position, car.radius, car.speed, car.angle)) car.speed *= 0.3;
      car.alignToGround();
      car.animate(dt);
    }
  }
  resolvePlayer(vehicle: Vehicle): boolean {
    let hit = false;
    for (const other of this.vehicles) {
      if (other === vehicle || !other.mesh.parent) continue;
      const dist = distance2D(vehicle.position, other.position);
      const separation = vehicle.radius + other.radius + 0.4;
      if (dist > separation) continue;
      const dx = dist > 0.001 ? (vehicle.position.x - other.position.x) / dist : 1,
        dz = dist > 0.001 ? (vehicle.position.z - other.position.z) / dist : 0;
      vehicle.position.x += dx * (separation - dist);
      vehicle.position.z += dz * (separation - dist);
      vehicle.speed *= -0.25;
      vehicle.velocity.multiplyScalar(-0.2);
      other.speed *= 0.3;
      hit = true;
    }
    return hit;
  }
}
