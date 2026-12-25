import * as THREE from 'three';
import type { VehicleKind } from '../entities/VehicleTypes.js';
import { geometryOf, reduce, type Triangle } from '../rendering/FarCars.js';
import { seededRandom } from '../core/math.js';
import type { City } from './City.js';

/** Where one flattened car lies. `pick` (0 to 1) says which of them it is. */
export interface Wreck {
  x: number;
  z: number;
  /** Which stack it is in; they are listed from the ground up. */
  stack: number;
  angle: number;
  pick: number;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const SHEET = 2.2,
  /** Half the yard, and the height of its fence, m. */
  HALF = 53,
  TALL = 3.1;

/** A sheet of ridged iron, standing on the ground and facing +z. */
const RIDGED = (() => {
  const waves = 9;
  const g = new THREE.PlaneGeometry(SHEET + 0.06, 1, waves * 4, 1);
  const at = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++)
    at.setZ(i, Math.sin((at.getX(i) / SHEET) * waves * Math.PI * 2) * 0.035);
  g.computeVertexNormals();
  return g;
})();

/** Fence sheets of every age, posts and rails behind them, and wire along the top. */
function fence(city: City, x: number, z: number, length: number, along: 'x' | 'z', out: number) {
  const m = city.materials;
  const sheets = [m.sheet!, m.sheet!, m.sheetOld!, m.sheet!, m.sheetGreen!, m.sheetOld!];
  const turn = along === 'x' ? 0 : Math.PI / 2;
  const at = (a: number, off: number): [number, number] =>
    along === 'x' ? [x + a, z + off * out] : [x + off * out, z + a];
  const count = Math.round(length / SHEET),
    wide = length / count;
  for (let i = 0; i < count; i++) {
    const a = -length / 2 + (i + 0.5) * wide;
    const n = Math.abs(Math.sin((x + a) * 12.9 + (z + i) * 78.2) * 43758.5) % 1;
    const tall = TALL + (n - 0.5) * 0.18;
    const [px, pz] = at(a, i % 2 ? 0.02 : 0);
    city.batch.add(
      RIDGED,
      sheets[Math.floor(n * sheets.length)]!,
      px,
      tall / 2 + 0.03,
      pz,
      wide / SHEET,
      tall,
      1,
      turn,
      (n - 0.5) * 0.012,
    );
    if (i % 2) continue;
    // A post, and the arm that leans out with the wire.
    const [bx, bz] = at(a - wide / 2, -0.12);
    city.box(bx, TALL / 2 + 0.1, bz, 0.09, TALL + 0.2, 0.09, m.metal!);
    const [ax, az] = at(a - wide / 2, 0.02);
    city.box(ax, TALL + 0.32, az, 0.04, 0.42, 0.04, m.metal!);
  }
  for (const h of [0.55, 2.55]) {
    const [rx, rz] = at(0, -0.07);
    city.box(
      rx,
      h,
      rz,
      along === 'x' ? length : 0.06,
      0.08,
      along === 'x' ? 0.06 : length,
      m.metal!,
    );
  }
  for (const h of [TALL + 0.24, TALL + 0.38, TALL + 0.51]) {
    const [wx, wz] = at(0, 0.02);
    const thin = 0.014;
    city.box(
      wx,
      h,
      wz,
      along === 'x' ? length : thin,
      thin,
      along === 'x' ? thin : length,
      m.metal!,
    );
  }
  const w = along === 'x' ? length : 0.3,
    d = along === 'x' ? 0.3 : length;
  city.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
}

