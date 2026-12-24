// The hunt out on the southern savanna: the crew mission (server/missions/hunt.ts) and the
// contract someone playing alone can take at the same marker.
import type { WildKind } from './wildlife.ts';

export const HUNT_START = Object.freeze({ x: 1930, z: 1264 });
/** The coat of the lion that has to go. */
export const OLD_SCAR = 'dark';
export const CONTRACT = Object.freeze({
  deer: 3,
  herd: Object.freeze({ x: 1734, z: 1446 }),
  pride: Object.freeze({ x: 1930, z: 1656 }),
  /** Alone: what it pays, and the time there is for it (s). */
  cash: 2000,
  xp: 250,
  seconds: 15 * 60,
});
export interface Tally {
  deer: number;
  scar: boolean;
}
/** Count an animal brought down toward the contract. */
export function tally(so: Tally, beast: { kind: WildKind; coat: string }): Tally {
  if (beast.kind === 'deer') return { ...so, deer: Math.min(CONTRACT.deer, so.deer + 1) };
  if (beast.kind === 'lion' && beast.coat === OLD_SCAR && so.deer >= CONTRACT.deer)
    return { ...so, scar: true };
  return so;
}
