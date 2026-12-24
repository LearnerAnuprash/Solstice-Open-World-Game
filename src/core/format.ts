/** How the game writes numbers, money and names for players: one place for every screen. */

/** Building a number format is slow; every screen shares this one. */
const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** A whole number with thousands separators: 12,500. */
export const count = (value: number) => WHOLE.format(Math.round(value));

/** Money as players see it: $12,500, or −$40 when negative. */
export const dollars = (amount: number) =>
  `${amount < 0 ? '−' : ''}$${WHOLE.format(Math.abs(Math.round(amount)))}`;

/** What a crew mission pays: everyone in it, or in a race only its winner. */
export const missionPay = (mission: { reward: number; race?: boolean; duel?: boolean }) =>
  mission.race || mission.duel
    ? `${dollars(mission.reward)} a ${mission.race ? 'driver' : 'fighter'}, winner takes all`
    : `${dollars(mission.reward)} each`;

/** Seconds as a countdown: 1:05. */
export function countdown(seconds: number) {
  const time = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
}

/** "BAY CITY BANK" → "Bay City Bank". */
export const titleCase = (text: string) =>
  text
    .toLowerCase()
    .replace(
      /(^|\s)(\p{Ll})/gu,
      (_, space: string, letter: string) => space + letter.toUpperCase(),
    );
