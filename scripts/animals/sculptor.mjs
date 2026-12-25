/**
 * Sculpts an animal from its anatomy. The body is a set of tubes (torso, neck, head, legs,
 * muscles), each a line of elliptical cross-sections, melted into one another as a distance
 * field. The field is turned into a mesh, thinned to a game's budget, and every vertex is
 * tied to the bones of the tubes it came from, shaded by how enclosed it is.
 *
 * Species are written in meters as [x, forward, up]; the finished model faces -z.
 */
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

/** What a vertex is made of, for its color and shine. */
export const PART = {
  skin: 0,
  hoof: 1,
  horn: 2,
  eye: 3,
  nose: 4,
  inside: 5,
  ivory: 6,
  hair: 7,
  lid: 8,
  gum: 9,
  tongue: 10,
};
const { hypot, min, max, sqrt, exp, abs } = Math;
const clamp01 = (t) => min(1, max(0, t));

/** A smooth line through the stations, every number of each eased with its position. */
function resample(points, steps) {
  const out = [];
  const last = points.length - 1;
  for (let i = 0; i < last; i++)
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const p0 = points[max(0, i - 1)],
        p1 = points[i],
        p2 = points[i + 1],
        p3 = points[min(last, i + 2)];
      const v = [];
      for (let k = 0; k < 6; k++) {
        const c =
          0.5 *
          (2 * p1[k] +
            (p2[k] - p0[k]) * t +
            (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t +
            (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t);
        // Radii never overshoot what was asked for.
        v.push(k < 3 ? c : min(max(p1[k], p2[k]), max(min(p1[k], p2[k]), c)));
      }
      out.push({ v, at: i + t });
    }
  out.push({ v: points[last].slice(0, 6), at: last });
  return out;
}
/** `ref`: which way the first of the two depths points, 'up' or 'fwd'. */
function makeTube(
  { pts, k = 0.04, ref = 'up', part = 0, cap = 0.8, steps = 6, roll = 0, tag = 0 },
  mirror,
) {
  const side = mirror ? -1 : 1;
  const points = pts.map(([x, f, u, w, a, b = a]) => [x * side, u, -f, w, a, b]);
  const names = pts.map((p) => (p[6] ?? '').replace('*', mirror ? 'L' : 'R'));
  const line = points.length > 1 ? resample(points, steps) : [{ v: points[0], at: 0 }];
  const segs = [];
  const R = ref === 'up' ? [0, 1, 0] : [0, 0, -1];
  for (let i = 0; i < max(1, line.length - 1); i++) {
    const a = line[i],
      b = line[min(line.length - 1, i + 1)];
    let tx = b.v[0] - a.v[0],
      ty = b.v[1] - a.v[1],
      tz = b.v[2] - a.v[2];
    let len = hypot(tx, ty, tz);
    if (len < 1e-6) [tx, ty, tz, len] = ref === 'up' ? [0, 0, -1, 0] : [0, -1, 0, 0];
    else [tx, ty, tz] = [tx / len, ty / len, tz / len];
    const d = R[0] * tx + R[1] * ty + R[2] * tz;
    let ux = R[0] - d * tx,
      uy = R[1] - d * ty,
      uz = R[2] - d * tz;
    const ul = hypot(ux, uy, uz) || 1;
    [ux, uy, uz] = [ux / ul, uy / ul, uz / ul];
    let L = [ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux];
    if (roll) {
      // The cross-section turned about its line: the slant of an eye, the set of an ear.
      const c = Math.cos(roll * side),
        e = Math.sin(roll * side);
      const U = [ux * c + L[0] * e, uy * c + L[1] * e, uz * c + L[2] * e];
      L = [L[0] * c - ux * e, L[1] * c - uy * e, L[2] * c - uz * e];
      [ux, uy, uz] = U;
    }
    segs.push({
      a: a.v,
      b: b.v,
      ta: a.at,
      tb: b.at,
      len,
      T: [tx, ty, tz],
      U: [ux, uy, uz],
      L,
    });
  }
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const { v } of line) {
    const r = max(v[3], v[4], v[5]);
    for (let c = 0; c < 3; c++) {
      box[c] = min(box[c], v[c] - r);
      box[c + 3] = max(box[c + 3], v[c] + r);
    }
  }
  return { segs, k, part, cap, names, box, tag };
}
const hit = { d: 0, at: 0 };
function tubeDistance(tube, x, y, z) {
  const { segs, box, cap } = tube;
  // Far outside: the distance to its box is close enough.
  const bx = max(box[0] - x, 0, x - box[3]),
    by = max(box[1] - y, 0, y - box[4]),
    bz = max(box[2] - z, 0, z - box[5]);
  const outside = sqrt(bx * bx + by * by + bz * bz);
  if (outside > tube.k * 3 + 0.02) {
    hit.d = outside;
    hit.at = 0;
    return hit;
  }
  let best = Infinity,
    at = 0;
  for (let i = 0; i < segs.length; i++) {
    const { a, b, T, U, L, len, ta, tb } = segs[i];
    const px = x - a[0],
      py = y - a[1],
      pz = z - a[2];
    const along = px * T[0] + py * T[1] + pz * T[2];
    const t = len ? clamp01(along / len) : 0;
    const w = a[3] + (b[3] - a[3]) * t;
    const up = px * U[0] + py * U[1] + pz * U[2];
    const h = up >= 0 ? a[4] + (b[4] - a[4]) * t : a[5] + (b[5] - a[5]) * t;
    const out = along - t * len;
    // Inside the line, a joint between two segments is not a cap.
    const e = min(w, h) * cap;
    const l = px * L[0] + py * L[1] + pz * L[2];
    const k0 = sqrt((l / w) ** 2 + (up / h) ** 2 + (out / e) ** 2);
    const k1 = sqrt((l / (w * w)) ** 2 + (up / (h * h)) ** 2 + (out / (e * e)) ** 2);
    const d = k1 < 1e-9 ? -min(w, h) : (k0 * (k0 - 1)) / k1;
    if (d < best) {
      best = d;
      at = ta + (tb - ta) * t;
    }
  }
  hit.d = best;
  hit.at = at;
  return hit;
}

