/**
 * The animals of the countryside: where they live and how they behave. One simulation for
 * both sides: online the server runs it, so every player meets the same animals; solo the
 * game runs it itself. It imports nothing, so Node and Vite can both load it as-is.
 */
export type WildKind = 'deer' | 'lion' | 'elephant' | 'goat' | 'cat' | 'dog';

interface Nature {
  health: number;
  /** Ambling and at full stretch (m/s). */
  walk: number;
  run: number;
  /** How far out from home it wanders, and is ever drawn (m). */
  roam: number;
  leash: number;
  /** Nearer than this it notices a person (m). */
  notice: number;
  temper: 'shy' | 'hunter' | 'calm' | 'tame';
  /** Its reach and what its blow does. */
  reach: number;
  damage: number;
  /** What the one who brings it down earns. Tame animals cannot be hurt. */
  cash: number;
  xp: number;
}
export const WILD: Readonly<Record<WildKind, Nature>> = Object.freeze({
  deer: {
    health: 90,
    walk: 1.1,
    run: 13,
    roam: 32,
    leash: 190,
    notice: 26,
    temper: 'shy',
    reach: 0,
    damage: 0,
    cash: 75,
    xp: 15,
  },
  lion: {
    health: 340,
    walk: 1.2,
    run: 11,
    roam: 34,
    leash: 130,
    notice: 30,
    temper: 'hunter',
    reach: 2.6,
    damage: 26,
    cash: 300,
    xp: 80,
  },
  elephant: {
    health: 1500,
    walk: 1,
    run: 7.6,
    roam: 38,
    leash: 120,
    notice: 8,
    temper: 'calm',
    reach: 4.2,
    damage: 48,
    cash: 450,
    xp: 110,
  },
  goat: {
    health: 60,
    walk: 0.8,
    run: 5.5,
    roam: 9,
    leash: 14,
    notice: 3.4,
    temper: 'tame',
    reach: 0,
    damage: 0,
    cash: 0,
    xp: 0,
  },
  cat: {
    health: 20,
    walk: 0.7,
    run: 5,
    roam: 7,
    leash: 12,
    notice: 6,
    temper: 'tame',
    reach: 0,
    damage: 0,
    cash: 0,
    xp: 0,
  },
  dog: {
    health: 40,
    walk: 1.2,
    run: 6.4,
    roam: 9,
    leash: 26,
    notice: 15,
    temper: 'tame',
    reach: 0,
    damage: 0,
    cash: 0,
    xp: 0,
  },
});
export const huntable = (kind: WildKind) => WILD[kind].temper !== 'tame';

export interface WildSpec {
  i: number;
  kind: WildKind;
  /** One of its kind's coats (src/entities/animals/Coats.ts), and its size against full grown. */
  coat: string;
  scale: number;
  x: number;
  z: number;
}
type Herd = readonly [WildKind, number, number, readonly (readonly [string, number])[]];
const HERDS: readonly Herd[] = [
  // Deer: the pine woods, the eastern forest and the southern meadows.
  [
    'deer',
    984,
    -592,
    [
      ['buck', 1],
      ['doe', 0.92],
      ['doe', 0.88],
      ['doe', 0.6],
    ],
  ],
  [
    'deer',
    1616,
    -320,
    [
      ['buck', 1.04],
      ['doe', 0.9],
      ['doe', 0.94],
    ],
  ],
  [
    'deer',
    216,
    1684,
    [
      ['buck', 0.98],
      ['doe', 0.92],
      ['doe', 0.62],
    ],
  ],
  [
    'deer',
    1734,
    1446,
    [
      ['buck', 1.02],
      ['doe', 0.92],
      ['doe', 0.9],
      ['doe', 0.86],
    ],
  ],
  // A pride and a family of elephants on the southern savanna.
  [
    'lion',
    1930,
    1656,
    [
      ['tawny', 1.04],
      ['dark', 1],
      ['lioness', 0.9],
      ['lioness', 0.88],
      ['lioness', 0.86],
    ],
  ],
  [
    'elephant',
    2084,
    1936,
    [
      ['gray', 1],
      ['gray', 0.9],
      ['gray', 0.86],
      ['gray', 0.45],
    ],
  ],
  // Goats on the farms and up in the highlands.
  [
    'goat',
    296,
    1194,
    [
      ['white', 1],
      ['brown', 0.95],
      ['pied', 0.9],
      ['white', 0.55],
    ],
  ],
  [
    'goat',
    -352,
    934,
    [
      ['black', 1],
      ['pied', 0.95],
      ['brown', 0.6],
    ],
  ],
  [
    'goat',
    1416,
    -1778,
    [
      ['brown', 1.05],
      ['white', 1],
      ['black', 0.92],
    ],
  ],
  // Cats and dogs about the farms, the villages and Solstice Heights.
  [
    'dog',
    884,
    612,
    [
      ['collie', 1],
      ['golden', 1],
    ],
  ],
  ['dog', 1030, -878, [['shepherd', 1.05]]],
  ['dog', 1666, 1008, [['chocolate', 0.95]]],
  [
    'dog',
    1154,
    162,
    [
      ['black', 1],
      ['golden', 0.6],
    ],
  ],
  [
    'cat',
    872,
    598,
    [
      ['ginger', 1],
      ['tabby', 0.95],
    ],
  ],
  [
    'cat',
    1072,
    -934,
    [
      ['tuxedo', 1],
      ['gray', 1],
    ],
  ],
  ['cat', 1736, 966, [['calico', 1]]],
  [
    'cat',
    1132,
    178,
    [
      ['tabby', 1],
      ['calico', 0.6],
    ],
  ],
];
export const WILDLIFE: readonly WildSpec[] = Object.freeze(
  HERDS.flatMap(([kind, x, z, members]) =>
    members.map(([coat, scale], k) => {
      const around = (k * 2.4 + x) % (Math.PI * 2),
        out = WILD[kind].roam * (0.25 + 0.12 * k);
      return { kind, coat, scale, x: x + Math.cos(around) * out, z: z + Math.sin(around) * out };
    }),
  ).map((spec, i) => Object.freeze({ i, ...spec })),
);

