import * as THREE from 'three';
import { plainer } from '../rendering/Simpler.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { crowdAppearance } from '../core/Appearance.js';
import type { Position2D } from '../core/types.js';
import { terrainHeight } from '../world/Terrain.js';
import type { City } from '../world/City.js';
import { WEAPONS } from '../game/Weapons.js';
import { Avatar } from './Avatar.js';
import { dragPose, type Walker } from './Pedestrians.js';
import { placeBody, type TumblePose } from './Tumble.js';
import { weaponModel } from './WeaponModel.js';
import { FADES, LIES } from './Agents.js';
import { movePose } from '../game/Melee.js';

interface Slot {
  index: number;
  avatar: Avatar;
  /** The pistol this person drew, made the first time one is needed. */
  gun: THREE.Group | null;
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
  private readonly fall: TumblePose = { clip: '', time: 0, pitch: 0 };
  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: ReferenceAssets,
    capacity = 28,
    private readonly city: City | null = null,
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
      this.slots.push({ index: -1, avatar, gun: null, skipped: 0, owed: 0 });
    }
    this.limit = limit;
  }
  update(walkers: readonly Walker[], focus: Position2D, dt = 1 / 60) {
    let count = 0;
    for (let index = 0; index < walkers.length; index++) {
      const walker = walkers[index];
      // The dead fade away after a while, and are gone until someone takes their place.
      if (walker.away || (walker.health <= 0 && walker.hurtTime > LIES + FADES)) continue;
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
        slot.avatar.fade(0);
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
        slot.avatar.setOutfit(walkers[index].dress);
        if (slot.gun) slot.avatar.mountWeapon(slot.gun);
      }
      const walker = walkers[index];
      const gone = walker.health <= 0 ? (walker.hurtTime - LIES) / FADES : 0;
      if (gone <= 0) {
        slot.avatar.setShadows(distance < 30 ** 2);
        slot.avatar.setPlain(plainer(Math.sqrt(distance), slot.avatar.isPlain));
      }
      slot.avatar.fade(gone);
      slot.avatar.root.visible = true;
      this.place(slot.avatar, walker);
      const armed = walker.gun && walker.mood === 'angry' && !walker.tumble && !walker.drag;
      if (armed && !slot.gun) {
        slot.gun = new THREE.Group();
        slot.gun.add(weaponModel(WEAPONS[1], this.assets));
        slot.avatar.mountWeapon(slot.gun);
      }
      if (slot.gun) slot.gun.visible = armed;
      // Far away, a pose every second or third frame is indistinguishable.
      slot.owed += dt;
      const busy = !!walker.tumble || !!walker.drag;
      const every = busy ? 1 : distance > 100 ** 2 ? 3 : distance > 55 ** 2 ? 2 : 1;
      if (++slot.skipped < every) continue;
      slot.skipped = 0;
      const step = slot.owed;
      slot.owed = 0;
      this.pose(slot.avatar, walker, armed, step);
    }
  }
  private place(avatar: Avatar, walker: Walker) {
    const ground =
      this.city?.groundAt(walker.x, walker.z, 0.6) ?? terrainHeight(walker.x, walker.z);
    if (walker.drag) {
      avatar.root.rotation.set(0, walker.angle, 0);
      avatar.root.position.set(walker.x, dragPose(walker.drag, ground).y, walker.z);
      return;
    }
    const tumble = walker.tumble;
    if (!tumble) {
      avatar.root.rotation.set(0, walker.angle, 0);
      avatar.root.position.set(walker.x, ground + 0.02, walker.z);
      return;
    }
    const { pitch } = tumble.pose(this.fall);
    placeBody(
      avatar.root,
      walker.x,
      ground + 0.02 + tumble.height,
      walker.z,
      walker.angle,
      pitch,
      tumble.fallen,
    );
  }
  private pose(avatar: Avatar, walker: Walker, armed: boolean, dt: number) {
    const body = walker.drag ? dragPose(walker.drag, 0) : walker.tumble?.pose(this.fall);
    if (body) {
      avatar.pose(walker.phase, 0, false, 0, false, dt, {
        move: { clip: body.clip, time: body.time, body: true },
      });
      return;
    }
    const swing = walker.swing;
    avatar.pose(walker.phase, walker.pace, armed, armed ? walker.recoil : 0, false, dt, {
      aiming: armed,
      stance: walker.mood === 'angry' && !armed ? 'fists' : undefined,
      move: swing
        ? { ...movePose(swing.move, swing.time), body: swing.move.body || walker.pace < 0.3 }
        : undefined,
      flinch: walker.flinch ?? undefined,
      clip:
        walker.talking || (walker.chatty && walker.pace < 0.2) ? 'Idle_Talking_Loop' : undefined,
    });
  }
  /**
   * Show every hidden person for a moment, so the renderer can prepare their shaders while
   * loading instead of stalling the first time someone walks into view. Returns the undo.
   */
  revealForWarmup() {
    const hidden = this.slots.filter((slot) => !slot.avatar.root.visible);
    for (const slot of hidden) {
      slot.avatar.root.visible = true;
      // Work out how they look from afar now, not when they first walk off.
      slot.avatar.setPlain(true);
      slot.avatar.setPlain(false);
    }
    // And one half gone, for the way the dead dissolve.
    this.slots[0]?.avatar.fade(0.5);
    return () => {
      this.slots[0]?.avatar.fade(0);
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