/** Lines across the grid: `cell` apart, and closer where there is fine work to do. */
function rule(lo, hi, cell, fine) {
  const line = [lo];
  while (line[line.length - 1] < hi || (line.length - 1) % 6) {
    const at = line[line.length - 1];
    let step = cell;
    if (fine) {
      const gap = max(fine[0] - at, at - fine[1], 0);
      step = min(cell, fine[2] + gap * 0.12);
    }
    line.push(at + step);
  }
  return Float64Array.from(line);
}
/** The lids round an eyeball, and the almond between them. */
function lids({ at, look, r, slant = 0.12, wide = 1.02, open = 0.62, brow = 0 }) {
  const l = hypot(...look);
  const way = look.map((v) => v / l);
  const on = (s) => at.map((v, k) => v + way[k] * r * s);
  return {
    tube: {
      k: r * 0.16,
      mirror: true,
      cap: 1,
      part: PART.lid,
      pts: [[...at, r * 1.22, r * 1.2, r * 1.2, 'head']],
    },
    cut: {
      k: r * 0.07,
      mirror: true,
      tag: PART.lid,
      roll: slant,
      pts: [
        [...on(0.1), r * wide, r * (open + 0.1 - brow), r * open, ''],
        [...on(1.35), r * wide * 1.12, r * (open + 0.1 - brow) * 1.2, r * open * 1.2, ''],
      ],
    },
  };
}
export function sculpt(spec) {
  const tubes = [],
    cuts = [];
  const lay = (list, into) => {
    for (const t of list) {
      into.push(makeTube(t, false));
      if (t.mirror) into.push(makeTube(t, true));
    }
  };
  lay(spec.tubes, tubes);
  lay(spec.cuts ?? [], cuts);
  const field = (x, y, z) => {
    let d = Infinity;
    for (const tube of tubes) {
      const e = tubeDistance(tube, x, y, z).d;
      if (d === Infinity) d = e;
      else {
        const k = tube.k * 2.4;
        const h = max(k - abs(d - e), 0) / k;
        d = min(d, e) - h * h * k * 0.25;
      }
    }
    for (const cut of cuts) {
      const e = -tubeDistance(cut, x, y, z).d;
      const k = cut.k * 2.4;
      const h = max(k - abs(d - e), 0) / k;
      d = max(d, e) + h * h * k * 0.25;
    }
    return d;
  };
  // Each eye sits in the skin wherever the skull ends up, and the lids close round it.
  for (const e of spec.eyes ?? []) {
    const l = hypot(...e.look);
    const way = e.look.map((v) => v / l);
    let at = e.at;
    for (let i = 0; i < 12; i++) {
      const gap = field(at[0], at[2], -at[1]) + e.r * (e.sunk ?? 0.45);
      at = at.map((v, k) => v - way[k] * gap * 0.9);
    }
    e.at = at;
  }
  for (const e of spec.eyes ?? [])
    if (e.lids !== false) {
      const { tube, cut } = lids(e);
      lay([tube], tubes);
      lay([cut], cuts);
    }
  const cell = spec.cell;
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const { box } of tubes)
    for (let c = 0; c < 3; c++) {
      lo[c] = min(lo[c], box[c] - cell * 4);
      hi[c] = max(hi[c], box[c + 3] + cell * 4);
    }
  const B = 6;
  const { fine } = spec;
  const lines = [0, 1, 2].map((c) =>
    rule(
      lo[c],
      hi[c],
      cell,
      fine &&
        [
          [-fine.x, fine.x, fine.cell],
          [fine.u[0], fine.u[1], fine.cell],
          [-fine.f[1], -fine.f[0], fine.cell],
        ][c],
    ),
  );
  const n = lines.map((l) => l.length);
  const values = new Float32Array(n[0] * n[1] * n[2]);
  const id = (i, j, k) => i + n[0] * (j + n[1] * k);
  const [X0, Y0, Z0] = lines;
  // Block by block: only where the surface can pass is worth measuring.
  for (let k = 0; k < n[2]; k += B)
    for (let j = 0; j < n[1]; j += B)
      for (let i = 0; i < n[0]; i += B) {
        const ends = [min(n[0] - 1, i + B), min(n[1] - 1, j + B), min(n[2] - 1, k + B)];
        const mid = [
          (X0[i] + X0[ends[0]]) / 2,
          (Y0[j] + Y0[ends[1]]) / 2,
          (Z0[k] + Z0[ends[2]]) / 2,
        ];
        const c = field(...mid);
        const near = hypot(X0[i] - mid[0], Y0[j] - mid[1], Z0[k] - mid[2]) * 1.5 + 0.004;
        const skip = abs(c) > near;
        for (let kk = k; kk < min(n[2], k + B); kk++)
          for (let jj = j; jj < min(n[1], j + B); jj++)
            for (let ii = i; ii < min(n[0], i + B); ii++)
              values[id(ii, jj, kk)] = skip ? c : field(X0[ii], Y0[jj], Z0[kk]);
      }
  // Surface nets: a vertex in every cell the surface passes, a quad across every edge.
  const index = new Int32Array(values.length).fill(-1);
  const verts = [];
  const corner = [0, 1, n[0], n[0] + 1].flatMap((c) => [c, c + n[0] * n[1]]);
  const offset = corner.map((c) => [
    c % n[0],
    Math.floor(c / n[0]) % n[1],
    Math.floor(c / (n[0] * n[1])),
  ]);
  const between = (line, i, t) => line[i] + (line[i + 1] - line[i]) * t;
  for (let k = 0; k < n[2] - 1; k++)
    for (let j = 0; j < n[1] - 1; j++)
      for (let i = 0; i < n[0] - 1; i++) {
        const base = id(i, j, k);
        let inside = 0;
        for (const c of corner) if (values[base + c] < 0) inside++;
        if (!inside || inside === 8) continue;
        let x = 0,
          y = 0,
          z = 0,
          count = 0;
        for (let a = 0; a < 8; a++)
          for (let b = a + 1; b < 8; b++) {
            const oa = offset[a],
              ob = offset[b];
            if (abs(oa[0] - ob[0]) + abs(oa[1] - ob[1]) + abs(oa[2] - ob[2]) !== 1) continue;
            const va = values[base + corner[a]],
              vb = values[base + corner[b]];
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            x += oa[0] + (ob[0] - oa[0]) * t;
            y += oa[1] + (ob[1] - oa[1]) * t;
            z += oa[2] + (ob[2] - oa[2]) * t;
            count++;
          }
        index[base] = verts.length / 3;
        verts.push(between(X0, i, x / count), between(Y0, j, y / count), between(Z0, k, z / count));
      }
  const faces = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) faces.push(a, c, b, a, d, c);
    else faces.push(a, b, c, a, c, d);
  };
  const X = 1,
    Y = n[0],
    Z = n[0] * n[1];
  for (let k = 1; k < n[2] - 1; k++)
    for (let j = 1; j < n[1] - 1; j++)
      for (let i = 1; i < n[0] - 1; i++) {
        const b = id(i, j, k),
          s = values[b] < 0;
        if (s !== values[b + X] < 0)
          quad(index[b - Y - Z], index[b - Z], index[b], index[b - Y], !s);
        if (s !== values[b + Y] < 0)
          quad(index[b - X - Z], index[b - X], index[b], index[b - Z], !s);
        if (s !== values[b + Z] < 0)
          quad(index[b - X - Y], index[b - Y], index[b], index[b - X], !s);
      }
  const gradient = (x, y, z, e = cell * 0.6) => {
    const gx = field(x + e, y, z) - field(x - e, y, z),
      gy = field(x, y + e, z) - field(x, y - e, z),
      gz = field(x, y, z + e) - field(x, y, z - e);
    const l = hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l];
  };
  return {
    spec,
    tubes,
    cuts,
    field,
    gradient,
    verts: new Float32Array(verts),
    faces: new Uint32Array(faces),
  };
}

