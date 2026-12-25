import * as THREE from 'three';
import { AZURE, GREENTILE, JADE, LACQUER, finial, roundRoof } from './Palace.js';
import type { RideTime } from '../../../shared/fair.js';
import { Kit, board } from './Kit.js';
import { Fleet, Ride, chance, ease, swell, wound } from './Ride.js';
import {
  CREAM,
  DARKWOOD,
  FLAGS,
  GOLD,
  IRON,
  LAMPS,
  PINK,
  RED,
  STEEL,
  TEAL,
  WOOD,
} from './Grounds.js';

const TAU = Math.PI * 2;
const spot = new THREE.Vector3();

/** Steps up to a platform, climbing toward −z from z = `from`. */
export function steps(kit: Kit, x: number, z: number, ry: number, w: number, h: number, n: number) {
  kit.in({ x, z, ry }, () => {
    for (let i = 0; i < n; i++) {
      const y = (h * (i + 1)) / n;
      kit.box(w, y, 0.32, 0x8b939a, 0, y / 2, -0.16 - i * 0.3);
      kit.box(w, 0.03, 0.33, GOLD, 0, y, -0.16 - i * 0.3, {}, 'gloss');
    }
  });
}

// ----- the wheel -----------------------------------------------------------------------------

const CABINS = 16,
  WHEEL = { r: 17, hub: 20.6, wide: 1.75 };
