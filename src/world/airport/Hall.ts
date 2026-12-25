import * as THREE from 'three';
import { Kit, type Place } from '../fair/Kit.js';
import {
  BLACK,
  DARK,
  NAVY,
  RED,
  STEEL,
  TEAL,
  TIMBER,
  WHITE,
  YELLOW,
  extrude,
  fill,
  holdall,
  plate,
  print,
  soft,
  suitcase,
  write,
  type Kits,
} from './Parts.js';

/** Everything in the terminal, each thing standing on the floor at its place. */
const FLIGHTS = [
  ['11:05', 'KESTREL', 'SO 104', '1', 'ON TIME'],
  ['11:20', 'RED MESA', 'SO 212', '2', 'BOARDING'],
  ['11:45', 'PORT AMARO', 'SO 330', '3', 'DELAYED'],
  ['12:10', 'CORVANE', 'SO 418', '2', 'ON TIME'],
  ['12:35', 'SUNDUST', 'SO 067', '1', 'ON TIME'],
  ['13:00', 'EASTHAVEN', 'SO 552', '3', 'GO TO GATE'],
  ['13:25', 'LANTERN BAY', 'SO 291', '1', 'ON TIME'],
] as const;
export const departures = (g: CanvasRenderingContext2D, w: number, h: number) => {
  fill(g, '#0d1216', 0, 0, w, h);
  const row = h / (FLIGHTS.length + 1.6);
  fill(g, '#f3c02b', 0, 0, w, row * 1.25);
  write(g, 'DEPARTURES', w * 0.02, row * 0.66, row * 0.84, '#14181b', { align: 'left' });
  write(g, 'BAY CITY INTERNATIONAL', w * 0.98, row * 0.66, row * 0.5, '#14181b', {
    align: 'right',
  });
  FLIGHTS.forEach(([time, to, flight, gate, state], i) => {
    const y = row * (i + 2);
    if (i % 2) fill(g, '#161d22', 0, y - row / 2, w, row);
    const ink = '#f3efe2';
    write(g, time, w * 0.02, y, row * 0.62, '#ffd76a', { align: 'left' });
    write(g, to, w * 0.15, y, row * 0.62, ink, { align: 'left' });
    write(g, flight, w * 0.5, y, row * 0.56, ink, { align: 'left' });
    write(g, gate, w * 0.69, y, row * 0.62, '#ffd76a');
    write(
      g,
      state,
      w * 0.98,
      y,
      row * 0.54,
      state === 'DELAYED' ? '#ff8a66' : state === 'BOARDING' ? '#7be29a' : ink,
      { align: 'right' },
    );
  });
};
/** A round column on a steel shoe, four arms spreading to the ceiling. */
export function pillar({ still }: Kits, at: Place, h: number) {
  still.in(at, () => {
    still.cyl(0.3, 0.3, h - 2, WHITE, 0, (h - 2) / 2, 0, 20, 'gloss');
    still.cyl(0.33, 0.35, 0.3, STEEL, 0, 0.15, 0, 20, 'metal');
    still.cyl(0.34, 0.3, 0.16, STEEL, 0, h - 2, 0, 20, 'metal');
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        still.bar(
          [x * 0.12, h - 1.95, z * 0.12],
          [x * 1.9, h - 0.05, z * 1.9],
          0.09,
          WHITE,
          'gloss',
          10,
        );
  });
}
/**
 * A check-in desk 2.4 m long. Travellers come to it from +z; whoever works it sits at -z,
 * and the scale is at +x.
 */
