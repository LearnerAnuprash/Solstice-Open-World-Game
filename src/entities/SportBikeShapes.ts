import * as THREE from 'three';

/**
 * Geometry tools for the sport bike (see SportBike.ts): smooth panels lofted through
 * cross-sections, profiles swept along curves, and thin shells given a real thickness.
 * Everything comes out indexed, with positions, normals and uvs only, ready to merge.
 */

export type P2 = readonly [number, number];
export interface Section {
  z: number;
  /** The profile at this z: (x, y) points, on the right side for mirrored shapes. */
  at: readonly P2[];
}

/**
 * Cubic Hermite through `values`, `steps` samples per span. A control point listed in
 * `breaks` is a sharp corner: the curve leaves and enters it straight at its neighbours.
 */
export function spline(values: readonly number[], breaks: ReadonlySet<number>, steps: number) {
  const n = values.length;
  const v = (i: number) => values[i]!;
  const leaving = (i: number) =>
    i === n - 1 ? 0 : i === 0 || breaks.has(i) ? v(i + 1) - v(i) : (v(i + 1) - v(i - 1)) / 2;
  const entering = (i: number) =>
    i === 0 ? 0 : i === n - 1 || breaks.has(i) ? v(i) - v(i - 1) : (v(i + 1) - v(i - 1)) / 2;
  const out: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = v(i),
      b = v(i + 1),
      ma = leaving(i),
      mb = entering(i + 1);
    for (let k = 0; k < steps; k++) {
      const t = k / steps,
        t2 = t * t,
        t3 = t2 * t;
      out.push(
        (2 * t3 - 3 * t2 + 1) * a +
          (t3 - 2 * t2 + t) * ma +
          (-2 * t3 + 3 * t2) * b +
          (t3 - t2) * mb,
      );
    }
  }
  out.push(v(n - 1));
  return out;
}

