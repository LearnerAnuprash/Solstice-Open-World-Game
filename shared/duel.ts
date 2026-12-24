// The Tidewater Ring: a sword fight between two to four players, on the beach by Ocean
// Drive. The server keeps the score; both sides share the ring and the rules.

export const RING = Object.freeze({ x: -641, z: 300, radius: 9.5 });
/** Outside the rope for this long loses the round (s). */
export const OUTSIDE_LIMIT = 3;
/** From being put in place to the first blow, how long a round lasts, and the rest after (s). */
export const EN_GARDE = 5,
  ROUND_SECONDS = 75,
  REST = 5;
export const PURSE_PER_FIGHTER = 750;
/** The sword everyone is lent (its slot in WEAPONS), so nobody brings a better one. */
export const RING_SWORD = 7;

export type RuleId = 'classic' | 'glass' | 'masters';
export interface Rule {
  id: RuleId;
  name: string;
  detail: string;
}
/** The rules change from round to round. */
export const RULES: readonly Rule[] = [
  { id: 'classic', name: 'CLASSIC', detail: 'Last one standing takes the round' },
  { id: 'glass', name: 'GLASS BLADES', detail: 'Every blow cuts twice as deep' },
  { id: 'masters', name: 'MASTERS', detail: 'Only heavy blows, ripostes and leaps truly bite' },
];
export const ruleOf = (round: number) => RULES[(round - 1) % RULES.length]!;
/** At or above this a blow was wound up, countered or came from the air. */
export const HEAVY_BLOW = 100;
/** Ring swords are blunt: a round is won with half a dozen good blows, not two. */
export function ruleDamage(rule: RuleId, damage: number) {
  if (rule === 'glass') return damage * 1.1;
  if (rule === 'masters') return damage * (damage < HEAVY_BLOW ? 0.18 : 0.7);
  return damage * 0.55;
}

/** Rounds to win: three between two, two when there are more. */
export const roundsToWin = (fighters: number) => (fighters > 2 ? 2 : 3);

/** Where each fighter stands at the start of a round, facing the middle. */
export function duelMark(slot: number, count: number) {
  const a = (slot / count) * Math.PI * 2 + Math.PI / 2;
  const x = Math.cos(a),
    z = Math.sin(a);
  return { x: RING.x + x * 4.2, z: RING.z + z * 4.2, angle: Math.atan2(x, z) };
}
export const outside = (p: { x: number; z: number }, by = 0) =>
  Math.hypot(p.x - RING.x, p.z - RING.z) > RING.radius + by;

export interface FighterState {
  id: string;
  name: string;
  slot: number;
  health: number;
  wins: number;
  /** Beaten this round. */
  down: boolean;
  /** Left the fight for good. */
  gone: boolean;
}
export interface DuelState {
  round: number;
  rule: RuleId;
  /** Rounds that win it. */
  need: number;
  purse: number;
  /** When the round starts and ends, on the world clock. */
  go: number;
  ends: number;
  /** Once a round is decided: who took it (null for nobody), until the next. */
  over: { winner: string | null; until: number } | null;
  fighters: FighterState[];
}

/** What a fighter's own game says of them. */
export interface Report {
  id: string;
  name: string;
  x: number;
  z: number;
  health: number;
  dead: boolean;
}

/**
 * The referee. Fighters' own games work out what each blow does to them (a guard may turn
 * it), so a round is judged by the health they report. The server runs one for a crew, and
 * the game itself one for a practice bout.
 */
interface Fighter extends FighterState {
  /** When they stepped over the rope, on the world clock. */
  left: number | null;
}

export class Duel {
  readonly fighters: Fighter[];
  readonly need: number;
  readonly purse: number;
  private round = 0;
  private go = 0;
  private ends = 0;
  private over: DuelState['over'] = null;
  /** Who won it all, once someone has. */
  champion: Fighter | null = null;
  constructor(crew: readonly Report[], clock: number) {
    this.fighters = crew.map(({ id, name }, slot) => ({
      id,
      name,
      slot,
      health: 100,
      wins: 0,
      down: false,
      gone: false,
      left: null,
    }));
    this.need = roundsToWin(crew.length);
    this.purse = crew.length * PURSE_PER_FIGHTER;
    this.begin(clock);
  }
  private begin(clock: number) {
    this.round++;
    this.go = clock + EN_GARDE;
    this.ends = this.go + ROUND_SECONDS;
    this.over = null;
    for (const f of this.fighters) Object.assign(f, { health: 100, down: false, left: null });
  }
  private live(clock: number) {
    return !this.over && !this.champion && clock >= this.go;
  }
  private in(id: string) {
    return this.fighters.find((f) => f.id === id && !f.gone);
  }
  has(id: string) {
    return !!this.in(id);
  }
  /** What a blow between two fighters is worth by this round's rule; null when none counts. */
  blow(from: string, to: string, damage: number, clock: number) {
    const a = this.in(from),
      b = this.in(to);
    if (!this.live(clock) || !a || !b || a.down || b.down) return null;
    return ruleDamage(ruleOf(this.round).id, damage);
  }
  /** A fighter reported in; true when that decides something. */
  report(member: Report, clock: number) {
    const f = this.in(member.id);
    // Until the start, reports may still be from before everyone was healed.
    if (!f || f.down || clock < this.go + 0.3 || !this.live(clock)) return false;
    f.health = Math.max(0, Math.min(100, member.health));
    if (!outside(member, 0.6)) f.left = null;
    else f.left ??= clock;
    if (f.health > 0 && !member.dead && (f.left === null || clock - f.left < OUTSIDE_LIMIT))
      return false;
    f.down = true;
    f.health = 0;
    this.settle(clock);
    return true;
  }
  /** Twice a second: the clock, and whoever has left. True when anything changed. */
  tick(crew: readonly Report[], clock: number) {
    let changed = false;
    for (const f of this.fighters)
      if (!f.gone && !crew.some((m) => m.id === f.id)) f.gone = f.down = changed = true;
    if (this.champion) return changed;
    const staying = this.fighters.filter((f) => !f.gone);
    if (staying.length < 2) {
      this.champion = staying[0] ?? null;
      return true;
    }
    if (this.over) {
      if (clock < this.over.until) return changed;
      this.begin(clock);
      return true;
    }
    if (changed) this.settle(clock);
    if (!this.over && clock >= this.ends) {
      // Time: whoever is in the best shape, if anyone is.
      const [best, next] = staying.filter((f) => !f.down).sort((a, b) => b.health - a.health);
      this.decide(best && (!next || best.health > next.health) ? best : null, clock);
      return true;
    }
    return changed;
  }
  private settle(clock: number) {
    const up = this.fighters.filter((f) => !f.down && !f.gone);
    if (up.length <= 1) this.decide(up[0] ?? null, clock);
  }
  private decide(winner: Fighter | null, clock: number) {
    if (winner) winner.wins++;
    this.over = { winner: winner?.id ?? null, until: clock + REST };
    if (winner && winner.wins >= this.need) this.champion = winner;
  }
  get score() {
    return [...this.fighters].sort((a, b) => b.wins - a.wins);
  }
  state(): DuelState {
    return {
      round: this.round,
      rule: ruleOf(this.round).id,
      need: this.need,
      purse: this.purse,
      go: this.go,
      ends: this.ends,
      over: this.over,
      fighters: this.fighters.map(({ left: _left, ...f }) => ({
        ...f,
        health: Math.round(f.health),
      })),
    };
  }
}
