import * as THREE from 'three';
import { AIRPORT } from '../../../shared/airport.js';
import { UNIFORMS, type OutfitStyle } from '../../../shared/outfits.js';
import { facing, type Act, type Doing, type Person } from '../fair/People.js';
import type { Gathering } from '../fair/FairCrowd.js';

/**
 * Who is in the terminal. Travellers go round and round by the clock, one every `HEADWAY`
 * seconds: in from the kerb, along the line, to a desk with their case, through security,
 * a seat by the gates, the carousel, and out again. As each does exactly what the one before
 * did, the line moves up a place at a time and nobody stands in anyone else. The rest work
 * there, wait or see somebody off. Places are measured from the middle of the hall's floor.
 */
const { minX, maxX, minZ, maxZ } = AIRPORT.terminal;
const CX = (minX + maxX) / 2,
  CZ = (minZ + maxZ) / 2,
  FLOOR = AIRPORT.elevation + 0.12;
const NAVY: OutfitStyle = { ...UNIFORMS.teller, tint: 0x5f7fb4, hat: 'cap', hatColor: 0x1f3f66 };
const CASES = [0x2f5f8a, 0x8c2f3a, 0x2c3136, 0x3f7a62, 0xc9a23a, 0x6d4a7c, 0xb9bec2] as const;
export const HEADWAY = 18;
const WALK = 1.3,
  /** Places in the line, how far apart, and how long a shuffle to the next takes. */
  PLACES = 9,
  APART = 1.5,
  SHUFFLE = 1.7,
  /** Desks open on each island, and travellers on each of the two rounds. */
  DESKS = [0, 1, 3, 4] as const,
  ROUND = 32;

type Corner = readonly [x: number, z: number];
interface Step {
  from: number;
  to: number;
  a: Corner;
  b: Corner;
  /** Set while standing; walking otherwise. */
  act?: Act;
  angle: number;
  y: number;
  luggage: boolean;
}
/** A round, written down step by step. */
class Round {
  readonly steps: Step[] = [];
  time = 0;
  luggage = true;
  constructor(private at: Corner) {}
  private push(seconds: number, b: Corner, angle: number, act?: Act, y = 0) {
    this.steps.push({
      from: this.time,
      to: (this.time += seconds),
      a: this.at,
      b,
      angle,
      y,
      luggage: this.luggage,
      ...(act && { act }),
    });
    this.at = b;
  }
  walk(...way: Corner[]) {
    for (const b of way) {
      const far = Math.hypot(b[0] - this.at[0], b[1] - this.at[1]);
      if (far > 0.01) this.push(far / WALK, b, facing(...this.at, ...b));
    }
    return this;
  }
  /** One place up the line. */
  shuffle(b: Corner) {
    this.push(SHUFFLE, b, facing(...this.at, ...b));
  }
  stay(seconds: number, act: Act, angle: number, y = 0) {
    if (seconds > 0) this.push(seconds, this.at, angle, act, y);
    return this;
  }
  read(time: number, out: Doing, color: number) {
    const step = this.steps.find((s) => time < s.to) ?? this.steps.at(-1)!;
    const share = THREE.MathUtils.clamp((time - step.from) / (step.to - step.from), 0, 1);
    out.x = step.a[0] + (step.b[0] - step.a[0]) * share - CX;
    out.z = step.a[1] + (step.b[1] - step.a[1]) * share - CZ;
    out.y = step.y;
    out.angle = step.angle;
    out.act = step.act ?? 'walk';
    out.speed = step.act
      ? 0
      : Math.hypot(step.b[0] - step.a[0], step.b[1] - step.a[1]) / (step.to - step.from);
    out.luggage = step.luggage ? color : null;
  }
}

const DOORS = [-20, 30, 80];
/** The rows of seats by the gates, as the hall has them. */
const ROWS: number[] = [];
for (let z = minZ + 8; z < maxZ - 14; z += 6)
  if (!DOORS.some((d) => Math.abs(d - z) < 5)) ROWS.push(z);