/** A lattice crane: mast, jib and counterweight, a cab, and a claw on its cable. */
function crane(city: City, x: number, z: number) {
  const m = city.materials,
    paint = m.craneYellow!,
    dark = m.dark!;
  const bar = (
    cx: number,
    cy: number,
    cz: number,
    length: number,
    thick: number,
    turn = 0,
    tilt = 0,
    material = paint,
  ) => city.batch.add(BOX, material, cx, cy, cz, length, thick, thick, turn, tilt);
  const half = 0.75,
    top = 18,
    bay = 1.5;
  city.box(x, 0.45, z, 3, 0.7, 3, m.concreteFloor!);
  for (const sx of [-half, half])
    for (const sz of [-half, half]) city.box(x + sx, top / 2 + 0.4, z + sz, 0.15, top, 0.15, paint);
  for (let y = 0.9, k = 0; y < top; y += bay, k++)
    for (const s of [-1, 1]) {
      const lean = Math.atan2(bay, half * 2) * (k % 2 ? 1 : -1),
        long = Math.hypot(bay, half * 2);
      bar(x, y, z + s * half, half * 2, 0.07);
      bar(x + s * half, y, z, half * 2, 0.07, Math.PI / 2);
      bar(x, y + bay / 2, z + s * half, long, 0.06, 0, lean);
      bar(x + s * half, y + bay / 2, z, long, 0.06, Math.PI / 2, lean);
    }
  // The turntable and the cab beside it.
  city.batch.add(new THREE.CylinderGeometry(1.15, 1.15, 0.45, 28), dark, x, top + 0.6, z);
  city.box(x - 0.2, top + 1.6, z + 1.7, 1.9, 1.7, 1.3, paint);
  city.box(x - 0.42, top + 1.78, z + 1.72, 1.6, 0.95, 1.36, m.glass!);
  // The jib: two chords below and one above, laced together.
  const from = x + 6,
    to = x - 19,
    y = top + 1.1,
    rise = 1.15,
    span = from - to;
  for (const s of [-0.55, 0.55]) bar((from + to) / 2, y, z + s, span, 0.13);
  bar((from + to) / 2, y + rise, z, span, 0.13);
  const step = 1.25,
    slope = Math.atan2(rise, step / 2),
    lace = Math.hypot(rise, step / 2);
  for (let a = to, k = 0; a < from - 0.1; a += step, k++) {
    bar(a, y, z, 1.1, 0.06, Math.PI / 2);
    for (const s of [-1, 1]) {
      bar(a + step / 4, y + rise / 2, z + s * 0.28, lace, 0.055, 0, slope);
      bar(a + (step * 3) / 4, y + rise / 2, z + s * 0.28, lace, 0.055, 0, -slope);
    }
  }
  for (const dx of [4.2, 5.4]) city.box(x + dx, y - 0.7, z, 1, 1.9, 1.5, m.concreteFloor!);
  // A head above, with stays to both ends.
  city.box(x, y + 2.3, z, 0.16, 2.6, 0.16, paint);
  for (const [end, high] of [
    [to + 3, rise],
    [from - 0.4, rise],
  ] as const) {
    const run = end - x,
      drop = 3.5 - high;
    bar(
      x + run / 2,
      y + high + drop / 2,
      z,
      Math.hypot(run, drop),
      0.05,
      0,
      -Math.atan2(drop, run),
      dark,
    );
  }
  // The trolley, four falls of cable, and a claw with six tines hanging open.
  const hook = x - 16,
    claw = 9.6;
  city.box(hook, y - 0.2, z, 1.3, 0.25, 1.4, dark);
  for (const sx of [-0.3, 0.3])
    for (const sz of [-0.3, 0.3])
      city.box(hook + sx, (y + claw) / 2 + 0.4, z + sz, 0.03, y - claw - 0.8, 0.03, dark);
  city.batch.add(new THREE.CylinderGeometry(0.5, 0.65, 0.9, 20), dark, hook, claw + 0.5, z);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    // Each tine in three lengths, curving out and back in.
    let r = 0.45,
      h = claw + 0.35;
    for (const [tilt, long, thick] of [
      [0.35, 0.95, 0.2],
      [1.25, 0.9, 0.17],
      [2, 0.75, 0.11],
    ] as const) {
      const dr = Math.cos(tilt) * long,
        dh = -Math.sin(tilt) * long;
      city.batch.add(
        BOX,
        m.metal!,
        hook + Math.cos(a) * (r + dr / 2),
        h + dh / 2,
        z - Math.sin(a) * (r + dr / 2),
        long + 0.06,
        thick,
        thick * 1.5,
        a,
        -tilt,
      );
      r += dr;
      h += dh;
    }
  }
}

