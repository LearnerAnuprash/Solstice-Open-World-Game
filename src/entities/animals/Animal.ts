import * as THREE from 'three';
import type { AnimalModel } from './AnimalModels.js';
import type { AnimalKind } from './Coats.js';
import { clamp, damp } from '../../core/math.js';

/** One way of going: when each foot falls, and how long it stays down. */
interface Gait {
  /** When in the stride each foot lands: left hind, left fore, right hind, right fore. */
  beats: readonly [number, number, number, number];
  /** The share of the stride each foot is on the ground. */
  duty: number;
  /** How high the feet are picked up, and how far the wrist and hock fold, by leg length. */
  lift: number;
  fold: number;
  /** Rise and fall of the body, rocking fore and aft, and bending of the back. */
  bob: number;
  rock: number;
  bend: number;
  /** Bobs in one stride. */
  beatsPer: number;
}
const GAITS = {
  /** Four even beats, each hind foot followed by the fore on its side. */
  walk: {
    beats: [0, 0.25, 0.5, 0.75],
    duty: 0.64,
    lift: 0.09,
    fold: 0.75,
    bob: 0.008,
    rock: 0.012,
    bend: 0,
    beatsPer: 2,
  },
  /** Two beats: diagonal pairs, with a spring between them. */
  trot: {
    beats: [0, 0.5, 0.5, 0],
    duty: 0.42,
    lift: 0.17,
    fold: 1.25,
    bob: 0.032,
    rock: 0.008,
    bend: 0,
    beatsPer: 2,
  },
  /** Three beats: a hind, the diagonal pair, the leading fore; then a moment in the air. */
  canter: {
    beats: [0.28, 0.6, 0, 0.3],
    duty: 0.36,
    lift: 0.21,
    fold: 1.45,
    bob: 0.05,
    rock: 0.075,
    bend: 0.06,
    beatsPer: 1,
  },
  /** Four quick beats, hinds then fores, and gathered up in the air between. */
  gallop: {
    beats: [0.12, 0.6, 0, 0.47],
    duty: 0.25,
    lift: 0.27,
    fold: 1.7,
    bob: 0.055,
    rock: 0.07,
    bend: 0.12,
    beatsPer: 1,
  },
} as const satisfies Record<string, Gait>;
type GaitName = keyof typeof GAITS;

interface Build {
  /** The speeds (m/s) above which it trots, canters and gallops. */
  shifts: readonly [number, number, number];
  /** How far a foot travels on the ground at full stretch, by leg length. */
  stretch: number;
  /** How far the back bends at a gallop: hunters are far more supple. */
  supple: number;
  /** Neck, second neck and head (radians) with its nose on the ground. */
  graze: readonly [number, number, number];
}
const BUILDS: Record<AnimalKind, Build> = {
  horse: { shifts: [2.3, 5.4, 10.5], stretch: 1.15, supple: 0.6, graze: [-1.28, -0.55, 0.42] },
  deer: { shifts: [1.7, 3.6, 7], stretch: 1.25, supple: 1.1, graze: [-1.35, -0.6, 0.45] },
  goat: { shifts: [1.2, 2.6, 4.6], stretch: 1.1, supple: 0.9, graze: [-1.25, -0.55, 0.4] },
  lion: { shifts: [1.8, 3.8, 6.5], stretch: 1.4, supple: 2.4, graze: [-0.55, -0.45, 0.15] },
  cat: { shifts: [0.8, 1.7, 3], stretch: 1.35, supple: 2.6, graze: [-0.5, -0.5, 0.2] },
  dog: { shifts: [1.3, 2.8, 5], stretch: 1.3, supple: 1.8, graze: [-0.7, -0.6, 0.35] },
  elephant: { shifts: [99, 99, 99], stretch: 0.85, supple: 0, graze: [-0.1, -0.05, 0] },
};
export interface AnimalPose {
  /** Along the ground (m/s); negative backs up. */
  speed: number;
  /** Turning (radians a second), left positive. */
  turn?: number;
  /** Nose down, eating. */
  graze?: boolean;
  /** Haunches on the ground (dogs and cats). */
  sit?: boolean;
  /** Head and ears up, looking. */
  alert?: boolean;
  /** Pleased: the tail wags. */
  happy?: boolean;
  /** A blow or a charge, 0 to 1 through it. */
  attack?: number;
  /** Off the ground, and how fast up (m/s): legs gathered for a jump. */
  air?: number | null;
  /** The slope underfoot, along its length (radians, nose up positive). */
  slope?: number;
  /** Turn of the head to one side (radians, left positive). */
  look?: number;
  dead?: boolean;
}

