// Armed people the server runs for everyone alike: the guards of Solstice Bank and the
// Purple Kings on their lot. Each has one position, one health and one target, so every
// player sees the same fight; the server also decides whether their shots land.
import {
  BANK_WALLS,
  GUNMAN_AGENT,
  GUNMAN_GUARD,
  GUNMAN_KING,
  GUNMAN_MERC,
  GUNMAN_VIP,
  LOT_WALLS,
  type GunmanKind,
  type Wall,
} from '../shared/npcs.ts';

interface Point {
  x: number;
  z: number;
}
/** A player as the gunmen see them. */
export interface Mark extends Point {
  id: string;
  y: number;
  speed: number;
  dead: boolean;
  driving: boolean;
}
export interface Spot extends Point {
  angle: number;
  /** The floor they stand on, where it is not the ground. */
  y?: number;
  /** Where they come from, when they are not at their post yet. */
  from?: Point;
  /** They walk this round while nothing happens. */
  beat?: readonly Point[];
  /** They never leave the spot: a marksman on a roof. */
  still?: boolean;
  /** Slot in WEAPONS. */
  gun?: number;
}
export interface Gunman extends Point {
  i: number;
  kind: GunmanKind;
  /** Which of several alike, for telling them apart. */
  look: number;
  /** The point of their round they are walking to. */
  leg: number;
  /** Who they stand with: one of them attacked is all of them attacked. */
  group: string;
  home: Spot;
  angle: number;
  speed: number;
  health: number;
  /** Slot in WEAPONS: 1 a pistol, 2 a rifle, 4 an SMG, 5 a sniper rifle. */
  gun: number;
  fighting: boolean;
  target: string | null;
  rethink: number;
  wait: number;
  strafe: number;
  strafeTime: number;
  /**
   * Seconds until they are cleared away, once nobody is close enough to see them go; null
   * while they are staying.
   */
  leaving: number | null;
}
export interface Shot {
  i: number;
  target: string;
  hit: boolean;
  damage: number;
  to: [number, number, number];
}
interface Group {
  /** Players this group is after, whoever they are and wherever they go nearby. */
  foes: Set<string>;
  alerted: boolean;
  /** What stops them and their bullets, when it is not where their kind usually stands. */
  walls?: readonly Wall[];
}

const HEALTH = {
  [GUNMAN_GUARD]: 110,
  [GUNMAN_KING]: 100,
  [GUNMAN_MERC]: 130,
  [GUNMAN_AGENT]: 120,
  [GUNMAN_VIP]: 90,
} as const;
/** How each gun shoots: chance to hit up close, damage, range, and seconds between shots. */
const GUNS: Record<number, { hit: number; damage: number; range: number; gap: number[] }> = {
  1: { hit: 0.5, damage: 9, range: 44, gap: [0.75, 0.75] },
  2: { hit: 0.38, damage: 9, range: 60, gap: [0.45, 0.6] },
  4: { hit: 0.3, damage: 6, range: 44, gap: [0.34, 0.5] },
  5: { hit: 0.7, damage: 34, range: 150, gap: [3.2, 1.6] },
};
/** How far they notice a foe before the shooting starts, and once it has. */
const NOTICE = 46,
  PURSUE = 85;
/** How much room they give each other in a fight, m. */
const APART = 1.1;
const round = (v: number, places = 1) => {
  const k = 10 ** places;
  return Math.round(v * k) / k;
};
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Whether a straight line between two points clears the walls (`low` ones are shot over). */
function sight(a: Point, b: Point, walls: readonly Wall[]) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  for (const [minX, maxX, minZ, maxZ, low] of walls) {
    if (low) continue;
    let t0 = 0,
      t1 = 1;
    for (const [p, d, lo, hi] of [
      [a.x, dx, minX, maxX],
      [a.z, dz, minZ, maxZ],
    ] as const) {
      if (Math.abs(d) < 1e-9) {
        if (p < lo || p > hi) t1 = -1;
        continue;
      }
      const first = (lo - p) / d,
        second = (hi - p) / d;
      t0 = Math.max(t0, Math.min(first, second));
      t1 = Math.min(t1, Math.max(first, second));
    }
    if (t0 <= t1) return false;
  }
  return true;
}
/** Does the line from `a` to `b` pass within `room` of a wall? */
const crosses = (a: Point, b: Point, [x0, x1, z0, z1]: Wall, room: number) =>
  !sight(a, b, [[x0 - room, x1 + room, z0 - room, z1 + room]]);
