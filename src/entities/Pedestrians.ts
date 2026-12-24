import * as THREE from 'three';
import { ReferenceCrowd } from './ReferenceCrowd.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { seededRandom, distance2D } from '../core/math.js';
import type { City } from '../world/City.js';
import { impactDamage } from '../game/Vitals.js';
import type { Vehicle } from './Vehicle.js';
import type { Position2D } from '../core/types.js';
import type { PedEvent } from '../../shared/protocol.js';
import { BRAWL_FIELDS, STREET_PEOPLE, pocketsOf } from '../../shared/npcs.js';
import { UNIFORMS, type OutfitStyle } from '../../shared/outfits.js';
import { ELBOW_ROOM, brawlBlow, type MeleeMove } from '../game/Melee.js';
import { angleDelta, clamp } from '../core/math.js';
import { Tumble, thrownByCar, type TumblePose } from './Tumble.js';

/** One lap around a block's pavement, in meters. */
const LAP = 424;
const wrap = (v: number) => ((v % LAP) + LAP) % LAP;
/** The shortest signed way round the lap, in (−LAP/2, LAP/2]. */
const around = (v: number) => {
  const w = wrap(v);
  return w > LAP / 2 ? w - LAP : w;
};

/**
 * calm: on their lap · angry: after whoever hurt them · fleeing: running from them ·
 * returning: walking back to the pavement they left.
 */
export type Mood = 'calm' | 'angry' | 'fleeing' | 'returning';

/** Being dragged out of a car: from the seat, over the sill, onto the road. */
interface Drag {
  time: number;
  from: { x: number; y: number; z: number };
  to: Position2D;
  angle: number;
}
const GRAB = 0.42,
  PULL = 0.55;

export interface Walker {
  x: number;
  z: number;
  cx: number;
  cz: number;
  progress: number;
  /** Where on the lap this person was when the clock read zero. */
  base: number;
  /** Meters ahead of (or behind) where the clock alone would put them. */
  lag: number;
  /** Seconds since last hurt; hurt people recover, and the dead are replaced. */
  hurtTime: number;
  /** Their own strolling speed. */
  speed: number;
  /** How fast they are moving right now, for the legs. */
  pace: number;
  angle: number;
  phase: number;
  health: number;
  /** Seconds until back on their feet: 0 when standing. */
  down: number;
  hitCooldown: number;
  injured: boolean;
  /** Seconds left standing still to talk to the player. */
  talking: number;
  /** Seconds left running from gunfire. */
  fear: number;
  /** How far they have stepped in off the curb, 0 to 1: eased, never a jump. */
  aside: number;
  /** Knocked off their feet, or null. */
  tumble: Tumble | null;
  /** Held by the collar: stood here by whoever has them (see Grapple). */
  grasp?: { x: number; z: number; angle: number } | null;
  mood: Mood;
  /** Seconds of fight (or flight) left in them. */
  anger: number;
  /** Four in ten carry a pistol under their shirt; everyone has a little cash. */
  gun: boolean;
  cash: number;
  /** The punch being thrown, and the seconds until the next punch or shot. */
  swing: { move: MeleeMove; time: number } | null;
  wait: number;
  /** Seconds of recoil left from a shot just fired. */
  recoil: number;
  flinch: { clip: string; time: number } | null;
  /** Punches and shots so far, counted for other players' screens. */
  attacks: number;
  /** This game decides what they do; otherwise another player's does, or the clock. */
  mine: boolean;
  /** Where another player's game last said they were. */
  puppet: { x: number; z: number; angle: number; mode: number; age: number } | null;
  sight: boolean;
  drag: Drag | null;
  /** A driver still in their car (or long gone): not on the street at all. */
  away: boolean;
  dress: OutfitStyle | null;
  /** Which way round the block they walk: 1 or -1. */
  way: 1 | -1;
  /** How far in from the kerb they keep, in meters, so people pass each other. */
  lane: number;
  /** Standing about with someone rather than walking, and the way they face. */
  still: number | null;
  /** The one of a pair who does the talking. */
  chatty: boolean;
}

/** Whoever the angry people here are after: this game's own player. */
export interface Foe {
  x: number;
  /** Height of their feet. */
  y: number;
  z: number;
  speed: number;
  dead: boolean;
  /** In a car: too late for fists. */
  driving: boolean;
}
/** What the crowd does that the game has to answer: sounds, blood, damage. */
export interface CrowdEvents {
  /** A punch reached the player. */
  punch?: (walker: Walker, damage: number, heavy: boolean) => void;
  /** Someone fired a pistol; at this game's player, `hit` says whether it connected. */
  shot?: (walker: Walker, hit: boolean, damage: number, mine: boolean) => void;
  /** Someone was hurt, here or on another player's screen. */
  wound?: (walker: Walker, damage: number, dx: number, dz: number, fling: number) => void;
  /** A thrown body met the ground. */
  landed?: (walker: Walker, speed: number) => void;
  /** Someone died; `mine` when this player did it. */
  died?: (index: number, walker: Walker, mine: boolean) => void;
}
/** How long someone stays angry, and how far they will follow. */
const ANGER = 24,
  LEASH = 60;

/**
 * Instanced crowds animate with a handful of draw calls, regardless of population. Each
 * person walks a lap of their block on a clock: online, every player runs the same clock,
 * so everyone sees the same people in the same places. Scares, hits and chats are shared
 * through `onEvent`, and people drift back onto the clock once things calm down.
 */
