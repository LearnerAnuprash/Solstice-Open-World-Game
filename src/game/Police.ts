import { blank, separation } from '../core/Footprint.js';
import * as THREE from 'three';
import { Vehicle } from '../entities/Vehicle.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { Character } from '../entities/Character.js';
import type { City } from '../world/City.js';
import { ROADS } from '../core/config.js';
import { angleDelta, damp, distance2D } from '../core/math.js';
import type { Position2D } from '../core/types.js';

/** Wanted level: 0–5 stars, cleared by staying out of police sight long enough. */
export class Wanted {
  level = 0;
  /** Seconds since any officer last saw the player. */
  unseen = 0;
  /** Seconds the player has been held still beside an officer. */
  arrest = 0;
  get searching() {
    return this.level > 0 && this.unseen > 2.5;
  }
  /** Time out of sight needed to lose the police at the current level. */
  get escapeTime() {
    return 10 + this.level * 6;
  }
  /** Raise to at least `stars`. Returns true if the level went up. */
  report(stars: number) {
    const next = Math.min(5, Math.max(this.level, stars));
    const raised = next > this.level;
    this.level = next;
    if (raised) this.unseen = 0;
    return raised;
  }
  bump(stars = 1) {
    return this.report(Math.min(5, this.level + stars));
  }
  clear() {
    this.level = 0;
    this.unseen = 0;
    this.arrest = 0;
  }
  /** Returns 'lost' the moment the police give up. */
  update(dt: number, seen: boolean) {
    if (!this.level) return null;
    this.unseen = seen ? 0 : this.unseen + dt;
    if (this.unseen > this.escapeTime) {
      this.clear();
      return 'lost' as const;
    }
    return null;
  }
}

interface Unit {
  car: Vehicle;
  officers: Agent[];
  deployed: boolean;
  /** Keeps following roads this long before trying again when stuck. */
  stuck: number;
  leaving: boolean;
}

const CITY_LIMIT = 600;
const nearestRoad = (value: number) =>
  ROADS.reduce(
    (best, road) => (Math.abs(road - value) < Math.abs(best - value) ? road : best),
    ROADS[0],
  );
const inCity = (p: Position2D) => Math.abs(p.x) < CITY_LIMIT && Math.abs(p.z) < CITY_LIMIT;

/**
 * Police response: cruisers spawn out of sight, drive the street grid toward the player,
 * and deploy armed officers. More stars mean more units and less patience.
 */
