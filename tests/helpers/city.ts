import { City } from '../../src/world/City.js';
import { SurfaceWorld } from '../../src/world/Surfaces.js';

/**
 * A City with no generated scenery. Spatial queries (ground, rooms, sight lines) run
 * through the real City methods, so tests can add buildings, solids and surfaces.
 */
export function fakeCity(extra: Record<string, unknown> = {}): City {
  return Object.assign(Object.create(City.prototype) as City, {
    blocks: [],
    buildings: [],
    solids: [],
    rooms: [],
    countryRoads: [],
    surfaces: new SurfaceWorld(),
    resolve: () => false,
    ...extra,
  });
}