export class Pedestrians {
  readonly walkers: Walker[] = [];
  /** Something happened to the crowd here that other players should see too. */
  onEvent: ((event: PedEvent) => void) | null = null;
  private lastScare: { x: number; z: number; at: number } | null = null;
  private readonly colors: THREE.Color[] = [];
  readonly body: THREE.InstancedMesh;
  readonly head: THREE.InstancedMesh;
  readonly hair: THREE.InstancedMesh;
  readonly legs: THREE.InstancedMesh;
  readonly arms: THREE.InstancedMesh;
  reference: ReferenceCrowd | null = null;
  private readonly transform = new THREE.Object3D();
  events: CrowdEvents = {};
  /** Whom the angry are after; null while the player is not in the world. */
  foe: Foe | null = null;
  /** How many people walk the streets; past them in `walkers` come the traffic's drivers. */
  readonly count: number;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
    count = STREET_PEOPLE,
  ) {
    this.count = count;
    const rng = seededRandom(932);
    const make = (geometry: THREE.BufferGeometry, color: number, multiplier = 1) => {
      const mesh = new THREE.InstancedMesh(
        geometry,
        new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
        count * multiplier,
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };
    this.body = make(new THREE.CapsuleGeometry(0.22, 0.36, 2, 6), 0xffffff);
    this.head = make(new THREE.SphereGeometry(0.165, 6, 6), 0xffffff);
    this.hair = make(
      new THREE.SphereGeometry(0.17, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2),
      0x34302f,
    );
    this.legs = make(new THREE.CapsuleGeometry(0.085, 0.53, 2, 5), 0x2a3b4a, 2);
    this.arms = make(new THREE.CapsuleGeometry(0.065, 0.38, 2, 5), 0xffffff, 2);
    const colors = [0xc87f83, 0xe0d4b8, 0x8fb8ae, 0x6f91aa, 0x9a94b4, 0xc4a073];
    for (let i = 0; i < count; i++) {
      const block =
        i < 48
          ? city.blocks.filter((b) => b.x < -400)[i % 8]
          : city.blocks[Math.floor(rng() * city.blocks.length)];
      const base = rng() * LAP,
        speed = 1 + rng() * 0.8;
      const walker = this.person(i, block.x, block.z, base, speed, rng() * 7);
      walker.way = rng() < 0.5 ? 1 : -1;
      walker.lane = walker.way > 0 ? 1 + rng() * 0.9 : rng() * 0.6;
      this.walkers.push(walker);
      // One pair in six people has stopped to talk, face to face along the pavement.
      const partner = this.walkers[i - 1];
      if (i % 6 === 1 && partner) {
        Object.assign(walker, { cx: partner.cx, cz: partner.cz, way: 1, lane: 1.4 });
        Object.assign(partner, { way: 1, lane: 1.4 });
        // Clear of the corners, where the lane is cut short.
        partner.base = Math.floor(partner.base / 106) * 106 + 12 + (partner.base % 106) * 0.76;
        walker.base = partner.base + 1.05;
        partner.still = 0;
        walker.still = Math.PI;
        partner.chatty = true;
      }
      const color = new THREE.Color(colors[i % colors.length]);
      this.colors.push(color);
      this.body.setColorAt(i, color);
      this.arms.setColorAt(i * 2, color);
      this.arms.setColorAt(i * 2 + 1, color);
      this.head.setColorAt(i, new THREE.Color([0xd9af8e, 0x986849, 0xbb8568, 0xe4c0a3][i % 4]));
    }
    this.update(0, { x: -555, z: 215 }, 0, 0);
  }
  private person(i: number, cx: number, cz: number, base: number, speed: number, phase: number) {
    const pockets = pocketsOf(i);
    return {
      x: 0,
      z: 0,
      cx,
      cz,
      progress: 0,
      base,
      lag: 0,
      hurtTime: 0,
      speed,
      pace: 0,
      angle: 0,
      phase,
      health: 100,
      down: 0,
      hitCooldown: 0,
      injured: false,
      talking: 0,
      fear: 0,
      aside: 0,
      tumble: null,
      mood: 'calm',
      anger: 0,
      gun: pockets.gun,
      cash: pockets.cash,
      swing: null,
      wait: 0,
      recoil: 0,
      flinch: null,
      attacks: 0,
      mine: false,
      puppet: null,
      sight: true,
      drag: null,
      away: false,
      dress: null,
      way: 1,
      lane: 0,
      still: null,
      chatty: false,
    } satisfies Walker as Walker;
  }
  /**
   * The people at the wheels of the city's traffic: `patrols` says which cars are the
   * police's. They come to the street only when someone drags them out of their car.
   */
  addDrivers(count: number, patrols: readonly number[] = []) {
    for (let k = 1; k <= count; k++) {
      const driver = this.person(this.count + k - 1, 0, 0, 0, 1.4, 0);
      driver.away = true;
      driver.x = driver.z = 1e6;
      if (patrols.includes(k)) {
        driver.dress = UNIFORMS.police;
        driver.gun = true;
      }
      this.walkers.push(driver);
    }
  }
  /** The index of the driver of traffic car `id` (1 and up). */
  driverOf(id: number) {
    const index = this.count + id - 1;
    return index >= this.count && index < this.walkers.length ? index : -1;
  }
  /** Is the driver of this traffic car still at the wheel? */
  atTheWheel(id: number) {
    const walker = this.walkers[this.driverOf(id)];
    return !!walker?.away;
  }
  /**
   * A driver is dragged out of their seat (at `from`) onto the road beside the car. The
   * player who did it then has them to deal with: some fight, some run.
   */
  eject(
    index: number,
    from: { x: number; y: number; z: number },
    to: Position2D,
    angle: number,
    remote = false,
  ) {
    const walker = this.walkers[index];
    if (!walker) return false;
    // Thrown out of this car once already: someone else has been driving it since.
    if (!walker.away) this.renew(walker, index);
    Object.assign(walker, {
      away: false,
      health: 100,
      injured: false,
      hurtTime: 0,
      down: 1,
      x: from.x,
      z: from.z,
      angle,
      drag: { time: 0, from: { ...from }, to: { x: to.x, z: to.z }, angle },
      tumble: null,
      puppet: null,
      mood: walker.gun || index % 5 < 3 ? 'angry' : 'fleeing',
      anger: ANGER,
      wait: 0.6,
      mine: !remote,
    } satisfies Partial<Walker>);
    // Wherever they end up, they belong to the pavement of the nearest block.
    const near = this.city.blocks.reduce<{ x: number; z: number } | null>(
      (best, block) =>
        !best || distance2D(block, walker) < distance2D(best, walker) ? block : best,
      null,
    );
    if (near) {
      walker.cx = near.x;
      walker.cz = near.z;
    }
    if (!remote)
      this.onEvent?.({
        kind: 'eject',
        i: index,
        x: from.x,
        y: from.y,
        z: from.z,
        tx: to.x,
        tz: to.z,
        angle,
      });
    return true;
  }
  useReference(assets: ReferenceAssets, capacity?: number) {
    for (const mesh of [this.body, this.head, this.hair, this.legs, this.arms])
      mesh.visible = false;
    this.reference = new ReferenceCrowd(this.scene, assets, capacity, this.city);
  }
  /**
   * Hurt someone. (dx, dz) is the way the blow was travelling; `fling`, for a car or a
   * blast, is the speed that threw them. Whoever is still standing turns on the player who
   * did it: on other screens (`remote`) that player's game decides what they do next.
   */
  hit(index: number, damage: number, dx = 0, dz = 0, remote = false, fling = 0) {
    const walker = this.walkers[index];
    if (!walker || walker.away || walker.health <= 0 || damage <= 0) return false;
    walker.health = Math.max(0, walker.health - damage);
    walker.injured = true;
    walker.hurtTime = 0;
    walker.talking = 0;
    walker.swing = null;
    const dead = walker.health <= 0;
    if (walker.drag) {
      walker.x = walker.drag.to.x;
      walker.z = walker.drag.to.z;
      walker.drag = null;
    }
    if (fling) walker.tumble = thrownByCar(fling, dx, dz, dead);
    else if (dead && walker.tumble?.active) walker.tumble.die();
    else if (dead) {
      // Only the dead go down to a bullet or a blow, the way it was going, harder for a
      // heavier one. The living flinch and carry on.
      const push = Math.min(3.2, 0.8 + damage / 45),
        length = Math.hypot(dx, dz);
      const ax = length ? dx / length : Math.sin(walker.angle),
        az = length ? dz / length : Math.cos(walker.angle);
      walker.tumble = new Tumble({ vx: ax * push, vz: az * push, dead });
    } else if (!walker.tumble)
      walker.flinch = { clip: damage > 30 ? 'Hit_Chest' : 'Hit_Head', time: 0 };
    walker.down = walker.tumble ? walker.tumble.remaining : 0;
    if (!dead) {
      walker.mine = !remote;
      walker.puppet = null;
      // On other screens they wait for word from the game of the player who hit them.
      if (!remote) {
        walker.mood = 'angry';
        walker.anger = ANGER;
        walker.wait = Math.max(walker.wait, 0.35);
        walker.fear = 0;
      } else if (walker.mood === 'angry') walker.mood = 'returning';
    } else {
      walker.mood = 'calm';
      walker.mine = false;
      walker.puppet = null;
      walker.flinch = null;
    }
    this.tint(index);
    this.events.wound?.(walker, damage, dx, dz, fling);
    if (!remote)
      this.onEvent?.(
        fling
          ? { kind: 'hit', i: index, damage, dx, dz, fling: Math.round(fling * 10) / 10 }
          : { kind: 'hit', i: index, damage, dx, dz },
      );
    if (dead) this.events.died?.(index, walker, !remote);
    return true;
  }
  private tint(index: number) {
    const walker = this.walkers[index];
    if (index >= this.count) return;
    this.body.setColorAt(
      index,
      walker.health <= 0
        ? new THREE.Color(0x555763)
        : walker.injured
          ? new THREE.Color(0xb7786e)
          : this.colors[index],
    );
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
  }
  /** Someone joining sees who is already hurt or down. */
  setHealth(index: number, health: number) {
    const walker = this.walkers[index];
    if (!walker) return;
    walker.health = Math.max(0, Math.min(100, health));
    walker.injured = walker.health < 100;
    walker.tumble = null;
    if (walker.health <= 0) {
      walker.tumble = new Tumble({ vx: 0, vz: 0.01, dead: true });
      walker.tumble.time = 9;
    }
    walker.down = walker.health <= 0 ? 999 : 0;
    walker.hurtTime = 0;
    this.tint(index);
  }
  /** Stop to talk (to the player, or to another player elsewhere). */
  talk(index: number, time: number, remote = false) {
    const walker = this.walkers[index];
    if (!walker || walker.health <= 0 || walker.mood !== 'calm') return;
    walker.talking = Math.max(walker.talking, time);
    if (!remote) this.onEvent?.({ kind: 'talk', i: index, time });
  }
  /** Apply what another player saw happen. */
  apply(event: PedEvent) {
    if (event.kind === 'hit')
      this.hit(event.i, event.damage, event.dx, event.dz, true, event.fling);
    else if (event.kind === 'eject')
      this.eject(event.i, event, { x: event.tx, z: event.tz }, event.angle, true);
    else if (event.kind === 'talk') this.talk(event.i, event.time, true);
    else this.scare({ x: event.x, z: event.z }, event.radius, event.time, true);
  }
  /**
   * Knock down people in the path of moving cars; returns what the player's car did. `mine`
   * is that car, or every car the player set rolling: only those make anyone angry at them.
   */
  hitVehicles(vehicles: readonly Vehicle[], mine: Vehicle | readonly Vehicle[] | null = null) {
    const guilty = (car: Vehicle) =>
      Array.isArray(mine) ? (mine as readonly Vehicle[]).includes(car) : car === mine;
    const result = { hurt: 0, killed: 0 };
    const walkers = this.walkers;
    for (const vehicle of vehicles) {
      const speed = Math.abs(vehicle.speed);
      if (speed <= 2) continue;
      const from = vehicle.previousPosition;
      const dx = vehicle.position.x - from.x,
        dz = vehicle.position.z - from.z;
      const length2 = dx * dx + dz * dz;
      const cos = Math.cos(vehicle.angle),
        sin = Math.sin(vehicle.angle);
      const halfWidth = vehicle.halfWidth + 0.3,
        halfLength = vehicle.length / 2 + 0.4;
      // Nobody outside the box the car swept this step can be in its path.
      const reach = Math.hypot(halfWidth, halfLength);
      const minX = Math.min(from.x, vehicle.position.x) - reach,
        maxX = Math.max(from.x, vehicle.position.x) + reach,
        minZ = Math.min(from.z, vehicle.position.z) - reach,
        maxZ = Math.max(from.z, vehicle.position.z) + reach;
      for (let i = 0; i < walkers.length; i++) {
        const walker = walkers[i];
        if (walker.x < minX || walker.x > maxX || walker.z < minZ || walker.z > maxZ) continue;
        if (walker.away || walker.drag || walker.health <= 0 || walker.hitCooldown > 0) continue;
        // Already in the air: the bonnet is under them.
        if (walker.tumble && walker.tumble.height > 0.9) continue;
        const t = length2
          ? Math.max(
              0,
              Math.min(1, ((walker.x - from.x) * dx + (walker.z - from.z) * dz) / length2),
            )
          : 1;
        const ox = walker.x - (from.x + t * dx),
          oz = walker.z - (from.z + t * dz);
        if (
          Math.abs(ox * cos - oz * sin) > halfWidth ||
          Math.abs(ox * sin + oz * cos) > halfLength ||
          Math.abs(vehicle.position.y - this.groundUnder(walker)) > 2
        )
          continue;
        const struck = this.hit(
          i,
          impactDamage(speed),
          // Thrown the way the car was going, and off to the side they were standing.
          -sin * Math.sign(vehicle.speed) * speed + cos * (ox * cos - oz * sin) * 2,
          -cos * Math.sign(vehicle.speed) * speed - sin * (ox * cos - oz * sin) * 2,
          false,
          speed,
        );
        walker.hitCooldown = 1;
        if (!struck) continue;
        if (guilty(vehicle)) {
          result.hurt++;
          if (walker.health <= 0) result.killed++;
        } else if (walker.health > 0) {
          // Not the player's doing: they pick themselves up and go on their way.
          walker.mood = 'returning';
          walker.anger = 12;
          walker.mine = false;
        }
      }
    }
    return result;
  }
  private pose(
    mesh: THREE.InstancedMesh,
    index: number,
    walker: Walker,
    x: number,
    y: number,
    z: number,
    swing = 0,
  ) {
    const c = Math.cos(walker.angle),
      s = Math.sin(walker.angle);
    const fallen = walker.down > 0 || walker.health <= 0;
    const localY = fallen ? 0.2 + z : y;
    const localZ = fallen ? -y : z;
    this.transform.position.set(
      walker.x + c * x + s * localZ,
      this.groundUnder(walker) + localY + 0.28 + (walker.tumble?.height ?? 0),
      walker.z - s * x + c * localZ,
    );
    this.transform.rotation.set(fallen ? Math.PI / 2 : swing, walker.angle, 0, 'YXZ');
    this.transform.updateMatrix();
    mesh.setMatrixAt(index, this.transform.matrix);
  }
  /** Gunfire or a robbery nearby: people in range run. */
  scare(center: Position2D, radius: number, time = 8, remote = false) {
    let any = false;
    for (const walker of this.walkers)
      if (
        walker.health > 0 &&
        !walker.away &&
        walker.mood !== 'angry' &&
        distance2D(walker, center) < radius
      ) {
        walker.fear = Math.max(walker.fear, time);
        walker.talking = 0;
        any = true;
      }
    // Every shot scares people; others only need to hear about it now and then.
    const now = performance.now();
    const last = this.lastScare;
    const repeat =
      last && now - last.at < 1500 && Math.hypot(last.x - center.x, last.z - center.z) < 12;
    if (any && !remote && !repeat) {
      this.lastScare = { x: center.x, z: center.z, at: now };
      this.onEvent?.({
        kind: 'scare',
        x: Math.round(center.x * 10) / 10,
        z: Math.round(center.z * 10) / 10,
        radius,
        time,
      });
    }
  }
  /** Nearest standing pedestrian within `radius`, by index. */
  nearest(center: Position2D, radius: number) {
    let best = -1,
      distance = radius;
    this.walkers.forEach((walker, i) => {
      if (walker.away || walker.health <= 0 || walker.down > 0 || walker.mood !== 'calm') return;
      if (this.reference && !this.reference.isVisible(i)) return;
      const d = distance2D(walker, center);
      if (d < distance) {
        distance = d;
        best = i;
      }
    });
    return best;
  }
  /** The nearest point of the pavement lap, as meters round it. */
  private nearestLap(walker: Walker) {
    const choices = [walker.cx - 53, walker.cx + 53, walker.cz - 53, walker.cz + 53];
    const distances = [
      Math.abs(walker.x - choices[0]),
      Math.abs(walker.x - choices[1]),
      Math.abs(walker.z - choices[2]),
      Math.abs(walker.z - choices[3]),
    ];
    const side = distances.indexOf(Math.min(...distances));
    const share = 53 / this.inside(walker);
    const offsetX = clamp((walker.x - walker.cx) * share + 53, 0, 106);
    const offsetZ = clamp((walker.z - walker.cz) * share + 53, 0, 106);
    return side === 0
      ? 424 - offsetZ
      : side === 1
        ? 106 + offsetZ
        : side === 2
          ? offsetX
          : 318 - offsetX;
  }
  /** Hold a point on the lap to this person's own line along the pavement. */
  private keepLane(walker: Walker, point: Position2D) {
    // The whole lap drawn in a little, so nobody marks time at a corner.
    const share = this.inside(walker) / 53;
    point.x = walker.cx + (point.x - walker.cx) * share;
    point.z = walker.cz + (point.z - walker.cz) * share;
  }
  private inside(walker: Walker) {
    return Math.max(50.3, 53 - walker.lane - 2.6 * walker.aside);
  }
  private readonly point = { x: 0, z: 0, angle: 0 };
  /** Where `progress` meters round the lap is, and which way it runs there. */
  private lapPoint(walker: Walker, progress: number) {
    const point = this.point;
    const segment = Math.floor(progress / 106),
      offset = progress % 106;
    if (segment === 0) {
      point.x = walker.cx - 53 + offset;
      point.z = walker.cz - 53;
      point.angle = -Math.PI / 2;
    } else if (segment === 1) {
      point.x = walker.cx + 53;
      point.z = walker.cz - 53 + offset;
      point.angle = Math.PI;
    } else if (segment === 2) {
      point.x = walker.cx + 53 - offset;
      point.z = walker.cz + 53;
      point.angle = Math.PI / 2;
    } else {
      point.x = walker.cx - 53;
      point.z = walker.cz + 53 - offset;
      point.angle = 0;
    }
    return point;
  }
  private readonly keepOut = (body: Position2D) => this.city.resolve(body, 0.35, 0, 0, 0);
  /** Off the lap: walk or run toward a point, round what is in the way. */
  private go(walker: Walker, x: number, z: number, speed: number, dt: number, solid = true) {
    const dx = x - walker.x,
      dz = z - walker.z,
      d = Math.hypot(dx, dz);
    if (d < 0.02) return d;
    const step = Math.min(d, speed * dt);
    walker.x += (dx / d) * step;
    walker.z += (dz / d) * step;
    if (solid) this.keepOut(walker);
    walker.pace = speed;
    walker.phase += speed * dt * 4;
    this.face(walker, Math.atan2(-dx, -dz), dt * 9);
    return d;
  }
  private face(walker: Walker, angle: number, share: number) {
    walker.angle += angleDelta(walker.angle, angle) * Math.min(1, share);
  }
  private readonly eye = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  /** After the player: close in and swing, or draw the pistol and shoot. */
  private brawl(walker: Walker, dt: number) {
    const foe = this.foe;
    walker.anger -= dt * (walker.sight ? 1 : 2);
    if (!foe || foe.dead) walker.anger = Math.min(walker.anger, 1.2);
    const dx = (foe?.x ?? walker.x) - walker.x,
      dz = (foe?.z ?? walker.z) - walker.z,
      distance = Math.hypot(dx, dz);
    if (!foe || walker.anger <= 0 || distance > LEASH) {
      walker.mood = 'returning';
      walker.anger = 12;
      walker.swing = null;
      return;
    }
    if (foe.dead) return;
    // Chest to chest, they give ground rather than stand inside each other.
    if (distance < ELBOW_ROOM && !foe.driving) {
      const back = Math.min(ELBOW_ROOM - distance, 4 * dt) / (distance || 1);
      walker.x -= distance ? dx * back : back;
      walker.z -= dz * back;
      this.keepOut(walker);
    }
    const toward = Math.atan2(-dx, -dz);
    const hurt = walker.health < 40 ? 0.65 : 1;
    walker.wait -= dt;
    if (walker.swing) {
      const { move } = walker.swing;
      const before = walker.swing.time;
      walker.swing.time += dt * move.rate;
      this.face(walker, toward, dt * 10);
      if (before < move.hit && walker.swing.time >= move.hit) {
        // Close enough, and roughly in front: it lands.
        if (distance < 1.55 && Math.abs(angleDelta(walker.angle, toward)) < 0.9 && !foe.driving) {
          const { damage, heavy } = brawlBlow(walker.attacks);
          this.events.punch?.(walker, damage, heavy);
        }
      }
      if (walker.swing.time >= move.end) walker.swing = null;
      return;
    }
    if (walker.gun) {
      this.eye.set(walker.x, foe.y + 1.4, walker.z);
      this.aim.set(dx, 0, dz).divideScalar(distance || 1);
      walker.sight =
        distance < 1 || this.city.rayDistance(this.eye, this.aim, distance) > distance - 0.4;
      if (!walker.sight || distance > 17) this.go(walker, foe.x, foe.z, 5 * hurt, dt);
      else if (distance < 4)
        this.go(walker, walker.x - dx / distance, walker.z - dz / distance, 2.4, dt);
      this.face(walker, toward, dt * 12);
      if (walker.sight && walker.wait <= 0 && Math.abs(angleDelta(walker.angle, toward)) < 0.35) {
        walker.wait = 0.8 + Math.random() * 0.8;
        walker.recoil = 0.16;
        walker.attacks++;
        const moving = Math.min(1, foe.speed / 13);
        const chance = 0.55 * (1 - distance / 45) * (1 - moving * 0.6);
        this.events.shot?.(walker, Math.random() < chance, foe.driving ? 5 : 9, true);
      }
      return;
    }
    walker.sight = true;
    // Nobody outruns a car on foot: they shout after it for a moment and give up.
    if (foe.driving && foe.speed > 4) walker.anger -= dt * 6;
    if (distance > 1.15) this.go(walker, foe.x, foe.z, (distance > 3 ? 5.8 : 3.6) * hurt, dt);
    this.face(walker, toward, dt * 10);
    if (distance < 1.35 && walker.wait <= 0 && !foe.driving) {
      walker.attacks++;
      const { move, wait } = brawlBlow(walker.attacks);
      walker.swing = { move, time: 0.05 };
      walker.wait = wait;
    }
  }
  /** Their blow was parried: whoever threw it, by (x, z), is flung open for a moment. */
  stagger(x: number, z: number) {
    for (const walker of this.walkers) {
      if (walker.away || walker.health <= 0 || Math.hypot(walker.x - x, walker.z - z) > 0.8)
        continue;
      walker.swing = null;
      walker.flinch = { clip: 'Hit_Chest', time: 0 };
      walker.wait = 1.4;
      return true;
    }
    return false;
  }
  /** What another player's game says someone is doing. */
  private follow(walker: Walker, dt: number) {
    const puppet = walker.puppet!;
    puppet.age += dt;
    const gap = Math.hypot(puppet.x - walker.x, puppet.z - walker.z);
    if (gap > 12) {
      walker.x = puppet.x;
      walker.z = puppet.z;
    } else {
      const share = 1 - Math.exp(-dt * 7);
      walker.pace = gap > 0.12 ? Math.min(6, (gap * share) / Math.max(dt, 0.001)) : 0;
      walker.x += (puppet.x - walker.x) * share;
      walker.z += (puppet.z - walker.z) * share;
    }
    walker.phase += walker.pace * dt * 4;
    this.face(walker, puppet.angle, dt * 10);
    if (walker.swing) {
      walker.swing.time += dt * walker.swing.move.rate;
      if (walker.swing.time >= walker.swing.move.end) walker.swing = null;
    }
    if (puppet.age > 2.5) {
      walker.puppet = null;
      walker.mood = 'returning';
      walker.anger = 12;
    }
  }
  /**
   * Everyone this game is deciding for, as flat numbers for the other players nearby
   * (BRAWL_FIELDS each). A mode of 0 says they are done and going home.
   */
  brawlers(): number[] {
    const rows: number[] = [];
    const round = (v: number) => Math.round(v * 100) / 100;
    this.walkers.forEach((walker, i) => {
      if (!walker.mine || walker.tumble || walker.drag) return;
      const mode =
        walker.mood === 'angry' ? (walker.gun ? 2 : 1) : walker.mood === 'fleeing' ? 3 : 0;
      rows.push(i, round(walker.x), round(walker.z), round(walker.angle), mode, walker.attacks);
      if (!mode) walker.mine = false;
    });
    return rows;
  }
  /** Draw the people another player's game is deciding for. */
  applyBrawlers(rows: readonly number[]) {
    for (let k = 0; k + BRAWL_FIELDS <= rows.length; k += BRAWL_FIELDS) {
      const [i, x, z, angle, mode, attacks] = rows.slice(k, k + BRAWL_FIELDS);
      const walker = this.walkers[i];
      if (!walker || walker.away || walker.health <= 0) continue;
      walker.mine = false;
      if (!mode) {
        walker.puppet = null;
        if (walker.mood !== 'calm') walker.mood = 'returning';
        walker.anger = 12;
        continue;
      }
      const known = walker.puppet;
      walker.puppet = { x, z, angle, mode, age: 0 };
      walker.mood = mode === 3 ? 'fleeing' : 'angry';
      if (known && attacks !== walker.attacks && !walker.tumble) {
        if (mode === 2) {
          walker.recoil = 0.16;
          this.events.shot?.(walker, false, 0, false);
        } else if (mode === 1) walker.swing = { move: brawlBlow(attacks).move, time: 0.05 };
      }
      walker.attacks = attacks;
    }
  }
  /** Back to how they started: a new face on the same lap (or a new driver in the car). */
  private renew(walker: Walker, index: number) {
    Object.assign(walker, {
      health: 100,
      injured: false,
      down: 0,
      lag: 0,
      tumble: null,
      flinch: null,
      swing: null,
      mood: 'calm',
      puppet: null,
      mine: false,
      drag: null,
      aside: 0,
    } satisfies Partial<Walker>);
    if (index >= this.count) {
      walker.away = true;
      walker.x = walker.z = 1e6;
    }
    this.tint(index);
  }
  /** `clock`: seconds on the shared world clock (the game's own time when playing solo). */
  /** Height of what someone on the street is standing on. */
  groundUnder(walker: Position2D) {
    return this.city.groundAt(walker.x, walker.z, 0.6);
  }
  update(dt: number, player: Position2D, vehicleSpeed: number, clock: number) {
    this.walkers.forEach((walker, i) => {
      if (walker.away) return;
      this.step(walker, i, dt, player, vehicleSpeed, clock);
      if (!this.reference && i < this.count) this.draw(walker, i, vehicleSpeed);
    });
    if (this.reference) this.reference.update(this.walkers, player, dt);
    else
      for (const mesh of [this.body, this.head, this.hair, this.legs, this.arms])
        mesh.instanceMatrix.needsUpdate = true;
  }
  private step(
    walker: Walker,
    i: number,
    dt: number,
    player: Position2D,
    vehicleSpeed: number,
    clock: number,
  ) {
    walker.hitCooldown = Math.max(0, walker.hitCooldown - dt);
    walker.fear = Math.max(0, walker.fear - dt);
    walker.recoil = Math.max(0, walker.recoil - dt);
    // Meters a second the clock carries them: nobody standing about goes anywhere by it.
    const stroll = walker.still === null ? walker.speed : 0;
    walker.pace = 0;
    if (walker.flinch) {
      walker.flinch.time += dt;
      if (walker.flinch.time > 0.4) walker.flinch = null;
    }
    // Recovery: the hurt heal after a minute, the dead are replaced after two.
    if (walker.injured) {
      walker.hurtTime += dt;
      if (walker.health <= 0) {
        if (walker.hurtTime > 120) this.renew(walker, i);
      } else if (walker.hurtTime > 60 && walker.mood === 'calm' && !walker.tumble) {
        walker.health = 100;
        walker.injured = false;
        this.tint(i);
      }
    }
    if (walker.drag) {
      const drag = walker.drag;
      drag.time += dt;
      walker.lag -= stroll * dt;
      const out = clamp((drag.time - GRAB) / PULL, 0, 1);
      walker.x = drag.from.x + (drag.to.x - drag.from.x) * out;
      walker.z = drag.from.z + (drag.to.z - drag.from.z) * out;
      const vx = drag.to.x - drag.from.x,
        vz = drag.to.z - drag.from.z,
        length = Math.hypot(vx, vz) || 1;
      walker.angle = drag.angle + angleDelta(drag.angle, Math.atan2(vx, vz)) * out;
      walker.down = 1;
      if (out >= 1) {
        // Thrown clear of the car, onto the road.
        walker.drag = null;
        walker.tumble = new Tumble({ vx: (vx / length) * 2.6, vz: (vz / length) * 2.6, lie: 0.4 });
      }
      return;
    }
    if (walker.grasp && !walker.tumble && walker.health > 0) {
      walker.lag -= stroll * dt;
      walker.x = walker.grasp.x;
      walker.z = walker.grasp.z;
      this.face(walker, walker.grasp.angle, dt * 14);
      walker.mood = 'angry';
      walker.anger = ANGER;
      walker.swing = null;
      // Pulling at the hands that have them.
      walker.flinch ??= { clip: 'Hit_Chest', time: 0.12 };
      return;
    }
    // Off the lap, the clock runs on without them.
    const strayed = !!walker.tumble || walker.mood !== 'calm' || !!walker.puppet;
    if (strayed) walker.lag -= stroll * dt;
    if (walker.tumble) {
      const tumble = walker.tumble;
      tumble.step(dt, walker, this.keepOut);
      this.face(walker, tumble.heading, dt * 9);
      if (tumble.landed > 2) this.events.landed?.(walker, tumble.landed);
      walker.down = tumble.remaining;
      if (!tumble.active) {
        walker.tumble = null;
        walker.down = 0;
        if (walker.mood === 'calm') walker.mood = 'returning';
        walker.anger = walker.mood === 'returning' ? 12 : walker.anger;
      }
      return;
    }
    walker.down = 0;
    if (walker.puppet) return this.follow(walker, dt);
    if (walker.mood === 'angry') return this.brawl(walker, dt);
    if (walker.mood === 'fleeing') {
      const from = this.foe ?? player;
      const dx = walker.x - from.x,
        dz = walker.z - from.z,
        d = Math.hypot(dx, dz) || 1;
      walker.anger -= dt;
      this.go(walker, walker.x + (dx / d) * 5, walker.z + (dz / d) * 5, 5.4, dt);
      if (walker.anger <= 0 || d > LEASH) {
        walker.mood = 'returning';
        walker.anger = 12;
      }
      return;
    }
    if (walker.mood === 'returning') {
      walker.anger -= dt;
      const progress = this.nearestLap(walker);
      const point = this.lapPoint(walker, wrap(progress));
      this.keepLane(walker, point);
      // After a dozen seconds something is in the way: they go straight there.
      const d = this.go(walker, point.x, point.z, walker.injured ? 1.2 : 2, dt, walker.anger > 0);
      if (d > 0.3) return;
      if (i >= this.count) {
        // A driver without a car walks off, and is gone once nobody is near.
        walker.angle = point.angle;
        if (distance2D(walker, player) > 90) return this.renew(walker, i);
      }
      walker.mood = 'calm';
      walker.lag = around(walker.way * (progress - walker.base) - stroll * clock);
      walker.mine = false;
    }
    if (walker.talking > 0) {
      // Stand and face the player while talking; the clock runs on without them.
      walker.lag -= stroll * dt;
      walker.talking = Math.max(0, walker.talking - dt);
      this.face(walker, Math.atan2(-(player.x - walker.x), -(player.z - walker.z)), dt * 6);
      return;
    }
    // Dodging a car only steps aside; running from gunfire also gets them ahead.
    const afraid = walker.fear > 0;
    const dodging = afraid || (distance2D(walker, player) < 10 && Math.abs(vehicleSpeed) > 5);
    let pace = walker.injured ? 0.45 * stroll : afraid ? 3 * walker.speed : stroll;
    walker.lag += (pace - stroll) * dt;
    let back = 1;
    // Calm again: drift back onto the shared clock at up to half walking pace.
    if (!afraid && !walker.injured) {
      const late = around(walker.lag);
      const step = Math.min(Math.abs(late), walker.speed * 0.5 * dt);
      walker.lag = late - Math.sign(late) * step;
      if (walker.still !== null && step > 1e-4) {
        // Walking back to whoever they were talking to.
        pace = walker.speed * 0.5;
        back = -Math.sign(late);
      }
    }
    // A step in from the curb takes most of a second; it is never a jump.
    walker.aside = clamp(walker.aside + (dodging ? 1.5 : -0.7) * dt, 0, 1);
    walker.pace = pace + (dodging && walker.aside < 1 ? 2 : 0);
    walker.progress = wrap(walker.base + walker.way * (stroll * clock + walker.lag));
    walker.phase += walker.pace * dt * 4;
    const point = this.lapPoint(walker, walker.progress);
    this.keepLane(walker, point);
    walker.x = point.x;
    walker.z = point.z;
    if (walker.way * back < 0) point.angle += Math.PI;
    if (walker.still !== null && pace < 0.01) point.angle += walker.still;
    // Turning a corner, or back onto the pavement, takes a moment too.
    if (dt) this.face(walker, point.angle, dt * 7);
    else walker.angle = point.angle;
    if (i >= this.count && walker.mood === 'calm' && distance2D(walker, player) > 120)
      this.renew(walker, i);
  }
  private hide(i: number) {
    const nowhere = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const mesh of [this.body, this.head, this.hair]) mesh.setMatrixAt(i, nowhere);
    for (const mesh of [this.legs, this.arms])
      for (const k of [0, 1]) mesh.setMatrixAt(i * 2 + k, nowhere);
  }
  /** The plain instanced figures, for when the detailed people are not loaded. */
  private draw(walker: Walker, i: number, vehicleSpeed: number) {
    if (walker.health <= 0 && walker.hurtTime > 16) return this.hide(i);
    const swing = Math.sin(walker.phase) * (Math.abs(vehicleSpeed) > 5 ? 0.8 : 0.4);
    this.pose(this.body, i, walker, 0, 1.15, 0);
    this.pose(this.head, i, walker, 0, 1.65, 0);
    this.pose(this.hair, i, walker, 0, 1.7, 0);
    this.pose(this.legs, i * 2, walker, -0.12, 0.52, Math.sin(swing) * 0.24, swing);
    this.pose(this.legs, i * 2 + 1, walker, 0.12, 0.52, -Math.sin(swing) * 0.24, -swing);
    this.pose(this.arms, i * 2, walker, -0.28, 1.12, -Math.sin(swing) * 0.2, -swing);
    this.pose(this.arms, i * 2 + 1, walker, 0.28, 1.12, Math.sin(swing) * 0.2, swing);
  }
}

/** How someone being dragged out of a car is posed: struggling up off the seat. */
export function dragPose(drag: { time: number; from: { y: number } }, ground: number) {
  const out = clamp((drag.time - GRAB) / PULL, 0, 1);
  const pose: TumblePose = {
    clip: 'Sitting_Exit',
    // Jerked by the collar first, then up and over the sill.
    time: 0.12 + 0.05 * Math.sin(drag.time * 26) * (1 - out) + out * 0.5,
    pitch: 0,
  };
  return { ...pose, y: drag.from.y + (ground - drag.from.y) * out };
}
