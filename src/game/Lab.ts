import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { Avatar } from '../entities/Avatar.js';
import type { Appearance } from '../core/Appearance.js';
import { UNIFORMS } from '../../shared/outfits.js';
import type { LabLayout, Point3, Venue } from '../world/Venues.js';
import { LINES, pick } from './Dialogue.js';
import type { Prompt } from './Heists.js';

/** Dr. Krosto: a chemist with silver hair, a beard, glasses and a lab coat. */
export const KROSTO_LOOKS: Appearance = {
  body: 'male',
  complexion: 'light',
  hair: 'parted',
  hairColor: 'silver',
  beard: true,
  outfit: 'labcoat',
};

/** What he does at each place, and for how long, before walking to the next. */
type Activity = 'mix' | 'hood' | 'eat' | 'board';
const ROUTINE: { activity: Activity; time: number }[] = [
  { activity: 'mix', time: 24 },
  { activity: 'hood', time: 10 },
  { activity: 'mix', time: 18 },
  { activity: 'eat', time: 34 },
  { activity: 'board', time: 14 },
];
/** Beyond this he is neither drawn nor animated (m). */
const AWAKE = 90;
/** Hand-held things sit in the palm: along the fingers, and out of the palm (−z). */
const PALM = new THREE.Vector3(0, 0.085, -0.035);
/** A slice lasts three bites; a bite takes this long, then a fresh slice from the box. */
const BITE = 5.5,
  FETCH = 3.5;
const SLICE_IN_HAND = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -Math.PI / 2,
);

