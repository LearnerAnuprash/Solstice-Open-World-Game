import * as THREE from 'three';
import { FAIR } from '../../../shared/fair.js';
import type { OutfitStyle } from '../../../shared/outfits.js';
import { UNIFORMS } from '../../../shared/outfits.js';
import type { ReferenceAssets } from '../../assets/ReferenceAssets.js';
import { Avatar } from '../../entities/Avatar.js';
import { plainer } from '../../rendering/Simpler.js';
import { doing, type Doing, type Person } from './People.js';
import { handheld, type Held } from './Treats.js';
import { holdFood } from './Grip.js';
import { FarPeople, STEPS, festive, visitor, type Stance } from './FarPeople.js';
import type { Hold } from './Ride.js';

/** How many are drawn as real people, by graphics quality; the rest are simple figures. */
const DETAILED = { high: 30, medium: 22, low: 12 } as const;
export type Quality = keyof typeof DETAILED;
/** Simple figures are drawn this near, m. */
const FAR = 260;
/** Red and gold, for whoever works here. */
const STAFF: OutfitStyle = {
  ...UNIFORMS.clerk,
  peasant: 1,
  tint: 0xd8402e,
  hat: 'cap',
  hatColor: 0xb3211c,
};

const hand = new THREE.Vector3(),
  pole = new THREE.Vector3(),
  mouth = new THREE.Vector3(),
  turn = new THREE.Quaternion(),
  matrix = new THREE.Matrix4(),
  scale = new THREE.Vector3(),
  up = new THREE.Vector3(0, 1, 0);

/** A hand to a point given in the avatar's own frame: x to its right, −z ahead. */
export function handTo(
  avatar: Avatar,
  side: 'l' | 'r',
  x: number,
  y: number,
  z: number,
  weight = 1,
) {
  const sign = side === 'r' ? 1 : -1;
  avatar.root.localToWorld(hand.set(x * sign, y, z));
  pole.set(sign * 0.7, -1, 0.35).transformDirection(avatar.root.matrixWorld);
  avatar.reach(side, hand, pole, weight);
}
/** Carry something, or eat it: the way it is held if it has one, or just out in front. */
export function carryIt(
  avatar: Avatar,
  grip: THREE.Object3D,
  id: string,
  eaten: number,
  t: number,
  angle: number,
  seated = false,
) {
  if (holdFood(avatar, grip, id, eaten, t, seated)) return;
  avatar.root.updateWorldMatrix(true, false);
  handTo(avatar, 'r', 0.22, 1.12, -0.32);
  grip.position.set(0, 0.09, 0);
  level(grip, angle);
}
/** Hands for a seat on a ride, thrown up when it frightens them. */
export function holdOn(avatar: Avatar, hold: Hold, thrill: number, time: number, bold: boolean) {
  avatar.root.updateWorldMatrix(true, false);
  if (bold && thrill > 0.35 && hold !== 'wheel') {
    const shake = Math.sin(time * 17) * 0.03;
    for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.34 + shake, 1.62 + shake, -0.2);
    avatar.turn('Head', 0.12);
    return;
  }
  const wide = hold === 'pole' ? 0.03 : hold === 'chains' ? 0.25 : hold === 'wheel' ? 0.16 : 0.2;
  const height =
    hold === 'pole'
      ? 1.12
      : hold === 'chains'
        ? 1.05
        : hold === 'wheel'
          ? 0.94
          : hold === 'lap'
            ? 0.62
            : 0.86;
  const ahead = hold === 'chains' ? -0.02 : hold === 'pole' ? -0.3 : hold === 'lap' ? -0.28 : -0.4;
  handTo(avatar, 'l', wide, height + (hold === 'pole' ? 0.16 : 0), ahead);
  handTo(avatar, 'r', wide, height, ahead);
}
/** Put a body into a ride's seat: the seat's frame is where the feet go, turned its way. */
export function sitIn(avatar: Avatar, seat: THREE.Object3D, size = 1) {
  seat.updateWorldMatrix(true, false);
  seat.matrixWorld.decompose(avatar.root.position, turn, scale);
  // The seated clips sit at 45 cm; someone smaller is raised onto the cushion.
  if (size < 1) avatar.root.position.add(hand.set(0, 0.45 * (1 - size), 0).applyQuaternion(turn));
  avatar.root.quaternion.copy(turn);
}