/** The four bones that move the skin at a point, and by how much; and what it is made of. */
function pulls(spec, tubes, boneIndex, x, y, z) {
  const pull = new Map();
  let nearest = Infinity,
    part = 0;
  const found = [];
  for (const tube of tubes) {
    const { d, at } = tubeDistance(tube, x, y, z);
    found.push([tube, d, at]);
    if (d < nearest) {
      nearest = d;
      part = tube.part;
    }
  }
  const soft = spec.size * 0.012;
  for (const [tube, d, at] of found) {
    const w = exp(-(d - nearest) / soft);
    if (w < 0.01) continue;
    const a = Math.floor(at),
      t = at - a;
    const s = t * t * (3 - 2 * t);
    for (const [name, share] of [
      [tube.names[a], 1 - s],
      [tube.names[min(tube.names.length - 1, a + 1)], s],
    ]) {
      const bone = boneIndex.get(name);
      if (bone === undefined) throw new Error(`${spec.name}: no bone "${name}"`);
      pull.set(bone, (pull.get(bone) ?? 0) + w * share);
    }
  }
  const top = [...pull].sort((a, b) => b[1] - a[1]).slice(0, 4);
  while (top.length < 4) top.push([0, 0]);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  return { part, top: top.map(([b, w]) => [b, w / sum]) };
}

