import type { Position2D } from '../core/types.js';

export interface Mark extends Position2D {
  angle: number;
}
/** Where a mission is given out: whoever gives it, and the crew in a half circle round them. */
export interface Stage {
  giver: Mark;
  crew: Mark[];
  /** From the giver toward the crew, and to that side of it. */
  out: Position2D;
  side: Position2D;
}
/** What staging needs to know of the city. */
export interface Ground {
  groundAt(x: number, z: number, y?: number): number;
  resolve(
    position: Position2D,
    radius: number,
    speed?: number,
    direction?: number,
    y?: number,
  ): boolean;
}

/** From the circle's middle back to the giver, and from the giver to each of the crew (m). */
const BACK = 1.4,
  REACH = 2.7;
/** Where the crew stands in the half circle, the first two in the middle. */
const SPREAD = [-0.3, 0.3, -0.86, 0.86];
/** Where the camera stands or looks through, out from the giver and across (m). */
const FILMED = [
  [1.9, 0],
  [4.4, 1.5],
  [-1.2, -1.3],
  [4.5, 2.4],
  [5.5, 3],
  [6.5, 3.6],
  [7.5, 4.1],
  [8.5, 4.6],
] as const;
const facing = (from: Position2D, to: Position2D) => Math.atan2(from.x - to.x, from.z - to.z);

function lay(at: Position2D, turn: number): Stage {
  const out = { x: Math.sin(turn), z: Math.cos(turn) },
    side = { x: out.z, z: -out.x };
  const giver = { x: at.x - out.x * BACK, z: at.z - out.z * BACK };
  const crew = SPREAD.map((a) => {
    const spot = {
      x: giver.x + Math.sin(turn + a) * REACH,
      z: giver.z + Math.cos(turn + a) * REACH,
    };
    return { ...spot, angle: facing(spot, giver) };
  });
  return { giver: { ...giver, angle: facing(giver, at) }, crew, out, side };
}
/** Standing room: nothing solid there, and level with the rest. */
export function clear(ground: Ground, p: Position2D, floor: number, room = 0.45) {
  const y = ground.groundAt(p.x, p.z, floor + 0.6);
  return Math.abs(y - floor) < 0.7 && !ground.resolve({ ...p }, room, 0, 0, y + 0.3);
}
/**
 * Set the scene at a mission's marker: turned whichever way leaves everyone (and the
 * camera) the most room. The same city gives every player the same answer.
 */
export function stageAt(ground: Ground, at: Position2D): Stage {
  const floor = ground.groundAt(at.x, at.z, 50);
  let best: Stage | null = null,
    most = -1;
  for (let i = 0; i < 16; i++) {
    const stage = lay(at, (i * Math.PI) / 8);
    const { giver, crew, out, side } = stage;
    const eye = (far: number, across: number) => ({
      x: giver.x + out.x * far + side.x * across,
      z: giver.z + out.z * far + side.z * across,
    });
    const room =
      [giver, ...crew].filter((p) => clear(ground, p, floor)).length * 10 +
      FILMED.map(([far, across]) => eye(far, across)).filter((p) => clear(ground, p, floor, 0.7))
        .length;
    if (room > most) [best, most] = [stage, room];
  }
  return best!;
}
