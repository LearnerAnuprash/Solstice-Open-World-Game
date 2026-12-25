import * as THREE from 'three';
import { foodById } from '../../../shared/fair.js';
import { seededRandom } from '../../core/math.js';
import { Kit, bulbCloud, type Bulb } from './Kit.js';

/**
 * Street food, each at its real size, y up and standing on 0. The counters and the hand use
 * the same models: `fine` ones close to the eye, plainer ones in heaps.
 */
export const SUGAR = 0xc9131c,
  BUN = 0xd0c5ae,
  CREPE = 0xe0a653,
  LAMB = 0x7a3d20,
  BROTH = 0xb8702c,
  TEA = 0xb98052,
  PORCELAIN = 0xc6cbca,
  COBALT = 0x21418f,
  BAMBOO = 0xcfa765;

const v = new THREE.Vector3(),
  c = new THREE.Vector3(),
  in_ = new THREE.Vector3(),
  tone = new THREE.Color(),
  blend = new THREE.Color();
const mix = (a: number, b: number, t: number) =>
  tone
    .setHex(a)
    .lerp(blend.setHex(b), Math.min(1, Math.max(0, t)))
    .getHex();
/** Rough noise for colors and lumps, from a point. */
const mottle = (x: number, y: number, z: number, f: number) =>
  (Math.sin(x * f + Math.sin(z * f * 1.7) * 1.4) +
    Math.sin(y * f * 1.3 + Math.sin(x * f * 0.8) * 1.6) +
    Math.sin(z * f * 1.1 + Math.sin(y * f * 1.9))) /
    6 +
  0.5;

interface Bite {
  x: number;
  y: number;
  z: number;
  r: number;
}
/**
 * Take bites out of a shape: whatever is inside one is pressed back onto its surface, with
 * the scallops teeth leave, and shows what is inside.
 */
