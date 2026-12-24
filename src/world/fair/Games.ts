import * as THREE from 'three';
import {
  DERBY,
  DICE,
  FORTUNE,
  GAMES,
  SIGNS,
  STAKES,
  burjaPays,
  derbyWinner,
  type GameId,
} from '../../../shared/fair.js';
import { Kit } from './Kit.js';
import {
  CREAM,
  FLAGS,
  GOLD,
  IRON,
  LAMPS,
  NAVY,
  PINK,
  PURPLE,
  RED,
  STEEL,
  TEAL,
  WOOD,
  signFace,
  stallPlace,
} from './Grounds.js';
import { Fleet } from './Ride.js';

export type Noise =
  | 'pop'
  | 'clink'
  | 'thud'
  | 'bell'
  | 'click'
  | 'squeak'
  | 'splash'
  | 'rattle'
  | 'swish'
  | 'cheer'
  | 'aww'
  | 'throw'
  | 'gallop';

/** What the player's hands are doing, in the stall's own frame. */
export interface Hand {
  /** Along the crosshair. */
  ray: THREE.Ray;
  pressed: boolean;
  held: boolean;
  released: boolean;
  /** One step left (−1) or right (1), and up or down, as the keys are pressed. */
  across: number;
  along: number;
  random: () => number;
  sound: (noise: Noise, volume?: number) => void;
  /** Take a stake; false when they cannot pay it. */
  stake: (amount: number) => boolean;
  payout: (amount: number, what: string) => void;
}
export interface Status {
  /** Big, on the left: hits so far. */
  score: string;
  /** What to do now. */
  hint: string;
  /** Seconds or goes left. */
  left: string;
  /** A strength being wound up, 0 to 1. */
  power: number | null;
}
const matrix = new THREE.Matrix4(),
  spot = new THREE.Vector3(),
  way = new THREE.Vector3(),
  turn = new THREE.Quaternion(),
  scale = new THREE.Vector3(1, 1, 1),
  euler = new THREE.Euler();
const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) =>
  matrix.compose(spot.set(x, y, z), turn.setFromEuler(euler.set(rx, ry, rz)), scale.setScalar(s));
const GONE = -50;

/** One stall's game: what stands in it, and one go at playing it. */
export abstract class Game {
  readonly group = new THREE.Group();
  /** Where the player's eyes are, what they look at, and how far they may look round. */
  readonly eye = new THREE.Vector3(0, 1.72, 2.75);
  readonly look = new THREE.Vector3(0, 1.4, -1.7);
  readonly swing = { x: 0.55, y: 0.38 };
  readonly fov: number = 52;
  /** How well it went, 0 to 1, once it is over; betting tables never end by themselves. */
  over: number | null = null;
  protected power: number | null = null;
  constructor(readonly id: GameId) {
    const index = GAMES.findIndex((game) => game.id === id);
    const at = stallPlace(index, -1);
    this.group.position.set(at.x!, 0, at.z!);
    this.group.name = `Game ${id}`;
  }
  protected part(make: (kit: Kit) => void, parent: THREE.Object3D = this.group) {
    const part = new THREE.Group();
    const kit = new Kit();
    make(kit);
    kit.build(part, { name: this.id, shadows: false });
    parent.add(part);
    return part;
  }
  begin(_random: () => number) {
    this.over = null;
    this.power = null;
  }
  abstract play(dt: number, hand: Hand): void;
  /** While nobody plays: little signs of life. */
  idle(_time: number) {}
  abstract get status(): Status;
  get rolling() {
    return false;
  }
  /** Put it all back as it was. */
  end() {
    this.power = null;
  }
  protected wind(dt: number, hand: Hand, seconds: number) {
    if (hand.pressed) this.power = 0;
    if (this.power !== null && hand.held) this.power = Math.min(1, this.power + dt / seconds);
    if (this.power !== null && hand.released) {
      const { power } = this;
      this.power = null;
      return power;
    }
    return null;
  }
}

interface Flying {
  at: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
}
const throwFrom = (hand: Hand, speed: number, lift: number): Flying => ({
  at: hand.ray.origin
    .clone()
    .addScaledVector(hand.ray.direction, 0.35)
    .add(new THREE.Vector3(0.1, -0.16, 0)),
  v: hand.ray.direction
    .clone()
    .multiplyScalar(speed)
    .add(new THREE.Vector3(0, lift, 0)),
  age: 0,
});

// ----- balloons ------------------------------------------------------------------------------

class Balloons extends Game {
  private readonly fleet: Fleet;
  private readonly up: boolean[] = Array(30).fill(true);
  private readonly corks: Flying[] = [];
  private readonly shots: Fleet;
  private readonly rifle: THREE.Group;
  private left = 12;
  private hits = 0;
  private wait = 0;
  private kick = 0;
  constructor() {
    super('balloons');
    this.fleet = new Fleet(
      this.group,
      Array.from(
        { length: 30 },
        (_, i) =>
          [0xe8303a, 0x2f7fe0, 0xf5b81e, 0x35a85a, 0xd94fa5, 0xf07c26][
            (i * 5 + Math.floor(i / 6)) % 6
          ]!,
      ),
      (kit) => {
        kit.lathe(
          [
            [0.004, -0.135],
            [0.05, -0.11],
            [0.105, -0.04],
            [0.118, 0.03],
            [0.09, 0.1],
            [0.04, 0.13],
            [0.002, 0.138],
          ],
          0xffffff,
          {},
          'gloss',
          14,
        );
        kit.cyl(0.002, 0.014, 0.022, 0xffffff, 0, -0.14, 0, 7);
      },
    );
    this.shots = new Fleet(this.group, Array(6).fill(0xc99c62), (kit) =>
      kit.cyl(0.018, 0.022, 0.05, 0xffffff, 0, 0, 0, 8, 'matt', { rx: Math.PI / 2 }),
    );
    this.rifle = this.part((kit) => {
      kit.box(0.045, 0.1, 0.34, 0x7a4524, 0, -0.03, 0.2, { rx: -0.16 }, 'gloss');
      kit.box(0.04, 0.05, 0.4, 0x7a4524, 0, -0.005, -0.12, {}, 'gloss');
      kit.cyl(0.014, 0.014, 0.6, IRON, 0, 0.028, -0.25, 10, 'gloss', { rx: Math.PI / 2 });
      kit.cyl(0.021, 0.021, 0.04, 0xc99c62, 0, 0.028, -0.55, 10, 'matt', { rx: Math.PI / 2 });
      kit.box(0.006, 0.02, 0.006, GOLD, 0, 0.05, -0.53);
      kit.ring(
        0.026,
        0.005,
        IRON,
        { y: -0.05, z: 0.04, rz: Math.PI / 2 },
        'gloss',
        Math.PI * 2,
        12,
      );
    });
    this.end();
    this.idle(0);
  }
  override begin(random: () => number) {
    super.begin(random);
    this.up.fill(true);
    this.left = 12;
    this.hits = 0;
    this.corks.length = 0;
  }
  override end() {
    super.end();
    this.up.fill(true);
    this.corks.length = 0;
    this.rifle.position.set(1.3, 1.02, 1.62);
    this.rifle.rotation.set(0, 1.2, 0);
    for (let i = 0; i < 6; i++) this.shots.set(i, place(0, GONE, 0));
  }
  private spotOf(i: number, time: number, out: THREE.Vector3) {
    // The rows slide past each other: lead them.
    const row = Math.floor(i / 6);
    return out.set(
      -1.55 + (i % 6) * 0.62 + Math.sin(time * 0.8 + row * 1.6) * 0.24,
      0.98 + row * 0.29 + Math.sin(time * 2 + i) * 0.01,
      -1.55,
    );
  }
  override idle(time: number) {
    for (let i = 0; i < 30; i++) {
      this.spotOf(i, time, spot);
      this.fleet.set(
        i,
        place(spot.x, this.up[i] ? spot.y : GONE, spot.z, 0, 0, Math.sin(time * 3 + i) * 0.06),
      );
    }
    this.time = time;
  }
  private time = 0;
  play(dt: number, hand: Hand) {
    this.wait -= dt;
    this.kick = Math.max(0, this.kick - dt * 6);
    this.rifle.position
      .copy(hand.ray.origin)
      .addScaledVector(hand.ray.direction, 0.46 - this.kick * 0.05);
    this.rifle.position.y -= 0.17;
    this.rifle.position.x += 0.12;
    this.rifle.lookAt(
      this.group.localToWorld(spot.copy(hand.ray.origin).addScaledVector(hand.ray.direction, -9)),
    );
    this.rifle.rotateX(this.kick * 0.06);
    if (hand.pressed && this.wait <= 0 && this.left > 0) {
      this.left--;
      this.wait = 0.42;
      this.kick = 1;
      this.corks.push({
        at: hand.ray.origin.clone().addScaledVector(hand.ray.direction, 0.9),
        v: hand.ray.direction.clone().multiplyScalar(17),
        age: 0,
      });
      hand.sound('throw');
    }
    for (const cork of this.corks) {
      cork.age += dt;
      cork.v.y -= 3.4 * dt;
      cork.at.addScaledVector(cork.v, dt);
      if (cork.at.z < -1.44 && cork.at.z > -1.75)
        for (let i = 0; i < 30; i++) {
          if (!this.up[i]) continue;
          this.spotOf(i, this.time, way);
          if (Math.hypot(way.x - cork.at.x, way.y - cork.at.y) > 0.115) continue;
          this.up[i] = false;
          this.hits++;
          cork.age = 9;
          hand.sound('pop');
          break;
        }
      if (cork.at.z < -1.68 && cork.age < 9) {
        cork.age = 9;
        hand.sound('click', 0.5);
      }
    }
    for (let i = this.corks.length - 1; i >= 0; i--)
      if (this.corks[i]!.age > 1.5) this.corks.splice(i, 1);
    for (let i = 0; i < 6; i++) {
      const cork = this.corks[i];
      this.shots.set(i, cork ? place(cork.at.x, cork.at.y, cork.at.z) : place(0, GONE, 0));
    }
    if (!this.left && !this.corks.length) this.over = Math.min(1, this.hits / 11);
  }
  get status(): Status {
    return {
      score: `${this.hits} popped`,
      hint: 'Aim with the mouse, click to shoot',
      left: `${this.left} corks`,
      power: null,
    };
  }
}

