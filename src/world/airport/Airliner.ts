import * as THREE from 'three';
import type { Place } from '../fair/Kit.js';
import {
  BLACK,
  DARK,
  STEEL,
  WHITE,
  extrude,
  print,
  printed,
  rail,
  sheet,
  soft,
  wheel,
  write,
  type Kits,
} from './Parts.js';

/**
 * A Solair jet at its stand: its nose toward +x, the middle of its body's tube at its place.
 * Everything on the skin (windows, doors, lettering) is a patch bent to the body's own shape.
 */
const R = 1.95;
/** The body's half height along its length; the tail end sweeps up. */
const OUTLINE: readonly (readonly [x: number, r: number, lift: number])[] = [
  [-18.6, 0.1, 1.15],
  [-18.2, 0.3, 1.1],
  [-16.5, 0.72, 0.9],
  [-13.5, 1.24, 0.6],
  [-10.5, 1.68, 0.26],
  [-8, 1.9, 0.05],
  [-6.5, R, 0],
  [11.2, R, 0],
  [12.6, 1.9, -0.02],
  [14, 1.72, -0.08],
  [15.2, 1.45, -0.16],
  [16.1, 1.15, -0.24],
  [16.75, 0.8, -0.31],
  [17.15, 0.48, -0.35],
  [17.32, 0.24, -0.37],
  [17.37, 0.02, -0.37],
];
function girth(x: number) {
  let i = 1;
  while (i < OUTLINE.length - 1 && OUTLINE[i]![0] < x) i++;
  const [a, b] = [OUTLINE[i - 1]!, OUTLINE[i]!];
  const before = OUTLINE[Math.max(0, i - 2)]!,
    after = OUTLINE[Math.min(OUTLINE.length - 1, i + 1)]!;
  const t = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0]))),
    long = b[0] - a[0];
  // A smooth curve through the stations, whatever their spacing.
  const through = (k: 1 | 2) => {
    const slope = (p: readonly number[], q: readonly number[]) =>
      q[0] === p[0] ? 0 : (q[k]! - p[k]!) / (q[0]! - p[0]!);
    const m0 = slope(before, b) * long,
      m1 = slope(a, after) * long;
    const t2 = t * t,
      t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * a[k] +
      (t3 - 2 * t2 + t) * m0 +
      (3 * t2 - 2 * t3) * b[k] +
      (t3 - t2) * m1
    );
  };
  return { r: Math.min(R, Math.max(0.01, through(1))), lift: through(2) };
}
/** A patch of the skin from x0 to x1 and round from a0 to a1 (0 on top, + toward +z). */
function skin(x0: number, x1: number, a0: number, a1: number, nx: number, na: number, off: number) {
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (let i = 0; i <= nx; i++)
    for (let k = 0; k <= na; k++) {
      const x = x0 + ((x1 - x0) * i) / nx,
        a = a1 + ((a0 - a1) * k) / na;
      const { r, lift } = girth(x);
      position.push(x, lift + Math.cos(a) * (r + off), Math.sin(a) * (r + off));
      // Read from outside: left to right, and upright, on either flank.
      const right = a0 + a1 >= 0;
      uv.push(right ? i / nx : 1 - i / nx, right ? k / na : 1 - k / na);
    }
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < na; k++) {
      const p = i * (na + 1) + k;
      index.push(p, p + na + 1, p + 1, p + 1, p + na + 1, p + na + 2);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
/** A length of the body between two edges that may slant, as a stripe of paint does. */
function shell(
  from: (a: number) => number,
  to: (a: number) => number,
  a0: number,
  a1: number,
  nx: number,
  na: number,
) {
  const geometry = skin(0, 1, a0, a1, nx, na, 0);
  const position = geometry.attributes.position!,
    normal = geometry.attributes.normal!;
  const lean = new THREE.Vector3();
  for (let i = 0; i <= nx; i++)
    for (let k = 0; k <= na; k++) {
      const a = a1 + ((a0 - a1) * k) / na;
      const x = from(a) + ((to(a) - from(a)) * i) / nx;
      const { r, lift } = girth(x),
        slope = (girth(x + 0.05).r - girth(x - 0.05).r) / 0.1;
      const n = i * (na + 1) + k;
      position.setXYZ(n, x, lift + Math.cos(a) * r, Math.sin(a) * r);
      lean.set(-slope, Math.cos(a), Math.sin(a)).normalize();
      normal.setXYZ(n, lean.x, lean.y, lean.z);
    }
  return geometry;
}
/** A lifting surface: ribs from root to tip, each an aerofoil. */
function wing(
  ribs: readonly (readonly [
    span: number,
    lead: number,
    chord: number,
    up: number,
    thick: number,
  ])[],
  upright = false,
) {
  const foil: [number, number][] = [
    [1, 0],
    [0.72, 0.42],
    [0.4, 0.92],
    [0.2, 1],
    [0.06, 0.68],
    [0, 0],
    [0.06, -0.4],
    [0.25, -0.55],
    [0.6, -0.32],
    [1, 0],
  ];
  const position: number[] = [],
    index: number[] = [];
  const n = foil.length;
  for (const [span, lead, chord, up, thick] of ribs)
    for (const [c, t] of foil) {
      const x = lead - c * chord,
        y = up + (upright ? 0.8 : 1) * t * thick;
      if (upright) position.push(x, span, y - up);
      else position.push(x, y, span);
    }
  for (let r = 0; r + 1 < ribs.length; r++)
    for (let k = 0; k + 1 < n; k++) {
      const a = r * n + k;
      if (upright) index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      else index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  const last = (ribs.length - 1) * n;
  for (let k = 1; k + 2 < n; k++)
    if (upright) index.push(last, last + k, last + k + 1);
    else index.push(last, last + k + 1, last + k);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
const WING = wing([
  [1.2, 3.4, 7.2, -1.15, 0.42],
  [5.4, 0.5, 4.6, -0.85, 0.3],
  [15.2, -5.3, 1.9, -0.05, 0.13],
  [15.9, -6, 1.5, 0.25, 0.09],
  [16.3, -6.9, 1, 1.4, 0.05],
]);
const TAILPLANE = wing([
  [0.4, -13.6, 3.2, 1.05, 0.17],
  [6, -16.6, 1.4, 1.45, 0.07],
]);
const FIN = wing(
  [
    [1.3, -10.6, 6, 0, 0.2],
    [2.3, -12.6, 4.6, 0, 0.19],
    [7.7, -16.2, 2.3, 0, 0.1],
  ],
  true,
);

export function airliner({ still, fine }: Kits, at: Place, livery: number) {
  const pale = 0xc3cacd;
  still.in(at, () => {
    // White above, gray belly, the livery sweeping up over the tail behind a gold line.
    const sweep = (a: number) => -7.5 - (Math.cos(a) * 1.85 + 0.4) * 2.2;
    const paint: [
      from: (a: number) => number,
      to: (a: number) => number,
      steps: number,
      color: number,
    ][] = [
      [() => -18.6, sweep, 22, livery],
      [sweep, (a) => sweep(a) + 0.6, 2, 0xe0a51f],
    ];
    for (const [from, to, steps, color] of paint)
      still.add(shell(from, to, -Math.PI, Math.PI, steps, 48), color, {}, 'gloss');
    const front = (a: number) => sweep(a) + 0.6;
    for (const [a0, a1, color] of [
      [-Math.PI * 0.66, Math.PI * 0.66, WHITE],
      [Math.PI * 0.66, Math.PI * 1.34, pale],
    ] as const)
      still.add(
        shell(front, () => 17.37, a0, a1, 52, a1 - a0 > 3 ? 32 : 16),
        color,
        {},
        'gloss',
      );
    // Belly fairing where the wings go through.
    still.add(
      new THREE.SphereGeometry(1, 28, 16),
      pale,
      { x: 0.2, y: -1.35, sx: 5.4, sy: 0.95, sz: 1.75 },
      'gloss',
    );
    for (const side of [1, -1]) {
      still.in({ sz: side }, () => {
        still.add(WING, 0xaab2b6, {}, 'metal');
        still.add(TAILPLANE, 0xaab2b6, {}, 'metal');
        // Slats, flaps and ailerons: their gaps, and the fairings of the flap tracks.
        for (const [z0, z1] of [
          [2.4, 5.2],
          [5.7, 10.4],
          [10.8, 14.4],
        ] as const) {
          const edge = (z: number, back: number) => {
            const t = z < 5.4 ? (z - 1.2) / 4.2 : (z - 5.4) / 9.8;
            const [lead, chord, up] =
              z < 5.4
                ? [3.4 - t * 2.9, 7.2 - t * 2.6, -1.15 + t * 0.3]
                : [0.5 - t * 5.8, 4.6 - t * 2.7, -0.85 + t * 0.8];
            return [
              lead - chord * back,
              up + (0.42 - z * 0.019) * (back < 0.5 ? 0.98 : 0.44),
              z,
            ] as const;
          };
          fine.bar(edge(z0, 0.72), edge(z1, 0.72), 0.012, DARK, 'matt', 4);
          fine.bar(edge(z0, 0.12), edge(z1, 0.12), 0.01, DARK, 'matt', 4);
          for (const z of [z0, z1]) fine.bar(edge(z, 0.72), edge(z, 0.99), 0.012, DARK, 'matt', 4);
        }
        for (const [x, y, z] of [
          [-3.4, -1.1, 4],
          [-4.6, -0.95, 7.6],
          [-6, -0.65, 11],
        ] as const)
          still.add(
            new THREE.SphereGeometry(1, 12, 8),
            pale,
            { x, y, z, sx: 1.35, sy: 0.17, sz: 0.13 },
            'gloss',
          );
        still.ball(0.09, side > 0 ? 0x2fd36a : 0xff3b30, -5.95, 0.2, 15.95, 'lamp');
        engine({ still, fine }, livery);
        undercarriage({ still, fine });
      });
      // Windows, each in its frame, but not where the doors are.
      const flank = (a: number) => a * side;
      for (let k = 0; k < 33; k++) {
        const x = 10.6 - k * 0.56;
        if (Math.abs(x - 0.4) < 0.7) continue;
        const span = [flank(1.24), flank(1.44)].sort((a, b) => a - b) as [number, number];
        still.add(skin(x - 0.13, x + 0.13, ...span, 1, 2, 0.012), 0x1a2730, {}, 'china');
        const wide = [flank(1.215), flank(1.465)].sort((a, b) => a - b) as [number, number];
        fine.add(skin(x - 0.17, x + 0.17, ...wide, 1, 2, 0.006), 0xb4bbbf, {}, 'metal');
      }
      const outline = (x0: number, x1: number, a0: number, a1: number) => {
        const w = 0.03,
          t = 0.016;
        for (const [p, q, r, s] of [
          [x0, x1, a0, a0 + t],
          [x0, x1, a1 - t, a1],
          [x0, x0 + w, a0, a1],
          [x1 - w, x1, a0, a1],
        ] as const) {
          const [lo, hi] = [flank(r), flank(s)].sort((m, n) => m - n) as [number, number];
          still.add(
            skin(p, q, lo, hi, q - p > 0.1 ? 4 : 1, s - r > 0.1 ? 8 : 1, 0.01),
            0x4b555b,
            {},
            'metal',
          );
        }
      };
      // Doors fore and aft, the exit over the wing and the holds underneath.
      outline(11.75, 12.65, 0.98, 2.0);
      outline(-8.9, -8.1, 0.98, 1.95);
      outline(0.1, 0.7, 1.12, 1.66);
      if (side < 0) for (const x of [5, -5.4]) outline(x, x + 1.3, 1.85, 2.4);
      for (const x of [12.2, -8.5]) {
        const [lo, hi] = [flank(1.27), flank(1.4)].sort((m, n) => m - n) as [number, number];
        still.add(skin(x - 0.1, x + 0.1, lo, hi, 1, 2, 0.014), 0x1a2730, {}, 'china');
        const [low, high] = [flank(1.62), flank(1.66)].sort((m, n) => m - n) as [number, number];
        fine.add(skin(x - 0.2, x + 0.1, low, high, 1, 1, 0.02), STEEL, {}, 'metal');
      }
      // The name along the flank, over the windows, and the registration by the tail.
      const [lo, hi] = [flank(0.62), flank(1.12)].sort((a, b) => a - b) as [number, number];
      still.add(
        printed(skin(4.6, 10.6, lo, hi, 18, 6, 0.012), `solair ${livery}`, 512, 88, (g, w, h) => {
          write(g, 'SOLAIR', w / 2, h * 0.55, h * 1.05, `#${livery.toString(16).padStart(6, '0')}`);
        }),
        0xffffff,
        {},
        'label',
      );
      // The flight deck: two panes a side and one round the corner.
      for (const [x0, x1, a0, a1] of [
        [15.0, 15.62, 0.06, 0.46],
        [14.72, 15.5, 0.52, 0.95],
        [14.1, 14.62, 0.72, 1.08],
      ] as const) {
        const [low, high] = [flank(a0), flank(a1)].sort((a, b) => a - b) as [number, number];
        still.add(skin(x0, x1, low, high, 4, 5, 0.014), 0x10181d, {}, 'china');
        const m = 0.04;
        const [l2, h2] = [flank(a0 - m * 0.8), flank(a1 + m * 0.8)].sort((a, b) => a - b) as [
          number,
          number,
        ];
        still.add(skin(x0 - m, x1 + m, l2, h2, 4, 5, 0.006), 0x59636a, {}, 'metal');
      }
    }
    still.add(FIN, livery, {}, 'gloss');
    for (const s of [-1, 1]) {
      print(
        still,
        `fin ${livery}`,
        [128, 128],
        1.7,
        1.7,
        (g, w) => {
          g.fillStyle = `#${livery.toString(16).padStart(6, '0')}`;
          g.fillRect(0, 0, w, w);
          // A rising sun with a wing across it.
          g.fillStyle = '#e0a51f';
          g.beginPath();
          g.arc(w / 2, w * 0.52, w * 0.36, 0, 7);
          g.fill();
          g.fillStyle = `#${livery.toString(16).padStart(6, '0')}`;
          for (const k of [0, 1, 2]) {
            g.beginPath();
            g.moveTo(w * 0.05, w * (0.62 + k * 0.13));
            g.quadraticCurveTo(w * 0.5, w * (0.42 + k * 0.13), w * 0.98, w * (0.4 + k * 0.13));
            g.lineTo(w * 0.98, w * (0.46 + k * 0.13));
            g.quadraticCurveTo(w * 0.5, w * (0.49 + k * 0.13), w * 0.05, w * (0.66 + k * 0.13));
            g.fill();
          }
        },
        { x: -16.4, y: 4.7, z: s * 0.165, ry: s > 0 ? 0 : Math.PI, rx: 0 },
      );
    }
    // Aerials, the beacon and the tail's exhaust.
    for (const x of [5.5, -1])
      extrude(
        still,
        [
          [0.02, 0],
          [0.02, 0.32],
          [-0.02, 0.32],
          [-0.02, 0],
        ],
        0.3,
        WHITE,
        { x, y: R - 0.02 },
        'gloss',
      );
    still.ball(0.09, 0xff3b30, 2, R + 0.03, 0, 'lamp');
    still.cyl(0.13, 0.13, 0.12, BLACK, -18.6, 1.15, 0, 14, 'metal', { rz: Math.PI / 2 });
    nosewheel({ still, fine });
  });
}
/** Under a wing at z 6.1: the cowl, a fan of real blades, the core and its cone, the pylon. */
function engine({ still, fine }: Kits, livery: number) {
  still.in({ x: 0.6, y: -2.3, z: 6.1 }, () => {
    const lathe = (
      profile: [number, number][],
      color: number | ((x: number, y: number, z: number) => number),
      finish: 'gloss' | 'metal' | 'matt',
    ) =>
      still.lathe(
        profile.map(([along, r]) => [r, -along] as const),
        color,
        { rz: Math.PI / 2 },
        finish,
        32,
      );
    lathe(
      [
        [2.02, 0.93],
        [2.06, 1.0],
        [1.9, 1.08],
        [1.2, 1.14],
        [0, 1.1],
        [-1.1, 0.9],
        [-1.12, 0.84],
      ],
      WHITE,
      'gloss',
    );
    lathe(
      [
        [2.075, 0.97],
        [2.065, 1.005],
        [1.86, 1.088],
      ],
      0xc9ced1,
      'metal',
    );
    lathe(
      [
        [-1.12, 0.84],
        [0, 0.95],
        [1.3, 0.93],
        [2.02, 0.93],
      ],
      0x596166,
      'metal',
    );
    lathe(
      [
        [-0.7, 0.62],
        [-1.9, 0.44],
        [-1.92, 0.4],
      ],
      0x6d655c,
      'metal',
    );
    lathe(
      [
        [-1.6, 0.26],
        [-2.5, 0.02],
      ],
      0x4f4740,
      'metal',
    );
    still.ring(1.085, 0.03, livery, { x: 0.4, rz: Math.PI / 2 }, 'gloss', Math.PI * 2, 36);
    still.cyl(0.94, 0.94, 0.02, BLACK, 1.02, 0, 0, 32, 'matt', { rz: Math.PI / 2 });
    for (let k = 0; k < 22; k++)
      still.in({ x: 1.2, rx: (k / 22) * Math.PI * 2 }, () =>
        still.quads(
          [
            [
              [0.1, 0.24, -0.05],
              [-0.08, 0.24, 0.07],
            ],
            [
              [0.13, 0.6, -0.08],
              [-0.06, 0.6, 0.1],
            ],
            [
              [0.05, 0.92, -0.14],
              [-0.02, 0.92, 0.13],
            ],
          ],
          0x777f84,
          'metal',
        ),
      );
    lathe(
      [
        [1.75, 0.01],
        [1.62, 0.12],
        [1.15, 0.26],
      ],
      0x2a2e31,
      'gloss',
    );
    fine.tube(
      Array.from({ length: 10 }, (_, k) => {
        const t = k / 9,
          a = t * 5;
        return [
          1.7 - t * 0.5,
          Math.cos(a) * (0.05 + t * 0.2),
          Math.sin(a) * (0.05 + t * 0.2),
        ] as const;
      }),
      0.012,
      0xf2f2ee,
      'gloss',
      30,
    );
    for (const a of [0.9, -0.9])
      fine.box(1.5, 0.012, 0.012, DARK, 0.3, Math.cos(a) * 1.125, Math.sin(a) * 1.125, {}, 'matt');
    extrude(
      still,
      [
        [0.09, 0.95],
        [0.13, 1.55],
        [-0.13, 1.55],
        [-0.09, 0.95],
      ],
      3.2,
      WHITE,
      { x: -0.9 },
      'gloss',
    );
  });
}
/** The main legs: strut, drag brace, a pair of wheels, and the door that closes over them. */
function undercarriage({ still, fine }: Kits) {
  still.in({ x: -2.4, y: -4.1, z: 2.7 }, () => {
    still.bar([0, 0.62, 0], [0, 2.95, -0.1], 0.1, STEEL, 'metal', 12);
    still.bar([0, 0.62, 0], [0, 1.4, -0.03], 0.075, 0xd9dee0, 'metal', 12);
    still.bar([0, 1.6, 0], [0.9, 2.9, -0.2], 0.05, STEEL, 'metal', 8);
    still.bar([0, 1.7, 0], [0, 2.9, -1], 0.05, STEEL, 'metal', 8);
    still.bar([-0.5, 0.62, 0], [0.5, 0.62, 0], 0.08, STEEL, 'metal', 10);
    for (const s of [-1, 1]) {
      fine.bar([0.1, 0.75, 0], [0.32, 1.05, 0], 0.025, STEEL, 'metal');
      fine.bar([0.32, 1.05, 0], [0.1, 1.4, 0], 0.025, STEEL, 'metal');
      // Wheels roll along x: they turn about z.
      still.in({ ry: Math.PI / 2 }, () => wheel(still, 0.62, 0.42, { x: s * 0.36 }, 0xb4bbbf));
    }
    still.box(1.5, 1.1, 0.04, WHITE, 0, 2.2, 0.3, {}, 'gloss');
    fine.tube(
      [
        [0.08, 2.8, 0],
        [0.13, 1.8, 0.05],
        [0.1, 0.9, 0.06],
      ],
      0.014,
      BLACK,
      'matt',
      14,
    );
  });
}
function nosewheel({ still, fine }: Kits) {
  still.in({ x: 12.4, y: -4.1 }, () => {
    still.bar([0, 0.45, 0], [0.1, 2.5, 0], 0.075, STEEL, 'metal', 12);
    still.bar([0.05, 1.3, 0], [-0.9, 2.3, 0], 0.04, STEEL, 'metal', 8);
    still.in({ ry: Math.PI / 2 }, () => {
      for (const s of [-1, 1]) wheel(still, 0.45, 0.24, { x: s * 0.2 }, 0xb4bbbf);
    });
    for (const s of [-1, 1]) {
      still.box(1.3, 0.55, 0.03, WHITE, 0.1, 2.1, s * 0.4, {}, 'gloss');
      fine.cyl(0.09, 0.09, 0.05, 0xfff4da, 0.12, 1.5, s * 0.13, 12, 'china', { rz: Math.PI / 2 });
    }
    // Chocks and the tow bar left on.
    for (const x of [-0.55, 0.55])
      extrude(
        fine,
        [
          [0.4, 0],
          [-0.4, 0],
          [-0.4, 0.14],
          [0.4, 0.14],
        ],
        0.16,
        0xe0a51f,
        { x },
        'gloss',
      );
  });
}
/** A passenger bridge along x from the terminal's wall (its place, at floor height) `long` out to the door. */
export function jetBridge(
  { still, fine }: Kits,
  at: Place,
  long: number,
  ground: number,
  reach: number,
) {
  still.in(at, () => {
    const h = 2.5,
      w = 2.4;
    // Two tunnels, one inside the other, with ribbed and glazed sides.
    for (const [x0, x1, grow] of [
      [0, -long * 0.52, 0.12],
      [-long * 0.5, -long + 1.3, 0],
    ] as const) {
      const mid = (x0 + x1) / 2,
        l = Math.abs(x1 - x0);
      for (const s of [-1, 1]) {
        const z = s * (w / 2 + grow - 0.04);
        sheet(
          still,
          l,
          0.95,
          WHITE,
          { x: mid, y: 0, z, ry: s > 0 ? 0 : Math.PI },
          { pitch: 0.24, deep: 0.03, dirt: 0.88 },
        );
        still.box(l, 0.9, 0.04, 0x26343e, mid, 1.42, z, {}, 'china');
        for (let x = 0; x <= l; x += 1.25)
          still.box(
            0.07,
            0.95,
            0.08,
            WHITE,
            Math.max(x0, x1) - Math.min(x, l - 0.04),
            1.42,
            z,
            {},
            'gloss',
          );
        still.box(l, 0.62, 0.08, WHITE, mid, 2.2, z, {}, 'gloss');
        still.box(l, 0.12, 0.12, 0x1f3f66, mid, 1.93, z + s * 0.01, {}, 'gloss');
      }
      still.box(l, 0.12, w + grow * 2, WHITE, mid, h + grow, 0, {}, 'gloss');
      still.box(l, 0.16, w + grow * 2, DARK, mid, -0.04, 0, {}, 'metal');
      still.box(
        0.14,
        h + grow,
        w + grow * 2 + 0.06,
        0xb7bec2,
        Math.min(x0, x1) + 0.07,
        h / 2,
        0,
        {},
        'metal',
      );
    }
    // Cables looped underneath.
    for (let k = 0; k < 6; k++)
      fine.tube(
        [0, 0.35, 0.7, 1].map(
          (t) =>
            [
              -long * 0.5 - (k + t) * ((long * 0.42) / 6),
              -0.16 - Math.sin(t * Math.PI) * 0.5,
              1.05,
            ] as const,
        ),
        0.022,
        BLACK,
        'matt',
        12,
      );
    // The cab, turned to the aircraft, its folding hood against the skin.
    still.in({ x: -long, z: reach - 1.8 }, () => {
      still.box(2.7, 0.16, 2.6, DARK, 0, -0.04, 0, {}, 'metal');
      still.box(2.7, 0.14, 2.6, WHITE, 0, h + 0.06, 0, {}, 'gloss');
      still.box(0.1, h, 2.6, WHITE, -1.3, h / 2, 0, {}, 'gloss');
      still.box(0.12, 1, 1.6, 0x26343e, -1.32, 1.55, 0, {}, 'china');
      still.box(2.7, h, 0.1, WHITE, 0, h / 2, -1.25, {}, 'gloss');
      for (let k = 0; k < 5; k++) {
        const z = 1.3 + k * 0.1,
          s = k % 2 ? 0.94 : 1;
        for (const [bw, bh, x, y] of [
          [0.08, h * s, -1.28 * s, h / 2],
          [0.08, h * s, 1.28 * s, h / 2],
          [2.6 * s, 0.08, 0, h * s + 0.03],
        ] as const)
          still.box(bw, bh, 0.1, 0x2a2e31, x, y, z, {}, 'cloth');
      }
      still.cyl(0.07, 0.07, 0.14, 0xf08a1c, -1, h + 0.2, -0.9, 12, 'glow');
    });
    // The drive: a lifting frame, its bogie, and stairs down for the crew.
    const x = -long + 4,
      foot = -ground;
    for (const z of [-1.5, 1.5]) {
      still.box(0.34, ground + 1.9, 0.34, STEEL, x, foot / 2 + 0.75, z, {}, 'metal');
      still.box(0.2, 1.4, 0.2, 0xd9dee0, x, foot + 1.3, z, {}, 'metal');
    }
    still.box(0.3, 0.3, 3.3, STEEL, x, -0.28, 0, {}, 'metal');
    soft(still, 1.2, 0.4, 2.4, 0.05, 0xe0a51f, { x, y: foot + 0.62 });
    for (const z of [-0.9, 0.9]) wheel(still, 0.5, 0.42, { x, y: foot, z });
    still.cyl(0.55, 0.65, ground + 0.2, 0xb7bec2, -0.9, foot / 2 - 0.1, 0, 20, 'metal');
    const run = 3.4;
    for (const z of [-1.75, -2.55])
      still.box(
        Math.hypot(run, ground),
        0.18,
        0.04,
        STEEL,
        x + 0.9 + run / 2,
        foot / 2,
        z,
        { rz: Math.atan2(-ground, run) },
        'metal',
      );
    const steps = Math.round(ground / 0.22);
    for (let k = 0; k < steps; k++)
      still.box(
        0.26,
        0.03,
        0.8,
        STEEL,
        x + 0.9 + ((k + 0.5) * run) / steps,
        -((k + 0.5) * ground) / steps,
        -2.15,
        {},
        'metal',
      );
    still.box(1.5, 0.05, 1, STEEL, x + 0.2, 0, -2.0, {}, 'metal');
    rail(
      still,
      [
        [x - 0.5, 0, -2.55],
        [x + 0.9, 0, -2.55],
        [x + 0.9 + run, foot, -2.55],
      ],
      0xe0a51f,
      1,
    );
    print(
      still,
      'bridge',
      [512, 48],
      5.4,
      0.5,
      (g, pw, ph) => {
        g.fillStyle = '#e9ecec';
        g.fillRect(0, 0, pw, ph);
        write(g, 'WELCOME TO BAY CITY', pw / 2, ph * 0.54, ph * 0.8, '#1f3f66');
      },
      { x: -long * 0.26, y: 2.22, z: 1.37 },
    );
  });
}