/** Eastside Salvage: a fenced scrapyard of crushed cars, a crane and an office cabin. */
export function buildSalvageYard(city: City, x: number, z: number) {
  const m = city.materials,
    rng = city.random;
  city.slab(x, 0.3, z, 106, 0.08, 106, m.dirt!);
  fence(city, x, z - HALF, 106, 'x', -1);
  fence(city, x, z + HALF, 106, 'x', 1);
  fence(city, x + HALF, z, 106, 'z', 1);
  // A wide gate faces the street to the west.
  fence(city, x - HALF, z - 33, 40, 'z', -1);
  fence(city, x - HALF, z + 33, 40, 'z', -1);
  // Stacks of flattened cars along the back and north edges. (The city's other scenery comes
  // from the same run of random numbers: draw as many as ever.)
  for (let k = 0; k < 14; k++) {
    const along = -44 + k * 6.6;
    for (const [cx, cz, rot] of [
      [x + 44, z + along, Math.PI / 2],
      [x + along * 0.8, z - 44, 0],
    ] as const) {
      const layers = 2 + Math.floor(rng() * 3);
      for (let layer = 0; layer < layers; layer++)
        city.wrecks.push({
          pick: rng(),
          x: cx + (rng() - 0.5) * 0.6,
          z: cz,
          stack: k * 2 + (rot ? 0 : 1),
          // The cars are modelled along z, and lie along x here unless turned.
          angle: Math.PI / 2 + rot + (rng() - 0.5) * 0.12 + (layer % 2 ? Math.PI : 0),
        });
      // As long and wide as the cars in it, give or take how carelessly they are piled.
      if (rot) city.solid(cx, cz, 2.6, 4.3);
      else city.solid(cx, cz, 4.8, 2.2);
    }
  }
  crane(city, x + 30, z + 30);
  city.solid(x + 30, z + 30, 1.8, 1.8);
  // Tires, in leaning piles by the gate.
  const tire = new THREE.TorusGeometry(0.27, 0.105, 10, 22).rotateX(Math.PI / 2).scale(1, 1.15, 1);
  const pile = seededRandom(4411);
  for (let i = 0; i < 9; i++) {
    const tx = x - 45 + (i % 3) * 0.85,
      tz = z + 45 + Math.floor(i / 3) * 0.85;
    for (let k = 0; k < 3 + Math.floor(pile() * 5); k++)
      city.batch.add(
        tire,
        m.rubber!,
        tx + (pile() - 0.5) * 0.08,
        0.46 + k * 0.235,
        tz + (pile() - 0.5) * 0.08,
        1,
        1,
        1,
        pile() * 3,
        (pile() - 0.5) * 0.08,
      );
  }
  city.solid(x - 44.15, z + 45.85, 2.6, 2.6);
  // Office cabin with a sign.
  city.box(x - 34, 1.5, z - 36, 10, 3, 5, city.facades.paintedBrick);
  city.box(x - 34, 3.1, z - 36, 10.4, 0.2, 5.4, m.dark!);
  city.colliders.push({ minX: x - 39, maxX: x - 29, minZ: z - 38.5, maxZ: z - 33.5 });
  city.addSign('EASTSIDE SALVAGE', '#ffd08a', x - 53.4, 4.4, z, 18, 2, -Math.PI / 2);
  city.box(x - 53.4, 2, z - 9.5, 0.3, 4, 0.3, m.metal!);
  city.box(x - 53.4, 2, z + 9.5, 0.3, 4, 0.3, m.metal!);
  // Drop-off pad marked on the ground.
  city.stripe(x - 20, 0.36, z, 12, 12, m.yellow!);
  city.box(x - 20, 0.37, z, 11, 0.02, 11, m.dirt!);
}

const PAINTS = [0x8c2f2a, 0x5b6a72, 0x9a8a5a, 0x3e5a46, 0xb9b6ac, 0x2f4468, 0x6d6d6d, 0xa9702c];
const smooth = (x: number, z: number, seed: number) =>
  Math.sin(x * 2.3 + seed) * Math.sin(z * 1.9 - seed * 2) * 0.6 +
  Math.sin(x * 5.7 - seed * 3) * Math.sin(z * 4.9 + seed) * 0.4;

