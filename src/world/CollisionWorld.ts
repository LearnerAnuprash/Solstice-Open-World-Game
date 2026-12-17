import type { Bounds, Position2D } from '../core/types.js';
import { blank, boxFootprint, reach, separation, type Footprint } from '../core/Footprint.js';

/** Height of an actor's collision capsule, used for colliders that only span some floors. */
const ACTOR_HEIGHT = 1.7;
/** Height of a car's body, for the same purpose. */
const VEHICLE_HEIGHT = 1.5;
const scratch = blank();
/** Spatially indexed collision geometry, independent of rendering and the DOM. */
export class CollisionWorld {
  private grid = new Map<string, Bounds[]>();
  /** Doors, vault gates and other colliders that can be switched off at runtime. */
  readonly dynamic: (Bounds & { enabled: boolean })[] = [];
  constructor(readonly colliders: readonly Bounds[]) {
    this.grid = new Map();
    for (const box of this.colliders) this.index(box);
  }
  private index(box: Bounds) {
    for (let x = Math.floor(box.minX / 70); x <= Math.floor(box.maxX / 70); x++) {
      for (let z = Math.floor(box.minZ / 70); z <= Math.floor(box.maxZ / 70); z++) {
        const key = `${x},${z}`;
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key)!.push(box);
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
  /** Colliders in the spatial-hash cells around a point. */
  private near(position: Position2D, radius: number) {
    const nearby = new Set<Bounds>();
    for (
      let x = Math.floor((position.x - radius) / 70);
      x <= Math.floor((position.x + radius) / 70);
      x++
    ) {
      for (
        let z = Math.floor((position.z - radius) / 70);
        z <= Math.floor((position.z + radius) / 70);
        z++
      ) {
        for (const box of this.grid.get(`${x},${z}`) || []) nearby.add(box);
      }
    }
    return nearby;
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
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const b of this.near(footprint, reach(footprint))) {
        if (!this.blocks(b, y, VEHICLE_HEIGHT)) continue;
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
