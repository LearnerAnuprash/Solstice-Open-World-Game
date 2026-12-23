// What missions at Bay City International need to know about its buildings.
import { AIRPORT } from '../../shared/airport.ts';
import type { Wall } from '../../shared/npcs.ts';

const { terminal, tower, hangars, elevation } = AIRPORT;
export const GROUND = elevation;
/** The terminal's roof and the control tower's balcony. */
export const TERMINAL_ROOF = 13.8,
  BALCONY = 35.8;
/** The walls gunmen on the airfield go round: the terminal, the tower, and open hangars. */
export const AIRPORT_WALLS: readonly Wall[] = [
  [terminal.minX, terminal.maxX, terminal.minZ, terminal.maxZ],
  [tower.x - 6.5, tower.x + 6.5, tower.z - 6.5, tower.z + 6.5],
  ...hangars.flatMap(({ x, z, width, depth }): Wall[] => [
    [x + depth / 2 - 0.4, x + depth / 2 + 0.4, z - width / 2, z + width / 2],
    [x - depth / 2, x + depth / 2, z - width / 2 - 0.4, z - width / 2 + 0.4],
    [x - depth / 2, x + depth / 2, z + width / 2 - 0.4, z + width / 2 + 0.4],
  ]),
];