/** Sixteen open gondolas on a double rim, its axle pointing down the avenue. */
export class MoonWheel extends Ride {
  override readonly view = { back: 5.2, up: 1.9 };
  override readonly sight = 900;
  private rotor = new THREE.Group();
  private readonly cabins: THREE.Object3D[] = [];
  private fleet!: Fleet;
  constructor() {
    super('wheel');
    this.hold = 'lap';
  }
  build(still: Kit) {
    const { r, hub, wide } = WHEEL;
    // Legs splayed fore and aft, braced, on concrete feet.
    for (const s of [-1, 1]) {
      const x = s * (wide + 1.15);
      for (const f of [-1, 1]) {
        still.bar([x, hub, 0], [x + s * 2.6, 0, f * 9.2], 0.3, 0xf4f1ea, 'gloss', 10);
        still.box(1.5, 0.5, 1.5, 0x9da3a6, x + s * 2.6, 0.25, f * 9.2);
        for (let i = 1; i < 14; i++) {
          const t = i / 14;
          still.bulb(
            x + s * (2.6 * t + 0.34),
            hub * (1 - t),
            f * 9.2 * t,
            LAMPS[i % LAMPS.length],
            (i % 4) / 4,
            0.24,
          );
        }
      }
      for (const t of [0.3, 0.55, 0.8])
        still.bar(
          [x + s * 2.6 * t, hub * (1 - t), -9.2 * t],
          [x + s * 2.6 * t, hub * (1 - t), 9.2 * t],
          0.1,
          STEEL,
          'gloss',
          8,
        );
    }
    still.cyl(0.5, 0.5, wide * 2 + 3.4, 0x2f62b8, 0, hub, 0, 20, 'gloss', { rz: Math.PI / 2 });
    // Where one gets on: a deck under the lowest gondola.
    const deck = hub - r - 2.45;
    still.box(5.4, deck, 5.2, 0x8b939a, -4.05, deck / 2, 0);
    still.box(5.4, 0.05, 5.2, 0xb8bec2, -4.05, deck, 0);
    steps(still, -7.95, 0, -Math.PI / 2, 4.4, deck, 4);
    for (const z of [-2.55, 2.55]) {
      still.bar([-6.7, deck + 1, z], [-1.5, deck + 1, z], 0.035, GOLD, 'gloss');
      for (let i = 0; i < 5; i++)
        still.bar([-6.7 + i * 1.3, deck, z], [-6.7 + i * 1.3, deck + 1, z], 0.03, GOLD, 'gloss');
    }
    this.rotor.position.y = hub;
    this.group.add(this.rotor);
    const rotor = this.part(this.rotor, (kit) => {
      for (const s of [-1, 1]) {
        const x = s * wide;
        for (const [radius, tube] of [
          [r, 0.13],
          [r - 1.3, 0.08],
          [r * 0.52, 0.07],
        ] as const)
          kit.ring(radius, tube, 0xf4f1ea, { x, rz: Math.PI / 2 }, 'gloss', TAU, 96);
        kit.cyl(1.5, 1.5, 0.3, 0x2f62b8, x, 0, 0, 24, 'gloss', { rz: Math.PI / 2 });
        for (let i = 0; i < CABINS; i++) {
          const a = (i / CABINS) * TAU,
            b = ((i + 0.5) / CABINS) * TAU;
          const y = Math.cos(a),
            z = Math.sin(a);
          kit.bar([x, y * 1.4, z * 1.4], [x, y * r, z * r], 0.055, 0xf4f1ea, 'gloss');
          kit.bar(
            [x, y * r, z * r],
            [x, Math.cos(b) * (r - 1.3), Math.sin(b) * (r - 1.3)],
            0.035,
            STEEL,
            'gloss',
            4,
          );
          kit.bar(
            [x, Math.cos(b) * (r - 1.3), Math.sin(b) * (r - 1.3)],
            [x, Math.cos(a + TAU / CABINS) * r, Math.sin(a + TAU / CABINS) * r],
            0.035,
            STEEL,
            'gloss',
            4,
          );
          // A star of light along every spoke and round the rim.
          for (let k = 1; k < 26; k++)
            kit.bulb(
              x + s * 0.12,
              (y * r * k) / 26,
              (z * r * k) / 26,
              i % 2 ? 0xff5f9e : 0x59c8ff,
              1 - k / 26,
              0.24,
            );
          for (let k = 0; k < 10; k++) {
            const c = a + (k / 10) * (TAU / CABINS);
            kit.bulb(
              x + s * 0.16,
              Math.cos(c) * r,
              Math.sin(c) * r,
              k % 2 ? 0xffd27a : 0xffffff,
              (k % 5) / 5,
              0.26,
            );
          }
        }
        // A painted sun on the hub.
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU;
          kit.in({ x: x + s * 0.17, rx: a }, () =>
            kit.box(0.04, 0.9, 0.24, i % 2 ? GOLD : RED, 0, 0.85, 0, {}, 'gloss'),
          );
        }
        kit.ball(0.5, GOLD, x + s * 0.12, 0, 0, 'gloss');
      }
      for (let i = 0; i < CABINS; i++) {
        const a = (i / CABINS) * TAU;
        kit.bar(
          [-wide, Math.cos(a) * r, Math.sin(a) * r],
          [wide, Math.cos(a) * r, Math.sin(a) * r],
          0.06,
          STEEL,
          'gloss',
          8,
        );
      }
    });
    rotor.name = 'Wheel rotor';
    this.fleet = new Fleet(
      this.group,
      Array.from({ length: CABINS }, (_, i) => FLAGS[i % FLAGS.length]!),
      (kit) => {
        const y = -2.4;
        // A tub with rounded ends, an umbrella over it.
        kit.box(2.5, 0.07, 1.95, 0x777f86, 0, y, 0);
        for (const s of [-1, 1]) {
          kit.box(2.5, 0.72, 0.05, 0xffffff, 0, y + 0.4, s * 0.97, {}, 'gloss');
          kit.box(2.54, 0.06, 0.1, 0xfff3d2, 0, y + 0.78, s * 0.97, {}, 'gloss');
          for (let k = 0; k < 5; k++)
            kit.box(0.24, 0.42, 0.02, 0xfff3d2, -1 + k * 0.5, y + 0.4, s * 1.0, {
              rz: Math.PI / 4,
              sx: 1,
            });
          kit.box(0.05, 0.72, 1.95, 0xffffff, s * 1.25, y + 0.4, 0, {}, 'gloss');
          kit.box(0.1, 0.06, 1.95, 0xfff3d2, s * 1.25, y + 0.78, 0, {}, 'gloss');
          kit.box(2.3, 0.1, 0.45, 0xd9b98a, 0, y + 0.42, s * 0.7);
          kit.box(2.3, 0.36, 0.06, 0xd9b98a, 0, y + 0.68, s * 0.9);
          for (const e of [-1, 1])
            kit.bar([e * 1.18, y, s * 0.92], [e * 0.95, -0.18, 0], 0.035, 0xf4f1ea, 'gloss');
        }
        kit.lathe(
          [
            [1.62, -0.42],
            [1.2, -0.2],
            [0.5, 0.05],
            [0.05, 0.16],
          ],
          (x, _y, z) =>
            Math.floor((Math.atan2(z, x) / Math.PI) * 6 + 6) % 2 ? 0xffffff : 0xfff3d2,
          { sz: 0.78 },
          'cloth',
          24,
        );
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU,
            b = ((i + 1) / 12) * TAU;
          kit.scallop(
            [Math.cos(a) * 1.62, -0.42, Math.sin(a) * 1.26],
            [Math.cos(b) * 1.62, -0.42, Math.sin(b) * 1.26],
            0.16,
            i % 2 ? 0xffffff : 0xfff3d2,
          );
        }
        kit.ball(0.1, GOLD, 0, 0.2, 0, 'gloss');
        kit.bulb(0, -0.5, 0, 0xffe0a8, 0, 0.5);
      },
    );
    for (let i = 0; i < CABINS; i++) {
      const cabin = new THREE.Object3D();
      this.group.add(cabin);
      this.cabins.push(cabin);
      for (const s of [-1, 1])
        for (const x of [-0.5, 0.5]) this.seat(cabin, x, -2.38, s * 0.62, s > 0 ? 0 : Math.PI);
    }
  }
  /** How far it has turned, in gondolas: each run is once round and one further. */
  private turned({ round, loading, at }: RideTime) {
    const run = this.info.run!;
    const part = loading ? 0 : wound(at, run, 5, 5) / wound(run, run, 5, 5);
    return ((round % CABINS) + part) * (CABINS + 1);
  }
  /** The gondola at the bottom while people get on. */
  private lowest(round: number) {
    return (((CABINS / 2 - (round % CABINS) * (CABINS + 1)) % CABINS) + CABINS) % CABINS;
  }
  override boarding(round: number) {
    const low = this.lowest(round);
    return [2, 3, 0, 1].map((k) => low * 4 + k);
  }
  /** Only the gondola at the bottom changes hands; the rest have been sat in since theirs was. */
  override passenger(seat: number, round: number) {
    const cabin = Math.floor(seat / 4),
      k = seat % 4;
    // Two seats in each are left for players.
    if (k > 1) return null;
    let since = 0;
    while (
      since < CABINS &&
      this.lowest(round - since < 0 ? round - since + CABINS * 9 : round - since) !== cabin
    )
      since++;
    const luck = chance(round - since + 99, seat, 5);
    return luck < 0.8 ? Math.floor(luck * 1e6) : null;
  }
  pose(time: RideTime, clock: number) {
    const a = (this.turned(time) / CABINS) * TAU;
    this.rotor.rotation.x = a;
    const moving = time.loading ? 0 : swell(time.at, this.info.run!, 5, 5);
    this.effort = moving * 0.4;
    this.cabins.forEach((cabin, i) => {
      const b = (i / CABINS) * TAU + a;
      cabin.position.set(0, WHEEL.hub + Math.cos(b) * WHEEL.r, Math.sin(b) * WHEEL.r);
      cabin.rotation.x = Math.sin(clock * 1.1 + i * 1.7) * 0.03 * (0.3 + moving);
      cabin.updateMatrix();
      this.fleet.set(i, cabin.matrix);
    });
  }
}

