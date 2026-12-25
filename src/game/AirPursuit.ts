import * as THREE from 'three';
import { airResponse, type PoliceFlyer } from '../../shared/police.js';
import { Vehicle } from '../entities/Vehicle.js';
import type { Character } from '../entities/Character.js';
import type { City } from '../world/City.js';
import { angleDelta, clamp, damp } from '../core/math.js';
import { searchPoint, searchRadius, type Trace } from './Police.js';

export interface Craft {
  car: Vehicle;
  kind: PoliceFlyer;
  health: number;
  velocity: THREE.Vector3;
  /** Which way round the player it circles, or breaks off to. */
  side: number;
  /** Where on the circle it is. */
  orbit: number;
  /** Seconds until the next round, and rounds left in the burst. */
  trigger: number;
  burst: number;
  /** Seconds a helicopter can stay before it goes to refuel, and passes a jet has left. */
  fuel: number;
  passes: number;
  /** A jet: seconds spent locking on, until the next missile, and left of breaking off. */
  lock: number;
  reload: number;
  away: number;
  /** Shot down: on its way to the ground. */
  falling: boolean;
  smoke: number;
  leaving: boolean;
}
interface Missile {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  smoke: number;
  /** Fooled by a flare: it goes for this instead. */
  decoy: THREE.Vector3 | null;
}

/** What someone in the air is up against right now, for the warning on screen. */
export type AirThreat = 'lock' | 'missile' | null;

const HULL: Record<PoliceFlyer, number> = { policeheli: 260, policejet: 170 };
/** How far a door gunner shoots, a jet's cannon reaches, and a missile locks on (m). */
const DOOR_GUN = 135,
  CANNON = 330,
  LOCK_FROM = 720,
  LOCK_TO = 130;
const MISSILE_SPEED = 118,
  /** How tightly it turns (radians/s): someone who breaks hard late gets inside it. */
  MISSILE_TURN = 0.74,
  FUSE = 6.5;
/** How far off a helicopter makes out someone on the ground, or in the air, and a jet (m). */
const SPOTS = 105,
  SPOTS_AIR = 150,
  JET_SPOTS = 320,
  /** Its radar finds anyone this near, whichever way it faces, if they fly high enough. */
  RADAR = 950,
  RADAR_FLOOR = 70,
  /** A jet only sees what is ahead of it, within this of its nose (radians). */
  JET_VIEW = 1.1;
/** A helicopter's fuel over the player, in seconds, and how many passes a jet makes. */
const FUEL = 55,
  PASSES = 3;
/** Seconds they are gone to refuel or rearm: the time to get away. */
const REFUEL = 20,
  REARM = 32;
/** Seconds in the air before the first jet: it has to be scrambled. */
export const SCRAMBLE = 25;
/** Seconds between two lots of flares. */
export const FLARE_REST = 9;

/**
 * Police in the air. Whoever flies away from them is chased by helicopters, which close in,
 * circle and shoot from the door, and from three stars by jets, which make passes with
 * cannon and missiles that can be outturned or fooled with flares. Whoever is shot down is
 * replaced. From four stars a helicopter also follows a chase on the ground. They know no
 * more than they can see: out of sight, they search where the player was last seen, and
 * every so often they have to leave to refuel or rearm.
 */
