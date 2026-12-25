import * as THREE from 'three';
import {
  AZURE,
  GILT,
  GLAZE,
  GRANITE,
  GREENTILE,
  GREYTILE,
  JADE,
  LACQUER,
  finial,
  lantern,
  lattice,
  roof,
  roundRoof,
} from './Palace.js';
import type { RideTime } from '../../../shared/fair.js';
import { Kit, board } from './Kit.js';
import { steps } from './BigRides.js';
import { Fleet, Ride, ease, swell, wound } from './Ride.js';
import { Track } from './Track.js';
import {
  CREAM,
  DARKWOOD,
  FLAGS,
  GOLD,
  IRON,
  LAMPS,
  LEAF,
  NAVY,
  PINK,
  PURPLE,
  RED,
  STEEL,
  TEAL,
  WOOD,
} from './Grounds.js';

const TAU = Math.PI * 2;
const matrix = new THREE.Matrix4();

// ----- the carousel --------------------------------------------------------------------------

/** A jumping horse with a saddle, its white parts tinted by the fleet. Looks along −z. */
function carouselHorse(kit: Kit) {
  const coat = 0xffffff;
  kit.in({ y: 0.95 }, () => {
    kit.in({ rx: 0.08 }, () => kit.ball(0.27, coat, 0, 0, 0.32, 'gloss', 1.08));
    kit.in({ rx: Math.PI / 2 }, () =>
      kit.lathe(
        [
          [0.02, -0.62],
          [0.2, -0.5],
          [0.27, -0.2],
          [0.235, 0.1],
          [0.27, 0.38],
          [0.2, 0.58],
          [0.02, 0.66],
        ],
        coat,
        {},
        'gloss',
        16,
      ),
    );
    kit.tube(
      [
        [0, 0.05, -0.45],
        [0, 0.32, -0.66],
        [0, 0.6, -0.78],
      ],
      0.15,
      coat,
      'gloss',
      10,
      false,
      10,
    );
    kit.in({ y: 0.68, z: -0.9, rx: 0.75 }, () => {
      kit.lathe(
        [
          [0.02, -0.3],
          [0.085, -0.26],
          [0.1, -0.1],
          [0.13, 0.06],
          [0.1, 0.18],
          [0.02, 0.22],
        ],
        coat,
        { rx: Math.PI / 2, ry: 0 },
        'gloss',
        12,
      );
    });
    for (const s of [-1, 1]) {
      kit.cyl(0.004, 0.04, 0.14, coat, s * 0.06, 0.88, -0.82, 6, 'gloss');
      kit.bead(0.024, 0x111111, s * 0.1, 0.72, -0.94, 'gloss');
    }
    for (let i = 0; i < 8; i++)
      kit.ball(0.075, GOLD, 0, 0.86 - i * 0.09, -0.72 + i * 0.045 + 0.06, 'gloss', 1.2);
    kit.tube(
      [
        [0, 0.12, 0.62],
        [0, 0.2, 0.82],
        [0.03, -0.05, 0.98],
        [0, -0.32, 0.95],
      ],
      0.08,
      GOLD,
      'gloss',
      14,
      false,
      7,
    );
    // Forelegs folded up in the leap, hind legs stretched behind.
    for (const s of [-1, 1]) {
      kit.tube(
        [
          [s * 0.14, -0.12, -0.4],
          [s * 0.15, -0.32, -0.66],
          [s * 0.15, -0.55, -0.52 + s * 0.08],
        ],
        0.055,
        coat,
        'gloss',
        10,
      );
      kit.ball(0.065, 0x3a2a1c, s * 0.15, -0.6, -0.5 + s * 0.08, 'gloss');
      kit.tube(
        [
          [s * 0.14, -0.12, 0.42],
          [s * 0.15, -0.38, 0.5],
          [s * 0.15, -0.62, 0.82 + s * 0.06],
        ],
        0.06,
        coat,
        'gloss',
        10,
      );
      kit.ball(0.065, 0x3a2a1c, s * 0.15, -0.66, 0.86 + s * 0.06, 'gloss');
    }
    kit.in({ y: 0.25 }, () => {
      kit.box(0.46, 0.05, 0.62, RED, 0, 0.02, 0.02, {}, 'gloss');
      for (const s of [-1, 1])
        kit.box(0.04, 0.36, 0.56, RED, s * 0.25, -0.15, 0.02, { rz: s * 0.16 }, 'gloss');
      kit.box(0.3, 0.1, 0.36, WOOD, 0, 0.07, 0.02, {}, 'gloss');
      kit.box(0.3, 0.2, 0.06, WOOD, 0, 0.15, 0.24, { rx: 0.3 }, 'gloss');
      for (const s of [-1, 1])
        for (let i = 0; i < 4; i++) kit.bead(0.03, GOLD, s * 0.29, -0.3, -0.2 + i * 0.15, 'gloss');
    });
    for (let i = 0; i < 7; i++)
      kit.bead(
        0.035,
        [PINK, TEAL, 0xffd21c][i % 3]!,
        Math.sin(i * 0.52 - 1.56) * 0.26,
        -0.14 - Math.cos(i * 0.52 - 1.56) * 0.1 + 0.1,
        -0.52,
        'gloss',
      );
  });
  // The twisted brass pole it goes up and down on.
  kit.cyl(0.03, 0.03, 4.4, GOLD, 0, 1.6, -0.24, 8, 'gloss');
  for (let i = 0; i < 22; i++) kit.bead(0.04, GOLD, 0, -0.4 + i * 0.19, -0.24, 'gloss', 0.6);
}
const MOUNTS = 24;
export class JadeCarousel extends Ride {
  override readonly view = { back: 4.5, up: 1.7 };
  private deck = new THREE.Group();
  private readonly mounts: THREE.Object3D[] = [];
  private fleet!: Fleet;
  constructor() {
    super('carousel');
    this.hold = 'pole';
    for (const seat of [0, 5, 10, 15, 20]) this.kept.add(seat);
  }
  build(still: Kit) {
    still.cyl(8, 8.15, 0.3, 0xb9a68a, 0, 0.15, 0, 48);
    still.cyl(0.7, 0.7, 6, CREAM, 0, 3, 0, 20);
    this.group.add(this.deck);
    this.part(this.deck, (kit) => {
      kit.cyl(7.6, 7.6, 0.16, 0xa8703c, 0, 0.42, 0, 64);
      kit.ring(7.6, 0.07, GOLD, { y: 0.44 }, 'gloss', TAU, 64);
      for (let i = 0; i < 48; i++)
        kit.in({ ry: (i / 48) * TAU }, () => kit.box(0.02, 0.012, 5.2, 0x8a5a34, 0, 0.505, 4.9));
      // The drum in the middle: mirrors, paintings and a row of organ pipes.
      kit.cyl(2.1, 2.1, 3.9, 0xf7e4b8, 0, 2.4, 0, 16);
      for (let i = 0; i < 16; i++)
        kit.in({ ry: ((i + 0.5) / 16) * TAU }, () => {
          if (i % 2) {
            kit.box(0.6, 2.1, 0.04, 0xcfe1ea, 0, 2.7, 2.1, {}, 'gloss');
            for (const s of [-1, 1])
              kit.box(0.06, 2.2, 0.07, GOLD, s * 0.33, 2.7, 2.11, {}, 'gloss');
            kit.cyl(0.33, 0.33, 0.06, GOLD, 0, 3.78, 2.1, 16, 'gloss', { rx: Math.PI / 2 });
          } else
            for (let p = -2; p <= 2; p++)
              kit.cyl(
                0.055,
                0.055,
                1.5 - Math.abs(p) * 0.22,
                GOLD,
                p * 0.13,
                2.55 - Math.abs(p) * 0.11,
                2.14,
                8,
                'gloss',
              );
          kit.box(0.72, 0.5, 0.06, [RED, TEAL][i % 2]!, 0, 1.05, 2.12, {}, 'gloss');
          for (let b = 0; b < 4; b++)
            kit.bulb(0.42, 1.4 + b * 0.75, 2.15, 0xffd9a0, (b % 4) / 4, 0.14);
        });
      // The cornice, painted like a palace beam, and a roof in two tiers of glazed tile.
      kit.lathe(
        [
          [7.7, 4.35],
          [7.85, 4.45],
          [7.85, 5.25],
          [7.65, 5.35],
        ],
        (x, _y, z) =>
          [AZURE, JADE, LACQUER, JADE][Math.floor((Math.atan2(z, x) / Math.PI + 1) * 24) % 4]!,
        {},
        'gloss',
        48,
      );
      for (const y of [4.42, 5.28]) kit.ring(7.86, 0.05, GOLD, { y }, 'gloss', TAU, 48);
      kit.cyl(3.5, 3.5, 1, LACQUER, 0, 6.9, 0, 16, 'gloss');
      for (let i = 0; i < 16; i++)
        kit.in({ ry: (i / 16) * TAU }, () => {
          kit.box(0.9, 0.62, 0.05, 0xf6dfa8, 0, 6.95, 3.46, {}, 'silk');
          for (let k = -2; k <= 2; k++) kit.box(0.03, 0.62, 0.07, LACQUER, k * 0.2, 6.95, 3.47);
        });
      roundRoof(kit, 8.7, 3.3, 5.42, 1.35, { tile: GLAZE, sides: 12 });
      roundRoof(kit, 4.5, 0.2, 7.45, 1.7, { tile: GLAZE, sides: 12 });
      finial(kit, 9.05, 1.1);
      kit.lathe(
        [
          [7.65, 4.4],
          [2.1, 4.5],
        ],
        0xf0d9a8,
        {},
        'matt',
        48,
      );
      for (let i = 0; i < 24; i++) {
        const a = ((i + 0.5) / 24) * TAU;
        kit.in({ ry: a }, () => {
          kit.cyl(0.42, 0.42, 0.05, 0xdfeaf0, 0, 4.85, 7.8, 18, 'gloss', { rx: Math.PI / 2 });
          kit.ring(0.43, 0.06, GOLD, { y: 4.85, z: 7.83, rx: Math.PI / 2 }, 'gloss', TAU, 18);
          kit.scallop([-1.02, 4.4, 7.72], [1.02, 4.4, 7.72], 0.34, i % 2 ? GOLD : CREAM);
          for (let k = 0; k < 4; k++) {
            kit.bulb(-0.9 + k * 0.5, 5.28, 7.86, LAMPS[(i + k) % LAMPS.length], k / 4, 0.17);
            kit.bulb(-0.9 + k * 0.5, 4.42, 7.86, 0xffd27a, k / 4, 0.15);
          }
          for (let k = 0; k < 5; k++) kit.bulb(0, 4.36, 2.6 + k * 1.05, 0xffe0a8, k / 5, 0.2);
        });
      }
    });
    const coats = [0xfaf6ee, 0xd9b48a, 0xf3c6d2, 0x9fc6e8, 0x4a3a34, 0xe7d9b4, 0xb7d9b0, 0xcdb7e6];
    this.fleet = new Fleet(
      this.group,
      Array.from({ length: MOUNTS }, (_, i) => coats[(i * 3) % coats.length]!),
      carouselHorse,
    );
    for (let i = 0; i < MOUNTS; i++) {
      const mount = new THREE.Object3D();
      this.group.add(mount);
      this.mounts.push(mount);
      // Astride: the saddle is where a chair's cushion would be.
      this.seat(mount, 0, 0.84, 0.06);
    }
  }
  pose({ loading, at }: RideTime) {
    const run = this.info.run!;
    const share = loading ? 0 : wound(at, run, 7, 7) / wound(run, run, 7, 7);
    const a = share * TAU * 6;
    this.deck.rotation.y = a;
    this.mounts.forEach((mount, i) => {
      const outer = i < 12;
      const b = (i / 12) * TAU + (outer ? 0 : TAU / 24) + a;
      const r = outer ? 6.4 : 4.2;
      mount.position.set(
        Math.sin(b) * r,
        0.62 + 0.24 * Math.sin(share * TAU * 16 + i * 2.2),
        Math.cos(b) * r,
      );
      // It turns toward +angle: ahead is along (cos b, −sin b).
      mount.rotation.set(0, b - Math.PI / 2, 0);
      mount.updateMatrix();
      this.fleet.set(i, mount.matrix);
    });
    this.effort = loading ? 0 : swell(at, run, 7, 7) * 0.3;
  }
}

