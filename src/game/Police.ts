import { blank, separation } from '../core/Footprint.js';
import * as THREE from 'three';
import {
  crewOf,
  HEAT_STEP,
  missing,
  MOST_HEAT,
  OFFICER_KITS,
  PURSUIT,
  type PoliceDriver,
} from '../../shared/police.js';
import { GUN_HIGH, GUN_LOW, shove } from '../entities/Tank.js';
import { SHELL_SPEED } from './Combat.js';
import { impactDamage } from './Vitals.js';
import { Vehicle } from '../entities/Vehicle.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { Character } from '../entities/Character.js';
import type { City } from '../world/City.js';
import { RoadGraph } from '../world/RoadGraph.js';
import { SEA_LEVEL } from '../../shared/airport.js';
import { terrainHeight } from '../world/Terrain.js';
import { ROADS } from '../core/config.js';
import { angleDelta, clamp, damp, distance2D, forward } from '../core/math.js';
import type { Position2D } from '../core/types.js';

/** Seconds out of sight before the police no longer know where the player is. */
const TRACE = 2;
/** What those in pursuit know of the player: where they were last seen, not where they are. */
export interface Trace {
  /** Is where the player is still known? */
  readonly aware: boolean;
  /** Seconds since anyone last saw them. */
  readonly unseen: number;
  /** Where they were last seen, moved on the way they were going. */
  readonly known: THREE.Vector3;
}
/** How wide the search has grown, m. */
export const searchRadius = (unseen: number) => clamp(20 + (unseen - TRACE) * 4, 20, 85);
/** Where the searcher numbered `id` looks: round and round the place, further out each time. */
export function searchPoint(trace: Trace, id: number, out: Position2D, wide = 1) {
  const angle = id * 2.4 + trace.unseen * 0.22 * (id % 2 ? 1 : -1),
    radius = searchRadius(trace.unseen) * wide * (0.55 + 0.45 * ((id * 0.37) % 1));
  out.x = trace.known.x + Math.sin(angle) * radius;
  out.z = trace.known.z + Math.cos(angle) * radius;
  return out;
}

/** Wanted level: 0–5 stars, cleared by staying out of police sight long enough. */
export class Wanted implements Trace {
  level = 0;
  readonly known = new THREE.Vector3();
  private readonly heading = new THREE.Vector3();
  /** Has anyone noted where the player is yet? */
  private placed = false;
  /** Seconds the call that brought them still says where the player is. */
  private call = 0;
  /** Seconds until a witness next reports someone racing by. */
  private witness = 0;
  /** Seconds of a new glimpse of someone they had lost. */
  private glimpse = 0;
  get aware() {
    return !this.placed || this.unseen <= TRACE;
  }
  /** Seconds since any officer last saw the player. */
  unseen = 0;
  /** Seconds the player has been held still beside an officer. */
  arrest = 0;
  get searching() {
    return this.level > 0 && this.unseen > TRACE;
  }
  /** Time out of sight needed to lose the police at the current level. */
  get escapeTime() {
    return 8 + this.level * 4;
  }
  /** Raise to at least `stars`. Returns true if the level went up. */
  report(stars: number) {
    const next = Math.min(5, Math.max(this.level, stars));
    const raised = next > this.level;
    this.level = next;
    // Whatever they did, somebody called in where.
    if (raised) {
      this.unseen = 0;
      this.placed = false;
      this.call = 6 + this.level * 3;
    }
    return raised;
  }
  /**
   * An alarm that goes on ringing: they stay outside it, searching, at `stars` or more, but
   * learn nothing new about where in there the player is.
   */
  ringing(stars: number) {
    if (this.level < stars) this.report(stars);
    this.unseen = Math.min(this.unseen, TRACE + 1);
  }
  bump(stars = 1) {
    return this.report(Math.min(5, this.level + stars));
  }
  clear() {
    this.level = 0;
    this.unseen = 0;
    this.arrest = 0;
    this.glimpse = 0;
    this.call = 0;
    this.placed = false;
  }
  /** Returns 'lost' the moment the police give up. `at` and `moving` are the player's. */
  update(dt: number, seen: boolean, at?: THREE.Vector3, moving?: THREE.Vector2) {
    if (!this.level) return null;
    this.call = Math.max(0, this.call - dt);
    if (this.call > 0) seen = true;
    // Once lost, a flash of the player across a gap is not enough to be found again.
    this.glimpse = clamp(this.glimpse + (seen ? dt : -dt), 0, 1);
    if (seen && (this.unseen <= TRACE || this.glimpse > 0.5)) this.unseen = 0;
    else if (!seen) this.unseen += dt;
    if (at && (!this.placed || this.unseen <= TRACE)) {
      this.known.copy(at);
      this.heading.set(moving?.x ?? 0, 0, moving?.y ?? 0);
      this.placed = true;
    } else if (this.placed && this.unseen < TRACE + 3) {
      // They guess the player kept going, for a while.
      this.known.addScaledVector(this.heading, dt * 0.7);
    }
    // At four stars and up the city is watching: racing about gets phoned in. It brings
    // them closer, but only being seen starts the search over.
    this.witness = this.aware ? 7 : this.witness - dt;
    if (at && this.level >= 4 && this.witness <= 0) {
      this.witness = 9;
      if ((moving?.length() ?? 0) > 16) this.known.copy(at);
    }
    if (this.unseen > this.escapeTime) {
      this.clear();
      return 'lost' as const;
    }
    return null;
  }
}