export class AirPursuit {
  readonly crafts: Craft[] = [];
  private readonly missiles: Missile[] = [];
  private readonly rest: Record<PoliceFlyer, number> = { policeheli: 0, policejet: 0 };
  private nextId = 980;
  private readonly to = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly beam: THREE.Mesh;
  /** Seconds the player has been flying from the police; landing for a moment does not reset it. */
  private aloft = 0;
  /** Seconds until the player can throw flares again. */
  flareRest = 0;
  threat: AirThreat = null;
  /** A burst's round: where from, where to, and whether it hit. */
  onShot: ((craft: Craft, from: THREE.Vector3, to: THREE.Vector3, hit: boolean) => void) | null =
    null;
  onThreat: ((threat: AirThreat) => void) | null = null;
  onMissile: ((from: THREE.Vector3) => void) | null = null;
  /** A missile went off, on the player's aircraft or not. */
  onBurst: ((at: THREE.Vector3, hit: boolean) => void) | null = null;
  /** One of them hit the ground. */
  onCrash: ((at: THREE.Vector3, craft: Craft) => void) | null = null;
  onSmoke:
    ((at: THREE.Vector3, shade: number, size: number, life: number, fire: boolean) => void) | null =
    null;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
  ) {
    const body = new THREE.CylinderGeometry(0.09, 0.09, 2.2, 8).rotateX(Math.PI / 2);
    const paint = new THREE.MeshStandardMaterial({
      color: 0xe8ecef,
      emissive: 0xff7a22,
      emissiveIntensity: 0.6,
    });
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(body, paint);
      mesh.visible = false;
      scene.add(mesh);
      this.missiles.push({ mesh, velocity: new THREE.Vector3(), life: 0, smoke: 0, decoy: null });
    }
    // The searchlight's beam, seen at night: a cone from the nose to the player.
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 4.2, 1, 24, 1, true).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({
        color: 0xdfeaff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.beam.visible = false;
    this.beam.frustumCulled = false;
    scene.add(this.beam);
  }
  /** Those still in the fight. */
  get flying() {
    return this.crafts.filter((c) => !c.falling && !c.leaving);
  }
  private spawn(kind: PoliceFlyer, target: THREE.Vector3) {
    const jet = kind === 'policejet';
    const angle = Math.random() * Math.PI * 2,
      reach = jet ? 900 : 380;
    const x = target.x + Math.sin(angle) * reach,
      z = target.z + Math.cos(angle) * reach;
    const car = new Vehicle(this.scene, this.nextId++, 0xffffff, { x, z }, angle, kind);
    car.parked = false;
    car.position.y = Math.max(target.y + (jet ? 60 : 25), this.floor(x, z) + (jet ? 60 : 35));
    const air = car.air!;
    air.grounded = false;
    air.power = 1;
    const craft: Craft = {
      car,
      kind,
      health: HULL[kind],
      velocity: new THREE.Vector3(-Math.sin(angle), 0, -Math.cos(angle)).multiplyScalar(
        jet ? 90 : 45,
      ),
      side: Math.random() < 0.5 ? 1 : -1,
      orbit: angle,
      trigger: 2,
      burst: 0,
      fuel: FUEL + Math.random() * 12,
      passes: PASSES,
      lock: 0,
      reload: 4,
      away: 0,
      falling: false,
      smoke: 0,
      leaving: false,
    };
    this.crafts.push(craft);
    return craft;
  }
  /** The roof or ground under a point. */
  private floor(x: number, z: number) {
    return this.city.deckAt(x, z, 900);
  }
  private drop(craft: Craft) {
    craft.car.mesh.removeFromParent();
    this.crafts.splice(this.crafts.indexOf(craft), 1);
  }
  private clear(from: THREE.Vector3, to: THREE.Vector3) {
    this.to.subVectors(to, from);
    const distance = this.to.length();
    if (distance < 1) return true;
    return this.city.rayDistance(from, this.to.divideScalar(distance), distance) >= distance - 2;
  }
  /** Do they have the player in view? Only a roof or a wall between them hides anyone. */
  sees(target: THREE.Vector3) {
    this.want.copy(target).y += 1.2;
    return this.flying.some((craft) => {
      const distance = craft.car.position.distanceTo(target);
      const jet = craft.kind === 'policejet';
      const height = target.y - this.floor(target.x, target.z);
      const radar = jet && height > RADAR_FLOOR;
      if (distance > (radar ? RADAR : jet ? JET_SPOTS : height > 12 ? SPOTS_AIR : SPOTS))
        return false;
      if (jet && !radar) {
        this.to.subVectors(target, craft.car.position);
        if (this.to.angleTo(craft.velocity) > JET_VIEW) return false;
      }
      return this.clear(craft.car.position, this.want);
    });
  }
  update(
    dt: number,
    level: number,
    heat: number,
    character: Character,
    prey: Vehicle | null,
    dark: number,
    trace: Trace | null = null,
  ) {
    const lost = trace && level > 0 && !trace.aware ? trace : null;
    const target = prey?.position ?? character.position;
    const speed = prey?.velocity;
    const airborne = !!prey?.air && !prey.air.grounded;
    this.flareRest = Math.max(0, this.flareRest - dt);
    if (!level) this.aloft = 0;
    else this.aloft = clamp(this.aloft + (airborne ? dt : -dt), 0, SCRAMBLE);
    for (const kind of ['policeheli', 'policejet'] as const) {
      this.rest[kind] = Math.max(0, this.rest[kind] - dt);
      const grounded = kind === 'policejet' && this.aloft < SCRAMBLE;
      const wanted = grounded ? 0 : airResponse(level, heat, airborne)[kind];
      const here = this.crafts.filter((c) => c.kind === kind && !c.falling && !c.leaving);
      // More than the moment calls for: the rest go home.
      for (const craft of here.slice(wanted)) craft.leaving = true;
      for (const craft of here) {
        if (kind === 'policeheli' && craft.car.position.distanceTo(target) < 170) craft.fuel -= dt;
        if (craft.leaving || (craft.fuel > 0 && craft.passes > 0)) continue;
        craft.leaving = true;
        // Jets rearm together, so there is a moment with none overhead.
        if (kind === 'policejet') for (const other of here) other.leaving = true;
        this.rest[kind] = (kind === 'policejet' ? REARM : REFUEL) - heat * 2;
      }
      if (here.length < wanted && this.rest[kind] <= 0) {
        const back = this.crafts.find((c) => c.kind === kind && c.leaving && !c.falling);
        if (back) {
          back.leaving = false;
          back.fuel = FUEL;
          back.passes = PASSES;
        } else this.spawn(kind, lost?.known ?? target);
        // The next one follows a little later, not in the same breath.
        this.rest[kind] = 5 - heat * 0.6;
      }
    }
    let threat: AirThreat = null;
    for (const [i, craft] of [...this.crafts].entries()) {
      if (craft.falling) {
        this.fall(craft, dt);
        continue;
      }
      const { car } = craft;
      if (craft.leaving) {
        craft.lock = 0;
        this.want.copy(car.position).sub(target).setY(0);
        if (this.want.lengthSq() < 1) this.want.set(1, 0, 0);
        this.want.setLength(craft.kind === 'policejet' ? 110 : 50).setY(6);
        this.steer(craft, dt, 0.8);
        if (car.position.distanceTo(target) > 650) this.drop(craft);
        continue;
      }
      if (lost) this.search(craft, i, dt, lost);
      else if (craft.kind === 'policeheli')
        this.helicopter(craft, i, dt, level, heat, character, prey, target, airborne);
      else if (this.jet(craft, dt, heat, character, prey!, target)) threat ??= 'lock';
      // Holed: it trails smoke before it goes down.
      if (craft.health < HULL[craft.kind] * 0.45 && (craft.smoke -= dt) <= 0) {
        craft.smoke = 0.09;
        this.onSmoke?.(car.position, 0.25, 1.6, 1.8, false);
      }
    }
    if (this.steerMissiles(dt, target, speed, airborne, prey)) threat = 'missile';
    if (threat !== this.threat) {
      this.threat = threat;
      this.onThreat?.(threat);
    }
    this.light(character, lost ? this.spotlight(lost) : target, dark, airborne);
  }
  /** Fly toward `want` (a velocity), at most as hard as `pull`, kept clear of what is below. */
  private steer(craft: Craft, dt: number, pull: number) {
    const { car, velocity } = craft;
    const jet = craft.kind === 'policejet';
    const ahead = 1.2;
    const floor = Math.max(
      this.floor(car.position.x, car.position.z),
      this.floor(car.position.x + velocity.x * ahead, car.position.z + velocity.z * ahead),
    );
    const room = car.position.y - floor - (jet ? 34 : 13);
    if (room < 0) this.want.y = Math.max(this.want.y, Math.min(34, -room * 1.6 + 4));
    const before = Math.atan2(-velocity.x, -velocity.z);
    if (jet) {
      // It cannot stop or turn on the spot: only swing its nose round so fast.
      const pace = Math.max(60, damp(velocity.length(), this.want.length(), 0.8, dt));
      this.want.normalize();
      this.to.copy(velocity).normalize();
      const angle = this.to.angleTo(this.want);
      const share = angle > 1e-3 ? Math.min(1, (pull * dt) / angle) : 1;
      this.to.lerp(this.want, share).normalize();
      velocity.copy(this.to).multiplyScalar(pace);
    } else velocity.lerp(this.want, 1 - Math.exp(-dt * pull));
    car.previousPosition.copy(car.position);
    car.position.addScaledVector(velocity, dt);
    car.velocity.set(velocity.x, velocity.z);
    car.verticalSpeed = velocity.y;
    car.speed = velocity.length();
    const heading = Math.atan2(-velocity.x, -velocity.z);
    if (jet) {
      const rate = angleDelta(before, heading) / Math.max(dt, 1e-4);
      car.angle = heading;
      car.air!.roll = damp(car.air!.roll, clamp(rate * 1.7, -1.35, 1.35), 3, dt);
      car.air!.pitch = damp(car.air!.pitch, Math.asin(clamp(velocity.y / car.speed, -1, 1)), 4, dt);
      car.air!.power = 0.7 + pull * 0.3;
    }
    car.air!.pose();
    car.animate(dt);
  }
  private readonly spot = { x: 0, z: 0 };
  private readonly lit = new THREE.Vector3();
  /** They have lost the player: sweep the ground where they were, wider and wider. */
  private search(craft: Craft, place: number, dt: number, trace: Trace) {
    const { car, velocity } = craft;
    craft.lock = craft.burst = 0;
    const jet = craft.kind === 'policejet';
    searchPoint(trace, craft.car.id, this.spot, jet ? 3 : 1);
    this.want.set(this.spot.x, trace.known.y + (jet ? 70 : 34 + place * 8), this.spot.z);
    this.want.sub(car.position);
    if (jet) this.want.setLength(80);
    else this.want.multiplyScalar(0.5).clampLength(0, 26);
    this.want.y = clamp(this.want.y, -12, 12);
    this.steer(craft, dt, jet ? 0.6 : 0.9);
    if (jet) return;
    const facing = Math.atan2(-velocity.x, -velocity.z);
    if (velocity.length() > 3) car.angle += angleDelta(car.angle, facing) * (1 - Math.exp(-dt * 2));
    car.air!.pitch = damp(car.air!.pitch, -0.1, 2, dt);
    car.air!.roll = damp(car.air!.roll, 0, 2, dt);
    car.air!.pose();
  }
  /** Where the searchlight looks while they hunt: to and fro over the search area. */
  private spotlight(trace: Trace) {
    const t = trace.unseen,
      reach = searchRadius(t) * 0.6;
    this.lit.set(
      trace.known.x + Math.sin(t * 0.9) * reach,
      0,
      trace.known.z + Math.sin(t * 0.63 + 1) * reach,
    );
    this.lit.y = this.city.groundAt(this.lit.x, this.lit.z, trace.known.y + 2);
    return this.lit;
  }
  /** Close in, then circle the player with the door gun on them. */
  private helicopter(
    craft: Craft,
    place: number,
    dt: number,
    level: number,
    heat: number,
    character: Character,
    prey: Vehicle | null,
    target: THREE.Vector3,
    airborne: boolean,
  ) {
    const { car, velocity } = craft;
    craft.orbit += craft.side * dt * 0.22;
    const radius = airborne ? 48 + place * 9 : 36;
    const height = airborne ? 7 + place * 6 : 30 + place * 8;
    // Slower than a fast car, and than a helicopter or plane flown flat out.
    const pace = airborne ? 42 + heat * 3 : 35 + heat * 2.5;
    this.want
      .set(
        target.x + Math.sin(craft.orbit) * radius,
        target.y + height,
        target.z + Math.cos(craft.orbit) * radius,
      )
      .sub(car.position)
      .multiplyScalar(0.75);
    if (this.want.length() > pace) this.want.setLength(pace);
    if (prey) {
      this.want.x += prey.velocity.x * 0.7;
      this.want.z += prey.velocity.y * 0.7;
      if (this.want.length() > pace) this.want.setLength(pace);
    }
    this.want.y = clamp(this.want.y, -14, 14);
    // Two of them never fly into each other.
    for (const other of this.crafts) {
      if (other === craft || other.falling) continue;
      const gap = car.position.distanceTo(other.car.position);
      if (gap < 18 && gap > 0.1)
        this.want.addScaledVector(this.to.subVectors(car.position, other.car.position), 14 / gap);
    }
    this.steer(craft, dt, 1.1);
    const dx = target.x - car.position.x,
      dz = target.z - car.position.z,
      flat = Math.hypot(dx, dz);
    // Broadside on, so the gun in the left door bears; nose first while still catching up.
    const facing =
      flat < DOOR_GUN * 0.8 ? Math.atan2(-dx, -dz) - 1.1 : Math.atan2(-velocity.x, -velocity.z);
    car.angle += angleDelta(car.angle, facing) * (1 - Math.exp(-dt * 2.2));
    const sin = Math.sin(car.angle),
      cos = Math.cos(car.angle);
    const along = -velocity.x * sin - velocity.z * cos,
      across = velocity.x * cos - velocity.z * sin;
    car.air!.pitch = damp(car.air!.pitch, clamp(-along * 0.006, -0.32, 0.26), 2.5, dt);
    car.air!.roll = damp(car.air!.roll, clamp(-across * 0.008, -0.38, 0.38), 2.5, dt);
    car.air!.pose();
    craft.trigger -= dt;
    // On the ground they only open fire once it is that serious.
    if (craft.trigger > 0 || (!airborne && level < 4)) return;
    this.from.set(car.position.x - cos * 1.1, car.position.y + 1.2, car.position.z + sin * 1.1);
    const distance = this.from.distanceTo(target);
    this.want.copy(target).y += 1;
    if (distance > DOOR_GUN || !this.clear(this.from, this.want)) {
      craft.trigger = 0.4;
      return;
    }
    craft.burst = craft.burst > 0 ? craft.burst - 1 : 7;
    craft.trigger = craft.burst > 0 ? 0.1 : 2.8 - heat * 0.25 + Math.random() * 0.8;
    const quick = Math.min(1, (prey ? Math.abs(prey.speed) : character.speed) / 70);
    const chance = (0.18 + level * 0.02 + heat * 0.035) * (1 - distance / 230) * (1 - quick * 0.65);
    this.shoot(craft, character, prey, Math.random() < chance, prey?.air ? 2.6 : 5);
  }
  /**
   * In for a pass, guns first and a missile when it has a lock, then out past the player
   * and round again. True while it has them in its sights.
   */
  private jet(
    craft: Craft,
    dt: number,
    heat: number,
    character: Character,
    prey: Vehicle,
    target: THREE.Vector3,
  ) {
    const { car, velocity } = craft;
    const pace = 96 + heat * 5;
    this.from.copy(car.position).y += 1.2;
    const distance = car.position.distanceTo(target);
    craft.reload -= dt;
    craft.trigger -= dt;
    if (craft.away > 0) {
      craft.away -= dt;
      craft.lock = 0;
      // Climbing out to one side, room enough to come round for the next pass.
      this.want
        .set(
          velocity.x + velocity.z * 0.25 * craft.side,
          22,
          velocity.z - velocity.x * 0.25 * craft.side,
        )
        .setLength(pace + 14);
      this.steer(craft, dt, 0.55);
      return false;
    }
    // Aim ahead of the player, by as long as it takes to get there.
    const lead = Math.min(1.6, distance / (pace + 40));
    this.want
      .set(
        target.x + prey.velocity.x * lead,
        target.y + 1 + prey.verticalSpeed * lead * 0.5,
        target.z + prey.velocity.y * lead,
      )
      .sub(car.position);
    this.to.copy(velocity).normalize();
    const off = this.to.angleTo(this.want);
    this.want.setLength(pace);
    this.steer(craft, dt, 0.85 + heat * 0.06);
    if (distance < 75 || (distance < 260 && off > 1.5)) {
      craft.away = 5 - heat * 0.35;
      craft.passes--;
      craft.side = Math.random() < 0.5 ? 1 : -1;
      craft.burst = 0;
      return false;
    }
    this.want.copy(target).y += 1;
    const sight = off < 0.6 && this.clear(this.from, this.want);
    if (sight && off < 0.13 && distance < CANNON && craft.trigger <= 0) {
      craft.burst = craft.burst > 0 ? craft.burst - 1 : 11;
      craft.trigger = craft.burst > 0 ? 0.055 : 1.9;
      const quick = Math.min(1, Math.abs(prey.speed) / 100);
      const chance = (0.1 + heat * 0.025) * (1 - distance / 480) * (1 - quick * 0.5);
      this.shoot(craft, character, prey, Math.random() < chance, 3.4);
    }
    const locking =
      sight && off < 0.42 && distance < LOCK_FROM && distance > LOCK_TO && craft.reload <= 0;
    craft.lock = locking ? craft.lock + dt : Math.max(0, craft.lock - dt * 2);
    if (craft.lock > 3.4 - heat * 0.25) {
      craft.lock = 0;
      craft.reload = 14 - heat;
      this.launch(craft);
    }
    return craft.lock > 0.25;
  }
  private shoot(
    craft: Craft,
    character: Character,
    prey: Vehicle | null,
    hit: boolean,
    damage: number,
  ) {
    const to = (prey?.position ?? character.position).clone();
    to.y += 1;
    if (!hit)
      to.add(
        this.to.set(
          (Math.random() - 0.5) * 7,
          (Math.random() - 0.4) * 5,
          (Math.random() - 0.5) * 7,
        ),
      );
    else if (prey?.air) prey.air.damage(damage);
    else if (!prey?.armor) character.vitals.damage(damage * (prey ? 0.6 : 1), 'attack');
    this.onShot?.(craft, this.from.clone(), to, hit);
  }
  private launch(craft: Craft) {
    const missile = this.missiles.find((m) => m.life <= 0);
    if (!missile) return;
    const { car } = craft;
    missile.mesh.position.copy(car.position);
    missile.velocity.copy(craft.velocity).setLength(MISSILE_SPEED * 0.8);
    missile.life = FUSE;
    missile.smoke = 0;
    missile.decoy = null;
    missile.mesh.visible = true;
    this.onMissile?.(car.position);
  }
  /** Missiles on their way; true while one is after the player. */
  private steerMissiles(
    dt: number,
    target: THREE.Vector3,
    speed: THREE.Vector2 | undefined,
    airborne: boolean,
    prey: Vehicle | null,
  ) {
    let chased = false;
    for (const missile of this.missiles) {
      if (missile.life <= 0) continue;
      const at = missile.mesh.position;
      missile.life -= dt;
      const goal = missile.decoy ?? target;
      this.want.copy(goal).sub(at);
      if (!missile.decoy) this.want.y += 1.2;
      const distance = this.want.length();
      if (!missile.decoy && speed) {
        const lead = Math.min(1, distance / MISSILE_SPEED) * 0.6;
        this.want.x += speed.x * lead;
        this.want.z += speed.y * lead;
      }
      this.to.copy(missile.velocity).normalize();
      this.want.normalize();
      const angle = this.to.angleTo(this.want);
      // Past it: it has lost them, and flies on until it burns out.
      if (angle < 1.9 && airborne) {
        this.to.lerp(this.want, angle > 1e-3 ? Math.min(1, (MISSILE_TURN * dt) / angle) : 1);
        this.to.normalize();
      }
      const pace = damp(missile.velocity.length(), MISSILE_SPEED, 1.2, dt);
      missile.velocity.copy(this.to).multiplyScalar(pace);
      const step = pace * dt;
      const wall = this.city.rayDistance(at, this.to, step + 1);
      at.addScaledVector(missile.velocity, dt);
      missile.mesh.lookAt(this.want.copy(at).add(missile.velocity));
      if ((missile.smoke -= dt) <= 0) {
        missile.smoke = 0.035;
        this.onSmoke?.(at, 0.85, 0.8, 1.6, false);
      }
      const hit = !missile.decoy && !!prey?.air && distance < 5.5;
      if (
        hit ||
        missile.life <= 0 ||
        wall < step ||
        at.y < this.city.groundAt(at.x, at.z, at.y) ||
        (missile.decoy && distance < 5)
      ) {
        missile.life = 0;
        missile.mesh.visible = false;
        if (hit) prey!.air!.damage(36);
        this.onBurst?.(at, hit);
      } else if (!missile.decoy && angle < 1.9 && airborne) chased = true;
    }
    return chased;
  }
  /** Burning flares behind the player's aircraft: missiles close behind follow those instead. */
  flares(prey: Vehicle) {
    if (this.flareRest > 0 || !prey.air || prey.air.grounded) return false;
    this.flareRest = FLARE_REST;
    for (const missile of this.missiles)
      if (missile.life > 0 && missile.mesh.position.distanceTo(prey.position) > 22)
        missile.decoy = prey.position.clone().setY(prey.position.y - 14);
    for (const craft of this.crafts) craft.lock = 0;
    return true;
  }
  /** Hit by a bullet or a blast; true once that brings it down. */
  hurt(craft: Craft, damage: number) {
    if (craft.falling) return false;
    craft.health -= damage;
    if (craft.health > 0) return false;
    craft.falling = true;
    craft.leaving = false;
    craft.lock = 0;
    this.rest[craft.kind] = craft.kind === 'policejet' ? 12 : 9;
    return true;
  }
  /** Everything within reach of an explosion. Returns those it brought down. */
  blast(at: THREE.Vector3, damage: number) {
    return [...this.crafts].filter((craft) => {
      const gap = craft.car.position.distanceTo(at) - 3;
      return gap < 7 && this.hurt(craft, damage * (1 - Math.max(0, gap) / 8));
    });
  }
  private fall(craft: Craft, dt: number) {
    const { car, velocity } = craft;
    velocity.y = Math.max(-55, velocity.y - 11 * dt);
    velocity.x *= 1 - 0.25 * dt;
    velocity.z *= 1 - 0.25 * dt;
    car.previousPosition.copy(car.position);
    car.position.addScaledVector(velocity, dt);
    const air = car.air!;
    if (craft.kind === 'policeheli') {
      // The tail rotor has gone: it spins.
      car.angle += craft.side * 5 * dt;
      air.pitch = damp(air.pitch, -0.4, 1, dt);
      air.power = Math.max(0.4, air.power - dt * 0.1);
    } else {
      air.roll += craft.side * 3.4 * dt;
      air.pitch = damp(air.pitch, -0.8, 1, dt);
    }
    air.pose();
    car.animate(dt);
    if ((craft.smoke -= dt) <= 0) {
      craft.smoke = 0.05;
      this.onSmoke?.(car.position, 0.12, 2.2, 2.4, false);
      this.onSmoke?.(car.position, 0.5, 1.1, 0.5, true);
    }
    if (car.position.y > this.city.deckAt(car.position.x, car.position.z, car.position.y)) return;
    const at = car.position.clone();
    this.drop(craft);
    this.onCrash?.(at, craft);
  }
  /** The nearest one along a bullet's way. */
  raycast(ray: THREE.Ray, range: number, box: THREE.Box3, point: THREE.Vector3) {
    let craft: Craft | null = null,
      distance = range;
    for (const one of this.crafts) {
      if (one.falling) continue;
      const { x, y, z } = one.car.position;
      const r = one.kind === 'policejet' ? 3.4 : 2.4;
      box.min.set(x - r, y + 0.2, z - r);
      box.max.set(x + r, y + 3, z + r);
      if (!ray.intersectBox(box, point)) continue;
      const d = ray.origin.distanceTo(point);
      if (d >= distance) continue;
      distance = d;
      craft = one;
    }
    return { craft, distance };
  }
  /** The first helicopter's searchlight, once it is dark enough to need one. */
  private light(character: Character, target: THREE.Vector3, dark: number, airborne: boolean) {
    const craft = this.flying.find((c) => c.kind === 'policeheli');
    const material = this.beam.material as THREE.MeshBasicMaterial;
    const on = !!craft && !airborne && dark > 0.35 && !character.vitals.dead;
    this.beam.visible = on;
    if (!on) return;
    this.from.copy(craft.car.position).y += 0.4;
    this.want.copy(target).sub(this.from);
    const length = this.want.length();
    this.beam.position.copy(this.from);
    this.beam.scale.set(1, length, 1);
    this.beam.quaternion.setFromUnitVectors(this.to.set(0, -1, 0), this.want.divideScalar(length));
    material.opacity = 0.11 * clamp((dark - 0.35) * 3, 0, 1);
  }
  reset() {
    for (const craft of [...this.crafts]) this.drop(craft);
    for (const missile of this.missiles) {
      missile.life = 0;
      missile.mesh.visible = false;
    }
    this.rest.policeheli = this.rest.policejet = 0;
    this.threat = null;
    this.onThreat?.(null);
    this.beam.visible = false;
  }
}
