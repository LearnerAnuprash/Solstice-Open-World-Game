import * as THREE from 'three';
import type { Footprint } from '../core/Footprint.js';
import { clamp, damp, forward } from '../core/math.js';
import type { Controls } from '../core/types.js';
import { terrainHeight } from '../world/Terrain.js';
import type { Vehicle, VehicleWorld } from './Vehicle.js';

/** Nobody climbs higher than this over the sea (m). */
export const CEILING = 620;
/** Hitting something slower than this only scrapes the paint (m/s). */
const SCRAPE = 3.5;
/** Engine and rotor speeds that let go of the ground. */
const LIFTOFF = 0.94;

/** What an aircraft's own player's game shares, for others to see it as it is. */
export interface Attitude {
  pitch: number;
  roll: number;
  power: number;
}

/**
 * What every flying machine has: an attitude, engine power, a hull that takes damage, and
 * contact with the ground, the sea and buildings. Kinds of aircraft add how they fly.
 *
 * Pitch is positive nose up and roll positive banking left, as `mesh.rotation` has them.
 * The vehicle keeps position, heading (`angle`), `velocity` along the ground and
 * `verticalSpeed`, so everything that reads a car's reads an aircraft's too.
 */
export abstract class Aircraft {
  pitch = 0;
  roll = 0;
  /** The engine and rotor or propellers, 0 stopped to 1 at flying speed. */
  power = 0;
  /** The hull, 100 to 0: with none left the engine quits. */
  condition = 100;
  grounded = true;
  /** Came down in the sea. */
  ditched = false;
  /** Struck hard enough, or came down broken: the game blows it up. */
  wrecked = false;
  /** Height over whatever is below (m), as of the last update. */
  height = 0;
  /** The yaw rate, for smooth pedals. */
  protected turn = 0;
  /** How far behind the origin the hull's middle is. */
  readonly centre: number = 0;
  protected readonly rise: number = 3.2;
  private readonly hull: Footprint = { x: 0, z: 0, angle: 0, halfLength: 0, halfWidth: 0 };
  protected readonly lastControls = { throttle: 0, steer: 0, slide: 0, lift: 0 };
  constructor(protected readonly vehicle: Vehicle) {}

  /** Set the forces for this step: attitude, velocity and vertical speed. */
  protected abstract steer(dt: number, input: Controls): void;
  /** How it stands and rolls once it is down. */
  protected abstract taxi(dt: number, input: Controls): void;
  /** Half the width that hits things in the air (rotor or wings), and on the ground. */
  protected abstract span(): number;
  /** Move the visible parts. */
  abstract animate(dt: number): void;
  /** A marker's place in the body's frame. */
  abstract point(name: string, target: THREE.Vector3): THREE.Vector3;

