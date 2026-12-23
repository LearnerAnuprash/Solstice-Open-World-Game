/**
 * What the police answer with at each wanted level, for the player's game (which runs the
 * chase) and for everyone who watches it. Snapshots name vehicles and officers by their
 * place in these lists, so new entries go at the end. Free of imports, like protocol.ts.
 */
export const POLICE_KINDS = ['police', 'policebike', 'interceptor', 'swat', 'panzer'] as const;
export type PoliceKind = (typeof POLICE_KINDS)[number];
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
export const PURSUIT: Record<PoliceKind, Crewed> = {
  police: { pace: 34, pull: 1.6 },
  policebike: { pace: 50, pull: 2.4 },
  interceptor: { pace: 54, pull: 2.2 },
  swat: { pace: 29, pull: 1.3 },
  panzer: { pace: 15, pull: 0.8 },
};
/** Who gets out of it, as places in OFFICER_KITS. */
export function crewOf(kind: PoliceKind, level: number): readonly number[] {
  if (kind === 'swat') return [3, 3, 4, 3];
  // They only leave it when somebody else takes it.
  if (kind === 'panzer') return [3, 3];
  if (kind === 'policebike') return [2];
  if (kind === 'interceptor') return [1, 1];
  return level >= 3 ? [1, 0] : [0, 0];
}
const RESPONSE: readonly (readonly PoliceKind[])[] = [
  [],
  ['police'],
  ['police', 'policebike'],
  ['police', 'policebike', 'interceptor'],
  ['police', 'policebike', 'interceptor', 'swat'],
  ['interceptor', 'panzer', 'policebike', 'swat', 'interceptor'],
];
/** What is sent at a wanted level, the first to come first. */
export const response = (level: number) => RESPONSE[Math.max(0, Math.min(5, Math.floor(level)))]!;
/** Of what is wanted, the first that is not already on its way. */
export function missing(level: number, active: readonly string[]) {
  const left = [...active];
  for (const kind of response(level)) {
    const at = left.indexOf(kind);
    if (at < 0) return kind;
    left.splice(at, 1);
  }
  return null;
}