const smooth = (t: number) => {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
/** 0 → 1 over [a, b], then back to 0 over [c, d]. */
const ramp = (t: number, a: number, b: number, c: number, d: number) =>
  t < a || t > d
    ? 0
    : t < b
      ? smooth((t - a) / (b - a))
      : t < c
        ? 1
        : 1 - smooth((t - c) / (d - c));

export interface LabContext {
  player: THREE.Vector3;
  /** Is a gun pointed at this spot? */
  aimedAt: (position: THREE.Vector3) => boolean;
  say: (text: string, urgent?: boolean) => void;
}

/**
 * Krosto Labs: the kit-of-parts furniture, glassware with coloured chemicals, a pizza box,
 * and Dr. Krosto going about his day — mixing at the bench, working in the fume hood,
 * eating pizza at his table and thinking at the whiteboard, slice in hand. His hands reach
 * for real things (the beaker, his mouth, the box) with two-joint IK on top of the
 * animation library's clips, so he handles what is in front of him wherever it stands.
 */
export class Lab {
  krosto: Avatar | null = null;
  readonly layout: LabLayout;
  private readonly group = new THREE.Group();
  private step = 0;
  /** Where he is in the routine: walking there, sitting down, at it, getting up. */
  private phase: 'walk' | 'enter' | 'work' | 'exit' = 'work';
  /** Time in the current phase, which gestures play against. */
  private clock = 0;
  /** Where he is standing or sitting. */
  readonly position = new THREE.Vector3();
  private angle = 0;
  private path: THREE.Vector3[] = [];
  private greeted = false;
  private chatter = 8;
  private scared = 0;
  // Things he handles.
  private slice!: THREE.Group;
  private flask!: THREE.Group;
  private tube!: THREE.Group;
  private beaker!: { group: THREE.Group; liquid: THREE.Mesh; material: THREE.MeshStandardMaterial };
  private beakerFill = 0.35;
  private stream!: THREE.Mesh;
  private puff!: THREE.Points;
  private puffAge = 99;
  private bubbles!: THREE.InstancedMesh;
  private flame: THREE.Object3D | null = null;
  private mouth = new THREE.Object3D();
  private bites = -1;
  // Scratch.
  private readonly target = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private readonly shoulder = new THREE.Vector3();
  private readonly palm = new THREE.Vector3();
  private readonly wrist = new THREE.Vector3();
  private readonly spare = new THREE.Vector3();
  private readonly fingers = new THREE.Vector3();
  private readonly palmUp = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  /** He is out: on a job with the crew, or in worse company. */
  away = false;
  constructor(
    private readonly scene: THREE.Scene,
    readonly venue: Venue,
  ) {
    this.layout = venue.lab!;
    this.scene.add(this.group);
    const start = this.layout.bench;
    this.position.set(start.x, start.y, start.z);
    this.angle = start.angle;
  }
  /** Furnish the lab and bring Dr. Krosto in, once models have loaded. */
  useReference(assets: ReferenceAssets) {
    if (this.krosto) return;
    for (const prop of this.layout.props) {
      const source = assets.lab.get(prop.name);
      if (!source) continue;
      const model = source.clone();
      model.position.set(prop.x, prop.y, prop.z);
      model.rotation.y = prop.angle;
      model.scale.setScalar(prop.scale ?? 1);
      // Small things on tables need not darken the shadow map.
      if (prop.y > this.venue.interior.floor + 0.5)
        model.traverse((object) => (object.castShadow = false));
      this.group.add(model);
    }
    this.glassware();
    this.pizza();
    const krosto = new Avatar(assets, KROSTO_LOOKS, UNIFORMS.doctor);
    const eyes = krosto.eyeBox();
    krosto.wearOnHead(glasses(eyes));
    // A marker at his mouth, carried by the head, for bringing food to it.
    const center = eyes?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3(0, 1.66, 0.1);
    this.mouth.position.set(center.x, center.y - 0.085, (eyes?.max.z ?? 0.12) - 0.01);
    krosto.wearOnHead(this.mouth);
    this.scene.add(krosto.root);
    this.krosto = krosto;
    this.place();
  }

  // ----- props -----

  private glassware() {
    const { benchTop, shelfTops, beaker: spot } = this.layout;
    const colors = [0x47e08a, 0x3fa9ff, 0xff5fa8, 0xffc23d, 0xa070ff, 0x3ff0e0];
    let k = 0;
    const set = (top: Point3, spots: [number, number][], along: 'x' | 'z') => {
      for (const [a, b] of spots) {
        const kind = k % 3 === 0 ? 'round' : k % 3 === 1 ? 'conical' : 'tube';
        const glass = flaskMesh(kind, colors[k % colors.length]);
        glass.position.set(top.x + (along === 'x' ? a : b), top.y, top.z + (along === 'x' ? b : a));
        this.group.add(glass);
        k++;
      }
    };
    set(
      benchTop,
      [
        [-1.15, 0.25],
        [-0.85, 0.3],
        [-0.6, 0.15],
        [0.6, 0.2],
        [0.85, 0.3],
        [1.15, 0.15],
      ],
      'x',
    );
    for (const top of shelfTops)
      set(
        top,
        [
          [-0.7, 0],
          [-0.35, 0.05],
          [0, 0],
          [0.35, 0.05],
          [0.7, 0],
        ],
        'z',
      );
    // A Bunsen burner with its blue flame.
    const burner = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({
      color: 0x8a949b,
      metalness: 0.8,
      roughness: 0.35,
    });
    burner.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.02, 16), steel));
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 8), steel);
    pipe.position.y = 0.075;
    burner.add(pipe);
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.018, 0.08, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x4f8bff,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    flame.position.y = 0.18;
    burner.add(flame);
    this.flame = flame;
    burner.position.set(benchTop.x + 0.3, benchTop.y, benchTop.z + 0.05);
    this.group.add(burner);
    // The beaker he pours into, with bubbles in it.
    const beaker = flaskMesh('beaker', 0x47e08a);
    beaker.position.set(spot.x, spot.y, spot.z);
    this.group.add(beaker);
    const liquid = beaker.getObjectByName('liquid') as THREE.Mesh;
    this.beaker = {
      group: beaker,
      liquid,
      material: liquid.material as THREE.MeshStandardMaterial,
    };
    this.bubbles = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.008, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xeafff2, transparent: true, opacity: 0.8 }),
      10,
    );
    this.bubbles.frustumCulled = false;
    this.group.add(this.bubbles);
    // What he holds while mixing: a flask in the left hand, a test tube in the right.
    this.flask = flaskMesh('conical', 0x3fa9ff);
    this.tube = flaskMesh('tube', 0xff5fa8);
    this.group.add(this.flask, this.tube);
    this.stream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 1, 6).translate(0, -0.5, 0),
      new THREE.MeshStandardMaterial({
        color: 0xff5fa8,
        emissive: 0xff5fa8,
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.stream.visible = false;
    this.group.add(this.stream);
    // The coloured puff when a mixture takes.
    const count = 40;
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i++)
      seeds.set([Math.random() - 0.5, Math.random(), Math.random() - 0.5], i * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.userData.seeds = seeds;
    this.puff = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0x9dff9a,
        map: softDot(),
        size: 0.09,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.puff.frustumCulled = false;
    this.group.add(this.puff);
  }

  private pizza() {
    const { pizza } = this.layout;
    const box = pizzaBox();
    box.position.set(pizza.x, pizza.y, pizza.z);
    box.rotation.y = 0.15;
    this.group.add(box);
    this.slice = pizzaSlice();
    this.group.add(this.slice);
  }

  // ----- the routine -----

  private get activity() {
    return ROUTINE[this.step].activity;
  }
  private spot(activity: Activity) {
    return this.layout[activity === 'eat' ? 'seat' : activity === 'mix' ? 'bench' : activity];
  }
  /** Off to the next place in the routine, by the aisle and the place's own approach. */
  private next() {
    const from = this.spot(this.activity);
    this.step = (this.step + 1) % ROUTINE.length;
    const to = this.spot(this.activity);
    const points = [from.via, this.layout.aisle, to.via, to].filter((p): p is Point3 => !!p);
    this.path = points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    // Straight on if the aisle is out of his way.
    const aisle = this.path.findIndex(
      (p) => p.x === this.layout.aisle.x && p.z === this.layout.aisle.z,
    );
    const after = this.path[aisle + 1];
    if (aisle >= 0 && after && this.position.distanceTo(after) < this.path[aisle].distanceTo(after))
      this.path.splice(aisle, 1);
    this.phase = 'walk';
    this.clock = 0;
  }
  private clipLength(name: string) {
    return this.krosto?.animator?.clips.get(name)?.duration ?? 1.5;
  }

  /** Is the player near enough to talk to him? */
  near(player: THREE.Vector3) {
    return (
      !!this.krosto?.root.visible &&
      Math.hypot(player.x - this.position.x, player.z - this.position.z) < 2.6 &&
      Math.abs(player.y - this.position.y) < 1.8
    );
  }
  prompt(player: THREE.Vector3): Prompt | null {
    return this.near(player) ? { key: 'E', text: 'Talk to Dr. Krosto' } : null;
  }
  /** E beside him: a word or two about what he is doing. */
  talk(context: LabContext) {
    const lines =
      this.phase === 'work' && this.activity === 'eat'
        ? LINES.krostoEating
        : this.phase === 'work'
          ? LINES.krostoWorking
          : LINES.krostoGreeting;
    context.say(pick(lines));
  }
  /** What he is up to, for tests and debugging. */
  get state() {
    return {
      activity: this.activity,
      phase: this.phase,
      scared: this.scared > 0,
      x: this.position.x,
      z: this.position.z,
      visible: !!this.krosto?.root.visible,
    };
  }

  update(dt: number, context: LabContext) {
    const krosto = this.krosto;
    if (!krosto) return;
    const player = context.player;
    const distance = Math.hypot(player.x - this.position.x, player.z - this.position.z);
    const awake = distance < AWAKE;
    krosto.root.visible = awake && !this.away;
    this.group.visible = awake;
    if (!awake || this.away) return;
    krosto.setShadows(distance < 35);
    const inside = this.inside(player);
    if (inside && !this.greeted) {
      this.greeted = true;
      context.say(pick(LINES.krostoGreeting));
    }
    if (!inside) this.greeted = false;
    // A gun pointed at him: he ducks and covers until it has been lowered a while.
    if (context.aimedAt(this.spare.set(this.position.x, this.position.y + 1.2, this.position.z))) {
      if (this.scared <= 0) context.say(pick(LINES.krostoScared), true);
      this.scared = 4;
    }
    this.clock += dt;
    this.hideHeld();
    if (this.scared > 0) {
      this.scared -= dt;
      this.cower(dt);
    } else {
      if (inside && (this.chatter -= dt) < 0 && this.phase === 'work') {
        this.chatter = 14 + Math.random() * 10;
        context.say(pick(this.activity === 'eat' ? LINES.krostoEating : LINES.krostoWorking));
      }
      if (this.phase === 'walk') this.walk(dt);
      else this.stay(dt);
    }
    this.effects(dt);
  }
  private inside(player: THREE.Vector3) {
    const r = this.venue.interior;
    return player.x > r.minX && player.x < r.maxX && player.z > r.minZ && player.z < r.maxZ;
  }
  private place() {
    const root = this.krosto!.root;
    root.position.copy(this.position);
    root.rotation.set(0, this.angle, 0);
  }
  private face(target: number, dt: number, rate = 5) {
    const delta = Math.atan2(Math.sin(target - this.angle), Math.cos(target - this.angle));
    this.angle += delta * Math.min(1, dt * rate);
  }
  private walk(dt: number) {
    const krosto = this.krosto!;
    const goal = this.path[0];
    if (!goal) {
      // Arrived. To sit, he first lowers himself into the chair.
      this.phase = this.activity === 'eat' ? 'enter' : 'work';
      this.clock = 0;
      this.bites = -1;
      this.stay(dt);
      return;
    }
    const dx = goal.x - this.position.x,
      dz = goal.z - this.position.z;
    const distance = Math.hypot(dx, dz);
    const speed = 1.1;
    if (distance < 0.06) this.path.shift();
    else {
      const step = Math.min(distance, speed * dt);
      this.position.x += (dx / distance) * step;
      this.position.z += (dz / distance) * step;
      // Facing -z at angle 0: the heading is atan2(-dx, -dz).
      this.face(Math.atan2(-dx, -dz), dt, 6);
    }
    this.place();
    krosto.pose(0, speed, false, 0, false, dt, { walk: 'Walk_Formal_Loop' });
  }
  /** At a place: settle to face it and get on with the activity there. */
  private stay(dt: number) {
    const krosto = this.krosto!;
    const spot = this.spot(this.activity);
    this.position.set(spot.x, spot.y, spot.z);
    this.face(spot.angle, dt);
    this.place();
    if (this.phase === 'enter') {
      krosto.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Enter', once: true });
      if (this.clock > this.clipLength('Sitting_Enter') - 0.1) {
        this.phase = 'work';
        this.clock = 0;
      }
      return;
    }
    if (this.phase === 'exit') {
      krosto.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Exit', once: true });
      if (this.clock > this.clipLength('Sitting_Exit') - 0.1) this.next();
      return;
    }
    if (this.clock > ROUTINE[this.step].time) {
      if (this.activity === 'eat') {
        this.phase = 'exit';
        this.clock = 0;
      } else this.next();
      krosto.pose(0, 0, false, 0, false, dt);
      return;
    }
    if (this.activity === 'mix') this.mix(dt);
    else if (this.activity === 'eat') {
      krosto.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Idle_Loop' });
      this.eat('r');
    } else if (this.activity === 'hood') this.hood(dt);
    else {
      // At the whiteboard: muttering at his working, a slice in hand.
      krosto.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Talking_Loop' });
      this.eat('r');
    }
  }
  private hideHeld() {
    this.flask.visible = this.tube.visible = this.stream.visible = this.slice.visible = false;
  }

  // ----- gestures -----

  /** A point in his own frame: to his right, up from the floor, and in front of him. */
  private local(right: number, up: number, forward: number, target: THREE.Vector3) {
    const c = Math.cos(this.angle),
      s = Math.sin(this.angle);
    return target.set(
      this.position.x + right * c - forward * s,
      this.position.y + up,
      this.position.z - right * s - forward * c,
    );
  }
  /** The same, from a shoulder. */
  private fromShoulder(
    side: 'l' | 'r',
    right: number,
    up: number,
    forward: number,
    target: THREE.Vector3,
  ) {
    this.krosto!.jointPoint(`upperarm_${side}`, this.spare.set(0, 0, 0), this.shoulder);
    this.local(right, up, forward, target);
    return target.add(this.shoulder).sub(this.local(0, 0, 0, this.spare));
  }
  /**
   * Bring a hand's palm (where held things sit) to a point, elbow down and out. Two passes:
   * the second corrects for the palm lying beyond the wrist.
   */
  private grip(side: 'l' | 'r', target: THREE.Vector3, weight = 1) {
    const krosto = this.krosto!;
    const out = side === 'r' ? 1 : -1;
    this.local(out * 0.55, -1, -0.25, this.pole).sub(this.local(0, 0, 0, this.spare));
    krosto.reach(side, target, this.pole, weight);
    if (weight < 1) return;
    krosto.jointPoint(`hand_${side}`, PALM, this.palm);
    krosto.jointPoint(`hand_${side}`, this.spare.set(0, 0, 0), this.wrist);
    krosto.reach(side, this.spare.copy(target).sub(this.palm).add(this.wrist), this.pole, 1);
  }

  /**
   * At the bench: a flask in the left hand and a test tube in the right. He pours from the
   * tube into the beaker, swirls the flask, holds it up to the light, and now and then the
   * mixture goes off in a coloured puff.
   */
  private mix(dt: number) {
    const krosto = this.krosto!;
    krosto.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
    const cycle = 12;
    const t = this.clock % cycle;
    const up = smooth(this.clock / 0.9);
    const pour = ramp(t, 1.2, 2.2, 4.2, 5.0);
    const swirl = ramp(t, 5.2, 5.6, 7.2, 7.6);
    const inspect = ramp(t, 7.8, 8.6, 9.8, 10.8);
    // The tube: from in front of him to over the beaker, and tipped.
    const beaker = this.layout.beaker;
    this.fromShoulder('r', -0.08, -0.32, 0.32, this.target);
    this.spare.set(beaker.x, beaker.y + 0.26, beaker.z);
    this.local(0.12, 0, 0, this.palm).sub(this.local(0, 0, 0, this.wrist));
    this.spare.add(this.palm);
    this.target.lerp(this.spare, pour);
    this.grip('r', this.target, up);
    // The flask: swirled in small circles, then held up to the light.
    const phase = this.clock * 8;
    this.fromShoulder(
      'l',
      0.1 + 0.035 * swirl * Math.sin(phase) + 0.04 * inspect,
      -0.32 + 0.36 * inspect,
      0.32 + 0.035 * swirl * Math.cos(phase) + 0.08 * inspect,
      this.target,
    );
    this.grip('l', this.target, up);
    // He watches his hands, and looks up at the flask.
    krosto.turn('spine_03', 0.08 * up);
    krosto.turn('neck_01', 0.3 * up * (1 - inspect) - 0.25 * inspect);
    this.flask.visible = this.tube.visible = up > 0.3;
    this.hold(this.flask, 'l', 0.15 * swirl * Math.sin(phase));
    this.hold(this.tube, 'r', 1.75 * pour);
    // A stream from the tube's lip into the beaker while it is tipped over.
    this.stream.visible = pour > 0.9;
    if (this.stream.visible) {
      const lip = this.tube.localToWorld(this.spare.set(0, 0.14, 0));
      const length = Math.max(0.02, lip.y - (beaker.y + 0.09));
      this.stream.position.copy(lip);
      this.stream.scale.set(1, length, 1);
      this.beakerLevel(Math.min(1, this.beakerFill + dt * 0.2));
    }
    // The reaction: on the inspection it goes off, most times.
    if (t >= 8.6 && t - dt < 8.6 && Math.random() < 0.75) this.react();
  }
  private beakerLevel(fill: number) {
    this.beakerFill = fill;
    this.beaker.liquid.scale.y = 0.25 + fill * 0.75;
  }
  private react() {
    const colors = [0x9dff9a, 0xff8ad8, 0x8ad8ff, 0xffe28a, 0xc49aff];
    const color = colors[Math.floor(Math.random() * colors.length)];
    (this.puff.material as THREE.PointsMaterial).color.setHex(color);
    this.beaker.material.color.setHex(color);
    this.beaker.material.emissive.setHex(color);
    this.puffAge = 0;
    this.beakerLevel(0.35);
  }

  /** At the fume hood: both hands inside it, working at something on the floor of it. */
  private hood(dt: number) {
    const krosto = this.krosto!;
    krosto.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
    const up = smooth(this.clock / 0.9);
    const hood = this.layout.hood;
    for (const side of ['l', 'r'] as const) {
      const out = side === 'r' ? 1 : -1;
      const busy = Math.sin(this.clock * (side === 'r' ? 2.1 : 1.6) + out);
      this.local(out * (0.17 + 0.04 * busy), 1.15 - hood.y + this.position.y, 0.62, this.target);
      this.target.y += 0.03 * busy;
      this.grip(side, this.target, up);
    }
    krosto.turn('spine_03', 0.12 * up);
    krosto.turn('neck_01', 0.3 * up);
  }

  /**
   * Eating, sat at the table or standing at the board: three bites from a slice, chewing
   * in between, then (at the table) a fresh slice from the box.
   */
  private eat(side: 'l' | 'r') {
    const krosto = this.krosto!;
    const seated = this.activity === 'eat';
    const up = smooth(this.clock / 0.9);
    const round = 3 * BITE + (seated ? FETCH : 0);
    const time = this.clock % round;
    const slice = Math.floor(this.clock / round);
    if (slice !== this.bites) {
      this.bites = slice;
      this.slice.scale.set(1, 1, 1);
    }
    // Where the hand rests between bites: palm up, fingers forward and in.
    this.fromShoulder(side, -0.1, -0.3, 0.3, this.target);
    const weight = up;
    const inward = side === 'r' ? -1 : 1;
    this.local(inward * 0.6, 0.15, 1, this.fingers).sub(this.local(0, 0, 0, this.spare));
    this.palmUp.set(0, 1, 0);
    if (time < 3 * BITE) {
      const t = time % BITE;
      const lift = ramp(t, 0.2, 1.2, 1.9, 2.9);
      const bite = ramp(t, 1.15, 1.35, 1.55, 1.9);
      // Each bite shortens the slice from the tip.
      this.slice.scale.z = 1 - 0.28 * Math.min(3, Math.floor(time / BITE) + (t > 1.5 ? 1 : 0));
      this.mouth.getWorldPosition(this.spare);
      // The tip at his mouth: the hand a slice's length in front of it.
      this.local(0, 0, 0.11 * this.slice.scale.z + 0.05, this.palm).sub(
        this.local(0, 0, 0, this.wrist),
      );
      this.spare.add(this.palm);
      this.spare.y -= 0.03;
      this.target.lerp(this.spare, lift);
      krosto.turn('neck_01', -0.1 * bite + 0.06 * lift);
      // Chewing.
      const chew =
        t > 1.8 ? Math.max(0, Math.sin((t - 1.8) * 13)) * 0.05 * (1 - smooth((t - 3.5) / 1.5)) : 0;
      krosto.turn('Head', chew);
      this.slice.visible = this.slice.scale.z > 0.2;
      this.grip(side, this.target, weight);
      // Fingers toward his mouth as it comes up, palm under the slice.
      this.mouth.getWorldPosition(this.spare);
      krosto.jointPoint(`hand_${side}`, PALM, this.palm);
      this.spare.sub(this.palm).normalize();
      this.fingers.lerp(this.spare, lift).normalize();
      krosto.aimHand(side, this.fingers, this.palmUp, weight);
      this.inHand(this.slice, side);
    } else {
      // A fresh slice from the box: lean, reach, take it, sit back.
      const t = time - 3 * BITE;
      const reach = ramp(t, 0.2, 1.3, 1.7, 2.9);
      const box = this.layout.pizza;
      this.spare.set(box.x, box.y + 0.09, box.z + 0.08);
      this.target.lerp(this.spare, reach);
      krosto.turn('spine_03', 0.25 * reach);
      krosto.turn('neck_01', 0.2 * reach);
      this.slice.scale.z = 1;
      this.grip(side, this.target, weight);
      // Palm down to take it, turned up again to carry it back.
      const turned = ramp(t, 0.3, 1.2, 1.6, 2.4);
      this.local(0, -0.5, 1, this.spare).sub(this.local(0, 0, 0, this.palm));
      this.fingers.lerp(this.spare, turned).normalize();
      this.palmUp.set(0, 1 - 2 * turned, 0);
      krosto.aimHand(side, this.fingers, this.palmUp, weight);
      this.slice.visible = t > 1.9;
      this.inHand(this.slice, side);
    }
  }

  /** Crouched, hands over his head. */
  private cower(dt: number) {
    const krosto = this.krosto!;
    this.place();
    krosto.pose(0, 0, false, 0, false, dt, { clip: 'Crouch_Idle_Loop' });
    this.mouth.getWorldPosition(this.spare);
    for (const side of ['l', 'r'] as const) {
      this.local(side === 'r' ? 0.07 : -0.07, 0, 0.04, this.target)
        .sub(this.local(0, 0, 0, this.palm))
        .add(this.spare);
      this.target.y += 0.2;
      this.grip(side, this.target);
    }
    krosto.turn('neck_01', 0.35);
  }

  /** Put a held thing in a hand, upright in his frame, tipped toward his middle by `tilt`. */
  private hold(object: THREE.Object3D, side: 'l' | 'r', tilt: number) {
    this.krosto!.jointPoint(`hand_${side}`, PALM, object.position);
    object.quaternion.setFromAxisAngle(this.spare.set(0, 1, 0), this.angle);
    if (tilt) object.rotateZ(side === 'r' ? tilt : -tilt);
  }
  /** Lay a slice on the palm, its tip past the fingers and its cheese up off the palm. */
  private inHand(object: THREE.Object3D, side: 'l' | 'r') {
    const krosto = this.krosto!;
    krosto.jointPoint(`hand_${side}`, PALM, object.position);
    krosto.jointRotation(`hand_${side}`, object.quaternion);
    // The slice's +z (its tip) along the fingers (+y), its +y (the cheese) along the palm (−z).
    object.quaternion.multiply(SLICE_IN_HAND);
  }

  private effects(dt: number) {
    // Bubbles rising in the beaker.
    const beaker = this.beaker.group.position;
    const top = 0.03 + 0.09 * this.beakerFill;
    for (let i = 0; i < 10; i++) {
      const life = (this.clock * 0.6 + i * 0.37) % 1;
      this.matrix.makeTranslation(
        beaker.x + Math.sin(i * 2.4) * 0.025,
        beaker.y + 0.01 + life * top,
        beaker.z + Math.cos(i * 1.7) * 0.025,
      );
      this.bubbles.setMatrixAt(i, this.matrix);
    }
    this.bubbles.instanceMatrix.needsUpdate = true;
    // The flame flickers.
    this.flame?.scale.set(1, 0.85 + Math.sin(this.clock * 23) * 0.12, 1);
    // The puff: a cloud that rises and fades over two seconds.
    this.puffAge += dt;
    const material = this.puff.material as THREE.PointsMaterial;
    material.opacity = Math.max(0, 0.75 * (1 - this.puffAge / 2));
    this.puff.visible = material.opacity > 0;
    if (this.puff.visible) {
      const geometry = this.puff.geometry;
      const seeds = geometry.userData.seeds as Float32Array;
      const position = geometry.attributes.position as THREE.BufferAttribute;
      const spread = 0.05 + this.puffAge * 0.35;
      for (let i = 0; i < position.count; i++)
        position.setXYZ(
          i,
          beaker.x + seeds[i * 3] * spread,
          beaker.y + 0.12 + seeds[i * 3 + 1] * (0.1 + this.puffAge * 0.6),
          beaker.z + seeds[i * 3 + 2] * spread,
        );
      position.needsUpdate = true;
      material.size = 0.06 + this.puffAge * 0.1;
    }
  }
}

