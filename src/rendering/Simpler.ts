import * as THREE from 'three';

/**
 * What is far from the player is drawn from a plainer build of the same model. `reach` is
 * how much nearer a scope brings things: a person 100 m off in a sniper's sight is close. `x` and `z` are where the camera is.
 */
export const view = { reach: 1, x: 0, z: 0 };
/** People further than this many meters are drawn plainer, about a pixel's difference. */
const PLAINER = 30;
/** Should something `distance` meters off be drawn plainer? A little slack stops flicker. */
export const plainer = (distance: number, already: boolean) =>
  distance > (already ? PLAINER - 3 : PLAINER) * view.reach;

/** How far from the camera something is over the ground, m. */
export const fromCamera = (at: { x: number; z: number }) =>
  Math.hypot(at.x - view.x, at.z - view.z);

const made = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

/**
 * The same model from fewer triangles: corners within one `cell` (in the model's own units) of each other
 * become one of them, and triangles that shrink to nothing go. Only the list of triangles
 * is new; the corners themselves (and with them the texture, the bones, the memory) are
 * shared with the full model. Made once for each model.
 */
export function simpler(geometry: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  let sizes = made.get(geometry);
  if (!sizes) made.set(geometry, (sizes = new Map()));
  let result = sizes.get(cell);
  if (!result) sizes.set(cell, (result = simplify(geometry, cell)));
  return result;
}

/** The corners that stand on one exact point: several, where a texture has a seam. */
interface Spot {
  x: number;
  y: number;
  z: number;
  corners: number[];
}
function simplify(geometry: THREE.BufferGeometry, cell: number) {
  const { position, normal, uv } = geometry.attributes;
  const index = geometry.index;
  if (!position) return geometry;
  const total = index ? index.count : position.count;
  const at = (i: number) => (index ? index.getX(i) : i);
  // Corners by cell, and within it by the point they stand on.
  const numbers = new Map<number, number>();
  const cells: Spot[][] = [];
  const cellOf = new Int32Array(position.count).fill(-1);
  const same = cell / 500;
  for (let i = 0; i < total; i++) {
    const v = at(i);
    if (cellOf[v]! >= 0) continue;
    const x = position.getX(v),
      y = position.getY(v),
      z = position.getZ(v);
    const key =
      ((Math.round(x / cell) + 1024) * 2048 + Math.round(y / cell) + 1024) * 2048 +
      Math.round(z / cell) +
      1024;
    let number = numbers.get(key);
    if (number === undefined) {
      numbers.set(key, (number = cells.length));
      cells.push([]);
    }
    cellOf[v] = number;
    const spots = cells[number]!;
    const spot = spots.find(
      (s) => Math.abs(s.x - x) < same && Math.abs(s.y - y) < same && Math.abs(s.z - z) < same,
    );
    if (spot) spot.corners.push(v);
    else spots.push({ x, y, z, corners: [v] });
  }
  const difference = (a: number, b: number) => {
    let d = 0;
    if (uv) d += (uv.getX(a) - uv.getX(b)) ** 2 + (uv.getY(a) - uv.getY(b)) ** 2;
    if (normal)
      d +=
        0.02 *
        (1 -
          normal.getX(a) * normal.getX(b) -
          normal.getY(a) * normal.getY(b) -
          normal.getZ(a) * normal.getZ(b));
    return d;
  };
  const goes = new Int32Array(position.count);
  for (const spots of cells) {
    let mx = 0,
      my = 0,
      mz = 0;
    for (const s of spots) {
      mx += s.x / spots.length;
      my += s.y / spots.length;
      mz += s.z / spots.length;
    }
    // The point on the most seams stays, so textures stay whole; then the one in the middle.
    let kept = spots[0]!,
      nearest = Infinity;
    for (const s of spots) {
      const distance = (s.x - mx) ** 2 + (s.y - my) ** 2 + (s.z - mz) ** 2;
      const seams = s.corners.length - kept.corners.length;
      if (seams > 0 || (seams === 0 && distance < nearest)) {
        kept = s;
        nearest = distance;
      }
    }
    for (const s of spots)
      for (const v of s.corners) {
        let best = kept.corners[0]!,
          least = Infinity;
        if (kept.corners.length > 1)
          for (const candidate of kept.corners) {
            const d = difference(v, candidate);
            if (d < least) [best, least] = [candidate, d];
          }
        goes[v] = best;
      }
  }
  const triangles: number[] = [];
  const seen = new Set<number>();
  const n = cells.length;
  for (let i = 0; i + 2 < total; i += 3) {
    const a = at(i),
      b = at(i + 1),
      c = at(i + 2);
    const ca = cellOf[a]!,
      cb = cellOf[b]!,
      cc = cellOf[c]!;
    if (ca === cb || cb === cc || ca === cc) continue;
    // Many small triangles can end up as the same large one.
    const key =
      ca < cb && ca < cc
        ? (ca * n + cb) * n + cc
        : cb < cc
          ? (cb * n + cc) * n + ca
          : (cc * n + ca) * n + cb;
    if (seen.has(key)) continue;
    seen.add(key);
    triangles.push(goes[a]!, goes[b]!, goes[c]!);
  }
  const plain = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes))
    plain.setAttribute(name, attribute);
  plain.setIndex(triangles);
  if (geometry.boundingSphere) plain.boundingSphere = geometry.boundingSphere.clone();
  else plain.computeBoundingSphere();
  return plain;
}
