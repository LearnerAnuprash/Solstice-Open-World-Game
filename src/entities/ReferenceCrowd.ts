import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { crowdAppearance } from '../core/Appearance.js';
import type { Position2D } from '../core/types.js';
import { terrainHeight } from '../world/Terrain.js';
import { Avatar } from './Avatar.js';
import { crowdOutfit } from './Outfit.js';

interface CrowdPose extends Position2D {
  angle: number;
  phase: number;
  speed: number;
  down: number;
  health: number;
  injured: boolean;
  talking?: number;
}
/** A bounded pool keeps detailed, independently rigged pedestrians affordable. */
export class ReferenceCrowd {
  private readonly slots: { index: number; avatar: Avatar }[] = [];
  constructor(scene: THREE.Scene, assets: ReferenceAssets, capacity = 28) {
    for (let i = 0; i < capacity; i++) {
      const avatar = new Avatar(assets, crowdAppearance(i), crowdOutfit(i));
      avatar.root.visible = false;
      scene.add(avatar.root);
      this.slots.push({ index: -1, avatar });
    }
  }
  update(walkers: readonly CrowdPose[], focus: Position2D, dt = 1 / 60) {
    const nearby = walkers
      .map((walker, index) => ({
        index,
        distance: (walker.x - focus.x) ** 2 + (walker.z - focus.z) ** 2,
      }))
      .filter((item) => item.distance < 220 ** 2)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, this.slots.length);
    const wanted = new Set(nearby.map((item) => item.index));
    for (const slot of this.slots)
      if (!wanted.has(slot.index)) {
        slot.index = -1;
        slot.avatar.root.visible = false;
      }
    for (const { index } of nearby) {
      let slot = this.slots.find((item) => item.index === index);
      if (!slot) {
        slot = this.slots.find((item) => item.index === -1)!;
        slot.index = index;
        slot.avatar.setAppearance(crowdAppearance(index));
        slot.avatar.setOutfit(crowdOutfit(index));
      }
      const walker = walkers[index],
        fallen = walker.down > 0 || walker.health <= 0;
      slot.avatar.root.visible = true;
      slot.avatar.root.position.set(
        walker.x,
        terrainHeight(walker.x, walker.z) + (fallen ? 0.2 : 0.02),
        walker.z,
      );
      slot.avatar.root.rotation.set(
        fallen && !slot.avatar.animator ? Math.PI / 2 : 0,
        walker.angle,
        0,
        'YXZ',
      );
      slot.avatar.pose(
        walker.phase,
        fallen ? 0 : walker.speed * (walker.injured ? 0.45 : 1),
        false,
        0,
        false,
        dt,
        { dead: fallen, clip: walker.talking ? 'Idle_Talking_Loop' : undefined },
      );
    }
  }
  get visibleCount() {
    return this.slots.filter((slot) => slot.avatar.root.visible).length;
  }
  isVisible(index: number) {
    return this.slots.some((slot) => slot.index === index && slot.avatar.root.visible);
  }
}
