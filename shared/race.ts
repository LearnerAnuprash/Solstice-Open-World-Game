/**
 * The Sundust Run: the crew race on the southern loop. The country road from Solstice
 * Heights through Sundust Village and back to town, which splits three ways past the
 * village: the coast road (long and easy), the smugglers' cave (shorter, narrower) and the
 * broken bridge (shortest and hardest). The server judges the race with this and the game
 * builds and draws the course from it. Free of imports, like protocol.ts.
 */
export interface RacePoint {
  x: number;
  z: number;
}
/** The southern loop as the country road runs it, city to city. */
export const SOUTH_LOOP: readonly (readonly [number, number])[] = [
  [560, 280],
  [720, 280],
  [930, 500],
  [1210, 720],
  [1700, 1000],
  [2060, 1200],
  [2100, 1600],
  [1780, 1860],
  [1200, 1700],
  [680, 1250],
  [280, 900],
  [280, 560],
];

/** Points every `step` meters or so along a centripetal Catmull-Rom curve (as roads run). */
export function curve(points: readonly (readonly number[])[], step = 5): RacePoint[] {
  const n = points.length;
  const at = (i: number): [number, number] => {
    if (i < 0) return [2 * points[0]![0]! - points[1]![0]!, 2 * points[0]![1]! - points[1]![1]!];
    if (i >= n)
      return [
        2 * points[n - 1]![0]! - points[n - 2]![0]!,
        2 * points[n - 1]![1]! - points[n - 2]![1]!,
      ];
    return [points[i]![0]!, points[i]![1]!];
  };
  const dense: RacePoint[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const gap = (a: number, b: number) =>
      Math.max(1e-4, Math.hypot(p[a]![0] - p[b]![0], p[a]![1] - p[b]![1]) ** 0.5);
    const d0 = gap(0, 1),
      d1 = gap(1, 2),
      d2 = gap(2, 3);
    const spline = (k: 0 | 1, t: number) => {
      const [x0, x1, x2, x3] = [p[0]![k], p[1]![k], p[2]![k], p[3]![k]];
      const t1 = ((x1 - x0) / d0 - (x2 - x0) / (d0 + d1) + (x2 - x1) / d1) * d1;
      const t2 = ((x2 - x1) / d1 - (x3 - x1) / (d1 + d2) + (x3 - x2) / d2) * d1;
      return (
        x1 +
        t1 * t +
        (-3 * x1 + 3 * x2 - 2 * t1 - t2) * t * t +
        (2 * x1 - 2 * x2 + t1 + t2) * t ** 3
      );
    };
    const pieces = Math.max(8, Math.ceil(d1 * d1));
    for (let k = 0; k < pieces; k++)
      dense.push({ x: spline(0, k / pieces), z: spline(1, k / pieces) });
  }
  const [lx, lz] = at(n - 1);
  dense.push({ x: lx, z: lz });
  return respace(dense, step);
}
/** The same line with its points `step` meters apart. */
function respace(line: readonly RacePoint[], step: number): RacePoint[] {
  const s = distances(line);
  const total = s[s.length - 1]!;
  const count = Math.max(1, Math.round(total / step));
  return Array.from({ length: count + 1 }, (_, i) => along(line, s, (total * i) / count));
}
/** How far along a line each of its points is. */
export function distances(line: readonly RacePoint[]): number[] {
  let s = 0;
  return line.map((p, i) => {
    if (i) s += Math.hypot(p.x - line[i - 1]!.x, p.z - line[i - 1]!.z);
    return s;
  });
}
/** The point `at` meters along a line, given its `distances`. */
export function along(line: readonly RacePoint[], s: readonly number[], at: number): RacePoint {
  let lo = 0,
    hi = line.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid]! <= at) lo = mid;
    else hi = mid;
  }
  const a = line[lo]!,
    b = line[hi]!;
  const t = Math.max(0, Math.min(1, (at - s[lo]!) / (s[hi]! - s[lo]! || 1)));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}