/** An indexed grid of points, row by row, as a surface facing out of the shape. */
function gridGeometry(
  grid: THREE.Vector3[][],
  rows: [number, number],
  cols: [number, number],
  flip: boolean,
) {
  const [r0, r1] = rows,
    [c0, c1] = cols;
  const w = c1 - c0 + 1,
    h = r1 - r0 + 1;
  const total = grid.length - 1 || 1,
    across = grid[0]!.length - 1 || 1;
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const p = grid[r]![c]!;
      position.push(p.x, p.y, p.z);
      uv.push(c / across, r / total);
    }
  for (let r = 0; r < h - 1; r++)
    for (let c = 0; c < w - 1; c++) {
      const a = r * w + c,
        b = (r + 1) * w + c,
        d = a + 1,
        e = b + 1;
      if (flip) index.push(a, d, b, b, d, e);
      else index.push(a, b, d, b, e, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Point a mirrored seam's normals straight up the middle, so the two halves meet smoothly. */
function closeSeam(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++)
    if (Math.abs(p.getX(i)) < 1e-5) {
      const y = n.getY(i),
        z = n.getZ(i),
        l = Math.hypot(y, z) || 1;
      n.setXYZ(i, 0, y / l, z / l);
    }
}

/** The left side's copy of a right-side shape. */
export function mirrored(g: THREE.BufferGeometry) {
  const m = tidy(g.clone()).applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  const index = m.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return m;
}

/** A fan closing a row of points onto their middle, facing `out`. */
function cap(points: THREE.Vector3[], out: THREE.Vector3) {
  const middle = new THREE.Vector3();
  for (const p of points) middle.add(p);
  middle.divideScalar(points.length);
  middle.x = Math.min(...points.map((p) => p.x)) <= 1e-6 ? 0 : middle.x;
  const position = [middle.x, middle.y, middle.z];
  for (const p of points) position.push(p.x, p.y, p.z);
  const index: number[] = [];
  const a = new THREE.Vector3(),
    b = new THREE.Vector3();
  for (let i = 1; i < points.length; i++) {
    a.subVectors(points[i - 1]!, middle);
    b.subVectors(points[i]!, middle);
    if (a.cross(b).dot(out) >= 0) index.push(0, i, i + 1);
    else index.push(0, i + 1, i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(new Array((points.length + 1) * 2).fill(0), 2),
  );
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export interface LoftOptions {
  /** Samples per span between sections. */
  along?: number;
  /** Samples per span between profile points. */
  around?: number;
  /** Profile points that are sharp creases. */
  creases?: readonly number[];
  /** Sections that are sharp creases across the shape. */
  breaks?: readonly number[];
  /** Add the left side's copy. */
  mirror?: boolean;
  /** A shell this thick, rather than a single surface. */
  thickness?: number;
  /** Close the first and last sections (for shapes closed all round). */
  caps?: boolean;
  /** The profile runs the other way round: turn the surface inside out. */
  flip?: boolean;
}

/**
 * A surface through cross-sections along z: each section's points are joined smoothly
 * along the shape, and smoothly round the profile, except at creases and breaks.
 */
export function loft(sections: readonly Section[], o: LoftOptions = {}) {
  const along = o.along ?? 6,
    around = o.around ?? 4;
  const creases = new Set(o.creases ?? []),
    breaks = new Set(o.breaks ?? []);
  const count = sections[0]!.at.length;
  const zs = spline(
    sections.map((s) => s.z),
    breaks,
    along,
  );
  const xs: number[][] = [],
    ys: number[][] = [];
  for (let j = 0; j < count; j++) {
    xs.push(
      spline(
        sections.map((s) => s.at[j]![0]),
        breaks,
        along,
      ),
    );
    ys.push(
      spline(
        sections.map((s) => s.at[j]![1]),
        breaks,
        along,
      ),
    );
  }
  const grid: THREE.Vector3[][] = zs.map((z, r) => {
    const px = spline(
      xs.map((c) => c[r]!),
      creases,
      around,
    );
    const py = spline(
      ys.map((c) => c[r]!),
      creases,
      around,
    );
    return px.map((x, k) => new THREE.Vector3(x, py[k]!, z));
  });
  const rows = grid.length,
    cols = grid[0]!.length;
  const cuts = (marks: Set<number>, step: number, last: number) =>
    [...new Set([0, ...[...marks].map((i) => i * step), last])].sort((a, b) => a - b);
  const rowCuts = cuts(breaks, along, rows - 1),
    colCuts = cuts(creases, around, cols - 1);
  const parts: THREE.BufferGeometry[] = [];
  const flip = !!o.flip;
  for (let i = 0; i < rowCuts.length - 1; i++)
    for (let j = 0; j < colCuts.length - 1; j++) {
      let g = gridGeometry(
        grid,
        [rowCuts[i]!, rowCuts[i + 1]!],
        [colCuts[j]!, colCuts[j + 1]!],
        flip,
      );
      if (o.mirror) closeSeam(g);
      if (o.thickness) g = solidify(g, o.thickness);
      parts.push(g);
    }
  if (o.caps) {
    parts.push(cap(grid[0]!, new THREE.Vector3(0, 0, -1)));
    parts.push(cap(grid[rows - 1]!, new THREE.Vector3(0, 0, 1)));
  }
  if (o.mirror) for (const g of [...parts]) parts.push(mirrored(g));
  return merge(parts);
}

/** Keep only the profile points `from` to `to` of every section. */
export function slice(sections: readonly Section[], from: number, to: number): Section[] {
  return sections.map((s) => ({ z: s.z, at: s.at.slice(from, to + 1) }));
}

/**
 * Give an open surface a skin: an inner surface `t` behind it, facing in, and walls along
 * every open edge. The walls get their own vertices, so edges stay crisp.
 */
export function solidify(g: THREE.BufferGeometry, t: number) {
  const pos = g.getAttribute('position'),
    nor = g.getAttribute('normal'),
    tex = g.getAttribute('uv');
  const index = g.getIndex()!;
  const n = pos.count;
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    out: number[] = [];
  for (let i = 0; i < n; i++) {
    position.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    normal.push(nor.getX(i), nor.getY(i), nor.getZ(i));
    uv.push(tex.getX(i), tex.getY(i));
  }
  for (let i = 0; i < n; i++) {
    position.push(
      pos.getX(i) - nor.getX(i) * t,
      pos.getY(i) - nor.getY(i) * t,
      pos.getZ(i) - nor.getZ(i) * t,
    );
    normal.push(-nor.getX(i), -nor.getY(i), -nor.getZ(i));
    uv.push(tex.getX(i), tex.getY(i));
  }
  const edges = new Set<number>();
  const key = (a: number, b: number) => a * 1_000_003 + b;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    out.push(a, b, c, c + n, b + n, a + n);
    edges.add(key(a, b)).add(key(b, c)).add(key(c, a));
  }
  const pa = new THREE.Vector3(),
    pb = new THREE.Vector3(),
    pc = new THREE.Vector3(),
    face = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    for (let k = 0; k < 3; k++) {
      const a = tri[k]!,
        b = tri[(k + 1) % 3]!;
      if (edges.has(key(b, a))) continue;
      // An open edge: a wall from the outer surface to the inner one.
      const base = position.length / 3;
      const corners = [b, a, a + n, b + n];
      for (const v of corners) {
        position.push(position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!);
        uv.push(uv[v * 2]!, uv[v * 2 + 1]!);
      }
      pa.fromArray(position, base * 3);
      pb.fromArray(position, (base + 1) * 3);
      pc.fromArray(position, (base + 2) * 3);
      face.subVectors(pb, pa).cross(pc.sub(pa)).normalize();
      for (let v = 0; v < 4; v++) normal.push(face.x, face.y, face.z);
      out.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const s = new THREE.BufferGeometry();
  s.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  s.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  s.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  s.setIndex(out);
  return s;
}

export interface SweepOptions {
  segments?: number;
  /** A fixed sideways direction for the profile's x (otherwise the curve's own frames). */
  side?: THREE.Vector3;
  /** The profile is a closed outline (a tube) rather than an open strip. */
  closed?: boolean;
  /** Scale of the profile along the path, t from 0 to 1: one factor or [x, y]. */
  scale?: (t: number) => number | readonly [number, number];
  /** Close the ends of a closed profile. */
  caps?: boolean;
  /** For an open profile: the skin's thickness. */
  thickness?: number;
  flip?: boolean;
}

/** A profile carried along a smooth path through `points`. */
export function sweep(
  points: readonly THREE.Vector3[],
  profile: readonly P2[],
  o: SweepOptions = {},
) {
  const segments = o.segments ?? 24;
  const closed = o.closed ?? true;
  const curve = new THREE.CatmullRomCurve3([...points], false, 'catmullrom', 0.5);
  const frames = o.side ? null : curve.computeFrenetFrames(segments, false);
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  const P = new THREE.Vector3(),
    T = new THREE.Vector3(),
    S = new THREE.Vector3(),
    U = new THREE.Vector3();
  const m = profile.length;
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    if (o.side) {
      S.copy(o.side).addScaledVector(T, -o.side.dot(T));
      if (S.lengthSq() < 1e-8) S.set(0, 1, 0).addScaledVector(T, -T.y);
      S.normalize();
    } else S.copy(frames!.binormals[i]!);
    U.crossVectors(S, T).normalize();
    const k = o.scale?.(t) ?? 1;
    const [kx, ky] = typeof k === 'number' ? [k, k] : k;
    const ring: THREE.Vector3[] = [];
    profile.forEach(([a, b], j) => {
      const v = P.clone()
        .addScaledVector(S, a * kx)
        .addScaledVector(U, b * ky);
      ring.push(v);
      position.push(v.x, v.y, v.z);
      uv.push(j / (closed ? m : m - 1), t);
    });
    rings.push(ring);
  }
  const span = closed ? m : m - 1;
  for (let i = 0; i < segments; i++)
    for (let j = 0; j < span; j++) {
      const a = i * m + j,
        b = (i + 1) * m + j,
        d = i * m + ((j + 1) % m),
        e = (i + 1) * m + ((j + 1) % m);
      if (o.flip) index.push(a, d, b, b, d, e);
      else index.push(a, b, d, b, e, d);
    }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (!closed && o.thickness) g = solidify(g, o.thickness);
  if (closed && o.caps) {
    const start = curve.getTangentAt(0).negate(),
      end = curve.getTangentAt(1);
    return merge([g, cap(rings[0]!, start), cap(rings[segments]!, end)]);
  }
  return g;
}

/** A rounded rectangle outline, `w` by `h`, corners of radius `r`. */
export function roundedRect(w: number, h: number, r: number, steps = 3): P2[] {
  const out: P2[] = [];
  const corners: [number, number, number][] = [
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, Math.PI / 2],
    [-w / 2 + r, -h / 2 + r, Math.PI],
    [w / 2 - r, -h / 2 + r, (Math.PI * 3) / 2],
  ];
  for (const [cx, cy, a0] of corners)
    for (let k = 0; k <= steps; k++) {
      const a = a0 + ((Math.PI / 2) * k) / steps;
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  return out;
}

/** A circle outline. */
export function circle(r: number, steps = 12, sx = 1, sy = 1): P2[] {
  return Array.from({ length: steps }, (_, k) => {
    const a = (k / steps) * Math.PI * 2;
    return [Math.cos(a) * r * sx, Math.sin(a) * r * sy] as const;
  });
}

/** Positions, normals and uvs only, and an index: what merging needs. */
export function tidy(g: THREE.BufferGeometry) {
  for (const name of Object.keys(g.attributes))
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv'))
    g.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2),
    );
  if (!g.getIndex())
    g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
  return g;
}

