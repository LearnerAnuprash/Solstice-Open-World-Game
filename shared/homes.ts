/**
 * Solstice Heights: the suburb where every online player has a house. The server owns
 * who lives where; client and server share this layout, so both agree on doors, rooms,
 * spawn points and the save desk. This module has no imports so Node (server) and Vite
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

/** House footprint and storey, in meters. */
export const HOUSE = Object.freeze({
  width: 14,
  depth: 11,
  floor: 0.25,
  height: 3.4,
  wall: 0.3,
  door: 1.6,
});

export interface HomePlot {
  id: number;
  /** House center. */
  x: number;
  z: number;
  /** +1: the front door faces +z (south side of the avenue faces -z). */
  facing: 1 | -1;
}

export const HOME_COUNT = 24;
/** Twelve houses on each side of the avenue, 30 m apart. */
export const HOME_PLOTS: readonly HomePlot[] = Object.freeze(
  Array.from({ length: HOME_COUNT }, (_, id) => {
    const north = id % 2 === 0;
    return Object.freeze({
      id,
      x: 665 + Math.floor(id / 2) * 30,
      z: SUBURB.street.z + (north ? -24 : 24),
      facing: (north ? 1 : -1) as 1 | -1,
    });
  }),
);

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Inside of the walls. */
export function homeInterior(plot: HomePlot, margin = 0): Rect {
  const inset = HOUSE.wall - margin;
  return {
    minX: plot.x - HOUSE.width / 2 + inset,
    maxX: plot.x + HOUSE.width / 2 - inset,
    minZ: plot.z - HOUSE.depth / 2 + inset,
    maxZ: plot.z + HOUSE.depth / 2 - inset,
  };
}

export function insideHome(plot: HomePlot, x: number, z: number, margin = 0) {
  const r = homeInterior(plot, margin);
  return x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ;
}

/** The plot whose house contains a point, if any. */
export function homeAt(x: number, z: number, margin = 0): HomePlot | null {
  return HOME_PLOTS.find((plot) => insideHome(plot, x, z, margin)) ?? null;
}

/** Front door: center of the doorway, on the street side, offset toward the driveway. */
export function homeDoor(plot: HomePlot) {
  return { x: plot.x + 3.2, z: plot.z + (plot.facing * HOUSE.depth) / 2 };
}

/** Where the owner appears: inside, a few steps from the door, facing the room. */
export function homeSpawn(plot: HomePlot) {
  const door = homeDoor(plot);
  return { x: door.x, z: door.z - plot.facing * 2.2, angle: plot.facing > 0 ? 0 : Math.PI };
}

/**
 * The garage beside each house: three bays side by side, open to the street. Cars kept
 * there belong to the owner for good; they wait in their bays whenever the owner is online.
 */
export const GARAGE = Object.freeze({
  /** Matches LIMITS.garage in the protocol. */
  bays: 3,
  bay: 3.8,
  depth: 7.2,
  height: 2.9,
  wall: 0.25,
  /** Gap between the house's side wall and the garage. */
  gap: 1.2,
});

/** Inside of the garage, wall to wall and back wall to the open front. */
export function garageRect(plot: HomePlot): Rect {
  const minX = plot.x + HOUSE.width / 2 + GARAGE.gap;
  const front = plot.z + plot.facing * 3.8,
    back = front - plot.facing * GARAGE.depth;
  return {
    minX,
    maxX: minX + GARAGE.bays * GARAGE.bay,
    minZ: Math.min(front, back),
    maxZ: Math.max(front, back),
  };
}

/** The open front of the garage, on the street side. */
export function garageFront(plot: HomePlot) {
  return plot.z + plot.facing * 3.8;
}

export function inGarage(plot: HomePlot, x: number, z: number, margin = 0) {
  const r = garageRect(plot);
  return x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin;
}

/** Where a kept car waits: the middle of its bay, nose toward the street. */
export function garageBay(plot: HomePlot, slot: number) {
  const r = garageRect(plot);
  return {
    x: r.minX + (slot + 0.5) * GARAGE.bay,
    z: (r.minZ + r.maxZ) / 2,
    angle: plot.facing > 0 ? Math.PI : 0,
  };
}

/** The bay a point is in, if any. */
export function bayAt(plot: HomePlot, x: number, z: number, margin = 0) {
  if (!inGarage(plot, x, z, margin)) return -1;
  const slot = Math.floor((x - garageRect(plot).minX) / GARAGE.bay);
  return Math.max(0, Math.min(GARAGE.bays - 1, slot));
}

/** The keypad post in front of the garage's corner by the house. */
export function garageKeypad(plot: HomePlot) {
  return { x: garageRect(plot).minX - 0.6, z: garageFront(plot) + plot.facing * 0.8 };
}

/** The desk with the laptop where progress is saved. */
export function homeDesk(plot: HomePlot) {
  return { x: plot.x - 4.6, z: plot.z - plot.facing * 3.6 };
}

/** The wardrobe where the owner changes their look. */
export function homeWardrobe(plot: HomePlot) {
  return { x: plot.x + 5.9, z: plot.z - plot.facing * 3.4 };
}
