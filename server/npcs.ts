// The traffic and the creatures every player in a world sees: the server moves them about
// ten times a second and sends each player the ones near them. The rules are the client's
// offline ones (shared/npcs.ts holds the routes, dens and village walls both sides use).
import { wayThrough } from '../shared/paths.ts';
import {
  CHIEF,
  CREATURE_ATTACKING,
  CREATURE_CHIEF,
  CREATURE_DENS,
  CREATURE_HUNTING,
  CREATURE_STATS,
  STREETS,
  VILLAGE_WALLS,
  trafficPlan,
  type CreatureKind,
  type Point,
  type TrafficLane,
} from '../shared/npcs.ts';

const damp = (a: number, b: number, rate: number, dt: number) =>
  a + (b - a) * (1 - Math.exp(-rate * dt));
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const round = (n: number, places = 1) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

/** A player, as the simulations see them. */
export interface Walker extends Point {
  id: string;
  dead: boolean;
  /** Up a tree, out of a creature's reach: it can only wait below. */
  aloft?: boolean;
}

// ----- traffic --------------------------------------------------------------------------

interface TrafficCar extends TrafficLane {
  speed: number;
  /** Someone took it: it is a shared car now, until that car goes away. */
  taken: boolean;
}

export class TrafficSim {
  readonly cars: TrafficCar[] = trafficPlan().map((lane) => ({
    ...lane,
    speed: 0,
    taken: false,
  }));
  get(id: number) {
    return this.cars.find((car) => car.id === id) ?? null;
  }
  /**
   * Drive every car one step: follow its loop, brake for what is ahead (other traffic,
   * shared cars, people) and take turns at the lights.
   */
  step(dt: number, clock: number, people: Point[], cars: Point[]) {
    // Ten seconds each: north-south traffic goes first, then east-west.
    const verticalGreen = Math.floor(clock / 10) % 2 === 0;
    for (const car of this.cars) {
      if (car.taken) continue;
      const target = car.route[car.target];
      const dx = target.x - car.x,
        dz = target.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3) {
        car.target = (car.target + 1) % car.route.length;
        continue;
      }
      car.angle += angleDelta(car.angle, Math.atan2(-dx, -dz)) * Math.min(1, dt * 4);
      let goal = dist < 15 ? car.cruise * 0.55 : car.cruise;
      const dirX = dx / dist,
        dirZ = dz / dist;
      const brakeFor = (other: Point) => {
        const ox = other.x - car.x,
          oz = other.z - car.z;
        const ahead = ox * dirX + oz * dirZ,
          lateral = Math.abs(ox * dirZ - oz * dirX);
        if (ahead > 0 && ahead < 12 && lateral < 2.7)
          goal = Math.min(goal, Math.max(0, (ahead - 5) * 1.4));
      };
      for (const other of this.cars) if (other !== car && !other.taken) brakeFor(other);
      for (const other of cars) brakeFor(other);
      for (const person of people) {
        const px = person.x - car.x,
          pz = person.z - car.z;
        if (
          px * dirX + pz * dirZ > 0 &&
          Math.hypot(px, pz) < 14 &&
          Math.abs(px * dirZ - pz * dirX) < 3.5
        )
          goal = 0;
      }
      // The two directions take turns at each intersection.
      const vertical = Math.abs(dirZ) > 0.8;
      const crossing = STREETS.some((road) => {
        const delta = vertical ? (road - car.z) * dirZ : (road - car.x) * dirX;
        return delta > 12 && delta < 22;
      });
      if (crossing && verticalGreen !== vertical) goal = 0;
      car.speed = damp(car.speed, goal, 2.2, dt);
      const move = Math.min(dist, car.speed * dt);
      car.x += dirX * move;
      car.z += dirZ * move;
    }
  }
  /** A player got into this car: it leaves the traffic. */
  take(id: number) {
    const car = this.get(id);
    if (car) car.taken = true;
    return car;
  }
  /** Its shared car is gone: a fresh one joins the loop where nobody is looking. */
  release(id: number, people: Point[]) {
    const car = this.get(id);
    if (!car?.taken) return;
    let best = 0,
      bestDistance = -1;
    car.route.forEach((corner, i) => {
      const nearest = Math.min(
        Infinity,
        ...people.map((p) => Math.hypot(p.x - corner.x, p.z - corner.z)),
      );
      if (nearest > bestDistance) {
        bestDistance = nearest;
        best = i;
      }
    });
    const from = car.route[best],
      to = car.route[(best + 1) % car.route.length];
    Object.assign(car, {
      x: from.x,
      z: from.z,
      angle: Math.atan2(-(to.x - from.x), -(to.z - from.z)),
      target: (best + 1) % car.route.length,
      speed: 0,
      taken: false,
    });
  }
  /** Flat numbers for the cars within range of a point (see TRAFFIC_FIELDS). */
  snapshot(near: Point, range: number) {
    const out: number[] = [];
    for (const car of this.cars) {
      if (car.taken || Math.hypot(car.x - near.x, car.z - near.z) > range) continue;
      out.push(
        car.id,
        round(car.x),
        round(car.z),
        round(car.angle, 2),
        round(car.speed),
        car.target,
      );
    }
    return out;
  }
}

