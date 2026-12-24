/**
 * What the police answer with at each wanted level, for the player's game (which runs the
 * chase) and for everyone who watches it. Snapshots name vehicles and officers by their
 * place in these lists, so new entries go at the end. Free of imports, like protocol.ts.
 */
export const POLICE_KINDS = [
  'police',
  'policebike',
  'interceptor',
  'swat',
  'panzer',
  'policeheli',
  'policejet',
] as const;
export type PoliceKind = (typeof POLICE_KINDS)[number];
/** The ones that fly: `AirPursuit` runs them, not the chase on the ground. */
export type PoliceFlyer = 'policeheli' | 'policejet';
export type PoliceDriver = Exclude<PoliceKind, PoliceFlyer>;
export const policeFlies = (kind: string): kind is PoliceFlyer =>
  kind === 'policeheli' || kind === 'policejet';
export const isPolice = (kind: string): kind is PoliceKind =>
  (POLICE_KINDS as readonly string[]).includes(kind);

export interface OfficerKit {
  /** The slot in WEAPONS they carry. */
  carries: number;
  /** A key of UNIFORMS. */
  uniform: 'police' | 'rider' | 'tactical';
  health: number;
  /** Rounds in a burst, the seconds between them, and the rest before the next burst. */
  burst: number;
  gap: number;
  rest: number;
  /** Damage of a round that hits, and how far they shoot (m). */
  damage: number;
  range: number;
}
/** How officers come equipped. */
export const OFFICER_KITS: readonly OfficerKit[] = [
  // Patrol: a pistol.
  {
    carries: 1,
    uniform: 'police',
    health: 120,
    burst: 1,
    gap: 0,
    rest: 0.75,
    damage: 8,
    range: 42,
  },
  // Patrol, once shots have been fired: a submachine gun out of the boot.
  {
    carries: 4,
    uniform: 'police',
    health: 120,
    burst: 4,
    gap: 0.09,
    rest: 1.1,
    damage: 4,
    range: 40,
  },
  // A motorcycle officer.
  {
    carries: 1,
    uniform: 'rider',
    health: 130,
    burst: 2,
    gap: 0.22,
    rest: 0.9,
    damage: 8,
    range: 42,
  },
  // The tactical team: body armor, rifles and a shotgun for close quarters.
  {
    carries: 2,
    uniform: 'tactical',
    health: 220,
    burst: 3,
    gap: 0.11,
    rest: 1.1,
    damage: 7,
    range: 60,
  },
  {
    carries: 3,
    uniform: 'tactical',
    health: 240,
    burst: 1,
    gap: 0,
    rest: 1.2,
    damage: 20,
    range: 20,
  },
];

interface Crewed {
  /** Top speed on a chase (m/s). */
  pace: number;
  /** How quickly it gets there. */
  pull: number;
}
export const PURSUIT: Record<PoliceDriver, Crewed> = {
  police: { pace: 34, pull: 1.6 },
  policebike: { pace: 50, pull: 2.4 },
  interceptor: { pace: 54, pull: 2.2 },
  swat: { pace: 29, pull: 1.3 },
  panzer: { pace: 15, pull: 0.8 },
};
/** Who gets out of it, as places in OFFICER_KITS. */
export function crewOf(kind: PoliceDriver, level: number): readonly number[] {
  if (kind === 'swat') return [3, 3, 4, 3];
  // They only leave it when somebody else takes it.
  if (kind === 'panzer') return [3, 3];
  if (kind === 'policebike') return [2];
  if (kind === 'interceptor') return [1, 1];
  return level >= 3 ? [1, 0] : [0, 0];
}
const RESPONSE: readonly (readonly PoliceDriver[])[] = [
  [],
  ['police'],
  ['police', 'policebike'],
  ['police', 'policebike', 'interceptor'],
  ['police', 'policebike', 'interceptor', 'swat'],
  ['interceptor', 'panzer', 'policebike', 'swat', 'interceptor'],
];
/**
 * Whoever holds out at five stars meets more of them: one step of `heat` for every
 * HEAT_STEP seconds, up to MOST_HEAT.
 */
export const HEAT_STEP = 60,
  MOST_HEAT = 4;
const REINFORCEMENTS: readonly PoliceDriver[] = ['swat', 'interceptor', 'swat'];
/** What is sent at a wanted level, the first to come first. */
export const response = (level: number, heat = 0): readonly PoliceDriver[] => {
  const sent = RESPONSE[Math.max(0, Math.min(5, Math.floor(level)))]!;
  return level >= 5 && heat ? [...sent, ...REINFORCEMENTS.slice(0, heat)] : sent;
};
/**
 * How many helicopters and jets hunt someone who has taken to the air, and how many
 * helicopters look for someone still on the ground.
 */
export function airResponse(level: number, heat: number, flying: boolean) {
  if (!flying)
    return { policeheli: level >= 5 && heat >= 2 ? 2 : level >= 4 ? 1 : 0, policejet: 0 };
  return {
    policeheli: level <= 0 ? 0 : level === 1 ? 1 : level >= 5 && heat >= 1 ? 3 : 2,
    policejet: level < 3 ? 0 : level < 5 ? 1 : heat >= 3 ? 3 : 2,
  };
}
/** Of what is wanted, the first that is not already on its way. */
export function missing(level: number, active: readonly string[], heat = 0) {
  const left = [...active];
  for (const kind of response(level, heat)) {
    const at = left.indexOf(kind);
    if (at < 0) return kind;
    left.splice(at, 1);
  }
  return null;
}