/** Thin the mesh to about `triangles`, set it back on the true surface, and dress it. */
export async function finish(raw, triangles, bones, favor = 1) {
  await MeshoptSimplifier.ready;
  const { spec, tubes, cuts, field, gradient } = raw;
  // Seen through a glass that swells the head, so the face keeps the most triangles.
  const seen = raw.verts.slice();
  for (const [x, f, u, reach, gain] of spec.focus ?? [])
    for (let i = 0; i < seen.length; i += 3) {
      const dx = raw.verts[i] - x,
        dy = raw.verts[i + 1] - u,
        dz = raw.verts[i + 2] + f;
      const g = 1 + (gain - 1) * favor * exp(-((hypot(dx, dy, dz) / reach) ** 2) * 1.2);
      seen[i] += dx * (g - 1);
      seen[i + 1] += dy * (g - 1);
      seen[i + 2] += dz * (g - 1);
    }
  const [faces] = MeshoptSimplifier.simplify(
    raw.faces,
    seen,
    3,
    min(raw.faces.length, triangles * 3),
    0.05,
    [],
  );
  const remap = new Map();
  const out = {
    position: [],
    normal: [],
    part: [],
    shade: [],
    skin: [],
    weight: [],
    index: [],
    fur: [],
    comb: [],
  };
  const boneIndex = new Map(bones.map((b, i) => [b.name, i]));
  for (const f of faces) {
    let i = remap.get(f);
    if (i === undefined) {
      remap.set(f, (i = out.position.length / 3));
      let [x, y, z] = raw.verts.subarray(f * 3, f * 3 + 3);
      for (let pass = 0; pass < 2; pass++) {
        const d = field(x, y, z),
          g = gradient(x, y, z);
        const s = max(-spec.cell * 0.5, min(spec.cell * 0.5, d)) * 0.9;
        x -= g[0] * s;
        y -= g[1] * s;
        z -= g[2] * s;
      }
      const g = gradient(
        x,
        y,
        z,
        spec.fine && -z > spec.fine.f[0] ? spec.fine.cell * 0.8 : undefined,
      );
      out.position.push(x, y, z);
      out.normal.push(...g);
      // Enclosed places are darker: how fast the field opens up along the normal.
      const reach = spec.size * 0.085;
      let open = 0;
      for (const [s, w] of [
        [0.35, 0.4],
        [0.7, 0.35],
        [1.2, 0.25],
      ])
        open +=
          w *
          clamp01(
            field(x + g[0] * reach * s, y + g[1] * reach * s, z + g[2] * reach * s) / (reach * s),
          );
      out.shade.push(0.32 + 0.68 * open);
      const { top, part: made } = pulls(spec, tubes, boneIndex, x, y, z);
      // Inside the mouth, or on the rim of the eye, it is made of something else.
      let part = made === PART.lid ? PART.skin : made;
      for (const cut of cuts) {
        if (!cut.tag) continue;
        const { d } = tubeDistance(cut, x, y, z);
        if (d < cut.k * (cut.tag === PART.lid ? 3.2 : 1.2)) part = cut.tag;
      }
      const spot = { x: abs(x), f: -z, u: y, part };
      const fur = part === PART.skin ? (spec.fur?.(spot) ?? 0) : 0;
      let way = spec.comb?.(spot) ?? [0, -1, -0.3];
      way = [way[0] * (Math.sign(x) || 1), way[2], -way[1]];
      const into = way[0] * g[0] + way[1] * g[1] + way[2] * g[2];
      way = way.map((v, c) => v - g[c] * into);
      const wl = hypot(...way) || 1;
      // Above the line of the lips it goes with the skull, below it with the jaw.
      const { bite } = spec;
      if (bite && -z > bite.back) {
        const jaw = boneIndex.get('jaw'),
          head = boneIndex.get('head');
        const line = bite.line;
        let i = 0;
        while (i < line.length - 2 && -z > line[i + 1][0]) i++;
        const [f0, u0] = line[i],
          [f1, u1] = line[i + 1];
        const lip = u0 + (u1 - u0) * clamp01((-z - f0) / (f1 - f0));
        const share = clamp01((-z - bite.back) / (bite.front - bite.back));
        const held = new Map(top.map(([b, w]) => [b, w]));
        const loose = (held.get(jaw) ?? 0) + (held.get(head) ?? 0);
        const now = (held.get(jaw) ?? 0) / (loose || 1);
        const want = now + ((y < lip ? 1 : 0) - now) * share;
        if (loose > 0.5) {
          held.set(jaw, loose * want);
          held.set(head, loose * (1 - want));
          const next = [...held].sort((a, b) => b[1] - a[1]).slice(0, 4);
          while (next.length < 4) next.push([0, 0]);
          const sum = next.reduce((s, [, w]) => s + w, 0);
          top.splice(0, 4, ...next.map(([b, w]) => [b, w / sum]));
        }
      }
      out.fur.push(fur);
      out.comb.push(...way.map((v) => v / wl));
      out.skin.push(...top.map(([b]) => b));
      out.weight.push(...top.map(([, w]) => w));
      out.part.push(part);
    }
    out.index.push(i);
  }
  if (spec.bite) {
    // Nothing is left joining the lips: they part when the jaw drops.
    const jaw = boneIndex.get('jaw');
    const hold = (i) => {
      let w = 0;
      for (let c = 0; c < 4; c++) if (out.skin[i * 4 + c] === jaw) w += out.weight[i * 4 + c];
      return w;
    };
    const kept = [];
    for (let t = 0; t < out.index.length; t += 3) {
      const tri = out.index.slice(t, t + 3);
      const held = tri.map(hold);
      const ahead = tri.every((i) => -out.position[i * 3 + 2] > spec.bite.front);
      if (!ahead || max(...held) - min(...held) < 0.5) kept.push(...tri);
    }
    out.index = kept;
  }
  return out;
}

