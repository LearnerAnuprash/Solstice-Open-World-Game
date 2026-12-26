import * as THREE from 'three';
import { FOODS, RIDES, SHOWS, STALL, stallFront, type RideId } from '../../../shared/fair.js';
import { CASTLE, CHUTE, WELL, chuteAt } from './MoreRides.js';
import {
  FOUNTAIN,
  PHOTO_BOOTH,
  PHOTO_FRAME,
  PRIZE_STALL,
  ROCKET_STALL,
  STAGE,
  type Seat,
} from './Grounds.js';
import { DANCERS, dancer } from './Dance.js';
import { DANCE } from './Grounds.js';
import { PAGODA, SHOP_SPOTS, TEMPLE, bridgeAt } from './OldTown.js';
import { BITE } from './Grip.js';
import { chance, type Hold, type Ride } from './Ride.js';

/** What someone is doing with their body. */
export type Act =
  | 'stand'
  | 'talk'
  | 'walk'
  | 'run'
  | 'eat'
  | 'sit'
  | 'sitEat'
  | 'ride'
  | 'dance'
  | 'cheer'
  | 'jump'
  | 'serve'
  | 'point'
  | 'photo'
  | 'play'
  | 'mat'
  /** Down on the floor, or bent over in a seat, with their arms over their head. */
  | 'duck'
  | 'huddle'
  /** Running with a pole held up in both hands. */
  | 'pole';

/** Someone at the fair just now, in the fair's own frame (from the fountain). */
export interface Doing {
  x: number;
  y: number;
  z: number;
  angle: number;
  act: Act;
  /** Meters a second, for the walk. */
  speed: number;
  /** What is in their hand, and how many bites are gone. */
  carry: string | null;
  bite: number;
  /** Seconds into the bite being taken; −1 between them. */
  chew: number;
  /** On a ride: which seat to sit in. */
  seat: THREE.Object3D | null;
  hold: Hold;
  /** How frightened, or delighted, 0 to 1. */
  thrill: number;
  /** The color of the case they have with them. */
  luggage: number | null;
  away: boolean;
}
export interface Person {
  /** Which of the crowd's looks. */
  readonly look: number;
  /** 1 for a grown-up; children are smaller. */
  readonly size: number;
  /** Sellers wear their stall's apron and cap. */
  readonly staff: boolean;
  /** A stall's number, for whoever serves there. */
  readonly post?: { side: -1 | 1; index: number };
  at(clock: number, out: Doing): void;
}
export const doing = (): Doing => ({
  x: 0,
  y: 0,
  z: 0,
  angle: 0,
  act: 'stand',
  speed: 0,
  carry: null,
  bite: 0,
  chew: -1,
  seat: null,
  hold: 'bar',
  thrill: 0,
  luggage: null,
  away: false,
});
/** A figure at angle a looks along (−sin a, −cos a). */
export const facing = (x: number, z: number, tx: number, tz: number) => Math.atan2(x - tx, z - tz);

