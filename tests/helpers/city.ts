import { City } from '../../src/world/City.js';
import { Paving } from '../../src/world/Paving.js';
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
    raceTracks: [],
    surfaces: new SurfaceWorld(),
    paving: new Paving(),
    resolve: () => false,
    ...extra,
  });
}

/**
 * Build scenery without a page. Texture painting is irrelevant to spatial generation, so
 * every drawing call is a no-op.
 */
export function withoutPainting(build: () => void) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const context = new Proxy(
    {
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
      }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    } as Record<string | symbol, unknown>,
    { get: (target, key) => (key in target ? target[key] : () => undefined), set: () => true },
  );
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) },
  });
  try {
    build();
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}
