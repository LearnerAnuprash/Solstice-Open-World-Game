/**
 * The colors animals come in. A coat is worked out for every vertex from where it is on the
 * body, so one sculpted model gives bays and grays, tabbies and tortoiseshells.
 */
export const enum Part {
  Skin,
  Hoof,
  Horn,
  Eye,
  Nose,
  Inside,
  Ivory,
  Hair,
  Lid,
  Gum,
  Tongue,
}
export interface Spot {
  /** Meters to its right, ahead of its middle, and up from the ground. */
  x: number;
  f: number;
  u: number;
  /** The way the surface faces. */
  nx: number;
  nf: number;
  nu: number;
  part: Part;
  /** How open the place is to the sky, 0 to 1 (for an eye: 0 at the pupil, 1 at its rim). */
  shade: number;
}
type RGB = readonly [number, number, number];
export interface Coat {
  name: string;
  paint(spot: Spot, out: number[]): void;
  /** Mane, tail and tufts. */
  hair: RGB;
  /** Without any long hair at all. */
  sleek?: boolean;
  /** How long its hair is, against the longest the model carries. */
  long?: number;
  /** Which of a model's sets of ears it wears. */
  ears?: 'flap' | 'prick';
}
const hex = (value: number): RGB => [
  ((value >> 16) & 255) / 255,
  ((value >> 8) & 255) / 255,
  (value & 255) / 255,
];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const toward = (out: number[], to: RGB, share: number) => {
  for (let i = 0; i < 3; i++) out[i]! += (to[i]! - out[i]!) * share;
};
const lattice = (x: number, y: number, z: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
function noise(x: number, y: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z);
  const u = x - i,
    v = y - j,
    w = z - k;
  const s = u * u * (3 - 2 * u),
    t = v * v * (3 - 2 * v),
    r = w * w * (3 - 2 * w);
  const row = (b: number, c: number) =>
    lattice(i, j + b, k + c) * (1 - s) + lattice(i + 1, j + b, k + c) * s;
  const slab = (c: number) => row(0, c) * (1 - t) + row(1, c) * t;
  return slab(0) * (1 - r) + slab(1) * r;
}
/** The color of the iris; the shader draws the pupil, the fibres and the white. */
const eyeball =
  (iris: RGB | null, _pupil = 0) =>
  (_spot: Spot, out: number[]) => {
    [out[0], out[1], out[2]] = iris ?? [0.16, 0.09, 0.05];
  };
const dark = eyeball(null);
/** The hard parts, the same on every coat of a kind. */
function common(spot: Spot, out: number[], horn: RGB, hoof: RGB, nose: RGB, eye = dark) {
  const set = (c: RGB) => {
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
  };
  if (spot.part === Part.Eye) eye(spot, out);
  else if (spot.part === Part.Hoof) set(hoof);
  else if (spot.part === Part.Horn) {
    set(horn);
    toward(out, [0.93, 0.87, 0.74], noise(spot.x * 60, spot.f * 60, spot.u * 60) * 0.25);
  } else if (spot.part === Part.Nose) set(nose);
  else if (spot.part === Part.Ivory) set([0.88, 0.83, 0.7]);
  else if (spot.part === Part.Gum) set([0.2, 0.09, 0.085]);
  else if (spot.part === Part.Tongue) set([0.72, 0.36, 0.34]);
  else if (spot.part === Part.Lid) set([0.045, 0.03, 0.028]);
  else return false;
  return true;
}
const ears = (name: string) =>
  name === 'shepherd' || name === 'collie' ? ('prick' as const) : ('flap' as const);
const NOSE: RGB = [0.045, 0.035, 0.035];

// ----- horses ---------------------------------------------------------------------------

