import type { Kit } from '../fair/Kit.js';
import { DARK, RED, STEEL, TIMBER, WHITE, crate, drum, sheet, type Kits } from './Parts.js';

/** The windsock: a pole, and a sock of five rings that hangs a little as it blows to +x. */
export function windsock({ still }: Kits, at: { x: number; y: number; z: number }) {
  still.in(at, () => {
    still.cyl(0.05, 0.075, 6, WHITE, 0, 3, 0, 12, 'gloss');
    still.cyl(0.2, 0.24, 0.12, DARK, 0, 0.06, 0, 14, 'metal');
    still.in({ y: 5.8, rz: -0.14 }, () => {
      for (let k = 0; k < 5; k++)
        still.cyl(
          0.4 - k * 0.055,
          0.4 - (k + 1) * 0.055,
          0.62,
          k % 2 ? WHITE : RED,
          0.42 + k * 0.62,
          -(k ** 2) * 0.03,
          0,
          16,
          'cloth',
          { rz: Math.PI / 2 - k * 0.045 },
        );
      for (const a of [0, 2.1, 4.2])
        still.bar([0, 0, 0], [0.12, Math.sin(a) * 0.4, Math.cos(a) * 0.4], 0.01, STEEL, 'metal', 5);
    });
  });
}
/** An oil drum with a flare burning in it, to show the edge of the strip from the air. */
function flare(kits: Kits, x: number, z: number, n: number) {
  const { still } = kits;
  drum(kits, n % 3 ? 0xd9541e : 0xe7e4da, { x, z, ry: n });
  for (const [r, h, color, dx] of [
    [0.17, 0.34, 0xff7a1c, 0],
    [0.1, 0.5, 0xffa733, 0.05],
    [0.06, 0.3, 0xffe39a, -0.03],
  ] as const)
    still.cyl(0.004, r, h, color, x + dx, 0.86 + h / 2, z, 9, 'lamp');
}
/**
 * What marks the bush strip south of Sundust, in the frame of its middle, along x: ruts, flares
 * down both sides, white cloth at the ends, a windsock, and a tin roof over somebody's stores.
 */
export function bushStrip(
  kits: Kits,
  { long, half }: { long: number; half: number },
  solid: (x: number, z: number, w: number, d: number, h: number) => void,
  stores: readonly { x: number; z: number }[],
) {
  const { still, fine } = kits;
  const ground = (kit: Kit, w: number, d: number, color: number, x: number, z: number, y: number) =>
    kit.box(w, 0.02, d, color, x, y, z, {}, 'matt');
  for (let x = -long / 2 + 10; x < long / 2; x += 20) {
    // Where wheels have run, and the ridge the grader left along each side.
    for (const z of [-2.6, -0.3, 2.4]) ground(still, 20, 0.5, 0x7d6245, x, z, 0.09);
    for (const s of [-1, 1])
      still.cyl(0.3, 0.3, 20.4, 0x80644a, x, -0.12, s * half * 0.87, 7, 'matt', {
        rz: Math.PI / 2 + (x % 3) * 0.002,
      });
  }
  for (const end of [-1, 1])
    for (let k = -3; k <= 3; k++)
      for (const x of [-4.3, 4.3])
        fine.ball(0.13, 0x8b7355, end * (long / 2 - 8) + x, 0.08, k * 2.6 + 0.4, 'stone', 0.7);
  let n = 0;
  for (let x = -long / 2; x <= long / 2 + 1; x += long / 7)
    for (const s of [-1, 1]) {
      flare(kits, x, s * half, n++);
      solid(x, s * half, 0.6, 0.6, 0.9);
    }
  windsock(kits, { x: -long / 2 + 20, y: 0, z: -half - 8 });
  solid(-long / 2 + 20, -half - 8, 0.4, 0.4, 6);
  // The shelter: poles, purlins and a sloping tin roof, stores under it.
  still.in({ x: 78, z: -half - 18 }, () => {
    for (const x of [-4.4, 0, 4.4])
      for (const z of [-2.6, 2.6])
        still.cyl(0.07, 0.09, z < 0 ? 2.7 : 3.3, TIMBER, x, z < 0 ? 1.35 : 1.65, z, 10, 'wood');
    for (const [z, y] of [
      [-2.6, 2.7],
      [0, 3],
      [2.6, 3.3],
    ] as const)
      still.box(9.6, 0.12, 0.09, TIMBER, 0, y, z, {}, 'wood');
    // Cladding stands up along y, facing +z: laid back until it is a roof.
    sheet(still, 10, 6.6, 0x9a7f6a, { y: 2.74, z: -3.3, rx: Math.PI / 2 - 0.115 }, { dirt: 0.8 });
    sheet(still, 10, 6.6, 0x8b7a6c, { y: 2.73, z: 3.26, rx: -Math.PI / 2 - 0.115 }, { dirt: 0.8 });
    sheet(still, 9, 2.6, 0x927b69, { z: -2.72 }, { dirt: 0.8 });
    sheet(still, 9, 2.6, 0x8a7767, { z: -2.74, ry: Math.PI }, { dirt: 0.8 });
    for (const [x, z, color] of [
      [-3.6, -1.9, 0x2b5a86],
      [-2.9, -1.95, 0x2b5a86],
      [-3.25, -1.3, 0x8a3b22],
      [-3.7, -0.7, 0x2b5a86],
    ] as const)
      drum(kits, color, { x, z, ry: x * 5 });
    for (const [x, z, s] of [
      [2.8, -1.7, 1.2],
      [1.5, -1.8, 1],
      [3, -0.3, 0.9],
    ] as const)
      crate(kits, s, { x, z, ry: 0 }, 'SOLAIR');
  });
  for (const x of [-4.4, 0, 4.4])
    for (const z of [-2.6, 2.6]) solid(78 + x, z - half - 18, 0.2, 0.2, 3);
  // Low stacks to take cover behind while the crates are loaded.
  for (const { x, z } of stores) {
    for (const [dx, s] of [
      [-0.62, 1.2],
      [0.62, 1.15],
    ] as const)
      crate(kits, s, { x: x + dx, z, ry: 0 }, 'SOLAIR');
    solid(x, z, 2.4, 1.2, 1.2);
  }
}