interface Unit {
  car: Vehicle;
  /** Those who have got out of it. */
  officers: Agent[];
  deployed: boolean;
  /** Seconds it has been held up by something. */
  stuck: number;
  /** Seconds left backing out of it. */
  reversing: number;
  leaving: boolean;
  kind: PoliceDriver;
  /** Who is aboard, as places in OFFICER_KITS; null for a full crew. */
  crew: number[] | null;
  /** Seconds the officers have been on their way back to it. */
  recall: number;
  /** Seconds since the last of its officers died. */
  spent: number;
  /** The way there by road, when it was worked out, and where to. */
  path: Position2D[];
  pathAge: number;
  goal: Position2D;
  /** The patrol car of the city's traffic it was before it joined the chase. */
  patrol: Vehicle | null;
  /** A tank's gunner: seconds spent taking aim, and until they take the next one. */
  aim: number;
  rest: number;
}

/** How far a tank sees to shoot, where it stops to, and how long it takes aim (m, s). */
const TANK_SIGHT = 150,
  TANK_STAND = 60,
  TANK_AIM = 2.4;
/** Seconds at five stars before the first tank is on the road. */
const TANK_CALLED = 20;
const CITY_LIMIT = 600;
/** Seconds they press a car chase, and then fall back for (less with every step of heat). */
const PRESS = 32,
  REGROUP = 11;
/** The most vehicles after one player at once, before any reinforcements. */
const MOST = 5;
/** How far a patrol car notices a wanted player it can see, and one it need not see (m). */
const NOTICE = 95,
  BESIDE = 32;
const inCity = (p: Position2D) => Math.abs(p.x) < CITY_LIMIT && Math.abs(p.z) < CITY_LIMIT;

/**
 * Police response: units come from out of sight by road, deploy armed officers, and keep
 * coming for as long as the player is wanted, however many are lost. Patrol cars that come
 * across the player join in. More stars bring motorcycles, then interceptors, then the
 * tactical team, and holding out at five brings reinforcements (see shared/police.ts). Once
 * the player is no longer wanted everyone gets back in and drives off.
 */
