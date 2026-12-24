import type { Character } from '../entities/Character.js';
import type { Walker, Pedestrians } from '../entities/Pedestrians.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { City } from '../world/City.js';
import { angleDelta } from '../core/math.js';
import { FISTS, WEAPONS } from './Weapons.js';
import { MOVES, STRIKE, meleeWeapon } from './Melee.js';

/** How near someone has to be to be taken hold of (m), and how far round from ahead. */
const REACH = 1.9,
  CONE = 0.95;
/** Where they are held: this far in front (m). */
const ARM = 0.78;
/** How long someone can be held before they tear loose (s): fighters sooner. */
const HOLD = 3.4,
  FIGHTER_HOLD = 1.7;
/** How fast someone is thrown (m/s): over the hip, over the back, kicked away. */
const FLING = { toss: 8.4, back: 7.6, shove: 7.2 } as const;

export type Held =
  | { kind: 'walker'; index: number; walker: Walker }
  | { kind: 'agent'; agent: Agent }
  | { kind: 'player'; id: string };
export interface GrappleWorld {
  character: Character;
  crowd: Pedestrians;
  agents: Agents;
  city: City;
  /** Another player near enough to be taken hold of, ahead of this one. */
  player(reach: number, cone: number): { id: string; x: number; z: number } | null;
  throwPlayer(id: string, damage: number, x: number, z: number): void;
  /** They were hurt: a crime, a sound, a jolt. */
  struck(held: Held, heavy: boolean): void;
  /** Hands on somebody. */
  seized(): void;
  /** They tore loose. */
  escaped(): void;
}

/**
 * Taking hold of somebody: F seizes whoever is in arm's reach. Held by the collar they can
 * be kneed (click), thrown over the hip (F), thrown behind (F walking back), or kicked away
 * (Z), and after a few seconds they tear themselves loose.
 */