/** Where to walk to reach `to`: straight there, or round the end of the wall in the way. */
export function around(from: Point, to: Point, walls: readonly Wall[]): Point {
  const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
  const near = walls
    .filter((wall) => crosses(from, to, wall, 0.3))
    .map((wall) => {
      const [x0, x1, z0, z1] = wall;
      const x = Math.max(x0, Math.min(x1, from.x)),
        z = Math.max(z0, Math.min(z1, from.z));
      return { wall, away: far(from, { x, z }) };
    })
    .sort((a, b) => a.away - b.away)[0]?.wall;
  if (!near) return to;
  const [x0, x1, z0, z1] = near,
    room = 0.6;
  const corners = [x0 - room, x1 + room]
    .flatMap((x) => [z0 - room, z1 + room].map((z) => ({ x, z })))
    // One that can be walked to from here, and not the one they stand on.
    .filter((c) => far(from, c) > 0.2 && !crosses(from, c, near, 0.3));
  const length = (c: Point) => far(from, c) + far(c, to) + (crosses(c, to, near, 0.3) ? 4 : 0);
  return corners.sort((a, b) => length(a) - length(b))[0] ?? to;
}
/** Push a standing body out of any wall it overlaps, so it slides along instead. */
function keepOut(p: Point, walls: readonly Wall[], radius = 0.38) {
  for (const [minX, maxX, minZ, maxZ] of walls) {
    const cx = Math.max(minX, Math.min(maxX, p.x)),
      cz = Math.max(minZ, Math.min(maxZ, p.z));
    const dx = p.x - cx,
      dz = p.z - cz,
      d = Math.hypot(dx, dz);
    if (d >= radius) continue;
    if (d > 1e-6) {
      p.x += (dx / d) * (radius - d);
      p.z += (dz / d) * (radius - d);
      continue;
    }
    const ways = [
      [p.x - minX + radius, -1, 0],
      [maxX - p.x + radius, 1, 0],
      [p.z - minZ + radius, 0, -1],
      [maxZ - p.z + radius, 0, 1],
    ].sort((a, b) => a[0] - b[0]);
    p.x += ways[0][0] * ways[0][1];
    p.z += ways[0][0] * ways[0][2];
  }
}
/** The bank from the street to the vault: each part opens onto the next at one place. */
const GATES: readonly Point[] = [
  { x: -210, z: -177 },
  { x: -194.4, z: -197 },
  { x: -210, z: -207 },
];
const part = (p: Point) => {
  if (p.x < -230 || p.x > -190 || p.z > -177 || p.z < -217) return 0;
  return p.z > -197 ? 1 : p.z > -207 ? 2 : 3;
};
/** Where to head to reach `to`: straight there, or the next doorway on the way. */
export function towards(from: Point, to: Point): Point {
  const a = part(from),
    b = part(to);
  if (a === b) return to;
  const deeper = b > a;
  const gate = GATES[deeper ? a : a - 1];
  // Line up with the opening before going through it, then a step beyond it.
  const beyond = deeper ? -1.2 : 1.2;
  return Math.abs(from.x - gate.x) < 1.2
    ? { x: gate.x, z: gate.z + beyond }
    : { x: gate.x, z: gate.z - beyond };
}

