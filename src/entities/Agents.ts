import * as THREE from 'three';
import { plainer } from '../rendering/Simpler.js';
import { Avatar } from './Avatar.js';
import type { OfficerKit } from '../../shared/police.js';
import { UNIFORMS, type OutfitStyle } from '../../shared/outfits.js';
import { weaponModel, releaseWeapon } from './WeaponModel.js';
import { WEAPONS } from '../game/Weapons.js';
import { crowdAppearance, type Appearance } from '../core/Appearance.js';
import { angleDelta } from '../core/math.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { City } from '../world/City.js';
import type { Character } from './Character.js';
import type { Vehicle } from './Vehicle.js';
import { ELBOW_ROOM, brawlBlow, movePose, type MeleeMove } from '../game/Melee.js';
import { Tumble, placeBody, thrownByCar, type TumblePose } from './Tumble.js';

export type AgentRole = 'clerk' | 'teller' | 'guard' | 'banker' | 'police' | 'gang';
/**
 * idle: at their post · cower: crouched with hands over head · flee: running from danger ·
 * fight: hunting the player with a gun · arrest: closing in without shooting ·
 * brawl: after the player with bare fists · goto: walking to a point · dead.
 */
/** How high a floor above the street the server's people walk up onto (m). */
const STEP_UP = 1.2;
export type AgentMode = 'idle' | 'cower' | 'flee' | 'fight' | 'brawl' | 'arrest' | 'goto' | 'dead';

/** Someone the server runs: where they are, and where to send the damage done to them. */
export interface AgentLink {
  x: number;
  z: number;
  angle: number;
  speed: number;
  /** This player hurt them: the server decides what it did. */
  hit: (damage: number) => void;
}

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
  /** How fast they walk to their `goal` (m/s). */
  pace: number;
  /** Held up by a wall: for how long, and which way round it they are trying. */
  held: number;
  detour: number;
  detourTime: number;
  talking: number;
  goal: THREE.Vector3 | null;
  avatar: Avatar | null;
  weapon: THREE.Group | null;
  attack: number;
  appearance: Appearance;
  /** A uniform, or null to wear the appearance's own outfit. */
  outfit: OutfitStyle | null;
  fitted?: (avatar: Avatar) => void;
  /** Remove automatically once dead and out of sight, or once `despawn` is set and far away. */
  temporary: boolean;
  despawn: boolean;
  deadTime: number;
  /** Knocked off their feet, or null. */
  tumble: Tumble | null;
  /** Held by the collar: stood here by whoever has them (see Grapple). */
  grasp?: { x: number; z: number; angle: number } | null;
  flinch: { clip: string; time: number } | null;
  /** The punch being thrown. */
  swing: { move: MeleeMove; time: number } | null;
  punches: number;
  /** Which way they are sidestepping in a gunfight, and for how much longer. */
  strafe: number;
  strafeTime: number;
  /** Run by the server, for everyone alike; null for someone this game runs. */
  link: AgentLink | null;
  /** The slot in WEAPONS they carry. */
  carries: number;
  /** An officer's kit: how they shoot. Null for everyone else. */
  kit: OfficerKit | null;
  /** Rounds left in the burst being fired. */
  burst: number;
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
  /** The slot in WEAPONS an armed one carries; a pistol, or a gang's SMG, unless given. */
  carries?: number;
  /** An officer's equipment; it sets their gun, uniform and health too. */
  kit?: OfficerKit;
  link?: AgentLink;
  appearance?: Appearance;
  /** Null: their own clothes, whatever their job. */
  outfit?: OutfitStyle | null;
  /** Anything more they wear, put on once their figure is made. */
  fitted?: (avatar: Avatar) => void;
}

const ROLE_OUTFIT: Record<AgentRole, OutfitStyle | null> = {
  police: UNIFORMS.police,
  guard: UNIFORMS.guard,
  teller: UNIFORMS.teller,
  banker: { ...UNIFORMS.teller, peasant: 3 },
  clerk: UNIFORMS.clerk,
  gang: UNIFORMS.gang,
};
/** How long the dead lie where they fell, and take to fade away (s). */
export const LIES = 14,
  FADES = 2.6;
const FIGHTERS = new Set<AgentRole>(['police', 'guard', 'gang']);
const eye = new THREE.Vector3(),
  toward = new THREE.Vector3();