/** A hard part with its own edge (hoof, horn, eye, tooth): rings along a line, one bone. */
export function loft(
  out,
  { pts, part, bone, sides = 10, shade = 1, ref = 'fwd', steps = 3, fur = 0 },
  mirror,
  bones,
) {
  const side = mirror ? -1 : 1;
  const name = bone.replace('*', mirror ? 'L' : 'R');
  const b = bones.findIndex((v) => v.name === name);
  if (b < 0) throw new Error(`no bone "${name}"`);
  const line = resample(
    pts.map(([x, f, u, w, a, c = a]) => [x * side, u, -f, w, a, c]),
    steps,
  ).map(({ v }) => v);
  const base = out.position.length / 3;
  // Or any way at all: [x, forward, up].
  const R = Array.isArray(ref)
    ? [ref[0] * side, ref[2], -ref[1]]
    : ref === 'up'
      ? [0, 1, 0]
      : [0, 0, -1];
  const rings = line.map((v, i) => {
    const p = line[max(0, i - 1)],
      q = line[min(line.length - 1, i + 1)];
    let T = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const l = hypot(...T) || 1;
    T = T.map((c) => c / l);
    const d = R[0] * T[0] + R[1] * T[1] + R[2] * T[2];
    let U = R.map((c, k) => c - d * T[k]);
    const ul = hypot(...U) || 1;
    U = U.map((c) => c / ul);
    return {
      v,
      T,
      U,
      L: [T[1] * U[2] - T[2] * U[1], T[2] * U[0] - T[0] * U[2], T[0] * U[1] - T[1] * U[0]],
    };
  });
  const push = (p, n) => {
    out.position.push(...p);
    out.normal.push(...n);
    out.part.push(part);
    out.shade.push(shade);
    out.fur?.push(fur);
    out.comb?.push(0, -0.3, 1);
    out.skin.push(b, 0, 0, 0);
    out.weight.push(1, 0, 0, 0);
  };
  rings.forEach(({ v, U, L }) => {
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2,
        c = Math.cos(a),
        e = Math.sin(a);
      const h = e >= 0 ? v[4] : v[5];
      const n = [0, 1, 2].map((k) => (L[k] * c) / v[3] + (U[k] * e) / h);
      const nl = hypot(...n) || 1;
      push(
        [0, 1, 2].map((k) => v[k] + L[k] * c * v[3] + U[k] * e * h),
        n.map((q) => q / nl),
      );
    }
  });
  for (let i = 0; i < rings.length - 1; i++)
    for (let s = 0; s < sides; s++) {
      const a = base + i * sides + s,
        c = base + i * sides + ((s + 1) % sides);
      out.index.push(a, c, a + sides, c, c + sides, a + sides);
    }
  // Closed at both ends.
  for (const [i, dir] of [
    [0, -1],
    [rings.length - 1, 1],
  ]) {
    const { v, T } = rings[i];
    const c = out.position.length / 3;
    push(
      [v[0], v[1], v[2]],
      T.map((q) => q * dir),
    );
    for (let s = 0; s < sides; s++) {
      const a = base + i * sides + s,
        e = base + i * sides + ((s + 1) % sides);
      if (dir < 0) out.index.push(c, e, a);
      else out.index.push(c, a, e);
    }
  }
  fixWinding(out, base);
}
/** Turn any triangle that faces against its own normals. */
function fixWinding(out, from) {
  const P = out.position,
    N = out.normal;
  for (let t = 0; t < out.index.length; t += 3) {
    const [a, b, c] = out.index.slice(t, t + 3);
    if (a < from) continue;
    const u = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]),
      v = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const s = [0, 1, 2].reduce(
      (q, k) => q + n[k] * (N[a * 3 + k] + N[b * 3 + k] + N[c * 3 + k]),
      0,
    );
    if (s < 0) [out.index[t + 1], out.index[t + 2]] = [c, b];
  }
}
/** An eyeball. `shade` runs from 0 at the pupil to 1 at the back, for its colors. */
export function eye(out, { at: [x, f, u], r, look = [1, 0.25, 0.05], bone }, mirror, bones) {
  const side = mirror ? -1 : 1;
  const b = bones.findIndex((v) => v.name === bone);
  const c = [x * side, u, -f];
  const l = hypot(...look);
  const axis = [(look[0] * side) / l, look[2] / l, -look[1] / l];
  const other = abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let U = [
    axis[1] * other[2] - axis[2] * other[1],
    axis[2] * other[0] - axis[0] * other[2],
    axis[0] * other[1] - axis[1] * other[0],
  ];
  const ul = hypot(...U);
  U = U.map((q) => q / ul);
  const V = [
    axis[1] * U[2] - axis[2] * U[1],
    axis[2] * U[0] - axis[0] * U[2],
    axis[0] * U[1] - axis[1] * U[0],
  ];
  const base = out.position.length / 3;
  const rings = 22,
    sides = 24;
  for (let i = 0; i <= rings; i++) {
    const a = (i / rings) * Math.PI * 0.5;
    for (let s = 0; s < sides; s++) {
      const e = (s / sides) * Math.PI * 2;
      const n = [0, 1, 2].map(
        (k) => axis[k] * Math.cos(a) + (U[k] * Math.cos(e) + V[k] * Math.sin(e)) * Math.sin(a),
      );
      out.position.push(...c.map((q, k) => q + n[k] * r));
      out.normal.push(...n);
      out.part.push(PART.eye);
      out.shade.push(i / rings);
      out.fur?.push(0);
      // For an eye, where on its disc this is: across, up and toward whoever it looks at.
      out.comb?.push(Math.cos(e) * Math.sin(a), Math.sin(e) * Math.sin(a), Math.cos(a));
      out.skin.push(b, 0, 0, 0);
      out.weight.push(1, 0, 0, 0);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let s = 0; s < sides; s++) {
      const a = base + i * sides + s,
        d = base + i * sides + ((s + 1) % sides);
      out.index.push(a, d, a + sides, d, d + sides, a + sides);
    }
  fixWinding(out, base);
}

/** How wide an ear is at each height, as a share of its half width. */
const EARS = {
  round: (s) => sqrt(max(0, 1 - max(0, (s - 0.25) / 0.75) ** 2.4)) * (0.86 + 0.14 * min(1, s * 4)),
  point: (s) => (1 - s) ** 0.72 * (0.9 + 0.35 * Math.sin(s * Math.PI)),
  leaf: (s) => max(0, Math.sin(Math.PI * min(1, 0.16 + s * 0.84) ** 0.8)) ** 0.8,
  flap: (s) => sqrt(max(0, 1 - max(0, (s - 0.55) / 0.45) ** 2.2)) * (0.62 + 0.38 * min(1, s * 2.2)),
};
const SETS = { flap: 20, prick: 40 };
/**
 * An ear: a cupped leaf of skin, standing `up` and open toward `face`. `curl` bends it over
 * along its length (a hanging ear turns right round), `deep` is how far its edges come
 * forward of its middle.
 */
export function ear(
  out,
  { at, up, face, w, h, deep, shape = 'round', curl = 0, thick, fur = 0.006, bone = 'ear*', set },
  mirror,
  bones,
  fineness = 1,
) {
  const side = mirror ? -1 : 1;
  const b = bones.findIndex((v) => v.name === bone.replace('*', mirror ? 'L' : 'R'));
  const turn = ([x, f, u]) => [x * side, u, -f];
  const unit = (v) => {
    const l = hypot(...v) || 1;
    return v.map((q) => q / l);
  };
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cross = (p, q) => [
    p[1] * q[2] - p[2] * q[1],
    p[2] * q[0] - p[0] * q[2],
    p[0] * q[1] - p[1] * q[0],
  ];
  const U = unit(turn(up));
  let F = turn(face);
  F = unit(F.map((v, k) => v - U[k] * dot(F, U)));
  const S = cross(U, F);
  const base = turn(at);
  const profile = EARS[shape];
  const skin = thick ?? w * 0.07;
  const rows = Math.round(16 * fineness),
    columns = Math.round(12 * fineness);
  const place = (s, t, back) => {
    const bend = curl * s;
    // Along the curl: an arc of a circle in the plane of `up` and `face`.
    const reach = curl ? (h * Math.sin(bend)) / curl : h * s,
      fall = curl ? (h * (1 - Math.cos(bend))) / curl : 0;
    const wide = w * profile(s);
    const cup = deep * (t * t - 0.35) * (1 - 0.45 * s) * min(1, profile(s) + 0.15);
    const depth = cup - (back ? skin * (1 - s * 0.6) * (1 - t * t * 0.8) : 0);
    return [0, 1, 2].map(
      (k) =>
        base[k] +
        U[k] * (reach - Math.sin(bend) * depth) +
        F[k] * (fall + Math.cos(bend) * depth) +
        S[k] * wide * t,
    );
  };
  for (const back of [false, true]) {
    const from = out.position.length / 3;
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= columns; j++) {
        const s = min(0.998, i / rows),
          t = (j / columns) * 2 - 1;
        const e = 0.01;
        const p = place(s, t, back);
        const du = place(min(0.998, s + e), t, back).map(
          (v, k) => v - place(max(0, s - e), t, back)[k],
        );
        const dv = place(s, min(1, t + e), back).map(
          (v, k) => v - place(s, max(-1, t - e), back)[k],
        );
        let n = unit(cross(dv, du));
        // The inside looks the way the ear opens, the back away from it.
        const bend = curl * s;
        const open = F.map((v, k) => v * Math.cos(bend) - U[k] * Math.sin(bend));
        if (dot(n, open) < 0 !== back) n = n.map((v) => -v);
        out.position.push(...p);
        out.normal.push(...n);
        // One set of ears of several: which one is up to the coat.
        out.part.push((back ? PART.skin : PART.inside) + (SETS[set] ?? 0));
        out.shade.push(back ? 0.95 : min(0.93, 0.5 + 0.4 * abs(t) ** 1.5 + 0.3 * s));
        out.fur?.push(back ? fur * (1 - 0.4 * s) : fur * abs(t) ** 2);
        const way = unit(du);
        out.comb?.push(...way);
        out.skin.push(b, 0, 0, 0);
        out.weight.push(1, 0, 0, 0);
      }
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < columns; j++) {
        const a = from + i * (columns + 1) + j,
          d = a + columns + 1;
        out.index.push(a, a + 1, d, a + 1, d + 1, d);
      }
    fixWinding(out, from);
  }
}