// ----- the ship ------------------------------------------------------------------------------

/** Columbus: a carved galleon hung from a gantry, swung until it nearly stands on end. */
export class Columbus extends Ride {
  override readonly view = { back: 8, up: 2 };
  private hull = new THREE.Group();
  private static readonly PIVOT = 10.4;
  constructor() {
    super('ship');
    for (const seat of [0, 1, 35, 36, 17]) this.kept.add(seat);
  }
  build(still: Kit) {
    const top = Columbus.PIVOT;
    for (const s of [-1, 1]) {
      const z = s * 3.5;
      for (const f of [-1, 1]) {
        still.bar([0, top, z], [f * 6, 0, z + s * 0.8], 0.24, RED, 'gloss', 10);
        for (let i = 1; i < 14; i++)
          still.bulb(
            (f * 6 * i) / 14,
            top * (1 - i / 14),
            z + s * (0.8 * (i / 14) + 0.27),
            LAMPS[i % LAMPS.length],
            (i % 4) / 4,
            0.2,
          );
        still.box(1.1, 0.4, 1.1, 0x9da3a6, f * 6, 0.2, z + s * 0.8);
      }
      still.bar([-3, top * 0.5, z + s * 0.4], [3, top * 0.5, z + s * 0.4], 0.13, GOLD, 'gloss', 8);
      still.ball(0.42, GOLD, 0, top, z + s * 0.12, 'gloss');
      // The decks either side, with a rail.
      const zd = s * 4.4;
      still.box(9, 0.9, 1.5, 0x6d4a30, 0, 0.45, zd);
      still.box(9, 0.05, 1.5, WOOD, 0, 0.92, zd);
      for (let i = 0; i <= 6; i++)
        if (s < 0 || Math.abs(i - 3) > 0.5)
          still.bar(
            [-4.5 + i * 1.5, 0.9, zd + s * 0.7],
            [-4.5 + i * 1.5, 1.85, zd + s * 0.7],
            0.03,
            GOLD,
            'gloss',
          );
    }
    steps(still, 0, 6.35, 0, 2.6, 0.9, 4);
    still.cyl(0.26, 0.26, 7.6, IRON, 0, top, 0, 14, 'gloss', { rx: Math.PI / 2 });
    still.marquee(
      'COLUMBUS',
      board('COLUMBUS', '#7a2f16'),
      6.4,
      1.6,
      { y: top + 1.3, z: 3.6 },
      0.3,
    );
    this.hull.position.y = top;
    this.group.add(this.hull);
    this.part(this.hull, (kit) => {
      // Sections along the keel: half width, height of the rail, and how high the keel is.
      const L = 6.6;
      const at = (t: number) => {
        const e = Math.abs(t);
        return {
          x: t * L,
          wide: 1.75 * Math.sqrt(Math.max(0.02, 1 - e ** 3.2)),
          keel: -8.75 + 2.6 * e ** 2.6,
          rail: -7.1 + 2.1 * e ** 2.2,
        };
      };
      const N = 26;
      const profile: [number, number][] = [
        [0, 0],
        [0.42, 0.04],
        [0.78, 0.2],
        [0.97, 0.5],
        [1.02, 0.8],
        [0.97, 1],
      ];
      for (const s of [-1, 1])
        for (let k = 0; k + 1 < profile.length; k++)
          for (let b = 0; b < 3; b++) {
            // Planks: three to each part of the section, in turns of two browns, a gold line on top.
            const rows: [number, number, number][][] = [];
            const lerp = (q: number) => [
              profile[k]![0] + (profile[k + 1]![0] - profile[k]![0]) * q,
              profile[k]![1] + (profile[k + 1]![1] - profile[k]![1]) * q,
            ];
            for (let i = 0; i <= N; i++) {
              const p = at((i / N) * 2 - 1);
              rows.push(
                [b / 3, (b + 1) / 3].map((q) => {
                  const [w, h] = lerp(q) as [number, number];
                  return [p.x, p.keel + (p.rail - p.keel) * h, s * p.wide * w];
                }),
              );
            }
            const row = k * 3 + b;
            kit.quads(
              rows,
              row === 14 ? GOLD : row === 10 || row === 11 ? RED : row % 2 ? 0x7a4524 : 0x8c5530,
              'cloth',
            );
          }
      // Deck, rails and shields.
      const deck: [number, number, number][][] = [];
      for (let i = 0; i <= N; i++) {
        const p = at((i / N) * 2 - 1);
        const y = p.keel + (p.rail - p.keel) * 0.42;
        deck.push([
          [p.x, y, -p.wide * 0.9],
          [p.x, y, p.wide * 0.9],
        ]);
      }
      kit.quads(deck, WOOD, 'cloth');
      for (let i = 1; i < N; i++) {
        const p = at((i / N) * 2 - 1),
          q = at(((i + 1) / N) * 2 - 1);
        for (const s of [-1, 1]) {
          kit.bar(
            [p.x, p.rail, s * p.wide * 0.97],
            [q.x, q.rail, s * q.wide * 0.97],
            0.06,
            GOLD,
            'gloss',
          );
          if (i % 3 === 0) {
            kit.in(
              { x: p.x, y: p.rail - 0.42, z: s * p.wide * 1.03, rx: (s * Math.PI) / 2 },
              () => {
                kit.cyl(0.3, 0.3, 0.05, FLAGS[(i / 3) % 7]!, 0, 0, 0, 18, 'gloss');
                kit.ring(0.3, 0.03, GOLD, { y: 0.03 }, 'gloss', TAU, 18);
                kit.ball(0.09, GOLD, 0, 0.04, 0, 'gloss');
              },
            );
            kit.bulb(p.x, p.rail + 0.1, s * p.wide, LAMPS[i % LAMPS.length], (i % 4) / 4, 0.17);
          }
        }
      }
      // A carved dragon at each end.
      for (const s of [-1, 1])
        kit.in({ x: s * 6.5, y: -5.2, ry: s > 0 ? 0 : Math.PI }, () => {
          kit.tube(
            [
              [-0.3, -0.9, 0],
              [0.35, -0.1, 0],
              [0.45, 0.8, 0],
              [0.2, 1.5, 0],
              [0.55, 2, 0],
            ],
            0.3,
            TEAL,
            'gloss',
            24,
            false,
            10,
          );
          kit.ball(0.4, TEAL, 0.62, 2.1, 0, 'gloss', 0.85);
          kit.box(0.62, 0.2, 0.42, TEAL, 1.02, 2.12, 0, { rz: -0.1 }, 'gloss');
          kit.box(0.55, 0.1, 0.36, RED, 0.96, 1.88, 0, { rz: -0.35 }, 'gloss');
          for (const e of [-1, 1]) {
            kit.ball(0.1, 0xfff2b0, 0.82, 2.32, e * 0.24, 'glow');
            kit.bead(0.045, 0x111111, 0.9, 2.34, e * 0.28, 'gloss');
            kit.tube(
              [
                [0.45, 2.35, e * 0.2],
                [0.15, 2.7, e * 0.34],
                [-0.25, 2.8, e * 0.36],
              ],
              0.06,
              GOLD,
              'gloss',
            );
            for (let i = 0; i < 4; i++)
              kit.cyl(0.001, 0.03, 0.1, CREAM, 0.85 + i * 0.13, 1.98, e * 0.17, 5, 'gloss', {
                rx: Math.PI,
              });
          }
          for (let i = 0; i < 9; i++) {
            const t = i / 8;
            kit.box(
              0.26 - t * 0.08,
              0.26,
              0.05,
              GOLD,
              -0.05 + 0.2 * Math.sin(t * 3) - 0.18,
              -0.6 + t * 2.7,
              0,
              { rz: 0.8 },
              'gloss',
            );
          }
        });
      // Arms up to the axle, the mast between them and a furled sail.
      for (const s of [-1, 1])
        for (const f of [-1, 1])
          kit.bar([f * 2.6, -7, s * 1.7], [0, 0, s * 2.4], 0.13, 0xf4f1ea, 'gloss', 8);
      kit.cyl(0.09, 0.14, 5.6, WOOD, 0, -5, 0, 10);
      kit.tube(
        [
          [-1.9, -3, 0],
          [-0.9, -2.85, 0],
          [0, -2.95, 0],
          [0.9, -2.85, 0],
          [1.9, -3, 0],
        ],
        0.2,
        CREAM,
        'matt',
        24,
        false,
        8,
      );
      kit.quads(
        [
          [
            [0.02, -2, 0],
            [0.02, -2.7, 0],
          ],
          [
            [1.2, -2.2, 0.15],
            [1.2, -2.6, 0.15],
          ],
          [
            [1.9, -2.35, 0],
            [1.9, -2.42, 0],
          ],
        ],
        RED,
        'cloth',
      );
      // Benches facing the middle, stepped up toward the ends, a lap bar to each.
      for (let row = 0; row < 8; row++) {
        const t = ((row + 0.5) / 8) * 2 - 1,
          p = at(t * 0.8);
        const s = Math.sign(t),
          y = p.keel + (p.rail - p.keel) * 0.42 + Math.abs(t) * 0.2,
          w = Math.min(1.45, p.wide * 0.86);
        kit.box(0.42, 0.09, w * 2, RED, p.x, y + 0.44, 0, {}, 'gloss');
        kit.box(0.08, 0.5, w * 2, RED, p.x + s * 0.24, y + 0.72, 0, { rz: -s * 0.12 }, 'gloss');
        kit.box(0.4, 0.4, w * 1.9, DARKWOOD, p.x, y + 0.2, 0);
        kit.bar([p.x - s * 0.34, y + 0.78, -w], [p.x - s * 0.34, y + 0.78, w], 0.03, GOLD, 'gloss');
        for (let c = 0; c < 5; c++)
          this.seat(this.hull, p.x - s * 0.02, y, -w + ((c + 0.5) / 5) * w * 2, (s * Math.PI) / 2);
      }
    });
  }
  pose({ loading, at }: RideTime) {
    const run = this.info.run!;
    const beat = 5.8,
      high = loading ? 0 : swell(at, run, 17, 14) * 1.16;
    // It starts and stops hanging straight, a whole number of swings in between.
    const w = (TAU / beat) * (Math.round(run / beat) / (run / beat));
    const swing = loading ? 0 : high * Math.sin(at * w);
    this.hull.rotation.z = swing;
    const rate = loading ? 0 : Math.abs(high * Math.cos(at * w));
    this.thrill = Math.min(1, high * 0.55 + rate * 0.45) * +(high > 0.45);
    this.effort = Math.min(1, high);
  }
}

