/**
 * Solstice Heights: the suburb east of downtown where players' homes will be sold. Its
 * land is flattened and kept clear for them. This module has no imports so Node (server)
 * and Vite (client) can both load it as-is.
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
