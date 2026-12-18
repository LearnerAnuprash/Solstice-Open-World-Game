import * as THREE from 'three';
import { Avatar } from './Avatar.js';
import { UNIFORMS, type OutfitStyle } from '../../shared/outfits.js';
import { weaponModel, releaseWeapon } from './WeaponModel.js';
import { WEAPONS } from '../game/Weapons.js';
import { crowdAppearance, type Appearance } from '../core/Appearance.js';
import { angleDelta } from '../core/math.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { City } from '../world/City.js';
import type { Character } from './Character.js';
import type { Vehicle } from './Vehicle.js';

export type AgentRole = 'clerk' | 'teller' | 'guard' | 'banker' | 'police' | 'gang' | 'contact';
/**
 * idle: at their post · cower: crouched with hands over head · flee: running from danger ·
 * fight: hunting the player with a gun · arrest: closing in without shooting ·
 * goto: walking to a point · dead.
 */
export type AgentMode = 'idle' | 'cower' | 'flee' | 'fight' | 'arrest' | 'goto' | 'dead';

export interface Agent {
  id: number;
  role: AgentRole;
  name: string;
  position: THREE.Vector3;
  home: THREE.Vector3;
  homeAngle: number;
  angle: number;
  health: number;
  maxHealth: number;
  mode: AgentMode;
  armed: boolean;
  /** Seconds until the next shot. */
  fireTimer: number;
  accuracy: number;
  damage: number;
  range: number;
  speed: number;
  timer: number;
  talking: number;
  goal: THREE.Vector3 | null;
  avatar: Avatar | null;
  weapon: THREE.Group | null;
  attack: number;
  appearance: Appearance;
  /** A uniform, or null to wear the appearance's own outfit. */
  outfit: OutfitStyle | null;
  /** Remove automatically once dead and out of sight, or once `despawn` is set and far away. */
  temporary: boolean;
  despawn: boolean;
  deadTime: number;
  /** Free-form tag for the system that spawned it (a venue id, mission id, police unit…). */
  tag: string;
}

export interface SpawnOptions {
  role: AgentRole;
  x: number;
  y: number;
  z: number;
  angle?: number;
  name?: string;
  tag?: string;
  armed?: boolean;
  health?: number;
  temporary?: boolean;
  appearance?: Appearance;
  outfit?: OutfitStyle;
}

const ROLE_OUTFIT: Record<AgentRole, OutfitStyle | null> = {
  police: UNIFORMS.police,
  guard: UNIFORMS.guard,
  teller: UNIFORMS.teller,
  banker: { ...UNIFORMS.teller, peasant: 3 },
  clerk: UNIFORMS.clerk,
  gang: UNIFORMS.gang,
  contact: null,
};
const FIGHTERS = new Set<AgentRole>(['police', 'guard', 'gang']);
const eye = new THREE.Vector3(),
  toward = new THREE.Vector3();

export interface AgentEvents {
  /** The agent fired at the player; `hit` says whether it connected. */
  shot?: (agent: Agent, from: THREE.Vector3, to: THREE.Vector3, hit: boolean) => void;
  killed?: (agent: Agent) => void;
  hurt?: (agent: Agent) => void;
}

