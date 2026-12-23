/**
 * Walkable surfaces above the terrain: interior floors, stairs, rooftops and ramps.
 * A surface may slope along one axis. Queries pick the highest surface that is not
 * above the walker's feet plus a step allowance, so floors stacked above an actor
 * are ignored until stairs bring it within reach.
 */
export interface Surface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height at the min edge of `axis`, or of the whole surface when flat. */
  y: number;
  /** Height gained from the min edge to the max edge of `axis`. */
  rise?: number;
  axis?: 'x' | 'z';
  /** For anything not square to the map: its height at a point, or -Infinity off it. */
  height?: (x: number, z: number) => number;
  /** False while it is not there (the race's ramps between races). */
  enabled?: boolean;
}

const CELL = 24;
export class SurfaceWorld {
  private readonly grid = new Map<string, Surface[]>();
  readonly all: Surface[] = [];
  add(surface: Surface) {
    this.all.push(surface);
    for (let x = Math.floor(surface.minX / CELL); x <= Math.floor(surface.maxX / CELL); x++)
      for (let z = Math.floor(surface.minZ / CELL); z <= Math.floor(surface.maxZ / CELL); z++) {
        const key = `${x},${z}`;
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key)!.push(surface);
      }
    return surface;
  }
  static height(surface: Surface, x: number, z: number) {
    if (surface.height) return surface.height(x, z);
    if (!surface.rise || !surface.axis) return surface.y;
    const t =
      surface.axis === 'x'
        ? (x - surface.minX) / (surface.maxX - surface.minX)
        : (z - surface.minZ) / (surface.maxZ - surface.minZ);
    return surface.y + surface.rise * Math.max(0, Math.min(1, t));
  }
  /** Highest surface at (x, z) reachable from height y, or -Infinity. */
  top(x: number, z: number, y: number, step = 0.65) {
    let best = -Infinity;
    for (const surface of this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
      if (surface.enabled === false) continue;
      if (x < surface.minX || x > surface.maxX || z < surface.minZ || z > surface.maxZ) continue;
      const height = SurfaceWorld.height(surface, x, z);
      if (height <= y + step && height > best) best = height;
    }
    return best;
  }
}
