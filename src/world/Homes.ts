import type { City } from './City.js';
import type { Bounds } from '../core/types.js';
import type { Rect } from './Interiors.js';
import { HOMES, HOME_LOT, type HomeLot } from '../../shared/homes.js';
import { HOUSE_LAYOUT } from './HouseLayout.js';
import { rect, solid } from './Scenery.js';
import { terrainHeight } from './Terrain.js';

/**
 * The houses of Solstice Heights: the supplied furnished house on every lot along the
 * avenue, each for sale. Laid out with the city, so walls, floors, stairs and furniture are
 * solid from the start (see HouseLayout, measured from the pack's own collider model); the
 * model goes in once loaded (world/Scenery). The front door is shut to all but the owner.
 */

type Point = { x: number; y: number; z: number };
/** Where a house's sale and its owner's things are, in the world. */
export interface HomeSite {
  lot: HomeLot;
  /** Just outside the front door, and the hinge of the door leaf. */
  door: Point;
  hinge: Point;
  /** Shut (enabled) unless the owner is at the door. */
  doorway: Bounds & { enabled: boolean };
  /** The bed upstairs, and the FOR SALE board by the pavement (facing the avenue). */
  bed: Point;
  sign: Point & { angle: number };
  /** The ground floor and the upper floor. */
  rooms: (Rect & { floor: number; ceiling: number })[];
}

/** Take `hole` out of `area`: up to four rectangles round it. */
function subtract(area: Rect, hole: Rect): Rect[] {
  if (
    hole.minX >= area.maxX ||
    hole.maxX <= area.minX ||
    hole.minZ >= area.maxZ ||
    hole.maxZ <= area.minZ
  )
    return [area];
  const out: Rect[] = [];
  if (hole.minZ > area.minZ) out.push({ ...area, maxZ: hole.minZ });
  if (hole.maxZ < area.maxZ) out.push({ ...area, minZ: hole.maxZ });
  const minZ = Math.max(area.minZ, hole.minZ),
    maxZ = Math.min(area.maxZ, hole.maxZ);
  if (hole.minX > area.minX) out.push({ minX: area.minX, maxX: hole.minX, minZ, maxZ });
  if (hole.maxX < area.maxX) out.push({ minX: hole.maxX, maxX: area.maxX, minZ, maxZ });
  return out;
}

function buildHome(city: City, lot: HomeLot): HomeSite {
  const { x, z, facing } = lot;
  const base = terrainHeight(x, z);
  const L = HOUSE_LAYOUT;
  const r = (box: readonly number[]) => rect(x, z, facing, box[0]!, box[1]!, box[2]!, box[3]!);
  const { ground, upper } = L.levels;
  // Walls (the ground floor's from the ground: the garage stands lower than the rooms).
  for (const wall of L.walls)
    solid(city, r(wall), base + (wall[4] < 1 ? 0 : wall[4]), base + wall[5]);
  for (const thing of L.furniture) solid(city, r(thing), base + thing[4], base + thing[5]);
  // The upper floor's edges: its outer walls lean in under the roof, where the cut through
  // the collider model leaves gaps.
  const top = L.floors.find((floor) => Math.abs(floor[4] - upper) < 0.05)!;
  const edge = 0.15;
  for (const box of [
    [top[0] - edge, top[1] + edge, top[2] - edge, top[2]],
    [top[0] - edge, top[1] + edge, top[3], top[3] + edge],
    [top[0] - edge, top[0], top[2], top[3]],
    [top[1], top[1] + edge, top[2], top[3]],
  ])
    solid(city, r(box), base + upper - 0.05, base + upper + 2.4);
  // Floors, with the stairwell left open in the floor the stairs climb to; the stairs.
  const ramps = L.ramps.map((ramp) => ({ ramp, area: r(ramp.box) }));
  for (const floor of L.floors) {
    let pieces: Rect[] = [r(floor)];
    for (const { ramp, area } of ramps)
      if (Math.abs(ramp.box[5] - floor[4]) < 0.1 && floor[4] > ground + 1)
        pieces = pieces.flatMap((piece) => subtract(piece, area));
    for (const piece of pieces) city.surfaces.add({ ...piece, y: base + floor[4] });
    city.solids.push({ ...r(floor), minY: base + floor[4] - 0.2, maxY: base + floor[4] });
  }
  for (const { ramp, area } of ramps) {
    // The world's min edge is the house's max edge when the house is turned round.
    const y = facing > 0 ? ramp.y : ramp.y + ramp.rise;
    city.surfaces.add({
      ...area,
      y: base + y,
      rise: facing > 0 ? ramp.rise : -ramp.rise,
      axis: ramp.axis,
    });
  }
  // Rooms keep the camera under the ceilings: the ground floor (garage included) and upstairs.
  const footprint = r(L.footprint);
  const rooms = [
    { ...footprint, floor: base, ceiling: base + upper - 0.25 },
    { ...r(top), floor: base + upper, ceiling: base + upper + 2.6 },
  ];
  city.rooms.push(...rooms);
  city.buildings.push({
    x: (footprint.minX + footprint.maxX) / 2,
    z: (footprint.minZ + footprint.maxZ) / 2,
    width: footprint.maxX - footprint.minX,
    depth: footprint.maxZ - footprint.minZ,
    height: 9,
    kind: 'house',
    hollow: true,
  });
  // The front door: shut by default, its collider switched off for the owner.
  const [d0, d1, d2, d3] = L.door;
  const doorway = {
    ...rect(x, z, facing, d0, d1, d2 - 0.15, d3 + 0.15),
    minY: base,
    maxY: base + 3,
    enabled: true,
  };
  city.dynamicColliders.push(doorway);
  const at = (lx: number, lz: number, y: number) => ({
    x: x + facing * lx,
    y: base + y,
    z: z + facing * lz,
  });
  const bed = L.bed;
  city.sceneryLots.push({
    model: 'HOUSE',
    x,
    y: base,
    z,
    angle: facing > 0 ? 0 : Math.PI,
    home: lot.id,
  });
  return {
    lot,
    door: at((d0 + d1) / 2, d3 + 1.2, ground),
    hinge: at(d0, (d2 + d3) / 2, L.door[4]),
    doorway,
    bed: at((bed[0] + bed[1]) / 2, (bed[2] + bed[3]) / 2, upper),
    sign: { ...at(5.5, HOME_LOT.depth / 2 - 1.2, 0), angle: facing > 0 ? 0 : Math.PI },
    rooms,
  };
}

/** Every house along the avenue. */
export function buildHomes(city: City) {
  for (const lot of HOMES) city.homes.push(buildHome(city, lot));
}
