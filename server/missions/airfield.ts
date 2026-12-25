// What missions at Bay City International need to know about its buildings.
import { AIRPORT, DESERT_STRIP, FREIGHT, FREIGHT_SIZE } from '../../shared/airport.ts';
import type { Wall } from '../../shared/npcs.ts';

const { terminal, tower, hangars, elevation } = AIRPORT;
export const GROUND = elevation;
/** The terminal's roof and the control tower's balcony. */
export const TERMINAL_ROOF = 13.8,
  BALCONY = 35.8;
/** At the desert strip: low stacks of crates, and the shelter's back wall and stores. */
export const STRIP_WALLS: readonly Wall[] = [
  ...DESERT_STRIP.stores.map(({ x, z }): Wall => [x - 1.2, x + 1.2, z - 0.6, z + 0.6, true]),
  ...DESERT_STRIP.shelter.map(({ x, z, w, d, low = false }): Wall => [
    x - w / 2,
    x + w / 2,
    z - d / 2,
    z + d / 2,
    low,
  ]),
];
/** The walls gunmen on the airfield go round: the terminal, the tower, open hangars, the freight, and the stores at the desert strip. */
export const AIRPORT_WALLS: readonly Wall[] = [
  [terminal.minX, terminal.maxX, terminal.minZ, terminal.maxZ],
  [tower.x - 6.5, tower.x + 6.5, tower.z - 6.5, tower.z + 6.5],
  ...hangars.flatMap(({ x, z, width, depth }): Wall[] => [
    [x + depth / 2 - 0.4, x + depth / 2 + 0.4, z - width / 2, z + width / 2],
    [x - depth / 2, x + depth / 2, z - width / 2 - 0.4, z - width / 2 + 0.4],
    [x - depth / 2, x + depth / 2, z + width / 2 - 0.4, z + width / 2 + 0.4],
  ]),
  ...FREIGHT.map(({ x, z, low = false }): Wall => {
    const w = FREIGHT_SIZE.x / 2,
      d = FREIGHT_SIZE.z / 2;
    return [x - w, x + w, z - d, z + d, low];
  }),
  ...STRIP_WALLS,
];