// ----- made here: glassware, pizza and glasses -----

/** A soft round dot, for the puff's particles. */
function softDot() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const glass = new THREE.MeshStandardMaterial({
  color: 0xdff3ff,
  roughness: 0.05,
  metalness: 0.1,
  transparent: true,
  opacity: 0.32,
  depthWrite: false,
});

/** Laboratory glass with a coloured liquid in it, modelled by turning a profile. */
export function flaskMesh(kind: 'round' | 'conical' | 'tube' | 'beaker', color: number) {
  const outline: [number, number][] =
    kind === 'round'
      ? [
          [0.001, 0],
          [0.04, 0.008],
          [0.058, 0.045],
          [0.05, 0.085],
          [0.016, 0.11],
          [0.014, 0.19],
          [0.018, 0.2],
        ]
      : kind === 'conical'
        ? [
            [0.001, 0],
            [0.055, 0.002],
            [0.05, 0.03],
            [0.018, 0.11],
            [0.016, 0.16],
            [0.02, 0.165],
          ]
        : kind === 'tube'
          ? [
              [0.001, 0],
              [0.012, 0.006],
              [0.013, 0.02],
              [0.013, 0.14],
              [0.015, 0.145],
            ]
          : [
              [0.001, 0],
              [0.05, 0.001],
              [0.05, 0.13],
              [0.056, 0.135],
            ];
  const group = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.LatheGeometry(
      outline.map(([r, y]) => new THREE.Vector2(r, y)),
      14,
    ),
    glass,
  );
  shell.renderOrder = 2;
  group.add(shell);
  // The liquid: the lower part of the same profile, a little inside the glass.
  const fill = kind === 'tube' ? 0.09 : kind === 'beaker' ? 0.09 : 0.06;
  const inner = outline
    .filter(([, y]) => y <= fill)
    .map(([r, y]) => new THREE.Vector2(Math.max(0.001, r * 0.86), y + 0.003));
  inner.push(new THREE.Vector2(inner.at(-1)!.x, fill), new THREE.Vector2(0.001, fill));
  const liquid = new THREE.Mesh(
    new THREE.LatheGeometry(inner, 12),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.35,
      roughness: 0.2,
      transparent: true,
      opacity: 0.85,
    }),
  );
  liquid.name = 'liquid';
  group.add(liquid);
  return group;
}