/** Where the feet of whoever sits in a seat are, and which way they look. */
const seat = (row: number, side: -1 | 1, k: number) => ({
  x: minX + 7 + side * 0.5,
  z: ROWS[row % ROWS.length]! + side * (1.63 - k * 0.652),
  angle: (-side * Math.PI) / 2,
});

/** The whole of one traveller's round at one island of desks; everyone on it takes as long. */
function round(island: 0 | 1, k: number): Round {
  const z = [-3, 55][island]!,
    lane = [maxX - 7.02, maxX - 5.67, maxX - 4.32],
    // Island A's go through security at its north end, B's by the middle.
    gate = [DOORS[0]!, DOORS[1]!][island]!;
  const own = new Round([maxX + 4, 30]);
  // In by the middle door, and to the end of the line.
  own.walk([maxX + 4, 30.6], [maxX - 1.9, 30.6]);
  const tail = z + 8.9;
  own.walk([maxX - 1.9, tail], [lane[2]!, tail], [lane[2]!, z - 7], [lane[1]!, z - 7]);
  own.walk([lane[1]!, z + 7.1], [lane[0]!, z + 7.1]);
  const front = z - 7.6;
  own.walk([lane[0]!, front + (PLACES - 1) * APART]);
  for (let place = PLACES - 1; place >= 0; place--) {
    const acts: Act[] = ['stand', 'talk', 'stand', 'stand', 'talk'];
    const spent = place === PLACES - 1 ? 0 : SHUFFLE;
    own.stay(HEADWAY - spent, acts[(k * 3 + place) % acts.length]!, 0);
    if (place) own.shuffle([lane[0]!, front + (place - 1) * APART]);
  }
  // To whichever desk came free; the case stays there.
  const called = own.time;
  const desk = z - 8 + DESKS[k % DESKS.length]! * 4 + 0.3;
  own.walk([lane[0]!, z - 8.9], [maxX - 8.35, z - 8.9], [maxX - 8.35, desk], [maxX - 9, desk]);
  own.stay(called + HEADWAY * DESKS.length - 5 - own.time, 'talk', Math.PI / 2);
  own.luggage = false;
  own.walk([maxX - 8.35, desk], [maxX - 8.35, z - 14.6], [CX + 5, z - 14.6]);
  own.walk([CX + 5, gate], [CX - 5.5, gate], [minX + 9.5, gate]);
  // A seat of their own, away from the way through.
  const rows = island ? [5, 6, 7, 8] : [0, 1, 2, 3];
  const rest = seat(rows[k % 4]!, 1, 1 + (Math.floor(k / 4) % 4));
  own.walk([minX + 9.5, rest.z], [rest.x + 0.35, rest.z]);
  const sat = own.steps.length;
  own.stay(1, 'sit', rest.angle);
  // Their case comes round on the belt.
  const claim: Corner = [minX + 9.6 + ((k % 3) + island * 3) * 0.95, maxZ - 15.4];
  own.walk([minX + 9.5, rest.z], [minX + 9.5, maxZ - 17.4], [claim[0], maxZ - 17.4], claim);
  own.stay(32, 'stand', Math.PI);
  own.luggage = true;
  own.walk([claim[0], maxZ - 17.4], [CX - 5.5, maxZ - 17.4], [CX - 5.5, 80], [maxX - 4, 80]);
  own.walk([maxX + 4, 80], [maxX + 4, 30]);
  // However far their desk and seat were, the round takes everyone the same time.
  const spare = ROUND * HEADWAY - own.time;
  if (spare < 0) throw new Error(`A traveller's round is ${-spare} s too long`);
  own.steps[sat]!.to += spare;
  for (const step of own.steps.slice(sat + 1)) {
    step.from += spare;
    step.to += spare;
  }
  return own;
}