interface Leg {
  bones: [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone];
  fore: boolean;
  /** Its place in a gait's `beats`. */
  beat: number;
  /** Joints at rest, ahead and up from the ground. */
  root: { f: number; u: number };
  foot: { f: number; u: number };
  length: [number, number, number];
  angle: [number, number, number];
  /** Which way the first joint bends: ahead or behind. */
  bend: 1 | -1;
}
/** A segment's lean from straight down, forward positive. */
const lean = (f: number, u: number) => Math.atan2(f, -u);
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * A living animal: its skeleton moved by rule rather than by recorded clips. Feet stay where
 * they land and the body travels over them, at whatever speed it is going; the gait changes
 * by speed as a real one's does.
 */
export class Animal {
  readonly root = new THREE.Group();
  /** Tilts and falls without moving `root`. */
  readonly frame = new THREE.Group();
  readonly kind: AnimalKind;
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly legs: Leg[] = [];
  private readonly body: THREE.SkinnedMesh;
  private readonly shapes: { full: THREE.BufferGeometry; plain: THREE.BufferGeometry };
  private readonly build: Build;
  private readonly tail: THREE.Bone[] = [];
  private readonly trunk: THREE.Bone[] = [];
  private readonly rest: { body: THREE.Vector3; chest: THREE.Vector3; hips: THREE.Vector3 };
  /** Leg length, hip to ground. */
  readonly leg: number;
  /** Where it is in its stride, 0 to 1, and the gait it is in, blended. */
  phase = Math.random();
  private readonly now = { ...GAITS.walk, beats: [...GAITS.walk.beats] as number[] };
  private time = Math.random() * 100;
  private readonly held = {
    graze: 0,
    sit: 0,
    alert: 0,
    air: 0,
    dead: 0,
    move: 0,
    turn: 0,
    look: 0,
    slope: 0,
    happy: 0,
  };
  private fallSide: 1 | -1 = 1;
  /** A foot came down (for hoofbeats): how many this frame. */
  footfalls = 0;
  private down = [false, false, false, false];
  constructor(
    model: AnimalModel,
    coat: string,
    readonly scale = 1,
  ) {
    this.kind = model.kind;
    this.build = BUILDS[model.kind];
    const bones = model.bones.map((spec) => {
      const bone = new THREE.Bone();
      bone.name = spec.name;
      this.bones.set(spec.name, bone);
      return bone;
    });
    model.bones.forEach((spec, i) => {
      const parent = spec.parent < 0 ? null : model.bones[spec.parent]!;
      const at = new THREE.Vector3(...spec.at);
      if (parent) at.sub(new THREE.Vector3(...parent.at));
      bones[i]!.position.copy(at);
      if (parent) bones[spec.parent]!.add(bones[i]!);
      else this.frame.add(bones[i]!);
    });
    const place = (name: string) => {
      const { at } = model.bones.find((b) => b.name === name)!;
      return new THREE.Vector3(...at);
    };
    this.rest = { body: place('body'), chest: place('chest'), hips: place('hips') };
    for (let i = 1; this.bones.has(`tail${i}`); i++) this.tail.push(this.bones.get(`tail${i}`)!);
    for (let i = 1; this.bones.has(`trunk${i}`); i++) this.trunk.push(this.bones.get(`trunk${i}`)!);
    for (const [fore, side, beat] of [
      [false, 'L', 0],
      [true, 'L', 1],
      [false, 'R', 2],
      [true, 'R', 3],
    ] as const) {
      const names = ['A', 'B', 'C', 'D'].map((j) => `${fore ? 'fore' : 'hind'}${j}${side}`);
      const p = names.map((n) => place(n)).map((v) => ({ f: -v.z, u: v.y }));
      const segment = (i: number) => ({ f: p[i + 1]!.f - p[i]!.f, u: p[i + 1]!.u - p[i]!.u });
      const segments = [segment(0), segment(1), segment(2)];
      const straight = lean(p[3]!.f - p[0]!.f, p[3]!.u - p[0]!.u);
      const angle = segments.map((s) => lean(s.f, s.u)) as [number, number, number];
      this.legs.push({
        bones: names.map((n) => this.bones.get(n)!) as Leg['bones'],
        fore,
        beat,
        root: p[0]!,
        foot: p[3]!,
        length: segments.map((s) => Math.hypot(s.f, s.u)) as [number, number, number],
        angle,
        bend: angle[0] > straight ? 1 : -1,
      });
    }
    this.leg = this.legs[0]!.root.u;
    const { full, plain, hair } = model.dress(coat);
    this.shapes = { full, plain };
    this.root.add(this.frame);
    this.frame.scale.setScalar(scale);
    this.frame.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const skinned = new THREE.SkinnedMesh(geometry, material);
      skinned.castShadow = skinned.receiveShadow = true;
      // Poses reach outside the resting bounds; whoever owns it hides it when far away.
      skinned.frustumCulled = false;
      this.frame.add(skinned);
      skinned.bind(skeleton, new THREE.Matrix4());
      return skinned;
    };
    this.body = mesh(full, model.material);
    if (hair) mesh(hair, model.hairMaterial);
  }
  bone(name: string) {
    return this.bones.get(name)!;
  }
  /** Drawn with fewer triangles, for one far off. */
  setPlain(plain: boolean) {
    const shape = plain ? this.shapes.plain : this.shapes.full;
    if (this.body.geometry !== shape) this.body.geometry = shape;
  }
  /** The gait for a speed. */
  private gaitAt(speed: number): GaitName {
    const [trot, canter, gallop] = this.build.shifts;
    return speed > gallop ? 'gallop' : speed > canter ? 'canter' : speed > trot ? 'trot' : 'walk';
  }
  gait: GaitName = 'walk';
  update(dt: number, pose: AnimalPose) {
    const { now, held, build, bones } = this;
    this.time += dt;
    const { time } = this;
    const speed = Math.abs(pose.speed) / this.scale;
    // A little slack either side of a change, so it does not dither between two gaits.
    const wanted = this.gaitAt(speed);
    if (
      wanted !== this.gait &&
      this.gaitAt(speed * 1.08) !== this.gait &&
      this.gaitAt(speed * 0.93) !== this.gait
    )
      this.gait = wanted;
    const gait: Gait = GAITS[this.gait];
    for (const key of ['duty', 'lift', 'fold', 'bob', 'rock', 'bend'] as const)
      now[key] = damp(now[key], gait[key], 5, dt) as never;
    gait.beats.forEach((beat, i) => {
      let gap = beat - now.beats[i]!;
      gap -= Math.round(gap);
      now.beats[i] = now.beats[i]! + gap * (1 - Math.exp(-5 * dt));
    });
    if (pose.dead && !held.dead) this.fallSide = Math.sin(time * 7) > 0 ? 1 : -1;
    held.graze = damp(held.graze, pose.graze ? 1 : 0, 2.4, dt);
    held.sit = damp(held.sit, pose.sit ? 1 : 0, 4, dt);
    held.alert = damp(held.alert, pose.alert ? 1 : 0, 4, dt);
    held.happy = damp(held.happy, pose.happy ? 1 : 0, 4, dt);
    held.air = damp(held.air, pose.air != null ? 1 : 0, 9, dt);
    held.move = damp(held.move, speed > 0.05 ? 1 : 0, 7, dt);
    held.turn = damp(held.turn, clamp(pose.turn ?? 0, -2.5, 2.5), 6, dt);
    held.look = damp(held.look, clamp(pose.look ?? 0, -1.1, 1.1), 4, dt);
    held.slope = damp(held.slope, clamp(pose.slope ?? 0, -0.6, 0.6), 7, dt);
    held.dead = pose.dead ? Math.min(1, held.dead + dt / 0.75) : 0;
    const { leg } = this;
    // The stride: longer as it goes faster, up to what the legs can reach.
    const reach =
      leg * Math.min(build.stretch, 0.42 + speed / (leg * 9)) * (speed > 0.05 ? 1 : 0.4);
    const rate = clamp((speed * now.duty) / Math.max(0.01, reach), 0, 4.5);
    const travel = rate ? (speed * now.duty) / rate : 0;
    this.phase = (this.phase + rate * dt * Math.sign(pose.speed || 1) + 1) % 1;
    const alive = 1 - held.dead;
    const going = held.move * alive * (1 - held.air);
    const wave = (at: number, times = 1) => Math.sin((this.phase * times + at) * Math.PI * 2);
    // The body over the feet.
    const run = this.gait === 'canter' || this.gait === 'gallop';
    const breath = Math.sin(time * (1.4 + held.move * 2.4)) * 0.004;
    const attack = pose.attack ?? 0;
    const lunge = Math.sin(Math.PI * clamp(attack, 0, 1));
    const bob = now.bob * leg * wave(run ? 0.42 : 0.1, run ? 1 : 2) * going;
    const rock = now.rock * wave(0.78) * going;
    const bend = now.bend * build.supple * wave(0.7) * going;
    const sit = held.sit * alive;
    const pitch =
      rock +
      held.slope +
      sit * 0.52 +
      held.air * clamp((pose.air ?? 0) * 0.045, -0.3, 0.32) +
      lunge * 0.12;
    const body = bones.get('body')!,
      chest = bones.get('chest')!,
      hips = bones.get('hips')!;
    const drop = sit * leg * 0.2 - bob - breath * leg;
    body.position.set(0, this.rest.body.y - drop, this.rest.body.z);
    // Leaning into a turn, more the faster it goes.
    const roll = clamp(held.turn * speed * 0.018, -0.22, 0.22) * alive;
    const sway = going * (run ? 0 : 0.03) * wave(0.12);
    body.rotation.set(pitch, sway, roll);
    chest.rotation.set(bend * 0.8, held.turn * 0.06 - sway * 1.4, 0);
    hips.rotation.set(-bend, -held.turn * 0.07 + sway * 0.4, -sway * 0.8);
    this.footfalls = 0;
    for (const leg of this.legs) this.step(leg, pitch, drop, travel, going, sit, lunge, pose);
    // Neck, head, ears.
    const graze = held.graze * alive * (1 - going * 0.7);
    const chew = Math.sin(time * 5.5) * graze;
    const nod = (run ? 0.09 * wave(0.3) : 0.055 * wave(0.05, 2)) * going;
    const glance =
      (Math.sin(time * 0.31) + Math.sin(time * 0.83 + 2)) * 0.16 * (1 - held.move) * (1 - graze);
    const aside = (held.look + glance + held.turn * 0.16) * alive;
    // Stretching out as it runs; the head stays level whatever the body does.
    const stretch = run ? -0.17 * going : 0;
    const level = -pitch * 0.55;
    const [n1, n2, h] = build.graze;
    const up = held.alert * 0.13;
    bones
      .get('neck1')!
      .rotation.set(n1 * graze + nod + stretch + level * 0.5 + up, aside * 0.34, 0);
    bones
      .get('neck2')!
      .rotation.set(n2 * graze + nod * 0.5 + stretch * 0.7 + level * 0.5 + up, aside * 0.33, 0);
    bones
      .get('head')!
      .rotation.set(
        h * graze - nod * 1.2 - stretch * 1.1 - up * 1.4 + chew * 0.02 - sit * 0.28,
        aside * 0.42,
        0,
      );
    bones.get('jaw')!.rotation.x =
      -0.06 * Math.max(0, chew) - lunge * 0.5 - (run && this.kind === 'dog' ? 0.22 : 0);
    const flick = (at: number) =>
      Math.max(0, Math.sin(time * 0.9 + at) - 0.93) * 6 * Math.sin(time * 26);
    const back = run ? 0.3 * going : 0;
    if (this.kind === 'elephant') {
      // Fanning, and spread wide when it charges.
      const fan = Math.sin(time * 1.5) * 0.16 + 0.12 + (held.alert + lunge) * 0.75;
      bones.get('earR')!.rotation.y = -fan;
      bones.get('earL')!.rotation.y = fan;
    } else {
      bones.get('earR')!.rotation.set(back + flick(0), -held.alert * 0.15, 0);
      bones.get('earL')!.rotation.set(back + flick(2.4), held.alert * 0.15, 0);
    }
    this.trail(going, run, sit, lunge, graze);
    this.fall();
  }
  /** The tail, and an elephant's trunk: each joint a little behind the one before. */
  private trail(going: number, run: boolean, sit: number, lunge: number, graze: number) {
    const { time, held } = this;
    const wag = held.happy * Math.sin(time * 15) * 0.4;
    this.tail.forEach((bone, i) => {
      const late = i * 0.7;
      const swish = Math.sin(time * 1.3 - late) * 0.09 + Math.sin(time * 0.47 - late) * 0.07;
      // It streams out behind at a run.
      const lift = run ? going * [0.5, 0.35, 0.18, 0.1, 0.05][i]! : 0;
      const flag = this.kind === 'deer' ? held.alert * 0.5 : 0;
      bone.rotation.set(
        -lift -
          flag +
          Math.sin(this.phase * Math.PI * 2 - late) * 0.1 * going +
          (i ? 0 : sit * -0.5),
        (swish + wag * (i ? 0.7 : 1) - held.turn * 0.08) * (1 - held.dead),
        0,
      );
    });
    this.trunk.forEach((bone, i) => {
      const late = i * 0.55;
      const swing =
        Math.sin(time * 1.05 - late) * 0.07 +
        Math.sin(this.phase * Math.PI * 2 - late) * 0.05 * going;
      // Raised to trumpet at a charge, curled to the mouth to eat.
      const raise = (lunge + held.alert * 0.55) * [0.55, 0.5, 0.42, 0.3, 0.2][i]!;
      const feed = graze * [0.1, -0.1, -0.35, -0.75, -0.9][i]! * (0.5 + 0.5 * Math.sin(time * 0.8));
      bone.rotation.set(raise + feed + swing * 0.5, 0, swing);
    });
  }
  /** Dead, it goes over onto its side and lies there. */
  private fall() {
    const t = ease(this.held.dead);
    this.frame.rotation.z = t * 1.46 * this.fallSide;
    this.frame.position.y = t * this.leg * 0.17 * this.scale;
    this.frame.position.x = t * this.leg * 0.45 * this.fallSide * this.scale;
  }
  /** Bring one foot to where it should be, and the leg with it. */
  private step(
    leg: Leg,
    pitch: number,
    drop: number,
    travel: number,
    going: number,
    sit: number,
    lunge: number,
    pose: AnimalPose,
  ) {
    const { now, held } = this;
    const at = (((this.phase - now.beats[leg.beat]!) % 1) + 1) % 1;
    const tall = leg.root.u;
    const planted = at < now.duty;
    let ahead: number,
      lift = 0,
      fold = 0,
      curl = 0;
    if (planted) {
      const s = at / now.duty;
      ahead = travel * (0.5 - s);
      // The heel comes up as the foot is left behind.
      curl = -0.35 * Math.max(0, s - 0.7) * 3;
    } else {
      const s = (at - now.duty) / (1 - now.duty);
      ahead = travel * (ease(s) - 0.5);
      lift = Math.sin(Math.PI * Math.pow(s, 0.85)) * now.lift * tall;
      fold = Math.sin(Math.PI * Math.min(1, s * 1.12)) * now.fold;
      curl = -Math.sin(Math.PI * Math.min(1, s * 1.25)) * 0.95;
    }
    if (planted && !this.down[leg.beat] && going > 0.5) this.footfalls++;
    this.down[leg.beat] = planted;
    ahead *= going;
    lift *= going;
    fold *= going;
    curl *= going;
    // Gathered up over a jump: fores tucked, hinds trailing.
    const { air } = held;
    if (air > 0.01) {
      lift += air * tall * (leg.fore ? 0.3 : 0.14);
      ahead += air * tall * (leg.fore ? 0.16 : -0.34);
      fold += air * (leg.fore ? 1.5 : 0.3);
      curl -= air * 0.6;
    }
    if (lunge && leg.fore && leg.beat === 3) {
      const swipe = this.kind === 'elephant' ? 0.3 : 1;
      lift += lunge * tall * 0.42 * swipe;
      ahead += lunge * tall * 0.4 * swipe;
      fold += lunge * 0.5;
    }
    if (sit && !leg.fore) ahead += sit * tall * 0.3;
    if (held.dead) {
      lift *= 1 - held.dead;
      fold += held.dead * 0.35;
      ahead += held.dead * tall * (leg.fore ? 0.16 : -0.1);
    }
    // Where the shoulder or hip has gone with the body.
    const { body, chest, hips } = this.rest;
    const joint = leg.fore ? chest : hips;
    const part = leg.fore
      ? this.bones.get('chest')!.rotation.x
      : this.bones.get('hips')!.rotation.x;
    const c = Math.cos(pitch),
      s = Math.sin(pitch);
    const jf = -joint.z + body.z,
      ju = joint.y - body.y;
    const c2 = Math.cos(pitch + part),
      s2 = Math.sin(pitch + part);
    const rf = leg.root.f + joint.z,
      ru = leg.root.u - joint.y;
    const root = {
      f: -body.z + jf * c - ju * s + rf * c2 - ru * s2,
      u: body.y - drop + ju * c + jf * s + ru * c2 + rf * s2,
    };
    // Uphill feet are higher: the ground tilts with the slope.
    const ground = Math.tan(held.slope) * (leg.foot.f + ahead) * (pose.air != null ? 0 : 1);
    const target = { f: leg.foot.f + ahead, u: leg.foot.u + lift + ground };
    const [l1, l2, l3] = leg.length;
    const [a1, a2, a3] = leg.angle;
    // The lower two joints as one link, folded at the wrist or hock.
    const folded = a3 - a2 + (leg.fore ? -fold : fold * 0.62);
    const df = l3 * Math.sin(folded),
      du = l2 + l3 * Math.cos(folded);
    const link = Math.hypot(df, du),
      skew = Math.atan2(df, du);
    const tf = target.f - root.f,
      tu = target.u - root.u;
    const distance = clamp(Math.hypot(tf, tu), Math.abs(l1 - link) + 0.001, l1 + link - 0.0005);
    const cos = clamp((l1 * l1 + distance * distance - link * link) / (2 * l1 * distance), -1, 1);
    const first = lean(tf, tu) + leg.bend * Math.acos(cos);
    const elbow = { f: root.f + l1 * Math.sin(first), u: root.u - l1 * Math.cos(first) };
    const second = lean(target.f - elbow.f, target.u - elbow.u) - skew;
    const third = second + folded;
    // As turns from how each lies at rest, less what its parents already turned.
    const t0 = pitch + part,
      t1 = first - a1,
      t2 = second - a2,
      t3 = third - a3;
    leg.bones[0].rotation.x = t1 - t0;
    leg.bones[1].rotation.x = t2 - t1;
    leg.bones[2].rotation.x = t3 - t2;
    leg.bones[3].rotation.x = curl - t3 + held.slope;
  }
  dispose() {
    this.root.removeFromParent();
    this.body.skeleton.dispose();
  }
}
