import * as THREE from 'three';
import type { Kit } from '../fair/Kit.js';
import {
  BLACK,
  DARK,
  NAVY,
  RED,
  STEEL,
  TIMBER,
  WHITE,
  YELLOW,
  column,
  crate,
  drum,
  extinguisher,
  extrude,
  fill,
  hazard,
  plate,
  print,
  rail,
  sheet,
  soft,
  wheel,
  write,
  type Kits,
} from './Parts.js';

/** Inside measures: half the depth (x) and width (z), the eaves, and how far the vault rises. */
export interface Hall {
  depth: number;
  width: number;
  eaves: number;
  rise: number;
}
const FRAME = 0x6d777d,
  LINING = 0xc3c9c8,
  CLADDING = 0x8fa0aa;
/** The band of windows high in the side walls. */
export const WINDOWS = { bottom: 8, top: 10.2 };

/** The building: steel frames, profiled sheets inside and out, the vault and its lamps. */
export function hangarShell(kits: Kits, { depth, width, eaves, rise }: Hall) {
  const { still, fine } = kits;
  const D = depth / 2,
    W = width / 2;
  for (const side of [-1, 1]) {
    // Side walls: sheets below and above the windows.
    for (const [bottom, top] of [
      [0, WINDOWS.bottom],
      [WINDOWS.top, eaves],
    ] as const) {
      const inward = side > 0 ? Math.PI : 0;
      sheet(
        still,
        depth,
        top - bottom,
        LINING,
        { y: bottom, z: side * (W - 0.24), ry: inward },
        {
          dirt: bottom ? 1 : 0.7,
          finish: 'matt',
        },
      );
      sheet(
        still,
        depth,
        top - bottom,
        CLADDING,
        { y: bottom, z: side * (W + 0.2), ry: inward + Math.PI },
        { dirt: bottom ? 1 : 0.7 },
      );
    }
    for (const y of [WINDOWS.bottom, WINDOWS.top])
      still.box(depth, 0.12, 0.6, FRAME, 0, y, side * W, {}, 'metal');
    for (let k = 0; k <= 26; k++)
      still.box(
        0.07,
        WINDOWS.top - WINDOWS.bottom,
        0.12,
        FRAME,
        -D + (k * depth) / 26,
        (WINDOWS.bottom + WINDOWS.top) / 2,
        side * W,
        {},
        'metal',
      );
    // Rails the sheets are fixed to.
    for (const y of [2.6, 5.2, 7.4, 11.2])
      still.box(depth - 0.4, 0.2, 0.1, FRAME, 0, y, side * (W - 0.32), {}, 'metal');
    // A downpipe at each end, and the gutter.
    still.box(depth + 1.6, 0.24, 0.3, FRAME, 0, eaves + 0.05, side * (W + 0.45), {}, 'metal');
    for (const x of [-D + 1.2, D - 1.2])
      still.cyl(0.08, 0.08, eaves, FRAME, x, eaves / 2, side * (W + 0.42), 8, 'metal');
  }
  sheet(
    still,
    width,
    eaves,
    LINING,
    { x: D - 0.24, ry: -Math.PI / 2 },
    { dirt: 0.7, finish: 'matt' },
  );
  sheet(still, width, eaves, CLADDING, { x: D + 0.2, ry: Math.PI / 2 }, { dirt: 0.7 });
  for (const y of [3.4, 6, 8.8, 11.2])
    still.box(0.1, 0.2, width - 0.6, FRAME, D - 0.32, y, 0, {}, 'metal');
  for (const z of [-23.5, -15, -5.7, 3.2, 13, 20])
    still.in({ x: D - 0.42, z, ry: Math.PI / 2 }, () => column(still, eaves, 0, 0, FRAME));

  // Seven frames: a column either side and a trussed arch between them.
  const arch = (t: number, drop: number): [number, number] => [
    eaves + rise * (1 - t * t) - 0.3 - drop,
    t * (W - 0.4),
  ];
  for (let k = 0; k <= 6; k++) {
    const x = -D + 1 + (k * (depth - 2)) / 6;
    for (const side of [-1, 1]) column(still, eaves, x, side * (W - 0.44), FRAME);
    const steps = 18;
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(i / steps) * 2 - 1, ((i + 1) / steps) * 2 - 1];
      const [m, inner] = [(a + b) / 2, 1.15];
      const upper = [arch(a, 0), arch(b, 0)] as const,
        lower = [arch(a, inner), arch(b, inner)] as const;
      still.bar([x, ...upper[0]], [x, ...upper[1]], 0.11, FRAME, 'metal', 4);
      still.bar([x, ...lower[0]], [x, ...lower[1]], 0.09, FRAME, 'metal', 4);
      still.bar([x, ...lower[0]], [x, ...arch(m, 0)], 0.045, FRAME, 'metal', 4);
      still.bar([x, ...arch(m, 0)], [x, ...lower[1]], 0.045, FRAME, 'metal', 4);
    }
  }
  // Purlins under the roof sheets, and the standing seams on top.
  for (let i = 1; i < 14; i++) {
    const t = (i / 14) * 2 - 1;
    const [y, z] = arch(t, -0.14);
    still.box(depth - 0.4, 0.16, 0.09, FRAME, 0, y, z, {}, 'metal');
  }
  // Lamps: deep reflectors on rods, a row between each pair of frames.
  for (let k = 0; k < 6; k += 1)
    for (const t of k % 2 ? [-0.62, 0, 0.62] : [-0.34, 0.34]) {
      const [y, z] = arch(t, 2.1);
      const x = -D + 1 + ((k + 0.5) * (depth - 2)) / 6;
      still.in({ x, y, z }, () => {
        still.bar([0, 0.3, 0], [0, 2.2, 0], 0.015, DARK, 'metal', 4);
        still.lathe(
          [
            [0.1, 0.34],
            [0.13, 0.2],
            [0.34, 0.02],
            [0.42, -0.14],
            [0.41, -0.14],
            [0.32, 0.02],
            [0.1, 0.19],
          ],
          0xb9c0c4,
          {},
          'metal',
          18,
        );
        still.cyl(0.3, 0.3, 0.02, 0xfff4dc, 0, 0, 0, 14, 'lamp');
      });
    }
  // Cable tray, conduits and a big fan at the back.
  still.box(depth - 2, 0.06, 0.4, STEEL, 0, 7.1, -W + 0.75, {}, 'metal');
  for (const z of [-10, 10])
    still.in({ x: D - 0.4, y: 9.4, z, ry: -Math.PI / 2 }, () => fan(still, fine));
  // The floor: lines round the bay, keep-clear hatching, the aircraft's stop mark.
  const line = (w: number, d: number, x: number, z: number, color = YELLOW) =>
    still.box(w, 0.012, d, color, x, 0.05, z, {}, 'matt');
  for (const side of [-1, 1]) line(depth - 7, 0.12, -1.4, side * (W - 5));
  line(0.12, width - 10, D - 5, 0);
  for (const z of [-9, 9]) {
    line(34, 0.15, -6, z, 0xe8e6de);
    line(0.15, 4, 9, z, RED);
  }
}
/** An extractor behind its guard, facing +z. */
function fan(still: Kit, fine: Kit) {
  still.ring(0.95, 0.1, DARK, { rx: Math.PI / 2 }, 'metal', Math.PI * 2, 28);
  still.cyl(0.92, 0.92, 0.04, BLACK, 0, 0, -0.08, 28, 'matt', { rx: Math.PI / 2 });
  for (let k = 0; k < 5; k++)
    still.in({ rz: (k / 5) * Math.PI * 2 }, () =>
      still.box(0.3, 0.72, 0.02, STEEL, 0, 0.48, 0, { ry: 0.5 }, 'metal'),
    );
  still.cyl(0.14, 0.14, 0.16, DARK, 0, 0, 0.02, 12, 'metal', { rx: Math.PI / 2 });
  for (const r of [0.3, 0.5, 0.7])
    fine.ring(r, 0.008, STEEL, { z: 0.14, rx: Math.PI / 2 }, 'metal', Math.PI * 2, 24);
  for (let k = 0; k < 4; k++)
    fine.in({ z: 0.14, rz: (k * Math.PI) / 4 }, () => fine.box(1.86, 0.014, 0.014, STEEL, 0, 0, 0));
}
/** One leaf of the great doors, `w` wide, its foot in the middle of its place, facing +z. */
export function doorLeaf({ still, fine }: Kits, w: number, h: number, at: Place3, number: string) {
  still.in(at, () => {
    for (const side of [1, -1])
      sheet(
        still,
        w - 0.2,
        h - 1.6,
        NAVY,
        { y: 0.5, z: side * 0.1, ry: side > 0 ? 0 : Math.PI },
        {
          pitch: 0.4,
          deep: 0.045,
          dirt: 0.75,
        },
      );
    for (const x of [-w / 2 + 0.09, w / 2 - 0.09])
      still.box(0.18, h, 0.32, DARK, x, h / 2, 0, {}, 'metal');
    for (const y of [0.3, h * 0.45, h - 1.1, h - 0.1])
      still.box(w, 0.2, 0.32, DARK, 0, y, 0, {}, 'metal');
    // Lights along the top.
    for (let k = 0; k < 4; k++) {
      const x = -w / 2 + ((k + 0.5) * w) / 4;
      still.box(w / 4 - 0.16, 0.76, 0.05, 0x3a4c58, x, h - 0.6, 0, {}, 'china');
      still.box(0.08, 0.9, 0.2, DARK, x + w / 8, h - 0.6, 0, {}, 'metal');
    }
    for (const side of [1, -1]) {
      hazard(still, w - 0.36, 0.3, { y: 0.62, z: side * 0.17, ry: side > 0 ? 0 : Math.PI });
      for (const x of [-w * 0.32, w * 0.32]) wheel(fine, 0.14, 0.08, { x, ry: Math.PI / 2 });
      fine.tube(
        [
          [w / 2 - 0.4, 1, side * 0.16],
          [w / 2 - 0.4, 1.02, side * 0.25],
          [w / 2 - 0.4, 1.38, side * 0.25],
          [w / 2 - 0.4, 1.4, side * 0.16],
        ],
        0.018,
        STEEL,
        'metal',
      );
      print(
        still,
        `leaf ${number}`,
        [128, 128],
        1.5,
        1.5,
        (g, s) => {
          fill(g, '#1f3f66', 0, 0, s, s);
          write(g, number, s / 2, s * 0.54, s * 0.9, '#e9ecec');
        },
        { y: h * 0.62, z: side * 0.16, ry: side > 0 ? 0 : Math.PI },
      );
    }
  });
}
type Place3 = { x: number; y?: number; z: number; ry?: number };