export function checkIn({ still, fine }: Kits, at: Place, n: number) {
  still.in(at, () => {
    // Body: laminate over a steel plinth, a band of light timber, the counter and its ledge.
    still.box(2.36, 0.12, 0.7, DARK, 0, 0.06, -0.04, {}, 'metal');
    soft(still, 2.4, 0.86, 0.8, 0.03, NAVY, { y: 0.55 });
    still.box(2.34, 0.2, 0.02, TIMBER, 0, 0.72, 0.405, {}, 'wood');
    soft(still, 2.6, 0.05, 1.02, 0.015, 0xdedbd2, { y: 1.02 }, 'china');
    still.box(1.1, 0.16, 0.05, NAVY, -0.55, 1.12, 0.4, {}, 'gloss');
    soft(still, 1.16, 0.03, 0.26, 0.01, 0xdedbd2, { x: -0.55, y: 1.21, z: 0.38 }, 'china');
    // Screen, keyboard, printer and a stack of labels.
    fine.in({ x: -0.5, y: 1.05, z: -0.12, ry: 0.15 }, () => {
      fine.cyl(0.11, 0.12, 0.015, BLACK, 0, 0.008, 0, 16, 'gloss');
      fine.box(0.05, 0.2, 0.03, BLACK, 0, 0.1, 0.02, {}, 'gloss');
      soft(fine, 0.54, 0.33, 0.035, 0.012, BLACK, { y: 0.32 });
      print(
        fine,
        'desk screen',
        [160, 96],
        0.5,
        0.29,
        (g, w, h) => {
          fill(g, '#e9eef2', 0, 0, w, h);
          fill(g, '#1f3f66', 0, 0, w, 14);
          for (let i = 0; i < 9; i++)
            for (let k = 0; k < 6; k++)
              fill(g, (i * 5 + k * 3) % 7 ? '#8fb4d6' : '#c9a24a', 10 + i * 15, 22 + k * 11, 11, 7);
        },
        { y: 0.32, z: -0.02, ry: Math.PI },
        true,
      );
      soft(fine, 0.44, 0.018, 0.15, 0.006, 0x2a2d30, { y: 0.01, z: -0.24 }, 'matt');
      for (let k = 0; k < 4; k++)
        fine.box(0.4, 0.008, 0.022, 0x4a4e52, 0, 0.022, -0.29 + k * 0.032);
      soft(fine, 0.06, 0.025, 0.1, 0.01, 0x2a2d30, { x: 0.32, y: 0.012, z: -0.24 }, 'matt');
    });
    fine.in({ x: 0.25, y: 1.05, z: -0.1 }, () => {
      soft(fine, 0.26, 0.2, 0.32, 0.02, 0x53585c, { y: 0.1 });
      fine.box(0.12, 0.004, 0.1, 0xf4f1e6, 0, 0.13, -0.19, { rx: 0.3 });
      fine.box(0.03, 0.01, 0.01, 0x59e07f, 0.09, 0.17, -0.162, {}, 'lamp');
    });
    for (let k = 0; k < 5; k++)
      fine.box(0.09, 0.004, 0.22, 0xf4f1e6, -0.98, 1.05 + k * 0.004, 0.02, { ry: k * 0.09 });
    // The clerk's stool.
    fine.in({ x: -0.4, z: -0.85 }, () => {
      soft(fine, 0.42, 0.07, 0.4, 0.03, 0x2b3036, { y: 0.62 }, 'cloth');
      soft(fine, 0.4, 0.3, 0.05, 0.02, 0x2b3036, { y: 0.92, z: -0.2 }, 'cloth');
      fine.bar([0, 0.1, 0], [0, 0.6, 0], 0.025, STEEL, 'metal');
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        fine.bar(
          [0, 0.1, 0],
          [Math.cos(a) * 0.26, 0.05, Math.sin(a) * 0.26],
          0.018,
          STEEL,
          'metal',
        );
        fine.bead(0.03, BLACK, Math.cos(a) * 0.26, 0.03, Math.sin(a) * 0.26);
      }
    });
    print(fine, `desk ${n}`, [64, 64], 0.26, 0.26, plate('#f3c02b', '#15181a', `${n}`), {
      x: 0.95,
      y: 0.68,
      z: 0.42,
    });
    // The scale beside it: a steel bed between guards, with its reading.
    still.in({ x: 2 }, () => {
      still.box(1.16, 0.28, 1.2, 0x6b7378, 0, 0.14, 0, {}, 'metal');
      still.box(0.94, 0.03, 1.16, BLACK, 0, 0.3, 0, {}, 'matt');
      for (const x of [-0.53, 0.53])
        soft(still, 0.1, 0.34, 1.22, 0.03, STEEL, { x, y: 0.34 }, 'metal');
      fine.box(0.3, 0.12, 0.06, BLACK, -0.42, 0.62, 0.48, {}, 'gloss');
      print(
        fine,
        `kilos ${n % 3}`,
        [96, 40],
        0.24,
        0.09,
        plate('#1a0605', '#ff5a3c', ['21.4 kg', '0.0 kg', '17.9 kg'][n % 3]!),
        {
          x: -0.42,
          y: 0.62,
          z: 0.512,
        },
        true,
      );
      if (n % 3 !== 1) suitcase(fine, [0x2f5f8a, 0, 0x8c2f3a][n % 3]!, { y: 0.31, ry: 1.4 });
    });
    // Overhead, on two rods from the fascia: where this desk is checking in to.
    const flight = FLIGHTS[n % FLIGHTS.length]!;
    soft(still, 2.2, 0.74, 0.1, 0.02, BLACK, { y: 3.2, z: -0.4 });
    print(
      still,
      `check-in ${n % FLIGHTS.length}`,
      [256, 84],
      2.1,
      0.66,
      (g, w, h) => {
        fill(g, '#12324f', 0, 0, w, h);
        fill(g, '#23877f', 0, h * 0.8, w, h * 0.2);
        write(g, flight[1], w / 2, h * 0.3, h * 0.38, '#ffffff', { room: w * 0.9 });
        write(g, `${flight[2]}   ${flight[0]}`, w / 2, h * 0.63, h * 0.24, '#bfe3f7');
      },
      { y: 3.2, z: -0.34 },
      true,
    );
    for (const x of [-0.9, 0.9]) still.bar([x, 3.5, -0.4], [x, 3.8, -0.4], 0.02, STEEL, 'metal');
  });
}
/** The collecting belt behind the desks, along x, with bags on their way. */
export function belt({ still, fine }: Kits, at: Place, length: number) {
  still.in(at, () => {
    still.box(length, 0.42, 0.9, 0x5d656a, 0, 0.21, 0, {}, 'metal');
    still.box(length, 0.05, 0.76, 0x1d1f21, 0, 0.45, 0, {}, 'matt');
    for (const z of [-0.45, 0.45])
      soft(still, length, 0.2, 0.08, 0.02, STEEL, { y: 0.5, z }, 'metal');
    for (let x = -length / 2 + 0.6; x < length / 2; x += 1.2)
      for (const z of [-0.452, 0.452]) fine.box(0.05, 0.4, 0.01, DARK, x, 0.21, z, {}, 'metal');
    const colors = [0x8c2f3a, 0x2f5f8a, 0x3a4a3a, 0xb98a2e, 0x23262a, 0x6a4a78];
    for (let k = 0; k < 7; k++) {
      const x = -length / 2 + 1.4 + k * ((length - 2) / 7),
        color = colors[k % 6]!;
      if (k % 3 === 2) holdall(fine, color, { x, y: 0.475, ry: k });
      else suitcase(fine, color, { x, y: 0.61, z: -0.33, rx: Math.PI / 2, ry: 0 }, 0.95);
    }
  });
}
/** Queue posts and the belts between them, `rows` lanes each `long` along x; returns the lines. */
export function queue({ fine }: Kits, at: Place, long: number, rows: number) {
  const lines: [from: number, to: number, z: number][] = [];
  fine.in(at, () => {
    const gap = 1.35,
      count = Math.round(long / 2);
    for (let r = 0; r <= rows; r++) {
      const z = r * gap,
        // Each line stops short at the end where the lane turns round it.
        from = r % 2 && r < rows ? 1 : 0,
        to = r % 2 || r === 0 || r === rows ? count : count - 1;
      lines.push([-long / 2 + (from * long) / count, -long / 2 + (to * long) / count, z]);
      for (let k = from; k <= to; k++) {
        const x = -long / 2 + (k * long) / count;
        fine.lathe(
          [
            [0, 0],
            [0.17, 0],
            [0.17, 0.02],
            [0.05, 0.06],
            [0.03, 0.08],
            [0.03, 0.92],
            [0.036, 0.93],
            [0.036, 1.0],
            [0, 1.0],
          ],
          0xa9b0b5,
          { x, z },
          'metal',
          12,
        );
        if (k < to)
          fine.box(
            long / count - 0.07,
            0.05,
            0.004,
            0x17467a,
            x + long / count / 2,
            0.955,
            z,
            {},
            'cloth',
          );
      }
    }
  });
  return lines;
}
/** A cabin-bag scanner: its rollers lead in and out along x, and its watcher sits at -z. */
export function scanner({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    soft(still, 2.2, 0.98, 1.16, 0.08, 0xe3e6e4, { y: 0.93 });
    still.box(2, 0.42, 1, 0x596066, 0, 0.24, 0, {}, 'metal');
    still.box(2.22, 0.09, 1.17, NAVY, 0, 1.25, 0, {}, 'gloss');
    for (const s of [-1, 1]) {
      // The mouth, hung with lead strips.
      still.box(0.02, 0.5, 0.72, BLACK, s * 1.1, 0.98, 0, {}, 'matt');
      for (let k = 0; k < 9; k++)
        fine.box(
          0.012,
          0.46,
          0.072,
          k % 2 ? 0x2b2f32 : 0x363b3f,
          s * 1.115,
          0.97,
          -0.31 + k * 0.078,
          { rz: s * 0.05 },
        );
      still.in({ x: s * 1.9 }, () => {
        for (const z of [-0.44, 0.44])
          soft(still, 1.6, 0.12, 0.06, 0.02, STEEL, { y: 0.72, z }, 'metal');
        for (let k = 0; k < 17; k++)
          fine.cyl(0.032, 0.032, 0.84, 0xc4cacd, -0.74 + k * 0.0925, 0.74, 0, 8, 'metal', {
            rx: Math.PI / 2,
          });
        for (const x of [-0.7, 0.7])
          for (const z of [-0.42, 0.42]) still.bar([x, 0, z], [x, 0.7, z], 0.025, STEEL, 'metal');
      });
    }
    // Trays: one going in, a stack at the end.
    const tray = (x: number, y: number, things: boolean) =>
      fine.in({ x, y }, () => {
        fine.box(0.52, 0.012, 0.4, 0x7c868c, 0, 0.006, 0, {}, 'gloss');
        for (const [dx, dz, w, d] of [
          [0.265, 0, 0.014, 0.42],
          [-0.265, 0, 0.014, 0.42],
          [0, 0.205, 0.54, 0.014],
          [0, -0.205, 0.54, 0.014],
        ] as const)
          fine.box(w, 0.1, d, 0x7c868c, dx, 0.05, dz, {}, 'gloss');
        if (!things) return;
        soft(fine, 0.3, 0.02, 0.21, 0.006, 0xb9bfc3, { x: -0.08, y: 0.025 }, 'metal');
        soft(fine, 0.075, 0.012, 0.15, 0.005, BLACK, { x: 0.17, y: 0.02, z: 0.08 }, 'china');
        fine.ring(0.05, 0.008, 0x5a3a22, { x: 0.17, y: 0.02, z: -0.09 }, 'matt', Math.PI * 2, 14);
        fine.cyl(0.03, 0.03, 0.03, 0x8a5a34, -0.18, 0.03, 0.15, 10, 'cloth');
      });
    tray(1.7, 0.775, true);
    for (let k = 0; k < 6; k++) tray(-2.3, 0.775 + k * 0.035, false);
    holdall(fine, 0x3f5a48, { x: -1.6, y: 0.775, ry: 1.3 });
    // The watcher's screens on an arm.
    fine.bar([0.4, 1.4, -0.4], [0.4, 1.75, -0.55], 0.025, DARK, 'metal');
    for (const s of [-1, 1])
      fine.in({ x: 0.4 + s * 0.24, y: 1.86, z: -0.56, ry: Math.PI + s * -0.2 }, () => {
        soft(fine, 0.46, 0.3, 0.04, 0.012, BLACK);
        print(
          fine,
          `x-ray ${s}`,
          [160, 100],
          0.42,
          0.26,
          (g, w, h) => {
            fill(g, '#f3f4ee', 0, 0, w, h);
            g.globalAlpha = 0.75;
            fill(g, s > 0 ? '#e0893a' : '#3f9a57', 34, 26, 92, 54);
            fill(g, '#2b5fae', 48, 38, 40, 9);
            fill(g, '#2b5fae', 94, 34, 10, 34);
            fill(g, '#e0a13a', 52, 54, 34, 18);
            g.globalAlpha = 1;
            g.strokeStyle = '#7a5a3a';
            g.lineWidth = 3;
            g.strokeRect(34, 26, 92, 54);
          },
          { z: 0.022 },
          true,
        );
      });
    fine.box(0.05, 0.05, 0.05, 0x59e07f, -0.8, 1.45, 0.4, {}, 'lamp');
    print(fine, 'scanner', [256, 64], 0.9, 0.22, plate('#e3e6e4', '#1f3f66', 'CLEARVIEW 600'), {
      y: 0.92,
      z: 0.585,
    });
  });
}
/** The arch to walk through, along x, 1.8 m between its posts' middles. */
export function arch({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    for (const z of [-0.9, 0.9]) {
      soft(still, 0.66, 2.36, 0.18, 0.05, 0xc9cfd1, { y: 1.18, z });
      still.box(0.7, 0.12, 0.22, DARK, 0, 0.06, z, {}, 'metal');
      for (const s of [-1, 1]) fine.box(0.012, 1.7, 0.03, 0x4fd6a4, s * 0.334, 1.25, z, {}, 'lamp');
    }
    soft(still, 0.66, 0.3, 1.98, 0.05, 0xc9cfd1, { y: 2.42 });
    for (const s of [-1, 1]) {
      print(
        fine,
        'arch',
        [160, 40],
        0.8,
        0.2,
        plate('#101a16', '#66f0a6', 'WALK THROUGH'),
        {
          x: s * 0.336,
          y: 2.42,
          ry: (s * Math.PI) / 2,
        },
        true,
      );
      fine.box(0.5, 0.006, 0.34, YELLOW, s * 0.8, 0.004, 0);
      print(
        fine,
        'feet',
        [64, 64],
        0.36,
        0.36,
        (g, w, h) => {
          fill(g, '#e0a51f', 0, 0, w, h);
          for (const x of [0.34, 0.66]) {
            g.fillStyle = '#1a1a1a';
            g.beginPath();
            g.ellipse(w * x, h * 0.36, w * 0.1, h * 0.2, 0, 0, 7);
            g.ellipse(w * x, h * 0.74, w * 0.075, h * 0.1, 0, 0, 7);
            g.fill();
          }
        },
        { x: s * 0.8, y: 0.009, rx: -Math.PI / 2, rz: Math.PI / 2 },
      );
    }
  });
}
/** Seats on a beam, six a side and back to back, along x. */
export function seats({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    for (const x of [-1.5, 1.5]) {
      still.box(0.07, 0.36, 0.07, STEEL, x, 0.2, 0, {}, 'metal');
      soft(still, 0.08, 0.04, 1.2, 0.015, STEEL, { x, y: 0.02 }, 'metal');
    }
    still.box(3.9, 0.08, 0.12, DARK, 0, 0.36, 0, {}, 'metal');
    for (const side of [-1, 1])
      still.in({ ry: side > 0 ? 0 : Math.PI }, () => {
        for (let k = 0; k < 6; k++) {
          const x = -1.63 + k * 0.652;
          // One bent shell, with its pads.
          extrude(
            still,
            [
              [0.72, 0.425],
              [0.74, 0.44],
              [0.7, 0.465],
              [0.32, 0.43],
              [0.24, 0.46],
              [0.13, 0.9],
              [0.1, 0.9],
              [0.2, 0.43],
              [0.3, 0.4],
            ],
            0.56,
            0xb4bbbf,
            { x },
            'metal',
          );
          soft(still, 0.5, 0.055, 0.38, 0.022, TEAL, { x, y: 0.473, z: 0.51, rx: -0.08 }, 'cloth');
          soft(still, 0.5, 0.36, 0.05, 0.02, TEAL, { x, y: 0.7, z: 0.215, rx: -0.24 }, 'cloth');
        }
        for (let k = 0; k <= 6; k += 2) {
          const x = -1.956 + k * 0.652;
          fine.tube(
            [
              [x, 0.42, 0.62],
              [x, 0.64, 0.64],
              [x, 0.66, 0.6],
              [x, 0.66, 0.34],
              [x, 0.62, 0.26],
            ],
            0.016,
            STEEL,
            'metal',
            16,
          );
          soft(fine, 0.05, 0.022, 0.3, 0.008, BLACK, { x, y: 0.68, z: 0.47 }, 'matt');
        }
      });
  });
}
/** What stands at each gate: the podium with its reader, and the number overhead. */
export function gateDesk({ still, fine }: Kits, at: Place, n: number) {
  still.in(at, () => {
    soft(still, 1.2, 1.08, 0.6, 0.03, NAVY, { y: 0.54 });
    soft(still, 1.3, 0.05, 0.72, 0.015, 0xdedbd2, { y: 1.1 }, 'china');
    still.box(1.14, 0.16, 0.02, TIMBER, 0, 0.72, 0.305, {}, 'wood');
    fine.in({ x: 0.42, y: 1.12, z: 0.1 }, () => {
      soft(fine, 0.2, 0.16, 0.24, 0.02, 0x3a4147, { y: 0.08 });
      fine.box(0.13, 0.006, 0.1, 0xff4a3a, 0, 0.163, 0.02, {}, 'lamp');
    });
    fine.in({ x: -0.25, y: 1.12, z: -0.05, ry: Math.PI }, () => {
      soft(fine, 0.46, 0.3, 0.03, 0.01, BLACK, { y: 0.24 });
      fine.box(0.05, 0.12, 0.03, BLACK, 0, 0.06, -0.01);
      fine.box(0.42, 0.26, 0.004, 0x9fc4e4, 0, 0.24, 0.018, {}, 'screen');
    });
    print(fine, `gate desk ${n}`, [96, 96], 0.42, 0.42, plate('#f3c02b', '#15181a', `${n}`), {
      x: -0.3,
      y: 0.42,
      z: 0.302,
    });
  });
}
/** A bean's worth of a café: counter, machine, pastries, menu and striped awning; +z to the hall. */
export function cafe({ still, fine }: Kits, at: Place, wide: number, deep: number) {
  const oak = 0xa87a4c;
  still.in(at, () => {
    const front = deep / 2;
    still.box(wide, 0.1, deep, DARK, 0, 0.05, 0, {}, 'metal');
    for (const z of [-front + 0.35, front - 0.3])
      soft(still, wide, 0.96, 0.6, 0.02, 0x2d4a43, { y: 0.55, z }, 'matt');
    for (let k = 0; k < 24; k++)
      still.box(0.1, 0.84, 0.03, oak, -wide / 2 + (k + 0.5) * (wide / 24), 0.56, front, {}, 'wood');
    for (const z of [-front + 0.35, front - 0.26])
      soft(still, wide + 0.1, 0.05, 0.78, 0.015, 0xe4e0d6, { y: 1.06, z }, 'china');
    for (const x of [-wide / 2 + 0.1, wide / 2 - 0.1])
      for (const z of [-front + 0.1, front - 0.1])
        still.bar([x, 0, z], [x, 3, z], 0.045, DARK, 'metal', 8);
    // Awning: striped, its front edge scalloped.
    const stripes = 16;
    for (let k = 0; k < stripes; k++) {
      const x0 = -wide / 2 - 0.2 + (k * (wide + 0.4)) / stripes,
        x1 = x0 + (wide + 0.4) / stripes,
        color = k % 2 ? 0xf3ead8 : 0x2d6a58;
      still.quads(
        [
          [
            [x0, 2.75, front + 0.7],
            [x0, 3.2, 0],
            [x0, 2.75, -front - 0.3],
          ],
          [
            [x1, 2.75, front + 0.7],
            [x1, 3.2, 0],
            [x1, 2.75, -front - 0.3],
          ],
        ],
        color,
        'cloth',
      );
      still.scallop([x0, 2.75, front + 0.7], [x1, 2.75, front + 0.7], 0.22, color);
    }
    print(
      still,
      'bay beans',
      [512, 96],
      3.4,
      0.64,
      (g, w, h) => {
        fill(g, '#2a1a10', 0, 0, w, h);
        write(g, 'BAY BEANS', w * 0.54, h * 0.54, h * 0.62, '#f6dfae');
        g.fillStyle = '#c98a4a';
        g.beginPath();
        g.ellipse(w * 0.13, h * 0.5, h * 0.2, h * 0.3, 0.5, 0, 7);
        g.fill();
        g.strokeStyle = '#2a1a10';
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(w * 0.12, h * 0.2);
        g.quadraticCurveTo(w * 0.15, h * 0.5, w * 0.12, h * 0.8);
        g.stroke();
      },
      { y: 2.36, z: front + 0.08 },
    );
    still.box(3.5, 0.74, 0.06, oak, 0, 2.36, front + 0.04, {}, 'wood');
    print(
      still,
      'bay beans menu',
      [320, 160],
      2.4,
      1.2,
      (g, w, h) => {
        fill(g, '#1d211f', 0, 0, w, h);
        [
          ['ESPRESSO', '3'],
          ['FLAT WHITE', '4'],
          ['ICED LATTE', '5'],
          ['CINNAMON ROLL', '4'],
          ['TOASTED SANDWICH', '7'],
        ].forEach(([what, price], i) => {
          write(g, what!, 18, 24 + i * 28, 19, '#f4ead2', { align: 'left' });
          write(g, `$${price}`, w - 18, 24 + i * 28, 19, '#f3c26a', { align: 'right' });
        });
      },
      { y: 2.2, z: -front + 0.1 },
    );
    // The machine on the back counter.
    fine.in({ x: -0.8, y: 1.085, z: -front + 0.38 }, () => {
      soft(fine, 0.9, 0.14, 0.52, 0.03, 0xb7bdc0, { y: 0.09 }, 'metal');
      soft(fine, 0.9, 0.26, 0.4, 0.04, 0xb23a2a, { y: 0.44, z: -0.04 });
      fine.box(0.86, 0.2, 0.04, 0x9aa2a7, 0, 0.24, -0.2, {}, 'metal');
      for (const x of [-0.24, 0.24]) {
        fine.cyl(0.045, 0.05, 0.07, STEEL, x, 0.29, 0.1, 14, 'metal');
        fine.bar([x, 0.26, 0.14], [x, 0.25, 0.3], 0.014, BLACK, 'gloss');
        fine.cyl(0.032, 0.024, 0.06, 0xf4f1e6, x, 0.19, 0.1, 12, 'china');
      }
      for (const x of [-0.42, 0.42])
        fine.tube(
          [
            [x, 0.36, 0.14],
            [x, 0.3, 0.2],
            [x * 1.02, 0.17, 0.2],
          ],
          0.008,
          STEEL,
          'metal',
        );
      for (let k = 0; k < 9; k++)
        fine.cyl(
          0.036,
          0.027,
          0.06,
          0xf4f1e6,
          -0.34 + (k % 5) * 0.16,
          0.6 + (k > 4 ? 0.06 : 0),
          -0.05,
          10,
          'china',
        );
    });
    fine.in({ x: 0.15, y: 1.085, z: -front + 0.36 }, () => {
      soft(fine, 0.2, 0.3, 0.26, 0.02, BLACK, { y: 0.15 });
      fine.lathe(
        [
          [0.05, 0.3],
          [0.1, 0.42],
          [0.1, 0.5],
          [0, 0.5],
        ],
        0x3b2413,
        {},
        'gloss',
        14,
      );
    });
    // Pastries behind glass on the front counter, and the till.
    fine.in({ x: 0.7, y: 1.085, z: front - 0.26 }, () => {
      fine.box(1.3, 0.03, 0.5, STEEL, 0, 0.015, 0, {}, 'metal');
      fine.box(1.26, 0.015, 0.4, 0xd5dadd, 0, 0.24, -0.02, {}, 'metal');
      for (const x of [-0.64, 0.64]) fine.box(0.014, 0.44, 0.5, 0x9fb0b8, x, 0.25, 0, {}, 'gloss');
      fine.box(1.3, 0.02, 0.36, STEEL, 0, 0.48, -0.06, {}, 'metal');
      for (let k = 0; k < 7; k++) {
        const x = -0.5 + k * 0.165;
        fine.in({ x, y: 0.06, z: 0.05, ry: k * 0.7 }, () => {
          for (let i = -2; i <= 2; i++)
            fine.ball(
              0.042 - Math.abs(i) * 0.009,
              0xc07c35,
              i * 0.03,
              0,
              -Math.abs(i) * 0.014,
              'crust',
              0.8,
            );
        });
        fine.cyl(0.05, 0.04, 0.045, 0x8a5a34, x, 0.27, 0.02, 12, 'crust');
        fine.ball(0.053, k % 2 ? 0x5d351d : 0xd9a052, x, 0.3, 0.02, 'crust', 0.65);
      }
    });
    fine.in({ x: -0.55, y: 1.085, z: front - 0.26 }, () => {
      soft(fine, 0.3, 0.1, 0.32, 0.02, 0x2b3036, { y: 0.05 });
      soft(fine, 0.32, 0.24, 0.025, 0.01, BLACK, { y: 0.24, rx: 0.3 });
      fine.box(0.28, 0.2, 0.004, 0x8fc3df, 0, 0.243, -0.018, { rx: 0.3 }, 'screen');
    });
    for (let k = 0; k < 3; k++)
      for (let i = 0; i < 5 - k; i++)
        fine.cyl(
          0.042,
          0.03,
          0.02 + 0.1,
          0xf3ead8,
          -1.15 + k * 0.1,
          1.15 + i * 0.022,
          front - 0.3,
          12,
          'matt',
        );
  });
}
/** A tall round table with two stools. */
export function bistro({ fine }: Kits, at: Place) {
  fine.in(at, () => {
    fine.cyl(0.34, 0.34, 0.03, 0xdedbd2, 0, 1.04, 0, 24, 'china');
    fine.cyl(0.03, 0.03, 1, STEEL, 0, 0.52, 0, 10, 'metal');
    fine.cyl(0.24, 0.26, 0.025, STEEL, 0, 0.013, 0, 20, 'metal');
    for (const s of [-1, 1])
      fine.in({ x: s * 0.62 }, () => {
        fine.cyl(0.18, 0.17, 0.05, TIMBER, 0, 0.74, 0, 18, 'wood');
        for (let k = 0; k < 4; k++) {
          const a = Math.PI / 4 + (k * Math.PI) / 2;
          fine.bar(
            [Math.cos(a) * 0.1, 0.72, Math.sin(a) * 0.1],
            [Math.cos(a) * 0.21, 0, Math.sin(a) * 0.21],
            0.012,
            DARK,
            'metal',
          );
        }
        fine.ring(0.165, 0.009, DARK, { y: 0.28 }, 'metal', Math.PI * 2, 18);
      });
    fine.cyl(0.04, 0.03, 0.1, 0xf3ead8, 0.12, 1.105, 0.05, 12, 'matt');
    fine.box(0.2, 0.004, 0.26, 0xe8e4d8, -0.1, 1.057, -0.04, { ry: 0.5 });
  });
}
/** A shop let into an end wall, `wide` across, its goods on lit shelves; +z to the hall. */
export function shopfront(
  { still, fine }: Kits,
  at: Place,
  wide: number,
  name: string,
  ground: string,
) {
  const color = new THREE.Color(ground).getHex();
  still.in(at, () => {
    still.box(wide, 3.6, 0.1, 0xeae4d6, 0, 1.8, 0.05, {}, 'plaster');
    for (const x of [-wide / 2, wide / 2])
      soft(still, 0.3, 3.7, 1.3, 0.03, color, { x, y: 1.85, z: 0.65 });
    soft(still, wide + 0.3, 0.8, 1.4, 0.03, color, { y: 3.9, z: 0.7 });
    print(
      still,
      `shop ${name}`,
      [512, 72],
      Math.min(wide - 0.4, 6.4),
      0.62,
      plate('rgba(0,0,0,0)', '#ffffff', name),
      { y: 3.9, z: 1.405 },
    );
    still.box(wide - 0.4, 0.04, 0.2, 0xfff2d8, 0, 3.47, 1.1, {}, 'lamp');
    const bays = Math.round(wide / 1.7),
      w = (wide - 0.3) / bays;
    const goods = [0xc2452f, 0x2f6fae, 0xe2b23a, 0x3f8a5c, 0xece6d8, 0x7a4a86, 0xd97a34, 0x24303a];
    for (let b = 0; b < bays; b++)
      still.in({ x: -wide / 2 + 0.15 + (b + 0.5) * w, z: 0.35 }, () => {
        for (const x of [-w / 2, w / 2]) still.box(0.04, 3.1, 0.5, TIMBER, x, 1.55, 0, {}, 'wood');
        for (let s = 0; s < 6; s++) {
          const y = 0.18 + s * 0.52;
          still.box(w, 0.035, 0.5, TIMBER, 0, y, 0, {}, 'wood');
          const kind = (b * 3 + s) % 4,
            count = [9, 6, 12, 5][kind]!;
          for (let k = 0; k < count; k++) {
            const x = -w / 2 + ((k + 0.5) * w) / count,
              c = goods[(b * 5 + s * 3 + Math.floor(k / (kind === 1 ? 1 : 3))) % 8]!;
            if (kind === 0) {
              fine.cyl(0.045, 0.05, 0.19, c, x, y + 0.115, 0.08, 10, 'gloss');
              fine.cyl(0.018, 0.02, 0.09, c, x, y + 0.25, 0.08, 8, 'gloss');
              fine.cyl(0.021, 0.021, 0.03, 0xd8b45a, x, y + 0.3, 0.08, 8, 'metal');
            } else if (kind === 1) {
              soft(fine, 0.2, 0.26, 0.13, 0.01, c, {
                x,
                y: y + 0.148,
                z: 0.1,
                ry: (k % 3) * 0.12 - 0.1,
              });
              fine.box(0.12, 0.07, 0.004, 0xf4efe2, x, y + 0.17, 0.168);
            } else if (kind === 2)
              fine.box(0.03 + (k % 3) * 0.012, 0.24 + (k % 4) * 0.02, 0.18, c, x, y + 0.145, 0.06, {
                rz: k % 5 === 4 ? 0.12 : 0,
              });
            else {
              // Soft toys: Solair's bear.
              fine.ball(0.075, 0xa9794a, x, y + 0.09, 0.1, 'cloth', 1.1);
              fine.ball(0.055, 0xb58657, x, y + 0.21, 0.11, 'cloth');
              for (const e of [-1, 1]) {
                fine.bead(0.02, 0xa9794a, x + e * 0.042, y + 0.255, 0.1, 'cloth');
                fine.bead(0.026, 0xb58657, x + e * 0.06, y + 0.05, 0.16, 'cloth');
              }
              fine.bead(0.022, 0xe6d2b0, x, y + 0.2, 0.158, 'cloth');
              fine.box(0.09, 0.02, 0.03, 0x23877f, x, y + 0.158, 0.14, {}, 'cloth');
            }
          }
        }
      });
    // The till, out in front.
    soft(still, 1.5, 0.95, 0.55, 0.03, color, { x: wide / 2 - 1.3, y: 0.48, z: 1.55 });
    soft(still, 1.6, 0.05, 0.65, 0.015, 0xdedbd2, { x: wide / 2 - 1.3, y: 0.98, z: 1.55 }, 'china');
    soft(fine, 0.3, 0.26, 0.04, 0.012, BLACK, { x: wide / 2 - 1.1, y: 1.16, z: 1.5, rx: 0.3 });
  });
}
/** A lit poster in a steel frame on a wall. */
export function poster({ still }: Kits, at: Place, which: number) {
  const [sky, hill, words, small] = [
    ['#f2a65a', '#6b3f5c', 'KESTREL PEAKS', 'Fly up. Ski down.'],
    ['#7cc6d6', '#c9823f', 'RED MESA', 'Stand very still. Listen.'],
    ['#1f2d50', '#b3271e', 'LANTERN CITY', 'The night begins at nine.'],
    ['#e9d8a6', '#2a7f77', 'SOLAIR', 'Closer than it looks.'],
  ][which % 4] as [string, string, string, string];
  still.in(at, () => {
    soft(still, 2.6, 3.8, 0.14, 0.03, STEEL, {}, 'metal');
    print(
      still,
      `poster ${which % 4}`,
      [320, 480],
      2.4,
      3.6,
      (g, w, h) => {
        const air = g.createLinearGradient(0, 0, 0, h);
        air.addColorStop(0, sky);
        air.addColorStop(1, '#fbf1dc');
        g.fillStyle = air;
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#fff3cf';
        g.beginPath();
        g.arc(w * 0.7, h * 0.27, w * 0.12, 0, 7);
        g.fill();
        for (let layer = 0; layer < 3; layer++) {
          g.globalAlpha = 0.45 + layer * 0.27;
          g.fillStyle = hill;
          g.beginPath();
          g.moveTo(0, h);
          for (let x = 0; x <= w; x += 8)
            g.lineTo(
              x,
              h * (0.5 + layer * 0.1) -
                Math.abs(Math.sin(x * 0.013 * (layer + 1) + which + layer)) *
                  h *
                  (0.17 - layer * 0.03),
            );
          g.lineTo(w, h);
          g.fill();
        }
        g.globalAlpha = 1;
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(w * 0.18, h * 0.32);
        g.lineTo(w * 0.46, h * 0.24);
        g.lineTo(w * 0.4, h * 0.27);
        g.lineTo(w * 0.36, h * 0.35);
        g.lineTo(w * 0.33, h * 0.29);
        g.fill();
        write(g, words, w / 2, h * 0.84, 40, '#ffffff', { room: w * 0.88 });
        write(g, small, w / 2, h * 0.92, 20, '#ffffff', { bold: false, room: w * 0.88 });
      },
      { z: 0.075 },
      true,
    );
  });
}
/** A sign hung from the ceiling on two rods, read from both sides. */
export function hanging(
  { still }: Kits,
  at: Place,
  text: string,
  w: number,
  drop: number,
  ground = '#f3c02b',
  ink = '#15181a',
) {
  still.in(at, () => {
    soft(still, w + 0.1, 0.62, 0.14, 0.02, BLACK);
    for (const ry of [0, Math.PI])
      print(
        still,
        `way ${text}`,
        [Math.round(w * 72), 40],
        w,
        0.54,
        plate(ground, ink, text),
        { z: ry ? -0.072 : 0.072, ry },
        true,
      );
    for (const x of [-w * 0.38, w * 0.38])
      still.bar([x, 0.3, 0], [x, drop, 0], 0.014, STEEL, 'metal');
  });
}
/** Baggage trolleys pushed into one another. */
export function trolleys({ fine }: Kits, at: Place, count: number) {
  fine.in(at, () => {
    for (let k = 0; k < count; k++)
      fine.in({ z: k * 0.28 }, () => {
        for (const x of [-0.27, 0.27]) {
          fine.tube(
            [
              [x, 0.14, 0.42],
              [x, 0.15, -0.3],
              [x * 0.98, 0.5, -0.42],
              [x * 0.96, 1.0, -0.5],
            ],
            0.016,
            STEEL,
            'metal',
            14,
          );
          fine.cyl(0.07, 0.07, 0.035, BLACK, x, 0.07, -0.34, 12, 'matt', { rz: Math.PI / 2 });
        }
        fine.cyl(0.06, 0.06, 0.035, BLACK, 0, 0.06, 0.4, 12, 'matt', { rz: Math.PI / 2 });
        fine.bar([-0.27, 1, -0.5], [0.27, 1, -0.5], 0.022, 0x2f6fae, 'gloss', 8);
        for (let i = 0; i < 4; i++)
          fine.bar(
            [-0.27, 0.15, -0.25 + i * 0.2],
            [0.27, 0.15, -0.25 + i * 0.2],
            0.009,
            STEEL,
            'metal',
          );
        fine.box(0.46, 0.22, 0.01, TEAL, 0, 0.8, -0.46, { rx: -0.16 }, 'gloss');
      });
  });
}
/** Litter and recycling, side by side. */
export function bins({ fine }: Kits, at: Place) {
  fine.in(at, () => {
    for (const [i, c, word] of [
      [-1, 0x3a4147, 'WASTE'],
      [0, 0x2f6fae, 'PAPER'],
      [1, 0x3f8a5c, 'CANS'],
    ] as const) {
      soft(fine, 0.42, 1, 0.44, 0.03, 0xbcc3c6, { x: i * 0.44, y: 0.5 }, 'metal');
      soft(fine, 0.42, 0.16, 0.45, 0.03, c, { x: i * 0.44, y: 0.98 });
      fine.box(0.26, 0.11, 0.01, BLACK, i * 0.44, 0.8, 0.22);
      print(
        fine,
        `bin ${word}`,
        [96, 40],
        0.3,
        0.12,
        plate(`#${c.toString(16).padStart(6, '0')}`, '#ffffff', word),
        { x: i * 0.44, y: 0.6, z: 0.223 },
      );
    }
  });
}
/** Machines that sell drinks and give out cash. */
export function vending({ still, fine }: Kits, at: Place, which: number) {
  still.in(at, () => {
    const c = [0x8c2323, 0x1f5f7a][which % 2]!;
    soft(still, 1, 1.95, 0.8, 0.03, c, { y: 0.99 });
    still.box(0.66, 1.3, 0.02, 0x10161a, -0.12, 1.16, 0.4, {}, 'china');
    for (let r = 0; r < 5; r++) {
      fine.box(0.62, 0.012, 0.02, STEEL, -0.12, 0.62 + r * 0.25, 0.414, {}, 'metal');
      for (let k = 0; k < 7; k++)
        fine.cyl(
          0.032,
          0.032,
          0.17,
          [0xd8402c, 0xf0c23a, 0x3f8a5c, 0xe8e4da, 0x2f6fae][(r + (k >> 1)) % 5]!,
          -0.38 + k * 0.087,
          0.715 + r * 0.25,
          0.42,
          8,
          'gloss',
        );
    }
    fine.box(0.6, 0.02, 0.02, 0xe8f2ff, -0.12, 1.83, 0.42, {}, 'lamp');
    soft(fine, 0.2, 0.42, 0.02, 0.008, BLACK, { x: 0.36, y: 1.25, z: 0.405 });
    fine.box(0.14, 0.05, 0.005, 0x7fe3a0, 0.36, 1.39, 0.418, {}, 'lamp');
    for (let k = 0; k < 9; k++)
      fine.box(
        0.03,
        0.022,
        0.006,
        STEEL,
        0.32 + (k % 3) * 0.04,
        1.28 - Math.floor(k / 3) * 0.035,
        0.418,
        {},
        'metal',
      );
    fine.box(0.5, 0.16, 0.02, BLACK, -0.12, 0.3, 0.405);
  });
}