function bitten(
  geometry: THREE.BufferGeometry,
  bites: readonly Bite[],
  /** Somewhere inside that is never eaten. */
  core: THREE.Vector3,
  outside: (x: number, y: number, z: number) => number,
  inside: (x: number, y: number, z: number, depth: number) => number,
) {
  // Worked on with its corners shared, so that it stays smooth, and then cut into faces.
  const p = geometry.attributes.position!;
  const deep = new Float32Array(p.count);
  const paint: number[] = [];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const from = v.length();
    for (const b of bites) {
      c.set(b.x, b.y, b.z);
      const teeth = b.r * (1 + 0.05 * Math.abs(Math.sin(Math.atan2(v.x - b.x, v.y - b.y) * 9)));
      if (v.distanceTo(c) >= teeth) continue;
      // Straight in toward the part that is left, until out of the bite.
      in_.subVectors(core, v);
      const far = in_.length();
      in_.divideScalar(far || 1);
      c.sub(v);
      const along = c.dot(in_);
      const t = along + Math.sqrt(Math.max(0, teeth * teeth - c.lengthSq() + along * along));
      v.addScaledVector(in_, Math.min(t, far * 0.97));
      deep[i] = Math.max(deep[i]!, Math.max(0.004, from - v.length()));
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  const index = geometry.index!;
  for (let f = 0; f < index.count; f += 3) {
    const [i, j, k] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
    const cut = Math.max(deep[i]!, deep[j]!, deep[k]!);
    const x = (p.getX(i) + p.getX(j) + p.getX(k)) / 3,
      y = (p.getY(i) + p.getY(j) + p.getY(k)) / 3,
      z = (p.getZ(i) + p.getZ(j) + p.getZ(k)) / 3;
    paint.push(cut > 0 ? inside(x, y, z, cut) : outside(x, y, z));
  }
  let n = 0;
  return { geometry: geometry.toNonIndexed(), color: () => paint[Math.floor(n++) % paint.length]! };
}
const smooth = (geometry: THREE.BufferGeometry) => {
  geometry.computeVertexNormals();
  return geometry;
};
/** Push every corner of a shape about. */
function shaped(geometry: THREE.BufferGeometry, move: (v: THREE.Vector3) => void) {
  const p = geometry.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    move(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return smooth(geometry);
}
const shapes = new Map<string, THREE.BufferGeometry>();
const once = (key: string, make: () => THREE.BufferGeometry) => {
  let g = shapes.get(key);
  if (!g) shapes.set(key, (g = make()));
  return g;
};

// ----- hawthorn on a stick ---------------------------------------------------------------------

/** One haw in its sugar: pitted, dimpled at the crown, with a skirt of set syrup. */
export function haw(kit: Kit, x: number, y: number, z: number, r = 0.0165, fine = false) {
  const g = once(`haw${fine}`, () =>
    shaped(new THREE.SphereGeometry(1, fine ? 26 : 10, fine ? 18 : 7), (p) => {
      const a = Math.atan2(p.z, p.x);
      const top = Math.max(0, p.y - 0.72);
      const k = 1 + 0.035 * Math.sin(a * 5 + p.y * 2) + 0.02 * mottle(p.x, p.y, p.z, 9);
      p.multiplyScalar(k);
      p.y = p.y * 0.93 - top * 1.5;
    }),
  );
  kit.add(
    g,
    (a, b, d) => mix(SUGAR, b > 0.6 ? 0x6b2a12 : 0x8e0a14, mottle(a, b, d, 13) * 0.75 - 0.15),
    { x, y, z, sx: r, sy: r, sz: r },
    'wet',
  );
  if (!fine) return;
  // Pores of the skin, pale under the glaze, and a bubble or two in the sugar.
  for (let i = 0; i < 16; i++) {
    const h = 1 - (i + 0.5) / 8,
      a = i * 2.4,
      q = Math.sqrt(1 - h * h);
    kit.bead(
      r * 0.045,
      0xe89a72,
      x + Math.cos(a) * q * r,
      y + h * r * 0.92,
      z + Math.sin(a) * q * r,
    );
  }
}
/** A stick of them; `count` left, eaten from the top. */
export function tanghulu(kit: Kit, count = 6, fine = false) {
  kit.cyl(0.0019, 0.0023, 0.27, BAMBOO, 0, 0.075, 0, 7, 'wood');
  kit.cyl(0.0002, 0.0019, 0.012, BAMBOO, 0, 0.216, 0, 7);
  for (let i = 0; i < count; i++)
    kit.in({ y: 0.052 + i * 0.0275, ry: i * 1.9, rz: Math.sin(i * 3) * 0.12 }, () =>
      haw(kit, 0, 0, 0, 0.0155 - i * 0.0004, fine),
    );
  if (count === 6) kit.cyl(0.0085, 0.009, 0.0012, 0xe8863a, 0, 0.206, 0, 16, 'wet');
}

// ----- buns, dumplings and baskets ------------------------------------------------------------

/** Dough gathered into `folds` pleats that wind up to a twist. */
function pleated(folds: number, twist: number, squat: number, detail: number) {
  const g = new THREE.SphereGeometry(1, folds * detail, detail * 6);
  return shaped(g, (p) => {
    const h = p.y,
      a = Math.atan2(p.z, p.x);
    const up = Math.max(0, (h + 0.05) / 1.05);
    const ridge = Math.abs(Math.sin(((a + up * twist) * folds) / 2));
    const k = 1 - 0.17 * up ** 0.8 * (1 - ridge ** 0.7) * Math.min(1, (1 - h) * 7);
    const pinch = 1 - 0.13 * up * up;
    p.x *= k * pinch;
    p.z *= k * pinch;
    p.y = h < -0.55 ? -0.55 - (h + 0.55) * -0.12 : h - Math.max(0, h - 0.88) * 1.6;
    // The twist at the top stands up again.
    p.y = (p.y + 0.6) * squat;
  });
}
/** A steamed bun, its soft skin, and the pork inside once it is bitten. */
export function bun(kit: Kit, x: number, y: number, z: number, r = 0.045, eaten = 0, fine = false) {
  const base = once(`bun${fine}`, () => pleated(18, 1.5, 0.72, fine ? 6 : 2));
  kit.in({ x, y, z, sx: r, sy: r, sz: r }, () => {
    const outside = (a: number, b: number, d: number) =>
      mix(BUN, 0xe4d3b4, mottle(a, b, d, 5) * 0.5 + (b < 0.08 ? 0.4 : 0));
    if (!eaten) kit.add(base, outside, {}, 'dough');
    else {
      // The first bite from the front, the next ones either side and lower.
      const all: Bite[] = [
        { x: 0, y: 0.86, z: -0.95, r: 0.62 },
        { x: 0.62, y: 0.8, z: -0.6, r: 0.66 },
        { x: -0.6, y: 0.7, z: -0.42, r: 0.74 },
      ];
      const { geometry, color } = bitten(
        base.clone(),
        all.slice(0, eaten),
        new THREE.Vector3(0.1, 0.3, 0.62),
        outside,
        (a, b, d) => {
          const meat = Math.hypot(a, (b - 0.42) * 1.2, d) < 0.62;
          const n = mottle(a, b, d, 24);
          return meat
            ? n > 0.66
              ? 0x4f8a35
              : mix(0xa8613c, 0x70341c, n)
            : mix(0xfbf5e9, 0xeadbbf, n);
        },
      );
      kit.add(geometry, color, {}, 'dough', true);
    }
    kit.add(
      once('knot', () =>
        shaped(new THREE.SphereGeometry(0.14, 14, 9), (p) => {
          const a = Math.atan2(p.z, p.x);
          p.multiplyScalar(1 + 0.22 * Math.sin(a * 6 + p.y * 20));
        }),
      ),
      BUN,
      { y: eaten > 1 ? -9 : 1.0, sx: eaten > 1 ? 0.001 : 1 },
      'dough',
    );
  });
}
/** A soup dumpling: thin skin, the broth showing brown through it. */
export function soupDumpling(kit: Kit, x: number, y: number, z: number, r = 0.0205, fine = false) {
  const g = once(`xlb${fine}`, () => pleated(18, 2.2, 0.74, fine ? 4 : 1));
  kit.in({ x, y, z, sx: r, sy: r, sz: r }, () => {
    kit.add(
      g,
      (a, b, d) => mix(0xdcc8a2, b < 0.55 ? 0xc89658 : 0xe2d7bf, 0.3 + mottle(a, b, d, 4) * 0.6),
      {},
      fine ? 'wet' : 'dough',
    );
    kit.bead(0.13, 0xdccba8, 0, 0.98, 0, 'dough');
  });
}
/** A steamer basket: a bent bamboo hoop, laced, with a slatted floor and a cloth. */
export function basket(kit: Kit, r: number, h: number, fine = false) {
  const sides = fine ? 48 : 22;
  kit.lathe(
    [
      [r * 0.97, 0],
      [r, 0.002],
      [r, h],
      [r * 0.94, h],
      [r * 0.94, h * 0.3],
    ],
    (x, y, z) => mix(BAMBOO, 0xa87a3c, mottle(x, y, z, 40 / r / 9)),
    {},
    'wood',
    sides,
  );
  for (const t of [0.12, 0.86]) {
    kit.ring(r * 1.012, h * 0.075, 0xb58a48, { y: h * t }, 'wood', Math.PI * 2, sides);
  }
  for (let i = 0; i < 4; i++)
    kit.in({ ry: (i / 4) * Math.PI * 2 }, () => {
      for (let k = 0; k < 3; k++)
        kit.box(r * 0.03, h * 0.9, r * 0.03, 0x8a5f2c, k * r * 0.05, h * 0.5, r * 1.012);
    });
  const slats = fine ? 11 : 5;
  for (let i = 0; i < slats; i++) {
    const x = ((i + 0.5) / slats) * 2 - 1;
    kit.box(
      (r * 1.5) / slats,
      h * 0.05,
      Math.sqrt(1 - x * x) * r * 1.86,
      BAMBOO,
      x * r * 0.94,
      h * 0.3,
      0,
    );
  }
  kit.cyl(r * 0.86, r * 0.86, h * 0.03, 0xf4efe0, 0, h * 0.34, 0, sides, 'cloth');
}
/** A little woven lid beside it. */
export function lid(kit: Kit, r: number) {
  kit.lathe(
    [
      [r, 0],
      [r * 1.02, r * 0.16],
      [r * 0.8, r * 0.26],
      [r * 0.3, r * 0.34],
      [0.001, r * 0.35],
    ],
    (x, _y, z) =>
      (Math.floor((x / r) * 14 + 40) + Math.floor((z / r) * 14 + 40)) % 2 ? BAMBOO : 0xb98c4a,
    {},
    'wood',
    28,
  );
  kit.ring(r * 0.09, r * 0.025, 0x8a5f2c, { y: r * 0.38, rx: Math.PI / 2 });
}

// ----- off the griddle and the grill ------------------------------------------------------------

/** A crepe folded round egg, scallion and a crisp sheet, in a paper sleeve. */
export function jianbing(kit: Kit, left = 1, fine = false) {
  const top = 0.035 + 0.115 * left,
    w = 0.043;
  const layers = fine ? 5 : 3;
  for (let i = 0; i < layers; i++) {
    const z = (i / (layers - 1) - 0.5) * 0.03;
    const across = fine ? 18 : 6,
      rows = fine ? 14 : 5;
    const points: [number, number, number][][] = [];
    for (let r = 0; r <= rows; r++) {
      const y = 0.012 + ((top - 0.012) * r) / rows;
      points.push(
        Array.from({ length: across + 1 }, (_, k) => {
          const u = (k / across) * 2 - 1;
          const wide = w * (0.8 + 0.2 * (y / 0.15)) * (1 - i * 0.03);
          // The bitten edge dips where the teeth went in.
          const edge =
            left < 1 && r === rows ? 0.012 * Math.cos(u * 1.4) + 0.002 * Math.sin(u * 19 + i) : 0;
          const bulge = 0.011 * (1 - u * u) * Math.sign(z || 1);
          return [u * wide, y - edge, z + bulge + 0.0016 * Math.sin(u * 7 + y * 90 + i)] as [
            number,
            number,
            number,
          ];
        }),
      );
    }
    const crisp = i === (layers - 1) / 2;
    kit.quads(
      points,
      (x, y, zz) => {
        const n = mottle(x, y, zz, 170);
        if (crisp) return mix(0xd9932f, 0x9a5a18, n);
        return n > 0.72 ? 0x9c5a22 : mix(CREPE, 0xf3cf7f, mottle(x, y, zz, 60));
      },
      'crust',
    );
  }
  // The folds at the sides, and what is peeping out at the top.
  for (const s of [-1, 1])
    kit.tube(
      [
        [s * w * 0.82, 0.014, 0],
        [s * w * 0.9, top * 0.5, 0],
        [s * w * 0.98, top - 0.004, 0],
      ],
      0.0145,
      CREPE,
      'crust',
      12,
      false,
      fine ? 12 : 6,
    );
  const rng = seededRandom(4);
  for (let i = 0; i < (fine ? 60 : 12); i++) {
    const x = (rng() * 2 - 1) * w * 0.86,
      z = (rng() * 2 - 1) * 0.014;
    const y = top - 0.004 - (left < 1 ? 0.011 * Math.cos((x / w) * 1.4) : 0) + rng() * 0.004;
    const kind = i % 6;
    if (kind < 2)
      kit.ring(
        0.0026,
        0.0009,
        i % 4 ? 0x4f9a35 : 0x9fce6a,
        { x, y, z, rx: rng() * 3, rz: rng() * 3 },
        'matt',
        6.283,
        7,
      );
    else if (kind === 2)
      kit.box(0.008, 0.0012, 0.005, 0xf6d23e, x, y, z, { rx: rng(), rz: rng() }, 'dough');
    else if (kind === 3) kit.bead(0.0012, 0x1c1713, x, y + 0.002, z);
    else
      kit.box(
        0.011,
        0.0012,
        0.006,
        kind === 4 ? 0x7fae45 : 0x9c2c12,
        x,
        y,
        z,
        { ry: rng() * 3, rz: rng() - 0.5 },
        'wet',
      );
  }
  // The sleeve: greaseproof paper, printed, creased.
  const paper: [number, number, number][][] = [];
  for (let r = 0; r <= 6; r++)
    paper.push(
      Array.from({ length: 29 }, (_, k) => {
        const a = (k / 28) * Math.PI * 2;
        const y = r * 0.0125,
          grow = 0.94 + r * 0.02;
        const crease = 1 + 0.03 * Math.sin(a * 9 + r);
        return [
          Math.cos(a) * w * 1.13 * grow * crease,
          y + (r === 6 ? 0.004 * Math.sin(a * 3) : 0),
          Math.sin(a) * 0.029 * grow * crease,
        ] as [number, number, number];
      }),
    );
  kit.quads(paper, (_x, y) => (y > 0.03 && y < 0.043 ? 0xc62f2a : 0xefe3c8), 'cloth');
}
/** Lamb on a flat skewer: cubes with fat between, charred, thick with cumin and chilli. */
export function skewer(kit: Kit, count = 5, fine = false) {
  kit.box(0.0042, 0.27, 0.0016, 0xc79a5a, 0, 0.085, 0, {}, 'wood');
  const g = (i: number) =>
    once(`lamb${fine}${i % 3}`, () =>
      shaped(
        new THREE.BoxGeometry(
          1,
          1,
          1,
          ...((fine ? [7, 7, 7] : [2, 2, 2]) as [number, number, number]),
        ),
        (p) => {
          const l = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) / p.length();
          p.multiplyScalar(0.62 + l * 0.44);
          p.multiplyScalar(0.92 + 0.2 * mottle(p.x + i, p.y, p.z, 6 + (i % 3)));
        },
      ),
    );
  for (let i = 0; i < count; i++) {
    const fat = i % 3 === 1;
    kit.add(
      g(i),
      (a, b, d) => {
        const n = mottle(a + i, b, d, 7);
        const char = Math.max(Math.abs(a), Math.abs(d)) > 0.47 ? 0.4 : 0;
        return fat ? mix(0xe0b070, 0x8a4d20, n + char) : mix(LAMB, 0x2c140b, n * 0.8 + char - 0.15);
      },
      { y: 0.073 + i * 0.027, ry: i * 0.5, sx: 0.027, sy: 0.0245, sz: 0.021 },
      'crust',
    );
    if (!fine) continue;
    const rng = seededRandom(50 + i);
    for (let k = 0; k < 34; k++) {
      const a = rng() * 6.283,
        y = 0.073 + i * 0.027 + (rng() - 0.5) * 0.022;
      const x = Math.cos(a) * 0.0136,
        z = Math.sin(a) * 0.0112;
      if (k % 3)
        kit.box(0.0011, 0.0034, 0.0011, k % 2 ? 0xc79a4a : 0x8a5c22, x, y, z, {
          rx: rng() * 3,
          rz: rng() * 3,
        });
      else kit.box(0.0024, 0.0008, 0.0018, 0xd02a12, x, y, z, { ry: a, rz: rng() }, 'gloss');
    }
  }
}

// ----- a bowl of noodles -------------------------------------------------------------------------

/** Blue and white: a band of cloud scroll, a line at the lip, a foot ring. */
const blueWhite = (r: number, h: number) => (x: number, y: number, z: number) => {
  const a = Math.atan2(z, x),
    t = y / h;
  const near = Math.hypot(x, z) / r;
  if (t > 0.945 || (t > 0.1 && t < 0.13) || (t > 0.8 && t < 0.825)) return COBALT;
  const scroll = Math.sin(a * 10 + Math.sin(t * 22) * 1.7) * Math.cos(t * 19 + Math.sin(a * 5) * 2);
  if (t > 0.2 && t < 0.75 && near > 0.4 && scroll > 0.42) return scroll > 0.7 ? COBALT : 0x5b7cc4;
  return PORCELAIN;
};
/** A thin-walled pot of porcelain from its outer profile, painted, with an inside. */
function porcelain(
  kit: Kit,
  profile: readonly (readonly [number, number])[],
  wall: number,
  fine: boolean,
) {
  const r = Math.max(...profile.map((p) => p[0])),
    h = profile[profile.length - 1]![1];
  const curve = new THREE.CatmullRomCurve3(
    profile.map(([x, y]) => new THREE.Vector3(x, y, 0)),
    false,
    'centripetal',
  );
  const outer = curve.getPoints(fine ? 64 : 10).map((p) => new THREE.Vector2(p.x, p.y));
  kit.add(new THREE.LatheGeometry(outer, fine ? 180 : 20), blueWhite(r, h), {}, 'china', !fine);
  const inner = curve
    .getPoints(fine ? 18 : 6)
    .filter((p) => p.y > profile[1]![1] + wall)
    .reverse()
    .map((p) => new THREE.Vector2(Math.max(0.0005, p.x - wall), p.y));
  inner.unshift(new THREE.Vector2(r - wall * 0.4, h + wall * 0.5));
  inner.unshift(outer[outer.length - 1]!.clone());
  inner.push(new THREE.Vector2(0.0005, profile[1]![1] + wall));
  kit.add(new THREE.LatheGeometry(inner, fine ? 64 : 16), 0xf0f3f1, {}, 'china');
}
export function noodleBowl(kit: Kit, left = 1, fine = false) {
  porcelain(
    kit,
    [
      [0.03, 0],
      [0.031, 0.006],
      [0.04, 0.012],
      [0.063, 0.034],
      [0.074, 0.062],
      [0.077, 0.068],
    ],
    0.0026,
    fine,
  );
  const level = 0.02 + 0.036 * left;
  const wide = 0.045 + 0.026 * left;
  kit.cyl(wide, wide * 0.98, 0.002, BROTH, 0, level, 0, fine ? 40 : 14, 'wet');
  const rng = seededRandom(31);
  // Beads of chilli oil on the broth.
  for (let i = 0; i < (fine ? 46 : 0); i++) {
    const a = rng() * 6.28,
      q = Math.sqrt(rng()) * wide * 0.95;
    kit.cyl(
      0.0008 + rng() * 0.0026,
      0.001,
      0.0004,
      i % 3 ? 0xd2581a : 0xb52a10,
      Math.cos(a) * q,
      level + 0.0012,
      Math.sin(a) * q,
      9,
      'wet',
    );
  }
  // The noodles: long strands folded over each other in a loose nest.
  const strands = Math.round((fine ? 30 : 7) * left);
  for (let i = 0; i < strands; i++) {
    const a = i * 2.4,
      q = wide * 0.62 * Math.sqrt(rng());
    const points: [number, number, number][] = [];
    for (let k = 0; k < 6; k++) {
      const b = a + k * (0.55 + rng() * 0.4),
        d = q * (0.55 + 0.6 * rng()) + 0.006;
      points.push([
        Math.cos(b) * d,
        level + 0.0008 + 0.0075 * left * (1 - d / wide) + 0.004 * Math.sin(k * 1.9 + i),
        Math.sin(b) * d,
      ]);
    }
    kit.tube(
      points,
      0.0016,
      i % 3 ? 0xf2d89a : 0xe6c178,
      'wet',
      fine ? 22 : 8,
      false,
      fine ? 7 : 4,
    );
  }
  if (left > 0.3) {
    // Half an egg, slices of beef, greens and scallion.
    kit.in({ x: 0.026, y: level + 0.006, z: 0.018, rx: 0.25, rz: -0.35, ry: 0.4 }, () => {
      kit.add(
        once(
          'egg',
          () => new THREE.SphereGeometry(1, 26, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
        ),
        0xd9b48c,
        { sx: 0.0165, sy: 0.012, sz: 0.021 },
        'wet',
      );
      kit.add(
        once('white', () => new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2)),
        0xfbf6ea,
        { y: 0.0004, sx: 0.0165, sz: 0.021 },
        'wet',
      );
      kit.add(
        once('yolk', () => new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
        (x, _y, z) => mix(0xf08a14, 0xf9b52c, Math.hypot(x, z)),
        { y: 0.0004, sx: 0.0088, sy: 0.0022, sz: 0.0098 },
        'wet',
      );
    });
    for (let i = 0; i < 3; i++)
      kit.add(
        once('beef', () =>
          shaped(new THREE.CylinderGeometry(1, 1, 0.12, 22, 1), (p) => {
            const a = Math.atan2(p.z, p.x);
            const k = 1 + 0.14 * Math.sin(a * 2 + 1) + 0.05 * Math.sin(a * 7);
            p.x *= k;
            p.z *= k * 0.72;
            p.y += p.x * p.x * 0.16;
          }),
        ),
        (x, y, z) =>
          mix(0x7c4530, mottle(x, y, z, 6) > 0.6 ? 0xc08a68 : 0x4e2417, mottle(x, y, z, 11)),
        {
          x: -0.024 + i * 0.008,
          y: level + 0.006 + i * 0.0026,
          z: 0.012 - i * 0.012,
          ry: 0.4 + i * 0.3,
          rz: 0.2,
          sx: 0.019,
          sy: 0.019,
          sz: 0.019,
        },
        'wet',
      );
    for (let i = 0; i < 4; i++)
      kit.in(
        {
          x: 0.012 + i * 0.007,
          y: level + 0.004,
          z: -0.036 + i * 0.005,
          ry: 1.1 + i * 0.25,
          rz: 0.2,
        },
        () => {
          kit.add(
            once('leaf', () =>
              shaped(new THREE.SphereGeometry(1, 14, 8), (p) => {
                p.y = p.y * 0.12 + p.x * p.x * 0.2 + 0.08 * Math.sin(p.z * 9);
              }),
            ),
            (x) => (Math.abs(x) < 0.12 ? 0x9cc873 : 0x2f6e2a),
            { sx: 0.007, sy: 0.007, sz: 0.017 },
            'wet',
          );
        },
      );
  }
  for (let i = 0; i < (fine ? 40 : 6) * left; i++) {
    const a = rng() * 6.28,
      q = Math.sqrt(rng()) * wide * 0.8;
    kit.ring(
      0.0024,
      0.0007,
      i % 3 ? 0x5fa63c : 0xb7dc86,
      {
        x: Math.cos(a) * q,
        y: level + 0.006 + rng() * 0.005,
        z: Math.sin(a) * q,
        rx: rng() * 1.2,
        rz: rng() * 1.2,
      },
      'matt',
      6.283,
      9,
    );
  }
  // Chopsticks across the lip.
  for (const s of [-1, 1])
    kit.bar(
      [-0.105, 0.074, 0.02 + s * 0.004],
      [0.095, 0.078, -0.012 + s * 0.007],
      0.0024,
      0x7c1f1c,
      'gloss',
      6,
    );
}

// ----- mooncakes, sugar and tea ----------------------------------------------------------------------

/** Pressed in a carved mold: a scalloped rim and a flower on top; the yolk shows when bitten. */
export function mooncake(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  r = 0.034,
  eaten = 0,
  fine = false,
) {
  const g = once(`moon${fine}`, () => {
    const rings = fine ? 40 : 7,
      sides = fine ? 120 : 24;
    const profile = [new THREE.Vector2(0.0005, 0)];
    profile.push(
      new THREE.Vector2(0.95, 0),
      new THREE.Vector2(1, 0.05),
      new THREE.Vector2(1, 0.6),
      new THREE.Vector2(0.955, 0.7),
    );
    for (let i = 1; i <= rings; i++)
      profile.push(new THREE.Vector2(0.955 * (1 - i / rings) + 0.0005, 0.7));
    return shaped(new THREE.LatheGeometry(profile, sides), (p) => {
      const a = Math.atan2(p.z, p.x),
        q = Math.hypot(p.x, p.z);
      if (q > 0.93) {
        const k = 1 - 0.055 * (1 - Math.abs(Math.sin(a * 9))) ** 2;
        p.x *= k;
        p.z *= k;
      }
      if (p.y > 0.65) {
        // A border, petals and a round seal in the middle, raised.
        const rim = Math.exp(-(((q - 0.84) / 0.035) ** 2));
        const petal = Math.exp(-(((q - 0.5 - 0.17 * Math.abs(Math.cos(a * 4))) / 0.035) ** 2));
        const vein = q > 0.28 && q < 0.6 ? Math.exp(-((Math.sin(a * 4) / 0.14) ** 2)) * 0.6 : 0;
        const seal =
          Math.exp(-(((q - 0.22) / 0.03) ** 2)) +
          (q < 0.17 ? 0.7 * +(Math.sin(p.x * 34) * Math.sin(p.z * 34) > 0) : 0);
        p.y += 0.06 * Math.min(1, rim + petal + vein + seal);
      }
    });
  });
  const outside = (a: number, b: number, d: number) =>
    mix(mix(0x9a4f16, 0xd98a34, (b - 0.02) * 1.15), 0x6b310c, mottle(a, b, d, 6) * 0.35);
  kit.in({ x, y, z, sx: r, sy: r, sz: r }, () => {
    if (!eaten) return void kit.add(g, outside, {}, 'gloss');
    const bites: Bite[] = [
      { x: 0.15, y: 0.4, z: -1.02, r: 0.72 },
      { x: -0.55, y: 0.4, z: -0.42, r: 0.74 },
    ];
    const { geometry, color } = bitten(
      g.clone(),
      bites.slice(0, eaten),
      new THREE.Vector3(0.45, 0.35, 0.5),
      outside,
      (a, b, d) => {
        const yolk = Math.hypot(a, (b - 0.36) * 1.1, d) < 0.36;
        return yolk
          ? mix(0xf39a1c, 0xd8650c, mottle(a, b, d, 16))
          : b < 0.07 || b > 0.62
            ? 0xb8712c
            : mix(0x7c4a1e, 0x9a6630, mottle(a, b, d, 14));
      },
    );
    kit.add(geometry, color, {}, 'dough', true);
    kit.ball(0.335, 0xef8f1a, 0, 0.35, 0, 'wet', 0.8);
  });
}
/** Molten sugar poured on marble in one line: a dragon, flat as glass, on a stick. */
export function sugarDragon(kit: Kit, left = 1, fine = false) {
  kit.cyl(0.0019, 0.0021, 0.23, BAMBOO, 0, 0.05, 0.0024, 7, 'wood');
  const amber = 0xd98a1a;
  const line = (points: [number, number][], r = 0.0021) => {
    const kept = points.filter(([x, y]) => left >= 1 || y - x * 0.35 < 0.055 + 0.125 * left);
    if (kept.length > 1)
      kit.tube(
        kept.map(([x, y]) => [x, y, 0] as [number, number, number]),
        r,
        amber,
        'wet',
        kept.length * (fine ? 5 : 2),
        false,
        fine ? 8 : 4,
      );
  };
  // The body: an S of coils, scales looped along it, then the head, mane, whiskers and claws.
  const body = (t: number): [number, number] => [
    Math.sin(t * 7.4) * (0.041 - t * 0.012),
    0.045 + t * 0.108,
  ];
  const N = fine ? 60 : 18;
  line(
    Array.from({ length: N + 1 }, (_, i) => body(i / N)),
    0.0034,
  );
  for (const side of [-1, 1])
    line(
      Array.from({ length: N + 1 }, (_, i) => {
        const [x, y] = body(i / N),
          [nx, ny] = body(i / N + 0.01);
        const l = Math.hypot(nx - x, ny - y),
          w = 0.0085 * Math.sin(Math.min(1, (i / N) * 1.6 + 0.12) * 1.57);
        return [x - ((ny - y) / l) * w * side, y + ((nx - x) / l) * w * side];
      }),
      0.0017,
    );
  for (let i = 2; i < N; i += fine ? 2 : 4) {
    const [x, y] = body(i / N),
      [nx, ny] = body(i / N + 0.01);
    const l = Math.hypot(nx - x, ny - y),
      ux = (nx - x) / l,
      uy = (ny - y) / l;
    // Scales across the body and a fin on its back.
    line(
      [
        [x - uy * 0.008, y + ux * 0.008],
        [x + ux * 0.004, y + uy * 0.004],
        [x + uy * 0.008, y - ux * 0.008],
      ],
      0.0012,
    );
    line(
      [
        [x - uy * 0.0085, y + ux * 0.0085],
        [x - uy * 0.0135 - ux * 0.004, y + ux * 0.0135 - uy * 0.004],
        [x - uy * 0.0085 + ux * 0.005, y + ux * 0.0085 + uy * 0.005],
      ],
      0.0012,
    );
  }
  const head = (x: number, y: number): [number, number] => [x + 0.027, y + 0.156];
  line(
    [
      head(-0.004, 0),
      head(0.006, 0.01),
      head(0.022, 0.008),
      head(0.031, 0.002),
      head(0.022, -0.001),
      head(0.03, -0.007),
      head(0.012, -0.008),
      head(-0.002, -0.004),
    ],
    0.0026,
  );
  line([head(0.001, 0.009), head(-0.006, 0.02), head(-0.004, 0.03)], 0.0018);
  line([head(0.006, 0.01), head(0.002, 0.022), head(0.006, 0.031)], 0.0018);
  line([head(0.028, 0.004), head(0.04, 0.012), head(0.036, 0.024)], 0.0012);
  for (let i = 0; i < 4; i++)
    line(
      [
        head(-0.004, -0.002 - i * 0.003),
        head(-0.016, 0.004 - i * 0.004),
        head(-0.024, -0.002 - i * 0.006),
      ],
      0.0014,
    );
  if (left > 0.9) kit.bead(0.0024, 0x7c3a08, ...head(0.012, 0.004), 0.001, 'wet');
  line(
    [
      [0, 0.045],
      [-0.016, 0.036],
      [-0.034, 0.036],
      [-0.046, 0.046],
      [-0.04, 0.056],
    ],
    0.0024,
  );
  line(
    [
      [-0.034, 0.036],
      [-0.044, 0.028],
      [-0.052, 0.032],
    ],
    0.0016,
  );
  // Four legs, each with three claws.
  for (const [t, d] of [
    [0.24, 1],
    [0.36, 1],
    [0.66, -1],
    [0.78, -1],
  ] as const) {
    const [x, y] = body(t);
    const e: [number, number] = [x + d * 0.024, y - 0.012];
    line([[x + d * 0.006, y], [x + d * 0.018, y + 0.002], e], 0.0022);
    for (const k of [-1, 0, 1])
      line([e, [e[0] + d * 0.007 + k * 0.004, e[1] - 0.009 + Math.abs(k) * 0.002]], 0.0012);
  }
  // Blobs that hold it to the stick.
  for (const y of [0.06, 0.1, 0.14])
    if (left >= 1 || y < 0.05 + 0.12 * left) kit.bead(0.005, amber, 0, y, 0.001, 'wet', 1.4);
}
/** Spun sugar shaped into a peony: petals round petals, white at the heart. */
export function floss(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  color = 0xff9fcb,
  left = 1,
  s = 1,
  fine = false,
) {
  kit.in({ x, y, z, sx: s, sy: s, sz: s }, () => {
    kit.cyl(0.0035, 0.0042, 0.3, 0xf3ecd8, 0, 0.15, 0, 8, 'wood');
    if (left <= 0.02) return;
    const petal = once(`petal${fine}`, () =>
      shaped(new THREE.SphereGeometry(1, fine ? 26 : 8, fine ? 18 : 6), (p) => {
        // Cupped, thin at the edge, and hairy with loose threads.
        p.z = p.z * 0.42 + (p.x * p.x + p.y * p.y) * 0.4;
        p.multiplyScalar(
          0.93 + 0.12 * mottle(p.x, p.y, p.z, 11) + 0.05 * mottle(p.z, p.x, p.y, 37),
        );
      }),
    );
    const rows = [
      [0.018, 3, 0.034, 0.02, 0.35],
      [0.046, 6, 0.05, 0.004, 0.75],
      [0.082, 8, 0.062, -0.018, 1.1],
    ] as const;
    rows.forEach(([r, n, size, down, open], row) => {
      for (let i = 0; i < n; i++) {
        // Eaten from the top and the side nearest the face, petal by petal.
        if ((row * 3 + ((i * 5) % n)) / 17 > left * 1.05 && left < 1) continue;
        const a = ((i + row * 0.5) / n) * Math.PI * 2;
        const pale = [0xfff4f4, mix(color, 0xffffff, 0.45), color][row]!;
        kit.in({ y: 0.33 + down, ry: a }, () =>
          kit.add(
            petal,
            (px, py) => mix(pale, 0xffffff, Math.max(0, py) * 0.5 + Math.abs(px) * 0.15),
            { z: r, rx: open, sx: size, sy: size, sz: size },
            'cloth',
          ),
        );
      }
    });
    kit.ball(0.03, 0xfff0c2, 0, 0.35, 0, 'cloth');
  });
}
/** A cup without a handle, warm in the fingers: porcelain, milk tea to `left` of the way up. */
export function teacup(kit: Kit, left = 1, fine = false) {
  porcelain(
    kit,
    [
      [0.0175, 0],
      [0.018, 0.004],
      [0.022, 0.009],
      [0.0285, 0.028],
      [0.0315, 0.052],
      [0.0345, 0.07],
      [0.0355, 0.0725],
    ],
    0.0019,
    fine,
  );
  const h = 0.009 + 0.052 * left ** 0.42;
  if (left <= 0) {
    // The leaves at the bottom.
    for (let i = 0; i < 9; i++)
      kit.box(
        0.004,
        0.0007,
        0.0014,
        0x3a2412,
        Math.cos(i * 2.4) * 0.003 * Math.sqrt(i),
        0.0125,
        Math.sin(i * 2.4) * 0.003 * Math.sqrt(i),
        { ry: i },
      );
    return;
  }
  const r = 0.0215 + 0.0105 * Math.min(1, left ** 0.42);
  kit.cyl(r, r * 0.9, 0.0012, TEA, 0, h, 0, fine ? 44 : 14, 'wet');
  // A skin of froth round the edge and a pinch of spice.
  for (let i = 0; i < (fine ? 46 : 0); i++) {
    const a = i * 2.4 + (i % 5) * 0.3;
    kit.bead(
      0.0007 + (i % 4) * 0.0004,
      0xe7c7a0,
      Math.cos(a) * (r - 0.0016 - (i % 3) * 0.0011),
      h + 0.0007,
      Math.sin(a) * (r - 0.0016 - (i % 3) * 0.0011),
      'wet',
      0.6,
    );
  }
  for (let i = 0; i < (fine ? 26 : 0); i++) {
    const q = 0.0032 * Math.sqrt(i);
    kit.bead(
      0.00045,
      i % 2 ? 0x6b3612 : 0x4c6a24,
      Math.cos(i * 2.4) * q,
      h + 0.0009,
      Math.sin(i * 2.4) * q,
    );
  }
}
/** A plate of the same porcelain. */
export function plate(kit: Kit, r = 0.085, fine = false) {
  kit.add(
    new THREE.LatheGeometry(
      [
        [0.0005, 0.004],
        [r * 0.62, 0.004],
        [r * 0.72, 0.008],
        [r, 0.017],
        [r * 1.005, 0.0185],
        [r * 0.98, 0.0165],
        [r * 0.62, 0.0005],
        [r * 0.55, 0],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      fine ? 72 : 24,
    ),
    (x, _y, z) => {
      const q = Math.hypot(x, z) / r,
        a = Math.atan2(z, x);
      if (q > 0.965 || (q > 0.7 && q < 0.72)) return COBALT;
      return q > 0.76 && q < 0.92 && Math.sin(a * 24) * Math.sin(q * 60) > 0.25
        ? 0x4a6cba
        : PORCELAIN;
    },
    {},
    'china',
    true,
  );
}

/**
 * What someone holds and eats, as it looks with `left` (1 to 0) still uneaten. Its grip is
 * at the origin and it stands up along y; the bitten side is toward −z, the eater's mouth.
 */
function treat(kit: Kit, id: string, left: number, eaten: number) {
  switch (id) {
    case 'tanghulu':
      tanghulu(kit, Math.round(left * 6), true);
      break;
    case 'jianbing':
      kit.in({ y: -0.035 }, () => jianbing(kit, left, true));
      break;
    case 'xiaolongbao':
      kit.in({ y: -0.012 }, () => {
        basket(kit, 0.075, 0.036, true);
        [
          [-0.026, -0.024],
          [0.026, -0.024],
          [-0.026, 0.026],
          [0.026, 0.026],
        ].forEach(([x, z], i) => {
          if (i >= eaten) soupDumpling(kit, x!, 0.0125, z!, 0.0215, true);
        });
      });
      break;
    case 'baozi':
      kit.in({ y: -0.012 }, () => {
        // A square of paper under it.
        kit.quads(
          Array.from({ length: 5 }, (_, i) =>
            Array.from({ length: 5 }, (_, k) => {
              const x = (k - 2) * 0.022,
                z = (i - 2) * 0.022;
              return [x, 0.0008 + (x * x + z * z) * 5, z] as const;
            }),
          ),
          0xf1ead8,
          'cloth',
        );
        bun(kit, 0, 0.002, 0, 0.044, eaten, true);
      });
      break;
    case 'skewers':
      skewer(kit, Math.round(left * 5), true);
      break;
    case 'noodles':
      kit.in({ y: -0.012 }, () => noodleBowl(kit, left, true));
      break;
    case 'mooncake':
      kit.in({ y: 0.026, rx: -Math.PI / 2 + 0.5 }, () =>
        mooncake(kit, 0, -0.01, 0, 0.036, eaten, true),
      );
      break;
    case 'sugardragon':
      sugarDragon(kit, left, true);
      break;
    case 'candyfloss':
      floss(kit, 0, -0.08, 0, 0xff8fc0, left, 1, true);
      break;
    case 'chiya':
      // Held round its middle.
      kit.in({ y: -0.036 }, () => teacup(kit, left, true));
      break;
    case 'pinwheel':
      kit.cyl(0.005, 0.005, 0.42, 0xf3ecd8, 0, 0.13, 0, 6);
      break;
    case 'balloon':
      // The string; what floats on the end of it is a part that sways (see handheld).
      break;
    case 'flute':
      kit.cyl(0.011, 0.011, 0.44, 0xd1a45c, 0, 0, 0, 14, 'wood', { rz: Math.PI / 2 });
      for (let i = 0; i < 6; i++) kit.bead(0.0042, 0x2c1d10, -0.02 - i * 0.026, 0.0095, 0);
      for (const x of [-0.19, 0.06, 0.2])
        kit.ring(0.0115, 0.0016, 0xb8303a, { x, rz: Math.PI / 2 });
      break;
    case 'teddy':
      plush(kit, 0.34, 0xb47a45, 0xe9cfa3, 0xb47a45);
      break;
    case 'panda':
      plush(kit, 0.62, 0xf4f1ea, 0xf4f1ea, 0x23252b);
      break;
    case 'sparkler':
      kit.cyl(0.0022, 0.0022, 0.3, 0x3d3f45, 0, 0.12, 0, 5);
      break;
  }
}
/** A soft toy `h` m tall, sitting, its back to +z. */
export function plush(kit: Kit, h: number, fur: number, belly: number, limbs: number) {
  kit.in({ sx: h, sy: h, sz: h }, () => {
    kit.ball(0.25, fur, 0, 0.27, 0, 'matt', 1.08);
    kit.ball(0.19, belly, 0, 0.27, -0.1, 'matt', 1.05);
    kit.ball(0.225, fur, 0, 0.66, -0.02, 'matt', 0.94);
    kit.ball(0.085, belly, 0, 0.61, -0.21, 'matt', 0.8);
    kit.bead(0.028, 0x1d1a1a, 0, 0.64, -0.29, 'gloss');
    for (const s of [-1, 1]) {
      kit.ball(0.085, limbs, s * 0.18, 0.84, 0.01);
      kit.ball(0.05, belly, s * 0.18, 0.84, -0.055);
      if (limbs !== fur) kit.ball(0.058, limbs, s * 0.085, 0.69, -0.185, 'matt', 1.25);
      kit.bead(0.024, 0x141212, s * 0.082, 0.7, -0.225, 'gloss');
      kit.in({ x: s * 0.24, y: 0.36, z: -0.08, rx: 0.9, rz: s * 0.55 }, () =>
        kit.ball(0.082, limbs, 0, 0, 0, 'matt', 2),
      );
      kit.in({ x: s * 0.17, y: 0.1, z: -0.22, rx: 1.45, rz: s * 0.2 }, () =>
        kit.ball(0.1, limbs, 0, 0, 0, 'matt', 1.7),
      );
      kit.ball(0.062, belly, s * 0.2, 0.11, -0.4);
    }
    kit.box(0.16, 0.05, 0.03, 0xd5303c, 0, 0.47, -0.21, { rz: 0.2 });
    kit.box(0.16, 0.05, 0.03, 0xd5303c, 0, 0.47, -0.21, { rz: -0.2 });
  });
}

/** How something is carried: gripped at the side or held up in front. */
export interface Held {
  group: THREE.Group;
  /** Turns or floats by itself. */
  update?: (time: number) => void;
}
/** Models already made: the same bite of the same thing is one set of meshes, cloned. */
const made = new Map<string, THREE.Group>();
const BALLOONS = [0xe8303a, 0x2f7fe0, 0xf5b81e, 0x35a85a, 0xd94fa5];
/** Something to hold, `eaten` bites into it. */
export function handheld(id: string, eaten = 0): Held {
  const food = foodById(id);
  const left = food ? Math.max(0, 1 - eaten / food.bites) : 1;
  const key = `${id}/${left.toFixed(2)}`;
  let model = made.get(key);
  if (!model) {
    model = new THREE.Group();
    const kit = new Kit();
    treat(kit, id, left, eaten);
    kit.build(model, { shadows: false, name: id });
    made.set(key, model);
  }
  const group = model.clone();
  if (id === 'pinwheel') {
    const wheel = new THREE.Group();
    const kit = new Kit();
    for (let i = 0; i < 6; i++)
      kit.in({ rz: (i / 6) * Math.PI * 2 }, () =>
        kit.quads(
          [
            [
              [0, 0, 0.004],
              [0.03, 0.05, 0.03],
            ],
            [
              [0, 0.125, 0.004],
              [0.062, 0.1, 0.006],
            ],
          ],
          [0xe8303a, 0xf5b81e, 0x2f7fe0][i % 3]!,
          'cloth',
        ),
      );
    kit.bead(0.012, 0xf4c64a, 0, 0, 0.014, 'gloss');
    kit.build(wheel, { shadows: false });
    wheel.position.set(0, 0.34, -0.012);
    wheel.rotation.y = Math.PI;
    group.add(wheel);
    return { group, update: (time) => (wheel.rotation.z = time * 5 + Math.sin(time * 0.7) * 3) };
  }
  if (id === 'balloon') {
    const float = new THREE.Group();
    const kit = new Kit();
    balloon(kit, 0, 1.15, 0, BALLOONS[0]!);
    kit.tube(
      [
        [0, 0, 0],
        [0.02, 0.4, 0.01],
        [-0.01, 0.8, 0],
        [0, 1.13, 0],
      ],
      0.0018,
      0xf4f1ea,
      'matt',
      12,
      false,
      3,
    );
    kit.build(float, { shadows: false });
    group.add(float);
    return {
      group,
      update: (time) =>
        float.rotation.set(Math.sin(time * 1.1) * 0.09 + 0.05, 0, Math.sin(time * 0.83) * 0.11),
    };
  }
  if (id === 'sparkler') {
    const kit = new Kit();
    kit.build(group);
    const sparks: Bulb[] = [];
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4,
        h = ((i * 7) % 13) / 6.5 - 1,
        r = 0.03 + ((i * 5) % 11) * 0.009;
      sparks.push({
        x: Math.cos(a) * r,
        y: 0.27 + h * r,
        z: Math.sin(a) * r,
        color: i % 3 ? 0xffd27a : 0xffffff,
        phase: (i * 0.37) % 1,
        size: i ? 0.03 : 0.1,
      });
    }
    const cloud = bulbCloud(sparks);
    group.add(cloud);
    return {
      group,
      update: (time) => {
        cloud.rotation.y = time * 23;
        cloud.scale.setScalar(0.75 + 0.5 * Math.abs(Math.sin(time * 31)));
        cloud.position.y = 0.27 * (1 - cloud.scale.y);
      },
    };
  }
  return { group };
}
export function balloon(kit: Kit, x: number, y: number, z: number, color: number, r = 0.15) {
  kit.lathe(
    [
      [0.004, 0],
      [0.02, 0.012],
      [r * 0.55, r * 0.5],
      [r * 0.93, r * 1.15],
      [r, r * 1.6],
      [r * 0.86, r * 2.1],
      [r * 0.5, r * 2.42],
      [0.001, r * 2.52],
    ],
    color,
    { x, y, z },
    'gloss',
    14,
  );
  kit.bead(0.014, color, x, y, z);
}
