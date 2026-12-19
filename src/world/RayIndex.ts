/** A box that stops rays: a wall, a slab, or a whole solid building. */
export interface RayBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Switchable solids (the vault door) stop rays only while enabled. */
  enabled?: boolean;
}
interface Entry {
  box: RayBox;
  /** Whole buildings are grown by the caller's padding; walls are exact. */
  padded: boolean;
  stamp: number;
}

/**
 * Ray casts against the city's solids, through a grid on the ground plan: a ray visits
 * only the cells it passes over, nearest first, and stops at the first hit closer than
 * the next cell. Thousands of interior walls then cost no more than the few nearby.
 */
export class RayIndex {
  private readonly cells = new Map<number, Entry[]>();
  private stamp = 0;
  constructor(
    padded: readonly RayBox[],
    exact: readonly RayBox[],
    /** The most padding any caller asks for, so padded boxes are in every cell they reach. */
    private readonly margin = 1,
    private readonly size = 32,
  ) {
    for (const box of padded) this.index({ box, padded: true, stamp: 0 }, margin);
    for (const box of exact) this.index({ box, padded: false, stamp: 0 }, 0);
  }
  private key(ix: number, iz: number) {
    return (ix + 4096) * 8192 + (iz + 4096);
  }
  private index(entry: Entry, margin: number) {
    const { box } = entry,
      size = this.size;
    for (
      let ix = Math.floor((box.minX - margin) / size);
      ix <= Math.floor((box.maxX + margin) / size);
      ix++
    )
      for (
        let iz = Math.floor((box.minZ - margin) / size);
        iz <= Math.floor((box.maxZ + margin) / size);
        iz++
      ) {
        const key = this.key(ix, iz);
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, (list = []));
        list.push(entry);
      }
  }
  /**
   * Distance along a normalized ray to the first box it enters, capped at `range`. A wall
   * or slab that already contains the origin is passed through, so a ray can leave a room;
   * a solid building around the origin stops it where it comes out.
   */
  cast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number,
    pad = 0,
  ) {
    const size = this.size,
      stamp = ++this.stamp;
    pad = Math.min(pad, this.margin);
    let closest = range;
    let ix = Math.floor(ox / size),
      iz = Math.floor(oz / size);
    const stepX = dx > 0 ? 1 : -1,
      stepZ = dz > 0 ? 1 : -1;
    const deltaX = Math.abs(dx) > 1e-9 ? size / Math.abs(dx) : Infinity,
      deltaZ = Math.abs(dz) > 1e-9 ? size / Math.abs(dz) : Infinity;
    let nextX =
      deltaX === Infinity
        ? Infinity
        : (dx > 0 ? (ix + 1) * size - ox : ox - ix * size) / Math.abs(dx);
    let nextZ =
      deltaZ === Infinity
        ? Infinity
        : (dz > 0 ? (iz + 1) * size - oz : oz - iz * size) / Math.abs(dz);
    for (let guard = 0; guard < 2048; guard++) {
      const list = this.cells.get(this.key(ix, iz));
      if (list)
        for (const entry of list) {
          if (entry.stamp === stamp) continue;
          entry.stamp = stamp;
          const box = entry.box;
          if (box.enabled === false) continue;
          const p = entry.padded ? pad : 0;
          const hit = enter(box, p, ox, oy, oz, dx, dy, dz, closest, entry.padded);
          if (hit < closest) closest = hit;
        }
      const next = Math.min(nextX, nextZ);
      if (next >= closest) break;
      if (nextX < nextZ) {
        ix += stepX;
        nextX += deltaX;
      } else {
        iz += stepZ;
        nextZ += deltaZ;
      }
    }
    return closest;
  }
}

/**
 * Where a ray enters a box (grown by `pad` in x and z), or Infinity: slab test. From inside,
 * Infinity, or with `exit` where it leaves.
 */
function enter(
  box: RayBox,
  pad: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  limit: number,
  exit = false,
) {
  const minX = box.minX - pad,
    maxX = box.maxX + pad,
    minZ = box.minZ - pad,
    maxZ = box.maxZ + pad;
  if (ox >= minX && ox <= maxX && oy >= box.minY && oy <= box.maxY && oz >= minZ && oz <= maxZ) {
    if (!exit) return Infinity;
    span.near = 0;
    span.far = limit;
    slab(ox, dx, minX, maxX);
    slab(oy, dy, box.minY, box.maxY);
    slab(oz, dz, minZ, maxZ);
    return span.far;
  }
  span.near = 0;
  span.far = limit;
  if (!slab(ox, dx, minX, maxX) || !slab(oy, dy, box.minY, box.maxY) || !slab(oz, dz, minZ, maxZ))
    return Infinity;
  return span.near;
}
const span = { near: 0, far: 0 };
/** Narrow `span` to where the ray is between `lo` and `hi` on one axis; false once empty. */
function slab(o: number, d: number, lo: number, hi: number) {
  if (Math.abs(d) < 1e-12) return o >= lo && o <= hi;
  let t1 = (lo - o) / d,
    t2 = (hi - o) / d;
  if (t1 > t2) {
    const swap = t1;
    t1 = t2;
    t2 = swap;
  }
  if (t1 > span.near) span.near = t1;
  if (t2 < span.far) span.far = t2;
  return span.near <= span.far;
}