// ----- ring toss --------------------------------------------------------------------------------

class Rings extends Game {
  private readonly bottles: THREE.Vector3[] = [];
  private readonly rings: Fleet;
  private readonly thrown: (Flying & { on: THREE.Vector3 | null; rest: boolean })[] = [];
  private hits = 0;
  constructor() {
    super('rings');
    this.look.set(0, 0.95, -0.8);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 7; c++)
        this.bottles.push(
          new THREE.Vector3(-1.38 + c * 0.46 + (r % 2) * 0.1, 0.65, -0.2 - r * 0.36),
        );
    const fleet = new Fleet(
      this.group,
      this.bottles.map((_, i) => [0x2f8f5a, 0x7a4a22, 0x2f6fb0, 0xb8322c][(i * 3) % 4]!),
      (kit) => {
        kit.lathe(
          [
            [0.001, 0],
            [0.05, 0.002],
            [0.052, 0.17],
            [0.024, 0.25],
            [0.02, 0.33],
            [0.025, 0.335],
            [0.024, 0.35],
            [0.001, 0.352],
          ],
          0xffffff,
          {},
          'gloss',
          12,
        );
        kit.cyl(0.0535, 0.0535, 0.08, CREAM, 0, 0.1, 0, 12);
      },
    );
    this.bottles.forEach((b, i) => fleet.set(i, place(b.x, b.y, b.z)));
    this.rings = new Fleet(
      this.group,
      Array.from({ length: 6 }, (_, i) => FLAGS[i]!),
      (kit) => kit.ring(0.078, 0.011, 0xffffff, {}, 'gloss', Math.PI * 2, 22),
    );
    this.end();
  }
  override begin(random: () => number) {
    super.begin(random);
    this.thrown.length = 0;
    this.hits = 0;
  }
  override end() {
    super.end();
    this.thrown.length = 0;
    for (let i = 0; i < 6; i++) this.rings.set(i, place(1.7, 1.0 + i * 0.022, 1.65));
  }
  play(dt: number, hand: Hand) {
    const power = this.thrown.length < 6 ? this.wind(dt, hand, 1.1) : null;
    if (power !== null) {
      this.thrown.push({ ...throwFrom(hand, 1.9 + power * 3.6, 1.15), on: null, rest: false });
      hand.sound('swish');
    }
    for (const ring of this.thrown) {
      ring.age += dt;
      if (ring.rest) continue;
      if (ring.on) {
        ring.at.x += (ring.on.x - ring.at.x) * Math.min(1, dt * 14);
        ring.at.z += (ring.on.z - ring.at.z) * Math.min(1, dt * 14);
        ring.at.y -= dt * 1.4;
        if (ring.at.y <= ring.on.y + 0.2) ring.rest = true;
        continue;
      }
      const before = ring.at.y;
      ring.v.y -= 9.8 * dt;
      ring.at.addScaledVector(ring.v, dt);
      if (before > 1 && ring.at.y <= 1) {
        const neck = this.bottles.find(
          (b) =>
            Math.hypot(b.x - ring.at.x, b.z - ring.at.z) < 0.066 &&
            !this.thrown.some((o) => o.on === b),
        );
        if (neck) {
          ring.on = neck;
          this.hits++;
          hand.sound('bell', 0.6);
        } else if (this.bottles.some((b) => Math.hypot(b.x - ring.at.x, b.z - ring.at.z) < 0.13)) {
          hand.sound('clink');
          ring.v.set((hand.random() - 0.5) * 1.6, 1.3, -0.5 - hand.random() * 0.8);
        }
      }
      const floor = Math.abs(ring.at.x) < 1.7 && ring.at.z > -1.5 && ring.at.z < 0.05 ? 0.66 : 0.02;
      if (ring.at.y < floor) {
        ring.at.y = floor;
        ring.v.set(ring.v.x * 0.4, -ring.v.y * 0.3, ring.v.z * 0.4);
        if (Math.abs(ring.v.y) < 0.4) ring.rest = true;
      }
    }
    for (let i = 0; i < 6; i++) {
      const ring = this.thrown[i];
      if (ring)
        this.rings.set(
          i,
          place(
            ring.at.x,
            ring.at.y,
            ring.at.z,
            ring.rest || ring.on ? 0 : Math.sin(ring.age * 14) * 0.2,
            0,
            ring.rest ? 0 : Math.cos(ring.age * 14) * 0.16,
          ),
        );
      else this.rings.set(i, place(1.7, 1 + (i - this.thrown.length) * 0.022, 1.65));
    }
    if (this.thrown.length === 6 && this.thrown.every((r) => r.rest || r.age > 3))
      this.over = Math.min(1, this.hits / 4);
  }
  get status(): Status {
    return {
      score: `${this.hits} on`,
      hint: 'Hold the click to wind up, let go to throw',
      left: `${6 - this.thrown.length} rings`,
      power: this.power,
    };
  }
}

// ----- tin cans ----------------------------------------------------------------------------------

