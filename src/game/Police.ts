import { blank, separation } from '../core/Footprint.js';
import * as THREE from 'three';
import { crewOf, missing, OFFICER_KITS, PURSUIT, type PoliceKind } from '../../shared/police.js';
import { GUN_HIGH, GUN_LOW } from '../entities/Tank.js';
import { SHELL_SPEED } from './Combat.js';
import { impactDamage } from './Vitals.js';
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
  kind: PoliceKind;
  /** A tank's gunner: seconds spent taking aim, and until they take the next one. */
  aim: number;
  rest: number;
}

/** How far a tank sees to shoot, where it stops to, and how long it takes aim (m, s). */
const TANK_SIGHT = 150,
  TANK_STAND = 60,
  TANK_AIM = 2.4;
const CITY_LIMIT = 600;
/** The most vehicles after one player at once. */
const MOST = 6;
const nearestRoad = (value: number) =>
  ROADS.reduce(
    (best, road) => (Math.abs(road - value) < Math.abs(best - value) ? road : best),
    ROADS[0],
  );
const inCity = (p: Position2D) => Math.abs(p.x) < CITY_LIMIT && Math.abs(p.z) < CITY_LIMIT;

/**
 * Police response: units spawn out of sight, drive the street grid toward the player, and
 * deploy armed officers. More stars bring motorcycles, then interceptors, then the tactical
 * team (see shared/police.ts).
 */