interface HorseLook {
  body: number;
  /** Legs, muzzle and ears, and how high up the legs it goes. */
  points: number;
  hair: number;
  /** Belly, flanks and muzzle fade to this. */
  soft: number;
  socks?: number[];
  blaze?: 'star' | 'stripe' | 'blaze';
  dapple?: number;
  /** Paint horses: large white patches from this seed. */
  patches?: number;
  hoof?: number;
}
const HORSES: Record<string, HorseLook> = {
  bay: { body: 0x6a3a20, points: 0x17100c, hair: 0x120d0b, soft: 0x94562c, blaze: 'star' },
  chestnut: {
    body: 0x7d4526,
    points: 0x7a3a1a,
    hair: 0x7c3f1d,
    soft: 0xa96535,
    socks: [0.42, 0, 0.36, 0.44],
    blaze: 'blaze',
    hoof: 0xa58e72,
  },
  black: { body: 0x1a1614, points: 0x0f0d0d, hair: 0x0d0c0c, soft: 0x2c221d, blaze: 'stripe' },
  palomino: {
    body: 0xc2914d,
    points: 0xb07f42,
    hair: 0xe9dcc0,
    soft: 0xdcb57a,
    socks: [0, 0.34, 0.4, 0.4],
    blaze: 'stripe',
    hoof: 0xa58e72,
  },
  gray: { body: 0x9a9b9c, points: 0x4a4a4c, hair: 0x5f6063, soft: 0xc3c3c1, dapple: 1 },
  buckskin: { body: 0xb98f58, points: 0x1c1410, hair: 0x15100d, soft: 0xd2ae78 },
  pinto: {
    body: 0x6b3518,
    points: 0x5a2c14,
    hair: 0x4d2a18,
    soft: 0x844a24,
    socks: [0.55, 0.55, 0.6, 0.6],
    blaze: 'blaze',
    patches: 3.7,
  },
  white: { body: 0xdcd9d2, points: 0xc4bfb7, hair: 0xe9e6de, soft: 0xe9e5dd, hoof: 0x8d8070 },
};
export const HORSE_COATS = Object.keys(HORSES);
const WHITE: RGB = [0.88, 0.86, 0.82];
function horseCoat(name: string): Coat {
  const look = HORSES[name] ?? HORSES.bay!;
  const body = hex(look.body),
    points = hex(look.points),
    soft = hex(look.soft),
    hoof = hex(look.hoof ?? 0x2f2824);
  return {
    name,
    hair: hex(look.hair),
    paint(spot, out) {
      if (common(spot, out, points, hoof, NOSE)) return;
      const { x, f, u, nu } = spot;
      out[0] = body[0];
      out[1] = body[1];
      out[2] = body[2];
      const leg = u < 0.85 && Math.abs(x) > 0.04;
      // Darker along the back, paler under the belly, on the flank and inside the legs.
      if (!leg)
        toward(
          out,
          soft,
          smooth(0.25, -0.7, nu) * 0.7 + smooth(0.16, 0, Math.abs(f + 0.42)) * 0.15,
        );
      toward(out, points, smooth(0.4, 1, nu) * 0.12);
      if (look.dapple) {
        const n = noise(x * 13 + 5, f * 13, u * 13) * noise(x * 7, f * 7 + 3, u * 7) * 2.2;
        if (!leg && f < 0.8) toward(out, [0.8, 0.8, 0.79], smooth(0.4, 0.75, n) * 0.6);
      }
      if (leg) toward(out, points, smooth(0.78, 0.55, u));
      const muzzle = smooth(1.36, 1.5, f - (u - 1.5) * 0.5);
      toward(out, name === 'white' ? [0.42, 0.37, 0.36] : points, muzzle * 0.85);
      if (u > 2.02 && f < 1.12) toward(out, points, smooth(2.05, 2.15, u) * 0.6);
      if (look.patches) {
        const n = noise(x * 2.2 + look.patches, f * 2.1, u * 2.1);
        toward(out, WHITE, smooth(0.5, 0.54, n) * smooth(1.15, 1.0, f));
      }
      if (look.socks && leg) {
        const i = (f > 0 ? 0 : 2) + (x > 0 ? 0 : 1);
        const top = look.socks[i]! + (noise(x * 30, f * 30, 1) - 0.5) * 0.05;
        if (look.socks[i]) toward(out, WHITE, smooth(top + 0.015, top - 0.015, u));
      }
      if (look.blaze && f > 1.05) {
        // Down the front of the face, by how far along it from the poll.
        const along = (f - 1.08) * 0.65 - (u - 1.98) * 0.76;
        const front = (f - 1.08) * 0.76 + (u - 1.98) * 0.65;
        const wide = { star: 0.024, stripe: 0.013, blaze: 0.034 }[look.blaze];
        const ends = look.blaze === 'star' ? smooth(0.23, 0.19, along) : smooth(0.62, 0.56, along);
        toward(
          out,
          WHITE,
          smooth(wide + 0.008, wide - 0.004, Math.abs(x) + noise(along * 22, 3, 8) * 0.009) *
            smooth(0.12, 0.16, along) *
            ends *
            smooth(0.02, 0.035, front),
        );
      }
    },
  };
}