class Cans extends Game {
  private readonly fleet: Fleet;
  private readonly balls: Fleet;
  private readonly cans: {
    at: THREE.Vector3;
    home: THREE.Vector3;
    v: THREE.Vector3;
    spin: THREE.Vector3;
    rot: THREE.Vector3;
    down: boolean;
    under: number[];
  }[] = [];
  private readonly thrown: Flying[] = [];
  private used = 0;
  private settle = 0;
  constructor() {
    super('cans');
    this.look.set(0, 1.35, -1);
    let row = 0;
    const index: number[][] = [];
    for (const n of [4, 3, 2, 1]) {
      index.push([]);
      for (let i = 0; i < n; i++) {
        const home = new THREE.Vector3(
          -((n - 1) * 0.17) / 2 + i * 0.17,
          1.01 + 0.1 + row * 0.2,
          -1,
        );
        index[row]!.push(this.cans.length);
        this.cans.push({
          home,
          at: home.clone(),
          v: new THREE.Vector3(),
          spin: new THREE.Vector3(),
          rot: new THREE.Vector3(),
          down: false,
          under: row ? [index[row - 1]![i]!, index[row - 1]![i + 1]!] : [],
        });
      }
      row++;
    }
    this.fleet = new Fleet(
      this.group,
      this.cans.map((_, i) => [RED, 0x2f62b8, GOLD, TEAL][(i * 3) % 4]!),
      (kit) => {
        kit.cyl(0.075, 0.075, 0.19, STEEL, 0, 0, 0, 16, 'gloss');
        kit.cyl(0.077, 0.077, 0.13, 0xffffff, 0, 0, 0, 16, 'gloss');
        kit.cyl(0.0775, 0.0775, 0.03, CREAM, 0, 0.01, 0, 16);
      },
    );
    this.balls = new Fleet(this.group, Array(5).fill(0xf1ead8), (kit) => {
      kit.ball(0.06, 0xffffff);
      kit.ring(0.0605, 0.003, RED, { rx: 0.9 }, 'matt', Math.PI * 2, 18);
    });
    this.end();
  }
  private set() {
    for (const can of this.cans) {
      can.at.copy(can.home);
      can.v.set(0, 0, 0);
      can.rot.set(0, 0, 0);
      can.spin.set(0, 0, 0);
      can.down = false;
    }
    this.thrown.length = 0;
    this.used = this.settle = 0;
    this.draw();
  }
  override begin(random: () => number) {
    super.begin(random);
    this.set();
  }
  override end() {
    super.end();
    this.set();
  }
  private draw() {
    this.cans.forEach((c, i) =>
      this.fleet.set(i, place(c.at.x, c.at.y, c.at.z, c.rot.x, c.rot.y, c.rot.z)),
    );
    for (let i = 0; i < 5; i++) {
      const ball = this.thrown[i];
      this.balls.set(
        i,
        ball
          ? place(ball.at.x, ball.at.y, ball.at.z, ball.age * 9)
          : place(1.2 + i * 0.13, 1.05, 1.66),
      );
    }
  }
  private knock(can: Cans['cans'][number], v: THREE.Vector3, hand: Hand) {
    if (can.down) return;
    can.down = true;
    can.v.set(v.x * 0.5 + (hand.random() - 0.5) * 1.4, 0.9 + hand.random() * 1.2, v.z * 0.42);
    can.spin.set((hand.random() - 0.5) * 16, (hand.random() - 0.5) * 9, (hand.random() - 0.5) * 16);
    hand.sound('clink');
  }
  play(dt: number, hand: Hand) {
    const power = this.used < 5 ? this.wind(dt, hand, 0.8) : null;
    if (power !== null) {
      this.used++;
      this.settle = 0;
      this.thrown.push(throwFrom(hand, 5.5 + power * 8, 0.9 - power * 0.5));
      hand.sound('throw');
    }
    this.settle += dt;
    for (const ball of this.thrown) {
      ball.age += dt;
      ball.v.y -= 9.8 * dt;
      ball.at.addScaledVector(ball.v, dt);
      for (const can of this.cans)
        if (
          !can.down &&
          Math.abs(ball.at.x - can.at.x) < 0.125 &&
          Math.abs(ball.at.y - can.at.y) < 0.15 &&
          Math.abs(ball.at.z - can.at.z) < 0.14
        ) {
          this.knock(can, ball.v, hand);
          // A can struck hard takes its neighbours with it.
          const force = ball.v.length();
          for (const other of this.cans)
            if (
              !other.down &&
              force > 7 &&
              other.at.distanceTo(can.at) < 0.19 &&
              hand.random() < (force - 5) * 0.09
            )
              this.knock(other, way.copy(ball.v).multiplyScalar(0.5), hand);
          ball.v.multiplyScalar(0.62);
        }
      if (ball.at.z < -1.7 && ball.v.z < 0) {
        ball.v.z *= -0.18;
        hand.sound('thud', 0.5);
      }
      if (ball.at.y < 0.06) {
        ball.at.y = 0.06;
        ball.v.set(ball.v.x * 0.7, Math.abs(ball.v.y) > 0.6 ? -ball.v.y * 0.4 : 0, ball.v.z * 0.7);
      }
    }
    for (const can of this.cans) {
      // Nothing under it on either side, and it comes down as well.
      if (!can.down && can.under.length && can.under.some((i) => this.cans[i]!.down)) {
        const both = can.under.every((i) => this.cans[i]!.down);
        if (both || this.settle > 0.25) this.knock(can, way.set(0, 0, 0), hand);
      }
      if (!can.down) continue;
      can.v.y -= 9.8 * dt;
      can.at.addScaledVector(can.v, dt);
      can.rot.addScaledVector(can.spin, dt);
      const shelf = Math.abs(can.at.x) < 1.7 && Math.abs(can.at.z + 1) < 0.3 && can.at.y > 0.9;
      const floor = shelf ? 1.09 : 0.08;
      if (can.at.y < floor) {
        can.at.y = floor;
        can.v.set(
          can.v.x * 0.75,
          Math.abs(can.v.y) > 0.8 ? -can.v.y * 0.3 : 0,
          can.v.z * 0.75 - (shelf ? 0.3 : 0),
        );
        can.spin.multiplyScalar(0.6);
      }
      if (can.at.z < -1.7) can.at.z = -1.7;
    }
    this.draw();
    const down = this.cans.filter((c) => c.down).length;
    if ((down === 10 && this.settle > 0.9) || (this.used === 5 && this.settle > 1.7))
      this.over = down / 10;
  }
  get status(): Status {
    return {
      score: `${this.cans.filter((c) => c.down).length} / 10 down`,
      hint: 'Hold the click for a harder throw. Go for the bottom row',
      left: `${5 - this.used} balls`,
      power: this.power,
    };
  }
}

// ----- hoops -------------------------------------------------------------------------------------

