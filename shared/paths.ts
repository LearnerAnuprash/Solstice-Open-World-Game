// The way round the houses of the two villages, for the creatures that hunt there: the same
// for the server's and for solo play's.
import { VILLAGE_WALLS } from './npcs.ts';

interface Point {
  x: number;
  z: number;
}
/** How wide a creature is, with a little to spare, and the side of the squares searched, m. */
const ROOM = 0.7,
  CELL = 1,
  /** Squares along each side of a village's map. */
  N = 390,
  FAR = 0xffff;

/** Can someone walk straight from `a` to `b` without touching a wall? */
export function openWay(
  a: Point,
  b: Point,
  walls: readonly (readonly [number, number, number, number])[] = VILLAGE_WALLS,
  room = ROOM - 0.1,
) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  for (const [x0, x1, z0, z1] of walls) {
    let t0 = 0,
      t1 = 1;
    if (Math.abs(dx) < 1e-9) {
      if (a.x <= x0 - room || a.x >= x1 + room) continue;
    } else {
      const p = (x0 - room - a.x) / dx,
        q = (x1 + room - a.x) / dx;
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
    }
    if (Math.abs(dz) < 1e-9) {
      if (a.z <= z0 - room || a.z >= z1 + room) continue;
    } else {
      const p = (z0 - room - a.z) / dz,
        q = (z1 + room - a.z) / dz;
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
    }
    if (t0 < t1) return false;
  }
  return true;
}

/** One village cut into squares, and how far each is from wherever the prey stands. */
class VillageMap {
  private readonly x0: number;
  private readonly z0: number;
  private readonly walls: (readonly [number, number, number, number])[];
  private readonly shut = new Uint8Array(N * N);
  /** The last few searches, by the square they were made for. */
  private readonly fields = new Map<number, Uint16Array>();
  constructor(centre: Point) {
    const half = (N * CELL) / 2;
    this.x0 = centre.x - half;
    this.z0 = centre.z - half;
    this.walls = VILLAGE_WALLS.filter(([a, b, c, d]) =>
      this.covers({ x: (a + b) / 2, z: (c + d) / 2 }),
    );
    for (const [a, b, c, d] of this.walls)
      for (let j = this.row(c - ROOM); j <= this.row(d + ROOM); j++)
        for (let i = this.column(a - ROOM); i <= this.column(b + ROOM); i++) {
          const { x, z } = this.middle(j * N + i);
          if (x > a - ROOM && x < b + ROOM && z > c - ROOM && z < d + ROOM)
            this.shut[j * N + i] = 1;
        }
    // Nobody leaves over the edge of the map.
    for (let k = 0; k < N; k++)
      this.shut[k] = this.shut[(N - 1) * N + k] = this.shut[k * N] = this.shut[k * N + N - 1] = 1;
  }
  covers(p: Point) {
    const size = N * CELL;
    return p.x > this.x0 && p.z > this.z0 && p.x < this.x0 + size && p.z < this.z0 + size;
  }
  private column(x: number) {
    return Math.max(0, Math.min(N - 1, Math.floor((x - this.x0) / CELL)));
  }
  private row(z: number) {
    return Math.max(0, Math.min(N - 1, Math.floor((z - this.z0) / CELL)));
  }
  private middle(cell: number): Point {
    return {
      x: this.x0 + ((cell % N) + 0.5) * CELL,
      z: this.z0 + (Math.floor(cell / N) + 0.5) * CELL,
    };
  }
  /** The open square nearest to a point, which may be inside a house. */
  private open(p: Point) {
    const i = this.column(p.x),
      j = this.row(p.z);
    let best = -1,
      least = Infinity;
    for (let r = 0; r < 14 && best < 0; r++)
      for (let b = Math.max(0, j - r); b <= Math.min(N - 1, j + r); b++)
        for (let a = Math.max(0, i - r); a <= Math.min(N - 1, i + r); a++) {
          const cell = b * N + a;
          if (this.shut[cell]) continue;
          const at = this.middle(cell),
            d = Math.hypot(at.x - p.x, at.z - p.z);
          if (d < least) [best, least] = [cell, d];
        }
    return best;
  }
  /** Steps from every square to `goal`. */
  private search(goal: number) {
    const known = this.fields.get(goal);
    if (known) return known;
    const field = new Uint16Array(N * N).fill(FAR),
      queue = new Int32Array(N * N);
    field[goal] = 0;
    queue[0] = goal;
    for (let head = 0, tail = 1; head < tail; head++) {
      const cell = queue[head]!,
        next = field[cell]! + 1;
      for (const step of [1, -1, N, -N]) {
        const to = cell + step;
        if (this.shut[to] || field[to] !== FAR) continue;
        field[to] = next;
        queue[tail++] = to;
      }
    }
    if (this.fields.size > 7) this.fields.delete(this.fields.keys().next().value!);
    this.fields.set(goal, field);
    return field;
  }
  toward(from: Point, to: Point): Point {
    if (openWay(from, to, this.walls)) return to;
    const goal = this.open(to);
    let cell = this.open(from);
    if (goal < 0 || cell < 0) return to;
    const field = this.search(goal);
    if (field[cell] === FAR) return to;
    // Down the slope of the field, and straight to the last of it that can be walked to.
    let heading = this.middle(cell);
    for (let k = 0; k < 40 && field[cell]; k++) {
      let best = cell;
      for (const [across, down] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next = cell + across + down * N;
        // Not between two corners that touch.
        if (across && down && (this.shut[cell + across] || this.shut[cell + down * N])) continue;
        if (field[next]! < field[best]!) best = next;
      }
      if (best === cell) break;
      cell = best;
      const at = this.middle(cell);
      if (openWay(from, at, this.walls)) heading = at;
      else if (k > 3) break;
    }
    return heading;
  }
}

let maps: VillageMap[] | null = null;
/** Where to walk now to get from one place to another: there, or to the next corner. */
export function wayThrough(from: Point, to: Point): Point {
  maps ??= [
    { x: 1050, z: -900 },
    { x: 1710, z: 1010 },
  ].map((centre) => new VillageMap(centre));
  const map = maps.find((m) => m.covers(from) && m.covers(to));
  return map ? map.toward(from, to) : to;
}
