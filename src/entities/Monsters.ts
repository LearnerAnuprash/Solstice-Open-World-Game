import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { Character } from './Character.js';
import type { Vehicle } from './Vehicle.js';
import type { City } from '../world/City.js';
import { terrainHeight } from '../world/Terrain.js';
import { RigAnimator } from './RigAnimator.js';
import { impactDamage } from '../game/Vitals.js';
import { angleDelta, damp, forward } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import { wayThrough } from '../../shared/paths.js';
import {
  CHIEF,
  CREATURE_ATTACKING,
  CREATURE_CHIEF,
  CREATURE_DENS,
  CREATURE_FIELDS,
  CREATURE_STATS,
} from '../../shared/npcs.js';

export interface Creature {
  id: number;
  kind: 'Imp' | 'Puglin';
  home: THREE.Vector3;
  position: THREE.Vector3;
  root: THREE.Group;
  animator: RigAnimator | null;
  health: number;
  maxHealth: number;
  xp: number;
  cooldown: number;
  windup: number;
  respawn: number;
  phase: number;
  alerted: boolean;
  /** Fell during a siege: back in seconds, from the edge of the village. */
  rush: boolean;
  /** Leads the last wave of a siege. */
  chief: boolean;
}
/** Where the server last said a creature was (online), and when (performance.now()). */
interface Sighting {
  x: number;
  z: number;
  angle: number;
  speed: number;
  health: number;
  attacking: boolean;
  chief: boolean;
  at: number;
}

/**
 * Creatures around the villages: they keep to their dens and hunt anyone who comes close.
 * Offline this game runs them; online the server does, so every player meets the same
 * creatures, and blows landed here are sent to it through `onHit`.
 */
