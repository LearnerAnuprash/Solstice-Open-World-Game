/**
 * A lion, by the measurements of a grown African male: 1.2 m at the shoulder, a skull almost
 * 40 cm long, forelegs twice as thick as the hind ones. A lioness is the same without mane.
 */
import { PART } from './sculptor.mjs';
import {
  PI,
  claws,
  cord,
  cos,
  crease,
  dice,
  frame,
  lump,
  paw,
  sin,
  smooth,
  whiskers,
} from './parts.mjs';

export function lion() {
  const bones = frame({
    body: [0, 0, 0.86],
    chest: [0, 0.28, 0.88],
    hips: [0, -0.42, 0.9],
    neck1: [0, 0.56, 0.98],
    neck2: [0, 0.72, 1.07],
    head: [0, 0.86, 1.13],
    jaw: [0, 0.965, 1.06],
    ear: [0.098, 0.885, 1.225],
    tail: [
      [0, -0.8, 0.96],
      [0, -0.93, 0.78],
      [0, -1.0, 0.56],
      [0, -1.08, 0.36],
      [0, -1.22, 0.27],
    ],
    fore: [
      [0.155, 0.5, 0.84],
      [0.15, 0.4, 0.58],
      [0.135, 0.44, 0.2],
      [0.135, 0.485, 0.075],
    ],
    hind: [
      [0.14, -0.52, 0.88],
      [0.155, -0.4, 0.58],
      [0.13, -0.74, 0.33],
      [0.13, -0.685, 0.075],
    ],
  });
  return {
    size: 1.2,
    cell: 0.0095,
    fine: { x: 0.12, f: [0.99, 1.28], u: [0.95, 1.2], cell: 0.003 },
    focus: [
      [0, 1.1, 1.09, 0.3, 3.4],
      [0.135, 0.54, 0.04, 0.12, 1.7],
      [-0.135, 0.54, 0.04, 0.12, 1.7],
      [0.13, -0.63, 0.04, 0.12, 1.5],
      [-0.13, -0.63, 0.04, 0.12, 1.5],
    ],
    bite: {
      back: 0.97,
      front: 1.08,
      line: [
        [0.97, 1.03],
        [1.08, 1.02],
        [1.16, 1.013],
        [1.3, 1.013],
      ],
    },
    triangles: 38000,
    furTriangles: 13000,
    bones,
    tubes: [
      {
        k: 0.045,
        pts: [
          [0, 0.68, 0.87, 0.085, 0.12, 0.13, 'chest'],
          [0, 0.54, 0.86, 0.15, 0.22, 0.25, 'chest'],
          [0, 0.32, 0.85, 0.185, 0.245, 0.3, 'chest'],
          [0, 0.08, 0.85, 0.19, 0.225, 0.285, 'body'],
          [0, -0.18, 0.88, 0.165, 0.2, 0.225, 'hips'],
          [0, -0.42, 0.9, 0.145, 0.2, 0.17, 'hips'],
          [0, -0.64, 0.9, 0.12, 0.17, 0.16, 'hips'],
          [0, -0.79, 0.89, 0.06, 0.085, 0.12, 'hips'],
        ],
      },
      {
        k: 0.045,
        pts: [
          [0, 0.42, 0.93, 0.135, 0.19, 0.2, 'chest'],
          [0, 0.6, 1.01, 0.12, 0.16, 0.18, 'neck1'],
          [0, 0.75, 1.085, 0.11, 0.13, 0.145, 'neck2'],
          [0, 0.86, 1.12, 0.1, 0.1, 0.11, 'head'],
        ],
      },
      // The skull: broad behind, then a long, deep, square muzzle.
      {
        k: 0.018,
        pts: [
          [0, 0.8, 1.14, 0.095, 0.09, 0.1, 'head'],
          [0, 0.89, 1.145, 0.125, 0.104, 0.1, 'head'],
          [0, 0.975, 1.142, 0.126, 0.096, 0.09, 'head'],
          [0, 1.05, 1.13, 0.094, 0.085, 0.08, 'head'],
          [0, 1.12, 1.11, 0.07, 0.07, 0.06, 'head'],
          [0, 1.19, 1.092, 0.064, 0.058, 0.045, 'head'],
          [0, 1.24, 1.084, 0.054, 0.046, 0.038, 'head'],
          [0, 1.258, 1.08, 0.036, 0.03, 0.028, 'head'],
        ],
      },
      // Cheekbones and the muscle that closes the jaw.
      lump('head', 0.1, 0.99, 1.1, 0.036, 0.042, 0.055, 0.022),
      lump('head', 0.092, 0.93, 1.075, 0.05, 0.07, 0.07, 0.028),
      // Brow ridges, the flat bridge of the nose, whisker pads.
      cord('head', 0.012, [0.032, 1.078, 1.186, 0.019], [0.085, 1.04, 1.176, 0.019]),
      {
        k: 0.014,
        cap: 1,
        pts: [
          [0, 1.05, 1.182, 0.04, 0.026, 0.03, 'head'],
          [0, 1.15, 1.152, 0.035, 0.016, 0.03, 'head'],
          [0, 1.24, 1.12, 0.034, 0.014, 0.02, 'head'],
        ],
      },
      lump('head', 0.036, 1.212, 1.05, 0.042, 0.04, 0.042, 0.007, 0, { cap: 1.3 }),
      lump('head', 0.052, 1.145, 1.05, 0.038, 0.04, 0.04, 0.014, 0, { cap: 1.6 }),
      // The nose: a broad, dark wedge, wide at the top and narrow at the lip.
      {
        k: 0.003,
        part: PART.nose,
        cap: 0.6,
        ref: 'fwd',
        pts: [
          [0, 1.262, 1.115, 0.031, 0.01, 0.026, 'head'],
          [0, 1.271, 1.1, 0.027, 0.01, 0.026, 'head'],
          [0, 1.268, 1.08, 0.007, 0.007, 0.02, 'head'],
        ],
      },
      // Lower jaw, square chin.
      {
        k: 0.012,
        pts: [
          [0, 0.94, 1.04, 0.082, 0.04, 0.055, 'jaw'],
          [0, 1.04, 1.01, 0.074, 0.04, 0.046, 'jaw'],
          [0, 1.13, 0.998, 0.063, 0.036, 0.042, 'jaw'],
          [0, 1.19, 0.993, 0.05, 0.034, 0.042, 'jaw'],
          [0, 1.216, 0.99, 0.036, 0.03, 0.032, 'jaw'],
        ],
      },
      // Shoulder blade, the point of the shoulder, the triceps behind it.
      cord('chest', 0.03, [0.085, 0.36, 1.08, 0.045], [0.135, 0.5, 0.86, 0.062]),
      lump('chest', 0.12, 0.43, 0.95, 0.06, 0.15, 0.19, 0.04),
      cord('foreA*', 0.03, [0.13, 0.31, 0.9, 0.055], [0.158, 0.365, 0.64, 0.052]),
      lump('chest', 0.05, 0.63, 0.78, 0.07, 0.1, 0.12, 0.04),
      // Loins, haunch, the long muscle down the back of the thigh.
      lump('hips', 0.06, -0.5, 1.03, 0.06, 0.05, 0.09, 0.04),
      lump('hips', 0.1, -0.6, 0.88, 0.075, 0.15, 0.2, 0.045),
      lump('hindA*', 0.13, -0.47, 0.73, 0.07, 0.15, 0.16, 0.04),
      cord(
        'hindA*',
        0.03,
        [0.1, -0.7, 0.9, 0.05],
        [0.135, -0.6, 0.66, 0.05],
        [0.14, -0.55, 0.52, 0.03],
      ),
      {
        k: 0.022,
        ref: 'fwd',
        mirror: true,
        pts: [
          [0.145, 0.49, 0.84, 0.078, 0.11, 0.13, 'foreA*'],
          [0.152, 0.435, 0.66, 0.069, 0.085, 0.1, 'foreA*'],
          [0.148, 0.41, 0.54, 0.06, 0.07, 0.074, 'foreB*'],
          [0.143, 0.42, 0.43, 0.054, 0.058, 0.058, 'foreB*'],
          [0.138, 0.435, 0.3, 0.045, 0.045, 0.045, 'foreB*'],
          [0.135, 0.44, 0.2, 0.045, 0.044, 0.044, 'foreC*'],
          [0.135, 0.455, 0.12, 0.047, 0.046, 0.044, 'foreD*'],
        ],
      },
      lump('foreB*', 0.146, 0.335, 0.58, 0.028, 0.026, 0.035, 0.02),
      lump('foreC*', 0.14, 0.395, 0.19, 0.014, 0.012, 0.018, 0.01),
      ...paw('foreD*', 0.135, 0.5, 0.074, 0.088, 0.1),
      {
        k: 0.024,
        ref: 'fwd',
        mirror: true,
        pts: [
          [0.12, -0.53, 0.86, 0.09, 0.16, 0.19, 'hindA*'],
          [0.145, -0.465, 0.66, 0.077, 0.125, 0.14, 'hindA*'],
          [0.146, -0.475, 0.54, 0.06, 0.088, 0.09, 'hindB*'],
          [0.138, -0.58, 0.45, 0.043, 0.056, 0.056, 'hindB*'],
          [0.131, -0.7, 0.36, 0.033, 0.037, 0.042, 'hindB*'],
          [0.13, -0.735, 0.3, 0.033, 0.037, 0.04, 'hindC*'],
          [0.13, -0.72, 0.19, 0.034, 0.034, 0.036, 'hindC*'],
          [0.13, -0.69, 0.1, 0.041, 0.04, 0.038, 'hindD*'],
        ],
      },
      // The point of the hock and the tendon to it.
      cord(
        'hindC*',
        0.012,
        [0.137, -0.63, 0.49, 0.018],
        [0.13, -0.778, 0.36, 0.019],
        [0.13, -0.765, 0.3, 0.018],
      ),
      ...paw('hindD*', 0.13, -0.655, 0.064, 0.08, 0.09),
      {
        k: 0.02,
        ref: 'fwd',
        steps: 6,
        pts: [
          [0, -0.77, 0.98, 0.042, 0.042, 0.042, 'hips'],
          [0, -0.86, 0.9, 0.032, 0.032, 0.032, 'tail1'],
          [0, -0.94, 0.76, 0.026, 0.026, 0.026, 'tail2'],
          [0, -1.0, 0.56, 0.022, 0.022, 0.022, 'tail3'],
          [0, -1.08, 0.36, 0.019, 0.019, 0.019, 'tail4'],
          [0, -1.22, 0.27, 0.016, 0.016, 0.016, 'tail5'],
        ],
      },
      // The tongue, lying in the lower jaw.
      {
        k: 0.001,
        part: PART.tongue,
        cap: 1,
        pts: [
          [0, 1.06, 1.014, 0.028, 0.006, 0.01, 'jaw'],
          [0, 1.19, 1.012, 0.026, 0.005, 0.01, 'jaw'],
        ],
      },
    ],
    cuts: [
      // Nostrils: commas, opening to the side.
      crease(0.0015, [0.013, 1.283, 1.102, 0.0065, 0.008], [0.027, 1.272, 1.099, 0.0045, 0.01]),
      // From the nose to the lip, and the line of the mouth curling up at the cheek.
      crease(0.0018, [0, 1.278, 1.082, 0.0022], [0, 1.258, 1.035, 0.003]),
      {
        k: 0.0015,
        tag: PART.gum,
        steps: 3,
        cap: 1,
        pts: [
          [0, 1.0, 1.028, 0.05, 0.002, 0.002, ''],
          [0, 1.08, 1.02, 0.066, 0.0026, 0.0026, ''],
          [0, 1.16, 1.013, 0.076, 0.0026, 0.0026, ''],
          [0, 1.28, 1.013, 0.066, 0.0026, 0.0026, ''],
        ],
      },
      crease(
        0.004,
        [0.074, 1.17, 1.013, 0.004],
        [0.08, 1.09, 1.025, 0.005],
        [0.094, 1.03, 1.04, 0.003],
      ),
      // Behind the shoulder, along the flank, down the thigh.
      crease(0.03, [0.2, 0.27, 0.98, 0.012], [0.215, 0.26, 0.72, 0.014]),
      crease(0.03, [0.195, -0.28, 0.95, 0.01], [0.19, -0.3, 0.74, 0.014]),
      crease(0.02, [0.205, -0.56, 0.86, 0.008], [0.215, -0.51, 0.62, 0.008]),
    ],
    eyes: [
      {
        at: [0.066, 1.09, 1.143],
        r: 0.0215,
        look: [0.62, 1, 0.16],
        sunk: 0.62,
        slant: -0.34,
        open: 0.5,
        brow: 0.3,
        bone: 'head',
      },
    ],
    hard: [
      ...claws('foreD*', 0.135, 0.5, 0.074, 0.088, 0.1, 0.026),
      ...claws('hindD*', 0.13, -0.655, 0.064, 0.08, 0.09, 0.022),
      // Canines: the lower pair close ahead of the upper.
      {
        bone: 'head',
        part: PART.ivory,
        sides: 9,
        pts: [
          [0.027, 1.206, 1.045, 0.0085, 0.0095],
          [0.027, 1.21, 1.02, 0.0065, 0.0075],
          [0.0265, 1.208, 0.99, 0.0015, 0.0015],
        ],
      },
      {
        bone: 'jaw',
        part: PART.ivory,
        sides: 9,
        pts: [
          [0.019, 1.208, 1.0, 0.0075, 0.008],
          [0.02, 1.216, 1.02, 0.006, 0.0065],
          [0.02, 1.217, 1.044, 0.0012, 0.0012],
        ],
      },
      // Front teeth, and the cutting teeth at the sides.
      ...[-0.013, -0.0065, 0, 0.0065, 0.013].flatMap((x) => [
        {
          bone: 'head',
          part: PART.ivory,
          mirror: false,
          sides: 5,
          steps: 1,
          pts: [
            [x, 1.222, 1.032, 0.0032, 0.003],
            [x, 1.224, 1.012, 0.0022, 0.0012],
          ],
        },
        {
          bone: 'jaw',
          part: PART.ivory,
          mirror: false,
          sides: 5,
          steps: 1,
          pts: [
            [x, 1.214, 1.006, 0.0032, 0.003],
            [x, 1.215, 1.022, 0.0022, 0.0012],
          ],
        },
      ]),
      ...[1.16, 1.13, 1.1].flatMap((f, i) => [
        {
          bone: 'head',
          part: PART.ivory,
          sides: 6,
          steps: 1,
          pts: [
            [0.038 + i * 0.004, f, 1.035, 0.005, 0.012],
            [0.038 + i * 0.004, f, 1.006, 0.002, 0.002],
          ],
        },
        {
          bone: 'jaw',
          part: PART.ivory,
          sides: 6,
          steps: 1,
          pts: [
            [0.033 + i * 0.004, f + 0.01, 1.01, 0.005, 0.012],
            [0.033 + i * 0.004, f + 0.01, 1.036, 0.002, 0.002],
          ],
        },
      ]),
    ],
    ears: [
      {
        bone: 'ear*',
        at: [0.1, 0.905, 1.21],
        up: [0.5, 0.0, 0.86],
        face: [0.45, 0.88, 0.05],
        w: 0.05,
        h: 0.09,
        deep: 0.026,
        round: 1,
        fur: 0.012,
      },
    ],
    fur({ x, f, u }) {
      // Sleek on the body, longer on the belly, the chin and behind the legs.
      let long = 0.009;
      long +=
        0.018 *
        smooth(0.68, 0.58, u) *
        smooth(-0.55, -0.2, f) *
        smooth(0.45, 0.2, f) *
        smooth(0.17, 0.05, x);
      if (f > 0.9) {
        long = 0.0045 + 0.005 * smooth(1.04, 0.94, f);
        long += 0.02 * smooth(0.995, 0.965, u) * smooth(1.08, 1.18, f);
        if (f > 1.13 && u > 1.02) long = 0.0028;
      }
      if (u < 0.12) long = 0.006;
      return long;
    },
    comb({ x, f, u }) {
      if (f > 0.98) return [0.5, -1, u > 1.12 ? 0.3 : -0.25];
      if (u < 0.62) return [0, -0.25, -1];
      return [0, -1, -0.4];
    },
    /** How far out the ruff is, by where round the neck. */
    locks(raw) {
      const rng = dice(31);
      const locks = [];
      // Row after row of mane, from the ruff round the face back over the withers, down the
      // throat and along the chest to between the forelegs.
      const rows = [
        [0.98, 1.14, 0.12, 0.11, 'head', 0.09, 60, 0.95],
        [0.955, 1.13, 0.12, 0.11, 'head', 0.12, 62, 0.9],
        [0.91, 1.125, 0.125, 0.12, 'head', 0.16, 64, 0.86],
        [0.86, 1.11, 0.13, 0.14, 'head', 0.19, 64, 0.8],
        [0.8, 1.08, 0.13, 0.15, 'neck2', 0.21, 64, 0.7],
        [0.74, 1.05, 0.14, 0.17, 'neck2', 0.22, 62, 0.62],
        [0.68, 1.02, 0.14, 0.18, 'neck1', 0.23, 60, 0.55],
        [0.61, 0.99, 0.15, 0.2, 'neck1', 0.24, 58, 0.5],
        [0.54, 0.95, 0.17, 0.24, 'neck1', 0.23, 56, 0.45],
        [0.47, 0.93, 0.18, 0.25, 'chest', 0.2, 48, 0.42],
        [0.4, 0.92, 0.18, 0.25, 'chest', 0.16, 40, 0.42],
      ];
      rows.forEach(([f, u, w, h, bone, length, count, tone], row) => {
        for (let i = 0; i < count * 1.35; i++) {
          const a = ((i + rng() * 0.9) / (count * 1.35)) * PI * 2;
          const x = sin(a),
            y = cos(a);
          if (row < 3 && y < -0.72) continue;
          // Behind the shoulders it runs out on the flanks and carries on along the brisket.
          if (row > 8 && y < 0.35 && y > -0.86) continue;
          // Round the face it parts for the cheeks: rooted behind the ears, not over the eyes.
          let root = [
            x * w,
            f + (rng() - 0.5) * 0.04 - (row < 3 ? y * 0.06 : -y * 0.03),
            u + y * h,
          ];
          for (let n = 0; n < 8; n++) {
            const d = raw.field(root[0], root[2], -root[1]);
            root = [root[0] - x * d, root[1], root[2] - y * d];
          }
          const low = y < -0.2 ? 1.35 : y > 0.6 ? 0.8 : 1;
          const out = row < 3 ? 1.15 : 0.55;
          locks.push({
            root: root.map((v, k) => (k === 1 ? v : v - [x, 0, y][k] * 0.008)),
            way: [
              x * out + (rng() - 0.5) * 0.3,
              row < 1 ? -0.4 : -0.9,
              y * out + (row < 3 && y > 0 ? -0.1 : 0) + (rng() - 0.5) * 0.25,
            ],
            length: (length + (rng() - 0.35) * 0.07) * low,
            width: 0.026 + rng() * 0.018,
            bone,
            droop: 0.85 + rng() * 0.4,
            stiff: row < 3 ? 0.45 : 0.25,
            lift: 0.008 + rng() * (row < 3 ? 0.03 : 0.045),
            segments: 5,
            face: [x, 0.15, y],
            // Gold round the face, near black on the chest and shoulders.
            tint: (tone + (rng() - 0.5) * 0.16) * (y < -0.4 ? 0.72 : 1),
          });
        }
      });
      // The tuft at the end of the tail, and hair behind the elbows.
      for (let i = 0; i < 46; i++) {
        const a = rng() * PI * 2;
        locks.push({
          root: [cos(a) * 0.012, -1.13 - rng() * 0.09, 0.325 - rng() * 0.05 + sin(a) * 0.008],
          way: [cos(a) * 0.35, -1, -0.25 + sin(a) * 0.3],
          length: 0.1 + rng() * 0.06,
          width: 0.022,
          bone: 'tail5',
          droop: 0.7,
          segments: 4,
          face: [cos(a), 0, sin(a)],
          tint: 0.16 + rng() * 0.14,
        });
      }
      return locks;
    },
    whiskers: whiskers(dice(4), {
      x: 0.066,
      f: 1.225,
      u: 1.052,
      gap: 0.014,
      length: 0.15,
      width: 0.0014,
    }),
  };
}
