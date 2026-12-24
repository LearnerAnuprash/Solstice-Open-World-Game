// Teams: a crew registers under a name before its first mission, and works through the
// missions rather than running the best-paid one over and over.
import type { CrewMission } from './protocol.ts';

/** What someone who has done a mission this round is still paid for helping with it. */
export const REPEAT_SHARE = 0.25;
/** Every mission passed in a row adds this much to the team's pay, up to the limit. */
export const CHAIN_STEP = 0.1,
  CHAIN_LIMIT = 0.5;
/** For each member who finishes a whole round of missions. */
export const ROUND_BONUS = 5000;

export const TEAM_NAME = { min: 3, max: 20 };

/** A name as it will be shown, or null when it will not do. */
export function teamName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name.length < TEAM_NAME.min || name.length > TEAM_NAME.max) return null;
  return /^[\p{L}\p{N}][\p{L}\p{N} '.&-]*$/u.test(name) ? name : null;
}

export const chainBonus = (chain: number) => Math.min(CHAIN_LIMIT, Math.max(0, chain) * CHAIN_STEP);

/** Contests are between the members themselves: they can be run again, for less. */
export const isContest = (mission: Pick<CrewMission, 'race' | 'duel'>) =>
  !!mission.race || !!mission.duel;

type Card = Pick<CrewMission, 'id' | 'crew' | 'race' | 'duel'>;
/** The missions a team of this size can take on. */
export const openTo = <M extends Card>(missions: readonly M[], size: number) =>
  missions.filter((m) => m.crew <= size);

/**
 * Whether the team may start this mission now. One that everybody in it has already done
 * this round waits until the rest are done.
 */
export const startable = (mission: Card, tours: readonly (readonly string[])[]) =>
  isContest(mission) || tours.some((tour) => !tour.includes(mission.id));

/** A member's pay for a mission, as a share of what it is worth. */
export const payShare = (mission: Card, tour: readonly string[], chain: number) =>
  tour.includes(mission.id) ? REPEAT_SHARE : 1 + (isContest(mission) ? 0 : chainBonus(chain));

/** Is every mission a team of this size can run behind this member? */
export const roundDone = (missions: readonly Card[], size: number, tour: readonly string[]) =>
  openTo(missions, size).every((m) => tour.includes(m.id));

/** What a team that has not thought of a name is offered. */
export const TEAM_IDEAS = [
  'Harbour Herons',
  'Night Tide',
  'Copper Foxes',
  'The Long Shift',
  'Saltwater Six',
  'Paper Lanterns',
  'Dust & Chrome',
  'Kestrel Club',
  'The Late Ferry',
  'Red Mesa Riders',
];