type Corner = readonly [number, number];
/** Round the fountain, `r` m from it, from one bearing to another (degrees, 0 east, 90 south). */
const ring = (r: number, from: number, to: number): Corner[] => {
  const steps = Math.ceil(Math.abs(to - from) / 15);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
};
/** The rounds people stroll, each a loop along the paved ways, clear of benches and posts. */
export const STROLLS: readonly (readonly Corner[])[] = [
  // Up one side of the avenue, round the fountain and down the other.
  [[-88, 3.6], [-18, 3.6], ...ring(14, 165, -165), [-18, -3.6], [-88, -3.6]],
  [[-86, 1.9], [-13, 1.5], ...ring(8, 170, -170), [-13, -1.5], [-86, -1.9]],
  // Out to the wheel and back.
  [[18, 4], [52, 4], [54, -3], [20, -3], ...ring(14, -12, -348)],
  // North: past the carousel to the ship and the chairs, and home by the cups.
  [[-9.4, -17], [-9.4, -48.2], [40, -48.2], [40, -4], [18, -4], ...ring(14, -16, -125)],
  [
    [-12.6, -20],
    [-12.6, -43.6],
    [-60, -43.6],
    [-60, -46.2],
    [-9.6, -46.2],
    [-9.6, -20],
  ],
  // South: down to the dodgems, the slide and the well.
  [
    [-10.4, 18],
    [-10.4, 41.8],
    [-74, 41.8],
    [-74, 45],
    [-7.4, 45],
    [-7.4, 18],
  ],
  // Over the great bridge, down the main street to the pagoda, and back on the other side.
  [
    [40, 2.6],
    [92, 2.6],
    [97, 5.7],
    [122, 5.7],
    [186, 6.2],
    [189, 4],
    [186, 1.8],
    [122, 2.5],
    [97, 2.5],
    [90, -1.6],
    [40, -1.6],
  ],
  // The silk street and the lamp street, each a loop.
  [
    [128, -27.6],
    [172, -27.6],
    [172, -32.2],
    [128, -32.2],
  ],
  [
    [128, 38],
    [184, 38],
    [184, 42.4],
    [128, 42.4],
  ],
  // From the pagoda up the temple way, through the middle of its gate, round the burner.
  [
    [181, 0.4],
    [181, -52],
    [179.3, -57],
    [179.3, -67],
    [184, -78],
    [186, -84],
    [184, -91],
    [178, -93],
    [172, -91],
    [170, -84],
    [172, -78],
    [176.7, -67],
    [176.7, -57],
    [175.4, -52],
    [175.4, 0.4],
  ],
  // In at the north gate, past the dragon, to the big wheel's street.
  [
    [15.4, -132],
    [15.4, -54],
    [18.8, -54],
    [18.8, -132],
  ],
];
interface Loop {
  points: { x: number; z: number; from: number; dx: number; dz: number; length: number }[];
  length: number;
}
const loops: Loop[] = STROLLS.map((corners) => {
  let from = 0;
  const points = corners.map(([x, z], i) => {
    const [nx, nz] = corners[(i + 1) % corners.length]!;
    const length = Math.hypot(nx - x, nz - z);
    const point = { x, z, from, dx: (nx - x) / length, dz: (nz - z) / length, length };
    from += length;
    return point;
  });
  return { points, length: from };
});
function along(loop: Loop, s: number, out: { x: number; z: number; dx: number; dz: number }) {
  const at = ((s % loop.length) + loop.length) % loop.length;
  let i = loop.points.length - 1;
  while (i > 0 && loop.points[i]!.from > at) i--;
  const p = loop.points[i]!,
    d = at - p.from;
  out.x = p.x + p.dx * d;
  out.z = p.z + p.dz * d;
  out.dx = p.dx;
  out.dz = p.dz;
}
const here = { x: 0, z: 0, dx: 0, dz: 0 },
  soon = { x: 0, z: 0, dx: 0, dz: 0 },
  spot = new THREE.Vector3();
const FOOD_IDS = FOODS.map((food) => food.id);
/** Seconds between one bite and the next. */
export const CHEW = 5.2;
const eating = (out: Doing, clock: number, id: string, phase: number) => {
  const { bites } = FOODS.find((food) => food.id === id)!;
  // Bite after bite, then empty hands for a while and another from the stall.
  const u = clock / CHEW + phase * 40;
  const chew = (u % 1) * CHEW;
  const gone = Math.floor(u - BITE.at / CHEW) % (bites + 2);
  if (gone >= bites) return;
  out.carry = id;
  out.bite = gone;
  out.chew = chew < BITE.length ? chew : -1;
};

