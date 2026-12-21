import * as THREE from 'three';
import type { Agent, Agents } from '../entities/Agents.js';
import type { City } from '../world/City.js';
import { GUNMAN_FIELDS, GUNMAN_KING } from '../../shared/npcs.js';

/** Who the server's people are to the rest of the game. */
export const GUARD_TAG = 'bank',
  KING_TAG = 'kings';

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
      const [id, kind, x, z, angle, speed, health, gun, fighting] = rows.slice(
        k,
        k + GUNMAN_FIELDS,
      );
      seen.add(id);
      let agent = this.men.get(id);
      if (!agent) {
        const king = kind === GUNMAN_KING;
        agent = this.agents.spawn({
          role: king ? 'gang' : 'guard',
          name: king ? 'PURPLE KING' : 'GUARD',
          x,
          // The bank's floor is a step up from the street.
          y: this.city.groundAt(x, z, 1.2),
          z,
          angle,
          tag: king ? KING_TAG : GUARD_TAG,
          armed: true,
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
