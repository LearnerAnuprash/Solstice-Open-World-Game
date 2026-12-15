import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { Character } from './Character.js';
import type { Vehicle } from './Vehicle.js';
import type { City } from '../world/City.js';
import { VILLAGES, terrainHeight } from '../world/Terrain.js';
import { RigAnimator } from './RigAnimator.js';
import { impactDamage } from '../game/Vitals.js';
import type { Position2D } from '../core/types.js';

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
}

export class Monsters {
  readonly creatures: Creature[] = [];
  defeated = 0;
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
    for (const village of VILLAGES)
      for (let i = 0; i < 8; i++) {
        const kind = this.random() > 0.5 ? 'Imp' : 'Puglin';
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
        const home = new THREE.Vector3();
        for (let attempt = 0; attempt < 30; attempt++) {
          const angle = this.random() * Math.PI * 2,
            radius = 24 + this.random() * 95;
          home.set(village.x + Math.cos(angle) * radius, 0, village.z + Math.sin(angle) * radius);
          const before = home.clone();
          this.city.resolve(home, 1);
          if (
            home.distanceTo(before) < 0.01 &&
            !this.city.countryRoads.some((road) =>
              road.some((point) => Math.hypot(point.x - home.x, point.z - home.z) < 10),
            )
          )
            break;
        }
        home.y = terrainHeight(home.x, home.z);
        root.position.copy(home);
        root.visible = false;
        this.scene.add(root);
        const maxHealth = kind === 'Imp' ? 80 : 140;
        this.creatures.push({
          id: this.creatures.length,
          kind,
          home,
          position: root.position,
          root,
          animator,
          health: maxHealth,
          maxHealth,
          xp: kind === 'Imp' ? 45 : 70,
          cooldown: 0,
          windup: 0,
          respawn: 0,
          phase: this.random() * 6,
          alerted: false,
          rush: false,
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
  hit(index: number, damage: number) {
    const creature = this.creatures[index];
    if (!creature || creature.health <= 0 || damage <= 0 || !Number.isFinite(damage)) return false;
    creature.health = Math.max(0, creature.health - damage);
    creature.alerted = true;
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
  update(dt: number, character: Character, focus: Position2D, vehicle: Vehicle | null) {
    this.time += dt;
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
          character.vitals.damage(creature.kind === 'Imp' ? 14 : 23);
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
        const dx = target.x - creature.position.x,
          dz = target.z - creature.position.z,
          d = Math.hypot(dx, dz);
        if (d > (chase ? 1.8 : 1)) {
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
          Math.abs(side) < vehicle.radius + 0.5 &&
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
  nearest(focus: Position2D) {
    return this.creatures
      .filter(
        (creature) =>
          creature.health > 0 &&
          Math.hypot(creature.position.x - focus.x, creature.position.z - focus.z) < 55,
      )
      .sort(
        (a, b) =>
          Math.hypot(a.position.x - focus.x, a.position.z - focus.z) -
          Math.hypot(b.position.x - focus.x, b.position.z - focus.z),
      )[0];
  }
}
