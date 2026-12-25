/**
 * An African bull elephant, 3.2 m at the shoulder: saddle-backed, flat-browed, with ears the
 * shape of the continent. Its skin is folded deep at the joints and ringed down the trunk.
 */
import { PART } from './sculptor.mjs';
import { cord, cos, crease, dice, frame, lump, sin } from './parts.mjs';

export function elephant() {
  const bones = frame({
    body: [0, 0, 2.1],
    chest: [0, 0.6, 2.15],
    hips: [0, -0.85, 2.1],
    neck1: [0, 1.25, 2.4],
    neck2: [0, 1.4, 2.5],
    head: [0, 1.55, 2.6],
    jaw: [0, 1.85, 2.1],
    ear: [0.4, 1.6, 2.75],
    tail: [
      [0, -1.62, 2.35],
      [0, -1.76, 1.95],
      [0, -1.8, 1.5],
    ],
    fore: [
      [0.46, 0.88, 2.0],
      [0.45, 0.74, 1.4],
      [0.43, 0.82, 0.68],
      [0.43, 0.84, 0.24],
    ],
    hind: [
      [0.42, -1.0, 2.05],
      [0.45, -0.88, 1.35],
      [0.42, -1.12, 0.62],
      [0.42, -1.06, 0.24],
    ],
  });
  const trunk = [
    [0, 2.2, 2.3],
    [0, 2.34, 1.85],
    [0, 2.38, 1.4],
    [0, 2.36, 0.95],
    [0, 2.38, 0.55],
  ];
  trunk.forEach(([x, f, u], i) => bones.push([`trunk${i + 1}`, i ? `trunk${i}` : 'head', x, f, u]));
  // The trunk is ringed: every hand's breadth a fold, closer together toward the tip.
  const line = [
    [2.14, 2.42, 0.235, 0.17],
    [2.27, 2.12, 0.2, 0.17],
    [2.35, 1.8, 0.165, 0.15],
    [2.385, 1.4, 0.13, 0.125],
    [2.365, 0.95, 0.1, 0.098],
    [2.38, 0.55, 0.078, 0.078],
    [2.45, 0.35, 0.068, 0.064],
  ];
  const at = (t) => {
    const i = Math.min(line.length - 2, Math.floor(t)),
      s = t - i;
    const p = [Math.max(0, i - 1), i, i + 1, Math.min(line.length - 1, i + 2)].map((k) => line[k]);
    return [0, 1, 2, 3].map((k) => {
      const [a, b, c, d] = p.map((q) => q[k]);
      return (
        0.5 *
        (2 * b +
          (c - a) * s +
          (2 * a - 5 * b + 4 * c - d) * s * s +
          (3 * b - a - 3 * c + d) * s ** 3)
      );
    });
  };
  const rings = 58;
  const names = ['head', 'trunk1', 'trunk2', 'trunk3', 'trunk4', 'trunk5', 'trunk5'];
  const ringed = Array.from({ length: rings + 1 }, (_, i) => {
    const t = (i / rings) * (line.length - 1.0001);
    const [f, u, w, d] = at(t);
    const swell = 1 + (i % 2 ? 0.022 : -0.032) * (i > 3 ? 1 : 0);
    return [0, f, u, w * swell, d * swell, d * (i % 2 ? 1.03 : 0.93), names[Math.round(t)]];
  });
  const folds = (x, f0, u0, f1, u1, n, wide, deep) =>
    Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1);
      const f = f0 + (f1 - f0) * t,
        u = u0 + (u1 - u0) * t;
      return crease(
        0.014,
        [x, f + wide, u + 0.03, deep],
        [x + 0.015, f, u - 0.02, deep * 1.3],
        [x, f - wide, u + 0.02, deep],
      );
    });
  return {
    size: 3.2,
    cell: 0.022,
    fine: { x: 0.4, f: [1.75, 2.5], u: [1.75, 2.75], cell: 0.0115 },
    focus: [[0, 2.15, 2.1, 0.75, 2.4]],
    triangles: 44000,
    bones,
    tubes: [
      {
        k: 0.11,
        pts: [
          [0, 1.3, 2.28, 0.34, 0.42, 0.45, 'chest'],
          [0, 0.95, 2.2, 0.52, 0.78, 0.72, 'chest'],
          [0, 0.45, 2.12, 0.67, 0.72, 0.86, 'chest'],
          [0, -0.1, 2.08, 0.76, 0.74, 0.95, 'body'],
          [0, -0.65, 2.1, 0.72, 0.82, 0.88, 'hips'],
          [0, -1.12, 2.08, 0.57, 0.74, 0.66, 'hips'],
          [0, -1.48, 2.05, 0.36, 0.46, 0.48, 'hips'],
          [0, -1.61, 2.02, 0.19, 0.28, 0.32, 'hips'],
        ],
      },
      // The spine shows, and the hip bones either side of it.
      cord('hips', 0.06, [0, -0.2, 2.8, 0.05], [0, -0.75, 2.88, 0.06], [0, -1.25, 2.72, 0.06]),
      lump('hips', 0.34, -0.72, 2.66, 0.14, 0.1, 0.2, 0.09),
      {
        k: 0.09,
        pts: [
          [0, 1.05, 2.32, 0.4, 0.55, 0.55, 'chest'],
          [0, 1.38, 2.47, 0.38, 0.46, 0.5, 'neck1'],
          [0, 1.65, 2.57, 0.38, 0.42, 0.45, 'head'],
        ],
      },
      // The high skull, two low domes, hollow temples and a broad, flat brow.
      {
        k: 0.06,
        ref: 'fwd',
        pts: [
          [0, 1.72, 3.02, 0.25, 0.21, 0.26, 'head'],
          [0, 1.83, 2.78, 0.33, 0.28, 0.34, 'head'],
          [0, 1.95, 2.48, 0.325, 0.25, 0.36, 'head'],
          [0, 2.06, 2.24, 0.27, 0.2, 0.26, 'head'],
        ],
      },
      lump('head', 0.14, 1.8, 3.06, 0.14, 0.12, 0.14, 0.05),
      // Cheekbones, the arch above the eye, tusk sockets.
      lump('head', 0.25, 1.86, 2.32, 0.115, 0.2, 0.26, 0.05),
      cord('head', 0.035, [0.2, 2.12, 2.58, 0.06], [0.3, 2.0, 2.565, 0.055]),
      cord('head', 0.04, [0.14, 2.06, 2.42, 0.1], [0.165, 2.14, 2.08, 0.105]),
      {
        k: 0.035,
        pts: [
          [0, 1.72, 2.12, 0.19, 0.13, 0.15, 'jaw'],
          [0, 1.98, 1.93, 0.125, 0.09, 0.1, 'jaw'],
          [0, 2.16, 1.82, 0.055, 0.05, 0.055, 'jaw'],
          [0, 2.21, 1.79, 0.025, 0.025, 0.025, 'jaw'],
        ],
      },
      { k: 0.018, ref: 'fwd', steps: 2, pts: ringed },
      // Two fingers at the end of the trunk.
      cord('trunk5', 0.012, [0, 2.5, 0.31, 0.026], [0, 2.53, 0.265, 0.016]),
      cord('trunk5', 0.012, [0, 2.42, 0.3, 0.026], [0, 2.44, 0.26, 0.016]),
      lump('chest', 0.38, 0.85, 2.2, 0.19, 0.48, 0.58, 0.1),
      cord('chest', 0.07, [0.3, 0.7, 2.75, 0.12], [0.45, 0.98, 2.1, 0.17]),
      lump('hips', 0.32, -1.1, 2.02, 0.26, 0.45, 0.58, 0.1),
      {
        k: 0.07,
        ref: 'fwd',
        mirror: true,
        pts: [
          [0.41, 0.87, 2.0, 0.25, 0.37, 0.38, 'foreA*'],
          [0.44, 0.79, 1.5, 0.215, 0.265, 0.29, 'foreA*'],
          [0.435, 0.78, 1.18, 0.18, 0.21, 0.225, 'foreB*'],
          [0.43, 0.82, 0.8, 0.152, 0.17, 0.172, 'foreB*'],
          [0.43, 0.835, 0.62, 0.158, 0.178, 0.17, 'foreC*'],
          [0.43, 0.835, 0.42, 0.15, 0.165, 0.165, 'foreC*'],
          [0.43, 0.845, 0.22, 0.175, 0.19, 0.18, 'foreD*'],
          [0.43, 0.855, 0.08, 0.205, 0.22, 0.2, 'foreD*'],
          [0.43, 0.855, 0.02, 0.2, 0.215, 0.195, 'foreD*'],
        ],
      },
      {
        k: 0.07,
        ref: 'fwd',
        mirror: true,
        pts: [
          [0.36, -1.0, 1.95, 0.28, 0.42, 0.45, 'hindA*'],
          [0.42, -0.93, 1.45, 0.23, 0.32, 0.33, 'hindA*'],
          [0.425, -0.98, 1.1, 0.175, 0.225, 0.22, 'hindB*'],
          [0.42, -1.08, 0.74, 0.142, 0.16, 0.165, 'hindB*'],
          [0.42, -1.1, 0.55, 0.14, 0.155, 0.165, 'hindC*'],
          [0.42, -1.075, 0.36, 0.14, 0.152, 0.155, 'hindC*'],
          [0.42, -1.055, 0.2, 0.16, 0.175, 0.168, 'hindD*'],
          [0.42, -1.05, 0.08, 0.182, 0.205, 0.185, 'hindD*'],
          [0.42, -1.05, 0.02, 0.178, 0.2, 0.18, 'hindD*'],
        ],
      },
      {
        k: 0.04,
        ref: 'fwd',
        pts: [
          [0, -1.58, 2.42, 0.08, 0.08, 0.08, 'hips'],
          [0, -1.7, 2.2, 0.055, 0.055, 0.055, 'tail1'],
          [0, -1.78, 1.85, 0.036, 0.036, 0.036, 'tail2'],
          [0, -1.8, 1.4, 0.025, 0.025, 0.025, 'tail3'],
        ],
      },
    ],
    cuts: [
      {
        k: 0.012,
        tag: PART.gum,
        pts: [
          [0, 2.03, 2.0, 0.12, 0.022, 0.022, ''],
          [0, 2.2, 1.9, 0.08, 0.02, 0.02, ''],
        ],
      },
      // Hollow temples; folds round the eye, at the elbows, knees and shoulders, on the flank.
      crease(0.05, [0.33, 1.9, 2.72, 0.045], [0.35, 1.87, 2.6, 0.04]),
      crease(0.008, [0.31, 2.08, 2.415, 0.007], [0.335, 1.99, 2.4, 0.008]),
      crease(0.008, [0.3, 2.1, 2.375, 0.006], [0.33, 1.98, 2.35, 0.007]),
      ...folds(0.635, 0.9, 1.62, 0.8, 1.2, 5, 0.15, 0.011),
      ...folds(0.59, 0.9, 0.82, 0.86, 0.36, 6, 0.09, 0.009),
      ...folds(0.6, -0.96, 1.3, -1.02, 0.9, 5, 0.12, 0.011),
      ...folds(0.565, -1.04, 0.72, -1.02, 0.34, 6, 0.08, 0.009),
      crease(0.05, [0.62, 0.45, 2.55, 0.018], [0.7, 0.42, 1.75, 0.025], [0.62, 0.45, 1.35, 0.02]),
      crease(0.05, [0.7, -0.5, 2.45, 0.015], [0.74, -0.55, 1.7, 0.025], [0.62, -0.6, 1.32, 0.02]),
      crease(0.03, [0.73, -0.3, 2.3, 0.01], [0.79, -0.3, 1.65, 0.014]),
      crease(0.03, [0.7, 0.15, 2.4, 0.01], [0.77, 0.12, 1.65, 0.013]),
      // Nostrils.
      crease(0.004, [0.022, 2.48, 0.3, 0.018], [0.022, 2.462, 0.36, 0.014]),
    ],
    eyes: [
      {
        at: [0.31, 2.04, 2.46],
        r: 0.036,
        look: [1, 0.45, -0.1],
        sunk: 0.62,
        slant: -0.18,
        open: 0.5,
        brow: 0.12,
        bone: 'head',
      },
    ],
    hard: [
      {
        bone: 'head',
        part: PART.ivory,
        sides: 16,
        steps: 6,
        pts: [
          [0.17, 2.14, 2.05, 0.064, 0.064],
          [0.2, 2.3, 1.74, 0.06, 0.06],
          [0.25, 2.56, 1.49, 0.05, 0.05],
          [0.26, 2.84, 1.42, 0.034, 0.034],
          [0.22, 3.06, 1.49, 0.006, 0.006],
        ],
      },
      ...[
        ['foreD*', 0.43, 0.855, 0.2, 0.215],
        ['hindD*', 0.42, -1.05, 0.178, 0.2],
      ].flatMap(([bone, x, f, w, l]) =>
        [-1.0, -0.5, 0, 0.5, 1.0].map((a) => ({
          bone,
          part: PART.hoof,
          sides: 10,
          steps: 3,
          ref: [sin(a), cos(a), 0],
          pts: [
            [x + sin(a) * w * 0.94, f + cos(a) * l * 0.94, 0.115, 0.024, 0.01],
            [x + sin(a) * w * 0.985, f + cos(a) * l * 0.985, 0.075, 0.038, 0.016],
            [x + sin(a) * w * 1.0, f + cos(a) * l * 1.0, 0.012, 0.04, 0.016],
          ],
        })),
      ),
    ],
    // The great ears: broad above, folded over along the top, hanging to a point.
    flaps: [{ bone: 'ear*' }],
    fur: () => 0,
    comb({ f, u }) {
      // Which way the long folds run: round the legs and trunk, down the flanks.
      if (f > 2.0 && u < 2.3) return [0, 0, 1];
      if (u < 1.3) return [0, 0.1, 1];
      if (f > 1.5) return [0, 0.4, -1];
      return [0, 0.35, -1];
    },
    locks() {
      const rng = dice(3);
      const wiry = (root, way, length, bone) => ({
        root,
        way,
        length,
        width: 0.004,
        bone,
        droop: 0.5,
        segments: 3,
        fine: true,
        tint: 0.12,
        face: [1, 0.2, 0],
      });
      return [
        ...Array.from({ length: 44 }, () => ({
          root: [(rng() - 0.5) * 0.04, -1.8 + (rng() - 0.5) * 0.04, 1.42 + rng() * 0.16],
          way: [(rng() - 0.5) * 0.25, (rng() - 0.5) * 0.4, -1],
          length: 0.3 + rng() * 0.16,
          width: 0.024,
          bone: 'tail3',
          droop: 0.3,
          segments: 3,
          face: [rng() < 0.5 ? 1 : -1, 0.5, 0],
          tint: 0.25 + rng() * 0.25,
        })),
        // Lashes, long enough to see.
        ...[1, -1].flatMap((s) =>
          Array.from({ length: 9 }, (_, i) =>
            wiry([s * 0.325, 2.075 - i * 0.008, 2.475], [s, 0.2 - i * 0.05, -0.45], 0.06, 'head'),
          ),
        ),
      ];
    },
  };
}