export class Grapple {
  held: Held | null = null;
  /** Seconds they have been held. */
  private time = 0;
  /** What lands when the move under way reaches its moment. */
  private ending: 'toss' | 'back' | 'shove' | null = null;
  private knees = 0;
  constructor(private readonly world: GrappleWorld) {}
  get active() {
    return !!this.held;
  }
  /** Someone standing in arm's reach ahead, the nearest first. */
  private nearest(): Held | null {
    const { character, crowd, agents } = this.world;
    const at = character.position;
    let best: Held | null = null,
      nearest = REACH;
    const reach = (x: number, z: number, y: number) => {
      const dx = x - at.x,
        dz = z - at.z,
        d = Math.hypot(dx, dz);
      if (d >= nearest || Math.abs(y - (at.y - 0.3)) > 1.2) return false;
      if (Math.abs(angleDelta(character.angle, Math.atan2(-dx, -dz))) > CONE) return false;
      nearest = d;
      return true;
    };
    crowd.walkers.forEach((walker, index) => {
      if (walker.away || walker.health <= 0 || walker.down > 0 || walker.drag) return;
      if (Math.abs(walker.x - at.x) > REACH || Math.abs(walker.z - at.z) > REACH) return;
      if (reach(walker.x, walker.z, crowd.groundUnder(walker)))
        best = { kind: 'walker', index, walker };
    });
    for (const agent of agents.list)
      if (agent.mode !== 'dead' && !agent.tumble && agent.avatar?.root.visible)
        if (reach(agent.position.x, agent.position.z, agent.position.y))
          best = { kind: 'agent', agent };
    const other = this.world.player(nearest, CONE);
    if (other) best = { kind: 'player', id: other.id };
    return best;
  }
  /** F: take hold, or throw whoever is held (`back`: behind, over the shoulder). */
  press(back: boolean) {
    const { character } = this.world;
    const { melee, vitals } = character;
    if (vitals.dead || character.tumble || character.dive || !character.grounded) return false;
    if (this.held) {
      if (melee.busy) return true;
      this.ending = back ? 'back' : 'toss';
      this.spend(melee.start(MOVES[back ? 'suplex' : 'toss'], vitals.stamina));
      return true;
    }
    if (!meleeWeapon(character.arsenal.weapon) || melee.busy || melee.stunned) return false;
    const found = this.nearest();
    this.spend(melee.start(MOVES.grab, vitals.stamina));
    if (!found) return true;
    // Another player, or somebody the server moves, cannot be stood still here: they are
    // seized and thrown in one go.
    this.held = found;
    this.time = this.knees = 0;
    this.ending = null;
    this.world.seized();
    if (found.kind === 'player' || (found.kind === 'agent' && found.agent.link)) {
      this.ending = back ? 'back' : 'toss';
      melee.start(MOVES[back ? 'suplex' : 'toss'], vitals.stamina);
    }
    return true;
  }
  /** Z while holding: a boot in the middle that sends them off. */
  shove() {
    const { melee, vitals } = this.world.character;
    if (!this.held || melee.busy) return !!this.held;
    this.ending = 'shove';
    this.spend(melee.start(MOVES.frontkick, vitals.stamina));
    return true;
  }
  /** A click while holding: a knee. */
  strike() {
    const { melee, vitals } = this.world.character;
    if (!this.held || melee.busy) return;
    this.ending = null;
    this.spend(melee.start(MOVES.knee, vitals.stamina));
  }
  private spend(cost: number) {
    const { vitals } = this.world.character;
    vitals.stamina = Math.max(0, vitals.stamina - cost);
  }
  /** Let go: knocked over, getting into a car, dead. */
  release() {
    const { held } = this;
    if (!held) return;
    if (held.kind === 'walker') held.walker.grasp = null;
    else if (held.kind === 'agent') held.agent.grasp = null;
    this.held = null;
    this.ending = null;
  }
  private hurt(damage: number, dx: number, dz: number, fling: number) {
    const { held } = this;
    if (!held) return;
    if (held.kind === 'walker')
      this.world.crowd.hit(held.index, damage, dx * 4, dz * 4, false, fling);
    else if (held.kind === 'agent')
      this.world.agents.hit(held.agent, damage, dx * 4, dz * 4, fling);
    else this.world.throwPlayer(held.id, damage, dx * fling, dz * fling);
    this.world.struck(held, fling > 0);
  }
  /** After the player has moved: hold them in place, and land whatever is under way. */
  update(dt: number) {
    const { held } = this;
    if (!held) return;
    const { character, city } = this.world;
    const { melee } = character;
    if (character.vitals.dead || character.tumble || !character.grounded) return this.release();
    const alive =
      held.kind === 'walker'
        ? held.walker.health > 0 && !held.walker.tumble
        : held.kind === 'agent'
          ? held.agent.mode !== 'dead' && !held.agent.tumble
          : true;
    if (!alive) return this.release();
    this.time += dt;
    const ahead = { x: -Math.sin(character.angle), z: -Math.cos(character.angle) };
    if (character.meleeEvents & STRIKE) {
      const base = WEAPONS[FISTS]!.damage;
      if (this.ending) {
        const way = this.ending === 'back' ? -1 : 1;
        const move =
          MOVES[this.ending === 'back' ? 'suplex' : this.ending === 'shove' ? 'frontkick' : 'toss'];
        const fling = FLING[this.ending];
        const { x, z } = character.position;
        // Over the back, they come down behind.
        if (way < 0 && held.kind !== 'player') {
          const to = { x: x + ahead.x * way * 0.9, z: z + ahead.z * way * 0.9 };
          city.resolve(to, 0.4, 0, 0, character.position.y - 0.3);
          if (held.kind === 'walker') Object.assign(held.walker, to);
          else held.agent.position.set(to.x, held.agent.position.y, to.z);
        }
        if (held.kind === 'walker') held.walker.grasp = null;
        else if (held.kind === 'agent') held.agent.grasp = null;
        this.hurt(base * move.damage * melee.power, ahead.x * way, ahead.z * way, fling);
        this.held = null;
        this.ending = null;
        return;
      }
      if (melee.move?.name === 'knee' || character.meleeMove?.name === 'knee') {
        this.knees++;
        // The fourth knee drops them.
        const last = this.knees >= 4;
        this.hurt(base * MOVES.knee.damage * melee.power, ahead.x, ahead.z, last ? 4 : 0);
        if (last) return this.release();
      }
    }
    const strong = held.kind === 'agent' && held.agent.armed;
    if (!this.ending && this.time > (strong ? FIGHTER_HOLD : HOLD)) {
      this.release();
      melee.stagger('Hit_Chest');
      this.world.escaped();
      return;
    }
    if (!melee.busy) melee.start(MOVES.clinch, 100);
    const spot = {
      x: character.position.x + ahead.x * ARM,
      z: character.position.z + ahead.z * ARM,
    };
    // Facing whoever has them.
    const pose = { ...spot, angle: character.angle + Math.PI };
    if (held.kind === 'walker') held.walker.grasp = pose;
    else if (held.kind === 'agent') held.agent.grasp = pose;
  }
}
export type HeldAt = { x: number; z: number; angle: number };
