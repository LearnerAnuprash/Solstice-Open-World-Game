import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';

/** Falling faster than this with this much air below, the body stretches out to fly (m/s, m). */
export const FREEFALL = -13,
  ROOM = 16;
/** The least height worth opening a canopy at (m). */
export const LOWEST = 14;
const TERMINAL = 54;

/** What the player asks for while falling. */
export interface DiveControls {
  /** 1 forward (faster, steeper), −1 back (slower, flatter). */
  throttle: number;
  steer: number;
}

/**
 * Someone falling through the air: flat out in free fall, steering a little, then under a
 * canopy that glides forward and turns with the toggles, and can be flared for a soft
 * landing. The caller owns the position; this moves it and says how the body lies.
 */
export class Skydive {
  /** The canopy: 0 packed, 1 open. */
  open = 0;
  opening = false;
  pitch = 0;
  roll = 0;
  time = 0;
  private turn = 0;
  private forward: number;
  private readonly drift: THREE.Vector2;
  constructor(vx: number, vz: number) {
    this.drift = new THREE.Vector2(vx, vz);
    this.forward = 0;
  }
  pull() {
    if (this.opening) return false;
    this.opening = true;
    return true;
  }
  /** One step. `body.fall` is the vertical speed, negative going down. */
  step(
    dt: number,
    body: { position: THREE.Vector3; angle: number; fall: number },
    input: DiveControls,
    view: number,
  ) {
    this.time += dt;
    const ahead = clamp(input.throttle, -1, 1),
      steer = clamp(input.steer, -1, 1);
    if (this.opening) {
      this.open = Math.min(1, this.open + dt / 0.9);
      const o = this.open;
      // Hands off, it flies more than three metres on for each one down.
      const sink = ahead > 0 ? 8.5 : ahead < 0 ? 3.2 : 3.6;
      body.fall = damp(body.fall, -sink, 0.6 + o * 3.4, dt);
      this.forward = damp(this.forward, ahead > 0 ? 14 : ahead < 0 ? 4.5 : 12.5, 1.4, dt);
      this.turn = damp(this.turn, steer * 1.25, 3.5, dt);
      body.angle += this.turn * dt * o;
      this.pitch = damp(this.pitch, ahead > 0 ? 0.16 : ahead < 0 ? -0.14 : 0, 3, dt);
      this.roll = damp(this.roll, this.turn * 0.42, 4, dt);
    } else {
      body.fall = Math.max(
        body.fall - 19 * dt,
        damp(body.fall, ahead > 0 ? -TERMINAL - 12 : -TERMINAL, 0.7, dt) - 6 * dt,
      );
      body.fall = Math.max(body.fall, ahead > 0 ? -TERMINAL - 12 : -TERMINAL);
      // The body turns to where the player looks, and tracks forward head down.
      const off = Math.atan2(Math.sin(view - body.angle), Math.cos(view - body.angle));
      body.angle += off * (1 - Math.exp(-dt * 2.2));
      this.forward = damp(this.forward, ahead > 0 ? 24 : ahead < 0 ? 0 : 9, 1.1, dt);
      this.pitch = damp(this.pitch, ahead > 0 ? 0.42 : 0, 2.5, dt);
      this.roll = damp(this.roll, clamp(off, -1, 1) * 0.5 + steer * 0.35, 3, dt);
      const side = -steer * 9;
      body.position.x += Math.cos(body.angle) * side * dt;
      body.position.z -= Math.sin(body.angle) * side * dt;
    }
    // Whatever speed they left with blows away.
    this.drift.multiplyScalar(Math.exp(-dt * (0.35 + this.open * 1.6)));
    body.position.x += (this.drift.x - Math.sin(body.angle) * this.forward) * dt;
    body.position.z += (this.drift.y - Math.cos(body.angle) * this.forward) * dt;
    body.position.y += body.fall * dt;
  }
}
