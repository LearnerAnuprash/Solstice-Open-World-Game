import * as THREE from 'three';
import { merge, tidy } from './SportBikeShapes.js';

/**
 * Collects the parts of a model built in code and joins them: everything of one material in
 * one moving group becomes a single mesh, so a detailed machine costs a handful of draws.
 */
export class ModelKit<M extends string> {
  private readonly parts = new Map<string, Map<M, THREE.BufferGeometry[]>>();
  constructor(private readonly materials: Readonly<Record<M, THREE.Material>>) {}
  add(group: string, material: M, ...parts: THREE.BufferGeometry[]) {
    let bin = this.parts.get(group);
    if (!bin) this.parts.set(group, (bin = new Map()));
    const list = bin.get(material) ?? [];
    list.push(...parts.map(tidy));
    bin.set(material, list);
  }
  /** The group's meshes; `plain` materials (lights, glass, decals) cast no shadow. */
  meshes(group: string, plain: readonly M[] = []) {
    return [...(this.parts.get(group) ?? [])].map(([name, parts]) => {
      const mesh = new THREE.Mesh(merge(parts), this.materials[name]);
      mesh.name = `${group}_${name}`;
      mesh.castShadow = !plain.includes(name);
      mesh.receiveShadow = !plain.includes(name);
      return mesh;
    });
  }
}

/** A smooth curve through (x, y) points, for hull lines: cubic, without overshooting much. */
export function curveThrough(points: readonly (readonly [number, number])[]) {
  const slope = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)]!,
      b = points[Math.min(points.length - 1, i + 1)]!;
    // A turning point is flat there.
    if (i && i < points.length - 1 && (p[1] - a[1]) * (b[1] - p[1]) <= 0) return 0;
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x: number) => {
    let i = 0;
    while (i < points.length - 2 && x > points[i + 1]![0]) i++;
    const [x0, y0] = points[i]!,
      [x1, y1] = points[i + 1]!;
    const h = x1 - x0,
      t = Math.min(1, Math.max(0, (x - x0) / h)),
      t2 = t * t,
      t3 = t2 * t;
    return (
      y0 * (2 * t3 - 3 * t2 + 1) +
      slope[i]! * h * (t3 - 2 * t2 + t) +
      y1 * (3 * t2 - 2 * t3) +
      slope[i + 1]! * h * (t3 - t2)
    );
  };
}

/** The lines of a hull along z: half width, top, bottom, the widest height, squareness. */
export interface HullLines {
  width: (z: number) => number;
  top: (z: number) => number;
  bottom: (z: number) => number;
  waist: (z: number) => number;
  square: (z: number) => number;
}
/** Steps round half a hull, from the top (0) down the side to the keel. */
export const HALF = 24;

/**
 * A fuselage as a surface that can be asked for any piece of itself: skin, windows, door
 * openings, inner lining and lettering are all patches of the same shape, so they fit.
 * `k` runs round it: 0 the top, 24 the keel, positive on the right, negative on the left.
 */