/** Join geometries into one (all made tidy first). */
export function merge(parts: readonly THREE.BufferGeometry[]) {
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (const part of parts) {
    const g = tidy(part);
    const base = position.length / 3;
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal'),
      t = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(t.getX(i), t.getY(i));
    }
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i++) index.push(base + ix.getX(i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** A tapered rod from `a` to `b`: `r0` thick at a, `r1` at b, squashed to `flat` across. */
export function rod(
  a: THREE.Vector3,
  b: THREE.Vector3,
  r0: number,
  r1 = r0,
  sides = 8,
  across?: THREE.Vector3,
  flat = 1,
) {
  const length = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, length, sides, 1, false);
  if (flat !== 1) g.scale(flat, 1, 1);
  const up = new THREE.Vector3().subVectors(b, a).normalize();
  const side = (across?.clone() ?? new THREE.Vector3(1, 0, 0)).addScaledVector(
    up,
    -(across ?? new THREE.Vector3(1, 0, 0)).dot(up),
  );
  if (side.lengthSq() < 1e-8) side.set(0, 0, 1).addScaledVector(up, -up.z);
  side.normalize();
  const third = new THREE.Vector3().crossVectors(side, up);
  const basis = new THREE.Matrix4().makeBasis(side, up, third);
  basis.setPosition(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5));
  return g.applyMatrix4(basis);
}

/** A shape cut out of a plate `depth` thick, lying in the x = 0 plane (as a disc or a plate). */
export function plate(shape: THREE.Shape, depth: number, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 1,
    curveSegments: 10,
  });
  // The shape's x runs along z (back), its y up; the depth along x, centred.
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

/** A lathe about the x axis: points are (radius, x). */
export function spun(points: readonly P2[], segments = 32) {
  const g = new THREE.LatheGeometry(
    points.map(([r, x]) => new THREE.Vector2(r, x)),
    segments,
  );
  return g.rotateZ(-Math.PI / 2);
}
