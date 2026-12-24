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
  /** The clip runs backward from this time: a cut returned the way it came. */
  from?: number;
  /** Limbs posed in code over the clip (see `Avatar.act`): the library has no kicks. */
  act?: ActName;
  /** Thrown with the body rather than the weapon: a kick does the same whatever is in hand. */
  bare?: boolean;
  /** Needs both feet off the ground. */
  aerial?: boolean;
  /** Held for as long as the button is, not timed. */
  held?: boolean;
}
/** Poses made in code, from 0 to 1 through the move, the blow landing at `HIT_AT`. */
export type ActName =
  | 'jab'
  | 'cross'
  | 'elbow'
  | 'knee'
  | 'frontkick'
  | 'sidekick'
  | 'roundhouse'
  | 'spinkick'
  | 'flykick'
  | 'hook'
  | 'uppercut'
  | 'grab'
  | 'clinch'
  | 'toss'
  | 'suplex'
  | 'chop'
  | 'spin'
  | 'coil'
  | 'raise';
/** Where in a coded pose's own 0 to 1 the blow lands. */
export const HIT_AT = 0.45;
export type MoveName =
  | 'slash'
  | 'backhand'
  | 'thrust'
  | 'lunge'
  | 'cleave'
  | 'chop'
  | 'spin'
  | 'plunge'
  | 'riposte'
  | 'jab'
  | 'cross'
  | 'hook'
  | 'uppercut'
  | 'elbow'
  | 'knee'
  | 'frontkick'
  | 'sidekick'
  | 'roundhouse'
  | 'spinkick'
  | 'flykick'
  | 'grab'
  | 'clinch'
  | 'toss'
  | 'suplex'
  | 'coil'
  | 'raise'
  | 'roll';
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
    act: 'jab',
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
    clip: 'Punch_Jab',
    act: 'cross',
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
  // The slash returned: the same clip run backward sweeps the blade home across the body.
  backhand: move({
    name: 'backhand',
    clip: 'Sword_Attack',
    from: 0.86,
    rate: 1.4,
    start: 0.04,
    hit: 0.42,
    chain: 0.62,
    end: 0.84,
    damage: 1.05,
    reach: 0,
    arc: 0.95,
    sweep: true,
    stamina: 11,
    lunge: 2,
    body: true,
  }),
  // A long, low step behind the point.
  lunge: move({
    name: 'lunge',
    clip: 'Punch_Cross',
    rate: 0.95,
    start: 0.04,
    hit: 0.27,
    chain: 0.56,
    end: 0.9,
    damage: 1.25,
    reach: 1.3,
    arc: 0.24,
    sweep: false,
    stamina: 15,
    lunge: 7.5,
    body: true,
    point: true,
  }),
  // Both hands overhead and straight down.
  chop: move({
    name: 'chop',
    clip: 'Sword_Idle',
    act: 'chop',
    rate: 1,
    start: 0,
    hit: 0.44,
    chain: 0.72,
    end: 1,
    damage: 1.6,
    reach: 0.2,
    arc: 0.4,
    sweep: false,
    stamina: 18,
    lunge: 3,
    body: true,
    heavy: true,
  }),
  // Once round on the heel with the blade out: everyone near is cut.
  spin: move({
    name: 'spin',
    clip: 'Sword_Idle',
    act: 'spin',
    rate: 1,
    start: 0,
    hit: 0.4,
    chain: 0.74,
    end: 0.98,
    damage: 1.3,
    reach: 0.4,
    arc: Math.PI,
    sweep: true,
    stamina: 24,
    lunge: 1.5,
    body: true,
    heavy: true,
  }),
  // Out of a jump, the whole fall behind the blade.
  plunge: move({
    name: 'plunge',
    clip: 'Jump_Loop',
    act: 'chop',
    rate: 1,
    start: 0,
    hit: 0.4,
    chain: 0.85,
    end: 1.05,
    damage: 2.1,
    reach: 0.5,
    arc: 0.8,
    sweep: true,
    stamina: 20,
    lunge: 5.5,
    body: true,
    heavy: true,
    aerial: true,
  }),
  // Straight in through the opening a parry leaves.
  riposte: move({
    name: 'riposte',
    clip: 'Punch_Cross',
    rate: 1.5,
    start: 0.1,
    hit: 0.25,
    chain: 0.5,
    end: 0.86,
    damage: 2.4,
    reach: 1,
    arc: 0.45,
    sweep: false,
    stamina: 4,
    lunge: 6,
    body: true,
    point: true,
    heavy: true,
  }),
  hook: move({
    name: 'hook',
    clip: 'Punch_Jab',
    act: 'hook',
    rate: 1,
    start: 0,
    hit: 0.22,
    chain: 0.42,
    end: 0.62,
    damage: 1.5,
    reach: 0,
    arc: 0.7,
    sweep: false,
    stamina: 8,
    lunge: 2.2,
    body: true,
  }),
  uppercut: move({
    name: 'uppercut',
    clip: 'Punch_Jab',
    act: 'uppercut',
    rate: 1,
    start: 0,
    hit: 0.24,
    chain: 0.6,
    end: 0.82,
    damage: 2,
    reach: 0,
    arc: 0.5,
    sweep: false,
    stamina: 12,
    lunge: 3.4,
    body: true,
    heavy: true,
  }),
  // Knee up, then the heel straight out: it shoves, and no guard stands up to it.
  frontkick: move({
    name: 'frontkick',
    clip: 'Punch_Jab',
    act: 'frontkick',
    rate: 1,
    start: 0,
    hit: 0.27,
    chain: 0.46,
    end: 0.64,
    damage: 1.2,
    reach: 0.35,
    arc: 0.45,
    sweep: false,
    stamina: 10,
    lunge: 1.8,
    body: true,
    bare: true,
  }),
  // The shin swung round through everyone in front.
  roundhouse: move({
    name: 'roundhouse',
    clip: 'Punch_Jab',
    act: 'roundhouse',
    rate: 1,
    start: 0,
    hit: 0.34,
    chain: 0.6,
    end: 0.82,
    damage: 2,
    reach: 0.3,
    arc: 1.1,
    sweep: true,
    stamina: 16,
    lunge: 1.6,
    body: true,
    bare: true,
    heavy: true,
  }),
  // Off the ground, or out of a run.
  flykick: move({
    name: 'flykick',
    clip: 'Jump_Loop',
    act: 'flykick',
    rate: 1,
    start: 0,
    hit: 0.3,
    chain: 0.62,
    end: 0.74,
    damage: 2.4,
    reach: 0.5,
    arc: 0.5,
    sweep: false,
    stamina: 18,
    lunge: 8,
    body: true,
    bare: true,
    heavy: true,
    aerial: true,
  }),
  // Stepping inside, the point of the elbow across the jaw.
  elbow: move({
    name: 'elbow',
    clip: 'Punch_Jab',
    act: 'elbow',
    rate: 1,
    start: 0,
    hit: 0.2,
    chain: 0.42,
    end: 0.6,
    damage: 1.8,
    reach: -0.3,
    arc: 0.6,
    sweep: false,
    stamina: 9,
    lunge: 2.6,
    body: true,
    bare: true,
    heavy: true,
  }),
  // Up into the ribs of somebody held by the collar.
  knee: move({
    name: 'knee',
    clip: 'Punch_Jab',
    act: 'knee',
    rate: 1,
    start: 0,
    hit: 0.22,
    chain: 0.4,
    end: 0.56,
    damage: 1.5,
    reach: -0.3,
    arc: 0.5,
    sweep: false,
    stamina: 8,
    lunge: 0.4,
    body: true,
    bare: true,
    heavy: true,
  }),
  // Turned side on, the heel driven through at the ribs: it carries people off their line.
  sidekick: move({
    name: 'sidekick',
    clip: 'Punch_Jab',
    act: 'sidekick',
    rate: 1,
    start: 0,
    hit: 0.32,
    chain: 0.58,
    end: 0.8,
    damage: 1.7,
    reach: 0.55,
    arc: 0.4,
    sweep: false,
    stamina: 13,
    lunge: 2.8,
    body: true,
    bare: true,
    heavy: true,
  }),
  // All the way round, the heel arriving last and hardest.
  spinkick: move({
    name: 'spinkick',
    clip: 'Punch_Jab',
    act: 'spinkick',
    rate: 1,
    start: 0,
    hit: 0.44,
    chain: 0.78,
    end: 1.0,
    damage: 2.6,
    reach: 0.4,
    arc: 1.0,
    sweep: true,
    stamina: 20,
    lunge: 2.2,
    body: true,
    bare: true,
    heavy: true,
  }),
  // Both hands for the collar. What it does to them is up to Grapple.
  grab: move({
    name: 'grab',
    clip: 'Punch_Jab',
    act: 'grab',
    rate: 1,
    start: 0,
    hit: 0.18,
    chain: 0.3,
    end: 0.42,
    damage: 0,
    reach: 0,
    arc: 0.5,
    sweep: false,
    stamina: 5,
    lunge: 1.6,
    body: true,
    bare: true,
  }),
  // Holding them there.
  clinch: move({
    name: 'clinch',
    clip: 'Punch_Jab',
    act: 'clinch',
    rate: 1,
    start: 0,
    hit: -1,
    chain: 9,
    end: 9,
    damage: 0,
    reach: 0,
    arc: 0,
    sweep: false,
    stamina: 0,
    lunge: 0,
    body: false,
    bare: true,
    held: true,
  }),
  // Turned in under them and over the hip.
  toss: move({
    name: 'toss',
    clip: 'Punch_Jab',
    act: 'toss',
    rate: 1,
    start: 0,
    hit: 0.42,
    chain: 0.7,
    end: 0.95,
    damage: 2.2,
    reach: 0,
    arc: 0.5,
    sweep: false,
    stamina: 14,
    lunge: 0,
    body: true,
    bare: true,
    heavy: true,
  }),
  // Lifted, arched back, and dropped behind.
  suplex: move({
    name: 'suplex',
    clip: 'Punch_Jab',
    act: 'suplex',
    rate: 1,
    start: 0,
    hit: 0.52,
    chain: 0.85,
    end: 1.15,
    damage: 2.8,
    reach: 0,
    arc: 0.5,
    sweep: false,
    stamina: 20,
    lunge: 0,
    body: true,
    bare: true,
    heavy: true,
  }),
  // Winding up for a critical: the fist drawn back, or the blade over the shoulder.
  coil: move({
    name: 'coil',
    clip: 'Punch_Jab',
    act: 'coil',
    rate: 1,
    start: 0,
    hit: -1,
    chain: 9,
    end: 9,
    damage: 0,
    reach: 0,
    arc: 0,
    sweep: false,
    stamina: 0,
    lunge: 0,
    body: false,
    held: true,
  }),
  raise: move({
    name: 'raise',
    clip: 'Sword_Idle',
    act: 'raise',
    rate: 1,
    start: 0,
    hit: -1,
    chain: 9,
    end: 9,
    damage: 0,
    reach: 0,
    arc: 0,
    sweep: false,
    stamina: 0,
    lunge: 0,
    body: false,
    held: true,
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
/**
 * Ways a run of punches can go. Each new run takes the next, so nobody can learn the one
 * rhythm; a kick thrown into any of them goes on from there.
 */
const FIST_COMBOS: MoveName[][] = [
  ['jab', 'cross', 'hook', 'uppercut'],
  ['jab', 'jab', 'cross', 'elbow'],
  ['cross', 'hook', 'elbow', 'uppercut'],
];
/** Kicks one after another: out in front, side on, round, and all the way round. */
const KICK_COMBO: MoveName[] = ['frontkick', 'sidekick', 'roundhouse', 'spinkick'];
/** Ways to use a sword: each its own chain of blows, pace and weight. */
export interface SwordStyle {
  name: string;
  about: string;
  combo: MoveName[];
  /** What a held and released blow becomes. */
  finisher: MoveName;
  rate: number;
  damage: number;
}
export const STYLES: SwordStyle[] = [
  {
    name: 'Warden',
    about: 'Balanced cuts, there and back',
    combo: ['slash', 'backhand', 'thrust', 'cleave'],
    finisher: 'cleave',
    rate: 1,
    damage: 1,
  },
  {
    name: 'Duelist',
    about: 'Quick, long thrusts',
    combo: ['thrust', 'backhand', 'thrust', 'lunge'],
    finisher: 'lunge',
    rate: 1.2,
    damage: 0.85,
  },
  {
    name: 'Breaker',
    about: 'Slow and heavy, all round you',
    combo: ['cleave', 'chop', 'spin'],
    finisher: 'chop',
    rate: 0.88,
    damage: 1.25,
  },
];
/** Holding the button this long starts winding up (s). */
const HOLD = 0.24;
/** The wind-up: how long the bar is, the part of it to let go in, and when the arms give. */
export const CHARGE = { full: 1.15, perfect: [0.78, 0.97], limit: 1.7 } as const;
/** What a blow let go in that part is worth. */
const CRITICAL = 2.8;
/** A guard raised this short a time before a blow arrives parries it (s). */
const PARRY = 0.24;
/** The guard has to have been down this long for the next raise to count (s). */
const PARRY_REST = 0.35;
/** How long a parry leaves the other side open (s). */
const OPENING = 1.4;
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

/** What someone in a street fight throws as their `n`th blow, what it costs you, and the wait after. */
export function brawlBlow(n: number) {
  if (n % 5 === 4) return { move: MOVES.frontkick, damage: 13, heavy: true, wait: 1.3 };
  if (n % 7 === 5) return { move: MOVES.hook, damage: 12, heavy: true, wait: 1.2 };
  if (n % 3 === 0) return { move: MOVES.cross, damage: 11, heavy: true, wait: 1.15 };
  return { move: MOVES.jab, damage: 7, heavy: false, wait: 0.55 };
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
  /** This blow was let go at the right moment, or into an opening: it lands far harder. */
  critical = false;
  private rate = 1;
  private combo = 0;
  /** Which run of punches this is, and how many kicks have followed one another. */
  private run = -1;
  private kicks = 0;
  private queued: 'blow' | 'kick' | null = null;
  /** Which of STYLES a sword is fought with. */
  style = 0;
  /** Seconds the button has been held, and into the wind-up (null when not winding up). */
  private held = 0;
  charge: number | null = null;
  /** Seconds this guard has been up, or since the last one came down. */
  private raised = 0;
  private lowered = PARRY_REST;
  /** Seconds left of the opening a parry made. */
  opening = 0;
  /** Seconds left of being thrown off by someone else's parry. */
  stunned = 0;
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
  /** The guard went up just now, so a blow arriving would be parried. */
  get parrying() {
    return this.guarding && this.raised < PARRY && this.fresh;
  }
  private fresh = false;
  /** Whether a blow let go this moment would be a critical. */
  get perfect() {
    const { charge } = this;
    return charge !== null && charge >= CHARGE.perfect[0] && charge <= CHARGE.perfect[1];
  }
  /**
   * Follow the attack button: held past the blow it threw, it winds up a heavier one, let
   * go to land. Inside the bright part of the bar it is a critical; too long, and the arms
   * tire. Returns the stamina taken.
   */
  hold(down: boolean, dt: number, weapon: Weapon, stamina: number) {
    if (!down) {
      this.held = 0;
      return this.charge === null ? 0 : this.unleash(weapon, stamina);
    }
    this.held += dt;
    if (this.charge === null) {
      const free = !this.move || (this.struck && this.time >= this.move.chain);
      if (this.held < HOLD || !free || this.rolling || this.guarding || this.stunned) return 0;
      if (stamina < 12) return 0;
      this.move = null;
      this.queued = null;
      this.charge = 0;
      this.count = (this.count + 1) % 1000;
    }
    this.charge += dt;
    this.ready = READY;
    return this.charge > CHARGE.limit ? this.unleash(weapon, stamina) : 0;
  }
  private unleash(weapon: Weapon, stamina: number) {
    const charge = this.charge!,
      perfect = this.perfect;
    this.charge = null;
    this.held = -1e9;
    this.combo = 0;
    const sword = weapon.kind === 'sword';
    const cost = this.start(MOVES[sword ? STYLES[this.style]!.finisher : 'uppercut'], stamina);
    if (sword) this.power *= STYLES[this.style]!.damage;
    this.critical = perfect;
    this.power *= perfect
      ? CRITICAL
      : charge > CHARGE.limit
        ? 0.7
        : 1 + Math.min(1, charge / CHARGE.perfect[0]) * 0.6;
    return cost;
  }
  /** Lose a wind-up: struck, dodging, putting the guard up. */
  private drop() {
    this.charge = null;
    this.held = -1e9;
  }
  /** A blow met by this guard as it went up: nothing gets through, and the other is open. */
  parried() {
    this.opening = OPENING;
    this.ready = READY;
    this.combo = 0;
  }
  /** This fighter's blow was parried: the arms are flung back, open for a moment. */
  rebuffed() {
    this.move = null;
    this.queued = null;
    this.combo = 0;
    this.drop();
    this.stunned = 0.75;
    this.flinch = { clip: 'Hit_Chest', time: 0 };
    this.ready = READY;
  }
  /** Swing a leg: high after a blow that landed its moment, straight out otherwise. */
  kick(stamina: number, flying: boolean) {
    if (this.stunned || this.rolling || stamina < 6) return 0;
    if (this.move && !(this.struck && this.time >= this.move.chain)) {
      this.queued = 'kick';
      return 0;
    }
    // A kick on the end of punches goes straight to the big ones.
    const { move } = this;
    if (!move) this.kicks = 0;
    else if (!move.act?.endsWith('kick')) this.kicks = this.combo > 1 ? 2 : 1;
    this.drop();
    this.combo = 0;
    if (flying) return this.start(MOVES.flykick, stamina);
    return this.start(MOVES[KICK_COMBO[this.kicks++ % KICK_COMBO.length]!], stamina);
  }
  /** Out of a jump: the blade comes down with the body, or a boot goes first. */
  leap(weapon: Weapon, stamina: number) {
    if (this.move || this.stunned) return 0;
    this.drop();
    this.combo = 0;
    return this.start(MOVES[weapon.kind === 'sword' ? 'plunge' : 'flykick'], stamina);
  }
  /**
   * Press the attack button. Starts the next blow of the combo now when free, or
   * queues it to follow the current one.
   */
  attack(weapon: Weapon, stamina: number) {
    if (this.stunned) return null;
    if (this.move) {
      if (!this.rolling) this.queued = 'blow';
      return null;
    }
    return this.begin(weapon, stamina);
  }
  private begin(weapon: Weapon, stamina: number) {
    const sword = weapon.kind === 'sword';
    if (this.opening) {
      // Into the opening before they can close it.
      this.opening = 0;
      this.combo = 0;
      const cost = this.start(MOVES[sword ? 'riposte' : 'uppercut'], stamina);
      this.critical = true;
      if (!sword) this.power *= 1.5;
      return cost;
    }
    const style = STYLES[this.style]!;
    if (!sword && !this.combo) this.run = (this.run + 1) % FIST_COMBOS.length;
    const combo = sword ? style.combo : FIST_COMBOS[this.run]!;
    const name = combo[this.combo % combo.length]!;
    this.combo = (this.combo + 1) % combo.length;
    const cost = this.start(MOVES[name], stamina);
    if (sword) {
      this.rate *= style.rate;
      this.power *= style.damage;
    }
    return cost;
  }
  /** Start a move; returns the stamina it takes. */
  start(move: MeleeMove, stamina: number) {
    const tired = stamina < move.stamina;
    this.move = move;
    this.time = move.start;
    this.rate = move.rate * (tired ? 0.8 : 1);
    this.power = tired ? 0.6 : 1;
    this.struck = this.swished = false;
    this.critical = false;
    this.queued = null;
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
    this.drop();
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
    this.opening = Math.max(0, this.opening - dt);
    this.stunned = Math.max(0, this.stunned - dt);
    if (this.guarding) {
      if (!this.raised) this.fresh = this.lowered >= PARRY_REST;
      this.raised += dt;
      this.lowered = 0;
      if (this.charge !== null) this.drop();
    } else {
      this.raised = 0;
      this.lowered += dt;
    }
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
      const next = this.queued;
      if (next === 'kick') spend(this.kick(stamina, false));
      else {
        this.move = null;
        spend(this.begin(weapon, stamina));
      }
    } else if (this.time >= move.end) {
      this.move = null;
      this.queued = null;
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
    this.drop();
    if (this.move && !this.rolling && !this.struck) {
      this.move = null;
      this.queued = null;
      this.combo = 0;
    }
    if (!this.move) this.flinch = { clip, time: 0 };
    this.ready = READY;
  }
  /** Stop everything: dying, getting into a car, a new weapon. */
  reset() {
    this.move = null;
    this.queued = null;
    this.combo = 0;
    this.guarding = false;
    this.critical = false;
    this.drop();
    this.opening = this.stunned = 0;
    this.flinch = null;
    this.hitStop = 0;
  }
  /** The move as other players need it: its name, its count and how far through it is. */
  snapshot(weapon?: Weapon) {
    if (this.charge !== null)
      return {
        name: weapon?.kind === 'sword' ? 'raise' : 'coil',
        n: this.count,
        at: this.charge,
      };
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
    if (this.move?.held && !sent) this.move = null;
    // Over, or they walked out of its recovery.
    if (this.move && (this.time >= this.move.end || (!sent && this.time >= this.move.chain)))
      this.move = null;
  }
}

/** What the animator needs to draw a move at a moment of it. */
export interface MovePose {
  clip: string;
  time: number;
  body: boolean;
  point?: boolean | undefined;
  act?: ActName | undefined;
  /** How far through the coded pose, 0 to 1, landing at HIT_AT. */
  at?: number;
}
/** How `move` looks `time` seconds in: for the player, others, and people who fight back. */
export function movePose(move: MeleeMove, time: number): MovePose {
  const pose: MovePose = {
    clip: move.clip,
    time: move.from === undefined ? time : Math.max(0, move.from - time),
    body: move.body,
    point: move.point,
  };
  if (!move.act) return pose;
  pose.act = move.act;
  // The legs' and body's clip stands still under the coded limbs.
  pose.time = move.clip === 'Punch_Jab' ? 0.05 : 0.2;
  pose.at = move.held
    ? Math.min(1, time / CHARGE.perfect[0])
    : time < move.hit
      ? (time / move.hit) * HIT_AT
      : HIT_AT + ((time - move.hit) / (move.end - move.hit)) * (1 - HIT_AT);
  return pose;
}
/** Moves on somebody held, or reaching for them: Grapple says what these do. */
export const HOLDS: ReadonlySet<string> = new Set(['grab', 'clinch', 'knee', 'toss', 'suplex']);