// ----- the coaster ----------------------------------------------------------------------------

const CARS = 4,
  CAR = 2.7;
export class JadeDragon extends Ride {
  override readonly view = { back: 5.5, up: 1.6 };
  override readonly sight = 700;
  readonly track = new Track();
  private readonly cars: THREE.Object3D[] = [];
  private fleet!: Fleet;
  private head = new THREE.Group();
  /** Speed along the rails just now, m/s. */
  speed = 0;
  constructor() {
    super('coaster');
    for (const seat of [0, 1, 6]) this.kept.add(seat);
  }
  build(still: Kit) {
    const { track } = this;
    const N = track.points.length;
    // Two rails on a spine, ties between them, and legs wherever nothing is in the way below.
    const side = new THREE.Vector3();
    const offset = (i: number, across: number, down: number): [number, number, number] => {
      const p = track.points[((i % N) + N) % N]!;
      side.crossVectors(p.forward, p.up);
      return [
        p.position.x + side.x * across - p.up.x * down,
        p.position.y + side.y * across - p.up.y * down,
        p.position.z + side.z * across - p.up.z * down,
      ];
    };
    for (let i = 0; i < N; i += 3) {
      for (const s of [-1, 1])
        still.bar(offset(i, s * 0.5, 0), offset(i + 3, s * 0.5, 0), 0.055, 0xffc928, 'gloss', 6);
      still.bar(offset(i, 0, 0.34), offset(i + 3, 0, 0.34), 0.14, 0x1f7a4a, 'gloss', 7);
      for (const s of [-1, 1])
        still.bar(offset(i, s * 0.5, 0), offset(i, 0, 0.34), 0.035, 0x1f7a4a, 'gloss', 4);
      if (i % 9 === 0)
        for (const s of [-1, 1]) {
          const [x, y, z] = offset(i, s * 0.62, 0.02);
          still.bulb(x, y, z, i % 18 ? 0x7dffa8 : 0xffd27a, ((i / 9) % 5) / 5, 0.24);
        }
    }
    for (let i = 0; i < N; i += 11) {
      const [x, y, z] = offset(i, 0, 0.45);
      if (y < 1.9) continue;
      const blocked = track.points.some(
        ({ position: q }) => q.y < y - 1.4 && Math.hypot(q.x - x, q.z - z) < 1.5,
      );
      if (blocked) continue;
      const p = track.points[i]!;
      if (y > 7) {
        // Tall ones stand on two legs.
        side.crossVectors(p.forward, p.up).setY(0).normalize();
        for (const s of [-1, 1])
          still.bar(
            [x, y, z],
            [x + side.x * s * y * 0.16, 0, z + side.z * s * y * 0.16],
            0.12,
            CREAM,
            'gloss',
            8,
          );
        const h = y * 0.45;
        still.bar(
          [x + side.x * (y - h) * 0.16, h, z + side.z * (y - h) * 0.16],
          [x - side.x * (y - h) * 0.16, h, z - side.z * (y - h) * 0.16],
          0.07,
          CREAM,
          'gloss',
          6,
        );
      } else still.bar([x, y, z], [x, 0, z], 0.12, CREAM, 'gloss', 8);
    }
    // The station: a deck beside the rails, under a pagoda roof.
    still.box(17, 1.5, 3.4, 0x6d4a30, -12, 0.75, -23.6);
    still.box(17, 0.05, 3.4, WOOD, -12, 1.52, -23.6);
    steps(still, -18, -25.3 - 1.5, Math.PI, 3, 1.5, 5);
    for (let i = 0; i < 4; i++)
      for (const z of [-25.1, -19]) {
        still.cyl(0.14, 0.16, 5.4, RED, -20 + i * 5.4, 2.7, z, 10, 'gloss');
        still.ring(0.17, 0.04, GOLD, { x: -20 + i * 5.4, y: 4.6, z }, 'gloss', TAU, 12);
      }
    for (const [y, w, d, rise] of [
      [5.3, 19.6, 8.6, 1.5],
      [6.7, 12, 5, 1.4],
    ] as const)
      still.in({ x: -12, z: -22 }, () => {
        roof(still, w, d, y, rise, { tile: GREENTILE });
      });
    still.marquee(
      'THE JADE DRAGON',
      board('THE JADE DRAGON', '#123c2a'),
      6.4,
      1.6,
      { x: -12, y: 6.4, z: -26.6, ry: Math.PI },
      0.3,
    );
    const colors = Array.from({ length: CARS }, (_, i) => (i % 2 ? 0x2a9160 : 0x1f7a4a));
    this.fleet = new Fleet(this.group, colors, (kit) => {
      kit.box(1.1, 0.16, CAR - 0.35, 0x2b2f36, 0, 0.2, 0, {}, 'gloss');
      kit.box(1.24, 0.5, CAR - 0.3, 0xffffff, 0, 0.5, 0, {}, 'gloss');
      kit.box(1.34, 0.09, CAR - 0.26, GOLD, 0, 0.77, 0, {}, 'gloss');
      for (const s of [-1, 1]) {
        for (let r = 0; r < 2; r++)
          for (let k = 0; k < 6; k++)
            kit.cyl(
              0.19,
              0.19,
              0.03,
              r ? 0xffffff : 0xffe28a,
              s * 0.63,
              0.42 + r * 0.17,
              -0.98 + k * 0.38 + r * 0.19,
              10,
              'gloss',
              { rx: Math.PI / 2, ry: Math.PI / 2 },
            );
        for (const z of [-0.85, 0.85])
          kit.cyl(0.15, 0.15, 0.1, 0x15171a, s * 0.5, 0.12, z, 14, 'gloss', { rz: Math.PI / 2 });
      }
      // Rows of two, each with a high back and a bar; fins along the top.
      for (const z of [-0.42, 0.72]) {
        kit.box(1.1, 0.12, 0.44, RED, 0, 0.78, z, {}, 'gloss');
        kit.box(1.1, 0.72, 0.12, RED, 0, 1.14, z + 0.27, { rx: 0.12 }, 'gloss');
        kit.box(0.04, 0.4, 0.5, IRON, 0, 0.98, z);
        kit.bar([-0.56, 1.08, z - 0.4], [0.56, 1.08, z - 0.4], 0.035, GOLD, 'gloss');
        for (const s of [-1, 1])
          kit.cyl(0.001, 0.13, 0.36, GOLD, s * 0.45, 1.62, z + 0.34, 4, 'gloss', { rx: 0.5 });
      }
      kit.bulb(-0.66, 0.6, -1.15, 0x7dffa8, 0, 0.2);
      kit.bulb(0.66, 0.6, -1.15, 0x7dffa8, 0, 0.2);
    });
    this.part(this.head, (kit) => {
      dragonHead(kit);
    });
    this.group.add(this.head);
    for (let i = 0; i < CARS; i++) {
      const car = new THREE.Object3D();
      this.group.add(car);
      this.cars.push(car);
      for (const z of [-0.42, 0.72]) for (const x of [-0.27, 0.27]) this.seat(car, x, 0.38, z);
    }
  }
  pose({ loading, at, u }: RideTime) {
    const { track } = this;
    // The train stops with its nose 14 m along the platform and goes once round.
    const s = 14 + (loading ? 0 : track.at(u));
    const was = 14 + (loading ? 0 : track.at(Math.max(0, u - 0.05 / this.info.run!)));
    this.speed = (s - was) / 0.05;
    for (let i = 0; i < CARS; i++) {
      const car = this.cars[i]!;
      track.frame(s - 1.4 - i * CAR, car.position, car.quaternion);
      car.updateMatrix();
      this.fleet.set(i, car.matrix);
    }
    track.frame(s + 0.35, this.head.position, this.head.quaternion);
    this.effort = loading ? 0 : ease(0, 3, at) * (this.speed < 5 ? 1 : 0.35);
    this.thrill = loading ? 0 : Math.min(1, Math.max(0, (this.speed - 7) / 7));
  }
}