// ----- creatures ------------------------------------------------------------------------

export interface Siege extends Point {
  radius: number;
  /** Between waves: nothing comes, and what is left draws back. */
  calm?: boolean;
  /** Which wave this is: a new one brings everything in from the edge at once. */
  wave?: number;
  /** The last wave, led by a chief until it falls. */
  chief?: boolean;
}
interface Creature extends Point {
  i: number;
  kind: CreatureKind;
  home: Point;
  angle: number;
  speed: number;
  health: number;
  cooldown: number;
  windup: number;
  respawn: number;
  phase: number;
  /** Hit, or back from a siege rush: hunts beyond its usual sight. */
  alerted: boolean;
  rush: boolean;
  /** The player it is after. */
  target: string | null;
  /** Leads the last wave of a siege. */
  chief: boolean;
}
export interface Bite {
  player: string;
  creature: number;
  damage: number;
}
export interface Kill {
  creature: number;
  by: string;
  xp: number;
  chief: boolean;
}

/** Push a circle out of the village walls. */
function clearOfWalls(p: Point, radius: number) {
  for (const [minX, maxX, minZ, maxZ] of VILLAGE_WALLS) {
    if (p.x < minX - radius || p.x > maxX + radius || p.z < minZ - radius || p.z > maxZ + radius)
      continue;
    const nx = Math.max(minX, Math.min(maxX, p.x)),
      nz = Math.max(minZ, Math.min(maxZ, p.z));
    const dx = p.x - nx,
      dz = p.z - nz,
      d = Math.hypot(dx, dz);
    if (d > 0.0001) {
      if (d >= radius) continue;
      p.x = nx + (dx / d) * radius;
      p.z = nz + (dz / d) * radius;
      continue;
    }
    // Inside: out through the nearest side.
    const exits = [
      [p.x - minX + radius, -1, 0],
      [maxX - p.x + radius, 1, 0],
      [p.z - minZ + radius, 0, -1],
      [maxZ - p.z + radius, 0, 1],
    ].sort((a, b) => a[0] - b[0]);
    p.x += exits[0][0] * exits[0][1];
    p.z += exits[0][0] * exits[0][2];
  }
}
/** No wall between two points (a creature only strikes what it can reach). */
function lineOfSight(a: Point, b: Point) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  for (const [minX, maxX, minZ, maxZ] of VILLAGE_WALLS) {
    let t0 = 0,
      t1 = 1;
    let blocked = true;
    for (const [p, d, lo, hi] of [
      [a.x, dx, minX, maxX],
      [a.z, dz, minZ, maxZ],
    ]) {
      if (Math.abs(d) < 1e-9) {
        if (p < lo || p > hi) blocked = false;
        continue;
      }
      let near = (lo - p) / d,
        far = (hi - p) / d;
      if (near > far) [near, far] = [far, near];
      t0 = Math.max(t0, near);
      t1 = Math.min(t1, far);
      if (t0 > t1) blocked = false;
    }
    if (blocked) return false;
  }
  return true;
}

