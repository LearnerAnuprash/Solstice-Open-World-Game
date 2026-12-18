import { DAY } from '../../shared/protocol.js';
import type { Atmosphere } from './types.js';

/**
 * What the sky looks like through the day: key moments, blended in between. Night turns
 * to dawn around sunrise and dusk turns to night around sunset (each blend centered on
 * them), so the city looks like night for the 35% of the day between sunset and sunrise.
 */
const KEYS: readonly (readonly [hour: number, look: Atmosphere])[] = [
  [DAY.sunrise - 0.7, 'night'],
  [DAY.sunrise + 0.7, 'sunset'],
  [DAY.sunrise + 2.2, 'day'],
  [DAY.sunset - 2.2, 'day'],
  [DAY.sunset - 0.7, 'sunset'],
  [DAY.sunset + 0.7, 'night'],
];

/** Where the solo clock jumps when a time of day is picked in Settings. */
export const PHASE_HOURS: Readonly<Record<Atmosphere, number>> = Object.freeze({
  day: 12,
  sunset: DAY.sunset - 1.3,
  night: 0,
});

export interface Daylight {
  /** The two looks being blended, and how far it has gone from `from` to `to` (0 to 1). */
  from: Atmosphere;
  to: Atmosphere;
  blend: number;
  /** The nearer of the two: what lamps, headlights and the settings go by. */
  phase: Atmosphere;
  /** How much of the night look is in it (0 to 1). */
  night: number;
}

/** The look of the sky at a game hour (0 up to 24). */
export function daylight(hour: number): Daylight {
  const h = ((hour % 24) + 24) % 24;
  const next = KEYS.findIndex(([at]) => at > h);
  // From the last key round midnight to the first, it is night throughout.
  if (next <= 0) return { from: 'night', to: 'night', blend: 0, phase: 'night', night: 1 };
  const [start, from] = KEYS[next - 1];
  const [end, to] = KEYS[next];
  const t = (h - start) / (end - start);
  const blend = t * t * (3 - 2 * t);
  return {
    from,
    to,
    blend,
    phase: blend < 0.5 ? from : to,
    night: (from === 'night' ? 1 - blend : 0) + (to === 'night' ? blend : 0),
  };
}

/** A game hour as a 24-hour clock reads it: 14:05. */
export function clockText(hour: number) {
  const minutes = Math.floor((((hour % 24) + 24) % 24) * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
