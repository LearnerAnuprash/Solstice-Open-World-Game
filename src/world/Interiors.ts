import * as THREE from 'three';
import type { City } from './City.js';

/** A gap in a wall, measured along the wall's axis and in world height. */
export interface Opening {
  from: number;
  to: number;
  bottom: number;
  top: number;
}
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
/**
 * A sill under a doorway no taller than this is a threshold: it is stepped over, not
 * walked into. Taller sills (shop windows) still block.
 */
export const THRESHOLD = 0.35;

/**
 * Builds walk-in architecture: walls with door and window openings, floor slabs with
 * stairwell holes, and switchback stairs. Every piece is drawn, collides (only across
 * its own height, so upper floors do not block the street), blocks bullets and cameras,
 * and floors become walkable surfaces.
 */
export class InteriorBuilder {
  constructor(private readonly city: City) {}
  /** A solid box: visible, collidable across its height and opaque to bullets. */
  block(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    material: THREE.Material,
    collide = true,
  ) {
    const w = maxX - minX,
      h = maxY - minY,
      d = maxZ - minZ;
    if (w <= 0.001 || h <= 0.001 || d <= 0.001) return;
    this.city.batch.add(BOX, material, minX + w / 2, minY + h / 2, minZ + d / 2, w, h, d);
    if (!collide) return;
    this.city.colliders.push({ minX, maxX, minZ, maxZ, minY, maxY });
    this.city.solids.push({ minX, maxX, minY, maxY, minZ, maxZ });
  }
  /**
   * A wall along the x axis at `z`, from x0 to x1. `outside` is the side (+1 / -1 in z)
   * that faces the street; it receives the facade material, the other side is plastered.
   */
  wallX(
    z: number,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    inner: THREE.Material,
    outer: THREE.Material | null = null,
    outside: 1 | -1 = 1,
    openings: Opening[] = [],
    thickness = 0.3,
  ) {
    for (const [a, b, ya, yb, sill] of this.pieces(x0, x1, y0, y1, openings)) {
      if (sill) {
        this.threshold(a, b, ya, yb, z - thickness / 2 - 0.05, z + thickness / 2 + 0.05, outer);
        continue;
      }
      if (outer) {
        this.block(a, b, ya, yb, ...this.span(z, thickness, outside, 'outer'), outer);
        this.block(a, b, ya, yb, ...this.span(z, thickness, outside, 'inner'), inner, false);
      } else this.block(a, b, ya, yb, z - thickness / 2, z + thickness / 2, inner);
    }
  }
  /** A wall along the z axis at `x`; `outside` is the street side in x. */
  wallZ(
    x: number,
    z0: number,
    z1: number,
    y0: number,
    y1: number,
    inner: THREE.Material,
    outer: THREE.Material | null = null,
    outside: 1 | -1 = 1,
    openings: Opening[] = [],
    thickness = 0.3,
  ) {
    for (const [a, b, ya, yb, sill] of this.pieces(z0, z1, y0, y1, openings)) {
      if (sill) {
        this.threshold(x - thickness / 2 - 0.05, x + thickness / 2 + 0.05, ya, yb, a, b, outer);
        continue;
      }
      if (outer) {
        const [o0, o1] = this.span(x, thickness, outside, 'outer');
        const [i0, i1] = this.span(x, thickness, outside, 'inner');
        this.block(o0, o1, ya, yb, a, b, outer);
        this.block(i0, i1, ya, yb, a, b, inner, false);
      } else this.block(x - thickness / 2, x + thickness / 2, ya, yb, a, b, inner);
    }
  }
  /**
   * A doorstep: drawn and stood on, but never in the way. It sticks out a little either
   * side of the wall so the step up happens on it, not against the wall's edge.
   */
  private threshold(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    material: THREE.Material | null,
  ) {
    const m = this.city.materials;
    this.block(minX, maxX, minY, maxY, minZ, maxZ, material ?? m.stone, false);
    this.city.surfaces.add({ minX, maxX, minZ, maxZ, y: maxY });
    this.city.solids.push({ minX, maxX, minY, maxY, minZ, maxZ });
  }
  /**
   * Split a wall into the pieces around its openings. The last value marks a low sill
   * under a doorway (see THRESHOLD), which is a step rather than a wall.
   */
  private pieces(a: number, b: number, y0: number, y1: number, openings: Opening[]) {
    const result: [number, number, number, number, boolean][] = [];
    let cursor = a;
    for (const opening of [...openings].sort((p, q) => p.from - q.from)) {
      if (opening.from > cursor) result.push([cursor, opening.from, y0, y1, false]);
      if (opening.bottom > y0)
        result.push([
          opening.from,
          opening.to,
          y0,
          opening.bottom,
          opening.bottom - y0 <= THRESHOLD,
        ]);
      if (opening.top < y1) result.push([opening.from, opening.to, opening.top, y1, false]);
      cursor = Math.max(cursor, opening.to);
    }
    if (cursor < b) result.push([cursor, b, y0, y1, false]);
    return result;
  }
  /** Outer skin carries most of the thickness; the plaster skin is a thin inner layer. */
  private span(at: number, thickness: number, outside: 1 | -1, layer: 'outer' | 'inner') {
    const inner = 0.06;
    if (layer === 'outer') {
      const a = at + outside * (thickness / 2),
        b = at - outside * (thickness / 2 - inner);
      return [Math.min(a, b), Math.max(a, b)] as [number, number];
    }
    const a = at - outside * (thickness / 2 - inner),
      b = at - outside * (thickness / 2);
    return [Math.min(a, b), Math.max(a, b)] as [number, number];
  }
  /**
   * A floor slab whose top is at `y`. Holes (stairwells) are left open; the remaining
   * area is split into rectangles that are drawn, walkable and opaque to bullets.
   */
  slab(
    area: Rect,
    y: number,
    top: THREE.Material,
    bottom: THREE.Material | null,
    holes: Rect[] = [],
    thickness = 0.3,
  ) {
    const xs = [area.minX, area.maxX, ...holes.flatMap((h) => [h.minX, h.maxX])]
      .filter((v) => v >= area.minX && v <= area.maxX)
      .sort((a, b) => a - b);
    const zs = [area.minZ, area.maxZ, ...holes.flatMap((h) => [h.minZ, h.maxZ])]
      .filter((v) => v >= area.minZ && v <= area.maxZ)
      .sort((a, b) => a - b);
    for (let i = 0; i < xs.length - 1; i++)
      for (let j = 0; j < zs.length - 1; j++) {
        const cell = { minX: xs[i], maxX: xs[i + 1], minZ: zs[j], maxZ: zs[j + 1] };
        if (cell.maxX - cell.minX < 0.01 || cell.maxZ - cell.minZ < 0.01) continue;
        const cx = (cell.minX + cell.maxX) / 2,
          cz = (cell.minZ + cell.maxZ) / 2;
        if (holes.some((h) => cx > h.minX && cx < h.maxX && cz > h.minZ && cz < h.maxZ)) continue;
        const w = cell.maxX - cell.minX,
          d = cell.maxZ - cell.minZ;
        this.city.batch.add(BOX, top, cx, y - 0.03, cz, w, 0.06, d);
        if (bottom)
          this.city.batch.add(
            BOX,
            bottom,
            cx,
            y - thickness / 2 - 0.03,
            cz,
            w,
            thickness - 0.06,
            d,
          );
        this.city.surfaces.add({ ...cell, y });
        this.city.solids.push({ ...cell, minY: y - thickness, maxY: y });
      }
  }
  /**
   * A straight flight of steps along z from (z0, y0) to (z1, y1), between x0 and x1.
   * The walking surface is a smooth ramp; the steps are what you see.
   */
  flight(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y0: number,
    y1: number,
    material: THREE.Material,
  ) {
    const steps = Math.max(2, Math.round(Math.abs(y1 - y0) / 0.18));
    const run = (z1 - z0) / steps,
      rise = (y1 - y0) / steps;
    for (let s = 0; s < steps; s++) {
      const top = y0 + rise * (s + 1);
      const za = z0 + run * s,
        zb = za + run;
      // Each tread rests on the one below so the flight looks solid from the side.
      this.city.batch.add(
        BOX,
        material,
        (x0 + x1) / 2,
        top - 0.2,
        (za + zb) / 2,
        x1 - x0,
        0.4,
        Math.abs(run),
      );
    }
    const low = Math.min(z0, z1),
      high = Math.max(z0, z1);
    this.city.surfaces.add({
      minX: x0,
      maxX: x1,
      minZ: low,
      maxZ: high,
      y: z0 < z1 ? y0 : y1,
      rise: z0 < z1 ? y1 - y0 : y0 - y1,
      axis: 'z',
    });
  }
  /** Same as `flight`, but running along x. */
  flightX(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y0: number,
    y1: number,
    material: THREE.Material,
  ) {
    const steps = Math.max(2, Math.round(Math.abs(y1 - y0) / 0.18));
    const run = (x1 - x0) / steps,
      rise = (y1 - y0) / steps;
    for (let s = 0; s < steps; s++) {
      const top = y0 + rise * (s + 1);
      const xa = x0 + run * s;
      this.city.batch.add(
        BOX,
        material,
        xa + run / 2,
        top - 0.2,
        (z0 + z1) / 2,
        Math.abs(run),
        0.4,
        z1 - z0,
      );
    }
    this.city.surfaces.add({
      minX: Math.min(x0, x1),
      maxX: Math.max(x0, x1),
      minZ: z0,
      maxZ: z1,
      y: x0 < x1 ? y0 : y1,
      rise: x0 < x1 ? y1 - y0 : y0 - y1,
      axis: 'x',
    });
  }
  /** A ceiling light panel: an emissive strip that reads as a light source. */
  light(x: number, y: number, z: number, w: number, d: number, material: THREE.Material) {
    this.city.batch.add(BOX, material, x, y - 0.03, z, w, 0.05, d);
  }
  room(area: Rect, floor: number, ceiling: number) {
    this.city.rooms.push({ ...area, floor, ceiling });
  }
}