/** What it is doing, as it is sent and drawn. */
export const WildAct = Object.freeze({
  stand: 0,
  graze: 1,
  sit: 2,
  alert: 3,
  attack: 4,
  happy: 5,
});
export const WILD_FIELDS = 7;
/** How far off players are told of them (m). */
export const WILD_RANGE = 260;
/** How long the dead lie before another takes their place, once nobody is near (s, m). */
const RETURNS = 150,
  ALONE = 120;
/** A blow, from drawing back to landing (s). */
export const WILD_WINDUP = 0.55;

export interface WildWalker {
  id: string;
  x: number;
  z: number;
  dead: boolean;
  /** Up a tree or shut in a car: out of reach. */
  safe?: boolean;
}
export interface Beast extends WildSpec {
  home: { x: number; z: number };
  angle: number;
  speed: number;
  health: number;
  act: number;
  /** Until it picks something else to do (s). */
  mind: number;
  goal: { x: number; z: number } | null;
  /** Running from here, for this long. */
  fear: number;
  from: { x: number; z: number };
  target: string | null;
  anger: number;
  windup: number;
  cooldown: number;
  respawn: number;
}
export interface Mauling {
  player: string;
  i: number;
  damage: number;
}

const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

export class WildlifeSim {
  readonly beasts: Beast[];
  private readonly random: () => number;
  constructor(random: () => number = Math.random) {
    this.random = random;
    this.beasts = WILDLIFE.map((spec) => ({
      ...spec,
      home: { x: spec.x, z: spec.z },
      angle: random() * Math.PI * 2,
      speed: 0,
      health: WILD[spec.kind].health,
      act: WildAct.stand,
      mind: random() * 6,
      goal: null,
      fear: 0,
      from: { x: 0, z: 0 },
      target: null,
      anger: 0,
      windup: 0,
      cooldown: 0,
      respawn: 0,
    }));
  }
  /** A shot, a blast or a car: everything in earshot bolts, or turns on whoever it was. */
  scare(at: { x: number; z: number }, radius: number) {
    for (const beast of this.beasts) {
      if (beast.health <= 0 || Math.hypot(beast.x - at.x, beast.z - at.z) > radius) continue;
      if (WILD[beast.kind].temper === 'hunter' || beast.kind === 'elephant')
        beast.act = WildAct.alert;
      else this.bolt(beast, at);
    }
  }
  private bolt(beast: Beast, at: { x: number; z: number }) {
    beast.fear = 4 + this.random() * 3;
    beast.from = { x: at.x, z: at.z };
  }
  /** Hunted out: when none of a kind (and coat) round a place is left alive, they come back. */
  restock(kind: WildKind, at: { x: number; z: number }, coat?: string) {
    const wanted = this.beasts.filter(
      (b) =>
        b.kind === kind &&
        (!coat || b.coat === coat) &&
        Math.hypot(b.home.x - at.x, b.home.z - at.z) < 60,
    );
    if (wanted.some((b) => b.health > 0)) return;
    for (const b of wanted) {
      Object.assign(b, { ...b.home, health: WILD[kind].health });
      b.fear = b.anger = b.respawn = 0;
    }
  }
  /** Somebody hurt it. True when that was the end of it. */
  hit(i: number, damage: number, by: WildWalker) {
    const beast = this.beasts[i];
    if (!beast || beast.health <= 0 || damage <= 0) return false;
    if (!huntable(beast.kind)) {
      this.bolt(beast, by);
      return false;
    }
    beast.health = Math.max(0, beast.health - damage);
    if (beast.health > 0) {
      const { temper } = WILD[beast.kind];
      if (temper === 'shy') this.bolt(beast, by);
      else
        for (const kin of this.beasts)
          // The rest of the pride, or the herd, comes too.
          if (kin.kind === beast.kind && Math.hypot(kin.x - beast.x, kin.z - beast.z) < 30) {
            kin.target = by.id;
            kin.anger = 14;
          }
      return false;
    }
    beast.speed = 0;
    beast.windup = 0;
    beast.target = null;
    beast.respawn = RETURNS;
    this.scare(beast, 45);
    return true;
  }
  step(dt: number, players: readonly WildWalker[]): Mauling[] {
    const maulings: Mauling[] = [];
    for (const beast of this.beasts) {
      const nature = WILD[beast.kind];
      let nearest: WildWalker | null = null,
        gap = Infinity;
      for (const p of players) {
        const d = Math.hypot(p.x - beast.x, p.z - beast.z);
        if (d < gap) {
          gap = d;
          nearest = p;
        }
      }
      if (beast.health <= 0) {
        beast.respawn = Math.max(0, beast.respawn - dt);
        if (beast.respawn || gap < ALONE) continue;
        beast.health = nature.health;
        beast.x = beast.home.x;
        beast.z = beast.home.z;
        beast.fear = beast.anger = 0;
        continue;
      }
      if (gap > WILD_RANGE) {
        beast.speed = 0;
        continue;
      }
      beast.cooldown = Math.max(0, beast.cooldown - dt);
      beast.anger = Math.max(0, beast.anger - dt);
      beast.fear = Math.max(0, beast.fear - dt);
      beast.mind -= dt;
      if (nature.temper === 'shy' || nature.temper === 'tame')
        this.mild(beast, nature, nearest, gap, dt);
      else {
        const mauled = this.fierce(beast, nature, players, dt);
        if (mauled) maulings.push(mauled);
      }
    }
    return maulings;
  }
  private mild(beast: Beast, nature: Nature, near: WildWalker | null, gap: number, dt: number) {
    const spooked =
      near && gap < nature.notice && (nature.temper === 'shy' || beast.kind === 'goat');
    if (spooked) {
      if (beast.fear < 1.5) this.bolt(beast, near);
      if (beast.kind === 'goat') beast.fear = Math.min(beast.fear, 0.8);
    }
    if (beast.fear > 0) {
      // Away from it, bending back toward home ground as it nears the end of its range.
      const ax = beast.x - beast.from.x,
        az = beast.z - beast.from.z,
        a = Math.hypot(ax, az) || 1;
      const hx = beast.home.x - beast.x,
        hz = beast.home.z - beast.z,
        h = Math.hypot(hx, hz) || 1;
      const pull = Math.max(0, (h / nature.leash - 0.55) * 2.6);
      const zig = Math.sin(beast.fear * 2.3 + beast.i) * 0.45;
      const x = ax / a + (hx / h) * pull,
        z = az / a + (hz / h) * pull;
      this.go(beast, x - z * zig, z + x * zig, nature.run, dt, 5);
      beast.act = WildAct.alert;
      beast.goal = null;
      return;
    }
    // A dog trots up to whoever comes by and sits at their feet; a cat lets them come to it.
    if (
      nature.temper === 'tame' &&
      near &&
      !near.dead &&
      beast.kind !== 'goat' &&
      gap < nature.notice
    ) {
      const dx = near.x - beast.x,
        dz = near.z - beast.z;
      const far = Math.hypot(near.x - beast.home.x, near.z - beast.home.z) > nature.leash;
      if (beast.kind === 'dog' && gap > 2 && !far)
        this.go(beast, dx, dz, gap > 6 ? nature.run : 2.4, dt, 6);
      else {
        beast.speed = 0;
        beast.angle += turn(beast.angle, Math.atan2(-dx, -dz)) * Math.min(1, dt * 4);
      }
      beast.act = gap < 3.4 ? (beast.kind === 'dog' ? WildAct.happy : WildAct.sit) : WildAct.stand;
      beast.goal = null;
      return;
    }
    if (near && gap < nature.notice * 1.7 && nature.temper === 'shy') {
      // Head up: it has seen somebody.
      beast.speed = 0;
      beast.act = WildAct.alert;
      return;
    }
    this.amble(beast, nature, dt);
  }
  /** Nothing the matter: feed, stand about, sit, or stroll somewhere else. */
  private amble(beast: Beast, nature: Nature, dt: number) {
    if (beast.mind <= 0) {
      const pick = this.random();
      beast.mind = 5 + this.random() * 11;
      beast.goal = null;
      if (pick < 0.38) {
        const a = this.random() * Math.PI * 2,
          r = Math.sqrt(this.random()) * nature.roam;
        beast.goal = { x: beast.home.x + Math.cos(a) * r, z: beast.home.z + Math.sin(a) * r };
        beast.act = WildAct.stand;
      } else
        beast.act =
          beast.kind === 'cat' || beast.kind === 'dog' || beast.kind === 'lion'
            ? pick < 0.75
              ? WildAct.sit
              : WildAct.stand
            : pick < 0.85
              ? pick < 0.58 && beast.kind !== 'elephant'
                ? WildAct.sit
                : WildAct.graze
              : WildAct.stand;
    }
    const { goal } = beast;
    const away = Math.hypot(beast.x - beast.home.x, beast.z - beast.home.z);
    const to = goal ?? (away > nature.roam * 1.3 ? beast.home : null);
    if (!to || Math.hypot(to.x - beast.x, to.z - beast.z) < 0.8) {
      beast.goal = null;
      beast.speed = 0;
      return;
    }
    if (beast.act !== WildAct.stand) beast.act = WildAct.stand;
    const hurry = away > nature.roam * 1.3 ? 2.2 : 1;
    this.go(beast, to.x - beast.x, to.z - beast.z, nature.walk * hurry, dt, 2);
  }
  private fierce(beast: Beast, nature: Nature, players: readonly WildWalker[], dt: number) {
    const fair = (p: WildWalker) =>
      !p.dead && Math.hypot(p.x - beast.home.x, p.z - beast.home.z) < nature.leash;
    const away = (p: WildWalker) => Math.hypot(p.x - beast.x, p.z - beast.z);
    let target = players.find((p) => p.id === beast.target && fair(p)) ?? null;
    if (target && !beast.anger && away(target) > nature.notice * 1.6) target = null;
    if (!target)
      for (const p of players)
        if (fair(p) && !p.safe && away(p) < nature.notice && (!target || away(p) < away(target)))
          target = p;
    beast.target = target?.id ?? null;
    if (beast.windup > 0) {
      beast.windup = Math.max(0, beast.windup - dt);
      beast.act = WildAct.attack;
      beast.speed = 0;
      if (beast.windup || !target || target.safe || away(target) > nature.reach + 0.8) return null;
      return { player: target.id, i: beast.i, damage: nature.damage };
    }
    if (!target) {
      if (beast.act === WildAct.alert || beast.act === WildAct.attack) beast.act = WildAct.stand;
      this.amble(beast, nature, dt);
      return null;
    }
    const dx = target.x - beast.x,
      dz = target.z - beast.z,
      gap = Math.hypot(dx, dz);
    beast.goal = null;
    beast.act = WildAct.alert;
    if (gap < nature.reach) {
      beast.speed = 0;
      beast.angle += turn(beast.angle, Math.atan2(-dx, -dz)) * Math.min(1, dt * 6);
      if (!beast.cooldown && !target.safe) {
        beast.windup = WILD_WINDUP;
        beast.cooldown = 1.9;
      }
      return null;
    }
    // A lion stalks until it is close, then charges; an elephant comes straight on.
    const stalking = beast.kind === 'lion' && !beast.anger && gap > 17;
    // They do not all come in on the same line.
    const wide = beast.kind === 'lion' ? Math.sin(beast.i * 2.1) * Math.min(0.7, gap / 28) : 0;
    this.go(
      beast,
      dx - dz * wide,
      dz + dx * wide,
      stalking ? 2.1 : nature.run,
      dt,
      stalking ? 3 : 7,
    );
    return null;
  }
  /** One step that way, turning as it goes: nothing alive slides sideways. */
  private go(beast: Beast, x: number, z: number, speed: number, dt: number, quick: number) {
    const off = turn(beast.angle, Math.atan2(-x, -z));
    beast.angle += off * Math.min(1, dt * Math.min(quick, 8));
    const pace = speed * Math.max(0.25, Math.cos(Math.min(1.4, Math.abs(off))));
    const gain = (pace > beast.speed ? 9 : 14) * dt;
    beast.speed += Math.max(-gain, Math.min(gain, pace - beast.speed));
    beast.x -= Math.sin(beast.angle) * beast.speed * dt;
    beast.z -= Math.cos(beast.angle) * beast.speed * dt;
  }
  /** Flat numbers for the animals near a point (WILD_FIELDS each). */
  snapshot(near: { x: number; z: number }, range = WILD_RANGE) {
    const out: number[] = [];
    for (const b of this.beasts)
      if (Math.hypot(b.x - near.x, b.z - near.z) <= range)
        out.push(
          b.i,
          round(b.x, 2),
          round(b.z, 2),
          round(b.angle % (Math.PI * 2), 2),
          round(b.speed, 1),
          Math.ceil(b.health),
          b.act,
        );
    return out;
  }
}