class Hoops extends Game {
  private readonly rig: THREE.Group;
  private readonly balls: Fleet;
  private readonly thrown: (Flying & { in: boolean })[] = [];
  private left = 30;
  private hits = 0;
  private time = 0;
  private swish = 0;
  constructor() {
    super('hoops');
    this.eye.set(0, 1.72, 3.2);
    this.look.set(0, 1.95, -1.2);
    this.rig = this.part((kit) => {
      kit.box(1.15, 0.8, 0.05, 0xfdfbf4, 0, 0.32, -0.3, {}, 'gloss');
      kit.box(0.46, 0.34, 0.01, RED, 0, 0.2, -0.27);
      kit.box(0.4, 0.28, 0.012, 0xfdfbf4, 0, 0.2, -0.269);
      kit.ring(0.235, 0.016, 0xf0561c, {}, 'gloss', Math.PI * 2, 26);
      kit.box(0.12, 0.03, 0.08, 0xf0561c, 0, 0, -0.26);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2,
          b = a + Math.PI / 6;
        for (const [p, q] of [
          [a, b],
          [b, a],
        ] as const) {
          kit.bar(
            [Math.cos(p) * 0.23, -0.01, Math.sin(p) * 0.23],
            [Math.cos((p + q) / 2) * 0.18, -0.2, Math.sin((p + q) / 2) * 0.18],
            0.004,
            CREAM,
            'matt',
            3,
          );
          kit.bar(
            [Math.cos((p + q) / 2) * 0.18, -0.2, Math.sin((p + q) / 2) * 0.18],
            [Math.cos(q) * 0.14, -0.36, Math.sin(q) * 0.14],
            0.004,
            CREAM,
            'matt',
            3,
          );
        }
      }
    });
    this.part((kit) => {
      kit.bar([-2.2, 2.0, -1.72], [2.2, 2.0, -1.72], 0.04, STEEL, 'gloss');
      kit.box(4.6, 0.5, 0.1, NAVY, 0, 0.25, 1.4);
      kit.box(4.6, 0.06, 0.2, GOLD, 0, 0.52, 1.4, {}, 'gloss');
    });
    this.balls = new Fleet(this.group, Array(5).fill(0xe0702a), (kit) => {
      kit.ball(0.12, 0xffffff);
      for (const r of [0, 1.05, 2.1])
        kit.ring(0.1205, 0.003, 0x1b1b1b, { ry: r, rx: Math.PI / 2 }, 'matt', Math.PI * 2, 24);
      kit.ring(0.1205, 0.003, 0x1b1b1b, {}, 'matt', Math.PI * 2, 24);
    });
    this.end();
    this.move(0);
  }
  private move(time: number) {
    // It drifts from side to side, faster as the time runs out.
    const pace = 0.7 + (this.over === null && this.left < 30 ? (30 - this.left) * 0.02 : 0);
    this.time += time * pace;
    this.rig.position.set(Math.sin(this.time) * 1.1, 2.02, -1.36);
    this.swish = Math.max(0, this.swish - time * 3);
    this.rig.scale.set(1, 1 + this.swish * 0.18, 1);
  }
  override begin(random: () => number) {
    super.begin(random);
    this.left = 30;
    this.hits = 0;
    this.thrown.length = 0;
  }
  override end() {
    super.end();
    this.left = 30;
    this.thrown.length = 0;
    for (let i = 0; i < 5; i++) this.balls.set(i, place(1.1 + i * 0.26, 0.67, 1.4));
  }
  private was = 0;
  override idle(time: number) {
    this.move(Math.min(0.1, Math.max(0, time - this.was)));
    this.was = time;
  }
  play(dt: number, hand: Hand) {
    this.left -= dt;
    const power = this.left > 0 ? this.wind(dt, hand, 0.95) : null;
    if (power !== null) {
      this.thrown.push({ ...throwFrom(hand, 3.9 + power * 3.6, 2.5), in: false });
      if (this.thrown.length > 5) this.thrown.shift();
      hand.sound('throw', 0.6);
    }
    const rim = this.rig.position;
    for (const ball of this.thrown) {
      ball.age += dt;
      const before = ball.at.y;
      ball.v.y -= 9.8 * dt;
      ball.at.addScaledVector(ball.v, dt);
      const dx = ball.at.x - rim.x,
        dz = ball.at.z - rim.z,
        d = Math.hypot(dx, dz);
      if (
        ball.at.z < rim.z - 0.16 &&
        ball.at.z > rim.z - 0.45 &&
        Math.abs(dx) < 0.62 &&
        ball.at.y > rim.y - 0.1 &&
        ball.at.y < rim.y + 0.8 &&
        ball.v.z < 0
      ) {
        ball.at.z = rim.z - 0.16;
        ball.v.z *= -0.45;
        ball.v.x *= 0.7;
        hand.sound('thud');
      }
      if (!ball.in && before > rim.y && ball.at.y <= rim.y && ball.v.y < 0) {
        if (d < 0.17) {
          ball.in = true;
          this.hits++;
          this.swish = 1;
          ball.v.set(0, -1.6, 0);
          hand.sound('swish');
          hand.sound('bell', 0.4);
        } else if (d < 0.36) {
          // Off the rim, which way depends on which side it caught.
          ball.at.y = rim.y + 0.02;
          ball.v.set(ball.v.x * 0.3 + (dx / d) * 1.1, 1.5, ball.v.z * 0.3 + (dz / d) * 1.1);
          hand.sound('clink', 0.6);
        }
      }
      if (ball.at.y < 0.12) {
        ball.at.y = 0.12;
        ball.v.set(ball.v.x * 0.8, Math.abs(ball.v.y) > 1 ? -ball.v.y * 0.62 : 0, ball.v.z * 0.8);
        if (ball.v.y) hand.sound('thud', 0.3);
      }
      ball.at.z = Math.max(-1.75, Math.min(1.2, ball.at.z));
    }
    for (let i = 0; i < 5; i++) {
      const ball = this.thrown[i];
      this.balls.set(
        i,
        ball
          ? place(ball.at.x, ball.at.y, ball.at.z, ball.age * 6)
          : place(1.1 + i * 0.26, 0.67, 1.4),
      );
    }
    if (this.left < -1.2) this.over = Math.min(1, this.hits / 8);
  }
  get status(): Status {
    return {
      score: `${this.hits} baskets`,
      hint: 'Hold the click to wind up, let go to shoot',
      left: `${Math.max(0, Math.ceil(this.left))} s`,
      power: this.power,
    };
  }
}

// ----- the high striker -------------------------------------------------------------------------------

class Striker extends Game {
  private readonly puck: THREE.Group;
  private readonly mallet: THREE.Group;
  private readonly bell: THREE.Group;
  private goes = 3;
  private best = 0;
  private meter = 0;
  private time = 0;
  private strike: { t: number; power: number; rung: boolean } | null = null;
  constructor() {
    super('striker');
    this.eye.set(-1.5, 2.1, 6.4);
    this.look.set(0.6, 2.6, 2.4);
    this.part((kit) => {
      // The tower, with its scale of insults and praise, and the pad to hit.
      kit.box(0.72, 5.6, 0.16, RED, 0.9, 2.9, 2.35);
      kit.box(0.56, 5.4, 0.02, CREAM, 0.9, 2.9, 2.44);
      kit.box(0.08, 5.3, 0.04, IRON, 0.9, 2.9, 2.46);
      for (let i = 0; i < 9; i++) {
        kit.box(
          0.2,
          0.42,
          0.02,
          [
            0x5ab0e8, 0x58c08a, 0xa6cf4f, 0xf3cf3a, 0xf5a52b, 0xf07c26, 0xe8503a, 0xd4252f,
            0xa31a50,
          ][i]!,
          0.73,
          0.72 + i * 0.56,
          2.455,
        );
        kit.bulb(0.5, 0.72 + i * 0.56, 2.46, LAMPS[i % 6], i / 9, 0.24);
        kit.bulb(1.3, 0.72 + i * 0.56, 2.46, LAMPS[i % 6], i / 9, 0.24);
      }
      kit.box(1.2, 0.14, 0.9, WOOD, 0.9, 0.07, 2.75);
      kit.cyl(0.2, 0.22, 0.14, 0x1b1d20, 0.9, 0.2, 2.95, 18);
      kit.ball(0.13, GOLD, 0.55, 5.85, 2.35, 'gloss');
      kit.ball(0.13, GOLD, 1.25, 5.85, 2.35, 'gloss');
    });
    this.bell = this.part((kit) => {
      kit.lathe(
        [
          [0.02, 0.24],
          [0.1, 0.22],
          [0.15, 0.1],
          [0.2, 0],
          [0.24, -0.03],
        ],
        GOLD,
        {},
        'gloss',
        20,
      );
      kit.ball(0.04, IRON, 0, -0.03, 0, 'gloss');
    });
    this.bell.position.set(0.9, 5.75, 2.5);
    this.puck = this.part((kit) => {
      kit.box(0.24, 0.12, 0.08, GOLD, 0, 0, 0, {}, 'gloss');
      kit.bulb(0, 0, 0.06, 0xffe08a, 0, 0.3);
    });
    this.mallet = this.part((kit) => {
      kit.cyl(0.022, 0.028, 1.1, WOOD, 0, 0.55, 0, 8);
      kit.cyl(0.13, 0.13, 0.34, 0x8a5a30, 0, 1.12, 0, 16, 'matt', { rx: Math.PI / 2 });
      for (const s of [-1, 1])
        kit.cyl(0.135, 0.135, 0.04, IRON, 0, 1.12, s * 0.15, 16, 'gloss', { rx: Math.PI / 2 });
    });
    this.end();
  }
  override begin(random: () => number) {
    super.begin(random);
    this.goes = 3;
    this.best = 0;
    this.strike = null;
  }
  override end() {
    super.end();
    this.strike = null;
    this.puck.position.set(0.9, 0.4, 2.52);
    this.mallet.position.set(1.7, 0, 2.6);
    this.mallet.rotation.set(0.12, 0, -0.18);
  }
  play(dt: number, hand: Hand) {
    this.time += dt;
    if (!this.strike) {
      // The strength runs up and falls back, a little quicker each go.
      const t = (this.time * (0.95 + (3 - this.goes) * 0.22)) % 1;
      this.meter = t < 0.8 ? (t / 0.8) ** 1.7 : 1 - (t - 0.8) / 0.2;
      this.mallet.position.set(0.9, 0.5, 4.1);
      this.mallet.rotation.set(0.5 + this.meter * 0.5, 0, 0);
      if (hand.pressed) {
        this.goes--;
        this.strike = { t: 0, power: this.meter, rung: false };
        hand.sound('swish');
      }
      return;
    }
    const s = this.strike;
    const was = s.t;
    s.t += dt;
    this.mallet.rotation.x = s.t < 0.16 ? 1 - (s.t / 0.16) * 2.45 : -1.45;
    if (was < 0.16 && s.t >= 0.16) hand.sound('thud');
    // Up as far as the blow sends it, and down again.
    const top = 0.4 + s.power * 5.15;
    const rise = Math.sqrt((2 * (top - 0.4)) / 9.8) * 0.9,
      t = (s.t - 0.16) / rise;
    this.puck.position.y = t < 0 ? 0.4 : Math.max(0.4, 0.4 + (top - 0.4) * (1 - (t - 1) ** 2));
    if (!s.rung && t >= 1) {
      s.rung = true;
      this.best = Math.max(this.best, s.power);
      if (s.power > 0.93) hand.sound('bell');
      else hand.sound('aww', 0.5);
    }
    this.bell.rotation.z =
      s.rung && s.power > 0.93 ? Math.sin(s.t * 40) * 0.25 * Math.exp(-(s.t - rise) * 2) : 0;
    if (t > 2.3) {
      this.strike = null;
      if (!this.goes || this.best > 0.93) this.over = this.best > 0.93 ? 1 : this.best * 0.8;
    }
  }
  get status(): Status {
    const words = ['Feather', 'Try again, grandad', 'Not bad', 'Strong', 'Bull', 'RANG IT!'];
    return {
      score: this.best
        ? words[this.best > 0.93 ? 5 : Math.min(4, Math.floor(this.best * 5))]!
        : 'Ring the bell',
      hint: 'Click as the strength reaches the top',
      left: `${this.goes} swings`,
      power: this.strike ? this.strike.power : this.meter,
    };
  }
}

