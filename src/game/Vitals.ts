import { clamp } from '../core/math.js';

/**
 * What hurt the player. Falls bypass body armor; everything else is absorbed first.
 * `melee` is a blow at arm's length (a blade, a fist, claws), which a guard can stop.
 */
export type DamageKind = 'attack' | 'melee' | 'fall' | 'struck' | 'explosion';
/** Where a blow came from, when known. */
export interface DamageSource {
  x: number;
  z: number;
}
/** Simulation-time health, armor, immunity and stamina; pause freezes every timer. */
export class Vitals {
  health = 100;
  armor = 0;
  stamina = 100;
  immunity = 0;
  exhausted = false;
  /** Seconds since damage was last taken, for the HUD's damage flash. */
  hurt = 99;
  lastDamage: DamageKind | null = null;
  get dead() {
    return this.health <= 0;
  }
  /** How much of a blow gets through a guard or a dodge; unset, all of it does. */
  shield: ((amount: number, kind: DamageKind, from?: DamageSource) => number) | null = null;
  /** Told about each blow that got through, after it is taken. */
  onHurt: ((amount: number, kind: DamageKind) => void) | null = null;
  damage(amount: number, kind: DamageKind = 'attack', from?: DamageSource) {
    if (this.dead || this.immunity > 0 || !(amount > 0)) return false;
    if (this.shield) amount = this.shield(amount, kind, from);
    if (!(amount > 0)) return false;
    if (this.armor > 0 && kind !== 'fall') {
      const absorbed = Math.min(this.armor, amount * 0.7);
      this.armor -= absorbed;
      amount -= absorbed;
    }
    this.health = clamp(this.health - amount, 0, 100);
    this.immunity = 0.65;
    this.hurt = 0;
    this.lastDamage = kind;
    this.onHurt?.(amount, kind);
    return true;
  }
  /** `rate`: stamina gained each second, when something other than walking sets it (climbing). */
  update(dt: number, sprinting: boolean, rate = sprinting ? -23 : 17) {
    this.immunity = Math.max(0, this.immunity - dt);
    this.hurt += dt;
    if (this.dead) return;
    this.stamina = clamp(this.stamina + rate * dt, 0, 100);
    if (this.stamina === 0) this.exhausted = true;
    if (this.stamina >= 25) this.exhausted = false;
  }
  restore() {
    this.health = this.stamina = 100;
    this.armor = 0;
    this.exhausted = false;
    this.immunity = 3;
  }
}
export const impactDamage = (speed: number) => Math.max(0, Math.abs(speed) - 2) * 6;