  attitude(): Attitude {
    const r = (n: number) => Math.round(n * 1000) / 1000;
    return { pitch: r(this.pitch), roll: r(this.roll), power: r(this.power) };
  }
  /** Fresh from the hangar. */
  reset() {
    this.pitch = this.roll = this.power = this.turn = 0;
    this.condition = 100;
    this.grounded = true;
    this.ditched = this.wrecked = false;
  }
  damage(amount: number) {
    this.condition = Math.max(0, this.condition - amount);
  }
  /** One step of flight. True when it struck a building, a tree or the ground hard. */
  fly(dt: number, input: Controls, world: VehicleWorld) {
    const v = this.vehicle;
    const deck = (x: number, z: number) =>
      world.deckAt?.(x, z, v.position.y) ??
      world.groundAt?.(x, z, v.position.y) ??
      terrainHeight(x, z);
    const alive = this.condition > 0 && !input.idle;
    this.power = clamp(
      this.power + (alive ? dt / this.warmup : -dt / (this.condition > 0 ? 7 : 2.5)),
      0,
      1,
    );
    this.lastControls.throttle = input.throttle;
    this.lastControls.steer = input.steer;
    this.lastControls.slide = input.slide ?? 0;
    this.lastControls.lift = this.lift(input);
    if (this.grounded) this.taxi(dt, input);
    else this.steer(dt, input);
    if (v.position.y > CEILING) v.verticalSpeed = Math.min(v.verticalSpeed, 0);
    v.angle += this.turn * dt;
    v.position.x += v.velocity.x * dt;
    v.position.z += v.velocity.y * dt;
    if (!this.grounded) v.position.y += v.verticalSpeed * dt;
    const struck = this.strike(world);
    const floor = deck(v.position.x, v.position.z) + 0.05;
    const hard = this.touch(dt, floor, deck, world);
    this.height = Math.max(0, v.position.y - floor);
    const f = forward(v.angle);
    const along = v.velocity.x * f.x + v.velocity.y * f.z;
    v.speed = v.velocity.length() * (along < 0 ? -1 : 1);
    v.airborne = !this.grounded;
    v.steering = damp(v.steering, input.steer, 6, dt);
    this.pose();
    this.animate(dt);
    return struck || hard;
  }
  /** Seconds from cold to flying. */
  protected readonly warmup: number = 3.2;
  /** How hard it is working, 0 to 1, for its sound. */
  effort() {
    return clamp(
      0.35 + Math.abs(this.pitch) + Math.max(0, this.vehicle.verticalSpeed) * 0.05,
      0,
      1,
    );
  }
  /** One line for the HUD: how high, climbing or sinking, and what is left of the hull. */
  status() {
    if (!this.ready && this.grounded) return `ENGINE ${Math.round(this.power * 100)}%`;
    const climb = this.vehicle.verticalSpeed;
    const way = climb > 0.7 ? '▲' : climb < -0.7 ? '▼' : '·';
    return `ALT ${Math.round(this.vehicle.position.y)} M ${way} HULL ${Math.round(this.condition)}%`;
  }
  /** Up (1) and down (−1). */
  protected lift(input: Controls) {
    return Number(input.brake) - Number(input.boost);
  }
  get ready() {
    return this.power >= LIFTOFF;
  }
  /** Put the model where the numbers say. */
  pose() {
    this.vehicle.mesh.rotation.set(this.pitch, this.vehicle.angle, this.roll, 'YXZ');
  }
  /** Walls, trees and the edge of the world: pushed out, thrown back and hurt. */
  private strike(world: VehicleWorld) {
    if (!world.resolveHull) return false;
    const v = this.vehicle,
      { hull } = this;
    const f = forward(v.angle);
    hull.angle = v.angle;
    hull.x = v.position.x - f.x * this.centre;
    hull.z = v.position.z - f.z * this.centre;
    hull.halfLength = v.length / 2;
    hull.halfWidth = this.span();
    const x = hull.x,
      z = hull.z;
    if (!world.resolveHull(hull, v.position.y + (this.grounded ? 0 : 0.2), this.rise)) return false;
    const dx = hull.x - x,
      dz = hull.z - z,
      push = Math.hypot(dx, dz);
    if (push < 1e-6) return false;
    v.position.x += dx;
    v.position.z += dz;
    const into = -(v.velocity.x * dx + v.velocity.y * dz) / push;
    if (into <= 0) return false;
    v.velocity.x += (dx / push) * into * 1.35;
    v.velocity.y += (dz / push) * into * 1.35;
    return this.hurt(into);
  }
  /** Take a blow at this speed; true if it was more than a scrape. */
  protected hurt(speed: number) {
    if (speed <= SCRAPE) return false;
    this.damage((speed - SCRAPE) * 5.5);
    if (this.condition <= 0 && speed > 9) this.wrecked = true;
    return true;
  }
  private touch(
    dt: number,
    floor: number,
    deck: (x: number, z: number) => number,
    world: VehicleWorld,
  ) {
    const v = this.vehicle;
    if (this.grounded) {
      // Rolled or pushed off an edge.
      if (floor < v.position.y - 0.9) {
        this.grounded = false;
        return false;
      }
      v.position.y = floor;
      v.verticalSpeed = 0;
      this.settle(dt, deck);
      return false;
    }
    if (v.position.y > floor) return false;
    v.position.y = floor;
    // How hard into the slope that is there.
    const nx = (deck(v.position.x - 2, v.position.z) - deck(v.position.x + 2, v.position.z)) / 4,
      nz = (deck(v.position.x, v.position.z - 2) - deck(v.position.x, v.position.z + 2)) / 4;
    const steep = Math.abs(nx) + Math.abs(nz) > 3;
    const size = steep ? 1 : Math.hypot(nx, 1, nz);
    const n = steep ? { x: 0, y: 1, z: 0 } : { x: nx / size, y: 1 / size, z: nz / size };
    const into = -(v.velocity.x * n.x + v.verticalSpeed * n.y + v.velocity.y * n.z);
    if (world.sea?.(v.position.x, v.position.z) !== undefined) {
      this.ditched = true;
      this.damage(100);
    }
    v.landingImpact = Math.max(0, into);
    const hard = this.landing(into);
    if (into > 0) {
      v.velocity.x += n.x * into;
      v.velocity.y += n.z * into;
      v.verticalSpeed += n.y * into;
    }
    if (this.condition <= 0) {
      this.wrecked = !this.ditched;
      this.grounded = true;
      v.velocity.set(0, 0);
      v.verticalSpeed = 0;
    } else if (this.settles()) {
      this.grounded = true;
      v.verticalSpeed = 0;
    }
    return hard;
  }
  /** Touching down at this speed into the ground; true if it hurt. */
  protected landing(into: number) {
    return this.hurt(into);
  }
  /** Whether a touch is a landing, rather than a skip. */
  protected settles() {
    return true;
  }
  /** Lie along the ground it stands on. */
  protected settle(dt: number, deck: (x: number, z: number) => number) {
    const v = this.vehicle,
      f = forward(v.angle),
      { x, z } = v.position;
    const c = Math.cos(v.angle),
      s = Math.sin(v.angle);
    const pitch = Math.atan(
        (deck(x + f.x * 1.6, z + f.z * 1.6) - deck(x - f.x * 1.6, z - f.z * 1.6)) / 3.2,
      ),
      roll = Math.atan((deck(x + c, z - s) - deck(x - c, z + s)) / 2);
    this.pitch = damp(this.pitch, clamp(pitch, -0.5, 0.5), 9, dt);
    this.roll = damp(this.roll, clamp(roll, -0.5, 0.5), 9, dt);
  }
}