// ----- the cheeky mice -------------------------------------------------------------------------------

class Moles extends Game {
  private readonly fleet: Fleet;
  private readonly mallet: THREE.Group;
  private readonly mice = Array.from({ length: 9 }, () => ({ up: 0, for: 0, hit: 0 }));
  private left = 30;
  private hits = 0;
  private next = 0;
  private swat = 0;
  private readonly aim = new THREE.Vector3(0, 0.82, 0);
  private static at = (i: number) => ({ x: -1 + (i % 3), z: -0.52 + Math.floor(i / 3) * 0.42 });
  constructor() {
    super('moles');
    this.eye.set(0, 1.95, 2.2);
    this.look.set(0, 0.85, -0.15);
    this.part((kit) => {
      for (let i = 0; i < 9; i++) {
        const { x, z } = Moles.at(i);
        kit.cyl(0.16, 0.16, 0.012, 0x1c130d, x, 0.816, z, 20);
        kit.ring(0.165, 0.025, 0x7a5230, { x, y: 0.815, z }, 'matt', Math.PI * 2, 20);
      }
    });
    this.fleet = new Fleet(this.group, Array(9).fill(0x9a8f86), (kit) => {
      kit.lathe(
        [
          [0.001, 0.25],
          [0.06, 0.235],
          [0.105, 0.17],
          [0.115, 0.05],
          [0.11, -0.2],
        ],
        0xffffff,
        {},
        'matt',
        14,
      );
      for (const s of [-1, 1]) {
        kit.cyl(0.062, 0.062, 0.018, 0xffffff, s * 0.09, 0.25, 0, 14, 'matt', { rx: Math.PI / 2 });
        kit.cyl(0.042, 0.042, 0.02, 0xf0a0b4, s * 0.09, 0.25, 0.004, 14, 'matt', {
          rx: Math.PI / 2,
        });
        kit.ball(0.022, 0x111111, s * 0.042, 0.175, 0.092, 'gloss');
        for (const k of [-1, 0, 1])
          kit.bar(
            [s * 0.02, 0.125, 0.125],
            [s * 0.13, 0.125 + k * 0.022, 0.12],
            0.0018,
            0x2a2420,
            'matt',
            3,
          );
      }
      kit.ball(0.02, PINK, 0, 0.135, 0.128, 'gloss');
      for (const s of [-1, 1]) kit.box(0.014, 0.024, 0.006, 0xfffdf5, s * 0.008, 0.098, 0.118);
    });
    this.mallet = this.part((kit) => {
      kit.cyl(0.016, 0.02, 0.4, WOOD, 0, 0, 0.26, 8, 'matt', { rx: Math.PI / 2 });
      kit.cyl(0.085, 0.085, 0.2, RED, 0, 0, 0.04, 16, 'gloss');
      for (const s of [-1, 1]) kit.cyl(0.092, 0.092, 0.04, GOLD, 0, s * 0.09, 0.04, 16, 'gloss');
    });
    this.end();
  }
  override begin(random: () => number) {
    super.begin(random);
    this.left = 30;
    this.hits = 0;
    this.next = 0.6;
    for (const m of this.mice) m.up = m.for = m.hit = 0;
  }
  override end() {
    super.end();
    this.mallet.position.set(1.4, 1.06, 1.6);
    this.mallet.rotation.set(0, 0.6, 0);
  }
  private draw(time: number) {
    this.mice.forEach((m, i) => {
      const { x, z } = Moles.at(i);
      const shake = m.hit > 0 ? Math.sin(time * 50) * 0.015 : 0;
      this.fleet.set(
        i,
        place(x + shake, 0.55 + m.up * 0.29 - m.hit * 0.1, z, 0, Math.sin(time * 3 + i) * 0.35, 0),
      );
    });
  }
  override idle(time: number) {
    // One looks out now and then.
    this.mice.forEach((m, i) => (m.up = Math.max(0, Math.sin(time * 0.9 + i * 2.1) * 4 - 3)));
    this.draw(time);
  }
  play(dt: number, hand: Hand) {
    this.left -= dt;
    this.next -= dt;
    this.swat = Math.max(0, this.swat - dt * 6);
    const late = 1 - Math.max(0, this.left) / 30;
    if (this.next <= 0 && this.left > 0) {
      const down = this.mice.filter((m) => m.for <= 0 && m.up < 0.05);
      const m = down[Math.floor(hand.random() * down.length)];
      if (m) {
        m.for = 1.15 - late * 0.5;
        m.hit = 0;
        hand.sound('squeak', 0.35);
      }
      this.next = 0.85 - late * 0.45;
    }
    // Where on the table the crosshair is.
    const { origin, direction } = hand.ray;
    if (direction.y < -0.05)
      this.aim.copy(origin).addScaledVector(direction, (0.95 - origin.y) / direction.y);
    this.aim.x = THREE.MathUtils.clamp(this.aim.x, -1.5, 1.5);
    this.aim.z = THREE.MathUtils.clamp(this.aim.z, -0.8, 0.6);
    this.mallet.position.set(this.aim.x, 1.27 - this.swat * 0.24, this.aim.z + 0.06);
    this.mallet.rotation.set(0.55 - this.swat * 0.6, 0, 0);
    if (hand.pressed && this.swat < 0.3) {
      this.swat = 1;
      const index = this.mice.findIndex((m, i) => {
        const at = Moles.at(i);
        return (
          m.up > 0.35 && !m.hit && Math.hypot(at.x - this.aim.x, (at.z - this.aim.z) * 1.2) < 0.24
        );
      });
      if (index >= 0) {
        this.mice[index]!.hit = 1;
        this.mice[index]!.for = 0.18;
        this.hits++;
        hand.sound('squeak');
      }
      hand.sound('thud', index >= 0 ? 1 : 0.5);
    }
    for (const m of this.mice) {
      m.for -= dt;
      m.up += ((m.for > 0 ? 1 : 0) - m.up) * Math.min(1, dt * 14);
      if (m.for <= 0 && m.up < 0.05) m.hit = 0;
    }
    this.draw(this.left);
    if (this.left < -0.5) this.over = Math.min(1, this.hits / 30);
  }
  get status(): Status {
    return {
      score: `${this.hits} bopped`,
      hint: 'Point and click. They get quicker',
      left: `${Math.max(0, Math.ceil(this.left))} s`,
      power: null,
    };
  }
}

// ----- hook a duck ------------------------------------------------------------------------------------

