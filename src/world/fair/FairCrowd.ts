import * as THREE from 'three';
import { FAIR } from '../../../shared/fair.js';
import type { OutfitStyle } from '../../../shared/outfits.js';
import { UNIFORMS } from '../../../shared/outfits.js';
import type { ReferenceAssets } from '../../assets/ReferenceAssets.js';
import { crowdAppearance } from '../../core/Appearance.js';
import { Avatar } from '../../entities/Avatar.js';
import { plainer } from '../../rendering/Simpler.js';
import { CHEW, doing, type Doing, type Person } from './People.js';
import { handheld, type Held } from './Treats.js';
import type { Hold } from './Ride.js';

/** How many are drawn as real people, by graphics quality; the rest are simple figures. */
const DETAILED = { high: 30, medium: 22, low: 12 } as const;
export type Quality = keyof typeof DETAILED;
/** Simple figures are drawn this near, m. */
const FAR = 260;
const STAFF: OutfitStyle = UNIFORMS.clerk;

const hand = new THREE.Vector3(),
  pole = new THREE.Vector3(),
  mouth = new THREE.Vector3(),
  turn = new THREE.Quaternion(),
  matrix = new THREE.Matrix4(),
  scale = new THREE.Vector3(),
  up = new THREE.Vector3(0, 1, 0),
  tint = new THREE.Color();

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
/** How far up to the mouth the hand is, `t` seconds into a bite. */
export const lifted = (t: number) =>
  THREE.MathUtils.smoothstep(t, 0.3, 1.2) * (1 - THREE.MathUtils.smoothstep(t, 1.9, 2.8));