export interface AgentEvents {
  /** The agent fired at the player; `hit` says whether it connected. */
  shot?: (agent: Agent, from: THREE.Vector3, to: THREE.Vector3, hit: boolean) => void;
  killed?: (agent: Agent) => void;
  hurt?: (agent: Agent) => void;
  /** A punch reached the player. */
  punch?: (agent: Agent, damage: number, heavy: boolean) => void;
  /** Blood is drawn: how much damage, and the way the blow was travelling. */
  wound?: (agent: Agent, damage: number, dx: number, dz: number, fling: number) => void;
  /** A thrown body met the ground. */
  landed?: (agent: Agent, speed: number) => void;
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
  spawn(given: SpawnOptions) {
    const { kit } = given;
    const options = kit
      ? { ...given, carries: kit.carries, outfit: UNIFORMS[kit.uniform], health: kit.health }
      : given;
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
      damage: kit?.damage ?? (options.role === 'gang' ? 7 : 8),
      range: kit?.range ?? 42,
      speed: 0,
      timer: 0,
      pace: 1.6,
      held: 0,
      detour: id % 2 ? 1 : -1,
      detourTime: 0,
      talking: 0,
      goal: null,
      avatar: null,
      weapon: null,
      attack: 0,
      appearance: options.appearance ?? crowdAppearance(id * 7 + 3),
      outfit: options.outfit === undefined ? ROLE_OUTFIT[options.role] : options.outfit,
      ...(options.fitted ? { fitted: options.fitted } : {}),
      temporary: options.temporary ?? false,
      despawn: false,
      deadTime: 0,
      tumble: null,
      flinch: null,
      swing: null,
      punches: 0,
      strafe: 1,
      strafeTime: 0,
      link: options.link ?? null,
      carries: options.carries ?? (options.role === 'gang' ? 4 : 1),
      kit: kit ?? null,
      burst: 0,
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
    agent.fitted?.(agent.avatar);
    this.scene.add(agent.avatar.root);
    if (agent.armed) {
      agent.weapon = new THREE.Group();
      agent.weapon.add(weaponModel(WEAPONS[agent.carries], this.assets));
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
  /** Their blow was parried: whoever threw it, by (x, z), is flung open for a moment. */
  stagger(x: number, z: number) {
    for (const agent of this.list) {
      if (agent.mode === 'dead' || Math.hypot(agent.position.x - x, agent.position.z - z) > 0.8)
        continue;
      agent.swing = null;
      agent.flinch = { clip: 'Hit_Chest', time: 0 };
      agent.fireTimer = 1.4;
      return true;
    }
    return false;
  }
  /**
   * Apply damage; returns false if the agent was already down. (dx, dz) is the way the blow
   * was travelling, and `fling` the speed of the car (or blast) that threw them.
   */
  hit(agent: Agent, damage: number, dx = 0, dz = 0, fling = 0) {
    if (agent.mode === 'dead' || damage <= 0) return false;
    this.events.wound?.(agent, damage, dx, dz, fling);
    if (agent.link) {
      // Everyone fights the same person: the server takes the damage and says what it did.
      agent.link.hit(damage);
      this.knock(agent, damage, dx, dz, fling, false);
      this.events.hurt?.(agent);
      return true;
    }
    agent.health = Math.max(0, agent.health - damage);
    this.knock(agent, damage, dx, dz, fling, agent.health <= 0);
    if (agent.health <= 0) {
      this.drop(agent);
      return true;
    }
    // Hit someone and they hit back, whatever they do for a living.
    if (!agent.armed && agent.health > 25) {
      agent.mode = 'brawl';
      agent.timer = 16;
      agent.talking = 0;
    } else this.provoke(agent);
    this.events.hurt?.(agent);
    return true;
  }
  /** They are dead: here, or (`quiet`) because the server says they already were. */
  drop(agent: Agent, quiet = false) {
    if (agent.mode === 'dead') return;
    agent.health = 0;
    agent.mode = 'dead';
    agent.deadTime = 0;
    agent.talking = 0;
    agent.swing = null;
    agent.flinch = null;
    if (agent.tumble?.active) agent.tumble.die();
    else this.knock(agent, 60, Math.sin(agent.angle), Math.cos(agent.angle), 0, true);
    if (!quiet) this.events.killed?.(agent);
  }
  /** Rock them, knock them down, or throw them. */
  private knock(
    agent: Agent,
    damage: number,
    dx: number,
    dz: number,
    fling: number,
    dead: boolean,
  ) {
    if (fling) agent.tumble = thrownByCar(fling, dx, dz, dead);
    else if (dead && agent.tumble) agent.tumble.die();
    else if (dead) {
      // Only the dead go down to a bullet or a blow; the living flinch and carry on.
      const length = Math.hypot(dx, dz) || 1,
        push = Math.min(3, 0.8 + damage / 45);
      agent.tumble = new Tumble({
        vx: (dx / length) * push,
        vz: (dz / length) * push,
        dead,
      });
    } else if (!agent.tumble)
      agent.flinch = { clip: damage > 30 ? 'Hit_Chest' : 'Hit_Head', time: 0 };
    if (agent.tumble) agent.swing = null;
  }
  /** Something alarming happened near the agent: fighters attack, others hide or run. */
  provoke(agent: Agent) {
    // The server decides for its own people.
    if (agent.mode === 'dead' || agent.link) return;
    if (agent.armed) agent.mode = 'fight';
    else agent.mode = 'cower';
    agent.talking = 0;
  }
  /** Alarm every living agent with this tag (a venue, a gang). */
  alarm(tag: string) {
    for (const agent of this.list) if (agent.tag === tag) this.provoke(agent);
  }
  /** Send them somewhere, at a walk or a run. */
  send(agent: Agent, x: number, z: number, pace: number) {
    if (agent.mode === 'dead') return;
    agent.mode = 'goto';
    agent.pace = pace;
    agent.swing = null;
    (agent.goal ??= new THREE.Vector3()).set(x, agent.position.y, z);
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
    // Round whatever held them up: off to one side for a moment, then on again.
    agent.detourTime = Math.max(0, agent.detourTime - dt);
    const turn = agent.detourTime > 0 ? agent.detour * 1.25 : 0;
    const cos = Math.cos(turn),
      sin = Math.sin(turn);
    const wx = (dx * cos - dz * sin) / d,
      wz = (dx * sin + dz * cos) / d;
    const x0 = agent.position.x,
      z0 = agent.position.z;
    agent.position.x += wx * step;
    agent.position.z += wz * step;
    agent.angle += angleDelta(agent.angle, Math.atan2(-wx, -wz)) * Math.min(1, dt * 8);
    this.city.resolve(agent.position, 0.35, 0, 0, agent.position.y);
    const got = (agent.position.x - x0) * wx + (agent.position.z - z0) * wz;
    if (got < step * 0.35) agent.held += dt;
    else agent.held = Math.max(0, agent.held - dt * 2);
    if (agent.held > 0.35) {
      // This way round led nowhere: try the other.
      if (agent.detourTime > 0) agent.detour = -agent.detour;
      agent.held = 0;
      agent.detourTime = 0.9 + (agent.id % 4) * 0.25;
    }
    agent.speed = speed;
    return false;
  }
  update(dt: number, character: Character, vehicle: Vehicle | null, focus: THREE.Vector3) {
    const target = vehicle ? vehicle.position : character.position;
    for (const agent of [...this.list]) {
      const distance = agent.position.distanceTo(focus);
      if (agent.mode === 'dead') {
        agent.deadTime += dt;
        // They lie where they fell for a while, then fade away.
        agent.avatar?.fade((agent.deadTime - LIES) / FADES);
        if (agent.deadTime > LIES + FADES) {
          if (agent.temporary) this.remove(agent);
          else if (agent.avatar) agent.avatar.root.visible = false;
          continue;
        }
      } else if (agent.despawn && distance > 70) {
        this.remove(agent);
        continue;
      }
      agent.attack = Math.max(0, agent.attack - dt);
      agent.talking = Math.max(0, agent.talking - dt);
      agent.speed = 0;
      if (agent.flinch && (agent.flinch.time += dt) > 0.4) agent.flinch = null;
      if (agent.tumble) {
        const tumble = agent.tumble;
        tumble.step(dt, agent.position, (body) =>
          this.city.resolve(body, 0.35, 0, 0, agent.position.y),
        );
        agent.angle += angleDelta(agent.angle, tumble.heading) * Math.min(1, dt * 9);
        if (tumble.landed > 2) this.events.landed?.(agent, tumble.landed);
        if (!tumble.active) agent.tumble = null;
      } else if (agent.mode === 'dead') {
        // Stays where they fell.
      } else if (agent.grasp) {
        agent.position.x = agent.grasp.x;
        agent.position.z = agent.grasp.z;
        agent.angle += angleDelta(agent.angle, agent.grasp.angle) * Math.min(1, dt * 14);
        agent.swing = null;
        agent.fireTimer = Math.max(agent.fireTimer, 0.8);
        agent.flinch ??= { clip: 'Hit_Chest', time: 0.12 };
      } else if (agent.link) {
        this.follow(agent, agent.link, dt);
        this.place(agent, dt, distance);
        continue;
      } else if (distance < 160) this.think(agent, dt, character, vehicle, target);
      agent.position.y = this.city.groundAt(agent.position.x, agent.position.z, agent.position.y);
      this.place(agent, dt, distance);
    }
  }
  /** Glide to where the server has them. */
  private follow(agent: Agent, link: AgentLink, dt: number) {
    const gap = Math.hypot(link.x - agent.position.x, link.z - agent.position.z);
    if (gap > 8) {
      agent.position.x = link.x;
      agent.position.z = link.z;
    } else {
      const share = 1 - Math.exp(-dt * 7);
      agent.position.x += (link.x - agent.position.x) * share;
      agent.position.z += (link.z - agent.position.z) * share;
    }
    // Up the step into the bank and down again; the server only knows the map.
    const floor = this.city.groundAt(agent.position.x, agent.position.z, STEP_UP);
    agent.position.y += (floor - agent.position.y) * (1 - Math.exp(-dt * 14));
    agent.speed = gap > 0.15 ? Math.max(link.speed, 1) : link.speed;
    agent.angle += angleDelta(agent.angle, link.angle) * Math.min(1, dt * 9);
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
    if (
      character.vitals.dead &&
      (agent.mode === 'fight' || agent.mode === 'arrest' || agent.mode === 'brawl')
    ) {
      agent.swing = null;
      agent.mode = agent.role === 'police' ? 'goto' : 'idle';
      agent.goal = agent.home.clone();
    }
    switch (agent.mode) {
      case 'idle': {
        if (agent.position.distanceTo(agent.home) > 0.6)
          this.walk(agent, agent.home.x, agent.home.z, 1.4, dt);
        else {
          const face = agent.talking > 0 ? facePlayer : agent.homeAngle;
          agent.angle += angleDelta(agent.angle, face) * Math.min(1, dt * 4);
        }
        break;
      }
      case 'goto': {
        if (agent.goal && this.walk(agent, agent.goal.x, agent.goal.z, agent.pace, dt, 0.8)) {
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
      case 'brawl': {
        agent.timer -= dt;
        if (distance < ELBOW_ROOM && distance && !vehicle) {
          const back = Math.min(ELBOW_ROOM - distance, 4 * dt) / distance;
          agent.position.x -= dx * back;
          agent.position.z -= dz * back;
          this.city.resolve(agent.position, 0.4, 0, 0, agent.position.y);
        }
        if (agent.swing) {
          const { move } = agent.swing,
            before = agent.swing.time;
          agent.swing.time += dt * move.rate;
          agent.angle += angleDelta(agent.angle, facePlayer) * Math.min(1, dt * 10);
          if (before < move.hit && agent.swing.time >= move.hit && distance < 1.55 && !vehicle) {
            const { damage, heavy } = brawlBlow(agent.punches);
            this.events.punch?.(agent, damage, heavy);
          }
          if (agent.swing.time >= move.end) agent.swing = null;
          break;
        }
        // Gave up, or lost them: back to work.
        if (agent.timer <= 0 || distance > 40 || (vehicle && Math.abs(vehicle.speed) > 4)) {
          agent.mode = 'idle';
          break;
        }
        agent.fireTimer -= dt;
        if (distance > 1.15) this.walk(agent, target.x, target.z, distance > 3 ? 5.4 : 3.2, dt, 1);
        agent.angle += angleDelta(agent.angle, facePlayer) * Math.min(1, dt * 10);
        if (distance < 1.35 && agent.fireTimer <= 0 && !vehicle) {
          agent.punches++;
          const { move, wait } = brawlBlow(agent.punches);
          agent.swing = { move, time: 0.05 };
          agent.fireTimer = wait + 0.05;
        }
        break;
      }
      case 'fight': {
        eye.set(agent.position.x, agent.position.y + 1.45, agent.position.z);
        const aimPoint = new THREE.Vector3(target.x, target.y + (vehicle ? 0.9 : 1.2), target.z);
        // Someone overhead is as far as they are high.
        const reach = Math.hypot(distance, target.y - agent.position.y);
        const visible = reach < agent.range && this.lineOfSight(eye, aimPoint);
        if (!visible || distance > agent.range * 0.7) {
          // Close in, each from their own side, so they end up all round the player.
          const wide = Math.min(9, Math.max(0, distance - 9) * 0.6);
          const side = facePlayer + agent.id * 2.4;
          this.walk(
            agent,
            target.x + Math.sin(side) * wide,
            target.z + Math.cos(side) * wide,
            distance > 20 ? 5.8 : 4.2,
            dt,
            visible ? 6 : 2,
          );
        } else {
          // Nobody stands still in a gunfight: they sidestep between shots, giving ground
          // when crowded and pressing in when far.
          agent.strafeTime -= dt;
          if (agent.strafeTime <= 0) {
            agent.strafeTime = 0.7 + Math.random() * 1.3;
            agent.strafe = [-1, 0, 1][Math.floor(Math.random() * 3)];
          }
          const push = distance < 5 ? -1 : distance > 14 ? 0.7 : 0;
          const d = Math.max(0.1, distance);
          const mx = (dx * push - dz * agent.strafe) / d,
            mz = (dz * push + dx * agent.strafe) / d;
          if (agent.strafe || push)
            this.walk(agent, agent.position.x + mx * 3, agent.position.z + mz * 3, 2.3, dt);
          agent.angle += angleDelta(agent.angle, facePlayer) * Math.min(1, dt * 12);
        }
        agent.fireTimer -= dt;
        if (
          visible &&
          agent.fireTimer <= 0 &&
          Math.abs(angleDelta(agent.angle, facePlayer)) < 0.5
        ) {
          const { kit } = agent;
          agent.burst = agent.burst > 0 ? agent.burst - 1 : (kit?.burst ?? 1) - 1;
          agent.fireTimer =
            kit && agent.burst > 0 ? kit.gap : (kit?.rest ?? 0.75) + Math.random() * 0.9;
          agent.attack = 0.16;
          const moving = Math.min(1, Math.abs(vehicle?.speed ?? character.speed) / 14);
          const chance = agent.accuracy * (1 - reach / (agent.range * 1.15)) * (1 - moving * 0.55);
          const hit = Math.random() < chance;
          // Armor plate stops bullets.
          if (hit && !vehicle?.armor)
            character.vitals.damage(agent.damage * (vehicle ? 0.6 : 1), 'attack');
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
    avatar.root.visible = distance < 220 && agent.deadTime < LIES + FADES;
    if (!avatar.root.visible) return;
    if (agent.mode !== 'dead') {
      avatar.setPlain(plainer(distance, avatar.isPlain));
      avatar.setShadows(distance < 45);
    }
    const tumble = agent.tumble;
    if (tumble) {
      const pose = tumble.pose(this.fall);
      placeBody(
        avatar.root,
        agent.position.x,
        agent.position.y + tumble.height,
        agent.position.z,
        agent.angle,
        pose.pitch,
        tumble.fallen,
      );
    } else {
      avatar.root.position.copy(agent.position);
      avatar.root.rotation.set(0, agent.angle, 0);
    }
    const engaged = agent.mode === 'fight' || agent.mode === 'arrest';
    if (agent.weapon)
      // A gun in a dead hand is one to pick up off the ground.
      agent.weapon.visible =
        agent.mode !== 'dead' && (engaged || agent.role === 'guard' || agent.role === 'police');
    if (tumble) {
      const { clip, time } = this.fall;
      avatar.pose(0, 0, false, 0, false, dt, { move: { clip, time, body: true } });
      return;
    }
    const swing = agent.swing;
    avatar.pose(0, agent.speed, agent.armed && engaged, agent.attack, false, dt, {
      dead: agent.mode === 'dead',
      aiming: engaged,
      stance: agent.mode === 'brawl' ? 'fists' : undefined,
      move: swing
        ? { ...movePose(swing.move, swing.time), body: swing.move.body || agent.speed < 0.3 }
        : undefined,
      flinch: agent.flinch ?? undefined,
      clip:
        agent.mode === 'cower'
          ? 'Crouch_Idle_Loop'
          : agent.talking > 0
            ? 'Idle_Talking_Loop'
            : undefined,
    });
  }
  private readonly fall: TumblePose = { clip: '', time: 0, pitch: 0 };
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
        agent.position.y + (agent.tumble ? 0.8 + agent.tumble.height : crouched ? 1.2 : 1.85),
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
