import { angleDelta } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import { CHARGE, Melee, STRIKE, STYLES, WHOOSH } from './Melee.js';
import type { DamageSource } from './Vitals.js';
import { WEAPONS } from './Weapons.js';
import type { PlayerInfo, PlayerState } from '../../shared/protocol.js';
import { RING, RING_SWORD } from '../../shared/duel.js';

/** The keeper of the ring, who spars with anyone playing alone. */
export const MASTER: PlayerInfo = {
  id: 'ring-master',
  name: 'Ines, Ringkeeper',
  appearance: {
    body: 'female',
    complexion: 'dark',
    hair: 'buns',
    hairColor: 'black',
    beard: false,
    outfit: 'warden',
  },
  passive: false,
  voice: false,
};
/** Who she fights, as she sees them. */
export interface Foe extends Position2D {
  y: number;
  angle: number;
  melee: Melee;
  down: boolean;
}
export interface SparringHooks {
  /** Her blow lands on the player. */
  hit(damage: number, from: DamageSource): void;
  /** She turned the player's blow aside in time. */
  parried(): void;
  blocked(broken: boolean): void;
  swing(heavy: boolean): void;
}
/** How wide someone is to a blade (m). */
const BODY = 0.3;
const WALK = 2.1,
  CLOSE = 3.6,
  WEAPON = WEAPONS[RING_SWORD]!;

/**
 * A fencer the game plays: she keeps her distance, circles, comes in with combos and
 * wound-up blows, guards when she sees one coming, and gets better each round. She fights
 * with the same moves, stamina and guard as a player (`Melee`).
 */