interface Slot {
  person: number;
  avatar: Avatar;
  held: Held | null;
  what: string;
  grip: THREE.Group;
  owed: number;
}
/**
 * The people at the fair. Those nearest the camera are real, dressed and animated; behind
 * them stand the same people baked into plain shapes, one draw call for all the rest.
 */
export class FairCrowd {
  private readonly slots: Slot[] = [];
  private assets: ReferenceAssets | null = null;
  readonly now: Doing[];
  private readonly near: { index: number; d: number }[] = [];
  private readonly wanted = new Set<number>();
  private frame = 0;
  /** Someone the player is talking to or standing in for: not drawn. */
  hidden: ReadonlySet<number> = new Set();
  constructor(
    private readonly scene: THREE.Scene,
    readonly people: readonly Person[],
    private readonly quality: () => Quality,
  ) {
    this.now = people.map(doing);
    this.far = new FarPeople(
      scene,
      people.length,
      new THREE.Vector3(FAIR.x, FAIR.elevation, FAIR.z),
    );
  }
  /** Those further off, worked out while loading. */
  private readonly far: FarPeople;
  prepare(assets: ReferenceAssets) {
    this.far.prepare(assets, STAFF, (avatar, stance) => {
      if (stance === 'cheer')
        for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.36, 1.72, -0.16);
      else if (stance === 'carry') handTo(avatar, 'r', 0.19, 1.2, -0.3);
      else if (stance === 'talk') handTo(avatar, 'l', 0.3, 1.18, -0.3, 0.85);
      else if (stance === 'sit') holdOn(avatar, 'lap', 0, 0, false);
    });
  }
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  get detailed() {
    return this.slots.filter((slot) => slot.avatar.root.visible).length;
  }
  private slot(person: Person): Slot | null {
    const body = visitor(person.look).body;
    const free = this.slots.find((s) => s.person < 0 && s.avatar.appearance.body === body);
    if (free) return free;
    if (this.slots.length < DETAILED[this.quality()] && this.assets) {
      const avatar = new Avatar(this.assets, visitor(person.look), null);
      const grip = new THREE.Group();
      avatar.hold('r', grip);
      this.scene.add(avatar.root);
      const slot = { person: -1, avatar, held: null, what: '', grip, owed: 0 };
      this.slots.push(slot);
      return slot;
    }
    return this.slots.find((s) => s.person < 0) ?? null;
  }
  hide() {
    for (const slot of this.slots) {
      slot.person = -1;
      slot.avatar.root.visible = false;
    }
    this.far.hide();
  }
  update(dt: number, clock: number, eye: THREE.Vector3, ahead: THREE.Vector3) {
    this.frame++;
    const ex = eye.x - FAIR.x,
      ey = eye.y - FAIR.elevation,
      ez = eye.z - FAIR.z;
    let count = 0;
    this.people.forEach((person, i) => {
      const now = this.now[i]!;
      now.y = now.speed = now.thrill = now.bite = 0;
      now.chew = -1;
      now.carry = now.seat = null;
      now.away = false;
      person.at(clock, now);
      if (now.away || this.hidden.has(i)) return void (now.away = true);
      if (now.seat) {
        const at = (now.seat as THREE.Object3D).getWorldPosition(mouth);
        now.x = at.x - FAIR.x;
        now.y = at.y - FAIR.elevation;
        now.z = at.z - FAIR.z;
      }
      const dx = now.x - ex,
        dy = now.y - ey,
        dz = now.z - ez,
        d = Math.hypot(dx, dy, dz);
      if (d > FAR) return;
      const item = (this.near[count++] ??= { index: 0, d: 0 });
      item.index = i;
      // Whoever is behind the camera can wait for a better body.
      item.d = d > 6 && dx * ahead.x + dy * ahead.y + dz * ahead.z < 0 ? d + 60 : d;
    });
    this.near.length = count;
    this.near.sort((a, b) => a.d - b.d);
    const limit = Math.min(DETAILED[this.quality()], count);
    this.wanted.clear();
    for (let k = 0; k < limit; k++) this.wanted.add(this.near[k]!.index);
    const shown = new Set<number>();
    for (const slot of this.slots)
      if (slot.person >= 0 && this.wanted.has(slot.person)) shown.add(slot.person);
      else {
        slot.person = -1;
        slot.avatar.root.visible = false;
      }
    // One newcomer dressed each frame, so walking through the crowd never stops the game.
    let dressed = 0;
    for (let k = 0; k < limit; k++) {
      const { index } = this.near[k]!;
      if (shown.has(index)) continue;
      if (dressed++ >= 1) break;
      const person = this.people[index]!;
      const slot = this.slot(person);
      if (!slot) break;
      slot.person = index;
      slot.owed = 0;
      slot.avatar.setAppearance(visitor(person.look));
      slot.avatar.setOutfit(person.staff ? STAFF : festive(person.look));
      slot.avatar.root.visible = true;
      shown.add(index);
    }
    for (const slot of this.slots) if (slot.person >= 0) this.show(slot, dt, clock, ex, ey, ez);
    this.simple(count, shown, clock);
  }
  /** Everyone as they were at another moment, all as simple figures, for one photograph. */
  still(clock: number, eye: THREE.Vector3) {
    for (const slot of this.slots) slot.avatar.root.visible = false;
    let count = 0;
    this.people.forEach((person, i) => {
      const now = this.now[i]!;
      now.y = now.speed = now.thrill = now.bite = 0;
      now.chew = -1;
      now.carry = now.seat = null;
      now.away = false;
      person.at(clock, now);
      if (now.away) return;
      if (now.seat) {
        const at = (now.seat as THREE.Object3D).getWorldPosition(mouth);
        now.x = at.x - FAIR.x;
        now.y = at.y - FAIR.elevation;
        now.z = at.z - FAIR.z;
      }
      // Nobody pushes in front of the lens.
      const d = Math.hypot(now.x - eye.x + FAIR.x, now.z - eye.z + FAIR.z);
      if (d < 5) return;
      const item = (this.near[count++] ??= { index: 0, d: 0 });
      item.index = i;
      item.d = d;
    });
    this.simple(count, new Set(), clock);
  }
  private show(slot: Slot, dt: number, clock: number, ex: number, ey: number, ez: number) {
    const now = this.now[slot.person]!,
      person = this.people[slot.person]!,
      { avatar } = slot;
    const d = Math.hypot(now.x - ex, now.y - ey, now.z - ez);
    avatar.root.visible = true;
    avatar.setShadows(d < 16);
    avatar.setPlain(plainer(d, avatar.isPlain));
    avatar.root.scale.setScalar(person.size);
    this.carry(slot, now, clock);
    if (now.seat) sitIn(avatar, now.seat, person.size);
    else {
      avatar.root.position.set(FAIR.x + now.x, FAIR.elevation + now.y + 0.05, FAIR.z + now.z);
      avatar.root.rotation.set(0, now.angle, 0);
    }
    slot.owed += dt;
    // Further off, a pose every other frame looks the same.
    if (d > 22 && (this.frame + slot.person) % 2) return;
    pose(avatar, now, clock, slot.person, slot.owed);
    if (now.carry && slot.held && HANDS_FREE.has(now.act))
      carryIt(avatar, slot.grip, now.carry, now.bite, now.chew, now.angle, now.act === 'sitEat');
    else if (slot.held) level(slot.grip, now.angle);
    slot.owed = 0;
  }
  private carry(slot: Slot, now: Doing, clock: number) {
    const what = now.carry ? `${now.carry}/${now.bite}` : '';
    if (what !== slot.what) {
      slot.what = what;
      slot.grip.clear();
      slot.held = now.carry ? handheld(now.carry, now.bite) : null;
      if (slot.held) slot.grip.add(slot.held.group);
    }
    slot.held?.update?.(clock + slot.person);
  }
  /** Everyone without a body of their own. */
  private simple(count: number, shown: ReadonlySet<number>, clock: number) {
    const { far } = this;
    far.begin();
    for (let k = 0; k < count; k++) {
      const { index } = this.near[k]!;
      if (shown.has(index)) continue;
      const now = this.now[index]!,
        { size, look, staff } = this.people[index]!;
      const sits = !!now.seat || SITTING.has(now.act);
      let stance: Stance = 'stand';
      let bob = 0;
      if (sits) stance = 'sit';
      else if (now.act === 'walk' || now.act === 'run' || now.act === 'pole') {
        // A stride takes as long as the legs need for the ground they cover.
        const cycle = (clock * Math.max(1, now.speed)) / (1.35 * size) + index * 0.37;
        stance = `walk${Math.floor((cycle % 1) * STEPS)}`;
        if (now.act === 'run') bob = Math.abs(Math.sin(cycle * Math.PI * 2)) * 0.06;
      } else if (now.act === 'dance' || now.act === 'cheer' || now.act === 'jump') {
        const beat = clock * 1.8 + index * 0.31;
        stance = Math.floor(beat) % 3 ? 'cheer' : 'talk';
        bob = Math.abs(Math.sin(beat * Math.PI)) * (now.act === 'jump' ? 0.2 : 0.05);
      } else if (now.carry) stance = 'carry';
      else if (now.act !== 'stand' && Math.floor(clock * 0.4 + index * 0.7) % 3) stance = 'talk';
      if (now.seat) {
        now.seat.getWorldQuaternion(turn);
        hand.set(0, 0.45 * (1 - size), 0).applyQuaternion(turn);
      } else {
        turn.setFromAxisAngle(up, now.angle);
        hand.set(0, 0.05 + bob - (now.act === 'mat' ? 0.36 * size : 0), 0);
      }
      matrix.compose(mouth.set(now.x, now.y, now.z).add(hand), turn, scale.setScalar(size));
      far.add(look, !!staff, stance, matrix, this.near[k]!.d);
    }
    far.end();
  }
}
const SITTING: ReadonlySet<Doing['act']> = new Set(['sit', 'sitEat', 'mat', 'ride']);
/** What one can do and still have a hand for something to eat. */
const HANDS_FREE: ReadonlySet<Doing['act']> = new Set([
  'walk',
  'eat',
  'sitEat',
  'stand',
  'talk',
  'sit',
]);
const straight = new THREE.Quaternion();
/** Whatever is in a hand stands upright in the world, however the wrist is turned. */
export function level(grip: THREE.Object3D, angle: number) {
  grip.parent?.getWorldQuaternion(straight);
  grip.quaternion.copy(straight.invert()).multiply(turn.setFromAxisAngle(up, angle));
}
/** Work a real body into what someone is doing. */
export function pose(avatar: Avatar, now: Doing, clock: number, seed: number, dt: number) {
  const beat = clock + seed * 1.37;
  const bold = seed % 3 !== 0;
  switch (now.act) {
    case 'walk':
      avatar.pose(0, now.speed, false, 0, false, dt);
      return;
    case 'run':
      avatar.pose(0, Math.max(4.5, now.speed * 1.6), false, 0, false, dt);
      return;
    case 'pole': {
      avatar.pose(0, Math.max(4.2, now.speed), false, 0, false, dt);
      avatar.root.updateWorldMatrix(true, false);
      const lift = Math.sin(beat * 3.1) * 0.05;
      handTo(avatar, 'l', -0.03, 1.02 + lift, -0.31);
      handTo(avatar, 'r', 0.03, 1.42 + lift, -0.26);
      return;
    }
    case 'ride':
      avatar.seat('passenger', dt);
      holdOn(avatar, now.hold, now.thrill, beat, bold);
      return;
    case 'sit':
    case 'sitEat':
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Idle_Loop' });
      return;
    case 'mat':
      // Legs out ahead on the ground.
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Idle_Loop' });
      avatar.root.position.y -= 0.36 * avatar.root.scale.y;
      for (const side of ['l', 'r'] as const) avatar.turn(`calf_${side}`, 1.2);
      avatar.root.updateWorldMatrix(true, false);
      if (now.thrill > 0.3)
        for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.4, 1.5, -0.2);
      return;
    case 'dance':
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Dance_Loop' });
      return;
    case 'cheer': {
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
      avatar.root.updateWorldMatrix(true, false);
      const wave = Math.sin(beat * 5);
      const lift = THREE.MathUtils.smoothstep(Math.sin(beat * 0.6), -0.6, 0.2);
      handTo(avatar, 'l', 0.36 + wave * 0.1, 1.7, -0.16, bold ? lift : 0);
      if (!now.carry) handTo(avatar, 'r', 0.36 - wave * 0.1, 1.74, -0.16, lift);
      else handTo(avatar, 'r', 0.22, 1.12, -0.32);
      return;
    }
    case 'jump': {
      const hop = now.y || Math.max(0, Math.sin(beat * 6)) * 0.12;
      if (!now.y) avatar.root.position.y += hop;
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
      avatar.root.updateWorldMatrix(true, false);
      for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.42, 1.35 + hop * 0.3, -0.12);
      return;
    }
    case 'talk':
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Talking_Loop' });
      return;
    case 'photo':
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
      avatar.root.updateWorldMatrix(true, false);
      for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.08, 1.52, -0.32);
      return;
    case 'point': {
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
      avatar.root.updateWorldMatrix(true, false);
      const on = THREE.MathUtils.smoothstep(Math.sin(beat * 0.7), 0.1, 0.5);
      handTo(avatar, 'r', 0.12 + Math.sin(beat) * 0.1, 1.38, -0.58, on);
      return;
    }
    case 'play': {
      // A throw every few seconds.
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
      avatar.root.updateWorldMatrix(true, false);
      const t = beat % 3.4;
      const back = THREE.MathUtils.smoothstep(t, 0.6, 1.5),
        fling = THREE.MathUtils.smoothstep(t, 1.5, 1.72),
        down = 1 - THREE.MathUtils.smoothstep(t, 2, 2.7);
      handTo(avatar, 'r', 0.32 - fling * 0.2, 1.5, 0.12 - fling * 0.65, back * down);
      return;
    }
    case 'serve': {
      avatar.pose(0, 0, false, 0, false, dt, {
        clip: seed % 2 ? 'Idle_Talking_Loop' : 'Idle_Loop',
      });
      avatar.root.updateWorldMatrix(true, false);
      // Busy hands over the counter, and now and then a wave to come closer.
      const call = THREE.MathUtils.smoothstep(Math.sin(beat * 0.45), 0.55, 0.8);
      handTo(
        avatar,
        'l',
        0.18 + Math.sin(beat * 2.3) * 0.08,
        1.14,
        -0.38 + Math.cos(beat * 1.7) * 0.06,
        0.9,
      );
      handTo(
        avatar,
        'r',
        0.2 + call * 0.12 + Math.sin(beat * (call ? 6 : 2)) * 0.09,
        1.14 + call * 0.5,
        -0.36,
        0.9,
      );
      return;
    }
    case 'eat':
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
      return;
    default:
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
  }
}