// ----- the flying chairs -----------------------------------------------------------------------

const CHAIRS = 24;
export class LanternChairs extends Ride {
  override readonly view = { back: 6, up: 1.4 };
  private crown = new THREE.Group();
  private readonly chairs: THREE.Object3D[] = [];
  private fleet!: Fleet;
  constructor() {
    super('swing');
    this.hold = 'chains';
    for (const seat of [0, 6, 12, 18]) this.kept.add(seat);
  }
  build(still: Kit) {
    still.cyl(4.6, 4.9, 0.4, 0x8b939a, 0, 0.2, 0, 40);
    still.cyl(4.55, 4.55, 0.04, 0xc7ccce, 0, 0.42, 0, 40);
    still.lathe(
      [
        [1.7, 0.4],
        [1.7, 1.1],
        [1.2, 1.5],
        [0.75, 2],
        [0.6, 6],
      ],
      (x, _y, z) => (Math.floor((Math.atan2(z, x) / Math.PI) * 8 + 8) % 2 ? LACQUER : 0xb8372c),
      {},
      'gloss',
      32,
    );
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * TAU;
      still.bulb(
        Math.cos(a) * 1.75,
        1.15,
        Math.sin(a) * 1.75,
        LAMPS[i % LAMPS.length],
        (i % 4) / 4,
        0.16,
      );
      if (i % 5)
        still.bar(
          [Math.cos(a) * 11.4, 0, Math.sin(a) * 11.4],
          [Math.cos(a) * 11.4, 1.05, Math.sin(a) * 11.4],
          0.03,
          GOLD,
          'gloss',
        );
    }
    this.group.add(this.crown);
    this.part(this.crown, (kit) => {
      kit.cyl(0.5, 0.5, 4, 0xf4f1ea, 0, -2, 0, 16, 'gloss');
      // The crown: a wide brim of painted panels under a striped roof.
      kit.lathe(
        [
          [0.6, -1.2],
          [2.6, -0.5],
          [5.6, 0],
          [6.1, 0.05],
        ],
        (x, _y, z) => (Math.floor((Math.atan2(z, x) / Math.PI) * 12 + 12) % 2 ? 0xf3dfae : LACQUER),
        {},
        'gloss',
        48,
      );
      kit.lathe(
        [
          [6.1, 0.05],
          [6.25, 0.95],
          [6.05, 1],
        ],
        (x, _y, z) => (Math.floor((Math.atan2(z, x) / Math.PI) * 12 + 12) % 2 ? AZURE : JADE),
        {},
        'gloss',
        48,
      );
      roundRoof(kit, 7.1, 0.25, 1.05, 2.5, { tile: GREENTILE, sides: 12 });
      finial(kit, 3.45, 1.1);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        // Mirrors in gold frames.
        kit.in({ ry: a }, () => {
          if (i % 2) {
            kit.cyl(0.32, 0.32, 0.05, 0xdfeaf0, 0, 0.5, 6.22, 16, 'gloss', { rx: Math.PI / 2 });
            kit.ring(0.33, 0.05, GOLD, { y: 0.5, z: 6.24, rx: Math.PI / 2 }, 'gloss', TAU, 16);
          }
          for (let k = 0; k < 7; k++)
            kit.bulb(
              0,
              -1.05 + k * 0.17,
              1.6 + k * 0.64,
              LAMPS[(i + k) % LAMPS.length],
              k / 7,
              0.18,
            );
          for (let k = 0; k < 3; k++) kit.bulb((k - 1) * 0.54, 1.02, 6.2, 0xffd27a, k / 3, 0.18);
        });
      }
    });
    this.fleet = new Fleet(
      this.group,
      Array.from({ length: CHAIRS }, (_, i) => FLAGS[i % 7]!),
      (kit) => {
        // Hung from the origin: four chains, a molded seat and a bar across.
        for (const s of [-1, 1]) {
          kit.bar([s * 0.02, 0, 0], [s * 0.27, -4.2, 0.18], 0.012, STEEL, 'gloss', 4);
          kit.bar([s * 0.02, 0, 0], [s * 0.27, -4.2, -0.2], 0.012, STEEL, 'gloss', 4);
          kit.bar([s * 0.27, -4.2, 0.2], [s * 0.27, -4.78, 0.18], 0.02, STEEL, 'gloss', 5);
          kit.bar([s * 0.27, -4.2, -0.22], [s * 0.27, -4.75, -0.22], 0.02, STEEL, 'gloss', 5);
          kit.bar([s * 0.27, -4.2, -0.22], [s * 0.27, -4.2, 0.2], 0.022, GOLD, 'gloss', 5);
        }
        kit.box(0.52, 0.05, 0.46, 0xffffff, 0, -4.8, 0, {}, 'gloss');
        kit.box(0.52, 0.5, 0.05, 0xffffff, 0, -4.55, 0.22, { rx: 0.12 }, 'gloss');
        kit.bar([-0.27, -4.42, -0.24], [0.27, -4.42, -0.24], 0.02, GOLD, 'gloss', 6);
      },
    );
    for (let i = 0; i < CHAIRS; i++) {
      const chair = new THREE.Object3D();
      this.group.add(chair);
      this.chairs.push(chair);
      this.seat(chair, 0, -5.22, 0);
    }
  }
  pose({ loading, at }: RideTime) {
    const run = this.info.run!;
    const go = loading ? 0 : swell(at, run, 11, 9);
    // Whole turns, so that everyone gets off where they got on.
    const turns = 7,
      a = loading ? 0 : (wound(at, run, 11, 9) / wound(run, run, 11, 9)) * turns * TAU;
    const height = 6.05 + 3.4 * go,
      lean = 0.16 * go;
    this.crown.position.y = height;
    this.crown.rotation.set(Math.sin(a * 0.5) * lean, a, Math.cos(a * 0.5) * lean, 'XZY');
    this.crown.updateMatrix();
    const out = 1.02 * go;
    this.chairs.forEach((chair, i) => {
      const b = (i / CHAIRS) * TAU,
        r = i % 2 ? 5.7 : 4.3;
      spot.set(Math.cos(b) * r, -0.12, Math.sin(b) * r).applyMatrix4(this.crown.matrix);
      chair.position.copy(spot);
      // Flung out from the middle, facing the way it goes round (clockwise from above).
      const now = Math.atan2(spot.z, spot.x);
      const wobble = Math.sin(at * 2 + i * 2.1) * 0.05 * go;
      chair.rotation.set(0, -now, out + wobble, 'YZX');
      chair.updateMatrix();
      this.fleet.set(i, chair.matrix);
    });
    this.thrill = go * 0.45;
    this.effort = go * 0.7;
  }
}