/** Everyone at the fair. Where each one is depends on the clock and nothing else. */
export function gather(rides: ReadonlyMap<RideId, Ride>, seats: readonly Seat[]): Person[] {
  const people: Person[] = [];
  let looks = 0;
  const add = (at: Person['at'], extra: Partial<Pick<Person, 'size' | 'staff' | 'post'>> = {}) =>
    people.push({ look: looks++, size: 1, staff: false, ...extra, at });
  const still = (
    x: number,
    z: number,
    angle: number,
    act: Act,
    extra: Partial<Doing> = {},
    who: Partial<Pick<Person, 'size' | 'staff' | 'post'>> = {},
  ) =>
    add((_clock, out) => {
      Object.assign(out, { x, z, y: 0, angle, act, ...extra });
    }, who);

  // Behind every counter, someone to serve.
  for (const side of [-1, 1] as const)
    for (let i = 0; i < 10; i++)
      still(
        // Behind a counter of sweets, but out of the line of fire at a game.
        STALL.first + i * STALL.step - (side < 0 ? 2.05 : 0.7),
        side * (STALL.row + (side < 0 ? -0.7 : 0.2)),
        side > 0 ? 0 : Math.PI,
        'serve',
        {},
        { staff: true, post: { side, index: i } },
      );
  still(PRIZE_STALL.x, PRIZE_STALL.z - 0.1, Math.PI, 'serve', {}, { staff: true });
  still(ROCKET_STALL.x, ROCKET_STALL.z - 0.1, Math.PI, 'serve', {}, { staff: true });
  still(PHOTO_BOOTH.x + 2.4, PHOTO_BOOTH.z - 2.6, 0.3, 'stand', {}, { staff: true });

  // At the counters: buying, watching the games, eating beside the stall.
  for (let i = 0; i < 10; i++) {
    const food = stallFront(i, 1),
      game = stallFront(i, -1);
    // The middle is left for players.
    if (i % 5 !== 3) still(food.x + 1.5, food.z + 0.15, Math.PI, i % 3 ? 'point' : 'stand');
    add((clock, out) => {
      Object.assign(out, { x: food.x + 2.5, z: food.z - 0.8, angle: 1.2, act: 'eat' });
      eating(out, clock, FOOD_IDS[i]!, i * 0.13);
    });
    if (i % 2)
      add(
        (clock, out) => {
          Object.assign(out, { x: food.x + 1.6, z: food.z - 1.2, angle: -1.7, act: 'eat' });
          eating(out, clock, i % 4 === 1 ? 'candyfloss' : 'tanghulu', i * 0.31);
        },
        { size: 0.66 },
      );
    if (i % 4 !== 2) still(game.x - 1.6, game.z - 0.1, 0, i % 3 ? 'play' : 'point');
    still(game.x + 1.7, game.z + 0.5, 0.2, i % 2 ? 'cheer' : 'talk');
    if (i % 3 === 0) still(game.x + 2.5, game.z + 0.35, 0.35, 'jump', {}, { size: 0.62 });
  }

  // Strolling: alone, in pairs, and with a child by the hand.
  for (let i = 0; i < 118; i++) {
    const loop = loops[i % loops.length]!;
    const pace = 0.95 + chance(i, 4) * 0.45;
    const start = chance(i, 9) * loop.length;
    const snack = i % 3 === 0 ? FOOD_IDS[i % FOOD_IDS.length]! : null;
    const prize = i % 7 === 2 ? 'balloon' : i % 11 === 4 ? 'teddy' : null;
    const party = i % 4 === 1 ? 2 : i % 8 === 2 ? 3 : 1;
    for (let k = 0; k < party; k++) {
      const child = k === 2 || (party === 2 && i % 8 === 5 && k === 1);
      const offset = (k - (party - 1) / 2) * 0.82;
      add(
        (clock, out) => {
          const s = start + clock * pace;
          along(loop, s, here);
          along(loop, s + 1.1, soon);
          // Corners are cut, not turned on the spot.
          const dx = here.dx + soon.dx,
            dz = here.dz + soon.dz,
            n = Math.hypot(dx, dz) || 1;
          out.x = here.x + (-dz / n) * offset;
          out.z = here.z + (dx / n) * offset;
          out.y = bridgeAt(out.x, out.z);
          out.angle = Math.atan2(-dx, -dz);
          out.act = 'walk';
          out.speed = pace;
          if (snack && k === 0 && !['xiaolongbao', 'noodles'].includes(snack))
            eating(out, clock, snack, i * 0.17);
          else if (prize && k === party - 1) out.carry = prize;
          else if (child) out.carry = i % 2 ? 'pinwheel' : 'balloon';
        },
        { size: child ? 0.6 + chance(i, k) * 0.12 : 1 },
      );
    }
  }

  // The shops inside the walls: a keeper behind every counter, customers before most.
  SHOP_SPOTS.forEach((shop, i) => {
    // Shops look along their own +z; people look along −z.
    const out = shop.angle + Math.PI;
    still(shop.x - 0.6 + (i % 3) * 0.5, shop.back, out, 'serve', { y: 0.05 }, { staff: true });
    if (i % 4 !== 1) still(shop.x - 1.1, shop.front, shop.angle, i % 2 ? 'point' : 'stand');
    if (i % 3 === 0) still(shop.x + 0.2, shop.front, shop.angle + 0.35, 'talk');
    if (i % 5 === 2)
      still(shop.x - 0.3, shop.front, shop.angle, 'point', { carry: 'pinwheel' }, { size: 0.62 });
  });
  // The dragon and those who carry it, and the crowd round them.
  for (let i = 0; i < DANCERS; i++)
    add(
      (clock, out) => {
        out.speed = dancer(clock, i, out);
        out.act = 'pole';
      },
      { staff: true },
    );
  for (let i = 0; i < 34; i++) {
    const a = 0.5 + (i / 34) * (Math.PI * 2 - 0.6),
      r = DANCE.r + 0.5 + (i % 2) * 0.95;
    const x = DANCE.x + Math.cos(a) * r,
      z = DANCE.z + Math.sin(a) * r;
    still(
      x,
      z,
      facing(x, z, DANCE.x, DANCE.z),
      (['cheer', 'point', 'stand', 'photo', 'cheer'] as const)[i % 5]!,
      i % 9 === 4 ? { carry: 'balloon' } : {},
      { size: i % 6 === 2 ? 0.66 : 1 },
    );
  }
  // At the temple: standing before the burner, and gazing up at the pagoda.
  for (let i = 0; i < 8; i++) {
    const { x, z } = TEMPLE.burner;
    const a = 0.4 + (i / 8) * Math.PI * 2;
    still(
      x + Math.cos(a) * 3.6,
      z + Math.sin(a) * 3.6,
      facing(x + Math.cos(a), z + Math.sin(a), x, z),
      i % 3 ? 'stand' : 'point',
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = 2.2 + i * 0.42;
    const x = PAGODA.x + Math.cos(a) * 13,
      z = PAGODA.z + Math.sin(a) * 13;
    still(x, z, facing(x, z, PAGODA.x, PAGODA.z), i % 2 ? 'photo' : 'point');
  }

  // At the tables and on the benches.
  seats.forEach((seat, i) => {
    const luck = chance(i, 77);
    if (luck > 0.62) return;
    const child = seat.table && luck < 0.12;
    add(
      (clock, out) => {
        Object.assign(out, {
          x: seat.x,
          z: seat.z,
          angle: seat.angle,
          act: seat.table ? 'sitEat' : 'sit',
        });
        if (seat.table || i % 3 === 0) {
          out.act = 'sitEat';
          eating(out, clock, FOOD_IDS[(i * 3) % FOOD_IDS.length]!, i * 0.21);
        }
      },
      { size: child ? 0.7 : 1 },
    );
  });

  // On the rides: walking off as it stops, walking on before it starts, sitting in between.
  for (const ride of rides.values()) {
    if (ride.id === 'slide' || ride.id === 'castle') continue;
    const timed = ride.info.load !== undefined;
    ride.seats.forEach((anchor, seat) => {
      if (ride.kept.has(seat)) return;
      add(
        (_clock, out) => {
          const { round, loading, at, left } = ride.time;
          const who = ride.passenger(seat, loading && at < 5 ? round - 1 : round);
          if (who === null) {
            out.away = true;
            return;
          }
          out.act = 'ride';
          out.seat = anchor;
          out.hold = ride.hold;
          out.thrill = ride.thrill;
          // The seats fill and empty one after another.
          if (timed && loading) {
            const order = chance(seat, 3);
            if (at < 5) out.away = at > 1 + order * 3.4;
            else out.away = left > 1.5 + order * 5;
          }
        },
        { size: ride.id === 'swings' ? 0.64 : ride.id === 'carousel' && seat % 2 ? 0.7 : 1 },
      );
    });
    // Whoever works the ride, by the booth, and the queue for the next go.
    const { booth, x, z } = ride.info;
    if (ride.id === 'swings') continue;
    const out = facing(x, z, booth.x, booth.z);
    still(
      booth.x + Math.cos(out) * 2.3,
      booth.z - Math.sin(out) * 2.3,
      out,
      'serve',
      {},
      { staff: true },
    );
  }
  for (const [i, ride] of RIDES.entries()) {
    if (ride.id === 'swings' || ride.id === 'castle' || ride.id === 'coaster') continue;
    const a = facing(ride.x, ride.z, ride.booth.x, ride.booth.z);
    const ax = -Math.sin(a),
      az = -Math.cos(a);
    for (let k = 0; k < 3; k++) {
      const d = 1.7 + k * 0.95;
      still(
        ride.booth.x + ax * d - az * 1.9,
        ride.booth.z + az * d + ax * 1.9,
        a + Math.PI + (k % 2 ? 0.5 : -0.2),
        k % 2 ? 'talk' : 'stand',
        k === 1 && i % 2 ? { carry: 'balloon' } : {},
        { size: k === 2 && i % 2 ? 0.66 : 1 },
      );
    }
  }

  // The pagoda slide: up the stairs inside, out at the top, down on a mat.
  const slide = RIDES.find((ride) => ride.id === 'slide')!;
  for (let i = 0; i < 4; i++)
    add(
      (clock, out) => {
        const round = 28,
          t = (clock + i * 7) % round;
        const down = t - 12;
        out.act = 'mat';
        if (down < 0) {
          // Behind the wall on the stairs, except for a moment at the top.
          out.away = t < 10;
          Object.assign(out, {
            x: slide.x,
            y: CHUTE.height + 0.6,
            z: slide.z - 1.5,
            angle: 0,
            act: 'cheer',
          });
          return;
        }
        if (down < CHUTE.seconds) {
          const u = down / CHUTE.seconds;
          const heading = chuteAt(u * u * 0.35 + u * 0.65, spot);
          Object.assign(out, {
            x: slide.x + spot.x,
            y: spot.y - 0.25,
            z: slide.z + spot.z,
            angle: heading,
            thrill: 0.6,
          });
          return;
        }
        out.away = true;
      },
      { size: i % 2 ? 0.64 : 0.95 },
    );
  // Looking down into the well.
  const well = RIDES.find((ride) => ride.id === 'wall')!;
  for (let i = 0; i < 12; i++) {
    const a = Math.PI + 0.45 + (i / 12) * (Math.PI * 2 - 0.9);
    const r = WELL.r + 0.85;
    const x = well.x + Math.cos(a) * r,
      z = well.z + Math.sin(a) * r;
    still(
      x,
      z,
      facing(x, z, well.x, well.z),
      i % 3 ? 'cheer' : 'point',
      { y: WELL.height - 0.95 },
      { size: i % 5 === 2 ? 0.75 : 1 },
    );
  }

  // Children: bouncing, chasing each other over the grass, digging in the sand.
  const castle = RIDES.find((ride) => ride.id === 'castle')!;
  for (let i = 0; i < 7; i++)
    add(
      (clock, out) => {
        const t = clock * (2.1 + (i % 3) * 0.24) + i * 1.9;
        const hop = Math.abs(Math.sin(t));
        const a = i * 2.4 + clock * 0.12,
          r = 1 + (i % 3) * 1.15;
        Object.assign(out, {
          x: castle.x + Math.cos(a) * r,
          y: CASTLE.floor - 0.15 + hop * (0.55 + (i % 4) * 0.16),
          z: castle.z + Math.sin(a) * r - 0.3,
          angle: a * 2 + Math.floor(t / Math.PI) * 0.6,
          act: 'jump',
          thrill: hop,
        });
      },
      { size: 0.56 + (i % 3) * 0.06 },
    );
  for (let i = 0; i < 6; i++)
    add(
      (clock, out) => {
        // Tag: all on one winding track, never quite catching each other.
        const track = (t: number) => {
          spot.set(-66 + Math.sin(t * 0.36) * 4.6, 0, -50.5 + Math.sin(t * 0.53 + 0.8) * 2.4);
        };
        const t = clock - i * 0.95 - 0.3 * Math.sin(clock * 0.5 + i);
        track(t + 0.1);
        const nx = spot.x,
          nz = spot.z;
        track(t);
        Object.assign(out, {
          x: spot.x,
          z: spot.z,
          angle: Math.atan2(spot.x - nx, spot.z - nz),
          act: 'run',
          speed: Math.hypot(nx - spot.x, nz - spot.z) * 10,
          thrill: 0.5,
        });
      },
      { size: 0.58 + (i % 3) * 0.05 },
    );
  for (let i = 0; i < 3; i++)
    still(-88 + i * 2, -42.8 + (i % 2) * 1.5, i * 2.1, 'mat', { y: 0.05 }, { size: 0.52 });
  // Their parents.
  still(-70.6, -27, 0.4, 'talk');
  still(-71.8, -27.5, -1.2, 'talk');
  still(-73.8, -56, 0.6, 'photo');

  // The band's crowd: dancing in front, clapping behind, and the band itself.
  const { floor } = STAGE;
  for (let i = 0; i < 20; i++) {
    const row = Math.floor(i / 5),
      x = floor.x - 5 + (i % 5) * 2.4 + (row % 2) * 0.9,
      z = floor.z - 3.6 + row * 2;
    add(
      (clock, out) => {
        Object.assign(out, {
          x: x + Math.sin(clock * 0.9 + i) * 0.3,
          z: z + Math.cos(clock * 0.7 + i * 2) * 0.25,
          angle: facing(x, z, STAGE.x, STAGE.z) + Math.sin(clock * 0.8 + i) * 0.5,
          act: i % 4 === 3 ? 'cheer' : 'dance',
          thrill: 0.5,
        });
      },
      { size: i % 7 === 3 ? 0.66 : 1 },
    );
  }
  for (let i = 0; i < 3; i++)
    still(STAGE.x - 3 + i * 3, STAGE.z + 1.4 - (i % 2) * 0.8, Math.PI, 'dance', {
      y: STAGE.height,
    });

  // In front of the pictures, and having one taken by the fountain.
  for (let i = 0; i < 4; i++)
    still(
      PHOTO_FRAME.x - 7 + i * 4.4,
      PHOTO_FRAME.z - 3.4 + (i % 2) * 0.5,
      Math.PI,
      i % 2 ? 'point' : 'talk',
    );
  const pose = FOUNTAIN + 1.6;
  still(1.2, pose + 0.8, Math.PI, 'cheer', { carry: 'balloon' });
  still(0.2, pose + 0.8, Math.PI, 'cheer');
  still(0.7, pose + 4.6, 0, 'photo');
  return people;
}
/** Whether the hour is one of the big show's, for faces turned to the sky. */
export const showHour = (hour: number) => (SHOWS as readonly number[]).includes(Math.floor(hour));
