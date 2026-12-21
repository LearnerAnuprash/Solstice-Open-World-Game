import type * as THREE from 'three';
import { clamp } from '../core/math.js';
import type { Position2D } from '../core/types.js';

/** Seconds it takes to get back up off the ground. */
export const RISE = 1.15;
/** Seconds from standing to flat on the ground, without being thrown. */
const FALL = 0.62;
const GRAVITY = 15;

export interface TumbleOptions {
  /** Speed the body is sent off at, in m/s. */
  vx: number;
  vz: number;
  /** Upward speed; 0 just knocks them over where they stand. */
  lift?: number;
  /** Whole turns made in the air. */
  flips?: number;
  /** Dive rolls along the ground instead of a fall: out of a moving car. */
  rolls?: number;
  /** Seconds spent on the ground before getting up. */
  lie?: number;
  /** Never gets up. */
  dead?: boolean;
}

/** How a tumbling body is drawn: a clip held at a time, and the body turned head over heels. */
export interface TumblePose {
  clip: string;
  time: number;
  pitch: number;
}

/**
 * A body knocked off its feet: thrown through the air if the blow was hard enough, sliding
 * to a stop, lying there for a while and getting up again. People on the street, workers
 * and the player all fall the same way. The animation library has no clip for any of this,
 * so its death is posed by time for the fall, and the end of its dodge roll for getting up.
 */
export class Tumble {
  stage: 'air' | 'slide' | 'lying' | 'rising' | 'done' = 'slide';
  /** Height of the body above the ground. */
  height = 0;
  /** Seconds since the blow, and since this stage began. */
  time = 0;
  private staged = 0;
  /** Heading that puts the body on its back, falling the way it was hit. */
  readonly heading: number;
  vx: number;
  vz: number;
  private vy: number;
  private readonly flight: number;
  private readonly flips: number;
  /** Rolls over the shoulder, and how long each takes. */
  private readonly rolls: number;
  private readonly rollTime: number;
  private lie: number;
  dead: boolean;
  /** Set for one step when the body meets the ground, with how hard it landed. */
  landed = 0;
  constructor(options: TumbleOptions) {
    this.vx = options.vx;
    this.vz = options.vz;
    this.vy = options.lift ?? 0;
    this.flight = (2 * this.vy) / GRAVITY;
    this.flips = this.flight > 0.45 ? (options.flips ?? 0) : 0;
    this.lie = options.lie ?? 1;
    this.dead = options.dead ?? false;
    this.rolls = options.rolls ?? 0;
    // Fast out of the car, slower as the road takes the speed off.
    this.rollTime = Math.max(0.42, 0.85 - this.speed * 0.02);
    // Struck bodies land on their backs; someone rolling goes head first.
    this.heading = this.rolls
      ? Math.atan2(-options.vx, -options.vz)
      : Math.atan2(options.vx, options.vz);
    if (this.vy > 0) this.stage = 'air';
  }
  /** Off their feet: true until they are up again. */
  get active() {
    return this.stage !== 'done';
  }
  get speed() {
    return Math.hypot(this.vx, this.vz);
  }
  /** Seconds until they are back on their feet, about; a dead body never is. */
  get remaining() {
    if (this.dead) return 999;
    if (this.stage === 'done') return 0;
    if (this.stage === 'rising') return Math.max(0.01, RISE - this.staged);
    return Math.max(0.01, this.lie - (this.stage === 'lying' ? this.staged : 0)) + RISE;
  }
  /** Killed while already down: they stay there. */
  die() {
    this.dead = true;
    if (this.stage === 'rising' || this.stage === 'done') this.enter('lying');
  }
  private enter(stage: Tumble['stage']) {
    this.stage = stage;
    this.staged = 0;
  }
  /** Move the body on by `dt`; `resolve` keeps it out of walls and says whether it hit one. */
  step(dt: number, body: Position2D, resolve?: (body: Position2D) => boolean) {
    this.time += dt;
    this.staged += dt;
    this.landed = 0;
    if (this.vx || this.vz) {
      body.x += this.vx * dt;
      body.z += this.vz * dt;
      if (resolve?.(body)) {
        this.vx *= 0.35;
        this.vz *= 0.35;
      }
    }
    if (this.stage === 'air') {
      this.vy -= GRAVITY * dt;
      this.height += this.vy * dt;
      if (this.height <= 0 && this.vy < 0) {
        this.height = 0;
        this.landed = -this.vy;
        // A hard landing bounces once, lower and slower, before the body slides.
        if (this.vy < -4.5) {
          this.vy *= -0.25;
          this.vx *= 0.6;
          this.vz *= 0.6;
        } else {
          this.vy = 0;
          this.enter('slide');
        }
      }
    } else if (this.stage === 'slide') {
      const speed = this.speed;
      const drag = this.rolls ? 2.5 + speed * 0.75 : 4 + speed * 0.9;
      const slower = Math.max(0, speed - drag * dt);
      const keep = speed > 0 ? slower / speed : 0;
      this.vx *= keep;
      this.vz *= keep;
      if (this.rolls && this.time >= this.rolls * this.rollTime) {
        // Out of a slow car they come up on their feet; out of a fast one, flat first.
        this.vx = this.vz = 0;
        this.enter(this.lie > 0 || this.dead ? 'lying' : 'rising');
      } else if (!this.rolls && slower < 0.05 && this.time > FALL) {
        this.vx = this.vz = 0;
        this.enter('lying');
      }
    } else if (this.stage === 'lying') {
      if (!this.dead && this.staged >= this.lie) this.enter('rising');
    } else if (this.stage === 'rising' && this.staged >= RISE) this.enter('done');
  }
  /** How far over the body is: 0 standing, 1 flat. */
  get fallen() {
    if (this.stage === 'done') return 0;
    if (this.stage === 'rising') return 1 - clamp(this.staged / (RISE * 0.6), 0, 1);
    return clamp(this.time / (this.flight ? 0.3 : FALL), 0, 1);
  }
  pose(out: TumblePose): TumblePose {
    if (this.stage === 'rising') {
      out.clip = 'Roll';
      out.time = 0.72 + clamp(this.staged / RISE, 0, 1) * 0.74;
      out.pitch = 0;
      return out;
    }
    if (this.rolls && this.stage !== 'lying') {
      // Tucked over the shoulder, again and again: the middle of the roll clip, looped.
      const turn = (this.time / this.rollTime) % 1;
      out.clip = 'Roll';
      out.time = 0.24 + turn * 0.5;
      // The clip turns once by itself between those moments.
      out.pitch = 0;
      return out;
    }
    const over = this.fallen;
    out.clip = 'Death01';
    // The clip buckles at the knees for a while first; a body that is struck does not.
    out.time = this.flight ? 0.72 + over * 0.6 : 0.42 + over * 0.95;
    const turn = this.flips ? clamp(this.time / this.flight, 0, 1) : 0;
    out.pitch = this.flips * Math.PI * 2 * turn;
    return out;
  }
}

