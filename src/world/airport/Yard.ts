import * as THREE from 'three';
import type { Kit, Place } from '../fair/Kit.js';
import {
  BLACK,
  DARK,
  NAVY,
  RED,
  RUBBER,
  STEEL,
  WHITE,
  YELLOW,
  extinguisher,
  extrude,
  fill,
  hazard,
  holdall,
  plate,
  print,
  rail,
  sheet,
  soft,
  suitcase,
  wheel,
  write,
  type Kits,
} from './Parts.js';

// ----- fuel --------------------------------------------------------------------------------

/** A storage tank of welded courses, `r` round and `h` high, its stair winding up to the roof. */
export function tank({ still, fine }: Kits, at: Place, r: number, h: number, n: number) {
  still.in(at, () => {
    const courses = 5,
      profile: [number, number][] = [
        [r + 0.25, 0],
        [r + 0.25, 0.12],
        [r, 0.12],
      ];
    for (let k = 1; k <= courses; k++) {
      const y = (k * h) / courses;
      profile.push([r, y - 0.03], [r + 0.025, y - 0.02], [r + 0.025, y], [r, y + 0.01]);
    }
    still.lathe(
      profile,
      (_x, y) =>
        y < 0.13
          ? 0x8a8780
          : y < h / courses
            ? 0xd5d6d0
            : y > h * 0.74 && y < h * 0.84
              ? RED
              : 0xe6e8e4,
      {},
      'plaster',
      56,
    );
    // Band, roof and its rail, vents and hatch.
    still.cyl(r + 0.03, r + 0.03, 0.6, RED, 0, h * 0.79, 0, 56, 'gloss');
    still.lathe(
      [
        [r + 0.1, h - 0.02],
        [r + 0.1, h + 0.06],
        [0, h + 0.7],
      ],
      0xcfd2cd,
      {},
      'plaster',
      48,
    );
    for (let k = 0; k < 28; k++) {
      const [a, b] = [k, k + 1].map((i) => (i / 28) * Math.PI * 2) as [number, number];
      const p = (t: number, y: number) => [Math.cos(t) * r, y, Math.sin(t) * r] as const;
      still.bar(p(a, h + 0.05), p(a, h + 1.1), 0.022, YELLOW, 'gloss');
      for (const y of [0.6, 1.1]) still.bar(p(a, h + y), p(b, h + y), 0.02, YELLOW, 'gloss');
    }
    still.cyl(0.35, 0.35, 0.5, STEEL, 0, h + 0.85, 0, 14, 'metal');
    still.cyl(0.55, 0.5, 0.1, STEEL, 0, h + 1.15, 0, 14, 'metal');
    still.cyl(0.4, 0.4, 0.16, STEEL, 2.6, h + 0.5, 1, 14, 'metal');
    // The stair: a tread every 20 cm of climb round the shell.
    const treads = Math.round(h / 0.21),
      sweep = 2.2;
    const on = (t: number, out: number, y: number) =>
      [Math.cos(t) * (r + out), y, Math.sin(t) * (r + out)] as const;
    for (let k = 0; k < treads; k++) {
      const t = (k / treads) * sweep,
        y = ((k + 1) / treads) * h;
      still.in({ x: Math.cos(t) * (r + 0.42), y, z: Math.sin(t) * (r + 0.42), ry: -t }, () =>
        still.box(0.72, 0.03, 0.26, STEEL, 0, 0, 0, {}, 'metal'),
      );
      if (k % 3 === 0) still.bar(on(t, 0.76, y), on(t, 0.76, y + 1.05), 0.018, YELLOW, 'gloss');
      if (k + 1 < treads) {
        const u = ((k + 1) / treads) * sweep,
          y2 = y + h / treads;
        for (const up of [0.55, 1.05])
          still.bar(on(t, 0.76, y + up), on(u, 0.76, y2 + up), 0.018, YELLOW, 'gloss', 5);
        still.bar(on(t, 0.78, y - 0.06), on(u, 0.78, y2 - 0.06), 0.05, STEEL, 'metal', 4);
      }
    }
    // Manhole, gauge and signs by the foot of the stair.
    still.in({ ry: 0.5 }, () => {
      still.cyl(0.42, 0.42, 0.3, 0xd5d6d0, 0, 0.9, r + 0.08, 20, 'metal', { rx: Math.PI / 2 });
      still.cyl(0.5, 0.5, 0.06, STEEL, 0, 0.9, r + 0.24, 20, 'metal', { rx: Math.PI / 2 });
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        fine.cyl(
          0.026,
          0.026,
          0.06,
          DARK,
          Math.cos(a) * 0.45,
          0.9 + Math.sin(a) * 0.45,
          r + 0.28,
          6,
          'metal',
          { rx: Math.PI / 2 },
        );
      }
    });
    for (const [turn, name, draw, size] of [
      [0.62, 'flammable', flammable, [128, 128]],
      [0.9, 'jet a-1', plate('#15181a', '#ffffff', 'JET A-1'), [160, 64]],
      [1.2, `tank ${n}`, plate('#e6e8e4', '#1f3f66', `T-0${n}`), [128, 96]],
    ] as const)
      for (const back of [0, Math.PI])
        still.in({ ry: turn * 0.9 + back + 0.4 }, () =>
          print(still, name, size, (size[0] / 128) * 1, (size[1] / 128) * 1, draw, {
            y: 2.6,
            z: r + 0.06,
          }),
        );
  });
}
const flammable = (g: CanvasRenderingContext2D, w: number, h: number) => {
  fill(g, '#e6e8e4', 0, 0, w, h);
  g.save();
  g.translate(w / 2, h / 2);
  g.rotate(Math.PI / 4);
  fill(g, '#c3241b', -w * 0.34, -w * 0.34, w * 0.68, w * 0.68);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 3;
  g.strokeRect(-w * 0.3, -w * 0.3, w * 0.6, w * 0.6);
  g.restore();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(w * 0.5, h * 0.2);
  g.bezierCurveTo(w * 0.7, h * 0.4, w * 0.62, h * 0.6, w * 0.5, h * 0.6);
  g.bezierCurveTo(w * 0.36, h * 0.6, w * 0.36, h * 0.44, w * 0.44, h * 0.38);
  g.bezierCurveTo(w * 0.47, h * 0.42, w * 0.5, h * 0.36, w * 0.5, h * 0.2);
  g.fill();
  write(g, '3', w / 2, h * 0.75, h * 0.18, '#ffffff');
};
/** A pipe along points, with a flanged joint and a cradle every few meters. */
export function pipe(
  { still, fine }: Kits,
  points: readonly (readonly [number, number, number])[],
  r: number,
  color: number,
) {
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    still.bar(a, b, r, color, 'gloss', 14);
    still.ball(r * 1.02, color, ...b, 'gloss');
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      flat = Math.abs(b[1] - a[1]) < 0.01;
    for (let s = 1.6; s < long - 0.4; s += 3.2) {
      const at = (d: number) =>
        [0, 1, 2].map((k) => a[k]! + ((b[k]! - a[k]!) * d) / long) as [number, number, number];
      still.bar(at(s), at(s + 0.1), r * 1.6, STEEL, 'metal', 14);
      const [x, y, z] = at(s + 1.2);
      if (flat && s + 1.2 < long) {
        still.box(r * 3, 0.06, r * 3, STEEL, x, 0.03, z, {}, 'metal');
        still.bar([x, 0, z], [x, y - r, z], r * 0.4, STEEL, 'metal');
        fine.box(r * 2.6, 0.03, r * 2.6, STEEL, x, y - r, z, {}, 'metal');
      }
    }
  }
}
/** A gate valve on a pipe that runs along x: bonnet, spindle and handwheel. */
export function valve(
  { still, fine }: Kits,
  x: number,
  y: number,
  z: number,
  r: number,
  turned = false,
) {
  still.in({ x, y, z, ry: turned ? Math.PI / 2 : 0 }, () => {
    still.cyl(r * 1.5, r * 1.5, r * 2.4, 0x4a6a8a, 0, 0, 0, 14, 'gloss', { rz: Math.PI / 2 });
    for (const s of [-1, 1])
      still.cyl(r * 1.9, r * 1.9, 0.04, STEEL, s * r * 1.3, 0, 0, 14, 'metal', { rz: Math.PI / 2 });
    still.cyl(r * 0.7, r * 1.1, r * 1.8, 0x4a6a8a, 0, r * 1.7, 0, 12, 'gloss');
    still.bar([0, r * 2, 0], [0, r * 4.6, 0], 0.018, STEEL, 'metal');
    fine.ring(r * 1.6, 0.02, RED, { y: r * 4.2 }, 'gloss', Math.PI * 2, 20);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      fine.bar(
        [0, r * 4.2, 0],
        [Math.cos(a) * r * 1.6, r * 4.2, Math.sin(a) * r * 1.6],
        0.012,
        RED,
        'gloss',
      );
    }
  });
}
/** The pump house without a house: motor, volute, filter and its panel, 2 by 3 m. */
export function pumpSkid({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    still.box(2, 0.16, 3, 0x6b7378, 0, 0.08, 0, {}, 'metal');
    for (const z of [-0.75, 0.55]) {
      still.cyl(0.26, 0.26, 0.8, 0x2f6fae, -0.45, 0.56, z, 18, 'gloss', { rz: Math.PI / 2 });
      for (let k = 0; k < 14; k++)
        fine.in({ x: -0.45, y: 0.56, z, rx: (k / 14) * Math.PI * 2 }, () =>
          fine.box(0.66, 0.045, 0.012, 0x2f6fae, 0, 0.275, 0, {}, 'gloss'),
        );
      still.box(0.24, 0.18, 0.2, 0x26323a, -0.45, 0.88, z, {}, 'gloss');
      still.bar([-0.05, 0.56, z], [0.35, 0.56, z], 0.05, STEEL, 'metal', 10);
      fine.box(0.3, 0.24, 0.26, YELLOW, 0.1, 0.56, z, {}, 'gloss');
      still.cyl(0.32, 0.32, 0.22, 0x9a3a2c, 0.5, 0.56, z, 20, 'gloss', { rz: Math.PI / 2 });
      still.bar([0.5, 0.75, z], [0.5, 1.3, z], 0.09, STEEL, 'metal', 12);
      still.box(0.8, 0.2, 0.3, DARK, -0.45, 0.24, z, {}, 'metal');
    }
    still.bar([0.5, 1.3, -1.4], [0.5, 1.3, 1.4], 0.11, STEEL, 'metal', 14);
    still.lathe(
      [
        [0, 0.2],
        [0.24, 0.2],
        [0.26, 0.3],
        [0.26, 1.3],
        [0.18, 1.5],
        [0, 1.55],
      ],
      0xe6e8e4,
      { x: 0.45, z: -0.1 },
      'gloss',
      20,
    );
    for (const [z, y] of [
      [-1.1, 1.52],
      [0.9, 1.52],
    ] as const) {
      fine.bar([0.5, 1.38, z], [0.5, y, z], 0.014, STEEL, 'metal');
      fine.cyl(0.075, 0.075, 0.04, BLACK, 0.5, y + 0.06, z, 18, 'gloss', { rz: Math.PI / 2 });
      print(fine, 'dial', [64, 64], 0.13, 0.13, dial, {
        x: 0.522,
        y: y + 0.06,
        z,
        ry: Math.PI / 2,
      });
    }
    still.in({ x: -0.8, z: -0.1, ry: -Math.PI / 2 }, () => {
      soft(still, 0.7, 1.5, 0.3, 0.02, 0xc9cfd1, { y: 0.98 });
      for (let k = 0; k < 6; k++)
        fine.cyl(
          0.028,
          0.028,
          0.03,
          [0x3dcf6a, 0xc3241b, 0xe0a51f][k % 3]!,
          -0.18 + (k % 3) * 0.18,
          1.42 - Math.floor(k / 3) * 0.14,
          0.16,
          10,
          'gloss',
          { rx: Math.PI / 2 },
        );
      print(
        fine,
        'high voltage',
        [128, 64],
        0.44,
        0.22,
        plate('#f3c02b', '#15181a', 'DANGER', '415 V'),
        { y: 0.86, z: 0.153 },
      );
      fine.box(0.03, 0.2, 0.03, DARK, 0.27, 1, 0.16, {}, 'metal');
    });
  });
}
const dial = (g: CanvasRenderingContext2D, w: number) => {
  fill(g, '#f4f1e6', 0, 0, w, w);
  g.strokeStyle = '#15181a';
  g.lineWidth = 2;
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI * 0.75 + (k / 8) * Math.PI * 1.5;
    g.beginPath();
    g.moveTo(w / 2 + Math.cos(a) * w * 0.32, w / 2 + Math.sin(a) * w * 0.32);
    g.lineTo(w / 2 + Math.cos(a) * w * 0.42, w / 2 + Math.sin(a) * w * 0.42);
    g.stroke();
  }
  g.strokeStyle = '#c3241b';
  g.beginPath();
  g.moveTo(w / 2, w / 2);
  g.lineTo(w * 0.72, w * 0.3);
  g.stroke();
};