// ----- the drop tower -----------------------------------------------------------------------------

const DROP = { top: 33, low: 0.55 };
/** Height of the car over the run: up, a wait, down, a bounce, and down again. */
function dropHeight(at: number) {
  const { top, low } = DROP;
  const rise = 13,
    wait = 17.2,
    brake = 6.5;
  if (at < rise) return low + (top - low) * ease(0, rise, at);
  if (at < wait) return top;
  const fall = at - wait;
  const free = top - 4.9 * 1.15 * fall * fall;
  if (free > brake) return free;
  // Caught by the brakes: a deep bounce that dies out.
  const t0 = Math.sqrt((top - brake) / (4.9 * 1.15)),
    v = 2 * 4.9 * 1.15 * t0;
  const t = fall - t0;
  if (t < 4)
    return (
      brake +
      1.2 -
      Math.exp(-t * 1.1) * ((v / 4.4) * Math.sin(t * 2.2) * 0.62 + 1.2 * Math.cos(t * 2.2))
    );
  const from = brake + 1.2;
  if (t < 7) return from + 10 * ease(4, 7, t);
  const second = t - 7.6;
  if (second < 0) return from + 10;
  const down = from + 10 - 4.9 * second * second;
  const settle = t0 + 7.6 + 1.25;
  if (second < 1.25) return Math.max(3, down);
  const y0 = from + 10 - 4.9 * 1.25 * 1.25;
  return low + (y0 - low) * (1 - ease(settle, settle + 3, fall));
}
export class ThunderDrop extends Ride {
  override readonly view = { back: 5, up: 1.2 };
  override readonly sight = 700;
  private car = new THREE.Group();
  constructor() {
    super('tower');
    for (const seat of [0, 4, 8, 12]) this.kept.add(seat);
  }
  build(still: Kit) {
    const top = 36.5;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const)
      still.bar([a * 0.75, 0, b * 0.75], [a * 0.75, top, b * 0.75], 0.11, 0xf4f1ea, 'gloss', 8);
    const n = 24;
    for (let i = 0; i < n; i++) {
      const y0 = (i / n) * top,
        y1 = ((i + 1) / n) * top;
      const c = i % 2 ? RED : 0xf4f1ea;
      const p = [
        [-0.75, -0.75],
        [0.75, -0.75],
        [0.75, 0.75],
        [-0.75, 0.75],
      ] as const;
      for (let k = 0; k < 4; k++) {
        const [ax, az] = p[k]!,
          [bx, bz] = p[(k + 1) % 4]!;
        still.bar([ax, i % 2 ? y0 : y1, az], [bx, i % 2 ? y1 : y0, bz], 0.045, c, 'gloss', 5);
        still.bar([ax, y1, az], [bx, y1, bz], 0.04, c, 'gloss', 5);
        still.bulb(ax * 1.18, y0 + 0.4, az * 1.18, i % 2 ? 0xff4f6e : 0x7fd4ff, (i % 6) / 6, 0.26);
        still.bulb(ax * 1.18, y0 + 1.15, az * 1.18, 0xffffff, ((i + 0.5) % 6) / 6, 0.22);
      }
    }
    still.box(2.6, 0.5, 2.6, RED, 0, top + 0.2, 0, {}, 'gloss');
    // A bolt of lightning on top.
    for (const [x, y, rz] of [
      [0.3, 3.3, -0.5],
      [0, 2.2, 1.25],
      [-0.2, 1.3, -0.5],
    ] as const)
      still.box(0.5, 1.6, 0.22, 0xffd21c, x, top + y, 0, { rz }, 'glow');
    still.cyl(4.3, 4.6, 0.5, 0x8b939a, 0, 0.25, 0, 32);
    still.cyl(4.25, 4.25, 0.04, 0xd8b13c, 0, 0.52, 0, 32);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      if (Math.abs(a - Math.PI / 2) > 0.3)
        still.bar(
          [Math.cos(a) * 4.5, 0.4, Math.sin(a) * 4.5],
          [Math.cos(a) * 4.5, 1.5, Math.sin(a) * 4.5],
          0.03,
          GOLD,
          'gloss',
        );
    }
    steps(still, 0, 5.75, 0, 2.4, 0.5, 3);
    still.marquee(
      'THUNDER DROP',
      board('THUNDER DROP', '#3b2f6b'),
      4.4,
      1.1,
      { y: 5.4, z: 1.5 },
      0.3,
    );
    this.group.add(this.car);
    this.part(this.car, (kit) => {
      kit.ring(1.35, 0.16, 0x3b2f6b, { y: 0.3 }, 'gloss', TAU, 32);
      kit.ring(1.35, 0.16, 0x3b2f6b, { y: 1.9 }, 'gloss', TAU, 32);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        const c = [RED, GOLD, TEAL, PINK][i % 4]!;
        kit.in({ ry: a }, () => {
          kit.box(0.5, 1.75, 0.1, c, 0, 1.15, -1.55, {}, 'gloss');
          kit.box(0.5, 0.12, 0.5, c, 0, 0.42, -1.85, {}, 'gloss');
          kit.ball(0.16, c, 0, 1.95, -1.55, 'gloss');
          // The harness down over the shoulders.
          for (const s of [-1, 1])
            kit.tube(
              [
                [s * 0.17, 1.55, -1.62],
                [s * 0.18, 1.42, -1.9],
                [s * 0.18, 1, -2.08],
                [s * 0.12, 0.74, -2.1],
              ],
              0.05,
              IRON,
              'gloss',
              12,
            );
          kit.bar([-0.14, 0.78, -2.12], [0.14, 0.78, -2.12], 0.035, 0xffd21c, 'gloss');
          kit.bulb(0, 2.15, -1.6, LAMPS[i % LAMPS.length], (i % 4) / 4, 0.2);
        });
      }
    });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      this.seat(this.car, -Math.sin(a) * 1.8, -0.02, -Math.cos(a) * 1.8, a);
    }
  }
  pose({ loading, at }: RideTime) {
    const y = loading ? DROP.low : dropHeight(at);
    const next = loading ? y : dropHeight(at + 0.05);
    this.car.position.y = y;
    // A slow turn on the way up, for the view; back round on the way down.
    const spin = loading ? 0 : ease(1, 13, at) * TAU;
    this.car.rotation.y = spin;
    const fall = (y - next) / 0.05;
    this.thrill = Math.min(1, Math.max(0, fall / 12));
    this.effort = !loading && at < 13 ? 0.8 : 0;
  }
}