// ----- the carousel ------------------------------------------------------------------------

const SLATS = 74;
/** Baggage reclaim: the plates go round their island for ever, a few bags on them. */
export class Carousel {
  readonly group = new THREE.Group();
  private readonly slats: THREE.InstancedMesh;
  private readonly bags: { object: THREE.Object3D; at: number }[] = [];
  private readonly round: number;
  private readonly straight: number;
  private travelled = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly spot = { x: 0, z: 0, angle: 0 };
  /** `radius` from the island's middle line to the middle of the belt, `long` its straights. */
  constructor(
    private readonly radius: number,
    long: number,
  ) {
    this.straight = long;
    this.round = 2 * long + 2 * Math.PI * radius;
    const wide = 1.15,
      pitch = this.round / SLATS;
    const kit = new Kit();
    // One plate: a crescent leading edge that slides over the next one, tilted to the outside.
    const steps = 8,
      rows = Array.from({ length: steps + 1 }, (_, i) => {
        const z = (i / steps - 0.5) * wide,
          bow = 0.16 * Math.cos((i / steps - 0.5) * Math.PI);
        const y = 0.53 - (z / wide) * 0.16;
        return [
          // Longer behind toward the outside, where the bends pull the plates apart.
          [-pitch * (0.7 + Math.max(0, (z / radius) * 1.6)) + bow, y + 0.004, z],
          [pitch * 0.5 + bow, y + 0.018, z],
        ] as const;
      });
    kit.quads(rows, 0x25282b, 'matt');
    const holder = new THREE.Group();
    const [plateMesh] = kit.build(holder, { shadows: false, name: 'Slat' });
    this.slats = new THREE.InstancedMesh(plateMesh!.geometry, plateMesh!.material, SLATS);
    this.slats.receiveShadow = true;
    this.slats.frustumCulled = false;
    this.group.add(this.slats);
    const colors = [0x8c2f3a, 0x2f5f8a, 0xb98a2e, 0x23262a, 0x3f6b52, 0x6a4a78, 0xc4c9cb, 0x9a4a24];
    for (let i = 0; i < 9; i++) {
      const bag = new Kit();
      if (i % 3 === 2) holdall(bag, colors[i % 8]!, { y: 0.02 });
      else suitcase(bag, colors[i % 8]!, { y: 0.14, z: -0.34, rx: Math.PI / 2 });
      const inner = new THREE.Group();
      bag.build(inner, { name: 'Bag' });
      inner.rotation.set(0.139, i * 1.7, 0, 'XYZ');
      inner.position.y = 0.55;
      const object = new THREE.Group();
      object.add(inner);
      this.group.add(object);
      this.bags.push({ object, at: (i * 0.618) % 1 });
    }
    this.update(0);
  }
  /** Where the belt is a share `t` of the way round, and which way it runs there. */
  where(t: number) {
    const { radius: r, straight: l, spot } = this;
    let s = (((t % 1) + 1) % 1) * this.round;
    const half = Math.PI * r;
    if (s < l) return Object.assign(spot, { x: s - l / 2, z: r, angle: 0 });
    if ((s -= l) < half) {
      const a = s / r;
      return Object.assign(spot, { x: l / 2 + Math.sin(a) * r, z: Math.cos(a) * r, angle: a });
    }
    if ((s -= half) < l) return Object.assign(spot, { x: l / 2 - s, z: -r, angle: Math.PI });
    const a = (s - l) / r;
    return Object.assign(spot, {
      x: -l / 2 - Math.sin(a) * r,
      z: -Math.cos(a) * r,
      angle: Math.PI + a,
    });
  }
  update(dt: number) {
    this.travelled = (this.travelled + (dt * 0.45) / this.round) % 1;
    for (let i = 0; i < SLATS; i++) {
      const { x, z, angle } = this.where(this.travelled + i / SLATS);
      this.matrix.makeRotationFromQuaternion(this.turn.setFromAxisAngle(this.up, angle));
      this.slats.setMatrixAt(i, this.matrix.setPosition(x, 0, z));
    }
    this.slats.instanceMatrix.needsUpdate = true;
    for (const { object, at } of this.bags) {
      const { x, z, angle } = this.where(this.travelled + at);
      object.position.set(x, 0, z);
      object.rotation.y = angle;
    }
  }
  /** What stands still round it: the skirt, the island and its number. */
  static housing({ still, fine }: Kits, at: Place, radius: number, long: number, n: number) {
    still.in(at, () => {
      const oval = (r: number, top: number, bottom: number, color: number, inside = false) => {
        const rows = Array.from({ length: 41 }, (_, i) => {
          const a = (i / 40) * Math.PI * 2,
            x = Math.sin(a) * r + (Math.sin(a) >= 0 ? long / 2 : -long / 2),
            z = Math.cos(a) * r;
          return [
            [x, bottom, z],
            [x, top, z],
          ] as const;
        });
        still.quads(inside ? rows.map((q) => [q[1]!, q[0]!]) : rows, color, 'metal');
      };
      const lip = (r: number, wide: number, y: number, color: number) => {
        const rows = Array.from({ length: 41 }, (_, i) => {
          const a = (i / 40) * Math.PI * 2,
            off = Math.sin(a) >= 0 ? long / 2 : -long / 2;
          return [r + wide, r].map((q) => [Math.sin(a) * q + off, y, Math.cos(a) * q] as const);
        });
        still.quads(rows, color, 'metal');
      };
      const out = radius + 0.62,
        inner = radius - 0.6;
      oval(out + 0.12, 0.44, 0.08, 0x8d959a);
      lip(out - 0.02, 0.14, 0.44, 0xc4cacd);
      oval(out - 0.02, 0.44, 0.3, DARK, true);
      oval(inner, 1.02, 0.5, 0xb9c0c4);
      lip(0, inner, 1.02, 0xd9dcda);
      lip(inner - 0.02, 0.05, 0.62, DARK);
      soft(still, 0.7, 2.6, 0.24, 0.04, NAVY, { y: 2.2 });
      for (const ry of [0, Math.PI])
        print(
          still,
          `belt ${n}`,
          [96, 128],
          0.6,
          0.8,
          plate('#f3c02b', '#15181a', `${n}`),
          { y: 2.95, z: ry ? -0.122 : 0.122, ry },
          true,
        );
      for (const s of [-1, 1]) {
        fine.cyl(0.05, 0.05, 0.08, RED, s * (long / 2 + out - 0.4), 0.48, out - 0.5, 10, 'gloss');
        extrude(
          fine,
          [
            [0.4, 0],
            [-0.4, 0],
            [-0.3, 0.4],
            [0.3, 0.4],
          ],
          0.9,
          WHITE,
          { x: s * 0.95, y: 1.02 },
          'metal',
        );
      }
    });
  }
}
