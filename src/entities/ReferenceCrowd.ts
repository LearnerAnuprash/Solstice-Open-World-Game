import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { crowdAppearance } from '../core/Appearance.js';
import type { Position2D } from '../core/types.js';
import { terrainHeight } from '../world/Terrain.js';
import { Avatar } from './Avatar.js';

interface CrowdPose extends Position2D {
  angle: number;
  phase: number;
  speed: number;
  down: number;
  health: number;
  injured: boolean;
  talking?: number;
}
interface Slot {
  index: number;
  avatar: Avatar;
  /** Frames since this walker was last posed, and the time they add up to. */
  skipped: number;
  owed: number;
}
/**
 * A bounded pool keeps detailed, independently rigged pedestrians affordable. Far walkers
 * are posed less often and cast no shadow; a slot is reused by someone of the same build,
 * so changing who it shows never rebuilds a rig mid-game.
 */
/** How many detailed people each quality animates at once. */
export const CROWD_LIMIT = { high: 28, medium: 22, low: 14 } as const;

const byDistance = (a: { distance: number }, b: { distance: number }) => a.distance - b.distance;

export class ReferenceCrowd {
  private readonly slots: Slot[] = [];
  /** At most this many are shown; fewer on slower settings. */
  private limit: number;
  // Reused every update, so walking the crowd makes no garbage to collect.
  private readonly near: { index: number; distance: number }[] = [];
  private readonly wanted = new Set<number>();
  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: ReferenceAssets,
    capacity = 28,
  ) {
    this.limit = 0;
    this.setLimit(capacity);
  }
  /** Show at most this many; people are made the first time the limit rises past them. */
  setLimit(limit: number) {
    for (let i = this.slots.length; i < limit; i++) {
      const avatar = new Avatar(this.assets, crowdAppearance(i));
      avatar.root.visible = false;
      this.scene.add(avatar.root);
      this.slots.push({ index: -1, avatar, skipped: 0, owed: 0 });
    }
    this.limit = limit;
  }
  update(walkers: readonly CrowdPose[], focus: Position2D, dt = 1 / 60) {
    let count = 0;
    for (let index = 0; index < walkers.length; index++) {
      const walker = walkers[index];
      const distance = (walker.x - focus.x) ** 2 + (walker.z - focus.z) ** 2;
      if (distance >= 220 ** 2) continue;
      const item = (this.near[count] ??= { index: 0, distance: 0 });
      item.index = index;
      item.distance = distance;
      count++;
    }
    this.near.length = count;
    this.near.sort(byDistance);
    const shown = Math.min(count, this.limit, this.slots.length);
    this.wanted.clear();
    for (let k = 0; k < shown; k++) this.wanted.add(this.near[k].index);
    for (const slot of this.slots)
      if (!this.wanted.has(slot.index)) {
        slot.index = -1;
        slot.avatar.root.visible = false;
      }
    for (let k = 0; k < shown; k++) {
      const { index, distance } = this.near[k];
      let slot = this.slots.find((item) => item.index === index);
      if (!slot) {
        const looks = crowdAppearance(index);
        slot =
          this.slots.find(
            (item) => item.index === -1 && item.avatar.appearance.body === looks.body,
          ) ?? this.slots.find((item) => item.index === -1)!;
        slot.index = index;
        slot.skipped = slot.owed = 0;
        slot.avatar.setAppearance(looks);
      }
      slot.avatar.setShadows(distance < 30 ** 2);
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
      // Far away, a pose every second or third frame is indistinguishable.
      slot.owed += dt;
      const every = distance > 100 ** 2 ? 3 : distance > 55 ** 2 ? 2 : 1;
      if (++slot.skipped < every) continue;
      slot.skipped = 0;
      const step = slot.owed;
      slot.owed = 0;
      slot.avatar.pose(
        walker.phase,
        fallen ? 0 : walker.speed * (walker.injured ? 0.45 : 1),
        false,
        0,
        false,
        step,
        { dead: fallen, clip: walker.talking ? 'Idle_Talking_Loop' : undefined },
      );
    }
  }
  /**
   * Show every hidden person for a moment, so the renderer can prepare their shaders while
   * loading instead of stalling the first time someone walks into view. Returns the undo.
   */
  revealForWarmup() {
    const hidden = this.slots.filter((slot) => !slot.avatar.root.visible);
    for (const slot of hidden) slot.avatar.root.visible = true;
    return () => {
      for (const slot of hidden) slot.avatar.root.visible = false;
    };
  }
  get visibleCount() {
    return this.slots.filter((slot) => slot.avatar.root.visible).length;
  }
  isVisible(index: number) {
    return this.slots.some((slot) => slot.index === index && slot.avatar.root.visible);
  }
}