/** A car as the crusher leaves it: the roof down in the body, no glass, buckled and rusting. */
function crush(body: readonly Triangle[], color: number, seed: number) {
  const paint = new THREE.Color(color),
    rust = new THREE.Color(0x5a2f1a),
    dust = new THREE.Color(0x6e5f4b),
    mix = new THREE.Color();
  let high = 0;
  for (const { corners } of body) for (const c of corners) high = Math.max(high, c.y);
  const belt = high * 0.6;
  const kept = body.filter((t) => t.rough !== 0.12 || t.paint);
  const flat = kept.map((t): Triangle => {
    const [a] = t.corners;
    mix.setRGB(...t.color);
    if (t.paint) mix.lerp(mix.clone().multiply(paint), t.paint);
    const eaten = THREE.MathUtils.smoothstep(smooth(a.x * 1.7, a.z * 1.3 + a.y, seed), 0.05, 0.4);
    const speck = Math.abs(Math.sin(a.x * 91 + a.y * 57 + a.z * 73 + seed) * 4375.8) % 1;
    // Rust where the paint went, and years of dust over everything, thickest on top.
    mix.lerp(rust, Math.min(0.92, 0.22 + eaten * 0.65 + (speck - 0.5) * 0.3));
    mix.lerp(dust, 0.22 + 0.2 * Math.max(0, a.ny)).multiplyScalar(0.72 + speck * 0.2);
    return {
      ...t,
      color: [mix.r, mix.g, mix.b],
      corners: t.corners.map((c) => {
        const dent = smooth(c.x, c.z, seed);
        const y = c.y < belt ? c.y * 0.55 : belt * 0.55 + (c.y - belt) * 0.12;
        // What was pushed down goes out at the sides.
        const out = 1 + 0.05 * (1 - Math.abs(c.y / belt - 0.8)) + dent * 0.03;
        return {
          ...c,
          x: c.x * out,
          y: y + dent * 0.1 * Math.min(1, c.y / belt),
          z: c.z * (0.97 + dent * 0.02),
        };
      }) as Triangle['corners'],
    };
  });
  const geometry = geometryOf(flat);
  geometry.deleteAttribute('finish');
  // Buckled sheet: every face its own way.
  geometry.computeVertexNormals();
  // How thick it is where the next one rests: a stray corner digs in.
  const heights = flat.flatMap((t) => t.corners.map((c) => c.y)).sort((a, b) => a - b);
  const foot = heights[Math.floor(heights.length * 0.02)]!,
    top = heights[Math.floor(heights.length * 0.93)]!;
  geometry.translate(0, -foot, 0);
  return { geometry, thick: top - foot };
}
/** Lay the wrecks in their stacks, made from the cars that drive about the city. */
export function dressWrecks(city: City, bodies: ReadonlyMap<VehicleKind, readonly Triangle[]>) {
  const kinds = [...bodies.keys()].filter(
    (kind) => !/bike|motorcycle|horse|van|truck|police|taxi/.test(kind),
  );
  if (!city.wrecks.length || !kinds.length) return;
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const sorts = 10;
  const shapes = Array.from({ length: sorts }, (_, s) => {
    const body = bodies.get(kinds[(s * 5) % kinds.length]!)!,
      look = [PAINTS[s % PAINTS.length]!, s * 1.7 + 0.4] as const;
    return { near: crush(body, ...look), far: crush(reduce(body, 800, 0.12), ...look) };
  });
  const matrix = new THREE.Matrix4(),
    turn = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    one = new THREE.Vector3(1, 1, 1);
  // Each lies on the one below it.
  const piled = new Map<number, number>();
  const lying = city.wrecks.map((w) => {
    const sort = Math.min(sorts - 1, Math.floor(w.pick * sorts)),
      y = piled.get(w.stack) ?? 0.33;
    piled.set(w.stack, y + shapes[sort]!.near.thick);
    turn.setFromAxisAngle(up, w.angle);
    return { sort, at: matrix.compose(new THREE.Vector3(w.x, y, w.z), turn, one).clone() };
  });
  const [first] = city.wrecks;
  for (const detail of ['near', 'far'] as const) {
    const group = new THREE.Group();
    group.name = `Wrecks, ${detail}`;
    shapes.forEach((shape, s) => {
      const here = lying.filter((w) => w.sort === s);
      if (!here.length) return;
      const mesh = new THREE.InstancedMesh(shape[detail].geometry, material, here.length);
      here.forEach((w, i) => mesh.setMatrixAt(i, w.at));
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    });
    city.scene.add(group);
    city.nearby.push({
      object: group,
      x: first!.x - 14,
      z: first!.z + 14,
      range: detail === 'near' ? 95 : 420,
      beyond: detail === 'near' ? 0 : 95,
    });
  }
}