class Ducks extends Game {
  private readonly fleet: Fleet;
  private readonly rod: THREE.Group;
  private readonly line: THREE.Group;
  private readonly aim = new THREE.Vector3(0, 0.9, -0.3);
  private time = 0;
  private goes = 5;
  private points = 0;
  private dip = 0;
  private caught: { i: number; t: number } | null = null;
  private readonly taken = new Set<number>();
  private worth: number[] = Array(12).fill(1);
  constructor() {
    super('ducks');
    this.eye.set(0, 1.9, 2.35);
    this.look.set(0, 0.75, -0.35);
    this.part((kit) => kit.box(3.8, 0.02, 1.84, 0x49b5dc, 0, 0.6, -0.35, {}, 'gloss'));
    this.fleet = new Fleet(
      this.group,
      Array.from({ length: 12 }, (_, i) =>
        i % 5 === 3 ? 0xff9ec4 : i % 6 === 4 ? 0x9ad4ff : 0xffd93a,
      ),
      (kit) => {
        kit.in({ y: 0.05 }, () => {
          kit.ball(0.1, 0xffffff, 0, 0, 0.01, 'gloss', 0.7);
          kit.cyl(0.004, 0.05, 0.09, 0xffffff, 0, 0.05, 0.11, 8, 'gloss', { rx: 0.9 });
          kit.ball(0.062, 0xffffff, 0, 0.105, -0.055, 'gloss');
          kit.cyl(0.008, 0.028, 0.05, 0xf07c26, 0, 0.095, -0.125, 8, 'gloss', { rx: -Math.PI / 2 });
          for (const s of [-1, 1]) kit.bead(0.01, 0x111111, s * 0.034, 0.122, -0.1, 'gloss');
          kit.ring(
            0.03,
            0.005,
            IRON,
            { y: 0.195, z: -0.055, rx: Math.PI / 2 },
            'gloss',
            Math.PI * 2,
            14,
          );
        });
      },
    );
    this.rod = this.part((kit) => {
      kit.bar([0, 0, 0], [0, 0.42, -1.05], 0.014, 0xc99c62, 'matt', 7);
      kit.bar([0, 0, 0], [0, -0.05, 0.14], 0.02, RED, 'gloss', 8);
    });
    this.line = this.part((kit) => {
      kit.bar([0, 0, 0], [0, 0.62, 0], 0.0025, CREAM, 'matt', 3);
      kit.ring(0.022, 0.004, IRON, { y: -0.02, rx: Math.PI / 2 }, 'gloss', Math.PI * 1.5, 12);
    });
    this.end();
  }
  private duck(i: number, out: THREE.Vector3) {
    // Round and round the tank, bobbing.
    const a = this.time * 0.34 + (i / 12) * Math.PI * 2;
    const inner = i % 2 ? 0.62 : 1;
    return out.set(
      Math.cos(a) * 1.55 * inner,
      0.61 + Math.sin(this.time * 2.4 + i) * 0.008,
      -0.35 + Math.sin(a) * 0.68 * inner,
    );
  }
  override begin(random: () => number) {
    super.begin(random);
    this.goes = 5;
    this.points = 0;
    this.taken.clear();
    this.caught = null;
    this.worth = Array.from({ length: 12 }, () => (random() < 0.2 ? 3 : random() < 0.45 ? 2 : 1));
  }
  override end() {
    super.end();
    this.taken.clear();
    this.rod.position.set(1.4, 1.02, 1.7);
    this.rod.rotation.set(-0.35, 1.4, 0);
    this.line.position.y = GONE;
  }
  private draw() {
    for (let i = 0; i < 12; i++) {
      this.duck(i, way);
      const a = this.time * 0.34 + (i / 12) * Math.PI * 2;
      if (this.caught?.i === i)
        this.fleet.set(
          i,
          place(
            this.line.position.x,
            this.line.position.y - 0.27,
            this.line.position.z,
            this.caught.t > 0.6 ? 1.2 : 0,
            0,
            Math.sin(this.time * 9) * 0.2,
          ),
        );
      else
        this.fleet.set(
          i,
          place(
            way.x,
            this.taken.has(i) ? GONE : way.y,
            way.z,
            0,
            -a + Math.PI,
            Math.sin(this.time * 2 + i) * 0.08,
          ),
        );
    }
  }
  override idle(time: number) {
    this.time = time;
    this.draw();
  }
  play(dt: number, hand: Hand) {
    this.time += dt;
    const { origin, direction } = hand.ray;
    if (!this.caught) {
      if (direction.y < -0.05)
        this.aim.copy(origin).addScaledVector(direction, (0.8 - origin.y) / direction.y);
      this.aim.x = THREE.MathUtils.clamp(this.aim.x, -1.8, 1.8);
      this.aim.z = THREE.MathUtils.clamp(this.aim.z, -1.2, 0.5);
      if (hand.pressed && !this.dip && this.goes) {
        this.dip = 0.001;
        this.goes--;
      }
      if (this.dip) {
        const before = this.dip;
        this.dip += dt * 2.2;
        if (before < 0.5 && this.dip >= 0.5) {
          const i = Array.from({ length: 12 }, (_, k) => k).find(
            (k) =>
              !this.taken.has(k) &&
              Math.hypot(this.duck(k, way).x - this.aim.x, way.z - this.aim.z) < 0.115,
          );
          if (i !== undefined) {
            this.caught = { i, t: 0 };
            this.points += this.worth[i]!;
            hand.sound('bell', 0.5);
          }
          hand.sound('splash', 0.6);
        }
        if (this.dip >= 1) this.dip = 0;
      }
    } else {
      this.caught.t += dt;
      if (this.caught.t > 1.5) {
        this.taken.add(this.caught.i);
        this.caught = null;
        this.dip = 0;
      }
    }
    const low = this.caught
      ? Math.min(0.5, this.caught.t * 0.7)
      : 0.16 * (1 - Math.sin(Math.min(1, this.dip) * Math.PI));
    this.line.position.set(this.aim.x, 0.83 + low, this.aim.z);
    this.line.rotation.z = Math.sin(this.time * 2.3) * 0.03;
    this.rod.position.set(this.aim.x * 0.8 + 0.1, 1.02 + low, this.aim.z + 1.02);
    this.rod.rotation.set(0, Math.atan2(this.rod.position.x - this.aim.x, 1.05), 0);
    this.draw();
    if (!this.goes && !this.caught && !this.dip) this.over = Math.min(1, 0.25 + this.points / 11);
  }
  get status(): Status {
    return {
      score: `${this.points} points`,
      hint: 'Hang the hook over a duck and click',
      left: `${this.goes} tries`,
      power: null,
    };
  }
}

// ----- betting -----------------------------------------------------------------------------------------

/** A table that takes stakes: pick what on, pick how much, and see. */
abstract class Table extends Game {
  protected stake = 0;
  protected pick = 0;
  protected busy = 0;
  protected say = '';
  protected abstract readonly choices: number;
  protected abstract start(hand: Hand, amount: number): void;
  protected abstract run(dt: number, hand: Hand): void;
  protected abstract settle(hand: Hand): void;
  protected placed = 0;
  override begin(random: () => number) {
    super.begin(random);
    this.busy = 0;
    this.placed = 0;
    this.say = '';
  }
  play(dt: number, hand: Hand) {
    if (this.busy > 0) {
      this.run(dt, hand);
      this.busy -= dt;
      if (this.busy <= 0) {
        this.busy = 0;
        this.settle(hand);
        this.placed = 0;
      }
      return;
    }
    if (hand.along) {
      this.stake = THREE.MathUtils.clamp(this.stake + hand.along, 0, STAKES.length - 1);
      hand.sound('click', 0.5);
    }
    if (hand.across && this.choices > 1) {
      this.pick = (this.pick + hand.across + this.choices) % this.choices;
      hand.sound('click', 0.5);
    }
    this.run(0, hand);
    if (!hand.pressed) return;
    const amount = STAKES[this.stake]!;
    if (!hand.stake(amount)) {
      this.say = 'Not enough cash for that';
      return;
    }
    this.placed = amount;
    this.start(hand, amount);
  }
  protected paid(hand: Hand, times: number, what: string) {
    const amount = Math.round(this.placed * times);
    if (amount > 0) {
      hand.payout(amount, what);
      hand.sound(times > 1 ? 'cheer' : 'click');
      this.say = times > 1 ? `${what}: $${amount}!` : `${what}: your stake back`;
    } else {
      hand.sound('aww');
      this.say = `${what}. Nothing this time`;
    }
  }
  /** Money is on the table: nobody walks off until it is settled. */
  override get rolling() {
    return this.busy > 0;
  }
  protected get chosen() {
    return '';
  }
  get status(): Status {
    return {
      score: this.chosen || `$${STAKES[this.stake]}`,
      hint:
        this.busy > 0
          ? 'No more bets'
          : this.say
            ? `${this.say} · click to play again`
            : `W S change the stake${this.choices > 1 ? ' · A D choose' : ''} · click to play`,
      left: `Stake $${this.placed || STAKES[this.stake]}`,
      power: null,
    };
  }
}

