import type { Bounds, Position2D } from './types.js';

/**
 * A rectangle on the ground: its centre, its heading, and half its size along its own
 * axes. With heading `angle`, the length runs along forward (−sin, −cos) and the width
 * along right (cos, −sin), the same axes cars drive and steer on.
 */
export interface Footprint {
  x: number;
  z: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  /** Share of its speed a car keeps after knocking over what it ran into (1 when unset). */
  kept?: number;
}

/** The footprint of an axis-aligned box: width along x, length along z. */
export function boxFootprint(box: Bounds, out: Footprint = blank()): Footprint {
  out.x = (box.minX + box.maxX) / 2;
  out.z = (box.minZ + box.maxZ) / 2;
  out.angle = 0;
  out.halfWidth = (box.maxX - box.minX) / 2;
  out.halfLength = (box.maxZ - box.minZ) / 2;
  return out;
}
export const blank = (): Footprint => ({ x: 0, z: 0, angle: 0, halfLength: 0, halfWidth: 0 });
/** The radius of the circle around a footprint, for broad-phase checks. */
export const reach = (f: Footprint) => Math.hypot(f.halfLength, f.halfWidth);

const axes = new Float64Array(8);
/** How far a footprint extends along the unit axis (nx, nz) from its centre. */
function extent(f: Footprint, nx: number, nz: number) {
  const c = Math.cos(f.angle),
    s = Math.sin(f.angle);
  // right = (c, −s), forward = (−s, −c)
  return f.halfWidth * Math.abs(c * nx - s * nz) + f.halfLength * Math.abs(-s * nx - c * nz);
}

/**
 * The shortest move that takes footprint `a` out of footprint `b` (separating-axis test
 * over both rectangles' edges), or null when they do not overlap.
 */
export function separation(a: Footprint, b: Footprint): Position2D | null {
  const ca = Math.cos(a.angle),
    sa = Math.sin(a.angle),
    cb = Math.cos(b.angle),
    sb = Math.sin(b.angle);
  axes[0] = ca;
  axes[1] = -sa;
  axes[2] = -sa;
  axes[3] = -ca;
  axes[4] = cb;
  axes[5] = -sb;
  axes[6] = -sb;
  axes[7] = -cb;
  const dx = a.x - b.x,
    dz = a.z - b.z;
  let best = Infinity,
    bx = 0,
    bz = 0;
  for (let i = 0; i < 8; i += 2) {
    const nx = axes[i],
      nz = axes[i + 1];
    const distance = dx * nx + dz * nz;
    const overlap = extent(a, nx, nz) + extent(b, nx, nz) - Math.abs(distance);
    if (overlap <= 0) return null;
    if (overlap < best) {
      best = overlap;
      const sign = distance >= 0 ? 1 : -1;
      bx = nx * sign;
      bz = nz * sign;
    }
  }
  return { x: bx * best, z: bz * best };
}

/** Push a circle (a person, a pole) out of a footprint. Returns whether it overlapped. */
export function pushCircle(f: Footprint, point: Position2D, radius: number) {
  const c = Math.cos(f.angle),
    s = Math.sin(f.angle);
  const dx = point.x - f.x,
    dz = point.z - f.z;
  // Local coordinates: u along the width (right), v along the length (forward).
  const u = dx * c - dz * s,
    v = -dx * s - dz * c;
  const cu = Math.max(-f.halfWidth, Math.min(f.halfWidth, u)),
    cv = Math.max(-f.halfLength, Math.min(f.halfLength, v));
  let ou = u - cu,
    ov = v - cv;
  const distance = Math.hypot(ou, ov);
  if (distance >= radius) return false;
  if (distance > 1e-6) {
    ou *= (radius - distance) / distance;
    ov *= (radius - distance) / distance;
  } else {
    // The centre is inside: leave by the nearest side.
    const toSide = f.halfWidth - Math.abs(u),
      toEnd = f.halfLength - Math.abs(v);
    if (toSide < toEnd) {
      ou = (u >= 0 ? 1 : -1) * (toSide + radius);
      ov = 0;
    } else {
      ou = 0;
      ov = (v >= 0 ? 1 : -1) * (toEnd + radius);
    }
  }
  // Back to world axes: right = (c, −s), forward = (−s, −c).
  point.x += ou * c - ov * s;
  point.z += -ou * s - ov * c;
  return true;
}

/** Where a point sits relative to a footprint: across its width and along its length. */
export function local(f: Footprint, point: Position2D) {
  const c = Math.cos(f.angle),
    s = Math.sin(f.angle);
  const dx = point.x - f.x,
    dz = point.z - f.z;
  return { side: dx * c - dz * s, ahead: -dx * s - dz * c };
}