export class Sparring {
  readonly position = { x: 0, y: 0, z: 0 };
  readonly melee = new Melee();
  angle = 0;
  health = 100;
  private stamina = 100;
  private speed = 0;
  private immunity = 0;
  /** What she is about, and for how long yet. */
  private plan: 'circle' | 'press' | 'charge' | 'guard' | 'back' = 'circle';
  private timer = 0;
  private side = 1;
  private blows = 0;
  private noticed = -1;
  /** 0 (gentle) to 1 (hard). */
  skill = 0.3;
  constructor(
    private readonly hooks: SparringHooks,
    private readonly random: () => number = Math.random,
  ) {}
  get down() {
    return this.health <= 0;
  }
  place(at: { x: number; z: number; angle: number }, y: number) {
    Object.assign(this.position, { x: at.x, y, z: at.z });
    this.angle = at.angle;
    this.health = this.stamina = 100;
    this.melee.reset();
    this.plan = 'circle';
    this.timer = 0.4;
  }
  update(dt: number, foe: Foe, live: boolean) {
    const { melee } = this;
    this.immunity = Math.max(0, this.immunity - dt);
    this.speed = 0;
    if (this.down || !live) {
      melee.guarding = false;
      melee.update(dt, WEAPON, this.stamina, () => undefined);
      return;
    }
    this.stamina = Math.min(100, this.stamina + 15 * dt);
    const dx = foe.x - this.position.x,
      dz = foe.z - this.position.z;
    const distance = Math.hypot(dx, dz) || 1;
    const toward = Math.atan2(-dx, -dz);
    const free = !melee.busy && !melee.stunned;
    // She turns with them between blows, and hardly at all in the middle of one.
    this.angle += angleDelta(this.angle, toward) * Math.min(1, dt * (free ? 9 : 2.2));
    this.timer -= dt;
    this.notice(foe, distance);
    if (this.timer <= 0 && free) this.decide(distance);
    melee.guarding = this.plan === 'guard' && free && !melee.broken;
    let ahead = 0,
      across = 0;
    if (free || melee.charge !== null) {
      const want = this.plan === 'back' ? 5 : this.plan === 'circle' ? CLOSE : 1.9;
      ahead = Math.max(-1, Math.min(1, (distance - want) * 1.4));
      if (this.plan === 'circle' || this.plan === 'guard') across = this.side * 0.6;
    }
    if (this.plan === 'press' && free && distance < 2.7) {
      this.spend(melee.attack(WEAPON, this.stamina) ?? 0);
      this.blows--;
    } else if (this.plan === 'press' && melee.busy && this.blows > 0 && melee.struck) {
      melee.attack(WEAPON, this.stamina);
      this.blows--;
    }
    if (this.plan === 'charge') {
      // Held to the bright part of the bar when she is good, short of it when she is not.
      const ripe = CHARGE.perfect[0] - 0.25 + this.skill * 0.35;
      const hold = melee.charge === null ? !melee.busy : melee.charge < ripe || distance > 3.2;
      this.spend(melee.hold(hold && this.timer > 0, dt, WEAPON, this.stamina));
      if (!hold) this.plan = 'circle';
    }
    const pace = WALK * (melee.guarding || melee.charge !== null ? 0.6 : 1);
    const fx = dx / distance,
      fz = dz / distance;
    let vx = (fx * ahead - fz * across) * pace,
      vz = (fz * ahead + fx * across) * pace;
    if (melee.rolling) {
      vx = melee.rollDirection.x * melee.rollSpeed;
      vz = melee.rollDirection.z * melee.rollSpeed;
    } else if (melee.windingUp && distance > 1.7) {
      vx = fx * melee.move!.lunge;
      vz = fz * melee.move!.lunge;
    }
    this.position.x += vx * dt;
    this.position.z += vz * dt;
    this.speed = Math.hypot(vx, vz) * (ahead < -0.2 ? -1 : 1);
    this.stayIn(foe);
    const move = melee.move;
    const events = melee.update(dt, WEAPON, this.stamina, (cost) => this.spend(cost));
    if (events & WHOOSH) this.hooks.swing(!!move?.heavy);
    if (!move || !(events & STRIKE)) return;
    const reach = (move.bare ? 1.5 : WEAPON.range) + move.reach + BODY;
    const off = Math.abs(angleDelta(this.angle, toward));
    if (distance > reach || off > move.arc + 0.35 || foe.y - this.position.y > 1.6) return;
    const damage = (move.bare ? 24 : WEAPON.damage) * move.damage * melee.power;
    melee.hitStop = 0.08;
    this.hooks.hit(damage, {
      x: this.position.x,
      z: this.position.z,
      ...(move.bare ? { kick: true } : {}),
    });
  }
  private spend(cost: number) {
    this.stamina = Math.max(0, this.stamina - cost);
  }
  /** A blow on its way: once for each, she sees it or she does not. */
  private notice(foe: Foe, distance: number) {
    const { melee } = foe;
    if (!melee.windingUp && melee.charge === null) return;
    if (distance > 4.4 || this.noticed === melee.count) return;
    this.noticed = melee.count;
    if (this.melee.busy || this.melee.stunned) return;
    const luck = this.random();
    if (luck < 0.2 + this.skill * 0.4) {
      this.plan = 'guard';
      this.timer = 0.5 + this.random() * 0.5;
    } else if (luck < 0.35 + this.skill * 0.45 && this.stamina > 40) {
      const away = Math.atan2(this.position.x - foe.x, this.position.z - foe.z);
      const turn = away + this.side * 1.1;
      this.spend(this.melee.roll(Math.sin(turn), Math.cos(turn), this.stamina));
      this.plan = 'circle';
      this.timer = 0.6;
    }
  }
  private decide(distance: number) {
    const luck = this.random();
    if (this.random() < 0.4) this.side *= -1;
    if (this.stamina < 25) {
      this.plan = 'back';
      this.timer = 1.4;
    } else if (this.melee.opening > 0 || luck < 0.4 + this.skill * 0.25) {
      this.plan = 'press';
      this.blows = 1 + Math.floor(this.random() * (1.4 + this.skill * 2.6));
      this.timer = 2.2;
    } else if (luck < 0.6 + this.skill * 0.2) {
      this.plan = 'charge';
      this.timer = 2.4;
    } else if (distance < 2.6 && luck < 0.8) {
      this.spend(this.melee.kick(this.stamina, false));
      this.plan = 'circle';
      this.timer = 0.9;
    } else {
      this.plan = 'circle';
      this.timer = 0.5 + this.random() * (1.5 - this.skill);
    }
  }
  /** Inside the ropes, and not inside the other fighter. */
  private stayIn(foe: Foe) {
    const p = this.position;
    const dx = p.x - foe.x,
      dz = p.z - foe.z;
    const apart = Math.hypot(dx, dz);
    if (apart < 0.8 && Math.abs(foe.y - p.y) < 1.4) {
      p.x = foe.x + (dx / (apart || 1)) * 0.8;
      p.z = foe.z + (dz / (apart || 1)) * 0.8;
    }
    const rx = p.x - RING.x,
      rz = p.z - RING.z;
    const out = Math.hypot(rx, rz),
      most = RING.radius - 0.8;
    if (out > most) {
      p.x = RING.x + (rx / out) * most;
      p.z = RING.z + (rz / out) * most;
    }
  }
  /** The player's blow reaches her. */
  struck(damage: number, from: Position2D) {
    const { melee } = this;
    if (this.down || this.immunity > 0 || melee.evading) return;
    const facing = Math.atan2(-(from.x - this.position.x), -(from.z - this.position.z));
    if (melee.guarding && Math.abs(angleDelta(this.angle, facing)) < 1.4) {
      if (melee.parrying) {
        melee.parried();
        this.plan = 'press';
        this.blows = 1;
        this.timer = 1;
        return this.hooks.parried();
      }
      const cost = damage * 0.6;
      const broken = this.stamina < cost;
      this.stamina = Math.max(0, this.stamina - cost);
      if (broken) melee.broken = 1.2;
      this.hooks.blocked(broken);
      damage *= broken ? 0.7 : 0.15;
    } else if (damage >= 12) melee.stagger(this.random() < 0.5 ? 'Hit_Chest' : 'Hit_Head');
    this.health = Math.max(0, this.health - damage * 0.5);
    this.immunity = 0.45;
  }
  /** Her own blow was parried. */
  rebuffed() {
    this.melee.rebuffed();
    this.plan = 'back';
    this.timer = 0.8;
  }
  nextStyle() {
    this.melee.style = (this.melee.style + 1) % STYLES.length;
  }
  state(): PlayerState {
    const { melee } = this;
    const move = melee.snapshot(WEAPON);
    return {
      ...this.position,
      angle: this.angle,
      speed: this.speed,
      weapon: RING_SWORD,
      aiming: false,
      dead: false,
      health: this.health,
      wanted: 0,
      ...(move ? { move } : {}),
      ...(melee.guarding ? { guard: true } : {}),
      ...(this.down ? { emote: 'kneel' } : { ready: true }),
    };
  }
}