export class Hull {
  constructor(private readonly lines: HullLines) {}
  point(z: number, k: number, out = new THREE.Vector3()) {
    const { width, top, bottom, waist, square } = this.lines;
    const a = (k / HALF) * Math.PI;
    const s = Math.sin(a),
      c = Math.cos(a),
      e = 2 / square(z);
    const mid = waist(z);
    const y = Math.sign(c) * Math.abs(c) ** e * (c > 0 ? top(z) - mid : mid - bottom(z));
    return out.set(Math.sign(s) * Math.abs(s) ** e * width(z), mid + y, z);
  }
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  normal(z: number, k: number, out = new THREE.Vector3()) {
    const { a, b, c } = this;
    this.point(z + 0.01, k, a).sub(this.point(z - 0.01, k, b));
    this.point(z, k + 0.05, b).sub(this.point(z, k - 0.05, c));
    return out.crossVectors(a, b).normalize();
  }
  /** Whichever cells of the grid `zs` × `ks` pass `keep`, `out` meters off the surface. */
  skin(
    zs: readonly number[],
    ks: readonly number[],
    keep: (z: number, k: number) => boolean = () => true,
    out = 0,
    inside = false,
  ) {
    const position: number[] = [],
      normal: number[] = [],
      uv: number[] = [],
      index: number[] = [];
    const p = new THREE.Vector3(),
      n = new THREE.Vector3();
    zs.forEach((z, i) =>
      ks.forEach((k, j) => {
        this.normal(z, k, n);
        this.point(z, k, p).addScaledVector(n, out);
        position.push(p.x, p.y, p.z);
        if (inside) n.negate();
        normal.push(n.x, n.y, n.z);
        uv.push(i / (zs.length - 1), 1 - j / (ks.length - 1));
      }),
    );
    const w = ks.length;
    for (let i = 0; i < zs.length - 1; i++)
      for (let j = 0; j < w - 1; j++) {
        if (!keep((zs[i]! + zs[i + 1]!) / 2, (ks[j]! + ks[j + 1]!) / 2)) continue;
        const q = i * w + j;
        if (inside) index.push(q, q + 1, q + w, q + 1, q + w + 1, q + w);
        else index.push(q, q + w, q + 1, q + 1, q + w, q + w + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  }
  /** The outline of a patch, `out` meters off the surface, for seals and shut lines. */
  outline(z0: number, z1: number, k0: number, k1: number, out: number, round = 0.12) {
    const points: THREE.Vector3[] = [];
    const at = (z: number, k: number) =>
      points.push(this.point(z, k).addScaledVector(this.normal(z, k), out));
    const dz = (z1 - z0) * round,
      dk = (k1 - k0) * round;
    for (let i = 0; i <= 6; i++) at(z0 + dz + ((z1 - z0 - 2 * dz) * i) / 6, k0);
    for (let i = 0; i <= 8; i++) at(z1, k0 + dk + ((k1 - k0 - 2 * dk) * i) / 8);
    for (let i = 6; i >= 0; i--) at(z0 + dz + ((z1 - z0 - 2 * dz) * i) / 6, k1);
    for (let i = 8; i >= 0; i--) at(z0, k0 + dk + ((k1 - k0 - 2 * dk) * i) / 8);
    points.push(points[0]!.clone());
    return points;
  }
}

/** `from` to `to` in steps of about `step`, always passing through `through`. */
export function stations(from: number, to: number, step: number, through: readonly number[] = []) {
  const marks = [...new Set([from, ...through.filter((z) => z > from && z < to), to])].sort(
    (a, b) => a - b,
  );
  const out: number[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const count = Math.max(1, Math.round((marks[i + 1]! - marks[i]!) / step));
    for (let j = 0; j < count; j++) out.push(marks[i]! + ((marks[i + 1]! - marks[i]!) * j) / count);
  }
  out.push(to);
  return out;
}

/** A picture drawn once on a canvas; null where there is no page to draw on (tests). */
export function drawn(
  width: number,
  height: number,
  draw: (g: CanvasRenderingContext2D, width: number, height: number) => void,
) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) return null;
  draw(g, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** What spinning blades look like: rings and streaks, clear at the hub and past the tips. */
export function blurTexture() {
  const size = 128,
    data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (x - 63.5) / 63.5,
        dy = (y - 63.5) / 63.5;
      const r = Math.hypot(dx, dy),
        a = Math.atan2(dy, dx);
      const o = (y * size + x) * 4;
      const tip = r > 0.93 && r < 0.985;
      const shade = tip ? 215 : 28;
      data[o] = data[o + 1] = shade;
      data[o + 2] = tip ? 120 : 32;
      const streak = 0.6 + 0.4 * Math.sin(a * 4 + r * 5) ** 2;
      data[o + 3] = r > 0.985 || r < 0.06 ? 0 : (tip ? 90 : 62 - r * 22) * streak;
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