/** People with jobs: they keep their posts, react to danger, and the armed ones fight back. */
export class Agents {
  readonly list: Agent[] = [];
  private assets: ReferenceAssets | null = null;
  private nextId = 1;
  events: AgentEvents = {};
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
  ) {}
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
    for (const agent of this.list) this.dress(agent);
  }
  spawn(options: SpawnOptions) {
    const id = this.nextId++;
    const armed = options.armed ?? FIGHTERS.has(options.role);
    const agent: Agent = {
      id,
      role: options.role,
      name: options.name ?? options.role,
      position: new THREE.Vector3(options.x, options.y, options.z),
      home: new THREE.Vector3(options.x, options.y, options.z),
      homeAngle: options.angle ?? 0,
      angle: options.angle ?? 0,
      health: options.health ?? (options.role === 'police' || options.role === 'guard' ? 120 : 100),
      maxHealth: options.health ?? 100,
      mode: 'idle',
      armed,
      fireTimer: 1 + Math.random(),
      accuracy: options.role === 'police' ? 0.55 : options.role === 'guard' ? 0.5 : 0.4,
      damage: options.role === 'gang' ? 7 : 8,
      range: 42,
      speed: 0,
      timer: 0,
      talking: 0,
      goal: null,
      avatar: null,
      weapon: null,
      attack: 0,
      appearance: options.appearance ?? crowdAppearance(id * 7 + 3),
      outfit: options.outfit ?? ROLE_OUTFIT[options.role],
      temporary: options.temporary ?? false,
      despawn: false,
      deadTime: 0,
      tag: options.tag ?? '',
    };
    agent.maxHealth = agent.health;
    this.list.push(agent);
    this.dress(agent);
    return agent;
  }
  private dress(agent: Agent) {
    if (!this.assets || agent.avatar) return;
    agent.avatar = new Avatar(this.assets, agent.appearance, agent.outfit);
    this.scene.add(agent.avatar.root);
    if (agent.armed) {
      agent.weapon = new THREE.Group();
      agent.weapon.add(weaponModel(WEAPONS[agent.role === 'gang' ? 4 : 1], this.assets));
      agent.avatar.mountWeapon(agent.weapon);
    }
    this.place(agent);
  }
  remove(agent: Agent) {
    const index = this.list.indexOf(agent);
    if (index >= 0) this.list.splice(index, 1);
    if (agent.weapon) releaseWeapon(agent.weapon);
    agent.avatar?.dispose();
    agent.avatar = null;
  }
  /** Apply damage; returns false if the agent was already down. */
  hit(agent: Agent, damage: number, dx = 0, dz = 0) {
    if (agent.mode === 'dead' || damage <= 0) return false;
    agent.health = Math.max(0, agent.health - damage);
    agent.position.x += dx * 0.05;
    agent.position.z += dz * 0.05;
    if (agent.health <= 0) {
      agent.mode = 'dead';
      agent.deadTime = 0;
      agent.talking = 0;
      this.events.killed?.(agent);
      return true;
    }
    this.provoke(agent);
    this.events.hurt?.(agent);
    return true;
  }
  /** Something alarming happened near the agent: fighters attack, others hide or run. */
  provoke(agent: Agent) {
    if (agent.mode === 'dead') return;
    if (agent.armed) agent.mode = 'fight';
    else if (agent.role === 'contact') {
      agent.mode = 'flee';
      agent.timer = 8;
    } else agent.mode = 'cower';
    agent.talking = 0;
  }
  /** Alarm every living agent with this tag (a venue, a gang). */
  alarm(tag: string) {
    for (const agent of this.list) if (agent.tag === tag) this.provoke(agent);
  }
  /** Back to work: used when a venue resets or the police stand down. */
  calm(agent: Agent) {
    if (agent.mode === 'dead') return;
    agent.mode = 'idle';
    agent.goal = null;
  }
  private lineOfSight(from: THREE.Vector3, to: THREE.Vector3) {
    toward.subVectors(to, from);
    const distance = toward.length();
    if (distance < 0.01) return true;
    toward.divideScalar(distance);
    return this.city.rayDistance(from, toward, distance) >= distance - 0.4;
  }
  private walk(agent: Agent, x: number, z: number, speed: number, dt: number, stop = 0.4) {
    const dx = x - agent.position.x,
      dz = z - agent.position.z,
      d = Math.hypot(dx, dz);
    if (d < stop) {
      agent.speed = 0;
      return true;
    }
    const step = Math.min(d, speed * dt);
    agent.position.x += (dx / d) * step;
    agent.position.z += (dz / d) * step;
    agent.angle += angleDelta(agent.angle, Math.atan2(-dx, -dz)) * Math.min(1, dt * 8);
    this.city.resolve(agent.position, 0.35, 0, 0, agent.position.y);
    agent.speed = speed;
    return false;
  }
  update(dt: number, character: Character, vehicle: Vehicle | null, focus: THREE.Vector3) {
    const target = vehicle ? vehicle.position : character.position;
    for (const agent of [...this.list]) {
      const distance = agent.position.distanceTo(focus);
      if (agent.mode === 'dead') {
        agent.deadTime += dt;
        if (agent.temporary && agent.deadTime > 25 && distance > 40) {
          this.remove(agent);
          continue;
        }
      } else if (agent.despawn && distance > 70) {
        this.remove(agent);
        continue;
      }
      agent.attack = Math.max(0, agent.attack - dt);
      agent.talking = Math.max(0, agent.talking - dt);
      agent.speed = 0;
      if (distance < 160 && agent.mode !== 'dead')
        this.think(agent, dt, character, vehicle, target);
      agent.position.y = this.city.groundAt(agent.position.x, agent.position.z, agent.position.y);
      this.place(agent, dt, distance);
    }
  }
  private think(
    agent: Agent,
    dt: number,
    character: Character,
    vehicle: Vehicle | null,
    target: THREE.Vector3,
  ) {
    const dx = target.x - agent.position.x,
      dz = target.z - agent.position.z;
    const distance = Math.hypot(dx, dz);
    const facePlayer = Math.atan2(-dx, -dz);
    if (character.vitals.dead && (agent.mode === 'fight' || agent.mode === 'arrest')) {
      agent.mode = agent.role === 'police' ? 'goto' : 'idle';
      agent.goal = agent.home.clone();
    }
    switch (agent.mode) {
      case 'idle': {
        if (agent.position.distanceTo(agent.home) > 0.6)
          this.walk(agent, agent.home.x, agent.home.z, 1.4, dt);
        else {
          const face =
            agent.talking > 0 || (agent.role === 'contact' && distance < 6)
              ? facePlayer
              : agent.homeAngle;
          agent.angle += angleDelta(agent.angle, face) * Math.min(1, dt * 4);
        }
        break;
      }
      case 'goto': {
        if (agent.goal && this.walk(agent, agent.goal.x, agent.goal.z, 1.6, dt, 0.8)) {
          agent.mode = 'idle';
          agent.home.copy(agent.goal);
          agent.goal = null;
        }
        break;
      }
      case 'cower':
        agent.angle += angleDelta(agent.angle, facePlayer) * Math.min(1, dt * 3);
        break;
      case 'flee': {
        agent.timer -= dt;
        if (agent.timer <= 0) {
          agent.mode = 'cower';
          break;
        }
        const d = Math.max(0.1, distance);
        this.walk(agent, agent.position.x - (dx / d) * 5, agent.position.z - (dz / d) * 5, 5.2, dt);
        break;
      }
      case 'arrest': {
        if (distance > 1.4) this.walk(agent, target.x, target.z, distance > 8 ? 5.5 : 2.4, dt, 1.2);
        else agent.angle += angleDelta(agent.angle, facePlayer) * Math.min(1, dt * 6);
        break;
      }
      case 'fight': {
        eye.set(agent.position.x, agent.position.y + 1.45, agent.position.z);
        const aimPoint = new THREE.Vector3(target.x, target.y + (vehicle ? 0.9 : 1.2), target.z);
        const visible = distance < agent.range && this.lineOfSight(eye, aimPoint);
        if (!visible || distance > agent.range * 0.7) {
          // Close in: run straight at the player, sliding along walls.
          this.walk(agent, target.x, target.z, distance > 20 ? 5.6 : 3.6, dt, 6);
        } else {
          agent.angle += angleDelta(agent.angle, facePlayer) * Math.min(1, dt * 7);
          if (distance < 5) this.walk(agent, agent.position.x - dx, agent.position.z - dz, 2, dt);
        }
        agent.fireTimer -= dt;
        if (
          visible &&
          agent.fireTimer <= 0 &&
          Math.abs(angleDelta(agent.angle, facePlayer)) < 0.5
        ) {
          agent.fireTimer = 0.75 + Math.random() * 0.9;
          agent.attack = 0.16;
          const moving = Math.min(1, Math.abs(vehicle?.speed ?? character.speed) / 14);
          const chance =
            agent.accuracy * (1 - distance / (agent.range * 1.15)) * (1 - moving * 0.55);
          const hit = Math.random() < chance;
          if (hit) character.vitals.damage(agent.damage * (vehicle ? 0.6 : 1), 'attack');
          const miss = hit ? 0 : 1.2 + Math.random() * 1.5;
          const end = aimPoint
            .clone()
            .add(
              new THREE.Vector3(
                (Math.random() - 0.5) * miss,
                (Math.random() - 0.3) * miss,
                (Math.random() - 0.5) * miss,
              ),
            );
          this.events.shot?.(agent, eye.clone(), end, hit);
        }
        break;
      }
    }
  }
  private place(agent: Agent, dt = 0, distance = 0) {
    const avatar = agent.avatar;
    if (!avatar) return;
    avatar.root.visible = distance < 220;
    if (!avatar.root.visible) return;
    avatar.root.position.copy(agent.position);
    avatar.root.rotation.set(0, agent.angle, 0);
    if (agent.weapon)
      agent.weapon.visible =
        agent.mode === 'fight' ||
        agent.mode === 'arrest' ||
        agent.role === 'guard' ||
        agent.role === 'police';
    const engaged = agent.mode === 'fight' || agent.mode === 'arrest';
    avatar.pose(0, agent.speed, agent.armed && engaged, agent.attack, false, dt, {
      dead: agent.mode === 'dead',
      aiming: engaged,
      clip:
        agent.mode === 'cower'
          ? 'Crouch_Idle_Loop'
          : agent.talking > 0
            ? 'Idle_Talking_Loop'
            : undefined,
    });
  }
  /** Ray test for bullets: the nearest living agent along a ray, within `range`. */
  raycast(ray: THREE.Ray, range: number, melee: boolean, box: THREE.Box3, point: THREE.Vector3) {
    let best: Agent | null = null,
      distance = range;
    for (const agent of this.list) {
      if (agent.mode === 'dead' || !agent.avatar?.root.visible) continue;
      const crouched = agent.mode === 'cower';
      const radius = melee ? 0.8 : 0.38;
      box.min.set(agent.position.x - radius, agent.position.y + 0.05, agent.position.z - radius);
      box.max.set(
        agent.position.x + radius,
        agent.position.y + (crouched ? 1.2 : 1.85),
        agent.position.z + radius,
      );
      if (ray.intersectBox(box, point)) {
        const d = ray.origin.distanceTo(point);
        if (d < distance) {
          distance = d;
          best = agent;
        }
      }
    }
    return { agent: best, distance };
  }
  near(position: THREE.Vector3, radius: number, filter: (agent: Agent) => boolean = () => true) {
    return this.list.filter(
      (agent) =>
        agent.mode !== 'dead' && agent.position.distanceTo(position) < radius && filter(agent),
    );
  }
}
