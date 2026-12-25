import * as THREE from 'three';
import type { Agent, Agents } from '../entities/Agents.js';
import type { City } from '../world/City.js';
import {
  GUNMAN_AGENT,
  GUNMAN_FIELDS,
  GUNMAN_GUARD,
  GUNMAN_KING,
  GUNMAN_MERC,
  GUNMAN_VIP,
} from '../../shared/npcs.js';
import { UNIFORMS, type OutfitStyle } from '../../shared/outfits.js';
import type { Appearance } from '../core/Appearance.js';

/** Who the server's people are to the rest of the game. */
export const GUARD_TAG = 'bank',
  KING_TAG = 'kings',
  /** Someone a mission brought: nobody calls the police over them. */
  MISSION_TAG = 'mission';
/** Dyes for the coats of several men who otherwise look alike, in the order of their looks. */
export const COATS = [0xb3202c, 0x2f6fd0, 0x2f9a4f, 0xe0b020, 0xf4f1ea] as const;
const STATESMAN: Appearance = {
  body: 'male',
  complexion: 'light',
  hair: 'parted',
  hairColor: 'silver',
  beard: false,
  outfit: 'labcoat',
};
/** How the Kings wear their purple. */
const COLORS: readonly OutfitStyle[] = [UNIFORMS.gang, UNIFORMS.gangShirt, UNIFORMS.gangHood];
const KINDS: Record<
  number,
  { role: 'gang' | 'guard' | 'banker'; name: string; tag: string; outfit?: OutfitStyle }
> = {
  [GUNMAN_GUARD]: { role: 'guard', name: 'GUARD', tag: GUARD_TAG },
  [GUNMAN_KING]: { role: 'gang', name: 'PURPLE KING', tag: KING_TAG },
  [GUNMAN_MERC]: { role: 'gang', name: 'MERCENARY', tag: MISSION_TAG, outfit: UNIFORMS.merc },
  [GUNMAN_AGENT]: { role: 'guard', name: 'AGENT', tag: MISSION_TAG, outfit: UNIFORMS.agent },
  [GUNMAN_VIP]: { role: 'banker', name: 'PRESIDENT VOSS', tag: MISSION_TAG },
};

/**
 * The bank's guards and the Purple Kings as the server runs them: this draws each where the
 * server has them and sends it the damage this player does. Everyone sees the same people,
 * aiming at the same targets, and they fall for everyone at once.
 */
export class Gunmen {
  private readonly men = new Map<number, Agent>();
  constructor(
    private readonly agents: Agents,
    private readonly city: City,
    private readonly hurt: (id: number, damage: number) => void,
  ) {}
  /** The server's gunmen near this player (GUNMAN_FIELDS numbers each). */
  report(rows: readonly number[]) {
    const seen = new Set<number>();
    for (let k = 0; k + GUNMAN_FIELDS <= rows.length; k += GUNMAN_FIELDS) {
      const [id, kind, x, z, angle, speed, health, gun, fighting, floor, look] = rows.slice(
        k,
        k + GUNMAN_FIELDS,
      );
      seen.add(id);
      let agent = this.men.get(id);
      if (!agent) {
        const { outfit, ...who } = KINDS[kind] ?? KINDS[GUNMAN_GUARD];
        const vip = kind === GUNMAN_VIP;
        const dress = vip
          ? {
              appearance: STATESMAN,
              outfit: {
                parts: UNIFORMS.doctor.parts,
                peasant: UNIFORMS.doctor.peasant,
                tint: COATS[look % COATS.length],
              },
            }
          : kind === GUNMAN_KING
            ? { outfit: COLORS[look % COLORS.length]! }
            : outfit
              ? { outfit }
              : {};
        agent = this.agents.spawn({
          ...who,
          ...dress,
          x,
          // The bank's floor is a step up from the street.
          y: this.city.groundAt(x, z, Math.max(1.2, floor + 0.6)),
          z,
          angle,
          armed: !vip,
          carries: gun,
          health: Math.max(1, health),
          link: { x, z, angle, speed, hit: (damage) => this.hurt(id, damage) },
        });
        this.men.set(id, agent);
        // Already down when this player came near: nobody to answer for it here.
        if (health <= 0) this.agents.drop(agent, true);
      }
      if (agent.mode === 'dead') continue;
      Object.assign(agent.link!, { x, z, angle, speed });
      agent.health = Math.max(1, health);
      agent.mode = fighting ? 'fight' : 'idle';
    }
    for (const [id, agent] of this.men)
      if (!seen.has(id)) {
        this.men.delete(id);
        this.agents.remove(agent);
      }
  }
  /** One of them fell; the agent, unless they were not in sight or already down. */
  down(id: number) {
    const agent = this.men.get(id);
    if (!agent || agent.mode === 'dead') return null;
    this.agents.drop(agent);
    return agent;
  }
  /** One of them fired: where the shot came from. */
  fired(id: number) {
    const agent = this.men.get(id);
    if (!agent || agent.mode === 'dead') return null;
    agent.attack = 0.16;
    const { x, y, z } = agent.position;
    return new THREE.Vector3(
      x - Math.sin(agent.angle) * 0.6,
      y + 1.42,
      z - Math.cos(agent.angle) * 0.6,
    );
  }
  clear() {
    for (const agent of this.men.values()) this.agents.remove(agent);
    this.men.clear();
  }
  get list(): readonly Agent[] {
    return [...this.men.values()];
  }
}
