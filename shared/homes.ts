/**
 * Solstice Heights: the suburb east of downtown where players buy homes. Its land is
 * flattened and kept clear for them. This module has no imports so Node (server) and Vite
 * (client) can both load it as-is.
 */
export const SUBURB = Object.freeze({
  name: 'SOLSTICE HEIGHTS',
  x: 830,
  z: 140,
  /** Ground level of the flattened neighborhood. */
  elevation: 0,
  /** Fully flat within this radius, blending back to the hills by `blend`. */
  radius: 205,
  blend: 300,
  /** The avenue runs east from the city's 140 street. */
  street: { z: 140, fromX: 574, toX: 1015 },
});

/** What a house costs. */
export const HOME_PRICE = 50_000;
/** A house's lot (m): its width along the avenue and its depth back from it. */
export const HOME_LOT = Object.freeze({ width: 19.64, depth: 38.16 });

export interface HomeLot {
  /** Stable id, kept by the server with the owner. */
  id: string;
  /** The house number on the avenue: even on the north side, odd on the south. */
  number: number;
  /** The lot's center. */
  x: number;
  z: number;
  /** Which way the front faces in z, toward the avenue. */
  facing: 1 | -1;
}
/** Sixteen houses for sale, eight each side of the avenue, fronts toward it. */
export const HOMES: readonly HomeLot[] = Object.freeze(
  Array.from({ length: 16 }, (_, i) => {
    const north = i < 8,
      k = i % 8;
    return Object.freeze({
      id: `heights-${i + 1}`,
      number: (north ? 2 : 1) + k * 2,
      x: 640 + k * 42,
      z: SUBURB.street.z + (north ? -1 : 1) * (8 + HOME_LOT.depth / 2),
      facing: north ? 1 : -1,
    } as HomeLot);
  }),
);
export const homeById = (id: unknown) => HOMES.find((home) => home.id === id) ?? null;

/** Who owns which house (by player name). */
export interface HomeOwner {
  lot: string;
  owner: string;
}