// ----- the pagoda slide ------------------------------------------------------------------------

export const CHUTE = { height: 8.6, turns: 2.4, inner: 1.7, outer: 2.9, seconds: 8 };
/** On the chute, `u` of the way down: where, and which way round it is heading. */
export function chuteAt(u: number, out: THREE.Vector3) {
  const { height, turns, inner, outer } = CHUTE;
  const run = 0.93;
  const start = -Math.PI / 2;
  if (u < run) {
    const t = u / run,
      a = start + t * turns * TAU,
      r = (inner + outer) / 2 + 0.55 * t;
    out.set(Math.cos(a) * r, height * (1 - t) ** 1.08 + 0.35, Math.sin(a) * r);
    return Math.atan2(Math.sin(a), -Math.cos(a));
  }
  // Off the end, straight on across the mat.
  const a = start + turns * TAU,
    r = (inner + outer) / 2 + 0.55,
    d = ((u - run) / (1 - run)) * 2.6;
  out.set(
    Math.cos(a) * r - Math.sin(a) * d,
    0.35 - 0.2 * ((u - run) / (1 - run)),
    Math.sin(a) * r + Math.cos(a) * d,
  );
  return Math.atan2(Math.sin(a), -Math.cos(a));
}
export class PagodaSlide extends Ride {
  constructor() {
    super('slide');
  }
  build(still: Kit) {
    const { height } = CHUTE;
    // An eight-sided tower of brick and lacquer, a lantern room on top under a tiled roof.
    still.cyl(1.24, 1.6, height + 0.6, 0xe6dcc6, 0, (height + 0.6) / 2, 0, 8, 'plaster');
    still.cyl(1.66, 1.8, 0.9, GRANITE, 0, 0.45, 0, 8, 'stone');
    for (let i = 0; i < 8; i++)
      still.in({ ry: ((i + 0.5) / 8) * TAU }, () => {
        const lean = Math.atan2(0.36, height + 0.6);
        still.in({ z: 1.6, rx: -lean }, () =>
          still.box(0.14, height + 0.6, 0.14, LACQUER, 0, (height + 0.6) / 2, 0, {}, 'gloss'),
        );
      });
    for (const y of [2.4, 4.8, 7.2]) {
      const r = 1.6 - (0.36 * y) / (height + 0.6);
      still.cyl(r + 0.06, r + 0.08, 0.3, AZURE, 0, y, 0, 8, 'gloss');
      for (const s of [-1, 1])
        still.cyl(r + 0.09, r + 0.1, 0.05, GILT, 0, y + s * 0.17, 0, 8, 'gloss');
      for (let i = 0; i < 8; i += 2)
        still.in({ ry: (i / 8) * TAU, y: y + 0.45 }, () =>
          lattice(still, 0.62, 1.1, 0, 0, r * Math.cos(Math.PI / 8) + 0.02, { solid: 0.05 }),
        );
    }
    still.cyl(1.95, 1.95, 0.16, GILT, 0, height + 0.5, 0, 32, 'gloss');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      still.cyl(
        0.07,
        0.07,
        1.9,
        LACQUER,
        Math.cos(a) * 1.7,
        height + 1.5,
        Math.sin(a) * 1.7,
        8,
        'gloss',
      );
      if (i !== 5 && i !== 6)
        for (const y of [0.95, 1.35])
          still.bar(
            [Math.cos(a) * 1.7, height + y, Math.sin(a) * 1.7],
            [Math.cos(a + TAU / 8) * 1.7, height + y, Math.sin(a + TAU / 8) * 1.7],
            0.035,
            LACQUER,
            'gloss',
          );
    }
    roundRoof(still, 2.9, 0.15, height + 2.5, 1.7, { tile: GREENTILE, sweep: 0.5, roll: 0.3 });
    finial(still, height + 4.1, 1);
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      lantern(still, Math.cos(a) * 2.6, height + 2.7, Math.sin(a) * 2.6, 0.38);
    }
    // The chute: a trough wound round the tower.
    const rows: [number, number, number][][] = [];
    const p = new THREE.Vector3();
    const n = 110;
    const lip = 0.34;
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * 0.96;
      chuteAt(u, p);
      const a = Math.atan2(p.z, p.x),
        r = Math.hypot(p.x, p.z),
        y = p.y - 0.32;
      const at = (d: number, h: number): [number, number, number] => [
        Math.cos(a) * (r + d),
        y + h,
        Math.sin(a) * (r + d),
      ];
      rows.push([
        at(-0.55, lip),
        at(-0.52, 0.06),
        at(-0.2, 0),
        at(0.2, 0),
        at(0.52, 0.06),
        at(0.58, lip + 0.12),
      ]);
      if (i % 8 === 0) {
        still.bar(
          at(0.5, 0),
          [Math.cos(a) * (r + 0.75), 0, Math.sin(a) * (r + 0.75)],
          0.045,
          CREAM,
          'gloss',
          6,
        );
        still.bar(
          at(-0.5, 0),
          [Math.cos(a) * 1.3, y - 0.1, Math.sin(a) * 1.3],
          0.04,
          CREAM,
          'gloss',
          5,
        );
      }
      if (i % 3 === 0)
        still.bulb(...at(0.62, lip + 0.18), LAMPS[(i / 3) % LAMPS.length], ((i / 3) % 4) / 4, 0.19);
    }
    still.quads(rows, (_x, y) => (Math.floor(y * 3) % 2 ? 0xb8261f : 0xc53327), 'cloth');
    // The way in, and the mats.
    still.box(1, 1.9, 0.3, DARKWOOD, 0, 0.95, -1.55);
    still.cyl(0.5, 0.5, 0.3, DARKWOOD, 0, 1.9, -1.55, 18, 'matt', { rx: Math.PI / 2 });
    for (let i = 0; i < 6; i++)
      still.box(0.55, 0.05, 0.9, [WOOD, 0x9b7b3c][i % 2]!, 1.6, 0.05 + i * 0.05, -2.6, {
        ry: i * 0.05,
      });
    still.box(2, 0.12, 3.4, NAVY, p.x, 0.06, p.z);
    still.marquee(
      'PAGODA SLIDE',
      board('PAGODA SLIDE', '#b81d2c'),
      3.2,
      0.8,
      { y: height + 2.1, z: -1.95, ry: Math.PI },
      0.24,
    );
  }
  pose() {}
}

