import * as THREE from 'three';
import { angleDelta, clamp } from '../core/math.js';
import type { Character } from '../entities/Character.js';
import type { CarDoors, Side } from '../entities/Doors.js';
import { RoadDrivers } from '../entities/Drivers.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { AudioEngine } from './AudioEngine.js';

type Phase = 'walk' | 'open' | 'pull' | 'sit' | 'out';
/** Seconds each part takes; walking round the car takes as long as it takes. */
const OPEN = 0.42,
  PULL = 1.02,
  SIT = 0.72,
  OUT = 0.72;

export interface BoardingWorld {
  character: Character;
  doors: CarDoors;
  audio: AudioEngine;
  /** Height of the ground beside the car. */
  ground: (x: number, z: number, y: number) => number;
  resolve: (position: THREE.Vector3, y: number) => void;
}
interface Entry {
  car: Vehicle;
  side: Side;
  /** Someone is in the seat: called as they are pulled, with the seat and where they go. */
  evict: ((from: THREE.Vector3, to: THREE.Vector3) => void) | null;
  done: () => void;
}

/**
 * Getting in and out of cars as people do: round to the door, open it, drag out whoever is
 * in the way, sit down, shut it. While it plays, this places the player's body.
 */
export class Boarding {
  private phase: Phase | null = null;
  private time = 0;
  private entry: Entry | null = null;
  /** Corners still to walk round, in the car's own frame. */
  private path: { x: number; z: number }[] = [];
  private readonly spot = new THREE.Vector3();
  private readonly seat = new THREE.Vector3();
  private readonly start = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private startAngle = 0;
  constructor(private readonly world: BoardingWorld) {}
  get active() {
    return this.phase !== null;
  }
  /** Climbing out, which moving off can cut short. */
  get leaving() {
    return this.phase === 'out';
  }
  /** Which side of the car: −1 the driver's. */
  get side(): Side {
    return this.lastSide;
  }
  private lastSide: Side = -1;
  /** The car being got into or out of. */
  get car() {
    return this.entry?.car ?? null;
  }
  /** A point in the car's own frame, in the world. */
  private place(car: Vehicle, x: number, z: number, target: THREE.Vector3) {
    const cos = Math.cos(car.angle),
      sin = Math.sin(car.angle);
    target.set(car.position.x + cos * x + sin * z, 0, car.position.z - sin * x + cos * z);
    target.y = this.world.ground(target.x, target.z, car.position.y + 0.4) + 0.3;
    return target;
  }
  /** Where to stand at a door: beside its rear edge, clear of its swing. */
  private standing(car: Vehicle, side: Side) {
    car.seatEye(0, this.hand);
    const z =
      this.hand.z + (car.kind === 'ambulance' ? 1 : 0) + (car.kind === 'motorcycle' ? 0 : 0.3);
    return { x: side * (car.halfWidth + 0.55), z };
  }
  /** Walk to the car and get in. */
  enter(entry: Entry) {
    const { character, doors } = this.world;
    const { car, side } = entry;
    this.entry = entry;
    this.lastSide = side;
    doors.prepare(car);
    // The player's place in the car's frame, to go round it rather than through it.
    const dx = character.position.x - car.position.x,
      dz = character.position.z - car.position.z;
    const cos = Math.cos(car.angle),
      sin = Math.sin(car.angle);
    const x = dx * cos - dz * sin,
      z = dx * sin + dz * cos;
    const goal = this.standing(car, side);
    const clearX = car.halfWidth + 0.55,
      clearZ = car.length / 2 + 0.55;
    this.path = [];
    if (x * side < car.halfWidth) {
      // On the wrong side: round whichever end is nearer.
      const end =
        Math.abs(z + clearZ) + Math.abs(goal.z + clearZ) <
        Math.abs(z - clearZ) + Math.abs(goal.z - clearZ)
          ? -1
          : 1;
      if (x * side < -car.halfWidth * 0.8 && Math.abs(z) < clearZ)
        this.path.push({ x: -side * clearX, z: end * clearZ });
      this.path.push({ x: side * clearX, z: end * clearZ });
    }
    this.path.push(goal);
    character.melee.reset();
    this.go('walk');
  }
  /** Out of a car that has all but stopped; the player is already on their feet's side. */
  leave(car: Vehicle, side: Side) {
    const { character, doors, audio } = this.world;
    this.entry = { car, side, evict: null, done: () => undefined };
    this.lastSide = side;
    RoadDrivers.seat(car, side, this.seat);
    const goal = this.standing(car, side);
    this.place(car, goal.x, goal.z, this.spot);
    this.world.resolve(this.spot, car.position.y);
    character.position.copy(this.seat);
    character.position.y += 0.28;
    this.start.copy(character.position);
    character.angle = this.startAngle = car.angle;
    doors.swing(car, side, true, 1);
    if (car.kind !== 'motorcycle') audio.door(true);
    this.go('out');
  }
  /** Skip to the end of climbing out: the player wants to be off. */
  finish() {
    if (this.phase !== 'out') return;
    this.world.character.position.copy(this.spot);
    this.stop();
  }
  /** Something came up (a bullet, the police): stop where they are. */
  cancel() {
    if (!this.entry) return;
    this.world.doors.swing(this.entry.car, this.entry.side, false);
    this.stop();
  }
  private stop() {
    this.phase = null;
    this.entry = null;
    const { character } = this.world;
    character.acting = null;
    character.speed = 0;
  }
  private go(phase: Phase) {
    this.phase = phase;
    this.time = 0;
    this.start.copy(this.world.character.position);
    this.startAngle = this.world.character.angle;
  }
  /** Turn to face `angle` over the first part of a phase. */
  private turn(angle: number, share: number) {
    this.world.character.angle =
      this.startAngle + angleDelta(this.startAngle, angle) * clamp(share, 0, 1);
  }
  update(dt: number) {
    const entry = this.entry;
    if (!entry || !this.phase) return;
    const { character, doors, audio } = this.world;
    const { car, side } = entry;
    const avatar = character.avatar;
    const bike = car.kind === 'motorcycle';
    this.time += dt;
    // Facing the car from this side.
    const facing = car.angle + (side < 0 ? -Math.PI / 2 : Math.PI / 2);
    if (this.phase === 'walk') {
      const next = this.path[0];
      this.place(car, next.x, next.z, this.spot);
      const dx = this.spot.x - character.position.x,
        dz = this.spot.z - character.position.z,
        d = Math.hypot(dx, dz);
      const step = 5.6 * dt;
      if (d <= step || this.time > 4) {
        character.position.x = this.spot.x;
        character.position.z = this.spot.z;
        this.path.shift();
        if (!this.path.length || this.time > 4) {
          character.position.copy(this.spot);
          if (bike) {
            this.go(entry.evict ? 'pull' : 'sit');
            this.begin(entry);
          } else {
            this.go('open');
            doors.swing(car, side, true);
            audio.door(true);
          }
          character.act(dt, 'Idle_Loop', 0.5);
          return;
        }
      } else {
        character.position.x += (dx / d) * step;
        character.position.z += (dz / d) * step;
        character.angle += angleDelta(character.angle, Math.atan2(-dx, -dz)) * Math.min(1, dt * 12);
      }
      character.position.y =
        this.world.ground(character.position.x, character.position.z, character.position.y) + 0.3;
      character.act(dt, 'Jog_Fwd_Loop', 0, 5.6);
      return;
    }
    if (this.phase === 'open') {
      this.turn(facing, this.time / 0.2);
      character.act(dt, 'Idle_Loop', 0.5);
      // The hand goes to the handle and pulls it round.
      const out = doors.openness(car, side);
      const goal = this.standing(car, side);
      this.place(
        car,
        side * (car.halfWidth + 0.05 + out * 0.5),
        goal.z - 0.2 - out * 0.15,
        this.hand,
      );
      this.hand.y += 0.62;
      this.pole.set(0, -1, 0);
      avatar?.reach('r', this.hand, this.pole, clamp(this.time / 0.15, 0, 1));
      if (this.time < OPEN) return;
      this.go(entry.evict ? 'pull' : 'sit');
      this.begin(entry);
      return;
    }
    if (this.phase === 'pull') {
      this.turn(facing, this.time / 0.2);
      // Lean in and take hold, then heave: a step back with the whole body behind it.
      const heave = clamp((this.time - 0.42) / 0.5, 0, 1);
      const lean = Math.sin(clamp(this.time / 0.42, 0, 1) * Math.PI * 0.5) * (1 - heave);
      this.place(
        car,
        side * (car.halfWidth + 0.55 - lean * 0.25 + Math.sin(heave * Math.PI) * 0.35),
        this.standing(car, side).z + heave * 0.35,
        this.spot,
      );
      character.position.copy(this.spot);
      character.act(dt, 'Push_Loop', 0.2 + heave * 0.5);
      if (avatar) {
        avatar.turn('spine_01', -0.35 * lean + 0.3 * Math.sin(heave * Math.PI));
        // Both hands on them until they are over the sill, then let go.
        const hold = clamp(this.time / 0.2, 0, 1) * (1 - clamp((heave - 0.75) / 0.25, 0, 1));
        this.place(
          car,
          side * (Math.abs(this.seatX) + heave * (car.halfWidth + 0.75 - Math.abs(this.seatX))),
          this.standing(car, side).z - 0.15,
          this.hand,
        );
        this.hand.y += 0.85;
        this.pole.set(0, -1, 0);
        avatar.reach('r', this.hand, this.pole, hold);
        avatar.reach('l', this.hand, this.pole, hold);
      }
      if (this.time >= PULL) {
        this.go('sit');
        this.begin(entry);
      }
      return;
    }
    if (this.phase === 'sit') {
      // In over the sill, turning to face the way the car does, and down onto the seat.
      const t = clamp(this.time / SIT, 0, 1),
        ease = t * t * (3 - 2 * t);
      RoadDrivers.seat(car, bike ? -1 : side, this.seat);
      this.seat.y += 0.28;
      character.position.lerpVectors(this.start, this.seat, ease);
      // The hips are over the seat before they drop to it.
      character.position.y =
        this.start.y + (this.seat.y - this.start.y) * clamp((t - 0.35) / 0.65, 0, 1);
      this.turn(car.angle, ease * 1.25);
      character.act(dt, 'Sitting_Enter', 0.3 + t * 0.85);
      if (t < 1) return;
      doors.swing(car, side, false);
      if (!bike) audio.door(false);
      this.stop();
      entry.done();
      return;
    }
    // Climbing out.
    const t = clamp(this.time / OUT, 0, 1),
      ease = t * t * (3 - 2 * t);
    character.position.lerpVectors(this.start, this.spot, ease);
    character.position.y = this.start.y + (this.spot.y - this.start.y) * clamp(t / 0.7, 0, 1);
    this.turn(car.angle + side * -0.9, ease);
    character.act(dt, 'Sitting_Exit', 0.18 + t * 0.8);
    if (t >= 1) {
      if (!bike) audio.door(false);
      this.stop();
    }
  }
  private seatX = 0.36;
  /** What starts a phase off: the driver being hauled out, as the hands close on them. */
  private begin(entry: Entry) {
    if (this.phase !== 'pull' || !entry.evict) return;
    const { car, side } = entry;
    car.seatEye(0, this.hand);
    this.seatX = this.hand.x || 0.2;
    RoadDrivers.seat(car, side, this.seat);
    const to = new THREE.Vector3();
    this.place(car, side * (car.halfWidth + 0.95), this.standing(car, side).z - 0.35, to);
    entry.evict(this.seat.clone(), to);
  }
}
