import * as THREE from 'three';
import type { City } from './City.js';
import type { Point3 } from './Venues.js';

/**
 * Fixed steel ladders up buildings: the drop ladders of fire escapes, roof ladders with
 * goosenecks over the parapet, and caged service ladders up warehouses and low blocks.
 * The world only builds them and lists them; climbing is the game's (see Climbing.ts).
 */
export interface Ladder {
  /** The foot of the ladder, on the line between its rails. */
  x: number;
  z: number;
  /** Out from the wall toward whoever climbs it: an axis-aligned unit vector. */
  nx: number;
  nz: number;
  /** Feet height on the bottom rung and on the top one. */
  bottom: number;
  top: number;
  /** Where the climber stands after climbing off the top. */
  exit: Point3;
  caged: boolean;
  name: string;
  /** Where to walk from the top, to the next ladder up (a fire escape's stairs). */
  route?: Point3[];
}
/** A stairwell or service lift: from a door at street level to a door on the roof. */
export interface Lift {
  bottom: Point3 & { angle: number };
  top: Point3 & { angle: number };
  name: string;
  /** What the prompt says going up and down (roof stairs by default). */
  prompts?: { up: string; down: string };
}

/** The climber's feet out from the rails, and the rung spacing. */
const BOX = new THREE.BoxGeometry(1, 1, 1);
export const LADDER_STAND = 0.38;
export const RUNG = 0.3;
const HALF = 0.22;

export interface LadderSpec {
  x: number;
  z: number;
  nx: number;
  nz: number;
  /** Ground under the foot, and the height of the top rung's step. */
  bottom: number;
  top: number;
  /** Rails stand this far out from the wall on brackets. */
  standoff: number;
  /** Where to step off at the top, as a distance back over the wall (negative: inward). */
  exit: Point3;
  caged?: boolean;
  /** Bend the rails back over a parapet this far (a gooseneck). */
  over?: number;
  name: string;
  route?: Point3[];
}

/** Build a ladder: rails, rungs, wall brackets, an optional cage; and list it. */
export function addLadder(city: City, spec: LadderSpec): Ladder {
  const m = city.materials;
  const { nx, nz, bottom, top, standoff } = spec;
  // Along the wall, and a place given as (along, out from the rails, height).
  const tx = -nz,
    tz = nx;
  const piece = (
    along: number,
    out: number,
    y: number,
    sizeAlong: number,
    sizeY: number,
    sizeOut: number,
    material: THREE.Material = m.dark,
  ) => {
    const x = spec.x + tx * along + nx * out,
      z = spec.z + tz * along + nz * out;
    const sx = Math.abs(nx) > 0.5 ? sizeOut : sizeAlong,
      sz = Math.abs(nx) > 0.5 ? sizeAlong : sizeOut;
    city.ironwork.add(BOX, material, x, y, z, sx, sizeY, sz);
  };
  const reach = top + 1.05;
  for (const side of [-1, 1]) {
    piece(side * HALF, 0, (bottom + reach) / 2, 0.05, reach - bottom, 0.07);
    // Brackets back to the wall every couple of meters.
    if (standoff > 0.01)
      for (let y = bottom + 1.2; y < reach - 0.3; y += 2.4)
        piece(side * HALF, -standoff / 2, y, 0.05, 0.06, standoff);
    if (spec.over) {
      // The gooseneck: the rails turn back over the parapet and down to the roof.
      piece(side * HALF, -spec.over / 2, reach, 0.05, 0.06, spec.over + 0.07);
      piece(side * HALF, -spec.over, reach - 0.5, 0.05, 1, 0.06);
    }
  }
  for (let y = bottom + RUNG; y <= top + 0.01; y += RUNG) piece(0, 0, y, HALF * 2, 0.035, 0.035);
  if (spec.caged) {
    // Safety hoops from above head height, joined by vertical straps.
    const from = bottom + 2.3;
    for (let y = from; y <= reach + 0.01; y += 1.2) {
      for (const side of [-1, 1]) piece(side * 0.36, 0.36, y, 0.04, 0.05, 0.72);
      piece(0, 0.72, y, 0.76, 0.05, 0.04);
    }
    const length = reach - from;
    for (const [along, out] of [
      [-0.36, 0.36],
      [0.36, 0.36],
      [0, 0.72],
    ])
      piece(along, out, from + length / 2, 0.035, length, 0.035);
  }
  const ladder: Ladder = {
    x: spec.x,
    z: spec.z,
    nx,
    nz,
    bottom,
    top,
    exit: spec.exit,
    caged: !!spec.caged,
    name: spec.name,
    ...(spec.route && { route: spec.route }),
  };
  city.ladders.push(ladder);
  return ladder;
}

/** Where a climber's feet are at height `y` on a ladder. */
export function onLadder(ladder: Ladder, y: number, target: THREE.Vector3) {
  return target.set(ladder.x + ladder.nx * LADDER_STAND, y, ladder.z + ladder.nz * LADDER_STAND);
}