// ----- the well of death ----------------------------------------------------------------------------

export const WELL = { r: 6, height: 5.6, gallery: 1.5 };
/** Height the show's own rider holds at a moment, m up the wall, and how far round they are. */
export function showRider(clock: number, bike: number) {
  const round = 64,
    t = (clock + bike * 32) % round;
  const up = swell(t, 46, 9, 8);
  const speed = 1.75;
  return {
    angle: clock * speed + bike * 2.4,
    height: 0.5 + up * (2.9 + 0.8 * Math.sin(clock * 0.7 + bike)),
    up,
  };
}
/** An old single, stripped for the wall. Looks along −z, its wheels on y 0. */
export function wallBike(kit: Kit, color = 0xffffff) {
  for (const z of [-0.66, 0.66]) {
    kit.ring(0.29, 0.055, 0x17181a, { y: 0.33, z, rz: Math.PI / 2 }, 'matt', TAU, 24);
    kit.ring(0.25, 0.012, STEEL, { y: 0.33, z, rz: Math.PI / 2 }, 'gloss', TAU, 24);
    for (let i = 0; i < 9; i++)
      kit.in({ y: 0.33, z, rx: (i / 9) * Math.PI }, () =>
        kit.bar([0, -0.25, 0], [0, 0.25, 0], 0.004, STEEL, 'gloss', 3),
      );
    kit.cyl(0.05, 0.05, 0.12, STEEL, 0, 0.33, z, 10, 'gloss', { rz: Math.PI / 2 });
    kit.in({ y: 0.33, z }, () =>
      kit.quads(
        Array.from({ length: 9 }, (_, i) => {
          const a = (i / 8) * 2.4 + 0.37;
          return [
            [-0.075, Math.sin(a) * 0.38, Math.cos(a) * 0.38],
            [0.075, Math.sin(a) * 0.38, Math.cos(a) * 0.38],
          ] as [number, number, number][];
        }),
        color,
        'cloth',
      ),
    );
  }
  for (const s of [-1, 1])
    kit.bar([s * 0.08, 0.33, -0.66], [s * 0.08, 0.92, -0.42], 0.022, STEEL, 'gloss');
  kit.tube(
    [
      [0, 0.9, -0.42],
      [0, 0.72, 0.1],
      [0, 0.6, 0.35],
      [0, 0.33, 0.66],
    ],
    0.028,
    color,
    'gloss',
    14,
  );
  kit.tube(
    [
      [0, 0.86, -0.42],
      [0, 0.42, -0.24],
      [0, 0.26, 0.05],
      [0, 0.33, 0.6],
    ],
    0.026,
    color,
    'gloss',
    14,
  );
  kit.in({ y: 0.82, z: -0.12, rx: 0.1 }, () =>
    kit.lathe(
      [
        [0.01, -0.3],
        [0.1, -0.22],
        [0.14, 0],
        [0.1, 0.2],
        [0.01, 0.27],
      ],
      color,
      { rx: Math.PI / 2 },
      'gloss',
      14,
    ),
  );
  kit.box(0.22, 0.26, 0.26, 0x6a7076, 0, 0.42, 0.02, {}, 'gloss');
  for (let i = 0; i < 5; i++)
    kit.box(0.24, 0.014, 0.2, STEEL, 0, 0.58 + i * 0.026, -0.03, { rx: 0.25 }, 'gloss');
  kit.tube(
    [
      [0.1, 0.52, -0.08],
      [0.18, 0.4, -0.2],
      [0.17, 0.24, 0.05],
      [0.17, 0.26, 0.8],
    ],
    0.028,
    STEEL,
    'gloss',
    16,
  );
  kit.box(0.22, 0.07, 0.46, 0x4a2c18, 0, 0.79, 0.34);
  kit.tube(
    [
      [-0.36, 1.02, -0.22],
      [-0.12, 1.04, -0.36],
      [0, 0.98, -0.4],
      [0.12, 1.04, -0.36],
      [0.36, 1.02, -0.22],
    ],
    0.016,
    STEEL,
    'gloss',
    16,
  );
  kit.ball(0.09, STEEL, 0, 0.9, -0.52, 'gloss');
  kit.cyl(0.08, 0.08, 0.02, 0xfff3c4, 0, 0.9, -0.61, 14, 'glow', { rx: Math.PI / 2 });
}
export class WellOfDeath extends Ride {
  readonly bikes: THREE.Group[] = [];
  override readonly sight = 220;
  constructor() {
    super('wall');
  }
  build(still: Kit) {
    const { r, height, gallery } = WELL;
    // Staves outside and planks inside, hoops round, a red line near the top.
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * TAU;
      const door = Math.abs(a - 1.5 * Math.PI) < 0.09;
      const y0 = door ? 2.1 : 0;
      still.in({ ry: -a }, () => {
        still.box(
          0.07,
          height - y0,
          (TAU * r) / n + 0.03,
          i % 2 ? 0xa97a48 : 0x99693b,
          r + 0.05,
          (height + y0) / 2,
          0,
        );
        still.box(0.02, 0.12, (TAU * r) / n + 0.03, RED, r + 0.005, height - 0.55, 0);
        if (i % 4 === 0) still.box(0.16, height + 1, 0.2, DARKWOOD, r + 0.2, (height + 1) / 2, 0);
        const pane = i % 6 === 3;
        if (pane && !door) {
          // Painted flames and stars outside.
          for (let k = 0; k < 5; k++)
            still.box(
              0.03,
              0.5,
              0.5,
              k % 2 ? 0xffc21c : 0xf0561c,
              r + 0.12,
              1 + k * 0.62,
              k % 2 ? 0.2 : -0.2,
              { rx: Math.PI / 4 },
            );
        }
      });
    }
    for (const y of [0.5, 2.6, 4.7]) still.ring(r + 0.14, 0.035, IRON, { y }, 'gloss', TAU, 64);
    still.cyl(r, r, 0.05, 0x7a5a3a, 0, 0.05, 0, 40);
    // The angled skirt between the floor and the wall.
    still.lathe(
      [
        [r - 1.2, 0.07],
        [r - 0.45, 0.5],
        [r, 1.15],
      ],
      (x, _y, z) => (Math.floor((Math.atan2(z, x) / Math.PI) * 24 + 24) % 2 ? 0xb0804c : 0xa07040),
      {},
      'cloth',
      48,
    );
    // The gallery the crowd looks down from, and the stairs to it.
    still.lathe(
      [
        [r + 0.1, height - 0.95],
        [r + gallery, height - 0.95],
      ],
      WOOD,
      {},
      'cloth',
      48,
    );
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * TAU,
        b = ((i + 1) / 36) * TAU;
      const R = r + gallery;
      if (Math.abs(a - Math.PI) > 0.16) {
        still.bar(
          [Math.cos(a) * R, height + 0.1, Math.sin(a) * R],
          [Math.cos(b) * R, height + 0.1, Math.sin(b) * R],
          0.035,
          GOLD,
          'gloss',
        );
        still.bar(
          [Math.cos(a) * R, 0, Math.sin(a) * R],
          [Math.cos(a) * R, height + 0.1, Math.sin(a) * R],
          0.05,
          DARKWOOD,
        );
      }
      still.bulb(
        Math.cos(a) * r,
        height + 0.12,
        Math.sin(a) * r,
        i % 2 ? 0xff5a4e : 0xffd27a,
        (i % 4) / 4,
        0.2,
      );
      still.bar(
        [Math.cos(a) * r, height, Math.sin(a) * r],
        [Math.cos(b) * r, height, Math.sin(b) * r],
        0.04,
        IRON,
      );
    }
    // Lacquered posts and a tiled roof over it all, open at the crown to let the smoke out.
    for (let i = 0; i < 12; i++) {
      const x = Math.cos((i / 12) * TAU) * (r + gallery),
        z = Math.sin((i / 12) * TAU) * (r + gallery);
      still.cyl(0.09, 0.09, 2.6, LACQUER, x, height + 1.2, z, 10, 'gloss');
      lantern(still, x * 1.05, height + 2.45, z * 1.05, 0.5);
    }
    still.ring(r + gallery, 0.12, AZURE, { y: height + 2.35 }, 'gloss', TAU, 48);
    roundRoof(still, r + gallery + 1.6, 3.6, height + 2.55, 2.1, { tile: GREYTILE, sides: 12 });
    still.cyl(3.4, 3.4, 0.9, LACQUER, 0, height + 4.9, 0, 12, 'gloss');
    roundRoof(still, 4.6, 0.2, height + 5.4, 1.7, { tile: GREYTILE, sides: 12 });
    finial(still, height + 7, 1.2);
    for (let i = 0; i < 10; i++)
      still.in({ x: -(r + gallery) - 0.28 - i * 0.44, y: 0 }, () =>
        still.box(0.44, 0.08, 1.5, WOOD, 0, (height - 0.95) * (1 - (i + 0.5) / 10.5), 0),
      );
    for (const s of [-1, 1]) {
      still.bar(
        [-(r + gallery), height - 1, s * 0.76],
        [-(r + gallery) - 4.7, 0, s * 0.76],
        0.09,
        DARKWOOD,
      );
      still.bar(
        [-(r + gallery), height, s * 0.76],
        [-(r + gallery) - 4.7, 1, s * 0.76],
        0.035,
        GOLD,
        'gloss',
      );
    }
    still.marquee(
      'WALL OF DEATH',
      board('WALL OF DEATH', '#3a1410', '#f6cf6a'),
      6.4,
      1.6,
      { y: height + 1.7, z: -(r + gallery) - 0.1, ry: Math.PI },
      0.3,
    );
    for (const color of [0xd4252f, 0x2f62b8]) {
      const bike = this.part(this.group, (kit) => wallBike(kit, color));
      this.bikes.push(bike);
      this.seat(bike, 0, 0.36, 0.36);
    }
    this.hold = 'wheel';
  }
  /** The show's riders are always the same two. */
  override passenger(seat: number) {
    return 40 + seat * 3;
  }
  pose(_time: RideTime, clock: number) {
    let loud = 0;
    this.bikes.forEach((bike, i) => {
      const { angle, height, up } = showRider(clock, i);
      onWall(bike, angle, height, up);
      loud = Math.max(loud, 0.25 + up * 0.75);
    });
    this.thrill = loud * 0.3;
    this.effort = loud;
  }
}
/**
 * Stand something on the inside of the well: `angle` round it, `height` up, and `lean`
 * from upright on the floor (0) to flat out from the wall (1).
 */
