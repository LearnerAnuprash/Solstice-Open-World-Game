/**
 * The horses of the countryside: where each stands, its coat, and what it costs to call it
 * your own. Anyone may ride a horse nobody owns; an owned one takes only its owner at the
 * reins. No imports, so Node (server) and Vite (client) can both load it as-is.
 */
export const HORSE_PRICE = 2_500;
export interface HorseSpec {
  /** Stable id, kept by the server with the owner. */
  id: string;
  name: string;
  /** Its coat's place in HORSE_COATS (src/entities/animals/Coats.ts); its vehicle's color. */
  coat: number;
  x: number;
  z: number;
  angle: number;
}
const herd: readonly (readonly [string, number, number, number, number])[] = [
  // Golden Meadows.
  ['Copper', 1, 862, 620, 0.7],
  ['Duchess', 3, 876, 648, 2.2],
  ['Domino', 6, 862, 676, -1.1],
  // The southern farm.
  ['Bramble', 0, 282, 1160, 0.4],
  ['Silver', 4, 310, 1160, -2.4],
  // The farm by the coast.
  ['Midnight', 2, -350, 852, 1.6],
  ['Sandy', 5, -350, 880, -0.6],
  // Above Solstice Heights.
  ['Juniper', 0, 1140, 190, 1.9],
  ['Pearl', 7, 1168, 204, -1.4],
  // Pine Hollow and Sundust Village.
  ['Ash', 4, 1072, -906, 2.7],
  ['Rusty', 1, 1086, -878, 0.2],
  ['Dakota', 6, 1694, 966, -2],
];
export const HORSES: readonly HorseSpec[] = Object.freeze(
  herd.map(([name, coat, x, z, angle], i) =>
    Object.freeze({ id: `horse-${i + 1}`, name, coat, x, z, angle }),
  ),
);
export const horseById = (id: unknown) => HORSES.find((horse) => horse.id === id) ?? null;
/** The first horse's id among the city's parked vehicles; the rest follow in order. */
export const HORSE_CARS_FROM = 700;
/** The horse a street vehicle's id belongs to, if it is one. */
export const horseOfCar = (source: number | null | undefined) =>
  source == null ? null : (HORSES[source - HORSE_CARS_FROM] ?? null);
/** Who owns which horse (by player name). */
export interface HorseOwner {
  horse: string;
  owner: string;
}