// ----- cargo ---------------------------------------------------------------------------------

/** A twelve-meter container along z, its foot at its place: ribbed walls, real doors at +z. */
export function container(
  { still, fine }: Kits,
  at: Place,
  color: number,
  line: string,
  n: number,
) {
  const w = 2.44,
    h = 2.6,
    l = 12;
  const dark = new THREE.Color(color).multiplyScalar(0.72).getHex();
  still.in(at, () => {
    for (const s of [-1, 1]) {
      sheet(
        still,
        l - 0.3,
        h - 0.3,
        color,
        { x: s * (w / 2 - 0.05), y: 0.15, ry: (s * Math.PI) / 2 },
        { pitch: 0.3, deep: 0.04, dirt: 0.8 },
      );
      for (const y of [0.08, h - 0.07])
        still.box(0.12, 0.16, l, dark, s * (w / 2 - 0.05), y, 0, {}, 'metal');
      for (const z of [-1, 1]) {
        still.box(0.16, h, 0.16, dark, s * (w / 2 - 0.07), h / 2, z * (l / 2 - 0.08), {}, 'metal');
        for (const y of [0.06, h - 0.06])
          still.box(
            0.18,
            0.13,
            0.19,
            STEEL,
            s * (w / 2 - 0.08),
            y,
            z * (l / 2 - 0.085),
            {},
            'metal',
          );
      }
      print(
        still,
        `line ${line}`,
        [384, 96],
        4.6,
        1.15,
        (g, pw, ph) => {
          write(g, line, pw / 2, ph * 0.54, ph * 0.8, '#f1efe6', { room: pw * 0.96 });
        },
        { x: s * (w / 2 + 0.004), y: 1.45, z: s * -2.6, ry: (s * Math.PI) / 2 },
      );
    }
    still.box(w - 0.1, 0.06, l - 0.1, color, 0, h - 0.07, 0, {}, 'metal');
    for (let k = 0; k < 20; k++)
      still.box(w - 0.3, 0.02, 0.3, dark, 0, h - 0.035, -l / 2 + 0.6 + k * 0.57, {}, 'metal');
    still.in({ z: -l / 2 + 0.05, ry: Math.PI }, () =>
      sheet(still, w - 0.3, h - 0.3, color, { y: 0.15 }, { pitch: 0.3, deep: 0.04, dirt: 0.8 }),
    );
    // Doors: two leaves, four locking bars with their cams and handles, the number and plates.
    still.in({ z: l / 2 - 0.05 }, () => {
      for (const y of [0.08, h - 0.07]) still.box(w, 0.16, 0.12, dark, 0, y, 0, {}, 'metal');
      for (const s of [-1, 1]) {
        still.box(w / 2 - 0.2, h - 0.34, 0.05, color, s * (w / 4 - 0.08), h / 2, 0, {}, 'metal');
        for (const y of [0.6, 1.3, 2])
          fine.box(w / 2 - 0.3, 0.28, 0.02, dark, s * (w / 4 - 0.08), y, 0.03, {}, 'metal');
        for (const x of [0.28, 0.74]) {
          fine.bar([s * x, 0.12, 0.08], [s * x, h - 0.12, 0.08], 0.02, STEEL, 'metal', 8);
          for (const y of [0.2, 0.9, 1.8, h - 0.2])
            fine.box(0.09, 0.07, 0.06, STEEL, s * x, y, 0.06, {}, 'metal');
          fine.box(0.34, 0.035, 0.025, STEEL, s * x + 0.12, 1.12, 0.115, {}, 'metal');
        }
        for (const y of [0.35, 1, 1.65, 2.3])
          fine.box(0.12, 0.1, 0.07, dark, s * (w / 2 - 0.17), y, 0.05, {}, 'metal');
      }
      fine.box(0.02, h - 0.34, 0.02, RUBBER, 0, h / 2, 0.035);
      print(
        fine,
        `box ${n}`,
        [192, 96],
        0.78,
        0.39,
        (g, pw, ph) => {
          fill(g, `#${dark.toString(16).padStart(6, '0')}`, 0, 0, pw, ph);
          write(g, `BCIU ${401726 + n * 1391}`, pw / 2, ph * 0.26, 24, '#f1efe6', {
            room: pw * 0.94,
          });
          write(g, 'MAX 30,480 KG', pw / 2, ph * 0.58, 16, '#f1efe6');
          write(g, 'TARE 3,780 KG', pw / 2, ph * 0.8, 16, '#f1efe6');
        },
        { x: 0.54, y: 2.02, z: 0.045 },
      );
    });
  });
}
/** The crane over the yard: legs at ±`half` along x on their bogies, 12 m high. */
export function gantry({ still, fine }: Kits, at: Place, half: number, trolleyAt: number) {
  still.in(at, () => {
    for (const s of [-1, 1]) {
      const x = s * half;
      for (const z of [-5, 5]) {
        soft(still, 0.8, 10.6, 0.8, 0.05, YELLOW, { x, y: 6.3, z });
        still.box(1, 0.7, 1.9, 0xb98618, x, 0.85, z, {}, 'gloss');
        for (const dz of [-0.55, 0.55]) wheel(still, 0.36, 0.2, { x, z: z + dz, ry: 0 }, DARK);
        for (const dz of [-0.975, 0.975])
          hazard(fine, 0.9, 0.3, { x, y: 0.85, z: z + dz * 1.005, ry: dz > 0 ? 0 : Math.PI });
      }
      soft(still, 0.7, 0.8, 11, 0.04, YELLOW, { x, y: 11.6 });
      still.box(0.4, 0.5, 9.4, YELLOW, x, 2.1, 0, {}, 'gloss');
      still.bar([x, 2.3, -4.7], [x, 11.3, 0], 0.13, YELLOW, 'gloss', 8);
      still.bar([x, 2.3, 4.7], [x, 11.3, 0], 0.13, YELLOW, 'gloss', 8);
      // Rail it runs on, a ladder up one leg.
      still.box(0.12, 0.12, 24, STEEL, x, 0.06, 0, {}, 'metal');
    }
    for (let k = 0; k < 34; k++)
      fine.box(0.03, 0.03, 0.5, STEEL, -half - 0.5, 1 + k * 0.31, -5, {}, 'metal');
    for (const z of [-5.26, -4.74])
      fine.bar([-half - 0.5, 0.8, z], [-half - 0.5, 12.6, z], 0.025, STEEL, 'metal');
    // The bridge: two box girders laced together, with a walkway.
    for (const z of [-0.95, 0.95]) {
      soft(still, half * 2 + 3, 1.1, 0.42, 0.04, YELLOW, { y: 12.4, z });
      still.box(half * 2 + 3, 0.06, 0.09, STEEL, 0, 12.98, z, {}, 'metal');
    }
    for (let x = -half; x < half; x += 2.4) {
      still.box(0.14, 0.14, 1.6, YELLOW, x, 12, 0, {}, 'gloss');
      still.bar([x, 12, -0.8], [x + 2.4, 12, 0.8], 0.05, YELLOW, 'gloss');
    }
    still.box(half * 2 + 2.4, 0.05, 0.8, STEEL, 0, 12.1, -1.6, {}, 'metal');
    rail(
      still,
      [
        [-half - 1.2, 12.1, -1.98],
        [half + 1.2, 12.1, -1.98],
      ],
      YELLOW,
    );
    print(
      still,
      'gantry',
      [512, 72],
      7,
      0.98,
      plate('rgba(0,0,0,0)', '#17191b', 'SAFE LOAD 40 t'),
      {
        y: 12.4,
        z: 1.165,
      },
    );
    // Trolley, hoist, ropes and spreader; the driver's cab slung underneath.
    still.in({ x: trolleyAt }, () => {
      soft(still, 2.6, 0.7, 2.5, 0.05, RED, { y: 13.4 });
      still.cyl(0.4, 0.4, 1.7, DARK, 0, 13.95, 0, 18, 'metal', { rx: Math.PI / 2 });
      soft(still, 0.7, 0.6, 0.6, 0.05, 0x2f6fae, { x: 0.95, y: 14 });
      for (const x of [-0.8, 0.8])
        for (const z of [-0.5, 0.5])
          still.bar([x, 8.1, z], [x * 0.7, 13.1, z], 0.02, BLACK, 'matt');
      still.box(2.2, 0.35, 1.3, RED, 0, 7.95, 0, {}, 'gloss');
      still.box(0.4, 0.3, 11.6, YELLOW, 0, 7.6, 0, {}, 'gloss');
      for (const z of [-5.8, 5.8]) {
        still.box(2.4, 0.26, 0.3, YELLOW, 0, 7.6, z, {}, 'gloss');
        for (const x of [-1.15, 1.15]) still.box(0.16, 0.3, 0.16, STEEL, x, 7.4, z, {}, 'metal');
      }
      soft(still, 1.5, 1.8, 1.5, 0.06, WHITE, { x: 2.5, y: 11, z: 1.9 });
      still.box(1.3, 1, 1.54, 0x26323a, 2.5, 11.15, 1.9, {}, 'china');
      still.box(1.54, 1, 1.3, 0x26323a, 2.5, 11.15, 1.9, {}, 'china');
      still.bar([2.5, 11.9, 1.9], [2.5, 12.6, 1.2], 0.06, DARK, 'metal');
    });
  });
}