export function onWall(object: THREE.Object3D, angle: number, height: number, lean: number) {
  const r = WELL.r - 0.05 - (1 - lean) * 1.1;
  // Round with the angle: ahead is along the wall, its wheels against the staves.
  object.position.set(
    Math.cos(angle) * r,
    Math.max(0.08, height * lean + 0.08),
    Math.sin(angle) * r,
  );
  basisForward.set(-Math.sin(angle), 0, Math.cos(angle));
  basisUp.set(-Math.cos(angle) * lean, 1 - lean * 0.86, -Math.sin(angle) * lean).normalize();
  basisSide.crossVectors(basisForward, basisUp).normalize();
  basisUp.crossVectors(basisSide, basisForward);
  object.quaternion.setFromRotationMatrix(
    matrix.makeBasis(basisSide, basisUp, basisForward.negate()),
  );
}
const basisForward = new THREE.Vector3(),
  basisUp = new THREE.Vector3(),
  basisSide = new THREE.Vector3();

// ----- the dodgems -------------------------------------------------------------------------------------

export const FLOOR = { halfX: 12, halfZ: 7.6, y: 0.32, cars: 9 };
export const DODGEM_COLORS = [
  RED,
  0x2f62b8,
  GOLD,
  LEAF,
  PURPLE,
  PINK,
  0xf07c26,
  TEAL,
  0xe9e4d8,
  0x37c0d8,
] as const;
/** Where the crowd's car `i` is on the floor, and which way it points. */
export function dodgemAt(i: number, clock: number, out: { x: number; z: number; angle: number }) {
  const at = (t: number) => {
    const a = t * (0.42 + (i % 4) * 0.045) + i * 2.4,
      b = t * (0.57 + (i % 3) * 0.05) + i * 1.3;
    return [
      Math.sin(a) * (FLOOR.halfX - 1.7) * (0.62 + 0.36 * Math.sin(t * 0.11 + i)),
      Math.sin(b) * (FLOOR.halfZ - 1.6) * (0.66 + 0.32 * Math.cos(t * 0.13 + i * 2)),
    ] as const;
  };
  const [x, z] = at(clock),
    [x1, z1] = at(clock + 0.12);
  out.x = x;
  out.z = z;
  out.angle = Math.atan2(x - x1, z - z1);
  return out;
}
export function dodgemCar(kit: Kit, paint = 0xffffff) {
  // A fat rubber bumper round a rounded tub, a chrome nose, a seat, and the pole to the grid.
  const oval = (r: number, y: number, tube: number, color: number) =>
    kit.tube(
      Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * TAU;
        return [Math.cos(a) * r * 0.74, y, Math.sin(a) * r * 1.08] as [number, number, number];
      }),
      tube,
      color,
      'matt',
      42,
      true,
      8,
    );
  oval(0.86, 0.24, 0.13, 0x1b1d20);
  kit.add(
    new THREE.SphereGeometry(0.82, 24, 10, 0, TAU, 0, Math.PI / 2),
    paint,
    { y: 0.2, sx: 0.76, sy: 0.5, sz: 1.1 },
    'gloss',
  );
  kit.box(0.92, 0.36, 0.95, paint, 0, 0.44, 0.3, {}, 'gloss');
  kit.box(0.8, 0.08, 0.46, 0x20242a, 0, 0.62, 0.3);
  kit.box(0.86, 0.6, 0.12, 0x20242a, 0, 0.84, 0.62, { rx: 0.18 });
  kit.box(0.94, 0.62, 0.08, paint, 0, 0.84, 0.71, { rx: 0.18 }, 'gloss');
  kit.box(0.16, 0.02, 1.1, 0xfff3d2, 0, 0.625, -0.45, { rx: -0.22 }, 'gloss');
  kit.cyl(0.02, 0.02, 0.4, STEEL, 0, 0.78, -0.16, 8, 'gloss', { rx: -0.7 });
  kit.ring(0.17, 0.02, 0x15171a, { y: 0.92, z: -0.02, rx: 0.85 }, 'gloss', TAU, 20);
  for (const s of [-1, 1]) {
    kit.ball(0.1, 0xfff3c4, s * 0.3, 0.42, -0.72, 'glow');
    kit.ring(
      0.1,
      0.018,
      STEEL,
      { x: s * 0.3, y: 0.42, z: -0.77, rx: Math.PI / 2 },
      'gloss',
      TAU,
      14,
    );
    kit.bulb(s * 0.3, 0.42, -0.8, 0xfff0c0, 0, 0.26);
  }
  kit.cyl(0.014, 0.018, 3, STEEL, 0, 2.1, 0.82, 6, 'gloss');
  kit.tube(
    [
      [0, 3.55, 0.82],
      [0, 3.72, 0.86],
      [0, 3.78, 1],
    ],
    0.012,
    STEEL,
    'gloss',
    8,
    false,
    4,
  );
}
export class Dodgems extends Ride {
  readonly cars: THREE.Object3D[] = [];
  private fleet!: Fleet;
  /** Knocks from the player's car: how far each has been pushed off its line. */
  readonly pushed = Array.from({ length: FLOOR.cars }, () => ({ x: 0, z: 0, spin: 0 }));
  private readonly out = { x: 0, z: 0, angle: 0 };
  constructor() {
    super('dodgems');
    this.hold = 'wheel';
  }
  build(still: Kit, fine: Kit) {
    const { halfX, halfZ, y } = FLOOR;
    const X = halfX + 1.6,
      Z = halfZ + 1.6;
    still.box(X * 2, 0.26, Z * 2, 0x7b8288, 0, 0.13, 0);
    still.box(halfX * 2, 0.05, halfZ * 2, 0x565d66, 0, y - 0.03, 0);
    for (let i = -5; i <= 5; i++) fine.box(0.025, 0.004, halfZ * 2, 0x3c4148, i * 2.18, y, 0);
    for (let i = -3; i <= 3; i++) fine.box(halfX * 2, 0.004, 0.025, 0x3c4148, 0, y, i * 2.1);
    // The kerb the cars bounce off, posts, and the roof with its live grid.
    for (const [x, z, w, d] of [
      [0, -halfZ - 0.15, halfX * 2 + 0.6, 0.3],
      [0, halfZ + 0.15, halfX * 2 + 0.6, 0.3],
      [-halfX - 0.15, 0, 0.3, halfZ * 2],
      [halfX + 0.15, 0, 0.3, halfZ * 2],
    ] as const) {
      still.box(w, 0.34, d, 0x1b1d20, x, y + 0.14, z);
      still.box(w, 0.05, d + 0.04, GOLD, x, y + 0.33, z, {}, 'gloss');
    }
    for (let i = 0; i < 6; i++)
      for (const s of [-1, 1]) {
        const x = -X + 0.2 + (i / 5) * (X * 2 - 0.4);
        still.cyl(0.11, 0.13, 4.4, CREAM, x, 2.2, s * (Z - 0.2), 10);
        for (let k = 0; k < 6; k++)
          still.bulb(x, 0.7 + k * 0.62, s * (Z - 0.05), LAMPS[(i + k) % LAMPS.length], k / 6, 0.2);
      }
    still.box(X * 2 + 0.6, 0.9, 0.14, NAVY, 0, 4.55, -Z - 0.1, {}, 'gloss');
    still.box(X * 2 + 0.6, 0.9, 0.14, NAVY, 0, 4.55, Z + 0.1, {}, 'gloss');
    for (const s of [-1, 1])
      still.box(0.14, 0.9, Z * 2 + 0.3, NAVY, s * (X + 0.25), 4.55, 0, {}, 'gloss');
    still.canopy(X * 2 + 1.2, Z * 2 + 1, 2.1, [NAVY, 0xf7d774], 4.95);
    for (let i = 0; i < 44; i++) {
      const t = i / 43;
      for (const s of [-1, 1])
        still.bulb(
          -X + t * X * 2,
          s * 0.0 + 4.15,
          s * (Z + 0.2),
          i % 2 ? 0xffd27a : 0xff6fa5,
          (i % 4) / 4,
          0.22,
        );
    }
    for (let i = -8; i <= 8; i++)
      fine.bar([i * 1.6, 4.1, -Z + 0.2], [i * 1.6, 4.1, Z - 0.2], 0.012, STEEL, 'gloss', 3);
    for (let i = -5; i <= 5; i++)
      fine.bar([-X + 0.2, 4.1, i * 1.6], [X - 0.2, 4.1, i * 1.6], 0.012, STEEL, 'gloss', 3);
    for (let i = 0; i < 5; i++) {
      still.box(
        3.2,
        0.05,
        0.14,
        [0xff4f79, 0x35b5ff, 0xffcf3f, 0x8d5bff, 0x38d98a][i]!,
        -9 + i * 4.5,
        4.3,
        0,
        {},
        'glow',
      );
      still.bulb(
        -9 + i * 4.5,
        4.2,
        0,
        [0xff4f79, 0x35b5ff, 0xffcf3f, 0x8d5bff, 0x38d98a][i]!,
        0,
        0.9,
      );
    }
    still.marquee(
      'DODGEM PALACE',
      board('DODGEM PALACE', '#24407c'),
      8,
      2,
      { y: 6.35, z: -Z - 0.5, ry: Math.PI },
      0.3,
    );
    this.fleet = new Fleet(this.group, DODGEM_COLORS.slice(0, FLOOR.cars), dodgemCar);
    for (let i = 0; i < FLOOR.cars; i++) {
      const car = new THREE.Object3D();
      this.group.add(car);
      this.cars.push(car);
      this.seat(car, 0, 0.2, 0.28);
    }
  }
  override passenger(seat: number) {
    return 200 + seat * 7;
  }
  pose(_time: RideTime, clock: number, dt: number) {
    this.cars.forEach((car, i) => {
      const push = this.pushed[i]!;
      const fade = Math.exp(-dt * 0.9);
      push.x *= fade;
      push.z *= fade;
      push.spin *= Math.exp(-dt * 1.6);
      dodgemAt(i, clock, this.out);
      car.position.set(
        THREE.MathUtils.clamp(this.out.x + push.x, -FLOOR.halfX + 1, FLOOR.halfX - 1),
        FLOOR.y,
        THREE.MathUtils.clamp(this.out.z + push.z, -FLOOR.halfZ + 1, FLOOR.halfZ - 1),
      );
      car.rotation.y = this.out.angle + push.spin;
      car.updateMatrix();
      this.fleet.set(i, car.matrix);
    });
    this.effort = 0.5;
    this.thrill = 0.15;
  }
}