export class Police {
  private readonly shapeA = blank();
  private readonly shapeB = blank();
  readonly units: Unit[] = [];
  /** Officers whose vehicle was taken or destroyed: still after the player, on foot. */
  private strays: Agent[] = [];
  private spawnTimer = 0;
  private blockTimer = 12;
  private noticeTimer = 0;
  private nextId = 900;
  private pressure = 0;
  /** Seconds into this wave of a car chase. */
  private wave = 0;
  private graph: RoadGraph | null = null;
  private readonly aim = { x: 0, z: 0 };
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  /** Called when a cruiser is created or removed, so the game can make it drivable. */
  onVehicle: ((vehicle: Vehicle, added: boolean) => void) | null = null;
  /** The city's own patrol cars, which join a chase they come across. */
  patrols: (() => readonly Vehicle[]) | null = null;
  /** One of them has joined (it is off its beat until it is let go again). */
  onPatrol: ((patrol: Vehicle, joined: boolean) => void) | null = null;
  /** A police car and the player's struck each other, this hard (m/s). */
  onRam: ((force: number) => void) | null = null;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
    private readonly agents: Agents,
    private readonly wanted: Wanted,
  ) {}
  get officers() {
    return [...this.units.flatMap((unit) => unit.officers), ...this.strays];
  }
  /** How far the response has escalated beyond five stars: 0 to MOST_HEAT. */
  get heat() {
    return Math.min(MOST_HEAT, Math.floor(this.pressure / HEAT_STEP));
  }
  /**
   * A chase comes in waves: they press for half a minute, then drop back to regroup, which
   * is the moment to slip away. The longer someone holds out at five stars, the shorter it is.
   */
  get regrouping() {
    return this.wave > PRESS;
  }
  /** Every road there is, for them to come by (and for the map's route line). */
  get roads() {
    return (this.graph ??= new RoadGraph(this.city.countryRoads));
  }
  /** Is there nothing between a pair of eyes `height` over `from` and the target? */
  private clear(from: THREE.Vector3, height: number, target: THREE.Vector3, range: number) {
    this.eye.set(from.x, from.y + height, from.z);
    this.look.set(target.x - this.eye.x, target.y + 1.2 - this.eye.y, target.z - this.eye.z);
    const distance = this.look.length();
    if (distance < 7) return true;
    if (distance > range) return false;
    this.look.divideScalar(distance);
    return this.city.rayDistance(this.eye, this.look, distance) >= distance - 0.5;
  }
  /** Is any officer or cruiser able to see the player right now? */
  sees(target: THREE.Vector3) {
    // Someone up in the air stands out against the sky.
    const range = (from: THREE.Vector3) => (target.y - from.y > 12 ? 150 : 75);
    for (const unit of this.units) {
      if (unit.leaving) continue;
      const { car } = unit;
      if (
        !car.controlled &&
        !this.lost(unit) &&
        this.clear(car.position, 1.4, target, range(car.position))
      )
        return true;
    }
    for (const officer of this.officers)
      if (
        officer.mode !== 'dead' &&
        !officer.despawn &&
        this.clear(officer.position, 1.5, target, range(officer.position))
      )
        return true;
    return false;
  }
  private spawnPoint(
    player: Position2D,
    real: Position2D,
  ): { x: number; z: number; angle: number } {
    const facing = (x: number, z: number) => Math.atan2(x - player.x, z - player.z);
    if (inCity(player)) {
      // A road intersection 150–260 m away.
      const candidates: Position2D[] = [];
      for (const x of ROADS)
        for (const z of ROADS) {
          const d = Math.hypot(x - player.x, z - player.z);
          // Never out of thin air beside someone in hiding.
          if (d > 150 && d < 260 && Math.hypot(x - real.x, z - real.z) > 110)
            candidates.push({ x, z });
        }
      if (candidates.length) {
        const p = candidates[Math.floor(Math.random() * candidates.length)];
        return { x: p.x + 5, z: p.z + 5, angle: facing(p.x, p.z) };
      }
    }
    // Any country road that passes at that distance, not always the same end of one.
    const points = this.city.countryRoads.flatMap((road) =>
      road.filter((p) => {
        const d = Math.hypot(p.x - player.x, p.z - player.z);
        return d > 150 && d < 250 && distance2D(p, real) > 110;
      }),
    );
    if (points.length) {
      const point = points[Math.floor(Math.random() * points.length)];
      return { x: point.x, z: point.z, angle: facing(point.x, point.z) };
    }
    // Out in the wilds: from any side that is dry land.
    let angle = Math.random() * Math.PI * 2;
    for (let i = 0; i < 8; i++, angle += 0.8) {
      const x = player.x + Math.sin(angle) * 180,
        z = player.z + Math.cos(angle) * 180;
      if (terrainHeight(x, z) > SEA_LEVEL) break;
    }
    return {
      x: player.x + Math.sin(angle) * 180,
      z: player.z + Math.cos(angle) * 180,
      angle,
    };
  }
  private spawn(kind: PoliceDriver, point: { x: number; z: number; angle: number }) {
    const car = new Vehicle(this.scene, this.nextId++, 0xffffff, point, point.angle, kind);
    car.siren = true;
    car.parked = false;
    this.onVehicle?.(car, true);
    const unit: Unit = {
      car,
      officers: [],
      deployed: false,
      stuck: 0,
      reversing: 0,
      leaving: false,
      kind,
      crew: null,
      recall: 0,
      spent: 0,
      path: [],
      pathAge: 0,
      goal: { x: 0, z: 0 },
      patrol: null,
      aim: 0,
      rest: 2,
    };
    this.units.push(unit);
    return unit;
  }
  private removeUnit(unit: Unit) {
    this.units.splice(this.units.indexOf(unit), 1);
    for (const officer of unit.officers) officer.despawn = true;
    if (unit.patrol) this.onPatrol?.(unit.patrol, false);
    if (!unit.car.controlled) {
      unit.car.mesh.removeFromParent();
      this.onVehicle?.(unit.car, false);
    }
  }
  /** On foot and alive. */
  private standing(unit: Unit) {
    return unit.officers.filter((o) => o.mode !== 'dead' && this.agents.list.includes(o));
  }
  /** Everyone who came in it is dead: another is needed in its place. */
  private lost(unit: Unit) {
    return unit.deployed && !unit.crew?.length && !this.standing(unit).length;
  }
  /** Is it open ground, with nothing standing in it and no water, from here to there? */
  private open(from: THREE.Vector3, to: Position2D) {
    this.eye.set(from.x, from.y + 1.1, from.z);
    this.look.set(to.x - from.x, 0, to.z - from.z);
    const distance = this.look.length();
    if (distance < 1) return true;
    if (this.city.rayDistance(this.eye, this.look.divideScalar(distance), distance) < distance - 3)
      return false;
    for (let d = 15; d < distance; d += 15)
      if (terrainHeight(from.x + this.look.x * d, from.z + this.look.z * d) < SEA_LEVEL - 0.4)
        return false;
    return true;
  }
  /** Where to drive next: by road until the player is close, then straight at them. */
  private waypoint(unit: Unit, to: Position2D) {
    const { car } = unit;
    const direct = distance2D(car.position, to);
    if (direct < 24 || (direct < 100 && this.open(car.position, to))) {
      unit.path.length = 0;
      return to;
    }
    if (!unit.path.length || unit.pathAge > 3 || distance2D(unit.goal, to) > 45) {
      unit.path = this.roads.route(car.position, to).slice(1);
      unit.pathAge = Math.random();
      unit.goal = { x: to.x, z: to.z };
      // Not back to where the road was joined, when the next stretch leads on from here.
      const [first, second] = unit.path;
      if (first && second) {
        const back =
          (first.x - car.position.x) * (second.x - first.x) +
          (first.z - car.position.z) * (second.z - first.z);
        if (back < 0 && distance2D(car.position, first) < 40) unit.path.shift();
      }
    }
    while (unit.path.length > 1 && distance2D(car.position, unit.path[0]) < 13) unit.path.shift();
    return unit.path[0] ?? to;
  }
  /** Turn and drive toward a point at up to `goal` m/s, round other units and out of corners. */
  private drive(unit: Unit, dt: number, point: Position2D, goal: number, pull: number) {
    const { car } = unit;
    car.previousPosition.copy(car.position);
    const desired = Math.atan2(car.position.x - point.x, car.position.z - point.z);
    let turn = angleDelta(car.angle, desired);
    // Not into the back of a colleague.
    const ahead = forward(car.angle);
    for (const other of this.units) {
      if (other === unit || other.car.controlled) continue;
      const dx = other.car.position.x - car.position.x,
        dz = other.car.position.z - car.position.z;
      const along = dx * ahead.x + dz * ahead.z,
        across = dx * -ahead.z + dz * ahead.x;
      if (along < 0 || along > 6 + car.speed * 0.5 || Math.abs(across) > 2.6) continue;
      turn += across > 0 ? 0.3 : -0.3;
      goal = Math.min(goal, Math.max(4, Math.abs(other.car.speed) + 1));
    }
    if (unit.reversing > 0) {
      unit.reversing -= dt;
      car.speed = damp(car.speed, -6.5, 3, dt);
      car.angle += clamp(turn * 2, -1.1, 1.1) * dt;
    } else {
      const sharp = Math.abs(turn);
      if (sharp > 0.5) goal = Math.min(goal, sharp > 1.2 ? 9 : 17);
      // A car turns by rolling: hardly at all when it has almost stopped.
      const grip = clamp(Math.abs(car.speed) / 6, 0.25, 1);
      car.angle += clamp(turn * 4.5, -2.7, 2.7) * grip * dt;
      car.speed = damp(car.speed, goal, pull, dt);
    }
    car.steering = damp(car.steering, clamp(turn, -1, 1), 8, dt);
    const way = forward(car.angle);
    car.position.x += way.x * car.speed * dt;
    car.position.z += way.z * car.speed * dt;
    const shape = car.footprint(this.shapeA);
    const blocked = this.city.resolveFootprint(shape, car.speed, car.angle);
    car.position.x = shape.x;
    car.position.z = shape.z;
    if (blocked) {
      // What is left of its speed is what it really covered.
      const got =
        ((car.position.x - car.previousPosition.x) * way.x +
          (car.position.z - car.previousPosition.z) * way.z) /
        Math.max(dt, 1e-4);
      car.speed = car.speed > 0 ? clamp(got, 0, car.speed) : clamp(got, car.speed, 0);
    }
    if (unit.reversing <= 0 && goal > 3 && car.speed < 1.6 && blocked) unit.stuck += dt;
    else unit.stuck = Math.max(0, unit.stuck - dt * 0.3);
    if (unit.stuck > 0.7 && unit.reversing <= 0) {
      unit.reversing = 1.1;
      unit.stuck += 0.6;
      unit.path.length = 0;
    }
    unit.pathAge += dt;
    const floor = car.position.y;
    car.alignToGround(
      (x, z) => this.city.bareGround(x, z, floor + 0.5),
      (x, z) => this.city.paving.top(x, z),
    );
    car.animate(dt);
  }
  private readonly slot = { x: 0, z: 0 };
  /**
   * Where a unit wants to be around a car on the move: one at its rear corner to turn it
   * round, the next two alongside its nose to box it in, the rest close behind.
   */
  private station(place: number, driving: Vehicle) {
    const way = forward(driving.angle),
      { x, z } = driving.position;
    const side = place % 2 ? 1 : -1;
    const [along, across] =
      place === 0
        ? [-driving.length * 0.42, 0.9]
        : place < 3
          ? [driving.length * 0.75 + 1.5, side * 2.3]
          : [-10 - place * 3, side * 1.8];
    this.slot.x = x + way.x * along - way.z * across + driving.velocity.x * 0.45;
    this.slot.z = z + way.z * along + way.x * across + driving.velocity.y * 0.45;
    return this.slot;
  }
  update(dt: number, character: Character, playerVehicle: Vehicle | null, elapsed: number) {
    const real = playerVehicle?.position ?? character.position;
    const level = this.wanted.level;
    // Out of sight, all they have to go by is where the player was last seen.
    const aware = !level || this.wanted.aware;
    const target = aware ? real : this.wanted.known;
    this.pressure =
      level >= 5 ? this.pressure + dt : level ? Math.max(0, this.pressure - dt * 0.5) : 0;
    const { heat } = this;
    if (!level) this.wave = 0;
    else if (playerVehicle && Math.abs(playerVehicle.speed) > 10) {
      this.wave += dt;
      if (this.wave > PRESS + REGROUP - heat * 1.5) this.wave = 0;
    }
    const airborne = !!playerVehicle?.air && !playerVehicle.air.grounded;
    this.spawnTimer -= dt;
    this.tankRest = Math.max(0, this.tankRest - dt);
    if (level) {
      this.recruit(dt, real);
      if (!airborne && aware) this.roadblock(dt, playerVehicle, level, heat);
    }
    // The first arrives quickly; more stars bring faster and heavier units, and whoever is
    // lost is replaced for as long as it lasts.
    const active = this.units.filter((unit) => !unit.leaving && !this.lost(unit));
    const next =
      active.length < MOST + Math.min(2, heat) && !(airborne && active.length >= 2)
        ? missing(
            level,
            [
              ...active.map((unit) => unit.kind),
              ...(this.tankRest > 0 || this.pressure < TANK_CALLED ? ['panzer'] : []),
            ],
            heat,
          )
        : null;
    if (next && this.spawnTimer <= 0 && !this.regrouping && (aware || active.length < 3)) {
      this.spawn(next, this.spawnPoint(target, real));
      this.spawnTimer = active.length ? Math.max(3, 10 - level - heat) : 1;
    }
    this.strays = this.strays.filter((o) => this.agents.list.includes(o));
    for (const officer of this.strays)
      if (aware) this.order(officer, level, playerVehicle);
      else this.comb(officer);
    if (!level) for (const officer of this.strays) this.walkOff(officer, target);
    const chasing = this.units.filter((u) => !u.deployed && !u.leaving && !u.car.armor);
    for (const unit of [...this.units]) {
      const car = unit.car;
      const distance = distance2D(car.position, target),
        away = distance2D(car.position, real);
      if (car.controlled) {
        // The player took the cruiser; it is theirs now. Whoever was inside a tank climbs
        // out after it, and its officers go on without it.
        if (car.armor && !unit.deployed) this.deploy(unit, level, false);
        car.siren = false;
        this.strays.push(...this.standing(unit));
        if (unit.patrol) this.onPatrol?.(unit.patrol, false);
        this.units.splice(this.units.indexOf(unit), 1);
        continue;
      }
      if (!level && !unit.leaving) this.standDown(unit);
      else if (level && unit.leaving) this.resume(unit);
      if (unit.leaving) {
        this.depart(unit, dt, real, away);
        continue;
      }
      if (this.lost(unit)) {
        unit.spent += dt;
        car.siren = false;
        this.stand(unit, dt);
        const litter = this.units.filter((u) => u.spent > 0).length > 4;
        if (away > (unit.spent > 60 || litter ? 45 : 120)) this.removeUnit(unit);
        continue;
      }
      if (unit.deployed) {
        this.stand(unit, dt);
        this.command(unit, dt, level, playerVehicle, distance, aware);
        continue;
      }
      if (car.armor && this.gunnery(unit, dt, real, playerVehicle)) continue;
      if (aware)
        this.pursue(unit, dt, target, playerVehicle, distance, chasing.indexOf(unit), heat);
      else this.search(unit, dt);
      // Hopelessly stuck units out of view are recycled, as are any left far behind.
      if ((unit.stuck > 5 && away > 60) || (distance > 700 && away > 150)) {
        this.removeUnit(unit);
        continue;
      }
      // Pull up and deploy officers; a tank's crew stay inside.
      const playerSlow = aware && (!playerVehicle || Math.abs(playerVehicle.speed) < 4);
      if (!car.armor && !airborne && playerSlow && distance < 22 && Math.abs(car.speed) < 9)
        this.deploy(unit, level, !!playerVehicle);
    }
    void elapsed;
  }
  /** Nobody can see the player: drive round where they were, slowly enough to look. */
  private search(unit: Unit, dt: number) {
    const { car } = unit;
    searchPoint(this.wanted, car.id, this.aim);
    const point = this.waypoint(unit, this.aim);
    const far = distance2D(car.position, this.aim);
    const pace = Math.min(PURSUIT[unit.kind].pace, clamp(far * 0.35, 6, 30));
    this.drive(unit, dt, point, pace, PURSUIT[unit.kind].pull);
  }
  /** An officer without a car looks round there on foot. */
  private comb(officer: Agent) {
    if (officer.mode === 'dead') return;
    searchPoint(this.wanted, officer.id, this.aim, 0.4);
    this.agents.send(officer, this.aim.x, this.aim.z, 3.6);
  }
  /** After the player at the wheel. */
  private pursue(
    unit: Unit,
    dt: number,
    target: THREE.Vector3,
    driving: Vehicle | null,
    distance: number,
    place: number,
    heat: number,
  ) {
    const { car } = unit;
    const { pull } = PURSUIT[unit.kind];
    const going = Math.abs(driving?.speed ?? 0);
    const moving = !!driving && going > 6;
    // Nobody is chased by cars far faster than their own: a little, more as it heats up.
    const fair = driving ? driving.specs.speed * 0.88 + this.wanted.level * 0.6 + heat : Infinity;
    const pace =
      Math.min(PURSUIT[unit.kind].pace + (car.armor ? 0 : heat), Math.max(28, fair)) *
      (moving && !car.armor && this.regrouping ? 0.5 : 1);
    this.aim.x = target.x;
    this.aim.z = target.z;
    if (moving && !car.armor && distance < 34) {
      // Close quarters: each has a place to be around the car.
      const slot = this.station(place, driving);
      const gap = distance2D(car.position, slot);
      this.drive(unit, dt, slot, Math.min(pace, going + clamp(gap * 0.6, 1, 6)), pull * 1.5);
      return;
    }
    if (moving) {
      // They make for where the player is going, not where they are.
      const lead = clamp(distance / Math.max(20, pace), 0.3, pace > 45 ? 2.2 : 1.4);
      this.aim.x += driving.velocity.x * lead;
      this.aim.z += driving.velocity.y * lead;
    }
    const point = this.waypoint(unit, this.aim);
    const bend = distance2D(car.position, point);
    let goal = Math.min(pace, 14 + distance * 0.3);
    if (moving) goal = Math.max(goal, Math.min(pace, going + 6));
    // Slow for the corner the road takes next, and to stop beside someone standing still.
    if (unit.path.length > 1) goal = Math.min(goal, 13 + bend * 0.55);
    if (!moving && distance < 45) goal = Math.min(goal, Math.max(3, (distance - 8) * 0.65));
    this.drive(unit, dt, point, goal, pull);
  }
  /** Standing where its officers got out. */
  private stand(unit: Unit, dt: number) {
    const { car } = unit;
    car.speed = damp(car.speed, 0, 3, dt);
    // A bike goes onto its stand once its rider is off.
    if (car.bike) car.parked = true;
    car.previousPosition.copy(car.position);
    car.animate(dt);
  }
  private order(officer: Agent, level: number, driving: Vehicle | null) {
    if (officer.mode === 'dead' || !level) return;
    officer.despawn = false;
    if (level >= 2 || driving) officer.mode = 'fight';
    else if (officer.mode !== 'fight') officer.mode = 'arrest';
  }
  /** Officers on foot: hunt, arrest, or run back to the car when the player drives off. */
  private command(
    unit: Unit,
    dt: number,
    level: number,
    driving: Vehicle | null,
    distance: number,
    aware: boolean,
  ) {
    const away =
      !aware || distance > 95 || (distance > 48 && !!driving && Math.abs(driving.speed) > 5);
    if (!away && !(unit.recall > 0 && distance > 34 && !!driving)) {
      unit.recall = 0;
      // Those already back inside get out again.
      if (unit.crew?.length) this.deploy(unit, level, !!driving);
      for (const officer of unit.officers) this.order(officer, level, driving);
      return;
    }
    unit.recall += dt;
    this.reboard(unit, 5.8, unit.recall > 7);
    if (!this.standing(unit).length) {
      unit.deployed = false;
      unit.car.parked = false;
      unit.recall = 0;
      unit.path.length = 0;
    }
  }
  /** Everyone back to the vehicle and in; `now` for whoever is still on the way. */
  private reboard(unit: Unit, pace: number, now: boolean) {
    const { car } = unit;
    for (const [i, officer] of [...unit.officers].entries()) {
      if (officer.mode === 'dead' || officer.tumble) continue;
      const side = i % 2 ? 1 : -1;
      const x = car.position.x + Math.cos(car.angle) * side * (car.halfWidth + 0.5),
        z = car.position.z - Math.sin(car.angle) * side * (car.halfWidth + 0.5);
      if (!now && Math.hypot(officer.position.x - x, officer.position.z - z) > 1.7) {
        this.agents.send(officer, x, z, pace);
        continue;
      }
      (unit.crew ??= []).push(Math.max(0, OFFICER_KITS.indexOf(officer.kit!)));
      unit.officers.splice(unit.officers.indexOf(officer), 1);
      this.agents.remove(officer);
    }
  }
  /** It is over: weapons down, lights off, and back to the car. */
  private standDown(unit: Unit) {
    unit.leaving = true;
    unit.recall = 0;
    unit.path.length = 0;
    unit.car.siren = false;
    if (unit.aim > 0) this.onTankAim?.(unit.car, false);
    unit.aim = 0;
    unit.car.armor?.aim(0, 0);
    for (const officer of unit.officers) this.agents.calm(officer);
  }
  /** Wanted again before they had gone: straight back into it. */
  private resume(unit: Unit) {
    unit.leaving = false;
    unit.recall = 0;
    unit.car.siren = true;
    unit.path.length = 0;
    for (const officer of unit.officers) officer.despawn = false;
    if (!this.standing(unit).length && unit.crew?.length) {
      unit.deployed = false;
      unit.car.parked = false;
    }
  }
  /** Walking back, getting in and driving away. */
  private depart(unit: Unit, dt: number, player: THREE.Vector3, distance: number) {
    const { car } = unit;
    unit.recall += dt;
    if (this.standing(unit).length) {
      this.stand(unit, dt);
      this.reboard(unit, 2.1, unit.recall > 25 && distance > 40);
      return;
    }
    if (distance > 140) {
      this.removeUnit(unit);
      return;
    }
    if (unit.deployed && !unit.crew?.length) {
      this.stand(unit, dt);
      if (distance > 90) this.removeUnit(unit);
      return;
    }
    unit.deployed = false;
    car.parked = false;
    if (!unit.path.length) {
      // Off down the road, away from the player.
      const away = Math.atan2(car.position.x - player.x, car.position.z - player.z);
      const to = {
        x: car.position.x + Math.sin(away) * 320,
        z: car.position.z + Math.cos(away) * 320,
      };
      const snap = this.roads.snap(to);
      unit.path = this.roads.route(car.position, { x: snap.x, z: snap.z }).slice(1);
    }
    while (unit.path.length > 1 && distance2D(car.position, unit.path[0]) < 13) unit.path.shift();
    this.drive(unit, dt, unit.path[0], 12, 1.2);
  }
  /** An officer with no car to go back to walks away. */
  private walkOff(officer: Agent, player: THREE.Vector3) {
    if (officer.mode === 'dead' || officer.despawn) return;
    officer.despawn = true;
    const dx = officer.position.x - player.x,
      dz = officer.position.z - player.z,
      d = Math.hypot(dx, dz) || 1;
    this.agents.send(
      officer,
      officer.position.x + (dx / d) * 150,
      officer.position.z + (dz / d) * 150,
      2,
    );
  }
  /** Patrol cars that see a wanted player, or are right beside them, join the chase. */
  private recruit(dt: number, target: THREE.Vector3) {
    this.noticeTimer -= dt;
    if (this.noticeTimer > 0 || !this.patrols) return;
    this.noticeTimer = 0.4;
    for (const patrol of this.patrols()) {
      if (this.units.filter((u) => !u.leaving && !this.lost(u)).length > MOST + 2) return;
      const distance = distance2D(patrol.position, target);
      if (
        distance > NOTICE ||
        (distance > BESIDE && !this.clear(patrol.position, 1.4, target, NOTICE))
      )
        continue;
      const unit = this.spawn('police', {
        x: patrol.position.x,
        z: patrol.position.z,
        angle: patrol.angle,
      });
      unit.car.position.y = patrol.position.y;
      unit.car.speed = patrol.speed;
      unit.patrol = patrol;
      this.onPatrol?.(patrol, true);
    }
  }
  /** From four stars, someone driving fast finds the road ahead blocked. */
  private roadblock(dt: number, driving: Vehicle | null, level: number, heat: number) {
    this.blockTimer -= dt;
    if (level < 4 || this.blockTimer > 0 || !driving || Math.abs(driving.speed) < 17) return;
    this.blockTimer = 2;
    const pace = driving.velocity.length() || 1;
    const x = driving.position.x + (driving.velocity.x / pace) * 230,
      z = driving.position.z + (driving.velocity.y / pace) * 230;
    const at = this.roads.snap({ x, z });
    if (Math.hypot(at.x - x, at.z - z) > 35) return;
    const edge = this.roads.edges[at.edge],
      a = this.roads.nodes[edge.a],
      b = this.roads.nodes[edge.b];
    const along = Math.atan2(a.x - b.x, a.z - b.z);
    this.blockTimer = 34 - heat * 4;
    const kinds: PoliceDriver[] = heat >= 1 ? ['swat', 'police'] : ['police', 'police'];
    kinds.forEach((kind, i) => {
      // Across the road nose to nose, with a gap at the edge for whoever finds it.
      const off = i ? 3.4 : -3.4;
      const unit = this.spawn(kind, {
        x: at.x + Math.cos(along) * off,
        z: at.z - Math.sin(along) * off,
        angle: along + (i ? 1 : -1) * 1.3,
      });
      unit.car.alignToGround(
        (px, pz) => this.city.bareGround(px, pz, 400),
        (px, pz) => this.city.paving.top(px, pz),
      );
      this.deploy(unit, level, true);
    });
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
    unit.recall = 0;
    const crew = unit.crew ?? crewOf(unit.kind, level);
    unit.crew = [];
    crew.forEach((kit, i) => {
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
      officer.accuracy = Math.min(0.85, 0.42 + level * 0.06 + this.heat * 0.03);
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
  /** Bodywork against bodywork: police cars shove the player's, and are shoved. */
  collide(vehicle: Vehicle | null) {
    for (const unit of this.units) {
      const car = unit.car;
      if (!vehicle || car === vehicle) continue;
      if (Math.abs(car.position.y - vehicle.position.y) > 2.5) continue;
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
      if (impact > 2.5) this.onRam?.(impact);
      if (vehicle.armor && !car.armor) {
        shove(vehicle, car, push);
        continue;
      }
      // Nothing moves a tank, and a tank moves anything.
      const mine = car.armor ? 1 : vehicle.armor ? 0 : unit.deployed ? 0.6 : 0.5;
      vehicle.position.x += push.x * mine;
      vehicle.position.z += push.z * mine;
      car.position.x -= push.x * (1 - mine);
      car.position.z -= push.z * (1 - mine);
      if (vehicle.armor) {
        vehicle.speed *= 0.97;
        car.speed *= 0.4;
        continue;
      }
      // A blow behind the middle turns the car round; one ahead of it holds it back.
      const way = forward(vehicle.angle);
      const along =
        (car.position.x - vehicle.position.x) * way.x +
        (car.position.z - vehicle.position.z) * way.z;
      const across = push.x * -way.z + push.z * way.x;
      if (Math.abs(vehicle.speed) > 5 && along < 0)
        vehicle.angle += Math.sign(across) * Math.min(0.05, impact * 0.006);
      vehicle.speed *= 1 - Math.min(0.35, impact * (along > 0 ? 0.03 : 0.008));
      car.speed *= 1 - Math.min(0.5, impact * 0.03);
    }
  }
  /** Stand everyone down at once (death, arrest, or a new game). */
  reset() {
    for (const officer of this.officers) this.agents.remove(officer);
    this.strays = [];
    for (const unit of [...this.units]) {
      unit.officers = [];
      this.removeUnit(unit);
    }
    this.units.length = 0;
    this.pressure = 0;
    this.wave = 0;
    this.blockTimer = 12;
  }
}
