import type { City } from './City.js';
import { InteriorBuilder } from './Interiors.js';
import { SUBURB } from '../../shared/homes.js';
import { buildHomes } from './Homes.js';

/**
 * Solstice Heights: the avenue east of downtown where players buy homes, behind its
 * entrance arch, kept clear of trees and villages.
 */
export function buildSuburb(city: City) {
  city.reserved.push({ x: SUBURB.x, z: SUBURB.z, radius: SUBURB.radius });
  // Entrance arch where the avenue leaves the city.
  city.addSign(
    SUBURB.name,
    '#c1ee80',
    SUBURB.street.fromX + 24,
    7.6,
    SUBURB.street.z,
    16,
    2,
    Math.PI / 2,
  );
  const builder = new InteriorBuilder(city);
  for (const side of [-1, 1])
    builder.block(
      SUBURB.street.fromX + 23.7,
      SUBURB.street.fromX + 24.3,
      0,
      8.4,
      SUBURB.street.z + side * 8.3 - 0.3,
      SUBURB.street.z + side * 8.3 + 0.3,
      city.materials.metal,
    );
  buildHomes(city);
}