export function travellers(): Person[] {
  const people: Person[] = [];
  let looks = 0;
  const add = (at: Person['at'], who: Partial<Pick<Person, 'size' | 'staff'>> = {}) =>
    people.push({ look: looks++, size: 1, staff: false, ...who, at });
  const still = (
    x: number,
    z: number,
    angle: number,
    act: Act,
    { luggage = null, y = 0 }: { luggage?: number | null; y?: number } = {},
    who: Partial<Pick<Person, 'size' | 'staff'>> = {},
  ) =>
    add((_clock, out) => {
      Object.assign(out, { x: x - CX, z: z - CZ, y, angle, act, luggage });
    }, who);

  for (const island of [0, 1] as const)
    for (let k = 0; k < ROUND; k++) {
      const own = round(island, k),
        color = CASES[(k * 5 + island * 3) % CASES.length]!,
        whole = ROUND * HEADWAY;
      add((clock, out) => own.read((((clock - k * HEADWAY) % whole) + whole) % whole, out, color));
    }
  const staff = { staff: true };
  const east = -Math.PI / 2,
    west = Math.PI / 2;
  // On their stools behind the open desks, at the gates, and by the arches.
  for (const z of [-3, 55])
    for (const k of DESKS)
      still(maxX - 10.85, z - 8 + k * 4 + 0.4, east, 'sit', { y: 0.17 }, staff);
  for (const z of DOORS) {
    still(minX + 0.95, z + 4.4, east, 'serve', {}, staff);
    still(CX - 1.6, z + 1.35, z % 60 ? east : 0, 'stand', {}, staff);
    still(CX + 1.9, z - 1.5, west, 'stand', {}, staff);
  }
  // The café, its tables, and the two shops' tills.
  still(maxX - 4.1, maxZ - 9, west, 'serve', {}, staff);
  for (const [dz, side] of [
    [-13.5, 1],
    [-13.5, -1],
    [-9.5, 1],
    [-5.5, 1],
    [-5.5, -1],
  ] as const)
    still(maxX - 9.2, maxZ + dz + side * 0.72, side > 0 ? 0 : Math.PI, 'talk');
  // Under the board, looking for their flight.
  for (const [x, z, act] of [
    [CX + 9, 26.5, 'stand'],
    [CX + 9.6, 27.6, 'point'],
    [CX + 8.4, 34, 'photo'],
  ] as const)
    still(x, z, facing(x, z, CX + 4, z), act, { luggage: CASES[looks % CASES.length]! });
  // Waiting by the gates: alone, in pairs, and families with children on the seats between.
  const waiting: [row: number, side: -1 | 1, k: number, size?: number][] = [
    [0, -1, 1],
    [0, -1, 2],
    [2, -1, 0],
    [3, -1, 2],
    [3, -1, 3, 0.62],
    [3, -1, 4],
    [5, -1, 4],
    [6, -1, 1],
    [6, -1, 2, 0.58],
    [7, -1, 5],
    [8, -1, 2],
    [8, -1, 3],
    [10, 1, 1],
    [10, -1, 3],
    [11, 1, 4],
  ];
  for (const [row, side, k, size] of waiting) {
    const s = seat(row, side, k);
    // The young ones' feet do not reach the floor.
    still(s.x, s.z, s.angle, 'sit', { y: size ? 0.45 * (1 - size) : 0 }, size ? { size } : {});
  }
  // At the windows, watching the aircraft.
  still(minX + 1.1, 9, west, 'point');
  still(minX + 1.1, 9.9, west, 'stand', {}, { size: 0.6 });
  still(minX + 1.2, 50, west, 'photo');
  // At the kerb: goodbyes, and those waiting to be fetched.
  for (const [z, act] of [
    [-12, 'talk'],
    [14, 'talk'],
    [68, 'talk'],
  ] as const) {
    still(maxX + 6.4, z, 0, act, { luggage: CASES[looks % CASES.length]! });
    still(maxX + 6.4, z - 1.15, Math.PI, act);
  }
  still(maxX + 7.4, 88, east, 'photo', { luggage: CASES[1] });
  still(maxX + 7.2, 47, east, 'stand', { luggage: CASES[4] });
  return people;
}

/** The terminal as a place with a crowd. They take cover when there is shooting. */
export const terminalCrowd = (): Gathering => ({
  people: travellers(),
  origin: new THREE.Vector3(CX, FLOOR - 0.05, CZ),
  staff: NAVY,
  nervous: true,
  reach: 90,
  away: ({ x, z }) =>
    Math.hypot(Math.max(0, minX - x, x - maxX - 10), Math.max(0, minZ - z, z - maxZ)),
});