/** Cheese, tomato and pepperoni on a crust, drawn once and shared. */
let pizzaTop: THREE.MeshStandardMaterial | null = null;
function pizzaMaterial() {
  if (pizzaTop) return pizzaTop;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#c9862f';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#e94f1d';
  g.beginPath();
  g.arc(128, 128, 116, 0, Math.PI * 2);
  g.fill();
  // Melted cheese in blobs.
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 140; i++) {
    const a = random() * Math.PI * 2,
      r = Math.sqrt(random()) * 108;
    g.fillStyle = random() > 0.5 ? '#f7d36a' : '#f2c14e';
    g.beginPath();
    g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 8 + random() * 10, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 16; i++) {
    const a = random() * Math.PI * 2,
      r = 20 + Math.sqrt(random()) * 80;
    g.fillStyle = '#a5221a';
    g.beginPath();
    g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7e1812';
    g.beginPath();
    g.arc(128 + Math.cos(a) * r + 2, 128 + Math.sin(a) * r + 2, 4, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 30; i++) {
    g.fillStyle = '#3f7d2c';
    g.fillRect(128 + (random() - 0.5) * 200, 128 + (random() - 0.5) * 200, 5, 3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  pizzaTop = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7 });
  return pizzaTop;
}
const crust = new THREE.MeshStandardMaterial({ color: 0xc98a3a, roughness: 0.85 });