/** One hand to the mouth and back, with a nod and some chewing. Call after posing. */
export function eat(avatar: Avatar, t: number, seated = false) {
  const lift = lifted(t);
  avatar.root.updateWorldMatrix(true, false);
  if (avatar.headPosition(mouth)) {
    avatar.root.worldToLocal(mouth);
    const y = THREE.MathUtils.lerp(seated ? 1 : 1.12, mouth.y - 0.13, lift),
      z = THREE.MathUtils.lerp(-0.34, mouth.z - 0.2, lift),
      x = THREE.MathUtils.lerp(0.17, 0.04, lift);
    handTo(avatar, 'r', x, y, z);
  }
  avatar.turn('Head', -0.12 * lift + (t > 2.2 ? Math.max(0, Math.sin(t * 13)) * 0.035 : 0));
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
 * them stand simple figures, five instanced shapes for all the rest.
 */
export class FairCrowd {
  private readonly slots: Slot[] = [];
  private assets: ReferenceAssets | null = null;
  readonly now: Doing[];
  private readonly near: { index: number; d: number }[] = [];
  private readonly wanted = new Set<number>();
  private readonly shapes: Record<'torso' | 'head' | 'hair' | 'legs' | 'lap', THREE.InstancedMesh>;
  private frame = 0;
  /** Someone the player is talking to or standing in for: not drawn. */
  hidden: ReadonlySet<number> = new Set();
  constructor(
    private readonly scene: THREE.Scene,
    readonly people: readonly Person[],
    private readonly quality: () => Quality,
  ) {
    this.now = people.map(doing);
    const make = (geometry: THREE.BufferGeometry, color = 0xffffff) => {
      const mesh = new THREE.InstancedMesh(
        geometry,
        new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
        people.length,
      );
      mesh.name = 'Fair people';
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.position.set(FAIR.x, FAIR.elevation, FAIR.z);
      scene.add(mesh);
      return mesh;
    };
    const capsule = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 2, 7);
    const merge = (parts: THREE.BufferGeometry[]) => {
      const all = parts.map((p) => p.toNonIndexed());
      const out = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv']) {
        const size = name === 'uv' ? 2 : 3;
        const array = all.flatMap((g) => Array.from(g.getAttribute(name).array));
        out.setAttribute(name, new THREE.Float32BufferAttribute(array, size));
      }
      return out;
    };
    this.shapes = {
      torso: make(
        merge([
          capsule(0.17, 0.3).scale(1.15, 1, 0.75).translate(0, 1.18, 0),
          capsule(0.05, 0.42).rotateZ(0.12).translate(-0.25, 1.13, 0),
          capsule(0.05, 0.42).rotateZ(-0.12).translate(0.25, 1.13, 0),
        ]),
      ),
      head: make(
        new THREE.SphereGeometry(0.115, 8, 7).scale(0.9, 1.15, 1).translate(0, 1.64, -0.01),
      ),
      hair: make(
        new THREE.SphereGeometry(0.125, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55)
          .scale(0.95, 1.1, 1.05)
          .rotateX(0.35)
          .translate(0, 1.67, 0.015),
      ),
      legs: make(
        merge([
          capsule(0.075, 0.72).translate(-0.095, 0.45, 0),
          capsule(0.075, 0.72).translate(0.095, 0.45, 0),
        ]),
        0xffffff,
      ),
      lap: make(
        merge(
          [-0.1, 0.1].flatMap((x) => [
            capsule(0.075, 0.34)
              .rotateX(Math.PI / 2)
              .translate(x, 0.93, -0.22),
            capsule(0.065, 0.36).translate(x, 0.66, -0.44),
          ]),
        ),
      ),
    };
    const skins = [0xe8b692, 0xc98f68, 0x9a6544, 0xdba57e],
      shirts = [
        0xd4553d, 0x3c78c2, 0xe9c24a, 0x5a9e5e, 0xf0ebe0, 0xb65aa2, 0x37a3a0, 0x6b5a94, 0xe58a3c,
      ],
      trousers = [0x2d3b52, 0x4a4038, 0x23262e, 0x6d6250],
      hairs = [0x231c1a, 0x3f2a1e, 0x14131a, 0x6b4a2e];
    this.tints = people.map(({ look, staff }) => ({
      torso: staff ? 0xb2382f : shirts[(look * 7) % 9]!,
      head: skins[look % 4]!,
      hair: hairs[(look * 3) % 4]!,
      legs: trousers[(look * 5) % 4]!,
      lap: trousers[(look * 5) % 4]!,
    }));
  }
  private readonly tints: Record<'torso' | 'head' | 'hair' | 'legs' | 'lap', number>[];
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  get detailed() {
    return this.slots.filter((slot) => slot.avatar.root.visible).length;
  }
  private slot(person: Person): Slot | null {
    const body = crowdAppearance(person.look).body;
    const free = this.slots.find((s) => s.person < 0 && s.avatar.appearance.body === body);
    if (free) return free;
    if (this.slots.length < DETAILED[this.quality()] && this.assets) {
      const avatar = new Avatar(this.assets, crowdAppearance(person.look), null);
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
    for (const shape of Object.values(this.shapes)) shape.visible = false;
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
      slot.avatar.setAppearance(crowdAppearance(person.look));
      slot.avatar.setOutfit(person.staff ? STAFF : null);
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
    if (slot.held) level(slot.grip, now.angle);
  }
  /** Everyone without a body of their own. */
  private simple(count: number, shown: ReadonlySet<number>, clock: number) {
    const { shapes } = this;
    let standing = 0,
      sitting = 0,
      all = 0;
    const put = (shape: THREE.InstancedMesh, at: number, color: number) => {
      shape.setMatrixAt(at, matrix);
      shape.setColorAt(at, tint.setHex(color));
    };
    for (let k = 0; k < count; k++) {
      const { index } = this.near[k]!;
      if (shown.has(index)) continue;
      const now = this.now[index]!,
        { size } = this.people[index]!,
        colors = this.tints[index]!;
      const sits = !!now.seat || now.act === 'sit' || now.act === 'sitEat' || now.act === 'mat';
      if (now.seat) {
        now.seat.getWorldQuaternion(turn);
        hand.set(0, sits ? 0.45 - 0.9 * size : 0, 0).applyQuaternion(turn);
      } else {
        turn.setFromAxisAngle(up, now.angle);
        const bob =
          now.act === 'walk' || now.act === 'run'
            ? Math.abs(Math.sin(clock * (now.act === 'run' ? 9 : 5.5) + index)) * 0.045
            : now.act === 'dance' || now.act === 'cheer'
              ? Math.abs(Math.sin(clock * 5 + index)) * 0.08
              : 0;
        hand.set(0, bob + (sits ? (now.act === 'mat' ? 0.1 : 0.45) - 0.9 * size : 0), 0);
      }
      matrix.compose(mouth.set(now.x, now.y, now.z).add(hand), turn, scale.setScalar(size));
      put(shapes.torso, all, colors.torso);
      put(shapes.head, all, colors.head);
      put(shapes.hair, all, colors.hair);
      all++;
      if (sits) put(shapes.lap, sitting++, colors.lap);
      else put(shapes.legs, standing++, colors.legs);
    }
    for (const [shape, n] of [
      [shapes.torso, all],
      [shapes.head, all],
      [shapes.hair, all],
      [shapes.legs, standing],
      [shapes.lap, sitting],
    ] as const) {
      shape.visible = n > 0;
      shape.count = n;
      shape.instanceMatrix.needsUpdate = true;
      if (shape.instanceColor) shape.instanceColor.needsUpdate = true;
    }
  }
}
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
      if (now.carry) {
        avatar.root.updateWorldMatrix(true, false);
        if (now.bite || seed % 2) eat(avatar, beat % CHEW);
        else handTo(avatar, 'r', 0.22, 1.12, -0.32);
      }
      return;
    case 'run':
      avatar.pose(0, Math.max(4.5, now.speed * 1.6), false, 0, false, dt);
      return;
    case 'ride':
      avatar.seat('passenger', dt);
      holdOn(avatar, now.hold, now.thrill, beat, bold);
      return;
    case 'sit':
    case 'sitEat':
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Idle_Loop' });
      if (now.act === 'sitEat') eat(avatar, beat % CHEW, true);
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
      eat(avatar, beat % CHEW);
      return;
    default:
      avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
      if (now.carry) {
        avatar.root.updateWorldMatrix(true, false);
        handTo(avatar, 'r', 0.22, 1.12, -0.32);
      }
  }
}