// ----- the bouncy castle ---------------------------------------------------------------------------------

export const CASTLE = { half: 4.6, floor: 0.95 };
export class BouncyCastle extends Ride {
  private skin = new THREE.Group();
  constructor() {
    super('castle');
    this.hold = 'arms';
  }
  build(_still: Kit) {
    this.group.add(this.skin);
    this.part(this.skin, (kit) => {
      const { half, floor } = CASTLE;
      // Air-filled ribs for a floor.
      for (let i = 0; i < 9; i++)
        kit.in(
          { x: -half + 0.5 + i * ((half * 2 - 1) / 8), y: floor - 0.42, rx: Math.PI / 2 },
          () =>
            kit.add(
              new THREE.CapsuleGeometry(0.56, half * 2 - 1.1, 4, 12),
              i % 2 ? 0x3d9be0 : 0xf7c62c,
              {},
              'gloss',
            ),
        );
      kit.box(half * 2, floor - 0.35, half * 2, 0x2f7fc4, 0, (floor - 0.35) / 2, 0, {}, 'gloss');
      for (const [x, z, ry, n] of [
        [0, -half, 0, 9],
        [-half, 0, Math.PI / 2, 9],
        [half, 0, Math.PI / 2, 9],
      ] as const)
        kit.in({ x, z, ry }, () => {
          for (let i = 0; i < n; i++) {
            const px = -half + 0.5 + i * ((half * 2 - 1) / (n - 1));
            kit.add(
              new THREE.CapsuleGeometry(0.5, 1.5, 4, 12),
              [RED, 0xf7c62c, LEAF][i % 3]!,
              { x: px, y: floor + 0.8 },
              'gloss',
            );
            if (i % 2) kit.box(0.8, 0.5, 0.7, 0xf7c62c, px, floor + 2.15, 0, {}, 'gloss');
          }
        });
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          for (let k = 0; k < 4; k++)
            kit.ball(
              0.86,
              [0xe8455a, 0xf7c62c][k % 2]!,
              a * half,
              0.6 + k * 0.95,
              b * half,
              'gloss',
              0.72,
            );
          kit.lathe(
            [
              [1.05, 0],
              [0.7, 0.7],
              [0.3, 1.4],
              [0.06, 1.9],
            ],
            [0x3d9be0, PURPLE][(a + b) / 2 ? 0 : 1]!,
            { x: a * half, y: 4, z: b * half },
            'gloss',
            16,
          );
          kit.ball(0.14, GOLD, a * half, 5.95, b * half, 'gloss');
          kit.quads(
            [
              [
                [a * half, 6.7, b * half],
                [a * half, 6.3, b * half],
              ],
              [
                [a * half + 0.7, 6.55, b * half],
                [a * half + 0.7, 6.4, b * half],
              ],
            ],
            RED,
            'cloth',
          );
        }
      // An arch over the way in, with a dragon looking out.
      kit.tube(
        [
          [-half, 3.2, half],
          [-2.4, 4.4, half],
          [0, 4.9, half],
          [2.4, 4.4, half],
          [half, 3.2, half],
        ],
        0.5,
        LEAF,
        'gloss',
        30,
        false,
        12,
      );
      kit.ball(0.85, LEAF, 0, 5.1, half + 0.2, 'gloss', 0.8);
      kit.ball(0.5, 0x55b867, 0, 4.85, half + 0.85, 'gloss', 0.7);
      for (const s of [-1, 1]) {
        kit.ball(0.24, 0xffffff, s * 0.38, 5.55, half + 0.55, 'gloss');
        kit.ball(0.12, 0x111111, s * 0.4, 5.58, half + 0.74, 'gloss');
        kit.bead(0.08, 0x2a6b36, s * 0.18, 5, half + 1.3);
      }
      kit.box(3, 0.35, 1.3, 0xf7c62c, 0, 0.3, half + 0.7, { rx: 0.2 }, 'gloss');
      for (let i = 0; i < 14; i++)
        kit.bulb(
          -half + (i / 13) * half * 2,
          3.35 + 1.6 * Math.sin((i / 13) * Math.PI),
          half + 0.5,
          LAMPS[i % LAMPS.length],
          (i % 4) / 4,
          0.2,
        );
    });
  }
  pose(_time: RideTime, clock: number) {
    // It wobbles with everyone on it.
    const s = Math.sin(clock * 5.2) * 0.012;
    this.skin.scale.set(1 - s * 0.4, 1 + s, 1 - s * 0.4);
    this.effort = 0.25;
  }
  override passenger() {
    return null;
  }
}