export class Police {
  private readonly shapeA = blank();
  private readonly shapeB = blank();
  readonly units: Unit[] = [];
  private spawnTimer = 0;
  private nextId = 900;
  private readonly aim = { x: 0, z: 0 };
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
      // Someone up in the air stands out against the sky.
      if (distance > (target.y - from.y > 12 ? 170 : 85)) return false;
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
  private spawn(kind: PoliceKind, player: Position2D) {
    const point = this.spawnPoint(player);
    const car = new Vehicle(this.scene, this.nextId++, 0xffffff, point, point.angle, kind);
    car.siren = true;
    car.parked = false;
    this.onVehicle?.(car, true);
    this.units.push({
      car,
      officers: [],
      deployed: false,
      stuck: 0,
      leaving: false,
      kind,
      aim: 0,
      rest: 2,
    });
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
    // The first arrives quickly; more stars bring faster and heavier units.
    const active = this.units.filter((unit) => !unit.leaving);
    this.spawnTimer -= dt;
    this.tankRest = Math.max(0, this.tankRest - dt);
    const next =
      active.length < MOST
        ? missing(level, [
            ...active.map((unit) => unit.kind),
            ...(this.tankRest > 0 ? ['panzer'] : []),
          ])
        : null;
    if (next && this.spawnTimer <= 0) {
      this.spawn(next, target);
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
        // Whoever was inside a tank climbs out after it.
        if (car.armor && !unit.deployed) this.deploy(unit, level, false);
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
        // A bike goes onto its stand once its rider is off.
        if (car.bike) car.parked = unit.deployed;
        car.previousPosition.copy(car.position);
        car.animate(dt);
        // Re-board and pursue if the player drove off.
        if (!unit.leaving && distance > 70 && playerVehicle) {
          for (const officer of unit.officers)
            if (officer.mode !== 'dead') this.agents.remove(officer);
          unit.officers = [];
          unit.deployed = false;
          car.parked = false;
        }
        continue;
      }
      if (car.armor && this.gunnery(unit, dt, target, playerVehicle)) continue;
      // Drive toward the player.
      car.previousPosition.copy(car.position);
      const { pace, pull } = PURSUIT[unit.kind];
      // Interceptors and bikes cut the corner: they make for where the player is going.
      const ahead = pace > 45 && playerVehicle && distance > 20 && distance < 140 ? 0.9 : 0;
      this.aim.x = target.x + (playerVehicle?.velocity.x ?? 0) * ahead;
      this.aim.z = target.z + (playerVehicle?.velocity.y ?? 0) * ahead;
      const point = this.waypoint(car, this.aim);
      const dx = point.x - car.position.x,
        dz = point.z - car.position.z;
      const desiredAngle = Math.atan2(-dx, -dz);
      car.angle += angleDelta(car.angle, desiredAngle) * Math.min(1, dt * 3.2);
      const turning = Math.abs(angleDelta(car.angle, desiredAngle));
      const playerSlow = !playerVehicle || Math.abs(playerVehicle.speed) < 4;
      let goal = Math.min(pace, 12 + distance * 0.25) * (turning > 0.6 ? 0.45 : 1);
      if (distance < 30)
        goal = Math.min(goal, playerSlow ? distance * 0.6 : Math.abs(playerVehicle!.speed) + 4);
      else if (playerVehicle)
        goal = Math.max(goal, Math.min(pace, Math.abs(playerVehicle.speed) + 6));
      if (turning > 0.6) goal = Math.min(goal, 16);
      car.speed = damp(car.speed, goal, pull, dt);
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
      // Pull up and deploy officers; a tank's crew stay inside.
      if (!car.armor && distance < (playerSlow ? 22 : 14) && car.speed < 9) {
        unit.deployed = true;
        this.deploy(unit, level, !!playerVehicle);
      }
    }
    void elapsed;
  }
  /** The tank takes aim at the player, or (false) loses them again. */
  onTankAim: ((unit: Vehicle, aiming: boolean) => void) | null = null;
  /** It fires: from where, and which way. */
  onTankFire: ((from: THREE.Vector3, way: THREE.Vector3) => void) | null = null;
  /** After one is destroyed the next takes a while (s). */
  private tankRest = 0;
  private readonly gun = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly mark = new THREE.Vector3();
  /**
   * The tank's gunner: lay the gun on the player, give them time to see it coming, fire
   * where they are heading, reload. True while the tank should stand still to do it.
   */
  private gunnery(unit: Unit, dt: number, target: THREE.Vector3, driving: Vehicle | null) {
    const { car } = unit;
    const armor = car.armor!;
    armor.pivot(this.gun);
    this.mark.copy(target);
    this.mark.y += 0.7;
    this.way.subVectors(this.mark, this.gun);
    const distance = this.way.length();
    const clear =
      !unit.leaving &&
      distance < TANK_SIGHT &&
      this.city.rayDistance(this.gun, this.way.divideScalar(distance), distance) >= distance - 1;
    if (!clear) {
      if (unit.aim > 0.3) this.onTankAim?.(car, false);
      unit.aim = 0;
      armor.aim(0, 0);
      return false;
    }
    unit.rest = Math.max(0, unit.rest - dt);
    // The last half second is on a fixed spot: whoever keeps moving is not there any more.
    if (unit.aim < TANK_AIM - 0.5) {
      const lead = driving ? (distance / SHELL_SPEED) * 0.8 : 0;
      this.mark.x += (driving?.velocity.x ?? 0) * lead;
      this.mark.z += (driving?.velocity.y ?? 0) * lead;
      this.way.subVectors(this.mark, this.gun);
      const flat = Math.hypot(this.way.x, this.way.z);
      const pitch = Math.atan2(this.way.y, flat);
      armor.aim(Math.atan2(-this.way.x, -this.way.z) - car.angle, pitch);
      // It cannot lift its gun to someone high overhead.
      if (pitch > GUN_HIGH || pitch < GUN_LOW - 0.05) unit.aim = 0;
    }
    if (unit.rest <= 0 && (unit.aim > 0 || armor.off < 0.12)) {
      if (!unit.aim) this.onTankAim?.(car, true);
      unit.aim += dt;
      if (unit.aim >= TANK_AIM && armor.fire()) {
        unit.aim = 0;
        unit.rest = 2.6;
        this.onTankFire?.(armor.muzzle(this.gun, this.way) && this.gun, this.way);
      }
    }
    if (distance > TANK_STAND) return false;
    car.speed = damp(car.speed, 0, 2, dt);
    car.previousPosition.copy(car.position);
    car.animate(dt);
    return true;
  }
  /** A blast reached a tank of theirs; true once that finishes it. */
  hurtTank(car: Vehicle, damage: number) {
    const unit = this.units.find((u) => u.car === car);
    if (!unit || !car.armor?.hurt(damage)) return false;
    this.units.splice(this.units.indexOf(unit), 1);
    this.tankRest = 60;
    return true;
  }
  /** Everyone out: down both sides, the ones in the back behind those in front. */
  private deploy(unit: Unit, level: number, driving: boolean) {
    const { car } = unit;
    unit.deployed = true;
    crewOf(unit.kind, level).forEach((kit, i) => {
      const side = i % 2 ? 1 : -1,
        back = Math.floor(i / 2) * 1.5;
      const reach = car.halfWidth + 0.9;
      const sin = Math.sin(car.angle),
        cos = Math.cos(car.angle);
      const officer = this.agents.spawn({
        role: 'police',
        x: car.position.x + cos * side * reach + sin * back,
        y: car.position.y,
        z: car.position.z - sin * side * reach + cos * back,
        angle: car.angle,
        name: 'OFFICER',
        tag: 'police',
        temporary: true,
        kit: OFFICER_KITS[kit],
      });
      officer.mode = level >= 2 || driving ? 'fight' : 'arrest';
      officer.accuracy = 0.42 + level * 0.06;
      unit.officers.push(officer);
    });
  }
  /** Vehicles still being driven, for the people at their wheels. */
  get driven() {
    return this.units.filter((u) => !u.deployed && !u.car.controlled).map((u) => u.car);
  }
  /** Knocked off: the rider goes flying and the bike goes down. */
  private unseat(unit: Unit, speed: number, dx: number, dz: number) {
    this.deploy(unit, this.wanted.level, true);
    unit.car.parked = true;
    const rider = unit.officers[0];
    if (rider) this.agents.hit(rider, impactDamage(speed), dx, dz, speed);
  }
  /** Ram the player's car out of the way, and keep cruisers apart from each other. */
  collide(vehicle: Vehicle | null) {
    for (const unit of this.units) {
      const car = unit.car;
      if (!vehicle || car === vehicle) continue;
      if (distance2D(car.position, vehicle.position) > car.length + vehicle.length) continue;
      const push = separation(vehicle.footprint(this.shapeA), car.footprint(this.shapeB));
      if (!push) continue;
      const impact = Math.hypot(
        vehicle.velocity.x + Math.sin(car.angle) * car.speed,
        vehicle.velocity.y + Math.cos(car.angle) * car.speed,
      );
      // A bike is no match for a car.
      const light = car.bike && !vehicle.bike;
      if (light && !unit.deployed && !unit.leaving && impact > 7)
        this.unseat(unit, impact, vehicle.velocity.x, vehicle.velocity.y);
      if (light) {
        car.position.x -= push.x;
        car.position.z -= push.z;
        car.speed *= 0.4;
        vehicle.speed *= 0.92;
        continue;
      }
      // Nothing moves a tank, and a tank moves anything.
      const mine = car.armor ? 1 : vehicle.armor ? 0 : 0.7;
      vehicle.position.x += push.x * mine;
      vehicle.position.z += push.z * mine;
      car.position.x -= push.x * (1 - mine);
      car.position.z -= push.z * (1 - mine);
      vehicle.speed *= vehicle.armor ? 0.97 : 0.6;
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