/** A fitter's bench, 5 m long, its back to -z, with its board of tools above it. */
export function bench({ still, fine }: Kits, at: Place3, turn: number) {
  still.in(at, () => {
    soft(still, 5, 0.09, 1.3, 0.02, TIMBER, { y: 0.96 }, 'wood');
    still.box(4.9, 0.1, 1.2, 0x4e6275, 0, 0.87, 0, {}, 'metal');
    for (const x of [-2.35, 0, 2.35])
      for (const z of [-0.52, 0.52]) still.box(0.09, 0.84, 0.09, 0x4e6275, x, 0.42, z, {}, 'metal');
    still.box(4.7, 0.04, 1.05, STEEL, 0, 0.22, 0, {}, 'metal');
    // Drawers at one end; boxes and a jack on the shelf.
    still.box(1.1, 0.6, 1.1, 0x4e6275, 1.65, 0.54, 0, {}, 'metal');
    for (let k = 0; k < 3; k++) {
      soft(
        fine,
        1.02,
        0.17,
        0.03,
        0.01,
        0x5a7086,
        { x: 1.65, y: 0.36 + k * 0.19, z: 0.56 },
        'metal',
      );
      fine.box(0.4, 0.022, 0.03, STEEL, 1.65, 0.4 + k * 0.19, 0.59, {}, 'metal');
    }
    for (const [x, w, h, c] of [
      [-1.9, 0.6, 0.34, 0x2f6fae],
      [-1.15, 0.5, 0.26, 0xb24a2a],
      [-0.5, 0.55, 0.3, 0x2f6fae],
    ] as const)
      extrude(
        fine,
        [
          [0.3, 0],
          [0.36, h * 0.55],
          [0.34, h * 0.58],
          [0.3, h],
          [-0.36, h],
          [-0.36, 0],
        ],
        w,
        c,
        { x, y: 0.24 },
        'gloss',
      );
    vice(fine, { x: 1.7, y: 1.005, z: 0.42 });
    lamp(fine, { x: -2.2, y: 1.005, z: -0.42, ry: 0.5 });
    clutter(fine, turn);
    board(still, fine, turn);
  });
}
function vice(kit: Kit, at: { x: number; y: number; z: number }) {
  const blue = 0x355a86;
  kit.in(at, () => {
    kit.cyl(0.11, 0.13, 0.04, blue, 0, 0.02, 0, 14, 'gloss');
    soft(kit, 0.15, 0.14, 0.2, 0.02, blue, { y: 0.11, z: -0.06 });
    soft(kit, 0.18, 0.1, 0.05, 0.012, blue, { y: 0.2, z: -0.02 });
    soft(kit, 0.18, 0.1, 0.05, 0.012, blue, { y: 0.2, z: 0.12 });
    soft(kit, 0.12, 0.1, 0.1, 0.02, blue, { y: 0.12, z: 0.14 });
    for (const z of [0.008, 0.092]) kit.box(0.17, 0.05, 0.012, STEEL, 0, 0.23, z, {}, 'metal');
    kit.bar([0, 0.12, 0.1], [0, 0.12, 0.29], 0.018, STEEL, 'metal', 10);
    kit.bar([-0.13, 0.17, 0.28], [0.13, 0.07, 0.28], 0.009, STEEL, 'metal', 8);
    for (const s of [-1, 1]) kit.bead(0.016, STEEL, s * 0.13, 0.12 - s * 0.05, 0.28, 'metal');
  });
}
function lamp(kit: Kit, at: Place3) {
  kit.in(at, () => {
    kit.cyl(0.09, 0.1, 0.03, DARK, 0, 0.015, 0, 14, 'metal');
    kit.bar([0, 0.03, 0], [-0.12, 0.42, 0], 0.01, DARK, 'metal');
    kit.bar([-0.12, 0.42, 0], [0.2, 0.68, 0.1], 0.01, DARK, 'metal');
    kit.in({ x: 0.22, y: 0.66, z: 0.12, rx: 0.5, rz: 0.3 }, () => {
      kit.lathe(
        [
          [0.02, 0.09],
          [0.045, 0.06],
          [0.09, -0.05],
          [0.085, -0.05],
          [0.04, 0.05],
        ],
        RED,
        {},
        'gloss',
        14,
      );
      kit.cyl(0.05, 0.05, 0.01, 0xfff0cc, 0, -0.02, 0, 10, 'lamp');
    });
  });
}
/** What is lying about on a bench, a little different on each. */
function clutter(kit: Kit, turn: number) {
  const top = 1.006;
  // An open toolbox.
  kit.in({ x: -0.75 + turn * 0.35, y: top, z: -0.1, ry: 0.15 }, () => {
    for (const z of [-0.12, 0.12]) kit.box(0.5, 0.16, 0.008, RED, 0, 0.08, z, {}, 'gloss');
    for (const x of [-0.25, 0.25]) kit.box(0.008, 0.16, 0.24, RED, x, 0.08, 0, {}, 'gloss');
    kit.box(0.5, 0.008, 0.24, DARK, 0, 0.01, 0, {}, 'metal');
    for (const s of [-1, 1]) {
      kit.box(0.48, 0.05, 0.11, RED, 0, 0.27, s * 0.2, { rx: s * -0.1 }, 'gloss');
      kit.box(0.46, 0.012, 0.09, DARK, 0, 0.29, s * 0.2, {}, 'metal');
      for (let k = 0; k < 5; k++)
        kit.bar(
          [-0.2 + k * 0.09, 0.305, s * 0.2 - 0.03],
          [-0.17 + k * 0.09, 0.305, s * 0.2 + 0.035],
          0.008,
          k % 2 ? STEEL : YELLOW,
          'gloss',
        );
    }
    kit.bar([-0.22, 0.4, 0], [0.22, 0.4, 0], 0.012, STEEL, 'metal');
    for (const x of [-0.22, 0.22]) kit.bar([x, 0.14, 0], [x, 0.4, 0], 0.007, STEEL, 'metal');
  });
  // A cylinder off an engine, being worked on, with its fins.
  kit.in({ x: 0.55 - turn * 0.3, y: top, z: 0.05 }, () => {
    kit.box(0.44, 0.012, 0.4, 0x7d3a30, 0, 0.006, 0, { ry: 0.1 }, 'cloth');
    kit.cyl(0.09, 0.1, 0.26, STEEL, 0, 0.14, 0, 16, 'metal');
    for (let k = 0; k < 9; k++)
      kit.cyl(0.135, 0.135, 0.007, 0xb4babd, 0, 0.05 + k * 0.024, 0, 18, 'metal');
    kit.cyl(0.12, 0.13, 0.05, 0xaab0b4, 0, 0.285, 0, 12, 'metal');
    for (const s of [-1, 1]) kit.cyl(0.03, 0.03, 0.05, DARK, s * 0.06, 0.33, 0, 8, 'metal');
  });
  // Oil cans, a mug, a tray of bolts and an open manual.
  for (const [x, c] of [
    [2.2, 0x2d6b45],
    [2.34, 0xc79a2c],
  ] as const) {
    kit.cyl(0.05, 0.05, 0.19, c, x, top + 0.095, -0.4, 14, 'gloss');
    kit.cyl(0.012, 0.03, 0.05, STEEL, x, top + 0.215, -0.4, 10, 'metal');
  }
  kit.in({ x: 1.05, y: top, z: 0.32, ry: turn }, () => {
    kit.box(0.34, 0.008, 0.22, STEEL, 0, 0.004, 0, {}, 'metal');
    for (const [x, z, w, d] of [
      [0, 0.11, 0.34, 0.006],
      [0, -0.11, 0.34, 0.006],
      [0.17, 0, 0.006, 0.22],
      [-0.17, 0, 0.006, 0.22],
    ] as const)
      kit.box(w, 0.03, d, STEEL, x, 0.015, z, {}, 'metal');
    for (let k = 0; k < 14; k++) {
      const x = -0.14 + ((k * 0.137) % 0.28),
        z = -0.08 + ((k * 0.071) % 0.16);
      kit.cyl(0.011, 0.011, 0.008, 0xb8b2a0, x, 0.013, z, 6, 'metal');
      if (k % 2) kit.bar([x, 0.016, z], [x + 0.03, 0.013, z + 0.02], 0.005, 0xb8b2a0, 'metal', 5);
    }
  });
  kit.in({ x: -1.55, y: top, z: 0.24, ry: -0.2 }, () => {
    for (const s of [-1, 1]) {
      kit.box(0.23, 0.014, 0.31, 0xf1eee4, s * 0.117, 0.012, 0, { rz: s * 0.05 });
      print(
        kit,
        `manual ${s}`,
        [128, 170],
        0.21,
        0.29,
        (g, w, h) => {
          fill(g, '#f4f1e8', 0, 0, w, h);
          if (s < 0) {
            g.strokeStyle = '#33506e';
            g.lineWidth = 2;
            for (let r = 12; r < 46; r += 8) {
              g.beginPath();
              g.arc(w / 2, 60, r, 0, 7);
              g.stroke();
            }
            for (let k = 0; k < 6; k++) {
              g.beginPath();
              g.moveTo(w / 2, 60);
              g.lineTo(w / 2 + Math.cos(k) * 54, 60 + Math.sin(k) * 50);
              g.stroke();
            }
          }
          for (let y = s < 0 ? 122 : 18; y < h - 10; y += 8)
            fill(g, '#8a8a86', 12, y, w - 24 - ((y * 7) % 34), 2.4);
        },
        { x: s * 0.117, y: 0.021, rx: -Math.PI / 2, ry: 0 },
      );
    }
  });
  kit.cyl(0.042, 0.038, 0.095, 0x3a5f8c, -2.3, top + 0.048, 0.35, 14, 'china');
  kit.cyl(0.036, 0.036, 0.004, 0x2a170c, -2.3, top + 0.086, 0.35, 12, 'wet');
  kit.ring(0.028, 0.006, 0x3a5f8c, { x: -2.35, y: top + 0.05, z: 0.35, rx: Math.PI / 2 }, 'china');
}
/** The board on the wall: every tool hung over its painted outline. */
function board(still: Kit, fine: Kit, turn: number) {
  const z = -0.98;
  still.box(4.7, 1.5, 0.05, 0xd8d2c0, 0, 2.15, z, {}, 'matt');
  for (const y of [1.4, 2.9]) still.box(4.8, 0.05, 0.08, 0x4e6275, 0, y, z, {}, 'metal');
  const f = z + 0.045;
  // Spanners from large to small.
  for (let k = 0; k < 9; k++) {
    const s = 0.42 - k * 0.032,
      x = -2.1 + k * 0.15;
    fine.box(0.026, s, 0.01, STEEL, x, 2.72 - s / 2, f, {}, 'metal');
    fine.ring(0.026, 0.009, STEEL, { x, y: 2.74, z: f, rx: Math.PI / 2 }, 'metal', Math.PI * 2, 10);
    for (const side of [-1, 1])
      fine.box(
        0.014,
        0.05,
        0.012,
        STEEL,
        x + side * 0.018,
        2.7 - s,
        f,
        { rz: side * 0.3 },
        'metal',
      );
  }
  // Hammers and mallets.
  for (const [i, head] of [STEEL, DARK, 0xc58b2e].entries()) {
    const x = -0.52 + i * 0.24;
    fine.cyl(0.014, 0.019, 0.36, TIMBER, x, 2.44, f + 0.02, 8, 'wood');
    fine.cyl(0.032, 0.032, 0.15, head, x, 2.64, f + 0.02, 12, 'metal', { rz: Math.PI / 2 });
  }
  // Screwdrivers in a rack.
  fine.box(0.86, 0.03, 0.07, 0x4e6275, 0.75, 2.52, f + 0.03, {}, 'metal');
  for (let k = 0; k < 8; k++) {
    const x = 0.38 + k * 0.105;
    fine.cyl(0.017, 0.013, 0.1, [RED, YELLOW, 0x2f6fae][k % 3]!, x, 2.6, f + 0.035, 8, 'gloss');
    fine.bar([x, 2.55, f + 0.035], [x, 2.36 - (k % 3) * 0.04, f + 0.035], 0.005, STEEL, 'metal', 5);
  }
  // Pliers.
  for (let k = 0; k < 4; k++) {
    const x = 1.45 + k * 0.17;
    for (const s of [-1, 1]) {
      fine.bar([x, 2.6, f], [x + s * 0.045, 2.42, f], 0.012, [RED, 0x2f6fae][k % 2]!, 'gloss');
      fine.bar([x + s * 0.004, 2.6, f], [x + s * 0.012, 2.7, f], 0.011, STEEL, 'metal');
    }
  }
  // Saws, a square, a coil of hose, belts: the lower row.
  fine.in({ x: -1.75, y: 1.82, z: f, rz: 0.08 }, () => {
    fine.tube(
      [
        [-0.26, -0.06, 0],
        [-0.26, 0.1, 0],
        [0.24, 0.1, 0],
        [0.24, -0.06, 0],
      ],
      0.009,
      STEEL,
      'metal',
      24,
    );
    fine.box(0.5, 0.014, 0.004, DARK, -0.01, -0.06, 0, {}, 'metal');
    soft(fine, 0.05, 0.13, 0.03, 0.01, RED, { x: 0.27, y: -0.01, rz: 0.3 });
  });
  for (const [x, r, c] of [
    [-0.95, 0.24, 0xc06a1e],
    [-0.38, 0.17, BLACK],
  ] as const)
    for (let k = 0; k < 4; k++)
      fine.ring(
        r - k * 0.012,
        0.012,
        c,
        { x, y: 1.8, z: f + 0.012 + k * 0.02, rx: Math.PI / 2 },
        'gloss',
        Math.PI * 2,
        24,
      );
  print(
    fine,
    `notice ${turn}`,
    [256, 180],
    0.62,
    0.44,
    [
      plate('#f3c02b', '#1c1c1c', 'EAR PROTECTION', 'WHEN ENGINES', 'ARE RUNNING'),
      plate('#f4f2ea', '#1f3f66', 'A CLEAN HANGAR', 'IS A SAFE', 'HANGAR'),
      plate('#c3241b', '#ffffff', 'COUNT YOUR', 'TOOLS BACK IN'),
    ][turn % 3]!,
    { x: 0.42, y: 1.8, z: z + 0.03 },
  );
  // Sockets on their rail.
  fine.box(1.1, 0.02, 0.03, DARK, 1.55, 1.95, f, {}, 'metal');
  for (let k = 0; k < 14; k++)
    fine.cyl(
      0.018 + k * 0.001,
      0.018 + k * 0.001,
      0.05,
      STEEL,
      1.05 + k * 0.077,
      1.99,
      f + 0.012,
      8,
      'metal',
    );
  fine.in({ x: 1.6, y: 1.68, z: f }, () => {
    fine.bar([-0.3, 0, 0], [0.26, 0, 0], 0.012, STEEL, 'metal');
    fine.cyl(0.035, 0.035, 0.04, STEEL, 0.28, 0, 0.01, 12, 'metal', { rx: Math.PI / 2 });
    soft(fine, 0.14, 0.035, 0.03, 0.01, BLACK, { x: -0.26 });
  });
}
/** A rolling chest of drawers, 1.6 m long, facing +z. */
export function toolChest({ still, fine }: Kits, at: Place3) {
  still.in(at, () => {
    soft(still, 1.56, 1, 0.92, 0.03, RED, { y: 0.66 });
    still.box(1.5, 0.05, 0.86, BLACK, 0, 0.14, 0, {}, 'metal');
    soft(still, 1.6, 0.05, 0.98, 0.02, BLACK, { y: 1.18 }, 'matt');
    for (const x of [-0.66, 0.66])
      for (const z of [-0.36, 0.36]) wheel(fine, 0.07, 0.05, { x, z, ry: Math.PI / 2 });
    let y = 0.26;
    for (const h of [0.24, 0.18, 0.14, 0.11, 0.09, 0.09])
      for (const x of h > 0.2 ? [0] : [-0.375, 0.375]) {
        const w = h > 0.2 ? 1.46 : 0.72;
        soft(fine, w, h - 0.015, 0.02, 0.006, 0xc23428, { x, y: y + h / 2, z: 0.465 });
        soft(fine, w - 0.06, 0.018, 0.022, 0.006, STEEL, { x, y: y + h - 0.025, z: 0.48 }, 'metal');
        if (x >= 0) y += h;
      }
    fine.tube(
      [
        [0.79, 0.8, -0.34],
        [0.88, 0.82, -0.32],
        [0.88, 0.82, 0.32],
        [0.79, 0.8, 0.34],
      ],
      0.016,
      STEEL,
      'metal',
      20,
    );
    print(fine, 'chest', [256, 64], 0.5, 0.125, plate('#17191b', '#e9ecec', 'TORQUEMASTER'), {
      y: 1.11,
      z: 0.462,
    });
    // Left on top: a torch, a rag, a socket wrench.
    fine.cyl(0.026, 0.02, 0.2, YELLOW, -0.5, 1.23, 0.1, 10, 'gloss', { rz: Math.PI / 2, ry: 0.4 });
    fine.box(0.24, 0.018, 0.17, 0x8d3b30, 0.1, 1.215, 0.05, { ry: 0.5 }, 'cloth');
    fine.bar([0.35, 1.22, -0.1], [0.62, 1.22, 0.12], 0.011, STEEL, 'metal');
  });
}
/** Steps on wheels to reach a tail: a deck 3 m up, 6 by 2.4 m, stairs coming up from -x. */
export function staging({ still, fine }: Kits, at: Place3, rise: number, stairs: number) {
  still.in(at, () => {
    const blue = 0x2c5f94;
    for (const z of [-1.17, 1.17]) still.box(6, 0.18, 0.07, blue, 0, rise - 0.12, z, {}, 'metal');
    for (const x of [-2.96, 0, 2.96])
      still.box(0.07, 0.18, 2.4, blue, x, rise - 0.12, 0, {}, 'metal');
    for (const x of [-2.9, 0, 2.9])
      for (const z of [-1.1, 1.1])
        still.bar([x, 0.3, z], [x, rise - 0.1, z], 0.045, blue, 'metal', 8);
    for (const z of [-1.1, 1.1])
      for (const x of [-2.9, 0]) {
        still.bar([x, 0.4, z], [x + 2.9, rise - 0.3, z], 0.022, blue, 'metal');
        still.bar([x + 2.9, 0.4, z], [x, rise - 0.3, z], 0.022, blue, 'metal');
      }
    for (const x of [-2.9, 2.9]) still.bar([x, 0.4, -1.1], [x, 0.4, 1.1], 0.03, blue, 'metal');
    for (const x of [-2.9, 2.9]) for (const z of [-1.1, 1.1]) wheel(fine, 0.15, 0.08, { x, z });
    // Open grating to walk on.
    for (let k = 0; k <= 40; k++)
      fine.box(0.02, 0.03, 2.3, STEEL, -2.95 + (k * 5.9) / 40, rise - 0.012, 0, {}, 'metal');
    still.box(5.9, 0.012, 2.3, DARK, 0, rise - 0.04, 0, {}, 'metal');
    rail(
      still,
      [
        [-3, rise, 1.18],
        [3, rise, 1.18],
        [3, rise, -1.18],
        [-3, rise, -1.18],
      ],
      YELLOW,
    );
    for (const z of [-1.18, 1.18]) {
      still.box(
        Math.hypot(stairs, rise),
        0.24,
        0.05,
        blue,
        -3 - stairs / 2,
        rise / 2 - 0.05,
        z,
        {
          rz: Math.atan2(rise, stairs),
        },
        'metal',
      );
      rail(
        still,
        [
          [-3 - stairs + 0.3, 0.2, z],
          [-3, rise, z],
        ],
        YELLOW,
      );
    }
  });
}
/** A turboprop off its wing and on its stand, cowlings open. */
export function engineStand({ still, fine }: Kits, at: Place3) {
  const blue = 0xd3a11f;
  still.in(at, () => {
    for (const z of [-0.62, 0.62]) {
      still.box(2.5, 0.1, 0.1, blue, 0, 0.3, z, {}, 'metal');
      for (const x of [-0.8, 0.8]) {
        still.bar([x, 0.3, z], [x, 1.25, z * 0.72], 0.04, blue, 'metal', 8);
        still.bar([x + 0.34, 0.32, z], [x, 0.95, z * 0.8], 0.025, blue, 'metal');
      }
      for (const x of [-1.1, 1.1]) wheel(fine, 0.12, 0.07, { x, z, ry: Math.PI / 2 });
    }
    for (const x of [-1.2, 0, 1.2]) still.box(0.1, 0.1, 1.3, blue, x, 0.3, 0, {}, 'metal');
    still.box(1.5, 0.03, 0.9, STEEL, 0, 0.37, 0, {}, 'metal');
    still.in({ y: 1.42, rz: -Math.PI / 2 }, () => {
      still.lathe(
        [
          [0, 1.38],
          [0.09, 1.34],
          [0.1, 1.14],
          [0.24, 1.1],
          [0.3, 0.95],
          [0.31, 0.62],
          [0.44, 0.58],
          [0.45, 0.2],
          [0.38, 0.14],
          [0.36, -0.5],
          [0.42, -0.54],
          [0.42, -0.72],
          [0.3, -0.8],
          [0.27, -1.2],
          [0.24, -1.2],
          [0.22, -0.9],
          [0, -0.85],
        ],
        (_x, y) =>
          y > 1.05
            ? 0xb9bfc2
            : y > 0.55
              ? 0x5e666b
              : y > 0.1
                ? 0x9aa2a7
                : y > -0.7
                  ? 0x7d7a70
                  : 0x5b4636,
        {},
        'metal',
        28,
      );
      for (const [y, r] of [
        [0.6, 0.46],
        [0.18, 0.46],
        [-0.52, 0.43],
      ] as const) {
        still.ring(r, 0.018, DARK, { y }, 'metal', Math.PI * 2, 28);
        for (let k = 0; k < 18; k++) {
          const a = (k / 18) * Math.PI * 2;
          fine.cyl(0.014, 0.014, 0.05, 0xc9c4b2, Math.cos(a) * r, y, Math.sin(a) * r, 6, 'metal');
        }
      }
      // Fuel lines and injectors round the hot section.
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2,
          [c, s] = [Math.cos(a), Math.sin(a)];
        fine.tube(
          [
            [c * 0.45, 0.4, s * 0.45],
            [c * 0.52, 0.2, s * 0.52],
            [c * 0.49, -0.1, s * 0.49],
            [c * 0.37, -0.3, s * 0.37],
          ],
          0.011,
          k % 3 ? 0xb87b45 : STEEL,
          'metal',
          10,
        );
        fine.cyl(0.02, 0.028, 0.07, STEEL, c * 0.39, -0.3, s * 0.39, 8, 'metal');
      }
      fine.ring(0.5, 0.012, 0xb87b45, { y: 0.02 }, 'metal', Math.PI * 2, 32);
      // Gearbox and starter underneath.
      soft(still, 0.3, 0.36, 0.34, 0.05, 0x6a7175, { x: 0.42, y: 0.34 }, 'metal');
      still.cyl(0.09, 0.09, 0.3, DARK, 0.5, 0.0, 0.08, 14, 'metal');
      fine.cyl(0.05, 0.05, 0.24, 0xc58b2e, 0.48, 0.02, -0.14, 12, 'metal');
    });
    // The drip tray.
    still.box(0.9, 0.05, 0.6, DARK, -0.2, 0.41, 0, {}, 'metal');
  });
}
/** Three blades on a wall mount. */
export function propeller(kit: Kit, at: Place3 & { y: number }) {
  kit.in(at, () => {
    for (let k = 0; k < 3; k++)
      kit.in({ rz: (k * Math.PI * 2) / 3 + 0.5 }, () => {
        const rows = Array.from({ length: 9 }, (_, i) => {
          const t = i / 8,
            half = 0.05 + 0.075 * Math.sin(Math.PI * Math.min(1, 0.25 + t * 0.72)),
            twist = 0.75 - t * 0.6,
            y = 0.1 + t * 0.95;
          return [-1, 1].map(
            (s) => [s * half * Math.cos(twist), y, 0.06 + s * half * Math.sin(twist)] as const,
          );
        });
        kit.quads(rows, (_x, y) => (y > 0.92 ? YELLOW : 0x2a2d30), 'gloss');
        kit.quads(
          rows.map((r) => [r[1]!, r[0]!]),
          0x2a2d30,
          'gloss',
        );
      });
    kit.cyl(0.11, 0.13, 0.14, STEEL, 0, 0, 0.06, 16, 'metal', { rx: Math.PI / 2 });
  });
}
/** The bay's loose equipment, along its side walls. */
export function hangarStores(
  kits: Kits,
  solid: (x: number, z: number, w: number, d: number, h: number) => void,
  turn: number,
) {
  const { still, fine } = kits;
  // Oil and hydraulic drums on their spill tray.
  still.in({ x: 14.6, z: -25.9 }, () => {
    still.box(2.6, 0.14, 1.5, YELLOW, 0, 0.09, 0, {}, 'metal');
    for (let k = 0; k < 24; k++)
      fine.box(0.02, 0.02, 1.4, DARK, -1.2 + k * 0.104, 0.17, 0, {}, 'metal');
  });
  for (const [x, z, c] of [
    [13.7, -26.2, 0x2d5d8f],
    [14.6, -26.2, 0x2d5d8f],
    [15.5, -26.2, 0xa3352a],
    [14.1, -25.5, 0x3a6b45],
  ] as const)
    drum(kits, c, { x, y: 0.17, z });
  solid(14.6, -25.9, 2.6, 1.5, 1.05);
  engineStand(kits, { x: 3 + turn * 2, z: -25 });
  solid(3 + turn * 2, -25, 2.7, 1.5, 1.9);
  // A compressor with its hose, and bottles of nitrogen chained to the wall.
  still.in({ x: 9.2, z: -26.3 }, () => {
    still.cyl(0.32, 0.32, 1.5, 0x2c5f94, 0, 0.62, 0, 20, 'gloss', { rz: Math.PI / 2 });
    for (const s of [-1, 1]) still.ball(0.319, 0x2c5f94, s * 0.75, 0.62, 0, 'gloss');
    soft(still, 0.42, 0.34, 0.36, 0.03, 0x6a7175, { x: -0.35, y: 1.12 }, 'metal');
    still.cyl(0.24, 0.24, 0.07, DARK, 0.24, 1.14, 0.18, 20, 'metal', { rx: Math.PI / 2 });
    still.cyl(0.13, 0.13, 0.4, DARK, 0.24, 1.08, -0.06, 14, 'metal', { rx: Math.PI / 2 });
    for (let k = 0; k < 6; k++)
      fine.box(0.44, 0.012, 0.4, STEEL, -0.35, 1.0 + k * 0.045, 0, {}, 'metal');
    for (const x of [-0.6, 0.6]) wheel(fine, 0.13, 0.07, { x, z: 0.2, ry: Math.PI / 2 });
    fine.cyl(0.05, 0.05, 0.03, 0xf2efe6, 0.6, 1.0, 0.1, 14, 'gloss', { rx: Math.PI / 2 });
  });
  solid(9.2, -26.3, 2.2, 0.8, 1.35);
  for (let k = 0; k < 3; k++)
    still.in({ x: 18.2 + k * 0.34, z: -26.9 }, () => {
      still.lathe(
        [
          [0, 0],
          [0.13, 0],
          [0.135, 0.03],
          [0.135, 1.25],
          [0.1, 1.4],
          [0.04, 1.47],
          [0.04, 1.6],
          [0, 1.6],
        ],
        k === 2 ? 0x8c2f27 : 0x59636a,
        {},
        'gloss',
        16,
      );
      fine.cyl(0.05, 0.05, 0.03, 0xb9923f, 0, 1.62, 0, 10, 'metal');
    });
  fine.bar([17.95, 1, -26.74], [19.1, 1, -26.74], 0.012, STEEL, 'metal');
  solid(18.54, -26.9, 1.1, 0.4, 1.6);
  // Wheels ready to go on, stacked in a rack.
  still.in({ x: -9, z: 26.6 }, () => {
    for (const x of [-1.2, 1.2])
      for (const z of [-0.35, 0.35]) still.bar([x, 0, z], [x, 1.7, z], 0.03, 0x2c5f94, 'metal');
    for (const y of [0.3, 1.1])
      for (const z of [-0.2, 0.2]) still.bar([-1.2, y, z], [1.2, y, z], 0.025, 0x2c5f94, 'metal');
    for (const y of [0.3, 1.1])
      for (let k = 0; k < 4; k++) wheel(still, 0.31, 0.22, { x: -0.9 + k * 0.6, y: y - 0.02 });
  });
  solid(-9, 26.6, 2.6, 0.9, 1.75);
  // A bottle jack, chocks and a tow bar on the floor by it.
  for (const x of [-6.4, -5.7])
    extrude(
      fine,
      [
        [0.12, 0],
        [-0.12, 0],
        [-0.02, 0.18],
        [0.02, 0.18],
      ],
      0.4,
      YELLOW,
      { x, y: 0.05, z: 26.9 },
      'gloss',
    );
  fine.bar([-4.6, 0.12, 27.1], [-1.2, 0.12, 27.1], 0.04, RED, 'gloss', 8);
  fine.ring(0.09, 0.02, STEEL, { x: -1.1, y: 0.12, z: 27.1 }, 'metal');
  // Along the walls: hose reels, extinguishers, notices.
  for (const [x, side] of [
    [-16, -1],
    [20, -1],
    [-16, 1],
    [4, 1],
  ] as const) {
    const ry = side > 0 ? Math.PI : 0;
    extinguisher(fine, { x, y: 1, z: side * 27.55, ry });
    still.box(1.2, 0.012, 0.9, RED, x, 0.05, side * 26.9, {}, 'matt');
  }
  fine.in({ x: -13.5, y: 1.7, z: 27.3, ry: Math.PI }, () => {
    fine.cyl(0.42, 0.42, 0.03, RED, 0, 0, 0.02, 24, 'gloss', { rx: Math.PI / 2 });
    fine.cyl(0.42, 0.42, 0.03, RED, 0, 0, 0.3, 24, 'gloss', { rx: Math.PI / 2 });
    for (let k = 0; k < 6; k++)
      fine.ring(
        0.34,
        0.022,
        BLACK,
        { z: 0.06 + k * 0.042, rx: Math.PI / 2 },
        'matt',
        Math.PI * 2,
        24,
      );
  });
  // Way out at the back, lit.
  still.in({ x: 25.7, z: 9, ry: -Math.PI / 2 }, () => {
    still.box(1.25, 2.3, 0.06, 0x4e6275, 0, 1.15, 0, {}, 'metal');
    still.box(1.05, 2.15, 0.08, 0x9fb0ba, 0, 1.1, 0.01, {}, 'metal');
    fine.box(0.9, 0.05, 0.06, STEEL, 0, 1.02, 0.08, {}, 'metal');
    fine.box(0.3, 0.5, 0.012, 0x26323a, 0, 1.68, 0.053, {}, 'china');
    print(
      fine,
      'way out',
      [192, 72],
      0.75,
      0.28,
      plate('#0f7a44', '#ffffff', 'WAY OUT'),
      { y: 2.6, z: 0.06 },
      true,
    );
  });
  propeller(still, { x: 25.6, y: 4.6, z: 16.5, ry: -Math.PI / 2 });
  print(
    still,
    'hangar wall',
    [768, 128],
    12,
    2,
    (g, w, h) => {
      write(g, 'BAY CITY MAINTENANCE', w / 2, h * 0.52, h * 0.52, '#1f3f66', { room: w * 0.94 });
      fill(g, '#b52c22', w * 0.03, h * 0.86, w * 0.94, h * 0.06);
    },
    { x: 25.3, y: 7.35, z: -10, ry: -Math.PI / 2 },
  );
}
export function crates(
  kits: Kits,
  at: Place3,
  sizes: readonly (readonly [number, number, number])[],
) {
  sizes.forEach(([dx, dz, s], i) =>
    crate(kits, s, { x: at.x + dx, z: at.z + dz }, `BCI ${417 + i * 86}`),
  );
}
/** The hangar's name over its doors, lit from above; facing +z. */
export function hangarName({ still }: Kits, at: Place3 & { y: number }, number: number) {
  still.in(at, () => {
    soft(still, 12.4, 2.3, 0.2, 0.05, DARK, { z: -0.12 }, 'metal');
    print(
      still,
      `hangar ${number}`,
      [512, 96],
      12,
      2,
      plate('#1f3f66', '#f2f4f4', `HANGAR ${number}`),
    );
    for (const x of [-4, 0, 4]) {
      still.tube(
        [
          [x, 1.1, -0.1],
          [x, 1.6, 0.3],
          [x, 1.6, 0.8],
          [x, 1.4, 0.95],
        ],
        0.03,
        DARK,
        'metal',
        12,
      );
      still.lathe(
        [
          [0.05, 0.12],
          [0.2, -0.06],
          [0.19, -0.06],
          [0.04, 0.1],
        ],
        WHITE,
        { x, y: 1.32, z: 0.97 },
        'metal',
        14,
      );
      still.cyl(0.12, 0.12, 0.01, 0xffefcf, x, 1.3, 0.97, 10, 'glow');
    }
  });
}
/** A round roof: `half` meters either side, `rise` high in the middle, a unit long in x. */
export function vault(half: number, rise: number, thickness: number) {
  const shape = new THREE.Shape();
  const steps = 18;
  const at = (k: number, out: number) => {
    const t = (k / steps) * 2 - 1;
    return [t * (half + out), rise * (1 - t * t) + out] as const;
  };
  shape.moveTo(...at(0, thickness));
  for (let k = 1; k <= steps; k++) shape.lineTo(...at(k, thickness));
  for (let k = steps; k >= 0; k--) shape.lineTo(...at(k, 0));
  return extrudeAlongX(shape);
}
export function gable(half: number, rise: number) {
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  for (let k = 0; k <= 18; k++) {
    const t = (k / 18) * 2 - 1;
    shape.lineTo(t * half, rise * (1 - t * t));
  }
  return extrudeAlongX(shape);
}
/** A flat shape (across, up) pushed one unit along x, centered. */
function extrudeAlongX(shape: THREE.Shape) {
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 })
    .translate(0, 0, -0.5)
    .rotateY(-Math.PI / 2);
}