export class Monsters {
  readonly creatures: Creature[] = [];
  defeated = 0;
  /** Online: tell the server about a blow (it decides who falls). */
  onHit: ((index: number, damage: number) => void) | null = null;
  private readonly sightings = new Map<Creature, Sighting>();
  private reportedAt = 0;
  /** performance.now() of this player's last blow and the last ram, per creature. */
  private readonly struckAt = new Map<Creature, number>();
  private readonly rammedAt = new Map<Creature, number>();
  private readonly fellAt = new Map<Creature, number>();
  /**
   * A crew siege: creatures around this place come back within seconds, from the edge of
   * the village, already hunting.
   */
  siege: { x: number; z: number; radius: number } | null = null;
  private time = 0;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
    private readonly award: (xp: number) => void,
    private readonly random = Math.random,
  ) {}
  populate(assets: ReferenceAssets) {
    if (this.creatures.length) return;
    // The same dens in every player's world, so online the server's creatures fit them.
    for (const den of CREATURE_DENS) {
      const kind = den.kind;
      const root = new THREE.Group(),
        model = clone(assets.monsters.get(kind)!) as THREE.Group;
      root.add(model);
      const animator = assets.animationSource ? new RigAnimator(model, assets, kind) : null;
      model.rotation.y = Math.PI;
      const bounds = new THREE.Box3().setFromObject(model, true);
      const scale = (kind === 'Imp' ? 1.45 : 1.85) / (bounds.max.y - bounds.min.y);
      model.scale.setScalar(scale);
      model.position.y = -bounds.min.y * scale;
      animator?.update(0.2, { speed: 0 });
      const home = new THREE.Vector3(den.x, terrainHeight(den.x, den.z), den.z);
      root.position.copy(home);
      root.visible = false;
      this.scene.add(root);
      const stats = CREATURE_STATS[kind];
      this.creatures.push({
        id: this.creatures.length,
        kind,
        home,
        position: root.position,
        root,
        animator,
        health: stats.health,
        maxHealth: stats.health,
        xp: stats.xp,
        cooldown: 0,
        windup: 0,
        respawn: 0,
        phase: this.random() * 6,
        alerted: false,
        rush: false,
        chief: false,
      });
    }
  }
  /** Come back over the edge of the besieged village. */
  private toRim(creature: Creature) {
    const siege = this.siege!;
    for (let attempt = 0; attempt < 12; attempt++) {
      const angle = this.random() * Math.PI * 2;
      const radius = siege.radius * (0.7 + this.random() * 0.25);
      creature.position.set(
        siege.x + Math.cos(angle) * radius,
        0,
        siege.z + Math.sin(angle) * radius,
      );
      const before = creature.position.clone();
      this.city.resolve(creature.position, 1);
      if (creature.position.distanceTo(before) < 0.01) break;
    }
    creature.position.y = terrainHeight(creature.position.x, creature.position.z);
  }
  /** Its blow was parried: the creature at (x, z) reels. */
  stagger(x: number, z: number) {
    for (const creature of this.creatures) {
      if (creature.health <= 0) continue;
      if (Math.hypot(creature.position.x - x, creature.position.z - z) > 1) continue;
      creature.windup = 0;
      creature.cooldown = 2;
      return true;
    }
    return false;
  }
  hit(index: number, damage: number) {
    const creature = this.creatures[index];
    if (!creature || creature.health <= 0 || damage <= 0 || !Number.isFinite(damage)) return false;
    creature.health = Math.max(0, creature.health - damage);
    creature.alerted = true;
    if (this.remote) {
      // The server has the last word (and hands out the xp); this is just quick feedback.
      this.struckAt.set(creature, performance.now());
      if (!creature.health) this.fellAt.set(creature, performance.now());
      this.onHit?.(index, damage);
      return true;
    }
    if (creature.health === 0) {
      creature.rush = this.besieged(creature);
      creature.respawn = creature.rush ? 7 : 45;
      creature.windup = 0;
      this.defeated++;
      this.award(creature.xp);
    }
    return true;
  }
  private besieged(creature: Creature) {
    const siege = this.siege;
    return (
      !!siege &&
      Math.hypot(creature.home.x - siege.x, creature.home.z - siege.z) < siege.radius + 40
    );
  }
  /** Online: the server is running the creatures, and reported in the last few seconds. */
  get remote() {
    return this.reportedAt > 0 && performance.now() - this.reportedAt < 3000;
  }
  /** The server's creatures near this player (CREATURE_FIELDS numbers each). */
  report(numbers: number[], now = performance.now()) {
    this.reportedAt = now;
    for (let i = 0; i + CREATURE_FIELDS <= numbers.length; i += CREATURE_FIELDS) {
      const [index, x, z, angle, speed, health, flags] = numbers.slice(i, i + CREATURE_FIELDS);
      const creature = this.creatures[index];
      if (!creature) continue;
      this.sightings.set(creature, {
        x,
        z,
        angle,
        speed,
        health,
        attacking: (flags & CREATURE_ATTACKING) !== 0,
        chief: (flags & CREATURE_CHIEF) !== 0,
        at: now,
      });
    }
  }
  /** The server says a creature fell; the one who felled it gets the xp. */
  down(index: number, mine: boolean) {
    const creature = this.creatures[index];
    if (!creature) return;
    if (creature.health > 0 || !this.fellAt.has(creature))
      this.fellAt.set(creature, performance.now());
    creature.health = 0;
    if (!mine) return;
    this.defeated++;
    this.award(creature.xp * (creature.chief ? 4 : 1));
  }
  private followedAt = 0;
  /** Draw the server's creatures, gliding toward where each should be by now. */
  private follow(dt: number, focus: Position2D, vehicle: Vehicle | null) {
    const now = performance.now();
    // At least the real time since last: a slow frame rate mustn't leave them trailing.
    const glide = Math.max(dt, this.followedAt ? Math.min(1, (now - this.followedAt) / 1000) : 0);
    this.followedAt = now;
    for (const creature of this.creatures) {
      const seen = this.sightings.get(creature);
      const distance = Math.hypot(creature.position.x - focus.x, creature.position.z - focus.z);
      if (!seen) {
        creature.root.visible = false;
        continue;
      }
      // Right after this player's blow, keep the lower health until the server catches up.
      const struck = now - (this.struckAt.get(creature) ?? 0) < 700;
      const health = struck ? Math.min(creature.health, seen.health) : seen.health;
      if (health <= 0 && creature.health > 0) this.fellAt.set(creature, now);
      if (health > 0) this.fellAt.delete(creature);
      creature.health = health;
      // It keeps its size while it lies there; the flag goes as soon as it falls.
      if (health > 0 && seen.chief !== creature.chief) {
        creature.chief = seen.chief;
        creature.maxHealth = seen.chief ? CHIEF.health : CREATURE_STATS[creature.kind].health;
        creature.root.scale.setScalar(seen.chief ? CHIEF.scale : 1);
      }
      const fell = this.fellAt.get(creature);
      creature.root.visible =
        distance < 460 && (health > 0 || (fell !== undefined && now - fell < 7000));
      if (!creature.root.visible) continue;
      const ahead = health > 0 ? Math.min(0.4, (now - seen.at) / 1000) * seen.speed : 0;
      const step = forward(seen.angle);
      const x = seen.x + step.x * ahead,
        z = seen.z + step.z * ahead;
      if (Math.hypot(x - creature.position.x, z - creature.position.z) > 20) {
        creature.position.x = x;
        creature.position.z = z;
      } else {
        creature.position.x = damp(creature.position.x, x, 10, glide);
        creature.position.z = damp(creature.position.z, z, 10, glide);
      }
      this.city.resolve(creature.position, 0.55);
      creature.position.y = terrainHeight(creature.position.x, creature.position.z);
      const turn = angleDelta(creature.root.rotation.y, seen.angle);
      creature.root.rotation.y += turn * Math.min(1, glide * 10);
      creature.animator?.update(dt, {
        speed: health > 0 ? seen.speed : 0,
        attack: seen.attacking ? 0.3 : 0,
        dead: health <= 0,
      });
      // Running one down: the server hears of it, once a second at most.
      if (!vehicle || Math.abs(vehicle.speed) <= 3 || health <= 0) continue;
      if (now - (this.rammedAt.get(creature) ?? 0) < 1000) continue;
      const dx = creature.position.x - vehicle.position.x,
        dz = creature.position.z - vehicle.position.z;
      const side = dx * Math.cos(vehicle.angle) - dz * Math.sin(vehicle.angle),
        along = dx * Math.sin(vehicle.angle) + dz * Math.cos(vehicle.angle);
      if (
        Math.abs(side) < vehicle.halfWidth + 0.5 &&
        Math.abs(along) < vehicle.length / 2 + 0.5 &&
        Math.abs(vehicle.position.y - creature.position.y) < 2
      ) {
        this.rammedAt.set(creature, now);
        this.hit(creature.id, impactDamage(vehicle.speed));
      }
    }
  }
  update(dt: number, character: Character, focus: Position2D, vehicle: Vehicle | null) {
    this.time += dt;
    if (this.remote) return this.follow(dt, focus, vehicle);
    for (const creature of this.creatures) {
      const distance = Math.hypot(creature.position.x - focus.x, creature.position.z - focus.z);
      creature.root.visible =
        distance < 460 && (creature.health > 0 || creature.respawn > (creature.rush ? 3 : 38));
      if (creature.health <= 0) {
        creature.respawn = Math.max(0, creature.respawn - dt);
        const rush = this.besieged(creature);
        if (!creature.respawn && (distance > 110 || rush)) {
          creature.health = creature.maxHealth;
          creature.position.copy(creature.home);
          creature.alerted = rush;
          creature.cooldown = 2;
          creature.rush = false;
          if (rush) this.toRim(creature);
        } else {
          if (creature.root.visible) creature.animator?.update(dt, { speed: 0, dead: true });
          continue;
        }
      }
      if (distance > 180) {
        if (creature.root.visible) creature.animator?.update(dt, { speed: 0 });
        continue;
      }
      creature.cooldown = Math.max(0, creature.cooldown - dt);
      const target = new THREE.Vector3(focus.x, creature.position.y, focus.z);
      const siege = this.besieged(creature) ? this.siege : null;
      const nearHome = siege
        ? Math.hypot(focus.x - siege.x, focus.z - siege.z) < siege.radius + 40
        : Math.hypot(focus.x - creature.home.x, focus.z - creature.home.z) < 110;
      const chase = !character.vitals.dead && nearHome && (distance < 32 || creature.alerted);
      if (!nearHome || character.vitals.dead) creature.alerted = false;
      if (creature.windup > 0) {
        creature.windup = Math.max(0, creature.windup - dt);
        if (
          !creature.windup &&
          distance < 2.7 &&
          Math.abs((vehicle?.position.y ?? character.position.y) - creature.position.y) < 2.2 &&
          this.clearPath(creature.position, target)
        )
          character.vitals.damage(creature.kind === 'Imp' ? 14 : 23, 'melee', creature.position);
      } else if (
        chase &&
        distance < 2.3 &&
        creature.cooldown === 0 &&
        this.clearPath(creature.position, target)
      ) {
        creature.windup = 0.5;
        creature.cooldown = 1.6;
      }
      let speed = 0;
      if (creature.windup === 0) {
        if (!chase)
          target.set(
            creature.home.x + Math.sin(this.time * 0.17 + creature.phase) * 7,
            creature.position.y,
            creature.home.z + Math.cos(this.time * 0.13 + creature.phase) * 7,
          );
        const gap = Math.hypot(target.x - creature.position.x, target.z - creature.position.z);
        const way = gap > 1.8 ? wayThrough(creature.position, target) : target;
        const dx = way.x - creature.position.x,
          dz = way.z - creature.position.z,
          d = Math.hypot(dx, dz) || 1;
        if (gap > (chase ? 1.8 : 1)) {
          speed = chase ? (creature.kind === 'Imp' ? 4.2 : 3.1) : 0.8;
          creature.position.x += (dx / d) * speed * dt;
          creature.position.z += (dz / d) * speed * dt;
          creature.root.rotation.y = Math.atan2(-dx, -dz);
          this.city.resolve(creature.position, 0.55);
        }
      }
      creature.position.y = terrainHeight(creature.position.x, creature.position.z);
      creature.animator?.update(dt, { speed, attack: creature.windup });
      if (vehicle && Math.abs(vehicle.speed) > 3) {
        const dx = creature.position.x - vehicle.position.x,
          dz = creature.position.z - vehicle.position.z;
        const side = dx * Math.cos(vehicle.angle) - dz * Math.sin(vehicle.angle),
          ahead = dx * Math.sin(vehicle.angle) + dz * Math.cos(vehicle.angle);
        if (
          Math.abs(side) < vehicle.halfWidth + 0.5 &&
          Math.abs(ahead) < vehicle.length / 2 + 0.5 &&
          Math.abs(vehicle.position.y - creature.position.y) < 2
        ) {
          this.hit(creature.id, impactDamage(vehicle.speed));
          creature.position.x += Math.cos(vehicle.angle) * (side >= 0 ? 2 : -2);
          creature.position.z -= Math.sin(vehicle.angle) * (side >= 0 ? 2 : -2);
        }
      }
    }
  }
  private clearPath(from: THREE.Vector3, to: THREE.Vector3) {
    const direction = to.clone().sub(from),
      distance = direction.length();
    if (distance < 0.001) return true;
    const origin = from.clone().add(new THREE.Vector3(0, 1, 0));
    return this.city.rayDistance(origin, direction.normalize(), distance) >= distance;
  }
  /** The nearest creature that matters to someone there: not one far below an aircraft. */
  nearest(focus: Position2D & { y?: number }) {
    return this.creatures
      .filter(
        (creature) =>
          creature.health > 0 &&
          Math.abs((focus.y ?? creature.position.y) - creature.position.y) < 18 &&
          Math.hypot(creature.position.x - focus.x, creature.position.z - focus.z) < 55,
      )
      .sort(
        (a, b) =>
          Math.hypot(a.position.x - focus.x, a.position.z - focus.z) -
          Math.hypot(b.position.x - focus.x, b.position.z - focus.z),
      )[0];
  }
}
