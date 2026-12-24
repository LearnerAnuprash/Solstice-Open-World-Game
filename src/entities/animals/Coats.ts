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
const eyeball =
  (iris: RGB | null, pupil = 0.24) =>
  (spot: Spot, out: number[]) => {
    const { shade } = spot;
    // Prey have eyes that look black; hunters' show their color round the pupil.
    const color: RGB = !iris
      ? [0.035, 0.022, 0.016]
      : shade < pupil
        ? [0.012, 0.012, 0.012]
        : shade < 0.62
          ? iris
          : [0.05, 0.035, 0.03];
    out[0] = color[0];
    out[1] = color[1];
    out[2] = color[2];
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
  else return false;
  return true;
}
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
  bay: { body: 0x7a3e1c, points: 0x17100c, hair: 0x120d0b, soft: 0x94562c, blaze: 'star' },
  chestnut: {
    body: 0x8c4520,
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
  const fawn = name === 'doe';
  const body = hex(fawn ? 0x9a6a3e : 0x83583a);
  return {
    name,
    hair: body,
    paint(spot, out) {
      if (common(spot, out, hex(0x7a6248), hex(0x1d1815), NOSE)) return;
      const { x, f, u, nu } = spot;
      [out[0], out[1], out[2]] = body;
      toward(out, hex(0x5c3d27), smooth(0.45, 1, nu) * 0.45);
      toward(out, hex(0xd9c7a6), smooth(-0.1, -0.75, nu) * smooth(0.4, 0.62, u) * 0.85);
      // Darker legs, white throat, white round the eye and muzzle, a pale rump.
      if (u < 0.5) toward(out, hex(0x6d4a31), smooth(0.5, 0.3, u) * 0.6);
      if (f > 0.5 && u > 1) {
        toward(
          out,
          hex(0xe6dcc6),
          smooth(1.24, 1.2, u + (f - 0.75) * -0.1) * smooth(0.5, 0.62, f) * 0.8,
        );
        toward(out, hex(0x4e3423), smooth(0.8, 0.86, f) * smooth(1.25, 1.27, u) * 0.7);
        toward(out, hex(0xe6dcc6), smooth(0.032, 0.02, Math.hypot(f - 0.727, u - 1.347)) * 0.4);
      }
      if (f < -0.5)
        toward(
          out,
          hex(0xeee6d4),
          smooth(-0.52, -0.58, f) * smooth(0.055, 0.03, Math.abs(x)) * 0.9,
        );
      if (fawn && u > 0.72 && f < 0.4) {
        // A few pale spots along her flanks.
        const n = noise(x * 6 + 1, f * 24, u * 24);
        toward(out, hex(0xe0cda8), smooth(0.8, 0.88, n) * 0.6);
      }
    },
  };
}
function goatCoat(name: string): Coat {
  const looks: Record<string, [number, number, number]> = {
    white: [0xdcd4c4, 0xc9bda6, 0xe6dfd0],
    brown: [0x7a5030, 0x2a1c14, 0xc9a77c],
    black: [0x211c1a, 0x14100f, 0x8a7a68],
    pied: [0xd9d2c4, 0x3a2a20, 0xe4ddcf],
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
          hex(0x6d5f4c),
          hex(0x2c2520),
          [0.2, 0.15, 0.14],
          eyeball([0.62, 0.45, 0.16], 0.26),
        )
      )
        return;
      const { x, f, u, nu } = spot;
      [out[0], out[1], out[2]] = a;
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
            smooth(0.012, 0.006, Math.abs(Math.abs(x) - 0.033)) * smooth(0.86, 0.84, u) * 0.6,
          );
      }
      toward(out, [0.5, 0.42, 0.33], (1 - spot.shade) * 0.2);
    },
  };
}
function lionCoat(name: string): Coat {
  const amber = eyeball([0.72, 0.42, 0.1], 0.2);
  return {
    name,
    hair: hex(name === 'dark' ? 0x4a2f1b : 0x8a5a2c),
    paint(spot, out) {
      if (common(spot, out, NOSE, NOSE, hex(0x5a3a35), amber)) return;
      const { x, f, u, nu } = spot;
      [out[0], out[1], out[2]] = hex(0xb98a52);
      toward(out, hex(0x9a6c3c), smooth(0.45, 1, nu) * 0.5);
      toward(out, hex(0xe0c79c), smooth(0, -0.8, nu) * 0.75);
      if (f > 0.9) {
        // Pale chin, lips and under the eyes; dark lines from the corners of the eyes.
        toward(out, hex(0xe8d8ba), smooth(1.1, 1.05, u) * smooth(0.98, 1.12, f) * 0.85);
        const ex = Math.abs(x) - 0.056;
        toward(out, hex(0xeadcc0), smooth(0.034, 0.016, Math.hypot(ex, u - 1.132)) * 0.75);
        toward(
          out,
          [0.06, 0.04, 0.035],
          smooth(0.027, 0.0215, Math.hypot(ex, f - 1.057, u - 1.158)) * 0.95,
        );
        toward(
          out,
          [0.08, 0.05, 0.04],
          smooth(0.008, 0.003, Math.abs(Math.abs(x) - 0.036 + (1.13 - u) * 0.1)) *
            smooth(1.075, 1.095, u) *
            smooth(1.15, 1.13, u) *
            0.6,
        );
        // Rows of whisker spots.
        const row = Math.abs(((u - 1.045) / 0.014) % 1) - 0.5,
          col = Math.abs(((f - 1.14) / 0.016) % 1) - 0.5;
        if (f > 1.14 && u > 1.045 && u < 1.09 && Math.abs(x) > 0.03)
          toward(out, [0.12, 0.08, 0.06], smooth(0.3, 0.12, Math.hypot(row, col)) * 0.7);
      }
      // Black behind the ears, and the pads of the feet.
      if (u > 1.235) toward(out, [0.06, 0.045, 0.04], smooth(0.1, -0.5, spot.nf) * 0.8);
      if (u < 0.03 && nu < -0.4) toward(out, [0.1, 0.07, 0.07], 0.8);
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
      if (u > 0.31 && spot.nf > 0.2) toward(out, [0.78, 0.5, 0.45], 0.55);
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
  return {
    name,
    hair: c,
    paint(spot, out) {
      if (common(spot, out, NOSE, NOSE, NOSE, eyeball([0.27, 0.14, 0.05], 0.36))) return;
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
      toward(
        out,
        NOSE,
        smooth(0.0175, 0.0145, Math.hypot(Math.abs(x) - 0.0305, f - 0.4855, u - 0.6965)) * 0.8,
      );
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
      [out[0], out[1], out[2]] = hex(0x6b655f);
      toward(out, hex(0x565049), noise(x * 2.4, f * 2.4, u * 2.4) * 0.5);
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