/**
 * An elephant's ear, as a sheet: its outline in the plane it hangs in ([back, up] in meters
 * from where it joins the head), rippled toward the edge and folded over along the top.
 */
const FLAP = [
  [0.02, 0.44],
  [0.16, 0.6],
  [0.42, 0.66],
  [0.74, 0.55],
  [1.0, 0.24],
  [1.06, -0.08],
  [0.98, -0.42],
  [0.8, -0.74],
  [0.55, -1.0],
  [0.38, -1.12],
  [0.24, -0.98],
  [0.12, -0.7],
  [0.02, -0.38],
];
export function flap(out, { bone }, mirror, bones, fineness = 1) {
  const side = mirror ? -1 : 1;
  const b = bones.findIndex((v) => v.name === bone.replace('*', mirror ? 'L' : 'R'));
  const rows = Math.round(26 * fineness),
    columns = Math.round(48 * fineness);
  const edge = resample(
    FLAP.map(([x, y]) => [x, y, 0, 1, 1, 1]),
    8,
  ).map(({ v }) => v);
  // From the root line at the head (s = 0) out to the edge (s = 1).
  const place = (s, t, back) => {
    const e = edge[Math.min(edge.length - 1, Math.round(t * (edge.length - 1)))];
    const root = [0, 0.5 - t * 0.88];
    const y = root[1] + (e[1] - root[1]) * s,
      away = root[0] + (e[0] - root[0]) * s;
    const fold = 0;
    const ripple =
      Math.sin(t * 21) * 0.022 * s ** 3 +
      Math.sin(t * 9 + 1) * 0.045 * s * s +
      Math.sin(away * 9 + y * 5) * 0.008;
    // It stands off the shoulder a little, bellied out in the middle.
    const out3 =
      0.4 +
      away * 0.24 +
      Math.sin(min(1, away) * PI_) * 0.07 +
      ripple +
      Math.sin(clamp01((s - 0.7) / 0.3) * 1.5) * 0.09 * clamp01(1 - t * 3);
    const thin = (0.03 * (1 - s) ** 1.5 + 0.007) * (back ? -1 : 1);
    return [(out3 + thin) * side, 2.62 + y - fold * 0.9, -(1.66 - away * 0.93)];
  };
  for (const back of [false, true]) {
    const from = out.position.length / 3;
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= columns; j++) {
        const s = i / rows,
          t = j / columns;
        const p = place(s, t, back);
        const q = place(min(1, s + 0.03), t, back),
          q0 = place(max(0, s - 0.03), t, back),
          r = place(s, min(1, t + 0.025), back),
          r0 = place(s, max(0, t - 0.025), back);
        const du = q.map((v, k) => v - q0[k]),
          dv = r.map((v, k) => v - r0[k]);
        let n = [
          du[1] * dv[2] - du[2] * dv[1],
          du[2] * dv[0] - du[0] * dv[2],
          du[0] * dv[1] - du[1] * dv[0],
        ];
        const l = hypot(...n) || 1;
        const sign = n[0] * side * (back ? -1 : 1) < 0 ? -1 : 1;
        n = n.map((v) => (v / l) * sign);
        out.position.push(...p);
        out.normal.push(...n);
        out.part.push(PART.skin);
        out.shade.push(back ? 0.6 : 0.82 + 0.15 * s);
        out.fur?.push(0);
        const w = hypot(...du) || 1;
        out.comb?.push(...du.map((v) => v / w));
        const loose = clamp01(s * 5);
        const head = bones.findIndex((v) => v.name === 'head');
        out.skin.push(b, head, 0, 0);
        out.weight.push(loose, 1 - loose, 0, 0);
      }
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < columns; j++) {
        const a = from + i * (columns + 1) + j,
          d = a + columns + 1;
        out.index.push(a, a + 1, d, a + 1, d + 1, d);
      }
    fixWinding(out, from);
  }
}
const PI_ = Math.PI;