export class CreatureSim {
  readonly creatures: Creature[] = CREATURE_DENS.map((den, i) => ({
    i,
    kind: den.kind,
    home: { x: den.x, z: den.z },
    x: den.x,
    z: den.z,
    angle: 0,
    speed: 0,
    health: CREATURE_STATS[den.kind].health,
    cooldown: 0,
    windup: 0,
    respawn: 0,
    phase: (i * 2.399) % (Math.PI * 2),
    alerted: false,
    rush: false,
    target: null,
    chief: false,
  }));
  /** The wave of a siege last sent in. */
  private wave = 0;
  private besieged(creature: Creature, siege: Siege | null) {
    return (
      !!siege &&
      Math.hypot(creature.home.x - siege.x, creature.home.z - siege.z) < siege.radius + 40
    );
  }
  /** Come back over the edge of the besieged village. */
  private toRim(creature: Creature, siege: Siege) {
    const angle = Math.random() * Math.PI * 2;
    const radius = siege.radius * (0.42 + Math.random() * 0.2);
    creature.x = siege.x + Math.cos(angle) * radius;
    creature.z = siege.z + Math.sin(angle) * radius;
    clearOfWalls(creature, 1);
  }
  /** A new wave: everything comes in over the edge together, a chief with the last. */
  private muster(siege: Siege | null) {
    const wave = siege?.wave ?? 0;
    if (siege?.calm || wave === this.wave) return;
    this.wave = wave;
    const band = this.creatures.filter((c) => this.besieged(c, siege));
    if (!siege) {
      // Over: a chief nobody brought down is an ordinary one again.
      for (const c of this.creatures)
        if (c.chief) Object.assign(c, { chief: false, health: CREATURE_STATS[c.kind].health });
      return;
    }
    const leader = siege.chief ? band.find((c) => c.kind === 'Puglin') : null;
    for (const creature of band) {
      const chief = creature === leader;
      this.toRim(creature, siege);
      Object.assign(creature, {
        health: chief ? CHIEF.health : CREATURE_STATS[creature.kind].health,
        respawn: 0,
        cooldown: 1,
        windup: 0,
        alerted: true,
        target: null,
        chief,
      });
    }
  }
  /** One step for every creature; returns the bites that landed. */
  step(dt: number, clock: number, players: Walker[], siege: Siege | null): Bite[] {
    const bites: Bite[] = [];
    this.muster(siege);
    for (const creature of this.creatures) {
      const stats = CREATURE_STATS[creature.kind];
      const distanceTo = (p: Point) => Math.hypot(p.x - creature.x, p.z - creature.z);
      const nearest = Math.min(Infinity, ...players.map(distanceTo));
      const rushing = this.besieged(creature, siege) && !siege?.calm;
      if (creature.health <= 0) {
        creature.respawn = Math.max(0, creature.respawn - dt);
        // Between waves the dead stay down, however far off everyone is.
        const waiting = siege?.calm && this.besieged(creature, siege);
        if (!creature.respawn && !waiting && (nearest > 110 || rushing)) {
          creature.health = stats.health;
          creature.x = creature.home.x;
          creature.z = creature.home.z;
          if (rushing && siege) this.toRim(creature, siege);
          creature.alerted = rushing;
          creature.cooldown = 2;
          creature.rush = false;
          creature.target = null;
        }
        continue;
      }
      // Nobody near: it waits where it is, or at its den if a siege or a chase took it far off.
      if (nearest > 180) {
        if (!rushing && distanceTo(creature.home) > 20) {
          creature.x = creature.home.x;
          creature.z = creature.home.z;
        }
        creature.speed = 0;
        continue;
      }
      const reach = creature.chief ? CHIEF.reach : 0;
      creature.cooldown = Math.max(0, creature.cooldown - dt);
      const nearHome = (p: Point) =>
        rushing && siege
          ? Math.hypot(p.x - siege.x, p.z - siege.z) < siege.radius + 40
          : Math.hypot(p.x - creature.home.x, p.z - creature.home.z) < 110;
      const prey = players.filter((p) => !p.dead && nearHome(p));
      if (!prey.length || (siege?.calm && this.besieged(creature, siege))) creature.alerted = false;
      const resting = !!siege?.calm && this.besieged(creature, siege);
      const huntable = (p: Walker) =>
        !resting && (distanceTo(p) < 32 || creature.alerted || rushing);
      let target = prey.find((p) => p.id === creature.target && huntable(p)) ?? null;
      if (!target)
        target = prey.filter(huntable).sort((a, b) => distanceTo(a) - distanceTo(b))[0] ?? null;
      creature.target = target?.id ?? null;
      if (creature.windup > 0) {
        creature.windup = Math.max(0, creature.windup - dt);
        if (
          !creature.windup &&
          target &&
          !target.aloft &&
          distanceTo(target) < 2.7 + reach &&
          lineOfSight(creature, target)
        )
          bites.push({
            player: target.id,
            creature: creature.i,
            damage: creature.chief ? CHIEF.damage : stats.damage,
          });
      } else if (
        target &&
        distanceTo(target) < 2.3 + reach &&
        creature.cooldown === 0 &&
        lineOfSight(creature, target)
      ) {
        creature.windup = 0.5;
        creature.cooldown = 1.6;
      }
      creature.speed = 0;
      if (creature.windup > 0) continue;
      const goal = target ?? {
        x: creature.home.x + Math.sin(clock * 0.17 + creature.phase) * 7,
        z: creature.home.z + Math.cos(clock * 0.13 + creature.phase) * 7,
      };
      if (distanceTo(goal) <= (target ? 1.8 + reach : 1)) continue;
      // Round the houses, not into them.
      const way = wayThrough(creature, goal);
      const dx = way.x - creature.x,
        dz = way.z - creature.z,
        d = Math.hypot(dx, dz);
      if (d < 0.01) continue;
      creature.speed = target ? (creature.chief ? CHIEF.speed : stats.speed) : 0.8;
      const move = Math.min(d, creature.speed * dt);
      creature.x += (dx / d) * move;
      creature.z += (dz / d) * move;
      creature.angle = Math.atan2(-dx, -dz);
      clearOfWalls(creature, 0.55);
    }
    return bites;
  }
  /** A player hurt a creature; returns the kill if this blow finished it. */
  hit(index: number, damage: number, by: string, siege: Siege | null): Kill | null {
    const creature = this.creatures[index];
    if (!creature || creature.health <= 0) return null;
    creature.health = Math.max(0, creature.health - damage);
    creature.alerted = true;
    creature.target = by;
    if (creature.health > 0) return null;
    creature.rush = this.besieged(creature, siege);
    creature.respawn = creature.rush ? 7 : 45;
    creature.windup = 0;
    creature.speed = 0;
    const { chief } = creature;
    creature.chief = false;
    return { creature: index, by, xp: CREATURE_STATS[creature.kind].xp * (chief ? 4 : 1), chief };
  }
  /** Flat numbers for the creatures within range of a point (see CREATURE_FIELDS). */
  snapshot(near: Point, range: number) {
    const out: number[] = [];
    for (const c of this.creatures) {
      if (Math.hypot(c.x - near.x, c.z - near.z) > range) continue;
      const flags =
        (c.windup > 0 ? CREATURE_ATTACKING : 0) |
        (c.target ? CREATURE_HUNTING : 0) |
        (c.chief ? CREATURE_CHIEF : 0);
      out.push(
        c.i,
        round(c.x),
        round(c.z),
        round(c.angle, 2),
        round(c.speed),
        Math.ceil(c.health),
        flags,
      );
    }
    return out;
  }
}