// ----- the rest -------------------------------------------------------------------------

function deerCoat(name: string): Coat {
  const doe = name === 'doe';
  const body = hex(doe ? 0x94673f : 0x82553a);
  return {
    name,
    hair: body,
    sleek: false,
    paint(spot, out) {
      if (spot.part === Part.Horn) {
        // Brown and grooved below, polished pale at the points.
        const n = noise(spot.x * 90, spot.f * 90, spot.u * 14);
        [out[0], out[1], out[2]] = hex(0x5d4630);
        toward(out, hex(0x8f7556), n * 0.6);
        toward(out, hex(0xd8c9a8), smooth(1.55, 2, spot.u + Math.abs(spot.x) * 0.3) * 0.65);
        return;
      }
      if (common(spot, out, hex(0x7a6248), hex(0x1d1815), NOSE, eyeball([0.12, 0.07, 0.04])))
        return;
      const { x, f, u, nu } = spot;
      const ax = Math.abs(x);
      const n = noise(x * 11, f * 11, u * 11);
      [out[0], out[1], out[2]] = body;
      toward(out, hex(0x5c3d27), smooth(0.45, 1, nu) * 0.5 + (n - 0.5) * 0.2);
      if (ax < 0.03)
        toward(out, hex(0x3f2a1d), smooth(0.03, 0.01, ax) * smooth(0.6, 0.95, nu) * 0.5);
      toward(out, hex(0xd4c19c), smooth(-0.1, -0.75, nu) * smooth(0.4, 0.62, u) * 0.85);
      if (spot.part === Part.Inside) {
        toward(out, hex(0xe4d8c0), 0.8);
        toward(out, hex(0x6b4a3c), smooth(0.66, 0.5, spot.shade) * 0.5);
        return;
      }
      if (u < 0.55) {
        toward(out, hex(0x6d4a31), smooth(0.55, 0.35, u) * 0.55);
        toward(out, hex(0xc9b48f), smooth(0.075, 0.066, ax) * smooth(0.6, 0.4, u) * 0.5);
      }
      // The stag's dark, shaggy neck.
      if (!doe && f > 0.3 && u > 0.85)
        toward(out, hex(0x4d3423), smooth(0.36, 0.5, f) * smooth(0.68, 0.6, f) * 0.75);
      if (f > 0.62 && u > 1.18) {
        // Pale throat, chin and muzzle, a ring round the eye, a dark blaze and nose.
        const along = (f - 0.75) * -0.53;
        toward(out, hex(0xe6dcc6), smooth(1.3, 1.27, u - along) * 0.75);
        toward(
          out,
          hex(0x54382a),
          smooth(0.022, 0.012, ax) * smooth(0.72, 0.78, f) * smooth(0, 0.4, nu) * 0.6,
        );
        toward(out, hex(0xe6dcc6), smooth(0.034, 0.022, Math.hypot(f - 0.735, u - 1.352)) * 0.55);
        toward(out, hex(0x2e2019), smooth(0.9, 0.93, f) * smooth(1.235, 1.245, u) * 0.75);
        toward(
          out,
          hex(0xe6dcc6),
          smooth(1.238, 1.23, u - (f - 0.9) * -0.2) * smooth(0.86, 0.9, f) * 0.9,
        );
      }
      // The pale rump with its dark edge.
      if (f < -0.48 && u > 0.66) {
        const patch = smooth(-0.5, -0.545, f + ax * 0.35);
        toward(out, hex(0x4e3526), smooth(-0.47, -0.51, f + ax * 0.35) * 0.5);
        toward(out, hex(0xe9dcc0), patch * 0.92);
      }
    },
  };
}
function goatCoat(name: string): Coat {
  const looks: Record<string, [number, number, number]> = {
    white: [0xb9b0a0, 0xa3967f, 0xc9c1b2],
    brown: [0x74503a, 0x2a1c14, 0xc9a77c],
    black: [0x211c1a, 0x14100f, 0x8a7a68],
    pied: [0xbab2a4, 0x3a2a20, 0xc9c1b2],
  };
  const [a, b, c] = (looks[name] ?? looks.white!).map(hex) as unknown as [RGB, RGB, RGB];
  return {
    name,
    hair: name === 'pied' ? b : c,
    paint(spot, out) {
      if (
        common(
          spot,
          out,
          hex(0x6a5b48),
          hex(0x3a322a),
          [0.2, 0.15, 0.14],
          eyeball([0.7, 0.55, 0.25]),
        )
      )
        return;
      const { x, f, u, nu } = spot;
      [out[0], out[1], out[2]] = a;
      if (spot.part === Part.Inside) {
        toward(out, [0.74, 0.55, 0.48], 0.6);
        return;
      }
      const lips = 0.7665 - (f - 0.62) * 0.2;
      if (f > 0.6 && u < 0.8)
        toward(out, [0.16, 0.12, 0.11], smooth(0.004, 0.0015, Math.abs(u - lips)) * 0.6);
      if (name === 'pied') {
        toward(out, b, smooth(0.16, 0.2, f + (noise(x * 14, f * 14, u * 14) - 0.5) * 0.12));
        toward(out, WHITE, smooth(0.012, 0.008, Math.abs(x)) * smooth(0.46, 0.5, f));
      } else {
        // The eel stripe down the back, dark shins, a striped face.
        toward(out, b, smooth(0.02, 0.008, Math.abs(x)) * smooth(0.6, 0.9, nu) * 0.8);
        toward(out, b, smooth(0.24, 0.16, u) * 0.7);
        toward(out, c, smooth(-0.1, -0.7, nu) * 0.6);
        if (f > 0.45)
          toward(
            out,
            c,
            smooth(0.012, 0.006, Math.abs(Math.abs(x) - 0.024)) * smooth(0.875, 0.86, u) * 0.85,
          );
      }
      toward(out, [0.5, 0.42, 0.33], (1 - spot.shade) * 0.2);
    },
  };
}
function lionCoat(name: string): Coat {
  const amber = eyeball([0.55, 0.39, 0.16]);
  const female = name === 'lioness';
  const mane = hex(name === 'dark' ? 0x7a4c26 : 0xb27a40);
  return {
    name,
    hair: mane,
    paint(spot, out) {
      if (common(spot, out, hex(0x4a3a2c), NOSE, hex(0x3b2422), amber)) return;
      const { x, f, u, nu } = spot;
      const ax = Math.abs(x);
      const n = noise(x * 9, f * 9, u * 9);
      [out[0], out[1], out[2]] = hex(female ? 0xb38d60 : 0xae875a);
      toward(out, hex(0x94683c), smooth(0.35, 1, nu) * 0.5 + (n - 0.5) * 0.12);
      // Cream underneath, inside the legs and down their backs.
      toward(out, hex(0xe2cda6), smooth(0.05, -0.8, nu) * 0.8);
      if (u < 0.62) toward(out, hex(0xd9bf95), smooth(0.12, 0.07, ax) * 0.6);
      if (u < 0.13) toward(out, hex(0xcfae80), 0.45);
      // Under the mane the skin is as dark as the hair over it.
      if (!female && f > 0.36 && f < 0.95 && u > 0.6)
        toward(
          out,
          hex(name === 'dark' ? 0x2c1a10 : 0x4a2e18),
          smooth(0.4, 0.5, f + (u - 0.9) * 0.3) *
            smooth(0.96, 0.9, f) *
            smooth(0.66, 0.76, u) *
            0.9,
        );
      if (spot.part === Part.Inside) {
        toward(out, hex(0xd8bf98), 0.8);
        toward(out, hex(0x3a241c), smooth(0.62, 0.42, spot.shade) * 0.75);
        return;
      }
      if (f > 0.93 && u > 0.93) {
        // Richer over the bridge and brow; white chin, lips and under the eyes.
        toward(out, hex(0xa07444), smooth(1.1, 1.16, u) * 0.5);
        toward(out, hex(0xeee2ca), smooth(1.012, 0.998, u) * smooth(1.04, 1.16, f) * 0.95);
        toward(out, hex(0xe6d6b8), smooth(1.085, 1.05, u) * smooth(1.09, 1.16, f) * 0.85);
        const eye = Math.hypot(ax - 0.066, f - 1.09, u - 1.143);
        toward(out, hex(0xe8d8b8), smooth(0.062, 0.036, eye) * smooth(1.15, 1.13, u) * 0.85);
        toward(out, hex(0xe0caa0), smooth(0.04, 0.02, Math.hypot(ax - 0.06, u - 1.19)) * 0.6);
        // The black line running down from the inner corner of the eye.
        toward(
          out,
          [0.07, 0.045, 0.04],
          smooth(0.008, 0.003, Math.abs(ax - 0.05 + (1.13 - u) * 0.1)) *
            smooth(1.085, 1.105, u) *
            smooth(1.145, 1.13, u) *
            smooth(1.08, 1.1, f) *
            0.8,
        );
        // Black lips, and rows of whisker spots.
        toward(out, [0.09, 0.06, 0.05], smooth(0.009, 0.004, Math.abs(u - 1.014)) * 0.9);
        const row = Math.abs((((u - 1.036) / 0.0125) % 1) + 1) % 1,
          col = Math.abs((((f - 1.14) / 0.0155) % 1) + 1) % 1;
        if (f > 1.15 && f < 1.24 && u > 1.036 && u < 1.075 && ax > 0.035)
          toward(
            out,
            [0.12, 0.08, 0.06],
            smooth(0.32, 0.14, Math.hypot(row - 0.5, col - 0.5)) * 0.8,
          );
        toward(out, hex(0x5a4436), smooth(1.246, 1.256, f) * smooth(1.055, 1.075, u) * 0.6);
        // Fine marks on the forehead.
        if (u > 1.19)
          toward(out, hex(0x7d5430), smooth(0.45, 0.9, Math.sin(ax * 260 + n * 4)) * 0.25);
      }
      // Black backs to the ears, and the pads of the feet.
      if (u > 1.2 && f < 0.9 && spot.shade > 0.94)
        toward(out, [0.075, 0.055, 0.05], smooth(1.29, 1.24, u) * 0.85);
      if (u < 0.02 && nu < -0.4) toward(out, [0.12, 0.08, 0.075], 0.8);
      if (f < -1.12) toward(out, [0.12, 0.08, 0.06], 0.7);
    },
  };
}
function catCoat(name: string): Coat {
  const eyes: Record<string, RGB> = {
    ginger: [0.72, 0.5, 0.1],
    tabby: [0.45, 0.6, 0.14],
    tuxedo: [0.62, 0.64, 0.1],
    calico: [0.4, 0.6, 0.2],
    gray: [0.7, 0.45, 0.08],
  };
  const eye = eyeball(eyes[name] ?? eyes.tabby!, 0.17);
  const base: Record<string, [number, number]> = {
    ginger: [0xc67a35, 0x9a4f1c],
    tabby: [0x8a7a63, 0x2e2620],
    tuxedo: [0x191819, 0x191819],
    calico: [0xe2dccf, 0x1c1a1a],
    gray: [0x6b7078, 0x565b63],
  };
  const [ground, mark] = (base[name] ?? base.tabby!).map(hex) as unknown as [RGB, RGB];
  return {
    name,
    hair: [0.92, 0.92, 0.9],
    paint(spot, out) {
      const pink = name === 'tuxedo' || name === 'gray' ? NOSE : ([0.72, 0.42, 0.38] as RGB);
      if (common(spot, out, NOSE, NOSE, pink, eye)) return;
      const { x, f, u, nu } = spot;
      [out[0], out[1], out[2]] = ground;
      if (name === 'tabby' || name === 'ginger') {
        const warp = (noise(x * 40, f * 40, u * 40) - 0.5) * 1.6;
        // Bars down the flanks, rings round legs and tail, an M on the brow.
        const rings = u < 0.12 || f < -0.2 ? (f < -0.2 ? u * 130 + f * 90 : u * 140) : f * 150;
        toward(
          out,
          mark,
          smooth(0.25, 0.75, Math.sin(rings + warp * 1.4)) * smooth(-0.7, 0, nu) * 0.75,
        );
        toward(out, mark, smooth(0.008, 0.003, Math.abs(x)) * smooth(0.5, 0.9, nu) * 0.8);
        if (f > 0.185 && u > 0.288)
          toward(out, mark, smooth(0.2, 0.8, Math.sin(Math.abs(x) * 520)) * 0.7);
      }
      if (name === 'calico') {
        const n = noise(x * 17 + 4, f * 17, u * 17 + 9),
          m = noise(x * 15, f * 15 + 30, u * 15);
        toward(out, hex(0xc27433), smooth(0.52, 0.55, n));
        toward(out, mark, smooth(0.6, 0.63, m));
      }
      // White chin, chest, belly and feet.
      const bib =
        Math.max(
          smooth(0.05, 0.035, u) * (name === 'gray' ? 0 : 1),
          smooth(-0.55, -0.85, nu),
          smooth(0.262, 0.256, u) * smooth(0.2, 0.225, f),
          smooth(0.1, 0.13, f) * smooth(0.235, 0.22, u) * smooth(0.022, 0.012, Math.abs(x)),
        ) * (name === 'gray' ? 0.35 : 1);
      if (name !== 'tabby' || u > 0.2) toward(out, [0.93, 0.91, 0.87], bib * 0.92);
      if (spot.part === Part.Inside) toward(out, [0.8, 0.6, 0.53], 0.7);
    },
  };
}
function dogCoat(name: string): Coat {
  const looks: Record<string, [number, number, number]> = {
    golden: [0xb98147, 0xd9b07a, 0xd3a566],
    black: [0x1b1817, 0x2c2522, 0x1b1817],
    chocolate: [0x4b2c1b, 0x6a4229, 0x4b2c1b],
    shepherd: [0x9a6b3c, 0x1b1614, 0x6b4a2c],
    collie: [0x171516, 0xe9e5dc, 0x1c1a1a],
  };
  const [a, b, c] = (looks[name] ?? looks.golden!).map(hex) as unknown as [RGB, RGB, RGB];
  const short = name === 'black' || name === 'chocolate';
  return {
    name,
    hair: c,
    ears: ears(name),
    sleek: short,
    long: short ? 0.3 : name === 'shepherd' ? 0.75 : 1,
    paint(spot, out) {
      if (common(spot, out, NOSE, NOSE, NOSE, eyeball([0.3, 0.16, 0.06]))) return;
      const { x, f, u, nu } = spot;
      [out[0], out[1], out[2]] = a;
      if (name === 'shepherd') {
        // A black saddle and mask.
        const wave = (noise(x * 14, f * 14, u * 14) - 0.5) * 0.08;
        toward(out, b, smooth(0.42, 0.48, u + wave) * smooth(0.36, 0.28, f));
        toward(out, b, smooth(0.5, 0.55, f) * 0.95);
      } else if (name === 'collie') {
        const wave = (noise(x * 16, f * 16, 2) - 0.5) * 0.07;
        toward(
          out,
          b,
          smooth(0.2, 0.24, f + wave) * smooth(0.36, 0.33, f + wave) * smooth(0.7, 0.62, u),
        );
        toward(out, b, smooth(0.19, 0.15, u));
        toward(
          out,
          b,
          smooth(0.016, 0.01, Math.abs(x) - smooth(0.48, 0.54, f) * 0.03) * smooth(0.4, 0.44, f),
        );
      } else {
        toward(out, b, smooth(0.1, -0.7, nu) * 0.7);
        toward(out, b, smooth(0.5, 0.58, f) * 0.3);
      }
      if (spot.part === Part.Inside) toward(out, [0.5, 0.36, 0.3], 0.4);
      // Black lips.
      if (f > 0.47 && u > 0.6)
        toward(out, NOSE, smooth(0.0045, 0.002, Math.abs(u - 0.6345)) * 0.85);
    },
  };
}
function elephantCoat(name: string): Coat {
  return {
    name,
    hair: [0.05, 0.045, 0.045],
    paint(spot, out) {
      if (common(spot, out, NOSE, hex(0x9a9084), NOSE, eyeball([0.3, 0.17, 0.06], 0.3))) return;
      const { x, f, u, nu } = spot;
      [out[0], out[1], out[2]] = hex(0x7a736b);
      toward(out, hex(0x645d55), noise(x * 2.4, f * 2.4, u * 2.4) * 0.5);
      // Dust on the back and head, mud up the legs, pink freckles on ears and trunk.
      toward(out, hex(0x97826a), smooth(0.3, 1, nu) * 0.5 * noise(x * 3, f * 3, 7));
      toward(out, hex(0x5b4a3a), smooth(0.9, 0.1, u) * 0.45);
      const freckle = smooth(0.66, 0.8, noise(x * 26, f * 26, u * 26));
      if ((Math.abs(x) > 0.4 && u > 1.6 && f > 1.2 && f < 2) || f > 2.15)
        toward(out, hex(0xa98476), freckle * 0.4 * smooth(3.1, 2.2, u));
    },
  };
}

const MAKERS = {
  horse: horseCoat,
  deer: deerCoat,
  goat: goatCoat,
  lion: lionCoat,
  cat: catCoat,
  dog: dogCoat,
  elephant: elephantCoat,
} as const;
export type AnimalKind = keyof typeof MAKERS;
export const ANIMAL_KINDS = Object.keys(MAKERS) as AnimalKind[];
export const COATS: Record<AnimalKind, readonly string[]> = {
  horse: HORSE_COATS,
  deer: ['buck', 'doe'],
  goat: ['white', 'brown', 'black', 'pied'],
  lion: ['tawny', 'dark', 'lioness'],
  cat: ['ginger', 'tabby', 'tuxedo', 'calico', 'gray'],
  dog: ['golden', 'black', 'chocolate', 'shepherd', 'collie'],
  elephant: ['gray'],
};
export const coatOf = (kind: AnimalKind, name: string): Coat => MAKERS[kind](name);
