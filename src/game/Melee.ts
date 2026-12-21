import type { Weapon } from './Weapons.js';

/** How close two people trading blows stand (m). */
export const ELBOW_ROOM = 0.95;

/**
 * Hand-to-hand and blade fighting, played from the Universal Animation Library's clips.
 * Each move is a stretch of one clip, timed in the clip's own seconds: the wind-up, the
 * moment the blow lands (`hit`), when the next blow of a combo may follow (`chain`) and
 * when the move is over (`end`). Swings commit the body: the fighter steps into them, and
 * a chain of them tires the arms.
 */
export interface MeleeMove {
  /** What the network sends, and the key in MOVES. */
  name: MoveName;
  clip: string;
  /** Playback speed. */
  rate: number;
  start: number;
  /** The blow lands: −1 for a move that strikes nothing (the dodge roll). */
  hit: number;
  chain: number;
  end: number;
  /** Times the weapon's damage. */
  damage: number;
  /** Meters added to the weapon's reach. */
  reach: number;
  /** Half the angle swept in front, in radians. */
  arc: number;
  /** Whether one blow can catch several people in its arc (a slash, not a thrust). */
  sweep: boolean;
  stamina: number;
  /** Speed of the step into the blow (m/s), from the start until it lands. */
  lunge: number;
  /** A whole-body move; the others are thrown from the waist up while walking. */
  body: boolean;
  /** Point the blade along the facing (a thrust from a punching clip). */
  point?: boolean;
  heavy?: boolean;
}
export type MoveName = 'slash' | 'thrust' | 'cleave' | 'jab' | 'cross' | 'roll';
const move = (m: MeleeMove) => m;
export const MOVES: Record<MoveName, MeleeMove> = {
  // A rising diagonal cut with a step in: the blade crosses the body at 0.42 s.
  slash: move({
    name: 'slash',
    clip: 'Sword_Attack',
    rate: 1.35,
    start: 0,
    hit: 0.42,
    chain: 0.66,
    end: 1.3,
    damage: 1,
    reach: 0,
    arc: 0.95,
    sweep: true,
    stamina: 12,
    lunge: 2.4,
    body: true,
  }),
  // The cross punch, blade pointed ahead: a straight stab that reaches further.
  thrust: move({
    name: 'thrust',
    clip: 'Punch_Cross',
    rate: 1.05,
    start: 0.08,
    hit: 0.25,
    chain: 0.5,
    end: 0.86,
    damage: 0.9,
    reach: 0.8,
    arc: 0.3,
    sweep: false,
    stamina: 10,
    lunge: 3.6,
    body: true,
    point: true,
  }),
  // The same cut thrown slower with the whole weight behind it, to finish a combo.
  cleave: move({
    name: 'cleave',
    clip: 'Sword_Attack',
    rate: 1,
    start: 0,
    hit: 0.42,
    chain: 0.8,
    end: 1.38,
    damage: 1.8,
    reach: 0.3,
    arc: 1.2,
    sweep: true,
    stamina: 22,
    lunge: 4,
    body: true,
    heavy: true,
  }),
  jab: move({
    name: 'jab',
    clip: 'Punch_Jab',
    rate: 1.3,
    start: 0.08,
    hit: 0.2,
    chain: 0.36,
    end: 0.7,
    damage: 0.8,
    reach: 0,
    arc: 0.5,
    sweep: false,
    stamina: 4,
    lunge: 1,
    body: false,
  }),
  cross: move({
    name: 'cross',
    clip: 'Punch_Cross',
    rate: 1.2,
    start: 0.08,
    hit: 0.25,
    chain: 0.55,
    end: 0.9,
    damage: 1.3,
    reach: 0.1,
    arc: 0.5,
    sweep: false,
    stamina: 7,
    lunge: 1.6,
    body: false,
  }),
  // A dive forward over the shoulder; the body cannot be touched for most of it.
  roll: move({
    name: 'roll',
    clip: 'Roll',
    rate: 1.25,
    start: 0,
    hit: -1,
    chain: 1.1,
    end: 1.3,
    damage: 0,
    reach: 0,
    arc: 0,
    sweep: false,
    stamina: 20,
    lunge: 0,
    body: true,
  }),
};
export const MOVE_NAMES = Object.keys(MOVES) as MoveName[];
const SWORD_COMBO: MoveName[] = ['slash', 'thrust', 'cleave'];
const FIST_COMBO: MoveName[] = ['jab', 'cross'];
/** Clip seconds of the roll that no blow can touch. */
const ROLL_SAFE = [0.05, 0.75];
/** Clip seconds of the roll that carry the body forward, and how fast. */
const ROLL_TRAVEL = 0.9,
  ROLL_SPEED = 6.8;
/** How long a fighter stays in their stance after the last blow, thrown or taken. */
const READY = 3;
/** Melee events of one frame: the blow swinging through the air, and landing. */
export const WHOOSH = 1,
  STRIKE = 2;
/** Clip seconds before the blow lands that its swish is heard. */
const SWISH = 0.14;

export function meleeWeapon(weapon: Weapon) {
  return weapon.kind === 'sword' || weapon.kind === 'fists' || weapon.kind === 'melee';
}

/** One fighter's moves: the one in progress, the combo it belongs to, the guard. */
export class Melee {
  move: MeleeMove | null = null;
  /** Seconds into the move's clip. */
  time = 0;
  /** Counts moves, so two of the same kind in a row are told apart over the network. */
  count = 0;
  /** The blow of the current move has been dealt, and heard swinging through. */
  struck = false;
  private swished = false;
  /** Damage multiplier for this move (lower when thrown tired). */
  power = 1;
  private rate = 1;
  private combo = 0;
  private queued = false;
  /** Seconds left in the fighting stance. */
  ready = 0;
  /** Holding the guard up. */
  guarding = false;
  /** Seconds the guard stays down after being broken. */
  broken = 0;
  /** A short freeze as a blow lands, so it reads as a hit. */
  hitStop = 0;
  /** A flinch from a blow taken: which clip and how far through it. */
  flinch: { clip: string; time: number } | null = null;
  /** Direction of the roll in progress (world, unit). */
  readonly rollDirection = { x: 0, z: 0 };

