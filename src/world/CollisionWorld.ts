import type { Bounds, Position2D } from '../core/types.js';
import { blank, boxFootprint, reach, separation, type Footprint } from '../core/Footprint.js';

/** Height of an actor's collision capsule, used for colliders that only span some floors. */
const ACTOR_HEIGHT = 1.7;
/** Height of a car's body, for the same purpose. */
const VEHICLE_HEIGHT = 1.5;
const scratch = blank();
/** Side of the square cells colliders are indexed in. */
const CELL = 24;
/** A number naming a grid cell; the world stays well inside ±40 km. */
const key = (x: number, z: number) => (x + 2048) * 4096 + (z + 2048);
/** Spatially indexed collision geometry, independent of rendering and the DOM. */
export class CollisionWorld {
  private grid = new Map<number, Bounds[]>();
  /** Doors, vault gates and other colliders that can be switched off at runtime. */
  readonly dynamic: (Bounds & { enabled: boolean })[] = [];
  /** Marks for the colliders already gathered by the current query. */
  private readonly seen = new Map<Bounds, number>();
  private stamp = 0;
  private readonly found: Bounds[] = [];
  constructor(readonly colliders: readonly Bounds[]) {
    for (const box of this.colliders) this.index(box);
  }
  private index(box: Bounds) {
    for (let x = Math.floor(box.minX / CELL); x <= Math.floor(box.maxX / CELL); x++) {
      for (let z = Math.floor(box.minZ / CELL); z <= Math.floor(box.maxZ / CELL); z++) {
        const cell = key(x, z);
        let list = this.grid.get(cell);
        if (!list) this.grid.set(cell, (list = []));
        list.push(box);
      }
    }
  }
  /** Add a collider after construction, for example an interior wall built later. */
  add(box: Bounds) {
    this.index(box);
  }
  /** Index a switchable collider; the caller keeps the object and toggles `enabled`. */
  track(entry: Bounds & { enabled: boolean }) {
    this.dynamic.push(entry);
    this.index(entry);
    return entry;
  }
  /**
   * Colliders in the grid cells around a point, each once. The array is reused by the
   * next query, so it is read before anything else asks.
   */
  private near(position: Position2D, radius: number) {
    const found = this.found;
    found.length = 0;
    const stamp = ++this.stamp;
    const x0 = Math.floor((position.x - radius) / CELL),
      x1 = Math.floor((position.x + radius) / CELL);
    const z0 = Math.floor((position.z - radius) / CELL),
      z1 = Math.floor((position.z + radius) / CELL);
    const single = x0 === x1 && z0 === z1;
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const list = this.grid.get(key(x, z));
        if (!list) continue;
        if (single) return list;
        for (const box of list) {
          if (this.seen.get(box) === stamp) continue;
          this.seen.set(box, stamp);
          found.push(box);
        }
      }
    return found;
  }
  /** Whether a collider blocks something standing at `y` that is `height` tall. */
  private blocks(b: Bounds, y: number | undefined, height: number) {
    if ((b as { enabled?: boolean }).enabled === false) return false;
    return (
      y === undefined ||
      b.minY === undefined ||
      b.maxY === undefined ||
      (y < b.maxY - 0.05 && y + height > b.minY)
    );
  }
  /**
   * A car's rectangle against the boxes: it is moved the shortest way out of each one it
   * overlaps, so it touches walls exactly where its body is and fits any gap wider than it.
   */
  resolveFootprint(footprint: Footprint, y?: number) {
    return this.push(footprint, y, VEHICLE_HEIGHT);
  }
  /** The same for an aircraft: `top` says how high a collider without a top of its own is. */
  resolveTall(hull: Footprint, y: number, rise: number, top: (box: Bounds) => number) {
    return this.push(hull, y, rise, top);
  }
  private push(
    footprint: Footprint,
    y: number | undefined,
    height: number,
    top?: (box: Bounds) => number,
  ) {
    let hit = false;
    const r = reach(footprint);
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const b of this.near(footprint, r)) {
        // Boxes clear of the circle around the footprint cannot overlap it.
        if (
          b.minX > footprint.x + r ||
          b.maxX < footprint.x - r ||
          b.minZ > footprint.z + r ||
          b.maxZ < footprint.z - r
        )
          continue;
        if (!this.blocks(b, y, height)) continue;
        if (top && y !== undefined && b.maxY === undefined && y >= top(b)) continue;
        const push = separation(footprint, boxFootprint(b, scratch));
        if (!push) continue;
        footprint.x += push.x;
        footprint.z += push.z;
        hit = moved = true;
      }
      if (!moved) break;
    }
    return hit;
  }
  /**
   * Circle-vs-box resolution, queried through a spatial hash. When `y` (the actor's feet)
   * is given, colliders with a vertical range only block actors overlapping that range.
   */
  resolve(position: Position2D, radius: number, y?: number) {
    let hit = false;
    for (const b of this.near(position, radius)) {
      if (!this.blocks(b, y, ACTOR_HEIGHT)) continue;
      const cx = Math.max(b.minX, Math.min(b.maxX, position.x)),
        cz = Math.max(b.minZ, Math.min(b.maxZ, position.z));
      const dx = position.x - cx,
        dz = position.z - cz,
        dist = Math.hypot(dx, dz);
      if (dist >= radius) continue;
      hit = true;
      if (dist > 0.0001) {
        position.x += (dx / dist) * (radius - dist);
        position.z += (dz / dist) * (radius - dist);
      } else {
        const sides = [
          Math.abs(position.x - b.minX),
          Math.abs(position.x - b.maxX),
          Math.abs(position.z - b.minZ),
          Math.abs(position.z - b.maxZ),
        ];
        const side = sides.indexOf(Math.min(...sides));
        if (side === 0) position.x = b.minX - radius;
        else if (side === 1) position.x = b.maxX + radius;
        else if (side === 2) position.z = b.minZ - radius;
        else position.z = b.maxZ + radius;
      }
    }
    return hit;
  }
}