export class GunmenSim {
  readonly men = new Map<number, Gunman>();
  private readonly groups = new Map<string, Group>();
  private nextId = 1;
  private readonly random: () => number;
  constructor(random: () => number = Math.random) {
    this.random = random;
  }
  private group(name: string) {
    let group = this.groups.get(name);
    if (!group) this.groups.set(name, (group = { foes: new Set(), alerted: false }));
    return group;
  }
  spawn(
    kind: GunmanKind,
    group: string,
    spots: readonly Spot[],
    walls?: readonly Wall[],
  ): number[] {
    const g = this.group(group);
    if (walls) g.walls = walls;
    return spots.map((spot, look) => {
      const i = this.nextId++;
      this.men.set(i, {
        i,
        kind,
        group,
        home: { ...spot },
        look,
        leg: 0,
        x: (spot.from ?? spot).x,
        z: (spot.from ?? spot).z,
        angle: spot.angle,
        speed: 0,
        health: HEALTH[kind],
        // Every third King has a submachine gun; everyone else a pistol.
        gun:
          spot.gun ??
          (kind === GUNMAN_MERC ? (i % 3 ? 2 : 4) : kind === GUNMAN_KING && i % 3 === 0 ? 4 : 1),
        fighting: false,
        target: null,
        rethink: 0,
        wait: 0.6 + this.random() * 0.8,
        strafe: 0,
        strafeTime: 0,
        leaving: null,
      });
      return i;
    });
  }
  /** Set a group on these players. `alerted` starts the shooting at once. */
  sic(group: string, foes: Iterable<string>, alerted = false) {
    const g = this.group(group);
    for (const id of foes) g.foes.add(id);
    g.alerted ||= alerted;
  }
  /** The fight is over: the living go back to their posts, and `leave` clears them away. */
  standDown(group: string, leave: (man: Gunman) => boolean = () => false) {
    const g = this.group(group);
    g.foes.clear();
    g.alerted = false;
    for (const man of this.of(group)) if (man.health > 0 && leave(man)) man.leaving ??= 12;
  }
  of(group: string) {
    return [...this.men.values()].filter((man) => man.group === group);
  }
  /** Those still standing within `radius` of a point. */
  around(group: string, at: Point, radius: number) {
    return this.of(group).filter(
      (man) => man.health > 0 && Math.hypot(man.x - at.x, man.z - at.z) < radius,
    ).length;
  }
  alive(group: string) {
    return this.of(group).filter((man) => man.health > 0).length;
  }
  /** Damage to one of them; true when it killed them. Their whole group turns on `by`. */
  hit(i: number, damage: number, by: string) {
    const man = this.men.get(i);
    if (!man || man.health <= 0 || !(damage > 0)) return false;
    man.health = Math.max(0, man.health - damage);
    this.sic(man.group, [by], true);
    if (man.health > 0) {
      man.target = by;
      // A hit spoils the aim for a moment.
      man.wait = Math.max(man.wait, 0.35);
      return false;
    }
    man.speed = 0;
    man.fighting = false;
    man.target = null;
    man.leaving = 45;
    return true;
  }
  /** One step for everyone; returns the shots fired. */
  step(dt: number, marks: readonly Mark[]): Shot[] {
    const shots: Shot[] = [];
    // They lose interest in anyone who went down or got well away.
    for (const [name, group] of this.groups) {
      const men = this.of(name);
      if (!men.length) {
        this.groups.delete(name);
        continue;
      }
      for (const id of group.foes) {
        const mark = marks.find((p) => p.id === id);
        if (!mark || mark.dead || men.every((m) => Math.hypot(m.x - mark.x, m.z - mark.z) > 130))
          group.foes.delete(id);
      }
      if (!group.foes.size) group.alerted = false;
    }
    for (const man of [...this.men.values()]) {
      if (man.leaving !== null) {
        man.leaving -= dt;
        const seen = marks.some((p) => Math.hypot(p.x - man.x, p.z - man.z) < 45);
        if (man.leaving <= (seen ? -40 : 0)) {
          this.men.delete(man.i);
          continue;
        }
      }
      if (man.health <= 0) continue;
      const shot = this.act(man, dt, marks);
      if (shot) shots.push(shot);
    }
    this.spread();
    return shots;
  }
  /** Nobody fights standing inside a friend: those too close step apart, half each. */
  private spread() {
    const men = [...this.men.values()].filter((m) => m.health > 0 && m.fighting && !m.home.still);
    men.forEach((a, i) => {
      for (const b of men.slice(i + 1)) {
        const dx = b.x - a.x,
          dz = b.z - a.z,
          d = Math.hypot(dx, dz);
        if (d >= APART) continue;
        // Exactly on top of one another, any way will do, as long as it is not the same one.
        const [ux, uz] = d > 0.01 ? [dx / d, dz / d] : [Math.cos(a.i), Math.sin(a.i)];
        const push = Math.min(0.06, (APART - d) / 2);
        a.x -= ux * push;
        a.z -= uz * push;
        b.x += ux * push;
        b.z += uz * push;
        keepOut(a, this.walls(a));
        keepOut(b, this.walls(b));
      }
    });
  }
  private walls(man: Gunman) {
    const { walls } = this.group(man.group);
    if (walls) return walls;
    if (man.kind !== GUNMAN_KING && man.kind !== GUNMAN_GUARD) return [];
    return man.kind === GUNMAN_KING ? LOT_WALLS : BANK_WALLS;
  }
  private act(man: Gunman, dt: number, marks: readonly Mark[]): Shot | null {
    const group = this.group(man.group),
      walls = this.walls(man);
    const gun = GUNS[man.gun] ?? GUNS[1];
    const reach = Math.max(group.alerted ? PURSUE : NOTICE, man.home.still ? gun.range : 0);
    const from = (p: Point) => Math.hypot(p.x - man.x, p.z - man.z);
    const foes = marks.filter(
      (p) =>
        man.kind !== GUNMAN_VIP &&
        !p.dead &&
        group.foes.has(p.id) &&
        from(p) < reach &&
        // Someone flying high over them is out of it.
        p.y - (man.home.y ?? 0) < 60,
    );
    man.speed = 0;
    let target = foes.find((p) => p.id === man.target);
    man.rethink -= dt;
    if (!target || man.rethink <= 0) {
      man.rethink = 0.7 + this.random() * 0.8;
      // Whoever is nearest and in the open, spread out so that not all pick the same one.
      const taken = (id: string) =>
        this.of(man.group).filter((other) => other !== man && other.target === id).length;
      const cost = (p: Mark) =>
        from(p) + (sight(man, p, walls) ? 0 : 14) + taken(p.id) * 5 + (p === target ? -4 : 0);
      target = [...foes].sort((a, b) => cost(a) - cost(b))[0];
    }
    man.target = target?.id ?? null;
    man.fighting = !!target;
    if (!target) {
      const { beat } = man.home;
      if (beat?.length) {
        const to = beat[man.leg % beat.length];
        if (from(to) > 0.6) this.walk(man, to, 1.3, dt, walls);
        else {
          // A look around at every turn.
          man.wait -= dt;
          if (man.wait <= 0) {
            man.leg++;
            man.wait = 1.5 + this.random() * 3;
          }
        }
        return null;
      }
      // Back to the post, and facing the way they were.
      if (Math.hypot(man.home.x - man.x, man.home.z - man.z) > 0.5)
        this.walk(man, this.way(man, man.home), man.home.from ? 4.6 : 1.8, dt, walls);
      else man.angle += turn(man.angle, man.home.angle) * Math.min(1, dt * 4);
      return null;
    }
    if (!group.alerted && sight(man, target, walls)) group.alerted = true;
    const d = from(target),
      open = d < gun.range && sight(man, target, walls);
    const facing = Math.atan2(-(target.x - man.x), -(target.z - man.z));
    if (man.home.still) man.strafe = 0;
    else if (!open || d > 17) this.walk(man, this.way(man, target), d > 12 ? 5 : 3.8, dt, walls);
    else {
      // Sidestepping between shots: giving ground when crowded, pressing in when they can.
      man.strafeTime -= dt;
      if (man.strafeTime <= 0) {
        man.strafeTime = 0.6 + this.random() * 1.2;
        man.strafe = Math.floor(this.random() * 3) - 1;
      }
      const push = d < 4 ? -1 : d > 10 ? 0.8 : 0;
      if (push || man.strafe) {
        const dx = (target.x - man.x) / (d || 1),
          dz = (target.z - man.z) / (d || 1);
        this.walk(
          man,
          {
            x: man.x + (dx * push - dz * man.strafe) * 4,
            z: man.z + (dz * push + dx * man.strafe) * 4,
          },
          2.4,
          dt,
          walls,
        );
      }
    }
    man.wait -= dt;
    if (!open) return null;
    man.angle += turn(man.angle, facing) * Math.min(1, dt * 11);
    if (man.wait > 0 || Math.abs(turn(man.angle, facing)) > 0.4) return null;
    man.wait = gun.gap[0] + this.random() * gun.gap[1];
    const running = Math.min(1, target.speed / 13);
    const chance =
      gun.hit * (1 - d / (gun.range * 1.25)) * (1 - running * 0.5) * (target.driving ? 0.6 : 1);
    const hit = this.random() < chance;
    const miss = hit ? 0.1 : 1.5 + this.random();
    const off = () => (this.random() - 0.5) * miss * 2;
    return {
      i: man.i,
      target: target.id,
      hit,
      damage: gun.damage,
      to: [
        round(target.x + off(), 2),
        round(target.y + 0.9 + off() * 0.5, 2),
        round(target.z + off(), 2),
      ],
    };
  }
  /** The bank's doorways lead its own guards about; everyone else goes round what is in the way. */
  private way(man: Gunman, to: Point) {
    const walls = this.walls(man);
    return walls === BANK_WALLS ? towards(man, to) : around(man, to, walls);
  }
  private walk(man: Gunman, to: Point, speed: number, dt: number, walls: readonly Wall[]) {
    const dx = to.x - man.x,
      dz = to.z - man.z,
      d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    const step = Math.min(d, speed * dt);
    man.x += (dx / d) * step;
    man.z += (dz / d) * step;
    man.speed = speed;
    if (!man.fighting || speed > 3)
      man.angle += turn(man.angle, Math.atan2(-dx, -dz)) * Math.min(1, dt * 9);
    keepOut(man, walls);
  }
  /** Flat numbers for the gunmen within range of a point (see GUNMAN_FIELDS). */
  snapshot(near: Point, range: number) {
    const out: number[] = [];
    for (const man of this.men.values()) {
      if (Math.hypot(man.x - near.x, man.z - near.z) > range) continue;
      out.push(
        man.i,
        man.kind,
        round(man.x, 2),
        round(man.z, 2),
        round(man.angle, 2),
        round(man.speed),
        Math.ceil(man.health),
        man.gun,
        man.fighting ? 1 : 0,
        round(man.home.y ?? 0),
        man.look,
      );
    }
    return out;
  }
}
