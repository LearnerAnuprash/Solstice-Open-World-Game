// The Dragon's Pearl in Lantern City: the places both the crew's mission
// (server/missions/lantern.ts) and the errand someone playing alone can run go by.
import { fairAt } from './fair.ts';

export const PEARL_START = fairAt(-12, -98);
/** The ring in the north square where the dragon dances. */
export const PEARL_RING = fairAt(66, -108);
/** The four garden lanterns round the pond, and the line of the poem that means each. */
export const LANTERNS = [
  { ...fairAt(-74, -99), label: 'Plum lantern', verse: 'what flowers in the snow' },
  { ...fairAt(-16, -99), label: 'Moon lantern', verse: 'what grows and wanes each month' },
  { ...fairAt(-16, -134), label: 'Crane lantern', verse: 'what sleeps on one leg' },
  { ...fairAt(-74, -134), label: 'River lantern', verse: 'what runs and has no feet' },
] as const;
/** Where the thieves went. `up` is the floor over the fair's ground. */
export const CLUES = [
  { ...fairAt(-45, -114.6), up: 0.62, radius: 1.8, label: 'The pearl house' },
  { ...fairAt(170, -79), up: 0, radius: 2.2, label: 'Temple court' },
  { ...fairAt(197, 54), up: 0, radius: 2.2, label: 'Drum tower' },
] as const;

/** Alone: what it pays, and the time there is for each part (s). */
export const ERRAND = Object.freeze({
  cash: 800,
  xp: 150,
  mistakes: 3,
  light: 1.2,
  search: 2.5,
  seconds: 330,
  drums: 42,
  /** Where the thief lets go of the pearl: just inside the main gate. */
  dropped: fairAt(-82, 3),
});

/** The four lanterns in an order of their own, drawn with `random`. */
export function poemOrder(random: () => number) {
  const order = LANTERNS.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
export const poemOf = (order: readonly number[]) => {
  const [a, b, c, d] = order.map((i) => LANTERNS[i]!.verse);
  return `First ${a}, then ${b}. After it ${c}, and last ${d}`;
};
export interface Lighting {
  /** How many of the order are lit. */
  lit: number;
  mistakes: number;
}
/** Light lantern `i`: the next of the poem, one already lit, or a mistake that puts all out. */
export function light(so: Lighting, order: readonly number[], i: number): Lighting {
  if (order.slice(0, so.lit).includes(i)) return so;
  if (order[so.lit] === i) return { ...so, lit: so.lit + 1 };
  return { lit: 0, mistakes: so.mistakes + 1 };
}

/** What Mei says over the radio along the way. */
export const MEI_SAYS = {
  begin: 'Light them in its order, and the pearl house opens.',
  wrong: 'No. They have all gone out. Listen to the poem again.',
  open: 'The door is open. Search the pearl house.',
  trail: 'They ran through the temple court, and somebody heard them by the drum tower.',
  dropped: 'Somebody just ran for the main gate, and dropped something round. Go!',
  run: 'Is it whole? Run, before the drums stop!',
  dance: 'Look at it go. Stay a moment. You have earned this one.',
} as const;