  get busy() {
    return !!this.move;
  }
  get rolling() {
    return this.move?.name === 'roll';
  }
  /** Untouchable: the middle of a dodge roll. */
  get evading() {
    return this.rolling && this.time >= ROLL_SAFE[0] && this.time <= ROLL_SAFE[1];
  }
  /** Committed to a blow: before it lands, the fighter can barely move. */
  get windingUp() {
    return !!this.move && this.move.hit >= 0 && this.time < this.move.hit;
  }
  /**
   * Press or hold the attack button. Starts the next blow of the combo now when free, or
   * queues it to follow the current one.
   */
  attack(weapon: Weapon, stamina: number) {
    if (this.move) {
      if (!this.rolling) this.queued = true;
      return null;
    }
    return this.begin(weapon, stamina);
  }
  private begin(weapon: Weapon, stamina: number) {
    const combo = weapon.kind === 'sword' ? SWORD_COMBO : FIST_COMBO;
    const name = combo[this.combo % combo.length];
    this.combo = (this.combo + 1) % combo.length;
    return this.start(MOVES[name], stamina);
  }
  /** Start a move; returns the stamina it takes. */
  start(move: MeleeMove, stamina: number) {
    const tired = stamina < move.stamina;
    this.move = move;
    this.time = move.start;
    this.rate = move.rate * (tired ? 0.8 : 1);
    this.power = tired ? 0.6 : 1;
    this.struck = this.swished = false;
    this.queued = false;
    this.flinch = null;
    this.count = (this.count + 1) % 1000;
    this.ready = READY;
    return move.stamina;
  }
  /** Dive toward a world direction; returns the stamina it takes, or 0 if it cannot. */
  roll(x: number, z: number, stamina: number) {
    if (this.rolling || (this.move && !this.struck && this.move.hit >= 0) || stamina < 8) return 0;
    const length = Math.hypot(x, z) || 1;
    this.rollDirection.x = x / length;
    this.rollDirection.z = z / length;
    this.combo = 0;
    return this.start(MOVES.roll, stamina);
  }
  /** How fast the roll carries the body this frame (m/s). */
  get rollSpeed() {
    if (!this.rolling) return 0;
    const t = (this.time - ROLL_SAFE[0]) / (ROLL_TRAVEL - ROLL_SAFE[0]);
    return t < 0 || t > 1 ? 0 : ROLL_SPEED * Math.sin(Math.PI * Math.min(1, 0.25 + t * 0.85));
  }
  /**
   * Advance the move. Returns this frame's events (WHOOSH, STRIKE); `weapon` and
   * `stamina` start a queued follow-up, and `spend` takes its stamina.
   */
  update(dt: number, weapon: Weapon, stamina: number, spend: (amount: number) => void) {
    this.ready = Math.max(0, this.ready - dt);
    this.broken = Math.max(0, this.broken - dt);
    if (this.flinch) {
      this.flinch.time += dt;
      if (this.flinch.time > 0.4) this.flinch = null;
    }
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dt);
      return 0;
    }
    const move = this.move;
    if (!move) return 0;
    this.time += dt * this.rate;
    let events = 0;
    if (!this.swished && move.hit >= 0 && this.time >= move.hit - SWISH) {
      this.swished = true;
      events |= WHOOSH;
    }
    if (!this.struck && move.hit >= 0 && this.time >= move.hit) {
      this.struck = true;
      events |= STRIKE;
    }
    if (this.queued && this.time >= move.chain && move.hit >= 0) {
      this.move = null;
      spend(this.begin(weapon, stamina));
    } else if (this.time >= move.end) {
      this.move = null;
      this.queued = false;
      this.combo = 0;
    }
    return events;
  }
  /** Walking off ends a finished blow's recovery early. */
  release() {
    if (this.move && this.struck && this.time >= this.move.chain && !this.queued) {
      this.move = null;
      this.combo = 0;
    }
  }
  /** Knocked out of a move by a heavy blow before it landed. */
  stagger(clip: string) {
    if (this.move && !this.rolling && !this.struck) {
      this.move = null;
      this.queued = false;
      this.combo = 0;
    }
    if (!this.move) this.flinch = { clip, time: 0 };
    this.ready = READY;
  }
  /** Stop everything: dying, getting into a car, a new weapon. */
  reset() {
    this.move = null;
    this.queued = false;
    this.combo = 0;
    this.guarding = false;
    this.flinch = null;
    this.hitStop = 0;
  }
  /** The move as other players need it: its name, its count and how far through it is. */
  snapshot() {
    return this.move ? { name: this.move.name, n: this.count, at: this.time } : undefined;
  }
}

/**
 * Another player's moves, replayed from what they send: each new move starts where they
 * say it is and then runs on here at its own speed.
 */
export class MeleeReplay {
  move: MeleeMove | null = null;
  time = 0;
  private count = -1;
  update(dt: number, sent: { name: string; n: number; at: number } | undefined) {
    const move = sent && MOVES[sent.name as MoveName];
    if (sent && move && sent.n !== this.count) {
      this.count = sent.n;
      this.move = move;
      this.time = sent.at;
    } else if (this.move) this.time += dt * this.move.rate;
    // Over, or they walked out of its recovery.
    if (this.move && (this.time >= this.move.end || (!sent && this.time >= this.move.chain)))
      this.move = null;
  }
}