// ----- the park's swings, see-saw and roundabout -------------------------------------------------------------

export const SWINGS = { count: 4, gap: 1.6, top: 2.9, chain: 2.42 };
export class ParkSwings extends Ride {
  readonly boards: THREE.Object3D[] = [];
  /** The player's own swing (see FairDay): how far it is out, radians, or null when free. */
  mine: { index: number; angle: number } | null = null;
  readonly plank = new THREE.Group();
  readonly wheel = new THREE.Group();
  constructor() {
    super('swings');
    this.hold = 'chains';
    this.kept.add(1);
    this.kept.add(2);
  }
  build(still: Kit) {
    const { count, gap, top } = SWINGS;
    const w = (count * gap) / 2 + 0.35;
    for (const s of [-1, 1]) {
      for (const f of [-1, 1])
        still.bar([s * w, top, 0], [s * (w + 0.25), 0, f * 1.35], 0.055, RED, 'gloss', 10);
      still.bar([s * (w + 0.1), 1.3, -0.72], [s * (w + 0.1), 1.3, 0.72], 0.035, GOLD, 'gloss');
    }
    still.bar([-w, top, 0], [w, top, 0], 0.06, GOLD, 'gloss', 10);
    for (let i = 0; i < count; i++) {
      const board = this.part(this.group, (kit) => {
        for (const s of [-1, 1])
          for (let k = 0; k < 12; k++)
            kit.bead(0.018, STEEL, s * 0.24, -k * 0.2 - 0.1, 0, 'gloss', 6);
        kit.box(0.54, 0.045, 0.24, FLAGS[i]!, 0, -SWINGS.chain, 0, {}, 'gloss');
      });
      board.position.set(-((count - 1) * gap) / 2 + i * gap, top, 0);
      this.boards.push(board);
      this.seat(board, 0, -SWINGS.chain - 0.45, 0);
    }
    // See-saw and roundabout: only children use them.
    still.in({ x: -13.5, z: -20 }, () => still.cyl(0.05, 0.3, 0.62, TEAL, 0, 0.31, 0, 10, 'gloss'));
    this.plank.position.set(-13.5, 0.62, -20);
    this.group.add(this.plank);
    this.part(this.plank, (kit) => {
      kit.box(3.6, 0.07, 0.28, GOLD, 0, 0, 0, {}, 'gloss');
      for (const s of [-1, 1]) {
        kit.box(0.34, 0.05, 0.32, RED, s * 1.55, 0.06, 0, {}, 'gloss');
        kit.tube(
          [
            [s * 1.2, 0, -0.16],
            [s * 1.2, 0.32, -0.14],
            [s * 1.2, 0.32, 0.14],
            [s * 1.2, 0, 0.16],
          ],
          0.02,
          RED,
          'gloss',
          12,
        );
      }
    });
    this.wheel.position.set(4, 0.18, -11);
    this.group.add(this.wheel);
    this.part(this.wheel, (kit) => {
      kit.cyl(1.35, 1.35, 0.09, 0x3d78d8, 0, 0.1, 0, 28, 'gloss');
      kit.cyl(0.07, 0.07, 0.9, GOLD, 0, 0.5, 0, 10, 'gloss');
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        kit.tube(
          [
            [0, 0.9, 0],
            [Math.cos(a) * 0.9, 0.9, Math.sin(a) * 0.9],
            [Math.cos(a) * 1.25, 0.6, Math.sin(a) * 1.25],
            [Math.cos(a) * 1.25, 0.1, Math.sin(a) * 1.25],
          ],
          0.025,
          FLAGS[i]!,
          'gloss',
          16,
        );
      }
    });
    for (const s of [-1, 1]) this.seat(this.plank, s * 1.55, -0.38, 0, (s * Math.PI) / 2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.4;
      this.seat(this.wheel, Math.cos(a) * 0.95, -0.3, Math.sin(a) * 0.95, -a + Math.PI / 2);
    }
  }
  override passenger(seat: number, _round: number) {
    return this.kept.has(seat) ? null : 500 + seat * 11;
  }
  override boarding() {
    return [1, 2];
  }
  pose(_time: RideTime, clock: number) {
    this.boards.forEach((board, i) => {
      board.rotation.x =
        this.mine?.index === i
          ? this.mine.angle
          : this.kept.has(i)
            ? Math.sin(clock * 0.8 + i) * 0.03
            : Math.sin(clock * 2 + i * 1.7) * (0.5 + 0.2 * Math.sin(clock * 0.13 + i));
    });
    // Each end pushes off as it touches down.
    this.plank.rotation.z = 0.32 * Math.sin(clock * 1.9 + 0.5 * Math.sin(clock * 1.9));
    this.wheel.rotation.y = clock * 1.3 + Math.sin(clock * 0.3) * 2;
  }
}