// ----- the teacups --------------------------------------------------------------------------------

const CUPS = 6;
/** Blue on white: a scroll of lotus round the middle, lines above and below it. */
const glaze =
  (middle: number, half: number, petals: number) => (x: number, y: number, z: number) => {
    const a = Math.atan2(z, x),
      v = (y - middle) / half;
    const blue = 0x1f3f8f,
      pale = 0x5f82c4,
      white = 0xf2f3f0;
    if (Math.abs(v) > 0.86 && Math.abs(v) < 1.05) return blue;
    if (Math.abs(v) > 1) return white;
    const flower = Math.cos(a * petals),
      vine = Math.sin(a * petals * 1.0) * 0.42;
    if (flower > 0.62 && Math.abs(v) < 0.5) return flower > 0.86 ? pale : blue;
    return Math.abs(v - vine) < 0.17 ? blue : white;
  };
export class PorcelainCups extends Ride {
  override readonly view = { back: 5, up: 1.7 };
  /** Extra turns someone in each cup has wound it by (the player does this). */
  readonly wind = new Array<number>(CUPS).fill(0);
  private plate = new THREE.Group();
  private readonly cups: THREE.Object3D[] = [];
  private fleet!: Fleet;
  constructor() {
    super('cups');
    this.hold = 'wheel';
    for (const seat of [0, 4, 8]) this.kept.add(seat);
  }
  build(still: Kit) {
    still.cyl(7.3, 7.5, 0.3, 0x9b8f80, 0, 0.15, 0, 48);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU;
      if (Math.abs(a - Math.PI / 2) < 0.25) continue;
      still.bar(
        [Math.cos(a) * 7.3, 0.2, Math.sin(a) * 7.3],
        [Math.cos(a) * 7.3, 1.2, Math.sin(a) * 7.3],
        0.035,
        CREAM,
        'gloss',
      );
      still.bulb(
        Math.cos(a) * 7.3,
        1.3,
        Math.sin(a) * 7.3,
        LAMPS[i % LAMPS.length],
        (i % 4) / 4,
        0.18,
      );
    }
    still.ring(
      7.3,
      0.04,
      RED,
      { y: 1.2, ry: Math.PI / 2 - 0.27 - Math.PI * 0 },
      'gloss',
      TAU - 0.54,
      60,
    );
    this.group.add(this.plate);
    this.part(this.plate, (kit) => {
      kit.cyl(6.9, 6.9, 0.16, 0x7c2a1f, 0, 0.36, 0, 48, 'gloss');
      for (let i = 0; i < 12; i++)
        kit.in({ ry: (i / 12) * TAU }, () => {
          kit.box(0.5, 0.02, 2.6, CREAM, 0, 0.45, 5.3);
          kit.cyl(0.34, 0.34, 0.02, GOLD, 0, 0.455, 3.5, 16);
        });
      // The great teapot in the middle.
      kit.lathe(
        [
          [0.9, 0.44],
          [1.35, 0.8],
          [1.6, 1.5],
          [1.4, 2.2],
          [0.85, 2.65],
          [0.8, 2.72],
        ],
        glaze(1.5, 0.62, 9),
        {},
        'china',
        72,
      );
      kit.lathe(
        [
          [0.9, 2.7],
          [0.7, 2.95],
          [0.25, 3.1],
          [0.1, 3.15],
        ],
        glaze(2.86, 0.12, 14),
        {},
        'china',
        56,
      );
      kit.ball(0.17, GOLD, 0, 3.27, 0, 'gloss');
      kit.tube(
        [
          [1.4, 1.2, 0],
          [2, 1.5, 0],
          [2.15, 2.1, 0],
          [2.5, 2.5, 0],
        ],
        0.17,
        0xf2f3f0,
        'china',
        18,
        false,
        10,
      );
      kit.tube(
        [
          [-1.4, 2.1, 0],
          [-2.1, 2.2, 0],
          [-2.15, 1.4, 0],
          [-1.5, 1.05, 0],
        ],
        0.1,
        0x1f3f8f,
        'china',
        18,
        false,
        8,
      );
      kit.bulb(0, 3.55, 0, 0xffe0a8, 0, 0.6);
    });
    this.fleet = new Fleet(
      this.group,
      [0xffffff, 0xeaf4ec, 0xffffff, 0xf6ece6, 0xffffff, 0xeaf0f8],
      (kit) => {
        // Saucer, cup, handle, benches round the inside and the wheel in the middle.
        kit.lathe(
          [
            [0.4, 0],
            [1.75, 0.08],
            [1.85, 0.15],
            [1.7, 0.13],
          ],
          (x, _y, z) => {
            const q = Math.hypot(x, z);
            return q > 1.62 || (q > 1.05 && q < 1.12) ? 0x1f3f8f : 0xf2f3f0;
          },
          {},
          'china',
          48,
        );
        kit.lathe(
          [
            [0.75, 0.1],
            [1.15, 0.28],
            [1.4, 0.7],
            [1.5, 1.12],
            [1.42, 1.14],
            [1.3, 0.7],
            [1.05, 0.3],
            [0.05, 0.26],
          ],
          glaze(0.7, 0.34, 7),
          {},
          'china',
          70,
        );
        kit.tube(
          [
            [1.4, 0.95, 0],
            [1.95, 0.95, 0],
            [1.95, 0.4, 0],
            [1.25, 0.38, 0],
          ],
          0.08,
          0x1f3f8f,
          'china',
          18,
          false,
          8,
        );
        kit.lathe(
          [
            [0.72, 0.28],
            [0.72, 0.7],
            [1.3, 0.72],
          ],
          WOOD,
          {},
          'gloss',
          28,
        );
        kit.cyl(0.06, 0.09, 0.62, STEEL, 0, 0.6, 0, 10, 'gloss');
        kit.cyl(0.36, 0.36, 0.05, GOLD, 0, 0.94, 0, 22, 'gloss');
      },
    );
    for (let i = 0; i < CUPS; i++) {
      const cup = new THREE.Object3D();
      this.group.add(cup);
      this.cups.push(cup);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU;
        this.seat(cup, Math.sin(a) * 0.95, 0.27, Math.cos(a) * 0.95, a);
      }
    }
  }
  pose({ loading, at, round }: RideTime) {
    const run = this.info.run!;
    const go = loading ? 0 : swell(at, run, 6, 6);
    const share = loading ? 0 : wound(at, run, 6, 6) / wound(run, run, 6, 6);
    const a = -share * TAU * 5;
    this.plate.rotation.y = a;
    this.cups.forEach((cup, i) => {
      const b = (i / CUPS) * TAU - a;
      cup.position.set(Math.cos(b) * 4.5, 0.46, Math.sin(b) * 4.5);
      const turns = 6 + Math.round(chance(i, round, 3) * 7);
      if (loading) this.wind[i] = 0;
      cup.rotation.y = share * TAU * turns * (i % 2 ? 1 : -1) + this.wind[i]!;
      cup.updateMatrix();
      this.fleet.set(i, cup.matrix);
    });
    this.thrill = go * 0.35;
    this.effort = go * 0.5;
  }
}