/** Which way a line runs `at` meters along it, as a unit vector. */
export function heading(line: readonly RacePoint[], s: readonly number[], at: number): RacePoint {
  const a = along(line, s, at - 4),
    b = along(line, s, at + 4);
  const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
}

const LOOP = curve(SOUTH_LOOP);
const LOOP_S = distances(LOOP);
/** Where the race starts and ends, in meters along the loop. */
const START = 135,
  FINISH = 4690;

export type RouteId = 'coast' | 'cave' | 'bridge';
export interface Track {
  id: Exclude<RouteId, 'coast'>;
  /** Where it leaves the loop and comes back to it (meters along the loop). */
  leaves: number;
  joins: number;
  /** x, z and the height the road is graded to there. */
  points: readonly (readonly [number, number, number])[];
}
/** The two roads made for the race, cut across the hills inside the loop. */
export const TRACKS: readonly Track[] = [
  {
    id: 'cave',
    leaves: 1690,
    joins: 3300,
    points: [
      [2014, 1170, 20],
      [2002, 1220, 24],
      [1945, 1262, 28],
      [1872, 1288, 31],
      [1846, 1365, 33],
      [1885, 1440, 31],
      [1862, 1510, 29],
      [1785, 1532, 29],
      [1712, 1492, 31],
      [1650, 1445, 33],
      [1580, 1462, 32],
      [1520, 1500, 31],
      [1420, 1520, 30],
      [1340, 1552, 30],
      [1290, 1608, 31],
      [1250, 1655, 33],
      [1208, 1680, 35],
    ],
  },
  {
    id: 'bridge',
    leaves: 1590,
    joins: 3420,
    points: [
      [1928, 1118, 21],
      [1938, 1160, 23],
      [1908, 1196, 26],
      [1850, 1212, 30],
      [1760, 1215, 38],
      [1660, 1215, 47],
      [1590, 1215, 48],
      [1500, 1215, 48],
      [1440, 1215, 49],
      [1385, 1250, 54],
      [1352, 1318, 61],
      [1280, 1338, 63],
      [1228, 1372, 61],
      [1229, 1402, 60],
      [1280, 1442, 57],
      [1222, 1512, 50],
      [1190, 1578, 45],
      [1140, 1610, 42],
    ],
  },
];
/** The gorge under the broken bridge: its bed, open to the plain by the village. */
export const GORGE = {
  flat: 7,
  reach: 31,
  line: [
    [1540, 1318, 34],
    [1545, 1215, 31],
    [1566, 1125, 28],
    [1622, 1050, 25],
  ] as readonly (readonly [number, number, number])[],
};
/**
 * The broken bridge, driven from east to west: the deck runs from `east` to the lip, its
 * last meters rising as a ramp, and goes on from the far side of the gap to `west`.
 */
export const BRIDGE = {
  z: 1215,
  y: 48.1,
  half: 5.5,
  east: 1588,
  lip: 1554,
  far: 1538,
  west: 1506,
  ramp: { length: 14, rise: 2.24 },
};
/** The cave: which stretch of its track is under the hill, and the size of the bore. */
export const CAVE = { fromX: 1497, toX: 1318, half: 7.5, height: 8 };

export interface Route {
  id: RouteId;
  name: string;
  /** What the sign at the split says. */
  blurb: string;
  /** Stars for how hard it is, of three. */
  stars: number;
  /** The whole race that way, start to finish. */
  line: RacePoint[];
  s: number[];
  length: number;
  /** Where this route is on its own (meters along `line`). */
  splits: number;
  merges: number;
}
const span = (from: number, to: number) =>
  LOOP.filter((_, i) => LOOP_S[i]! > from && LOOP_S[i]! < to);