/** How hard a car at `speed` throws whoever it hits, and how long they stay down. */
export function thrownByCar(speed: number, dx: number, dz: number, dead: boolean): Tumble {
  const v = Math.abs(speed);
  const length = Math.hypot(dx, dz) || 1;
  // The car carries a body along at about three quarters of its own speed.
  const carry = Math.min(20, v * 0.72);
  return new Tumble({
    vx: (dx / length) * carry,
    vz: (dz / length) * carry,
    // A slow bump only knocks people over; from about 25 km/h they come off the ground.
    lift: v < 7 ? 0 : Math.min(7.6, 1.4 + (v - 7) * 0.34),
    flips: v > 24 ? 2 : v > 13 ? 1 : 0,
    lie: v < 7 ? 0.7 + v * 0.12 : Math.min(7, 1.2 + v * 0.22),
    dead,
  });
}

/**
 * Place a body turned head over heels by `pitch`, about its own middle rather than its feet.
 * `fallen` is how far over it already is, since a body on its back has its middle elsewhere.
 */
export function placeBody(
  root: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  angle: number,
  pitch = 0,
  fallen = 0,
) {
  root.rotation.set(pitch, angle, 0, 'YXZ');
  root.position.set(x, y, z);
  if (!pitch) return;
  const up = 0.95 - 0.75 * fallen,
    back = 0.55 * fallen;
  // The middle, turned by the pitch about the side axis, taken from where it was.
  const cos = Math.cos(pitch),
    sin = Math.sin(pitch);
  const dy = up - (up * cos - back * sin),
    dBack = back - (up * sin + back * cos);
  root.position.x += Math.sin(angle) * dBack;
  root.position.y += dy;
  root.position.z += Math.cos(angle) * dBack;
}