class Fortune extends Table {
  protected readonly choices = 1;
  private readonly wheel: THREE.Group;
  private readonly clapper: THREE.Group;
  private from = 0;
  private to = 0;
  private slot = 0;
  constructor() {
    super('fortune');
    this.look.set(0, 1.5, -1.6);
    const n = FORTUNE.length;
    this.wheel = this.part((kit) => {
      kit.cyl(0.98, 0.98, 0.08, GOLD, 0, 0, -0.03, 48, 'gloss', { rx: Math.PI / 2 });
      FORTUNE.forEach((times, i) => {
        const a0 = Math.PI / 2 - ((i - 0.5) / n) * Math.PI * 2,
          a1 = Math.PI / 2 - ((i + 0.5) / n) * Math.PI * 2;
        const color =
          times === 5 ? GOLD : times === 2 ? RED : times === 1 ? TEAL : i % 4 ? NAVY : PURPLE;
        const rows = Array.from({ length: 7 }, (_, k) => {
          const a = a0 + ((a1 - a0) * k) / 6;
          return [
            [0, 0, 0.02],
            [Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.02],
          ] as [number, number, number][];
        });
        kit.quads(rows, color, 'cloth');
        const mid = (a0 + a1) / 2;
        kit.sign(
          `fortune ${times}`,
          (g, w, h) => {
            g.fillStyle =
              times === 5
                ? '#f0b429'
                : times === 2
                  ? '#d4252f'
                  : times === 1
                    ? '#1f9c93'
                    : '#24407c';
            g.fillRect(0, 0, w, h);
            g.fillStyle = '#fff4cf';
            g.font = '900 104px system-ui, sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(times ? `x${times}` : '0', w / 2, h / 2 + 6);
          },
          0.36,
          0.13,
          { x: Math.cos(mid) * 0.64, y: Math.sin(mid) * 0.64, z: 0.028, rz: mid - Math.PI / 2 },
        );
        kit.cyl(
          0.014,
          0.014,
          0.07,
          STEEL,
          Math.cos(a0) * 0.94,
          Math.sin(a0) * 0.94,
          0.05,
          8,
          'gloss',
          { rx: Math.PI / 2 },
        );
        kit.bulb(Math.cos(mid) * 0.95, Math.sin(mid) * 0.95, 0.05, LAMPS[i % 6], i / n, 0.2);
      });
      kit.ball(0.12, GOLD, 0, 0, 0.03, 'gloss', 0.7);
    });
    this.wheel.position.set(0, 1.62, -1.35);
    this.part((kit) => {
      for (const s of [-1, 1]) kit.bar([s * 0.75, 0, -1.55], [0, 1.62, -1.5], 0.05, WOOD);
      kit.box(1.9, 0.1, 0.5, WOOD, 0, 0.05, -1.5);
    });
    this.clapper = this.part((kit) => kit.cyl(0.05, 0.008, 0.2, RED, 0, -0.06, 0, 4, 'gloss'));
    this.clapper.position.set(0, 2.68, -1.27);
  }
  protected start(hand: Hand) {
    this.slot = Math.floor(hand.random() * FORTUNE.length);
    this.from = this.wheel.rotation.z % (Math.PI * 2);
    // Six turns and on to the number, somewhere within its part. Turning by +z brings later ones up.
    const rest = ((this.slot + (hand.random() - 0.5) * 0.8) / FORTUNE.length) * Math.PI * 2;
    this.to = rest + Math.PI * 2 * 6;
    this.busy = 6.2;
  }
  protected run(dt: number, hand: Hand) {
    if (!dt) return;
    const u = 1 - Math.max(0, this.busy - dt) / 6.2;
    const at = this.from + (this.to - this.from) * (1 - (1 - u) ** 3);
    const pin = (r: number) => Math.floor((r / (Math.PI * 2)) * FORTUNE.length + 0.5);
    if (pin(at) !== pin(this.wheel.rotation.z)) {
      hand.sound('click', 0.7);
      this.clapper.rotation.z = 0.5;
    }
    this.clapper.rotation.z *= Math.exp(-dt * 14);
    this.wheel.rotation.z = at;
  }
  protected settle(hand: Hand) {
    this.wheel.rotation.z %= Math.PI * 2;
    const times = FORTUNE[this.slot]!;
    this.paid(hand, times, times ? `${times} times` : 'A blank');
  }
}

/** The die's faces: which way each looks when the die is square on. */
const FACES = [
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, -1],
  [0, -1, 0],
].map(([x, y, z]) => new THREE.Vector3(x, y, z));
const UP = new THREE.Vector3(0, 1, 0);
class Burja extends Table {
  protected readonly choices = SIGNS.length;
  private readonly dice: THREE.Group[] = [];
  private readonly cup: THREE.Group;
  private readonly token: THREE.Group;
  private shown: number[] = [0, 1, 2, 3, 4, 5];
  private readonly spins: { x: number; z: number; axis: THREE.Vector3; ry: number }[] = [];
  constructor() {
    super('burja');
    this.eye.set(0, 1.85, 2.35);
    this.look.set(0, 0.5, 0.8);
    this.part((kit) => {
      kit.box(3.6, 0.9, 1.5, 0x7a1c22, 0, 0.45, 0.35);
      kit.box(3.7, 0.05, 1.6, 0x2c7a4c, 0, 0.93, 0.35);
      for (const s of [-1, 1]) kit.box(3.7, 0.08, 0.05, GOLD, 0, 0.97, 0.35 + s * 0.8, {}, 'gloss');
    });
    const s = 0.15;
    for (let d = 0; d < DICE; d++) {
      const die = this.part((kit) => {
        kit.box(s, s, s, 0xfffaf0, 0, 0, 0, {}, 'gloss');
        const turns = [
          { rx: -Math.PI / 2 },
          {},
          { ry: Math.PI / 2 },
          { ry: -Math.PI / 2 },
          { ry: Math.PI },
          { rx: Math.PI / 2 },
        ];
        SIGNS.forEach((sign, i) => {
          const n = FACES[i]!;
          kit.sign(
            `sign ${sign}`,
            (g, w, h) => signFace(g, w, h, i),
            s * 0.96,
            s * 0.96,
            { x: n.x * s * 0.505, y: n.y * s * 0.505, z: n.z * s * 0.505, ...turns[i] },
            2,
          );
        });
      });
      this.dice.push(die);
      this.spins.push({ x: 0, z: 0, axis: new THREE.Vector3(1, 0, 0), ry: 0 });
      this.lay(d, 1);
    }
    this.cup = this.part((kit) => {
      kit.lathe(
        [
          [0.17, 0],
          [0.2, 0.02],
          [0.24, 0.36],
          [0.26, 0.38],
          [0.22, 0.38],
          [0.18, 0.04],
        ],
        0x6b3a1e,
        {},
        'cloth',
        20,
      );
      kit.ring(0.235, 0.014, GOLD, { y: 0.3 }, 'gloss', Math.PI * 2, 24);
    });
    this.cup.position.set(1.35, 0.96, 0.2);
    this.token = this.part((kit) => {
      kit.ring(0.12, 0.014, GOLD, {}, 'gloss', Math.PI * 2, 26);
      for (let i = 0; i < 4; i++)
        kit.cyl(0.05, 0.05, 0.014, i % 2 ? RED : CREAM, 0, 0.01 + i * 0.015, 0, 18, 'gloss');
    });
  }
  private lay(d: number, u: number) {
    // They tumble out of the cup and come to rest with the right sign up.
    const spin = this.spins[d]!;
    const x = -0.75 + (d % 3) * 0.55 + spin.x,
      z = 0 + Math.floor(d / 3) * 0.38 + spin.z;
    const die = this.dice[d]!;
    const hop = Math.abs(Math.sin(u * Math.PI * 2.5)) * (1 - u) * 0.5;
    die.position.set(
      1.2 + (x - 1.2) * Math.min(1, u * 1.15),
      1.032 + hop,
      0.2 + (z - 0.2) * Math.min(1, u * 1.15),
    );
    die.quaternion.setFromUnitVectors(FACES[this.shown[d]!]!, UP);
    turn.setFromAxisAngle(UP, spin.ry);
    die.quaternion.premultiply(turn);
    turn.setFromAxisAngle(spin.axis, (1 - u) ** 2 * 17);
    die.quaternion.premultiply(turn);
  }
  private signAt(i: number) {
    return { x: -0.66 + (i % 3) * 0.66, z: 1.67 + (i < 3 ? -0.17 : 0.19) };
  }
  protected start(hand: Hand) {
    for (let d = 0; d < DICE; d++) {
      this.shown[d] = Math.floor(hand.random() * SIGNS.length);
      const s = this.spins[d]!;
      s.x = (hand.random() - 0.5) * 0.16;
      s.z = (hand.random() - 0.5) * 0.12;
      s.ry = (hand.random() - 0.5) * 1.2;
      s.axis.set(hand.random() - 0.5, 0.2, hand.random() - 0.5).normalize();
    }
    this.busy = 4;
    hand.sound('rattle');
  }
  protected run(dt: number) {
    const t = this.busy > 0 ? 4 - this.busy + dt : 4;
    const at = this.signAt(this.pick);
    this.token.position.set(at.x, 1.012, at.z);
    if (t < 1.5) {
      // Shaken, with the dice inside.
      this.cup.position.set(
        1.2 + Math.sin(t * 34) * 0.04,
        1.2 + Math.abs(Math.sin(t * 17)) * 0.1,
        0.2,
      );
      this.cup.rotation.z = Math.sin(t * 27) * 0.2;
      for (const die of this.dice) die.position.y = GONE;
      return;
    }
    const u = Math.min(1, (t - 1.5) / 1.7);
    this.cup.rotation.z =
      u < 0.4 ? 1.9 * Math.sin((u / 0.4) * Math.PI * 0.5) : 1.9 * Math.max(0, 1 - (u - 0.4) * 2.5);
    this.cup.position.set(1.35, 1.25 - 0.29 * Math.min(1, Math.max(0, (u - 0.4) * 2.5)), 0.2);
    for (let d = 0; d < DICE; d++) this.lay(d, u);
  }
  protected settle(hand: Hand) {
    const n = this.shown.filter((s) => s === this.pick).length;
    this.paid(hand, burjaPays(n), `${n} ${SIGNS[this.pick]}`);
  }
  protected override get chosen() {
    return SIGNS[this.pick]!;
  }
}