/** A track's own line, from the loop and back to it. */
export function trackLine(track: Track): RacePoint[] {
  const near = (at: number) => {
    const p = along(LOOP, LOOP_S, at);
    return [p.x, p.z] as const;
  };
  return curve([
    near(track.leaves - 40),
    near(track.leaves),
    ...track.points,
    near(track.joins),
    near(track.joins + 40),
  ]);
}
function route(
  id: RouteId,
  name: string,
  blurb: string,
  stars: number,
  track: Track | null,
): Route {
  const first = along(LOOP, LOOP_S, START),
    last = along(LOOP, LOOP_S, FINISH);
  const line = track
    ? [
        first,
        ...span(START, track.leaves - 42),
        ...trackLine(track),
        ...span(track.joins + 42, FINISH),
        last,
      ]
    : [first, ...span(START, FINISH), last];
  const s = distances(line);
  const length = s[s.length - 1]!;
  return {
    id,
    name,
    blurb,
    stars,
    line,
    s,
    length,
    splits: (track ? track.leaves : TRACKS[1]!.leaves) - START,
    // Counted from the end, which the routes share.
    merges: length - (FINISH - (track ? track.joins : TRACKS[1]!.joins)),
  };
}
export const ROUTES: readonly Route[] = [
  route('coast', 'COAST ROAD', 'LONG AND EASY', 1, null),
  route('cave', 'SMUGGLERS’ CAVE', 'SHORTER, NARROW', 2, TRACKS[0]!),
  route('bridge', 'BROKEN BRIDGE', 'SHORTEST, HARDEST', 3, TRACKS[1]!),
];
export const routeOf = (id: RouteId) => ROUTES.find((r) => r.id === id)!;

/** A line across the road to be driven over, forwards. */
export interface Gate extends RacePoint {
  /** The way through, as a unit vector. */
  dx: number;
  dz: number;
  /** How far either side of the middle still counts (m). */
  half: number;
}
const gate = (r: Route, at: number, half = 22): Gate => {
  const p = along(r.line, r.s, at),
    d = heading(r.line, r.s, at);
  return { ...p, dx: d.x, dz: d.z, half };
};
/** The race in stages: a stretch everyone drives, the split, and the stretch home. */
export interface Stage {
  /** One list of gates, or one for each way through the split. */
  ways: { route: RouteId | null; gates: Gate[] }[];
}
const coast = ROUTES[0]!;
const spread = (r: Route, from: number, to: number, count: number, half?: number) =>
  Array.from({ length: count }, (_, i) => gate(r, from + ((to - from) * (i + 1)) / count, half));
/** Every route is back on the loop here; from the finish, so all three agree. */
const HOME = coast.length - (FINISH - 3480);
export const STAGES: readonly Stage[] = [
  { ways: [{ route: null, gates: spread(coast, 0, TRACKS[1]!.leaves - START - 60, 6) }] },
  {
    ways: ROUTES.map((r) => ({
      route: r.id,
      // The first gate stands well past the split, where the roads are apart.
      gates: spread(r, r.splits + (r.id === 'coast' ? 330 : 90), r.merges - 140, 5, 18),
    })),
  },
  { ways: [{ route: null, gates: spread(coast, HOME, coast.length, 5) }] },
];
export const GATES_TOTAL = STAGES.reduce((n, stage) => n + stage.ways[0]!.gates.length, 0);

/** Where the cars line up, two by two behind the line, facing down the road. */
export const GRID: readonly (RacePoint & { angle: number })[] = [0, 1, 2, 3].map((i) => {
  const at = START - 7 - Math.floor(i / 2) * 9;
  const p = along(LOOP, LOOP_S, at),
    d = heading(LOOP, LOOP_S, at);
  const side = i % 2 ? 2.6 : -2.6;
  // Forward is (−sin, −cos) of a car's angle; right of it is (−dz, dx).
  return { x: p.x - d.z * side, z: p.z + d.x * side, angle: Math.atan2(-d.x, -d.z) };
});
/** The road just past the line, kept free for the start. */
export const CLEAR_AHEAD: readonly RacePoint[] = [2, 12, 22, 32, 42].map((d) =>
  along(LOOP, LOOP_S, START + d),
);
export const START_LINE = gate(coast, 0);
export const FINISH_LINE = gate(coast, coast.length);