/** An open pizza box with a pizza in it, two slices gone. */
function pizzaBox() {
  const cardboard = new THREE.MeshStandardMaterial({ color: 0xc9a27a, roughness: 0.95 });
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.42), cardboard);
  base.position.y = 0.02;
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.01, 0.42), cardboard);
  lid.geometry.translate(0, 0, -0.21);
  lid.position.set(0, 0.04, -0.21);
  lid.rotation.x = -1.9;
  group.add(base, lid);
  const pie = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.015, 24, 1, false, 0, (Math.PI * 3) / 2),
    [crust, pizzaMaterial(), crust],
  );
  pie.position.y = 0.05;
  group.add(pie);
  for (const object of group.children) object.castShadow = true;
  return group;
}

/** One slice, held tip-first. */
function pizzaSlice() {
  const group = new THREE.Group();
  const slice = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.17, 0.014, 6, 1, false, -Math.PI / 8, Math.PI / 4),
    [crust, pizzaMaterial(), crust],
  );
  // The crust at the palm and the tip out along +z (laid along the fingers; see inHand).
  slice.rotation.y = Math.PI;
  slice.position.set(0, 0.012, 0.17);
  group.add(slice);
  group.visible = false;
  return group;
}

/** Thin dark frames sized to the eyes, in the bind pose. */
export function glasses(eyes: THREE.Box3 | null) {
  const frame = new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.4, metalness: 0.5 });
  const lens = new THREE.MeshStandardMaterial({
    color: 0xcfe6ff,
    transparent: true,
    opacity: 0.18,
    roughness: 0.05,
    depthWrite: false,
  });
  const group = new THREE.Group();
  const center = eyes?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3(0, 1.66, 0.1);
  const width = eyes ? eyes.max.x - eyes.min.x : 0.09;
  const front = (eyes?.max.z ?? 0.12) + 0.012;
  const spacing = width / 2;
  for (const side of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0025, 6, 20), frame);
    rim.position.set(center.x + side * spacing, center.y, front);
    rim.scale.set(1.15, 0.85, 1);
    const pane = new THREE.Mesh(new THREE.CircleGeometry(0.024, 16), lens);
    pane.position.copy(rim.position);
    pane.scale.copy(rim.scale);
    const temple = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.1), frame);
    temple.position.set(center.x + side * (spacing + 0.028), center.y + 0.004, front - 0.05);
    group.add(rim, pane, temple);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(spacing * 2 - 0.05, 0.003, 0.003), frame);
  bridge.position.set(center.x, center.y + 0.008, front + 0.002);
  group.add(bridge);
  return group;
}