/** The dragon at the front of the train: looks along −z, its jaw at the height of a car. */
export function dragonHead(kit: Kit, pearl = true) {
  const scale = 0x1f7a4a,
    pale = 0x3fa56b,
    belly = 0xe2c26a;
  // The skull, long in the snout, brows over the eyes and nostrils on a rounded nose.
  kit.ball(0.56, scale, 0, 0.8, 0.02, 'gloss', 0.86);
  kit.in({ y: 0.82, z: -0.62, sx: 0.4, sy: 0.24, sz: 0.62 }, () =>
    kit.ball(1, scale, 0, 0, 0, 'gloss'),
  );
  kit.in({ y: 0.86, z: -1.12, sx: 0.31, sy: 0.2, sz: 0.2 }, () =>
    kit.ball(1, pale, 0, 0, 0, 'gloss'),
  );
  kit.in({ y: 0.5, z: -0.55, rx: 0.2, sx: 0.31, sy: 0.1, sz: 0.62 }, () =>
    kit.ball(1, scale, 0, 0, 0, 'gloss'),
  );
  kit.in({ y: 0.6, z: -0.5, rx: 0.12, sx: 0.27, sy: 0.05, sz: 0.55 }, () =>
    kit.ball(1, 0x8c1420, 0, 0, 0, 'gloss'),
  );
  kit.tube(
    [
      [0, 0.58, -0.3],
      [0, 0.6, -0.8],
      [0.06, 0.55, -1.15],
      [0.12, 0.62, -1.35],
    ],
    0.05,
    0xc8323a,
    'gloss',
    14,
    false,
    7,
  );
  // Scales down the brow and neck, each one a shield lapping the next.
  for (let row = 0; row < 9; row++)
    for (let i = -3; i <= 3; i++) {
      const a = i * 0.3 + (row % 2) * 0.15,
        z = -0.42 + row * 0.12;
      const r = z < 0 ? 0.42 + (z + 0.42) * 0.3 : 0.54;
      kit.in({ x: Math.sin(a) * r, y: 0.8 + Math.cos(a) * r * 0.86, z, rz: -a, rx: 0.3 }, () =>
        kit.ball(0.085, (row + i) % 3 ? scale : pale, 0, 0, 0, 'gloss', 0.32),
      );
    }
  for (const s of [-1, 1]) {
    // Eyes: a gold iris, a slit, a heavy brow.
    kit.ball(0.15, 0xf7e9b0, s * 0.33, 1.06, -0.3, 'gloss');
    kit.ball(0.105, 0xe08a1a, s * 0.37, 1.07, -0.36, 'silk');
    kit.in({ x: s * 0.41, y: 1.08, z: -0.44, sx: 0.025, sy: 0.075, sz: 0.03 }, () =>
      kit.ball(1, 0x0c0c0c, 0, 0, 0, 'gloss'),
    );
    kit.tube(
      [
        [s * 0.16, 1.14, -0.5],
        [s * 0.34, 1.26, -0.4],
        [s * 0.54, 1.18, -0.16],
      ],
      0.065,
      GILT,
      'gloss',
      12,
      false,
      7,
    );
    for (let i = 0; i < 4; i++)
      kit.tube(
        [
          [s * (0.26 + i * 0.08), 1.24, -0.4 + i * 0.07],
          [s * (0.36 + i * 0.12), 1.44 - i * 0.03, -0.3 + i * 0.1],
        ],
        0.022,
        0xe0872a,
        'cloth',
        4,
        false,
        4,
      );
    // Nostrils and the whiskers that stream back from them.
    kit.ball(0.085, pale, s * 0.17, 0.98, -1.16, 'gloss');
    kit.ball(0.04, 0x1a0d0a, s * 0.18, 0.99, -1.235, 'matt');
    kit.tube(
      [
        [s * 0.26, 0.86, -1.12],
        [s * 0.72, 1.02, -1.14],
        [s * 1.02, 0.8, -0.62],
        [s * 1.3, 1, 0.1],
        [s * 1.2, 0.86, 0.75],
      ],
      0.026,
      GILT,
      'gloss',
      26,
      false,
      6,
    );
    // Antlers, branching twice.
    kit.tube(
      [
        [s * 0.24, 1.2, 0.08],
        [s * 0.42, 1.62, 0.34],
        [s * 0.4, 1.98, 0.78],
        [s * 0.5, 2.2, 1.16],
      ],
      0.06,
      0xc79a4a,
      'gloss',
      18,
      false,
      8,
    );
    kit.tube(
      [
        [s * 0.4, 1.58, 0.3],
        [s * 0.62, 1.8, 0.24],
        [s * 0.7, 2.04, 0.36],
      ],
      0.04,
      0xc79a4a,
      'gloss',
      10,
      false,
      6,
    );
    kit.tube(
      [
        [s * 0.4, 1.92, 0.7],
        [s * 0.6, 2.08, 0.66],
        [s * 0.7, 2.3, 0.78],
      ],
      0.032,
      0xc79a4a,
      'gloss',
      10,
      false,
      6,
    );
    // Teeth, the front ones long.
    for (let i = 0; i < 8; i++) {
      const z = -1.16 + i * 0.12,
        x = s * (0.17 + Math.min(i, 3) * 0.045);
      const long = i === 1 ? 0.2 : 0.1;
      kit.cyl(0.028, 0.002, long, 0xf6efdc, x, 0.72 - long / 2, z, 6, 'gloss');
      if (i)
        kit.cyl(
          0.002,
          0.024,
          long * 0.8,
          0xf6efdc,
          x * 0.92,
          0.58 + long * 0.35,
          z + 0.04,
          6,
          'gloss',
        );
    }
    // Ears, cheek fins and a mane in locks, swept back.
    kit.quads(
      [
        [
          [s * 0.46, 1.08, 0.02],
          [s * 0.5, 0.92, 0.08],
        ],
        [
          [s * 0.76, 1.24, 0.26],
          [s * 0.74, 0.98, 0.28],
        ],
        [
          [s * 0.86, 1.2, 0.56],
          [s * 0.86, 1.18, 0.57],
        ],
      ],
      pale,
      'cloth',
    );
    for (let i = 0; i < 11; i++) {
      const a = -0.5 + i * 0.27,
        c = [0xd8542a, 0xe0872a, 0xb8261f][i % 3]!;
      const y = 0.72 + Math.sin(a) * 0.46,
        x = s * Math.cos(a) * 0.5;
      kit.tube(
        [
          [x, y, 0.18],
          [x * 1.45, y + 0.12 * Math.sin(a), 0.5],
          [x * 1.4, y + 0.28 * Math.sin(a) + 0.06, 0.9],
          [x * 1.65, y + 0.34 * Math.sin(a), 1.22],
        ],
        0.055,
        c,
        'cloth',
        12,
        false,
        5,
      );
    }
    kit.bulb(s * 0.37, 1.08, -0.42, 0xffd27a, 0, 0.5);
  }
  // Beard, belly plates and the pearl it chases.
  for (let i = -2; i <= 2; i++)
    kit.tube(
      [
        [i * 0.07, 0.42, -0.95 + Math.abs(i) * 0.08],
        [i * 0.1, 0.18, -0.92],
        [i * 0.13, 0.08, -0.62],
      ],
      0.03,
      0xe0872a,
      'cloth',
      8,
      false,
      5,
    );
  for (let i = 0; i < 5; i++)
    kit.in({ y: 0.42 - i * 0.01, z: -0.1 + i * 0.14, sx: 0.36, sy: 0.07, sz: 0.1 }, () =>
      kit.ball(1, belly, 0, 0, 0, 'gloss'),
    );
  if (!pearl) return;
  kit.ball(0.17, 0xfff3d0, 0, 1.0, -1.72, 'glow');
  kit.tube(
    [
      [0, 0.92, -1.3],
      [0, 0.94, -1.6],
    ],
    0.02,
    GILT,
    'gloss',
    4,
  );
  kit.bulb(0, 1, -1.72, 0xffe6b0, 0, 0.7);
}