class Derby extends Table {
  protected readonly choices = DERBY.length;
  private readonly horses: THREE.Group[] = [];
  private readonly mark: THREE.Group;
  private winner = 0;
  private wobble: number[] = Array(6).fill(0);
  private time = 0;
  constructor() {
    super('derby');
    this.look.set(0, 1.35, -1.6);
    this.part((kit) => {
      kit.box(4.6, 1.75, 0.1, 0x2c7a4c, 0, 1.45, -1.78);
      DERBY.forEach((_, i) => {
        const y = 2.12 - i * 0.27;
        kit.box(4.4, 0.02, 0.14, i % 2 ? 0x8a5a30 : 0xa06a38, 0, y - 0.105, -1.66);
        kit.box(4.4, 0.012, 0.012, CREAM, 0, y - 0.09, -1.59);
      });
      for (let i = 0; i < 12; i++)
        kit.box(0.05, 0.14, 0.01, i % 2 ? 0x111111 : 0xffffff, 1.95, 2.2 - i * 0.14, -1.72);
      kit.box(0.02, 1.7, 0.02, GOLD, -2, 1.45, -1.7, {}, 'gloss');
    });
    for (const { color } of DERBY)
      this.horses.push(
        this.part((kit) => {
          // Pressed tin, looking +x, with a jockey in its colors.
          kit.in({ rz: Math.PI / 2 }, () =>
            kit.lathe(
              [
                [0.004, -0.11],
                [0.034, -0.08],
                [0.04, 0],
                [0.036, 0.07],
                [0.004, 0.1],
              ],
              0x8a5a38,
              {},
              'gloss',
              10,
            ),
          );
          kit.bar([0.07, 0.02, 0], [0.13, 0.09, 0], 0.02, 0x8a5a38, 'gloss');
          kit.bar([0.12, 0.095, 0], [0.18, 0.07, 0], 0.017, 0x8a5a38, 'gloss');
          kit.bar([0.06, 0.05, 0], [0.12, 0.12, 0], 0.012, 0x2a1a10);
          kit.bar([-0.09, 0.02, 0], [-0.16, -0.02, 0], 0.01, 0x2a1a10);
          for (const [x, l] of [
            [0.06, 0.05],
            [0.04, -0.02],
            [-0.06, -0.05],
            [-0.075, 0.03],
          ] as const)
            kit.bar([x, -0.02, 0], [x + l, -0.1, 0], 0.009, 0x6b4226, 'gloss', 5);
          kit.box(0.09, 0.015, 0.085, color, -0.005, 0.036, 0, {}, 'gloss');
          kit.bar([-0.01, 0.05, 0], [0.035, 0.11, 0], 0.022, color, 'gloss');
          kit.ball(0.023, CREAM, 0.05, 0.135, 0, 'gloss');
          kit.cyl(0.024, 0.026, 0.02, color, 0.05, 0.15, 0, 10, 'gloss');
        }),
      );
    this.mark = this.part((kit) =>
      kit.cyl(0.05, 0.002, 0.11, GOLD, 0, 0, 0, 4, 'gloss', { rz: -Math.PI / 2 }),
    );
    this.draw(1, 0);
  }
  /** `u`: how far through the race. */
  private draw(u: number, bounce: number) {
    this.horses.forEach((horse, i) => {
      const rank = i === this.winner ? 1 : 0.8 + this.wobble[i]! * 0.17;
      // Each has its bad patch and its good one; only the end is settled.
      const run =
        u >= 1
          ? rank
          : rank * u + Math.sin(u * Math.PI) * 0.1 * Math.sin(u * 7 + this.wobble[i]! * 9);
      horse.position.set(
        -1.95 + run * 3.85,
        2.12 - i * 0.27 + Math.abs(Math.sin(bounce * 11 + i)) * 0.018,
        -1.62,
      );
      horse.rotation.z = Math.sin(bounce * 11 + i) * 0.1;
    });
    this.mark.position.set(-2.18, 2.12 - this.pick * 0.27, -1.6);
  }
  override begin(random: () => number) {
    super.begin(random);
    this.wobble.fill(0);
    this.home = true;
    this.draw(0, 0);
  }
  private home = true;
  protected start(hand: Hand) {
    this.winner = derbyWinner(hand.random());
    this.wobble = DERBY.map(() => hand.random());
    this.busy = 9;
    this.time = 0;
    this.home = false;
    hand.sound('bell');
  }
  protected run(dt: number, hand: Hand) {
    if (this.busy > 0) {
      const was = Math.floor(this.time * 4);
      this.time += dt;
      if (Math.floor(this.time * 4) !== was) hand.sound('gallop', 0.7);
      this.draw(Math.min(1, this.time / 8.4), this.time);
    } else this.draw(this.home ? 0 : 1, 0);
  }
  protected settle(hand: Hand) {
    const { name, pays } = DERBY[this.winner]!;
    this.paid(hand, this.winner === this.pick ? pays : 0, `${name} wins`);
  }
  protected override get chosen() {
    const { name, pays } = DERBY[this.pick]!;
    return `${name} · pays ${pays}`;
  }
}

export const makeGames = (): ReadonlyMap<GameId, Game> =>
  new Map<GameId, Game>(
    [
      new Balloons(),
      new Rings(),
      new Cans(),
      new Hoops(),
      new Striker(),
      new Moles(),
      new Ducks(),
      new Fortune(),
      new Burja(),
      new Derby(),
    ].map((game) => [game.id, game]),
  );