export class Police {
  private readonly shapeA = blank();
  private readonly shapeB = blank();
  readonly units: Unit[] = [];
  private spawnTimer = 0;
  private nextId = 900;
  /** Called when a cruiser is created or removed, so the game can make it drivable. */
  onVehicle: ((vehicle: Vehicle, added: boolean) => void) | null = null;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
    private readonly agents: Agents,
    private readonly wanted: Wanted,
  ) {}
  get officers() {
    return this.units.flatMap((unit) => unit.officers);
  }
  /** Is any officer or cruiser able to see the player right now? */
  sees(target: THREE.Vector3) {
    const eye = new THREE.Vector3(),
      direction = new THREE.Vector3();
    const look = (from: THREE.Vector3, height: number) => {
      eye.set(from.x, from.y + height, from.z);
      direction.set(target.x - eye.x, target.y + 1.2 - eye.y, target.z - eye.z);
      const distance = direction.length();
      if (distance < 18) return true;
      if (distance > 85) return false;
      direction.divideScalar(distance);
      return this.city.rayDistance(eye, direction, distance) >= distance - 0.5;
    };
    for (const unit of this.units) {
      if (unit.leaving) continue;
      if (!unit.car.controlled && look(unit.car.position, 1.4)) return true;
      for (const officer of unit.officers)
        if (officer.mode !== 'dead' && look(officer.position, 1.5)) return true;
    }
    return false;
  }
  private spawnPoint(player: Position2D): { x: number; z: number; angle: number } {
    const random = Math.random();
    if (inCity(player)) {
      // A road intersection 150–260 m away, preferring ones the player is facing away from.
      const candidates: Position2D[] = [];
      for (const x of ROADS)
        for (const z of ROADS) {
          const d = Math.hypot(x - player.x, z - player.z);
          if (d > 150 && d < 260) candidates.push({ x, z });
        }
      if (candidates.length) {
        const p = candidates[Math.floor(random * candidates.length)];
        return { x: p.x + 5, z: p.z + 5, angle: Math.atan2(p.x - player.x, p.z - player.z) };
      }
    }
    for (const road of this.city.countryRoads) {
      const point = road.find((p) => {
        const d = Math.hypot(p.x - player.x, p.z - player.z);
        return d > 140 && d < 240;
      });
      if (point) return { ...point, angle: Math.atan2(point.x - player.x, point.z - player.z) };
    }
    const angle = random * Math.PI * 2;
    return { x: player.x + Math.sin(angle) * 180, z: player.z + Math.cos(angle) * 180, angle };
  }
  private spawn(player: Position2D) {
    const point = this.spawnPoint(player);
    const car = new Vehicle(this.scene, this.nextId++, 0xffffff, point, point.angle, 'police');
    car.siren = true;
    car.parked = false;
    this.onVehicle?.(car, true);
    this.units.push({ car, officers: [], deployed: false, stuck: 0, leaving: false });
  }
  private removeUnit(unit: Unit) {
    this.units.splice(this.units.indexOf(unit), 1);
    for (const officer of unit.officers) officer.despawn = true;
    if (!unit.car.controlled) {
      unit.car.mesh.removeFromParent();
      this.onVehicle?.(unit.car, false);
    }
  }
  /** Where to drive next: along the street grid in the city, straight across country. */
  private waypoint(car: Vehicle, player: Position2D) {
    const direct = distance2D(car.position, player);
    if (direct < 45 || !inCity(car.position) || !inCity(player)) return player;
    const carX = nearestRoad(car.position.x),
      carZ = nearestRoad(car.position.z);
    const onVertical = Math.abs(car.position.x - carX) < Math.abs(car.position.z - carZ);
    const goalX = nearestRoad(player.x),
      goalZ = nearestRoad(player.z);
    if (onVertical) {
      if (Math.abs(carX - goalX) < 1)
        return { x: carX + 5 * Math.sign(player.z - car.position.z || 1), z: player.z };
      return Math.abs(car.position.z - goalZ) > 6 ? { x: carX, z: goalZ } : { x: goalX, z: goalZ };
    }
    if (Math.abs(carZ - goalZ) < 1) return { x: player.x, z: carZ };
    return Math.abs(car.position.x - goalX) > 6 ? { x: goalX, z: carZ } : { x: goalX, z: goalZ };
  }
  update(dt: number, character: Character, playerVehicle: Vehicle | null, elapsed: number) {
    const target = playerVehicle?.position ?? character.position;
    const level = this.wanted.level;
    // Units wanted: 1 per star up to 4; the first arrives quickly.
    const desired = level ? Math.min(4, level) : 0;
    const active = this.units.filter((unit) => !unit.leaving);
    this.spawnTimer -= dt;
    if (active.length < desired && this.spawnTimer <= 0) {
      this.spawn(target);
      this.spawnTimer = active.length ? 9 - level : 1;
    }
    for (const unit of [...this.units]) {
      if (!level && !unit.leaving) {
        unit.leaving = true;
        for (const officer of unit.officers) {
          this.agents.calm(officer);
          officer.despawn = true;
        }
      }
      const car = unit.car;
      const distance = distance2D(car.position, target);
      if (car.controlled) {
        // The player took the cruiser; it is theirs now.
        car.siren = false;
        this.units.splice(this.units.indexOf(unit), 1);
        continue;
      }
      const officersGone = unit.officers.every(
        (officer) => officer.mode === 'dead' || !this.agents.list.includes(officer),
      );
      if (unit.leaving || (unit.deployed && officersGone && distance > 120)) {
        if (distance > 90) {
          this.removeUnit(unit);
          continue;
        }
        car.siren = false;
      }
      // Officers on foot: hunt or arrest depending on the wanted level.
      for (const officer of unit.officers) {
        if (officer.mode === 'dead' || unit.leaving) continue;
        if (level >= 2 || playerVehicle) officer.mode = 'fight';
        else if (officer.mode !== 'fight') officer.mode = 'arrest';
      }
      if (unit.deployed || unit.leaving) {
        car.speed = damp(car.speed, 0, 3, dt);
        car.previousPosition.copy(car.position);
        car.animate(dt);
        // Re-board and pursue if the player drove off.
        if (!unit.leaving && distance > 70 && playerVehicle) {
          for (const officer of unit.officers)
            if (officer.mode !== 'dead') this.agents.remove(officer);
          unit.officers = [];
          unit.deployed = false;
        }
        continue;
      }
      // Drive toward the player.
      car.previousPosition.copy(car.position);
      const point = this.waypoint(car, target);
      const dx = point.x - car.position.x,
        dz = point.z - car.position.z;
      const desiredAngle = Math.atan2(-dx, -dz);
      car.angle += angleDelta(car.angle, desiredAngle) * Math.min(1, dt * 3.2);
      const turning = Math.abs(angleDelta(car.angle, desiredAngle));
      const playerSlow = !playerVehicle || Math.abs(playerVehicle.speed) < 4;
      let goal = Math.min(32, 12 + distance * 0.25) * (turning > 0.6 ? 0.45 : 1);
      if (distance < 30)
        goal = Math.min(goal, playerSlow ? distance * 0.6 : Math.abs(playerVehicle!.speed) + 4);
      car.speed = damp(car.speed, goal, 1.6, dt);
      car.position.x += -Math.sin(car.angle) * car.speed * dt;
      car.position.z += -Math.cos(car.angle) * car.speed * dt;
      const shape = car.footprint(this.shapeA);
      const blocked = this.city.resolveFootprint(shape, car.speed, car.angle);
      car.position.x = shape.x;
      car.position.z = shape.z;
      if (blocked) {
        car.speed *= 0.5;
        unit.stuck += dt;
      } else unit.stuck = Math.max(0, unit.stuck - dt);
      // Hopelessly stuck units out of view are recycled.
      if (unit.stuck > 4 && distance > 60) {
        this.removeUnit(unit);
        continue;
      }
      const floor = car.position.y;
      car.alignToGround((x, z) => this.city.groundAt(x, z, floor + 0.5));
      car.animate(dt);
      // Pull up and deploy officers.
      if (distance < (playerSlow ? 22 : 14) && car.speed < 9) {
        unit.deployed = true;
        for (const side of [-1, 1]) {
          const x = car.position.x + Math.cos(car.angle) * side * 2,
            z = car.position.z - Math.sin(car.angle) * side * 2;
          const officer = this.agents.spawn({
            role: 'police',
            x,
            y: car.position.y,
            z,
            angle: car.angle,
            name: 'OFFICER',
            tag: 'police',
            temporary: true,
          });
          officer.mode = level >= 2 || playerVehicle ? 'fight' : 'arrest';
          officer.accuracy = 0.42 + level * 0.06;
          unit.officers.push(officer);
        }
      }
    }
    void elapsed;
  }
  /** Ram the player's car out of the way, and keep cruisers apart from each other. */
  collide(vehicle: Vehicle | null) {
    for (const unit of this.units) {
      const car = unit.car;
      if (!vehicle || car === vehicle) continue;
      if (distance2D(car.position, vehicle.position) > car.length + vehicle.length) continue;
      const push = separation(vehicle.footprint(this.shapeA), car.footprint(this.shapeB));
      if (!push) continue;
      vehicle.position.x += push.x * 0.7;
      vehicle.position.z += push.z * 0.7;
      car.position.x -= push.x * 0.3;
      car.position.z -= push.z * 0.3;
      vehicle.speed *= 0.6;
      car.speed *= 0.4;
    }
  }
  /** Stand everyone down at once (death, arrest, or a new game). */
  reset() {
    for (const unit of [...this.units]) {
      for (const officer of unit.officers) this.agents.remove(officer);
      unit.officers = [];
      if (!unit.car.controlled) {
        unit.car.mesh.removeFromParent();
        this.onVehicle?.(unit.car, false);
      }
    }
    this.units.length = 0;
  }
}