// ----- on the ground ---------------------------------------------------------------------------

/** An air freight container on its dolly, 3.2 m along z, one top corner cut to fit a hold. */
export function freight({ still, fine }: Kits, at: Place, n: number) {
  still.in(at, () => {
    // The dolly: a frame of rollers on four wheels, its tow bar folded up.
    still.box(2.4, 0.12, 3.1, YELLOW, 0, 0.42, 0, {}, 'metal');
    for (const x of [-0.95, 0.95]) for (const z of [-1.1, 1.1]) wheel(still, 0.2, 0.16, { x, z });
    for (let k = -5; k <= 5; k++)
      fine.cyl(0.035, 0.035, 2.3, STEEL, 0, 0.5, k * 0.28, 8, 'metal', { rz: Math.PI / 2 });
    fine.bar([0, 0.42, 1.55], [0, 1.2, 1.72], 0.035, YELLOW, 'metal', 8);
    fine.bar([-0.14, 1.2, 1.72], [0.14, 1.2, 1.72], 0.025, DARK, 'metal', 8);
    const outline = [
      [-1.52, 0.54],
      [-1.52, 2.2],
      [1.02, 2.2],
      [1.55, 1.62],
      [1.55, 0.54],
    ] as const;
    extrude(still, outline, 2.36, 0xaab2b6, {}, 'metal');
    still.box(2.46, 0.07, 3.16, 0x7b858a, 0, 0.55, 0, {}, 'metal');
    // Edge rails all round, and riveted ribs down the sides.
    for (const x of [-1.19, 1.19])
      for (let k = 0; k < outline.length; k++) {
        const [z0, y0] = outline[k]!,
          [z1, y1] = outline[(k + 1) % outline.length]!;
        still.bar([x, y0, z0], [x, y1, z1], 0.035, STEEL, 'metal', 6);
      }
    for (const z of [-1.0, -0.45, 0.1, 0.65])
      still.box(0.04, 1.56, 0.05, STEEL, -1.19, 1.37, z, {}, 'metal');
    // The door side: a tarpaulin strapped down over the opening.
    still.box(0.03, 1.5, 2.3, n % 2 ? 0x2a5078 : 0x35604a, 1.19, 1.36, -0.25, {}, 'cloth');
    for (const z of [-1.2, -0.72, -0.25, 0.22, 0.7]) {
      fine.box(0.02, 1.52, 0.05, 0xd8d2c2, 1.215, 1.36, z, {}, 'cloth');
      soft(fine, 0.03, 0.09, 0.08, 0.008, STEEL, { x: 1.23, y: 0.82, z }, 'metal');
    }
    for (const y of [0.95, 1.75]) fine.box(0.02, 0.05, 2.3, 0xd8d2c2, 1.22, y, -0.25, {}, 'cloth');
    print(
      still,
      `freight ${n % 3}`,
      [320, 96],
      1.5,
      0.45,
      plate('rgba(0,0,0,0)', '#1f3f66', 'SOLAIR CARGO', `AKE ${2041 + (n % 3) * 317} SO`),
      { x: 0, y: 1.72, z: -1.535, ry: Math.PI },
    );
  });
}
/** Cartons stacked on an aircraft pallet under a net, low enough to shoot over. */
export function netted({ still, fine }: Kits, at: Place, n: number) {
  const card = [0xa98557, 0xb8946a, 0x97754a, 0xc2a57c];
  still.in(at, () => {
    for (const x of [-0.9, 0, 0.9]) still.box(0.12, 0.12, 3.1, 0x8d6f49, x, 0.06, 0, {}, 'wood');
    still.box(2.5, 0.05, 3.2, STEEL, 0, 0.145, 0, {}, 'metal');
    const tops: number[] = [];
    for (let i = 0; i < 3; i++)
      for (let k = 0; k < 4; k++) {
        const high = 0.5 + ((i * 5 + k * 3 + n) % 3) * 0.05,
          x = (i - 1) * 0.76,
          z = (k - 1.5) * 0.76;
        soft(still, 0.74, 0.5, 0.74, 0.015, card[(i + k + n) % 4]!, { x, y: 0.42, z }, 'matt');
        soft(
          still,
          0.74,
          high,
          0.74,
          0.015,
          card[(i * 3 + k + n) % 4]!,
          {
            x: x + 0.008 * (k - 1),
            y: 0.67 + high / 2,
            z,
            ry: ((i + k) % 3) * 0.02 - 0.02,
          },
          'matt',
        );
        tops.push(0.67 + high);
        for (const y of [0.42, 0.67 + high / 2])
          if (i !== 1) fine.box(0.01, 0.03, 0.3, 0xd9cda8, (i - 1) * 1.14, y, z, {}, 'gloss');
        fine.box(0.09, 0.006, 0.74, 0xd9cda8, x, 0.672 + high, z, {}, 'gloss');
      }
    // The net, drawn tight over the top and hooked to the pallet's edge.
    const top = Math.max(...tops) + 0.015;
    for (let k = -3; k <= 3; k++) {
      const z = k * 0.5,
        x = k * 0.38;
      for (const s of [-1, 1]) {
        fine.bar([s * 1.17, top, z], [s * 1.22, 0.18, z], 0.012, 0xe0b23a, 'cloth', 4);
        fine.bar([x, top, s * 1.55], [x, 0.18, s * 1.58], 0.012, 0xe0b23a, 'cloth', 4);
      }
      fine.bar([-1.17, top, z], [1.17, top, z], 0.012, 0xe0b23a, 'cloth', 4);
      fine.bar([x, top, -1.55], [x, top, 1.55], 0.012, 0xe0b23a, 'cloth', 4);
    }
    for (const y of [0.45, 0.8])
      for (const s of [-1, 1]) {
        fine.bar([s * 1.2, y, -1.56], [s * 1.2, y, 1.56], 0.012, 0xe0b23a, 'cloth', 4);
        fine.bar([-1.2, y, s * 1.57], [1.2, y, s * 1.57], 0.012, 0xe0b23a, 'cloth', 4);
      }
  });
}
/** A baggage tractor facing -z. */
export function tug({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    extrude(
      still,
      [
        [-1.3, 0.35],
        [-1.3, 0.92],
        [-1.2, 1],
        [-0.35, 1.06],
        [-0.2, 0.62],
        [0.5, 0.62],
        [0.55, 0.95],
        [1.25, 0.9],
        [1.3, 0.82],
        [1.3, 0.35],
      ],
      1.4,
      YELLOW,
      {},
      'gloss',
    );
    still.box(1.46, 0.2, 2.7, DARK, 0, 0.38, 0, {}, 'metal');
    for (const x of [-0.62, 0.62])
      for (const z of [-0.85, 0.85]) wheel(still, 0.3, 0.2, { x: x * 1.08, z });
    soft(still, 0.5, 0.12, 0.45, 0.04, BLACK, { x: -0.3, y: 0.76, z: 0.2 }, 'cloth');
    soft(still, 0.5, 0.45, 0.1, 0.04, BLACK, { x: -0.3, y: 1.02, z: 0.42 }, 'cloth');
    for (const x of [-0.64, 0.64]) {
      still.bar([x, 0.9, 0.62], [x, 2, 0.55], 0.03, DARK, 'metal');
      still.bar([x, 1.02, -0.36], [x, 2, -0.16], 0.03, DARK, 'metal');
    }
    soft(still, 1.42, 0.06, 0.95, 0.02, WHITE, { y: 2.02, z: 0.2 });
    fine.bar([-0.3, 0.95, -0.4], [-0.3, 1.2, -0.16], 0.02, BLACK, 'matt');
    fine.ring(0.17, 0.016, BLACK, { x: -0.3, y: 1.21, z: -0.15, rx: 0.8 }, 'matt', Math.PI * 2, 18);
    for (const x of [-0.5, 0.5]) {
      fine.cyl(0.09, 0.09, 0.04, 0xf2efe2, x, 0.74, -1.31, 14, 'china', { rx: Math.PI / 2 });
      fine.box(0.12, 0.08, 0.02, 0xc3241b, x, 0.7, 1.31, {}, 'gloss');
    }
    fine.cyl(0.07, 0.08, 0.12, 0xf08a1c, 0, 2.11, 0.2, 12, 'glow');
    hazard(fine, 1.36, 0.14, { y: 0.4, z: -1.36, ry: Math.PI });
    print(fine, 'tug', [96, 48], 0.44, 0.22, plate('#e0a51f', '#15181a', 'GSE 07'), {
      x: 0.703,
      y: 0.74,
      z: -0.8,
      ry: Math.PI / 2,
    });
    still.cyl(0.04, 0.04, 0.24, STEEL, 0, 0.42, 1.4, 8, 'metal');
  });
}
/** A baggage cart with its curtains tied back, along z. */
export function cart({ still, fine }: Kits, at: Place, n: number) {
  const colors = [0x8c2f3a, 0x2f5f8a, 0x3f6b52, 0x23262a, 0xb98a2e, 0x6a4a78];
  still.in(at, () => {
    still.box(1.6, 0.12, 2.8, 0x6b7378, 0, 0.56, 0, {}, 'metal');
    for (const x of [-0.6, 0.6]) for (const z of [-0.95, 0.95]) wheel(still, 0.22, 0.14, { x, z });
    for (const x of [-0.76, 0.76])
      for (const z of [-1.36, 1.36]) still.bar([x, 0.6, z], [x, 2, z], 0.03, STEEL, 'metal');
    extrude(
      still,
      [
        [-1.45, 2],
        [-1.45, 2.05],
        [0, 2.18],
        [1.45, 2.05],
        [1.45, 2],
      ],
      1.7,
      NAVY,
      {},
      'gloss',
    );
    for (const z of [-1.38, 1.38]) still.box(1.52, 1.4, 0.02, 0x2a5078, 0, 1.3, z, {}, 'cloth');
    // The curtains, bunched at the corners.
    for (const x of [-0.78, 0.78])
      for (const z of [-1.2, 1.2])
        for (let k = 0; k < 3; k++)
          fine.cyl(0.045, 0.06, 1.36, 0x2a5078, x, 1.3, z - Math.sign(z) * k * 0.08, 8, 'cloth');
    for (let k = 0; k < 6; k++) {
      const color = colors[(k + n * 2) % 6]!,
        x = -0.38 + (k % 2) * 0.75,
        z = -0.85 + Math.floor(k / 2) * 0.8;
      if ((k + n) % 4 === 3) holdall(fine, color, { x, y: 0.62, z, ry: 0.4 });
      else suitcase(fine, color, { x: x - 0.33, y: 0.76, z, rz: -Math.PI / 2, ry: k * 0.09 });
    }
    for (let k = 0; k < 3; k++)
      suitcase(fine, colors[(k * 2 + n) % 6]!, {
        x: -0.55,
        y: 1.03,
        z: -0.75 + k * 0.75,
        rz: -Math.PI / 2,
        ry: 0.12,
      });
    still.bar([0, 0.5, -1.4], [0, 0.42, -2.2], 0.03, STEEL, 'metal');
  });
}
/** The truck with the stairs: its cab faces +z, the steps climb over it toward -z… and back. */
export function stairTruck({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    soft(still, 2.3, 0.4, 3.2, 0.05, DARK, { y: 0.62 }, 'metal');
    extrude(
      still,
      [
        [1.5, 0.7],
        [1.5, 1.15],
        [1.3, 1.3],
        [0.95, 2.05],
        [-0.2, 2.1],
        [-0.25, 0.7],
      ],
      2.2,
      WHITE,
      {},
      'gloss',
    );
    extrude(
      still,
      [
        [1.31, 1.32],
        [0.97, 2],
        [0.9, 2],
        [1.24, 1.32],
      ],
      1.9,
      0x26323a,
      { z: 0.012, y: 0.004 },
      'china',
    );
    for (const x of [-1.105, 1.105])
      still.box(0.02, 0.56, 0.9, 0x26323a, x, 1.65, 0.4, {}, 'china');
    for (const x of [-0.95, 0.95]) for (const z of [-1, 1]) wheel(still, 0.38, 0.26, { x, z });
    for (const x of [-0.8, 0.8]) fine.box(0.3, 0.16, 0.03, 0xf2efe2, x, 0.95, 1.5, {}, 'china');
    fine.box(1, 0.12, 0.03, BLACK, 0, 0.93, 1.5, {}, 'metal');
    fine.cyl(0.07, 0.08, 0.12, 0xf08a1c, 0, 2.16, 0.3, 12, 'glow');
    for (const x of [-1.106, 1.106])
      print(still, 'stairs', [192, 48], 1.1, 0.27, plate('#e9ecec', '#1f3f66', 'SOLAIR STEPS'), {
        x,
        y: 0.98,
        z: 0.6,
        ry: Math.sign(x) * (Math.PI / 2),
      });
  });
}
/** A refueller, 9 m long, its cab toward +z. */
export function bowser({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    still.box(1, 0.26, 8.6, DARK, 0, 0.78, 0, {}, 'metal');
    for (const [z, twin] of [
      [3.1, 0],
      [-1.6, 1],
      [-2.9, 1],
    ] as const)
      for (const s of [-1, 1])
        wheel(still, 0.5, twin ? 0.5 : 0.3, { x: s * (twin ? 0.95 : 1.05), z });
    // Cab.
    extrude(
      still,
      [
        [4.45, 0.6],
        [4.5, 1.6],
        [4.3, 2.7],
        [4.1, 2.85],
        [2.5, 2.85],
        [2.45, 0.6],
      ],
      2.4,
      WHITE,
      {},
      'gloss',
    );
    extrude(
      still,
      [
        [4.5, 1.72],
        [4.33, 2.6],
        [4.26, 2.6],
        [4.42, 1.72],
      ],
      2.1,
      0x26323a,
      { z: 0.02 },
      'china',
    );
    for (const x of [-1.21, 1.21]) {
      still.box(0.02, 0.8, 1, 0x26323a, x, 2.15, 3.5, {}, 'china');
      fine.box(0.02, 1.9, 0.012, 0xb9c0c4, x, 1.7, 2.92, {}, 'metal');
      fine.box(0.05, 0.03, 0.2, BLACK, x * 1.01, 1.6, 3.05, {}, 'gloss');
      soft(fine, 0.1, 0.42, 0.2, 0.03, BLACK, { x: x * 1.16, y: 2.25, z: 4.2 });
    }
    soft(still, 2.44, 0.4, 0.3, 0.05, DARK, { y: 0.75, z: 4.45 }, 'metal');
    for (const x of [-0.85, 0.85]) fine.box(0.42, 0.2, 0.03, 0xf2efe2, x, 1.12, 4.49, {}, 'china');
    for (let k = 0; k < 4; k++)
      fine.box(1, 0.04, 0.03, DARK, 0, 1.05 + k * 0.09, 4.49, {}, 'metal');
    // Tank: an oval drum with its bands and walkway.
    const oval = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2;
      return new THREE.Vector2(Math.cos(a) * 1.2, Math.sin(a) * 0.88);
    });
    const body = new THREE.ExtrudeGeometry(new THREE.Shape(oval), {
      depth: 6,
      bevelEnabled: true,
      bevelSize: 0.1,
      bevelThickness: 0.14,
      bevelSegments: 2,
      curveSegments: 1,
    }).translate(0, 0, -3);
    still.add(body, 0xe2e5e3, { y: 1.95, z: -1.05 }, 'gloss');
    for (const z of [-3.2, -1.1, 1])
      still.add(body, STEEL, { y: 1.95, z, sx: 1.015, sy: 1.02, sz: 0.012 }, 'metal');
    still.box(0.9, 0.05, 5.6, DARK, 0, 2.96, -1.05, {}, 'metal');
    for (const z of [-2.6, -1, 0.6]) fine.cyl(0.25, 0.25, 0.12, STEEL, 0, 3.03, z, 14, 'metal');
    rail(
      still,
      [
        [-0.55, 2.95, -3.8],
        [-0.55, 2.95, 1.7],
      ],
      STEEL,
      0.6,
    );
    for (const s of [-1, 1]) {
      print(
        still,
        'bowser',
        [384, 80],
        3.8,
        0.8,
        plate('#c3241b', '#ffffff', 'JET A-1  FLAMMABLE'),
        { x: s * 1.312, y: 1.95, z: -1.1, ry: (s * Math.PI) / 2 },
      );
      still.box(0.3, 0.7, 1.7, 0xc9cfd1, s * 0.98, 0.98, 0.6, {}, 'metal');
    }
    // Hose reel and meter at the side.
    still.cyl(0.32, 0.32, 0.4, BLACK, 0.98, 0.98, 1.85, 18, 'matt', { rz: Math.PI / 2 });
    for (const x of [0.76, 1.2])
      still.cyl(0.4, 0.4, 0.03, RED, x, 0.98, 1.85, 18, 'gloss', { rz: Math.PI / 2 });
    extinguisher(fine, { x: -1.14, y: 0.8, z: 1.8, ry: -Math.PI / 2 });
    hazard(still, 2.2, 0.22, { y: 0.8, z: -4.34, ry: Math.PI });
  });
}
export function cone(kit: Kit, at: Place) {
  kit.in(at, () => {
    soft(kit, 0.44, 0.05, 0.44, 0.015, 0xd9541e, { y: 0.025 }, 'matt');
    kit.lathe(
      [
        [0.17, 0.05],
        [0.028, 0.74],
        [0, 0.745],
      ],
      (_x, y) => (y > 0.42 && y < 0.6 ? 0xf4f2ea : 0xe0561d),
      {},
      'matt',
      16,
    );
    kit.cyl(0.103, 0.128, 0.12, 0xf4f2ea, 0, 0.32, 0, 16, 'gloss');
    kit.cyl(0.062, 0.082, 0.1, 0xf4f2ea, 0, 0.54, 0, 16, 'gloss');
  });
}
/** A floodlight mast, 18 m high, its lamps turned to `facing` along x. */
export function mast({ still }: Kits, at: Place, facing: 1 | -1) {
  still.in(at, () => {
    still.lathe(
      [
        [0.42, 0],
        [0.42, 0.06],
        [0.24, 0.1],
        [0.2, 0.9],
        [0.11, 18],
        [0, 18],
      ],
      0x8f989d,
      {},
      'metal',
      12,
    );
    still.box(0.14, 0.14, 5, 0x8f989d, 0, 17.6, 0, {}, 'metal');
    still.box(0.9, 0.05, 4.8, STEEL, 0, 17.2, 0, {}, 'metal');
    for (const k of [-2, -0.7, 0.7, 2])
      still.in({ x: facing * 0.25, y: 17.95, z: k, rz: facing * -0.5 }, () => {
        soft(still, 0.3, 0.62, 0.84, 0.05, DARK, {}, 'metal');
        still.box(0.02, 0.5, 0.72, 0xfff2cf, facing * 0.155, 0, 0, {}, 'glow');
        for (let i = -2; i <= 2; i++)
          still.box(0.08, 0.5, 0.012, STEEL, facing * -0.17, 0, i * 0.15, {}, 'metal');
      });
  });
}
/** The guard's box at a gate, 2.2 m square: glazed on every side, somebody's chair inside. */
export function gatehouse({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    still.box(2.4, 0.12, 2.4, 0x8f8d86, 0, 0.06, 0, {}, 'stone');
    for (const [x, z, ry] of [
      [0, 1.06, 0],
      [0, -1.06, Math.PI],
      [1.06, 0, Math.PI / 2],
      [-1.06, 0, -Math.PI / 2],
    ] as const)
      still.in({ x, z, ry }, () => {
        still.box(2.2, 1.05, 0.08, WHITE, 0, 0.6, 0, {}, 'gloss');
        still.box(2.2, 0.16, 0.085, NAVY, 0, 0.9, 0.004, {}, 'gloss');
        still.box(2.2, 0.35, 0.08, WHITE, 0, 2.62, 0, {}, 'gloss');
        for (const w of [-1.04, 0, 1.04]) still.box(0.07, 1.4, 0.09, DARK, w, 1.8, 0, {}, 'metal');
        for (const y of [1.14, 2.44]) still.box(2.2, 0.06, 0.12, DARK, 0, y, 0, {}, 'metal');
      });
    soft(still, 3, 0.16, 3, 0.04, NAVY, { y: 2.9 });
    still.box(2.1, 0.03, 2.1, 0xfff0d0, 0, 2.79, 0, {}, 'glow');
    soft(still, 0.7, 0.4, 0.6, 0.04, STEEL, { x: 0.4, y: 3.16, z: 0.3 }, 'metal');
    soft(fine, 1.9, 0.05, 0.6, 0.015, 0x9a7a52, { y: 1.02, z: 0.7 }, 'wood');
    soft(fine, 0.42, 0.26, 0.03, 0.01, BLACK, { x: 0.3, y: 1.26, z: 0.72, ry: Math.PI });
    fine.box(0.38, 0.22, 0.004, 0x8fc3df, 0.3, 1.26, 0.7, {}, 'screen');
    soft(fine, 0.44, 0.08, 0.42, 0.03, 0x2b3036, { y: 0.6 }, 'cloth');
    soft(fine, 0.44, 0.5, 0.06, 0.03, 0x2b3036, { y: 0.96, z: -0.22 }, 'cloth');
    fine.bar([0, 0.12, 0], [0, 0.6, 0], 0.03, STEEL, 'metal');
    fine.cyl(0.04, 0.036, 0.1, 0xc3241b, -0.4, 1.1, 0.75, 12, 'china');
    for (const ry of [Math.PI / 2, -Math.PI / 2])
      print(fine, 'security', [192, 48], 1.1, 0.27, plate('rgba(0,0,0,0)', '#1f3f66', 'SECURITY'), {
        x: Math.sign(ry) * 1.105,
        y: 0.5,
        ry,
      });
  });
}
/** A barrier, its arm lifted, turning about x at its cabinet; the arm would lie toward +z. */
export function barrier({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    soft(still, 0.42, 1.1, 0.42, 0.04, YELLOW, { y: 0.55 });
    fine.box(0.24, 0.3, 0.01, DARK, 0, 0.6, 0.212, {}, 'metal');
    still.cyl(0.1, 0.1, 0.5, DARK, 0.1, 1.05, 0, 14, 'metal', { rz: Math.PI / 2 });
    still.box(0.12, 0.7, 0.2, DARK, 0.3, 0.8, 0, {}, 'metal');
    for (let k = 0; k < 12; k++)
      still.box(0.07, 0.56, 0.13, k % 2 ? 0xc3241b : 0xf2f1ea, 0.3, 1.4 + k * 0.56, 0, {}, 'gloss');
    still.cyl(0.07, 0.07, 0.1, 0xc3241b, 0, 1.15, 0, 12, 'glow');
  });
}
/** The top of the control tower: canted glass all round, the consoles behind it; floor at its place. */
export function towerCab(
  { still, fine }: Kits,
  at: Place,
  glass: (turn: number, wide: number) => void,
) {
  const low = 5,
    high = 5.7,
    sill = 1.35,
    head = 4.3;
  still.in(at, () => {
    for (let k = 0; k < 4; k++) {
      const ry = (k * Math.PI) / 2;
      still.in({ ry }, () => {
        still.box(low * 2 + 0.3, sill, 0.24, WHITE, 0, sill / 2, low, {}, 'gloss');
        still.box(low * 2 + 0.4, 0.1, 0.5, DARK, 0, sill, low, {}, 'metal');
        // Mullions lean out with the glass.
        for (let i = 0; i <= 5; i++) {
          const t = (i / 5) * 2 - 1;
          still.bar([t * low, sill, low], [t * high, head, high], 0.05, DARK, 'metal', 4);
        }
        still.box(high * 2 + 0.2, 0.18, 0.3, DARK, 0, head, high, {}, 'metal');
        // Consoles: a sloping desk with its screens and strips of flight progress.
        extrude(
          still,
          [
            [4.75, 0],
            [4.75, 1.1],
            [4.1, 0.95],
            [3.85, 0.9],
            [3.85, 0.82],
            [4.2, 0.78],
            [4.3, 0],
          ],
          7.6,
          0x39424a,
          {},
          'matt',
        );
        for (let i = 0; i < 6; i++)
          fine.in({ x: -3.1 + i * 1.24, y: 1.32, z: 4.45, rx: -0.22, ry: Math.PI }, () => {
            soft(fine, 0.86, 0.5, 0.05, 0.015, BLACK);
            print(
              fine,
              `scope ${(i + k) % 3}`,
              [160, 96],
              0.8,
              0.45,
              scope((i + k) % 3),
              { z: 0.028 },
              true,
            );
          });
        for (const x of [-2, 1.6])
          still.in({ x, z: 3.2 }, () => {
            soft(still, 0.5, 0.09, 0.5, 0.03, 0x24303a, { y: 0.55 }, 'cloth');
            soft(still, 0.5, 0.65, 0.08, 0.03, 0x24303a, { y: 0.98, z: -0.25 }, 'cloth');
            still.bar([0, 0.06, 0], [0, 0.55, 0], 0.035, STEEL, 'metal');
            still.cyl(0.28, 0.3, 0.05, DARK, 0, 0.04, 0, 12, 'metal');
          });
      });
      glass(ry, low + high);
    }
    still.box(low * 2, 0.04, low * 2, 0x3b4248, 0, 0.02, 0, {}, 'matt');
    still.box(high * 2, 0.06, high * 2, 0x565e64, 0, head + 0.1, 0, {}, 'matt');
    soft(still, 13, 0.5, 13, 0.1, WHITE, { y: head + 0.42 });
    still.box(13.1, 0.12, 13.1, NAVY, 0, head + 0.3, 0, {}, 'gloss');
    // On the roof: plant, a rail, the radar on its pedestal, and aerials.
    soft(still, 2.6, 1.1, 2, 0.06, STEEL, { x: -3, y: head + 1.2, z: 2.6 }, 'metal');
    for (let k = 0; k < 6; k++)
      fine.box(2.3, 0.05, 0.03, DARK, -3, head + 0.85 + k * 0.13, 3.62, {}, 'metal');
    rail(
      still,
      [
        [-5.8, head + 0.66, -5.8],
        [5.8, head + 0.66, -5.8],
        [5.8, head + 0.66, 5.8],
        [-5.8, head + 0.66, 5.8],
        [-5.8, head + 0.66, -5.8],
      ],
      STEEL,
      0.9,
    );
    still.cyl(0.45, 0.7, 1.5, WHITE, 0, head + 1.4, 0, 18, 'gloss');
    still.in({ y: head + 2.7, ry: 0.6 }, () => {
      still.box(0.24, 0.5, 0.5, DARK, 0, -0.35, -0.1, {}, 'metal');
      // The scanner: a slatted reflector bent toward its horn.
      for (let r = 0; r < 7; r++) {
        const y = -0.55 + r * 0.19;
        still.tube(
          [-3, -1.5, 0, 1.5, 3].map((x) => [x, y, 0.09 * x * x * 0.5 - 0.3 + y * y * 0.4] as const),
          0.03,
          RED,
          'gloss',
          12,
        );
      }
      for (const x of [-2.4, -1.2, 0, 1.2, 2.4])
        still.bar(
          [x, -0.55, 0.045 * x * x - 0.2],
          [x, 0.6, 0.045 * x * x - 0.2],
          0.03,
          RED,
          'gloss',
        );
      still.bar([0, -0.4, -0.2], [0, -0.1, 1.2], 0.05, DARK, 'metal');
      soft(still, 0.4, 0.24, 0.2, 0.04, WHITE, { y: -0.1, z: 1.2 });
    });
    for (const [x, z, h] of [
      [-4, -4, 4],
      [4, -3, 6.4],
      [3, 4, 3.4],
      [4.6, 4.4, 2.6],
    ] as const) {
      still.bar([x, head + 0.6, z], [x, head + 0.6 + h, z], 0.035, WHITE, 'gloss');
      for (let k = 1; k < 4; k++)
        fine.bar(
          [x - 0.3, head + 0.6 + (h * k) / 4, z],
          [x + 0.3, head + 0.6 + (h * k) / 4, z],
          0.012,
          STEEL,
          'metal',
        );
    }
    still.ball(0.18, 0xff3b30, 4, head + 7.1, -3, 'lamp');
  });
}
const scope = (kind: number) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  fill(g, '#06120e', 0, 0, w, h);
  if (kind === 1) {
    for (let i = 0; i < 7; i++) {
      fill(g, i % 2 ? '#e8e4cf' : '#cfe3ee', 6, 6 + i * 13, w - 12, 10);
      write(
        g,
        `SO ${104 + i * 57}   RWY 18   ${10 + i}:${20 + i * 5}`,
        10,
        11.5 + i * 13,
        8,
        '#15181a',
        { align: 'left' },
      );
    }
    return;
  }
  g.strokeStyle = 'rgba(80,220,140,.6)';
  for (let r = 14; r < w; r += 18) {
    g.beginPath();
    g.arc(w / 2, h / 2, r, 0, 7);
    g.stroke();
  }
  for (let k = 0; k < 6; k++) {
    fill(
      g,
      '#8effb8',
      ((k * 53 + kind * 31) % (w - 20)) + 6,
      ((k * 37 + kind * 17) % (h - 16)) + 6,
      4,
      4,
    );
    write(
      g,
      `SO${212 + k}`,
      ((k * 53 + kind * 31) % (w - 20)) + 13,
      ((k * 37 + kind * 17) % (h - 16)) + 9,
      7,
      '#8effb8',
      { align: 'left' },
    );
  }
};
/** What keeps a terminal cool: a unit on its rails with two fans in its lid, along z. */
export function rooftop({ still, fine }: Kits, at: Place) {
  still.in(at, () => {
    for (const x of [-2, 2]) still.box(0.2, 0.2, 3.4, DARK, x, 0.1, 0, {}, 'metal');
    soft(still, 5, 1.2, 3.4, 0.04, 0xb9c0c2, { y: 0.8 }, 'metal');
    for (const s of [-1, 1])
      for (let k = 0; k < 9; k++)
        still.box(4.6, 0.05, 0.05, 0x757d82, 0, 0.35 + k * 0.1, s * 1.7, { rx: s * 0.5 }, 'metal');
    for (const x of [-1.2, 1.2]) {
      still.cyl(0.95, 0.95, 0.14, 0x8c9498, x, 1.44, 0, 24, 'metal');
      still.cyl(0.86, 0.86, 0.02, BLACK, x, 1.51, 0, 24, 'matt');
      for (let k = 0; k < 4; k++)
        still.in({ x, y: 1.52, ry: (k * Math.PI) / 2 + x }, () =>
          still.box(0.75, 0.02, 0.26, DARK, 0.42, 0, 0, { rx: 0.3 }, 'metal'),
        );
      for (const r of [0.3, 0.55, 0.8])
        fine.ring(r, 0.01, STEEL, { x, y: 1.56 }, 'metal', Math.PI * 2, 24);
    }
    still.box(0.9, 0.7, 5, 0xc4cacb, 3.1, 0.6, 2, {}, 'metal');
    for (let k = 0; k < 5; k++)
      fine.box(0.96, 0.76, 0.05, STEEL, 3.1, 0.6, -0.2 + k * 1.1, {}, 'metal');
  });
}