/**
 * Hair: ribbons rooted in the skin that fall the way they are combed, lying on the body
 * rather than through it. `uv.x` runs across a lock, `uv.y` from root to tip.
 */
export function hair(raw, bones, locks) {
  const { field, gradient, spec, tubes } = raw;
  const boneIndex = new Map(bones.map((b, i) => [b.name, i]));
  const out = { position: [], normal: [], uv: [], shade: [], skin: [], weight: [], index: [] };
  const find = (name) => {
    const i = bones.findIndex((b) => b.name === name);
    if (i < 0) throw new Error(`no bone "${name}"`);
    return i;
  };
  let turn = 0;
  for (const lock of locks) {
    const {
      root,
      way,
      length,
      width,
      droop = 1,
      lift = 0.008,
      segments = 6,
      bone,
      tint = 1,
      stiff = 0,
      fine = false,
    } = lock;
    // One of four cuts of hair; the fifth is a single bristle.
    const cut = fine ? 4 : (turn++ * 7) % 4;
    let p = [root[0], root[2], -root[1]];
    let v = [way[0], way[2], -way[1]];
    const vl = hypot(...v) || 1;
    v = v.map((q) => q / vl);
    const base = out.position.length / 3;
    // Growing from the skin, a lock goes wherever that skin goes; a tail's hang down its bones.
    const names = Array.isArray(bone) ? bone : null;
    const held = pulls(spec, tubes, boneIndex, ...p).top;
    const step = length / segments;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const g = gradient(...p);
      const d = field(...p);
      // Kept just off the skin; out in the air it simply hangs.
      const off = lift * (0.4 + t);
      if (d < off) p = p.map((q, k) => q + g[k] * (off - d));
      const close = clamp01(1 - (d - off) / (length * 0.25));
      const face = close > 0.05 ? g : lock.face ? [lock.face[0], lock.face[2], -lock.face[1]] : g;
      let s = [
        v[1] * face[2] - v[2] * face[1],
        v[2] * face[0] - v[0] * face[2],
        v[0] * face[1] - v[1] * face[0],
      ];
      const sl = hypot(...s) || 1;
      s = s.map((q) => q / sl);
      const w = width * (0.75 + 0.5 * Math.sin(Math.PI * min(1, t * 1.15))) * 0.5;
      for (const e of [-1, 1]) {
        out.position.push(...p.map((q, k) => q + s[k] * w * e));
        // Lit as the coat beneath it, turned a little round the lock.
        const nrm = face.map((q, k) => q + s[k] * e * 0.35);
        const nl = hypot(...nrm) || 1;
        out.normal.push(...nrm.map((q) => q / nl));
        out.uv.push((cut + (e < 0 ? 0.02 : 0.98)) / 5, t);
        out.shade.push(tint);
        if (!names) {
          out.skin.push(...held.map(([b]) => b));
          out.weight.push(...held.map(([, w]) => w));
          continue;
        }
        const at = t * (names.length - 1),
          a = Math.floor(at);
        const f = at - a;
        out.skin.push(find(names[a]), find(names[min(names.length - 1, a + 1)]), 0, 0);
        out.weight.push(1 - f, f, 0, 0);
      }
      // Gravity, against how stiff the hair is.
      v = [v[0], v[1] - droop * (1 - stiff) * (step / length) * 1.6, v[2]];
      if (d < off + 0.01) {
        const into = v[0] * g[0] + v[1] * g[1] + v[2] * g[2];
        if (into < 0) v = v.map((q, k) => q - g[k] * into);
      }
      const l = hypot(...v) || 1;
      v = v.map((q) => q / l);
      p = p.map((q, k) => q + v[k] * step);
    }
    for (let i = 0; i < segments; i++) {
      const a = base + i * 2;
      out.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  return out;
}
