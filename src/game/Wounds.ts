import type * as THREE from 'three';
import { clamp } from '../core/math.js';
import type { Blood } from '../rendering/Blood.js';
import type { AudioEngine } from './AudioEngine.js';

/** What did it: the sound and the pattern of the blood are different for each. */
export type WoundCause = 'blade' | 'fist' | 'bullet';
/** A body on its way to the ground. */
export interface Falling {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** It has come to rest. */
  readonly still: boolean;
}

/** Beyond this many meters from the player nobody hears or sees a wound. */
const EARSHOT = 90;

/**
 * What a blow, a bullet or a car does to a body, for the eyes and ears: blood thrown the way
 * the blow was going, the sound of it, and a pool under whoever does not get up.
 */
export class Wounds {
  /** What the player is hitting people with just now; anyone else's hits are bullets. */
  cause: WoundCause = 'bullet';
  private readonly falling: { body: () => Falling; time: number; rest: (at: Falling) => void }[] =
    [];
  constructor(
    private readonly blood: Blood,
    private readonly audio: AudioEngine,
    private readonly ear: () => THREE.Vector3,
  ) {}
  /** How loud something at (x, z) is to the player, 0 to 1. */
  private volume(x: number, z: number) {
    const ear = this.ear();
    return clamp(1 - Math.hypot(x - ear.x, z - ear.z) / EARSHOT, 0, 1);
  }
  /**
   * Someone whose feet are at (x, y, z) was hurt by a blow travelling along (dx, dz);
   * `fling` is the speed of the car or blast that threw them, if one did.
   */
  wound(
    x: number,
    y: number,
    z: number,
    damage: number,
    dx: number,
    dz: number,
    fling = 0,
    cause = this.cause,
  ) {
    const volume = this.volume(x, z);
    if (!volume) return;
    if (fling) {
      this.audio.runOver(fling, volume);
      // A nudge bruises; it takes some speed to draw blood.
      const force = clamp((fling - 4) / 16, 0, 1);
      if (!force) return;
      this.blood.spray(x, y + 0.9, z, dx, dz, 0.4 + force * 1.6, 0.8);
      this.blood.splash(x, y, z, 0.3 + force * 0.9, Math.atan2(dx, dz), 1 + force * 1.4);
      return;
    }
    if (cause === 'fist') {
      this.audio.impact('body');
      this.blood.spray(x, y + 1.5, z, dx, dz, clamp(damage / 60, 0.1, 0.5), 0.4);
      return;
    }
    if (cause === 'blade') this.audio.slice(volume);
    this.blood.spray(
      x,
      y + 1.15,
      z,
      dx,
      dz,
      clamp(damage / (cause === 'blade' ? 40 : 45), 0.3, 2),
      cause === 'blade' ? 0.9 : 0.35,
    );
  }
  /** A thrown body met the ground at `speed`. */
  landed(x: number, y: number, z: number, speed: number, bloody = true) {
    const volume = this.volume(x, z);
    if (!volume) return;
    this.audio.bodyFall(speed, volume);
    if (bloody) this.blood.splash(x, y, z, clamp(speed / 9, 0.25, 0.9));
  }
  /** Someone died: once the body lies still, blood pools under it and `rest` is told. */
  died(body: () => Falling, rest: (at: Falling) => void = () => undefined) {
    this.falling.push({ body, time: 0, rest });
  }
  update(dt: number) {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const item = this.falling[i];
      item.time += dt;
      const at = item.body();
      if (item.time < 0.5 || (!at.still && item.time < 5)) continue;
      this.falling.splice(i, 1);
      this.blood.pool(at.x, at.y, at.z, 0.9 + Math.random() * 0.5);
      item.rest(at);
    }
    this.blood.update(dt);
  }
}
