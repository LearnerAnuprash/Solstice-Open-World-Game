interface Slab {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
}
const CELL = 24;
/** Over how far in from its edge a slab reaches its full height, so nobody pops up a kerb (m). */
const EDGE = 0.4;

/**
 * What is laid on the city's flat ground: pavements, lawns, plazas and car parks, each a
 * slab with a top a little above it. Everyone and everything on foot, on wheels or bolted
 * down stands on that top, as it is drawn.
 */
export class Paving {
  private readonly grid = new Map<number, Slab[]>();
  private key(x: number, z: number) {
    return (Math.floor(x / CELL) + 1000) * 4096 + Math.floor(z / CELL) + 1000;
  }
  add(x: number, z: number, width: number, depth: number, top: number) {
    const slab = {
      minX: x - width / 2,
      maxX: x + width / 2,
      minZ: z - depth / 2,
      maxZ: z + depth / 2,
      top,
    };
    for (let gx = Math.floor(slab.minX / CELL); gx <= Math.floor(slab.maxX / CELL); gx++)
      for (let gz = Math.floor(slab.minZ / CELL); gz <= Math.floor(slab.maxZ / CELL); gz++) {
        const key = this.key(gx * CELL, gz * CELL);
        const cell = this.grid.get(key);
        if (cell) cell.push(slab);
        else this.grid.set(key, [slab]);
      }
  }
  /** Height of the paving at (x, z); 0 where there is none. */
  top(x: number, z: number) {
    const cell = this.grid.get(this.key(x, z));
    if (!cell) return 0;
    let best = 0;
    for (const slab of cell) {
      if (slab.top <= best) continue;
      const inside = Math.min(x - slab.minX, slab.maxX - x, z - slab.minZ, slab.maxZ - z);
      if (inside <= 0) continue;
      best = Math.max(best, slab.top * Math.min(1, inside / EDGE));
    }
    return best;
  }
}