/** One racer's way through the gates: the server's and the driver's own game both keep one. */
export class RaceTracker {
  stage = 0;
  /** Gates passed on each way through the current stage. */
  private counts = [0];
  /** The way through the split this racer took (or is furthest along). */
  route: RouteId | null = null;
  finished = false;
  /** Gates passed in all, whichever way. */
  get passed() {
    let n = Math.max(...this.counts);
    for (let i = 0; i < this.stage; i++) n += STAGES[i]!.ways[0]!.gates.length;
    return n;
  }
  /** The gates to drive for next: one, or one for each way while the split is open. */
  next(): { route: RouteId | null; gate: Gate }[] {
    if (this.finished) return [];
    const { ways } = STAGES[this.stage]!;
    const best = Math.max(...this.counts);
    return ways.flatMap((way, i) =>
      best && this.counts[i] !== best
        ? []
        : [{ route: way.route, gate: way.gates[this.counts[i]!]! }],
    );
  }
  /**
   * A move from one place to another. Returns how far into the move a gate was passed
   * (0 to 1), or null when none was.
   */
  advance(from: RacePoint, to: RacePoint): number | null {
    if (this.finished) return null;
    const { ways } = STAGES[this.stage]!;
    for (const [i, way] of ways.entries()) {
      const g = way.gates[this.counts[i]!];
      const t = g ? crossing(g, from, to) : null;
      if (t === null) continue;
      this.counts[i]!++;
      if (way.route) this.route = way.route;
      if (this.counts[i] === way.gates.length) {
        this.stage++;
        this.counts = STAGES[this.stage]?.ways.map(() => 0) ?? [0];
        if (this.stage === STAGES.length) this.finished = true;
      }
      return t;
    }
    return null;
  }
  /** How much of the race is behind someone at `p`, 0 to 1, whichever way they went. */
  progress(p: RacePoint) {
    if (this.finished) return 1;
    let nearest = Infinity;
    for (const { gate: g } of this.next())
      nearest = Math.min(nearest, Math.hypot(g.x - p.x, g.z - p.z));
    // Less than a gate's worth for however close the next one is.
    return (this.passed + 0.98 * Math.exp(-nearest / 180)) / GATES_TOTAL;
  }
  /** Where the gates after the first `passed` ones start again, to match the server's count. */
  copy(other: RaceTracker) {
    this.stage = other.stage;
    this.counts = [...other.counts];
    this.route = other.route;
    this.finished = other.finished;
  }
}
/** Where along the move from `a` to `b` a gate is driven through, forwards; null if not. */
function crossing(g: Gate, a: RacePoint, b: RacePoint): number | null {
  const before = (a.x - g.x) * g.dx + (a.z - g.z) * g.dz,
    after = (b.x - g.x) * g.dx + (b.z - g.z) * g.dz;
  if (before >= 0 || after < 0) return null;
  const t = before / (before - after);
  const x = a.x + (b.x - a.x) * t - g.x,
    z = a.z + (b.z - a.z) * t - g.z;
  return Math.abs(x * g.dz - z * g.dx) <= g.half ? t : null;
}

/** What the winner takes, for each driver on the grid; nobody else is paid. */
export const PURSE_PER_RACER = 1000;
export const purse = (racers: number) => PURSE_PER_RACER * racers;
/** 1st, 2nd, 3rd, 4th. */
export const ordinal = (place: number) => `${place}${['th', 'st', 'nd', 'rd'][place] ?? 'th'}`;
/** A race time as 1:52.37. */
export function raceTime(seconds: number) {
  const hundredths = Math.max(0, Math.round(seconds * 100));
  const minutes = Math.floor(hundredths / 6000);
  return `${minutes}:${((hundredths % 6000) / 100).toFixed(2).padStart(5, '0')}`;
}
