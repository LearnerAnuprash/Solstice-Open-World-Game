import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from '../core/math.js';
import { cellOf, type BrandRow } from './Brands.js';
import type { City } from './City.js';

/**
 * What fills the shops, modelled in code. Each item is one small geometry with its colors
 * in its vertices, made the first time it is asked for, so a shop's worth of fruit, cups
 * and coats is a couple of draw calls; branded goods take their labels from `Brands`.
 */

type Turn = [number, number, number];
interface Placed {
  at?: Turn;
  turn?: Turn | undefined;
  size?: Turn | number;
}
/** Shapes put together and colored, then merged into one. */
export class Assembly {
  private readonly parts: THREE.BufferGeometry[] = [];
  add(shape: THREE.BufferGeometry, color: number, { at, turn, size }: Placed = {}) {
    const part = shape.index ? shape.toNonIndexed() : shape.clone();
    part.deleteAttribute('uv');
    if (size !== undefined)
      if (typeof size === 'number') part.scale(size, size, size);
      else part.scale(...size);
    if (turn) part.applyMatrix4(turned.makeRotationFromEuler(euler.set(...turn)));
    if (at) part.translate(...at);
    const n = part.attributes.position!.count;
    const tint = new THREE.Color(color);
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) tint.toArray(colors, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(part);
    return this;
  }
  box(color: number, w: number, h: number, d: number, x = 0, y = 0, z = 0, turn?: Turn) {
    return this.add(BOX, color, { at: [x, y, z], size: [w, h, d], turn });
  }
  /** Another assembly's result, moved into place. */
  join(shape: THREE.BufferGeometry, { at, turn }: Placed = {}) {
    const part = shape.clone();
    if (turn) part.applyMatrix4(turned.makeRotationFromEuler(euler.set(...turn)));
    if (at) part.translate(...at);
    this.parts.push(part);
    return this;
  }
  done() {
    const merged = mergeGeometries(this.parts);
    if (!merged) throw new Error('Could not merge an item of stock.');
    for (const part of this.parts) part.dispose();
    return merged;
  }
}
const turned = new THREE.Matrix4(),
  euler = new THREE.Euler();
const BOX = new THREE.BoxGeometry(1, 1, 1),
  BALL = new THREE.SphereGeometry(1, 9, 7),
  ROD = new THREE.CylinderGeometry(1, 1, 1, 10),
  FINE = new THREE.CylinderGeometry(1, 1, 1, 20),
  LEAF = new THREE.IcosahedronGeometry(1, 1);

const made = new Map<string, THREE.BufferGeometry>();
function once(key: string, make: () => THREE.BufferGeometry) {
  let shape = made.get(key);
  if (!shape) made.set(key, (shape = make()));
  return shape;
}

// ----- the greengrocer's -----
export const PRODUCE = [
  'apple',
  'orange',
  'tomato',
  'cabbage',
  'carrot',
  'banana',
  'pepper',
  'aubergine',
  'pear',
  'lemon',
  'potato',
  'broccoli',
  'corn',
  'melon',
  'onion',
  'cucumber',
  'plum',
  'pumpkin',
] as const;
export type Produce = (typeof PRODUCE)[number];

/** One fruit or vegetable, sitting at the origin; `k` varies it. */
function fruit(tray: Assembly, kind: Produce, x: number, y: number, z: number, k: number) {
  const at: Turn = [x, y, z];
  const spin = k * 2.4;
  const pick = (...colors: number[]) => colors[Math.floor(k * 7.3) % colors.length]!;
  const stalk = (h: number, color = 0x5a4522) =>
    tray.add(ROD, color, { at: [x, y + h, z], size: [0.006, 0.03, 0.006] });
  switch (kind) {
    case 'apple':
      tray.add(BALL, pick(0xb71f24, 0xc8342c, 0x9fbf3b), { at, size: [0.052, 0.047, 0.052] });
      return stalk(0.052);
    case 'orange':
      return tray.add(BALL, pick(0xf08a1d, 0xee7d12), { at, size: 0.055 });
    case 'tomato':
      tray.add(BALL, pick(0xd32a1c, 0xc52117), { at, size: [0.052, 0.043, 0.052] });
      return tray.add(LEAF, 0x3d7a2c, { at: [x, y + 0.041, z], size: [0.022, 0.005, 0.022] });
    case 'plum':
      return tray.add(BALL, pick(0x4a2358, 0x5d2b62), { at, size: [0.036, 0.04, 0.036] });
    case 'lemon':
      return tray.add(BALL, 0xf0d02c, { at, size: [0.058, 0.04, 0.04], turn: [0, spin, 0.2] });
    case 'pear':
      tray.add(BALL, 0xb5bf43, { at, size: [0.047, 0.045, 0.047] });
      return tray.add(BALL, 0xc0c74d, { at: [x, y + 0.045, z], size: [0.028, 0.04, 0.028] });
    case 'potato':
      return tray.add(LEAF, pick(0xb08a55, 0xa67f4a, 0x9a7544), {
        at,
        size: [0.066, 0.043, 0.047],
        turn: [0.2, spin, 0],
      });
    case 'onion':
      tray.add(BALL, pick(0xb4702e, 0x8e3454), { at, size: [0.05, 0.045, 0.05] });
      return stalk(0.05, 0xd8b77a);
    case 'cabbage':
      tray.add(LEAF, 0x7fae4e, { at, size: [0.1, 0.085, 0.1], turn: [spin, spin, 0] });
      for (let i = 0; i < 5; i++) {
        const a = spin + (i / 5) * Math.PI * 2;
        tray.add(BALL, i % 2 ? 0x4f8a35 : 0x639a41, {
          size: [0.018, 0.07, 0.075],
          turn: [0, -a, 0.35],
          at: [x + Math.cos(a) * 0.09, y - 0.01, z + Math.sin(a) * 0.09],
        });
      }
      return tray;
    case 'broccoli':
      tray.add(ROD, 0x9dbb6a, { at: [x, y - 0.02, z], size: [0.022, 0.07, 0.022] });
      for (let i = 0; i < 5; i++) {
        const a = (i / 4) * Math.PI * 2,
          r = i === 4 ? 0 : 0.036;
        tray.add(LEAF, i % 2 ? 0x2f6b2c : 0x3a7a33, {
          at: [x + Math.cos(a) * r, y + 0.03 + (i === 4 ? 0.02 : 0), z + Math.sin(a) * r],
          size: 0.036,
          turn: [a, a, 0],
        });
      }
      return tray;
    case 'pepper':
      for (let i = 0; i < 3; i++) {
        const a = spin + (i / 3) * Math.PI * 2;
        tray.add(BALL, pick(0xc8201c, 0xf0b71c, 0x3f8d2f), {
          at: [x + Math.cos(a) * 0.02, y, z + Math.sin(a) * 0.02],
          size: [0.035, 0.052, 0.035],
        });
      }
      return stalk(0.056, 0x3f6d27);
    case 'aubergine':
      tray.add(BALL, 0x32173f, { at, size: [0.042, 0.042, 0.095], turn: [0, spin * 0.1, 0] });
      return tray.add(BALL, 0x4f7d35, { at: [x, y, z - 0.085], size: [0.026, 0.026, 0.02] });
    case 'carrot':
      tray.add(new THREE.ConeGeometry(0.02, 0.19, 7), pick(0xe8701a, 0xdf6413), {
        at,
        turn: [Math.PI / 2, 0, 0],
      });
      return tray.add(LEAF, 0x4c8a34, { at: [x, y, z - 0.12], size: [0.016, 0.012, 0.05] });
    case 'cucumber':
      return tray.add(new THREE.CapsuleGeometry(0.024, 0.17, 3, 8), pick(0x2f6a2b, 0x3a7932), {
        at,
        turn: [Math.PI / 2, 0, 0],
      });
    case 'corn':
      tray.add(new THREE.CapsuleGeometry(0.026, 0.12, 3, 8), 0xf2cc3a, {
        at,
        turn: [Math.PI / 2, 0, 0],
      });
      return tray.add(BALL, 0x7ba845, { at: [x, y - 0.006, z - 0.05], size: [0.036, 0.026, 0.07] });
    case 'banana':
      for (let i = 0; i < 4; i++)
        tray.add(new THREE.TorusGeometry(0.09, 0.017, 6, 7, 1.7), i % 2 ? 0xf3d13b : 0xe9c22c, {
          at: [x + (i - 1.5) * 0.031, y - 0.05, z],
          turn: [0, Math.PI / 2, 0],
        });
      return tray;
    case 'melon':
      tray.add(new THREE.SphereGeometry(1, 14, 10), 0x2d6a33, { at, size: [0.115, 0.105, 0.14] });
      for (let i = 0; i < 6; i++)
        tray.add(new THREE.TorusGeometry(1, 0.05, 4, 16), 0x86b55c, {
          at,
          size: [0.113, 0.138, 0.1],
          turn: [Math.PI / 2, 0, (i / 6) * Math.PI],
        });
      return tray;
    case 'pumpkin':
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        tray.add(BALL, i % 2 ? 0xe0761a : 0xd56a14, {
          at: [x + Math.cos(a) * 0.055, y, z + Math.sin(a) * 0.055],
          size: [0.062, 0.078, 0.062],
        });
      }
      return stalk(0.085, 0x5d6b2a);
  }
}
const PITCH: Partial<Record<Produce, [number, number, number]>> = {
  // Across, down the tray and layers.
  cabbage: [3, 2, 1],
  melon: [2, 2, 1],
  pumpkin: [3, 2, 1],
  banana: [3, 2, 1],
  broccoli: [5, 3, 1],
  carrot: [10, 2, 2],
  cucumber: [8, 2, 2],
  aubergine: [6, 2, 1],
  corn: [7, 2, 2],
};
export const TRAY = { width: 0.62, depth: 0.5 };
/** A slatted crate tipped toward the shopper (+z), heaped with one thing. */
export const produceTray = (kind: Produce) =>
  once(`tray ${kind}`, () => {
    const inside = new Assembly();
    const rng = seededRandom(PRODUCE.indexOf(kind) + 5);
    const { width: w, depth: d } = TRAY;
    inside.box(0x8b6a41, w, 0.02, d, 0, 0.01, 0);
    for (const side of [-1, 1]) {
      for (const y of [0.05, 0.115]) {
        inside.box(0xb58f5c, w, 0.05, 0.014, 0, y, side * (d / 2 - 0.007));
        inside.box(0xaa8452, 0.014, 0.05, d, side * (w / 2 - 0.007), y, 0);
      }
      for (const end of [-1, 1])
        inside.box(0x9a7546, 0.03, 0.15, 0.03, side * (w / 2 - 0.02), 0.075, end * (d / 2 - 0.02));
    }
    // Green paper under the heap.
    inside.box(0x39703a, w - 0.04, 0.05, d - 0.04, 0, 0.045, 0);
    const [across, down, layers] = PITCH[kind] ?? [5, 4, 2];
    for (let layer = 0; layer < layers; layer++)
      for (let i = 0; i < across - layer; i++)
        for (let j = 0; j < Math.max(1, down - layer); j++) {
          const x = ((i + 0.5 + layer / 2) / across - 0.5) * (w - 0.07),
            z = ((j + 0.5 + (down > 1 ? layer / 2 : 0)) / down - 0.5) * (d - 0.07);
          const jig = 0.012;
          const lift = kind === 'melon' || kind === 'pumpkin' || kind === 'cabbage' ? 0.15 : 0.11;
          fruit(
            inside,
            kind,
            x + (rng() - 0.5) * jig,
            lift + layer * 0.062 + rng() * jig,
            z + (rng() - 0.5) * jig,
            rng(),
          );
        }
    const tray = inside.done();
    return new Assembly()
      .join(tray, { turn: [0.36, 0, 0] })
      .box(0x1d2420, 0.17, 0.1, 0.008, 0, 0.0, d / 2 + 0.035, [0.2, 0, 0])
      .box(0xf0ead6, 0.1, 0.02, 0.004, 0, 0.016, d / 2 + 0.043, [0.2, 0, 0])
      .box(0xf2c14e, 0.06, 0.024, 0.004, 0, -0.018, d / 2 + 0.036, [0.2, 0, 0])
      .done();
  });

// ----- bread, coffee and hot food -----
export const breadBasket = (kind: 'loaf' | 'roll' | 'stick') =>
  once(`bread ${kind}`, () => {
    const a = new Assembly();
    a.box(0xa57b45, 0.6, 0.03, 0.4, 0, 0.015, 0);
    for (const s of [-1, 1]) {
      a.box(0xb98d52, 0.6, 0.11, 0.02, 0, 0.055, s * 0.2);
      a.box(0xb98d52, 0.02, 0.11, 0.4, s * 0.3, 0.055, 0);
    }
    a.box(0xf1e6cf, 0.56, 0.02, 0.36, 0, 0.045, 0);
    if (kind === 'loaf')
      for (let i = 0; i < 4; i++) {
        a.add(new THREE.CapsuleGeometry(0.06, 0.18, 4, 10), i % 2 ? 0xb5722f : 0xc2803a, {
          at: [-0.21 + i * 0.14, 0.11, 0],
          turn: [Math.PI / 2, 0, 0],
          size: [1, 0.9, 1],
        });
        for (let c = -1; c <= 1; c++)
          a.box(0xe9c58a, 0.07, 0.008, 0.012, -0.21 + i * 0.14, 0.162, c * 0.06, [0, 0.5, 0]);
      }
    else if (kind === 'roll')
      for (let i = 0; i < 15; i++)
        a.add(BALL, i % 3 ? 0xcb8c42 : 0xbd7c33, {
          at: [-0.23 + (i % 5) * 0.115, 0.09 + (i % 2) * 0.012, -0.11 + Math.floor(i / 5) * 0.11],
          size: [0.055, 0.04, 0.05],
        });
    else
      for (let i = 0; i < 8; i++)
        a.add(new THREE.CapsuleGeometry(0.03, 0.46, 3, 8), i % 2 ? 0xc78a41 : 0xb87832, {
          at: [-0.02, 0.09 + (i % 2) * 0.03, -0.14 + i * 0.04],
          turn: [0, 0, Math.PI / 2 - 0.05],
        });
    return a.done();
  });
export const coffeeMachine = () =>
  once('coffee', () => {
    const a = new Assembly();
    a.box(0x23262b, 0.56, 0.62, 0.42, 0, 0.31, -0.02).box(0x9aa2a8, 0.58, 0.03, 0.46, 0, 0.635, 0);
    a.box(0x9aa2a8, 0.52, 0.03, 0.46, 0, 0.03, 0.02).box(0x0e0f11, 0.46, 0.27, 0.05, 0, 0.23, 0.19);
    a.box(0x37c8e8, 0.2, 0.09, 0.01, 0, 0.5, 0.195);
    for (const x of [-0.13, 0.13]) {
      a.box(0xb9c0c5, 0.08, 0.06, 0.07, x, 0.36, 0.22);
      a.add(ROD, 0x2a2a2a, {
        at: [x, 0.33, 0.3],
        size: [0.012, 0.11, 0.012],
        turn: [Math.PI / 2, 0, 0],
      });
      a.add(new THREE.CylinderGeometry(0.04, 0.03, 0.09, 12), 0xf3efe6, { at: [x, 0.09, 0.2] });
      a.box([0xd7263d, 0x3fb56b][x > 0 ? 1 : 0]!, 0.03, 0.03, 0.01, x * 1.5, 0.5, 0.195);
    }
    // Beans on top.
    for (const x of [-0.14, 0.14])
      a.add(new THREE.CylinderGeometry(0.1, 0.07, 0.17, 14), 0x4a2a16, { at: [x, 0.73, -0.04] });
    return a.done();
  });
/** Slush in two clear tanks: the machine, then what is in the tanks. */
export const slushMachine = () =>
  once('slush', () => {
    const a = new Assembly();
    a.box(0xd9dde0, 0.62, 0.3, 0.44, 0, 0.15, 0).box(0x1d3f8f, 0.62, 0.05, 0.45, 0, 0.27, 0);
    a.box(0x54606a, 0.5, 0.02, 0.16, 0, 0.03, 0.27);
    for (const [x, color] of [
      [-0.155, 0xe0263f],
      [0.155, 0x1f8be0],
    ] as const) {
      a.box(color, 0.25, 0.34, 0.34, x, 0.49, -0.02).box(
        0x22262a,
        0.27,
        0.05,
        0.37,
        x,
        0.69,
        -0.02,
      );
      a.box(0x22262a, 0.05, 0.1, 0.07, x, 0.33, 0.2);
      a.add(new THREE.TorusGeometry(0.1, 0.014, 5, 14), 0xffffff, { at: [x, 0.48, 0.152] });
    }
    return a.done();
  });
export const hotDogRoller = () =>
  once('hotdogs', () => {
    const a = new Assembly();
    a.box(0xaab1b6, 0.7, 0.14, 0.42, 0, 0.07, 0).box(0x2a2d31, 0.72, 0.03, 0.44, 0, 0.15, 0);
    for (let i = 0; i < 7; i++)
      a.add(ROD, 0xc9cfd3, {
        at: [0, 0.18, -0.16 + i * 0.054],
        size: [0.016, 0.64, 0.016],
        turn: [0, 0, Math.PI / 2],
      });
    for (let i = 0; i < 6; i++)
      for (const x of [-0.18, 0.04, 0.22])
        if ((i * 3 + Math.round(x * 50)) % 5)
          a.add(new THREE.CapsuleGeometry(0.019, 0.12, 3, 8), i % 2 ? 0x9c3f22 : 0xaa4a28, {
            at: [x, 0.208, -0.133 + i * 0.054],
            turn: [0, 0, Math.PI / 2],
          });
    return a.done();
  });
export const doughnutStand = () =>
  once('doughnuts', () => {
    const a = new Assembly();
    a.box(0x5b3b24, 0.66, 0.04, 0.4, 0, 0.02, 0);
    const glaze = [0xf29ac0, 0x5a2e18, 0xf5e6c8, 0x8fd0e8];
    for (const [shelf, y] of [0.06, 0.25, 0.44].entries()) {
      if (shelf) a.box(0xd8dcdf, 0.62, 0.012, 0.36, 0, y - 0.02, 0);
      for (let i = 0; i < 12; i++) {
        const x = -0.24 + (i % 4) * 0.16,
          z = -0.11 + Math.floor(i / 4) * 0.11;
        a.add(new THREE.TorusGeometry(0.034, 0.022, 6, 12), 0xc98a45, {
          at: [x, y, z],
          turn: [Math.PI / 2, 0, 0],
        });
        a.add(new THREE.TorusGeometry(0.034, 0.0215, 6, 12), glaze[(i + shelf) % 4]!, {
          at: [x, y + 0.008, z],
          turn: [Math.PI / 2, 0, 0],
          size: [1.02, 0.8, 1.02],
        });
      }
    }
    for (const x of [-0.32, 0.32])
      for (const z of [-0.19, 0.19]) a.box(0xc3c9cd, 0.012, 0.56, 0.012, x, 0.3, z);
    a.box(0xc3c9cd, 0.66, 0.016, 0.4, 0, 0.585, 0);
    return a.done();
  });
export const cups = () =>
  once('cups', () => {
    const a = new Assembly();
    for (const [i, color] of [0xf3efe6, 0xc9553a, 0xf3efe6].entries())
      for (let k = 0; k < 9 - i * 2; k++)
        a.add(new THREE.CylinderGeometry(0.043, 0.032, 0.05, 12), color, {
          at: [i * 0.11, 0.03 + k * 0.022, 0],
        });
    a.box(0xf6f6f2, 0.13, 0.12, 0.13, 0.36, 0.06, 0).box(
      0xe3e3dc,
      0.09,
      0.02,
      0.09,
      0.36,
      0.125,
      0,
    );
    return a.done();
  });
/** Sweets by the till: a tilted three-step rack of bars and packets. */
export const candyRack = () =>
  once('candy', () => {
    const a = new Assembly();
    const colors = [0xd7263d, 0xf4b41a, 0x3fa7d6, 0x59a14f, 0x8e44ad, 0xf07c12, 0xe58aa4, 0x4a2614];
    a.box(0x2a2d31, 0.8, 0.03, 0.34, 0, 0.015, 0);
    for (let step = 0; step < 3; step++) {
      a.box(0x3a3e43, 0.8, 0.05 + step * 0.09, 0.02, 0, 0.03 + step * 0.045, 0.15 - step * 0.11);
      for (let i = 0; i < 10; i++)
        for (let k = 0; k < 3; k++)
          a.box(
            colors[(i + step * 3) % 8]!,
            0.066,
            0.1,
            0.018,
            -0.36 + i * 0.08,
            0.1 + step * 0.09,
            0.12 - step * 0.11 - k * 0.022,
            [-0.25, 0, 0],
          );
    }
    return a.done();
  });
export const gumballs = () =>
  once('gumballs', () => {
    const a = new Assembly();
    a.add(FINE, 0xb71f24, { at: [0, 0.03, 0], size: [0.2, 0.06, 0.2] });
    a.add(ROD, 0x9aa2a8, { at: [0, 0.38, 0], size: [0.035, 0.7, 0.035] });
    a.add(new THREE.CylinderGeometry(0.12, 0.17, 0.26, 16), 0xc92a2f, { at: [0, 0.83, 0] });
    a.box(0xd9dde0, 0.1, 0.1, 0.03, 0, 0.82, 0.14);
    const rng = seededRandom(9),
      colors = [0xd7263d, 0xf4b41a, 0x3fa7d6, 0x59a14f, 0xffffff, 0xf07c12];
    for (let i = 0; i < 70; i++) {
      const y = 1 + rng() * 0.2,
        r = Math.sqrt(Math.max(0, 0.026 - (y - 1.1) ** 2)) * Math.sqrt(rng()),
        t = rng() * 7;
      a.add(LEAF, colors[i % 6]!, { at: [Math.cos(t) * r, y, Math.sin(t) * r], size: 0.026 });
    }
    a.add(new THREE.CylinderGeometry(0.05, 0.13, 0.07, 16), 0xc92a2f, { at: [0, 1.29, 0] });
    return a.done();
  });
export const basketStack = () =>
  once('baskets', () => {
    const a = new Assembly();
    for (let i = 0; i < 6; i++) {
      const y = 0.03 + i * 0.075;
      a.box(0xb3262c, 0.4, 0.02, 0.28, 0, y, 0);
      for (const s of [-1, 1])
        a.box(0xc8333a, 0.44, 0.07, 0.014, 0, y + 0.05, s * 0.15).box(
          0xc8333a,
          0.014,
          0.07,
          0.3,
          s * 0.215,
          y + 0.05,
          0,
        );
    }
    for (const s of [-1, 1]) a.box(0x2a2d31, 0.4, 0.014, 0.014, 0, 0.56, s * 0.05);
    return a.done();
  });
/** A chest of ices: cartons and lollies under the glass. */
export const iceChest = () =>
  once('ices', () => {
    const a = new Assembly();
    a.box(0xf1f4f5, 2.3, 0.62, 0.95, 0, 0.33, 0).box(0x1f8be0, 2.32, 0.12, 0.97, 0, 0.5, 0);
    a.box(0x2a2d31, 2.2, 0.05, 0.86, 0, 0.025, 0);
    for (const s of [-1, 1])
      a.box(0xe4e9eb, 2.3, 0.24, 0.06, 0, 0.76, s * 0.445).box(
        0xe4e9eb,
        0.06,
        0.24,
        0.95,
        s * 1.12,
        0.76,
        0,
      );
    const colors = [0xf29ac0, 0x8fd0e8, 0xf5e6c8, 0x7a4a2b, 0xb7e08a, 0xf4b41a, 0xd7263d];
    for (let i = 0; i < 14; i++)
      for (let j = 0; j < 4; j++)
        a.box(
          colors[(Math.floor(i / 2) + j) % 7]!,
          0.135,
          0.09,
          0.17,
          -0.99 + i * 0.153,
          0.68 + ((i + j) % 2) * 0.02,
          -0.3 + j * 0.2,
          [0, ((i * j) % 3) * 0.06, 0],
        );
    return a.done();
  });
export const mopBucket = () =>
  once('mop', () =>
    new Assembly()
      .add(new THREE.CylinderGeometry(0.19, 0.15, 0.32, 14), 0xe9b63c, { at: [0, 0.2, 0] })
      .add(FINE, 0x6f8792, { at: [0, 0.34, 0], size: [0.17, 0.01, 0.17] })
      .add(ROD, 0xb58f5c, { at: [0.09, 0.82, 0], size: [0.014, 1.3, 0.014], turn: [0, 0, -0.13] })
      .add(LEAF, 0xd9d6c8, { at: [0.02, 0.31, 0], size: [0.09, 0.08, 0.09] })
      .done(),
  );

// ----- clothes -----
function silhouette(points: readonly (readonly [number, number])[], depth: number) {
  // Half a garment, mirrored: the points run down its right-hand side.
  const shape = new THREE.Shape();
  shape.moveTo(...(points[0] as [number, number]));
  for (const [x, y] of points.slice(1)) shape.lineTo(x, y);
  for (const [x, y] of [...points].reverse()) shape.lineTo(-x, y);
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.012,
    bevelThickness: 0.014,
    bevelSegments: 2,
  }).translate(0, 0, -depth / 2);
}
export type Garment = 'shirt' | 'coat' | 'trousers' | 'dress';
/** On a hanger, its hook at the origin; it faces along z. */
export const hung = (kind: Garment, color: number, trim: number) =>
  once(`hung ${kind} ${color} ${trim}`, () => {
    const a = new Assembly();
    a.add(new THREE.TorusGeometry(0.022, 0.004, 5, 10, 4.4), 0xc3c9cd, {
      at: [0, -0.02, 0],
      turn: [0, 0, -0.6],
    });
    a.box(0x9a7546, 0.2, 0.016, 0.014, 0.095, -0.085, 0, [0, 0, -0.32]);
    a.box(0x9a7546, 0.2, 0.016, 0.014, -0.095, -0.085, 0, [0, 0, 0.32]);
    if (kind === 'trousers') {
      a.box(0x9a7546, 0.36, 0.016, 0.014, 0, -0.12, 0);
      for (const s of [-1, 1])
        a.add(
          silhouette(
            [
              [0.075, -0.13],
              [0.085, -0.45],
              [0.066, -0.98],
            ],
            0.022,
          ),
          color,
          { at: [s * 0.09, 0, 0] },
        );
      a.box(trim, 0.34, 0.035, 0.05, 0, -0.145, 0);
      return a.done();
    }
    const long = kind === 'coat' ? 1.12 : kind === 'dress' ? 1.05 : 0.76;
    const flare = kind === 'dress' ? 0.3 : kind === 'coat' ? 0.25 : 0.205;
    a.add(
      silhouette(
        [
          [0.055, -0.07],
          [0.2, -0.125],
          [0.215, -0.3],
          [kind === 'dress' ? 0.15 : 0.2, -0.45],
          [flare, -long],
        ],
        0.045,
      ),
      color,
    );
    if (kind !== 'dress')
      for (const s of [-1, 1])
        a.add(new THREE.CapsuleGeometry(0.042, kind === 'coat' ? 0.5 : 0.42, 3, 8), color, {
          at: [s * 0.25, -0.42, 0],
          size: [1, 1, 0.75],
          turn: [0, 0, s * 0.09],
        });
    for (const s of [-1, 1])
      a.box(trim, 0.03, 0.12, 0.014, s * 0.036, -0.12, 0.038, [0, 0, s * 0.45]);
    if (kind === 'dress') a.box(trim, 0.31, 0.035, 0.09, 0, -0.45, 0);
    else {
      a.box(trim, 0.012, long - 0.2, 0.012, 0, -long / 2 - 0.05, 0.036);
      for (let i = 0; i < 4; i++)
        a.add(ROD, 0xe8e2d2, {
          at: [0.018, -0.22 - i * 0.13, 0.042],
          size: [0.009, 0.008, 0.009],
          turn: [Math.PI / 2, 0, 0],
        });
      a.box(trim, 0.09, 0.012, 0.012, 0.105, -0.3, 0.037);
    }
    // The price on a string.
    a.box(0xf6f1e4, 0.035, 0.055, 0.004, 0.2, -0.24, 0.05);
    return a.done();
  });
export const folded = (color: number, trim: number) =>
  once(`folded ${color} ${trim}`, () => {
    const a = new Assembly();
    a.add(new THREE.CapsuleGeometry(0.02, 0.28, 3, 8), color, {
      at: [0, 0.022, 0.125],
      turn: [0, 0, Math.PI / 2],
      size: 1,
    });
    a.box(color, 0.32, 0.04, 0.25, 0, 0.022, 0);
    a.box(trim, 0.09, 0.008, 0.06, 0, 0.044, 0.07);
    return a.done();
  });
export const shoe = (color: number, sole: number, boot: boolean) =>
  once(`shoe ${color} ${sole} ${boot}`, () => {
    const a = new Assembly();
    for (const s of [-1, 1]) {
      const x = s * 0.062;
      a.add(new THREE.CapsuleGeometry(0.042, 0.19, 3, 10), sole, {
        at: [x, 0.018, 0],
        turn: [Math.PI / 2, 0, 0],
        size: [1, 0.4, 1],
      });
      a.add(BALL, color, { at: [x, 0.05, 0.055], size: [0.042, 0.038, 0.085] });
      a.add(new THREE.CylinderGeometry(0.036, 0.044, boot ? 0.2 : 0.09, 10), color, {
        at: [x, boot ? 0.13 : 0.075, -0.055],
      });
      a.add(FINE, 0x1a1a1a, { at: [x, boot ? 0.231 : 0.121, -0.055], size: [0.028, 0.004, 0.028] });
      for (let i = 0; i < 3; i++)
        a.box(sole, 0.05, 0.006, 0.01, x, 0.084 + (boot ? i * 0.03 : i * 0.006), 0.02 - i * 0.022);
    }
    return a.done();
  });
export const hat = (color: number, band: number) =>
  once(`hat ${color} ${band}`, () =>
    new Assembly()
      .add(ROD, 0x9a7546, { at: [0, 0.14, 0], size: [0.012, 0.28, 0.012] })
      .add(FINE, 0x9a7546, { at: [0, 0.008, 0], size: [0.08, 0.016, 0.08] })
      .add(FINE, color, { at: [0, 0.29, 0], size: [0.17, 0.012, 0.19] })
      .add(new THREE.CylinderGeometry(0.085, 0.1, 0.12, 18), color, { at: [0, 0.35, 0] })
      .add(FINE, band, { at: [0, 0.31, 0], size: [0.103, 0.03, 0.103] })
      .done(),
  );
export const handbag = (color: number, trim: number) =>
  once(`bag ${color} ${trim}`, () =>
    new Assembly()
      .box(color, 0.3, 0.2, 0.12, 0, 0.1, 0)
      .box(color, 0.31, 0.09, 0.13, 0, 0.17, 0.004)
      .box(trim, 0.05, 0.035, 0.016, 0, 0.13, 0.068)
      .add(new THREE.TorusGeometry(0.09, 0.009, 6, 16, Math.PI), trim, { at: [0, 0.21, 0] })
      .done(),
  );
export const carrierBag = (color: number) =>
  once(`carrier ${color}`, () =>
    new Assembly()
      .box(color, 0.24, 0.3, 0.1, 0, 0.15, 0)
      .box(0xf6f1e4, 0.13, 0.05, 0.104, 0, 0.17, 0)
      .add(new THREE.TorusGeometry(0.05, 0.005, 5, 12, Math.PI), 0xf6f1e4, { at: [0, 0.3, 0.04] })
      .add(new THREE.TorusGeometry(0.05, 0.005, 5, 12, Math.PI), 0xf6f1e4, { at: [0, 0.3, -0.04] })
      .done(),
  );
/** A curtain in deep folds, `w` wide, hanging from the origin. */
export const curtain = (color: number, w: number, h: number) =>
  once(`curtain ${color} ${w} ${h}`, () => {
    const a = new Assembly();
    const folds = Math.round(w / 0.11);
    for (let i = 0; i < folds; i++)
      a.add(new THREE.CylinderGeometry(0.045, 0.06, h, 8), color, {
        at: [((i + 0.5) / folds - 0.5) * w, -h / 2, (i % 2) * 0.02],
        size: [1.2, 1, 0.8],
      });
    a.add(ROD, 0xc9a24b, {
      at: [0, 0.03, 0],
      size: [0.02, w + 0.1, 0.02],
      turn: [0, 0, Math.PI / 2],
    });
    return a.done();
  });
export const pendant = (color: number) =>
  once(`pendant ${color}`, () =>
    new Assembly()
      .add(ROD, 0x1d1d1f, { at: [0, 0.55, 0], size: [0.008, 0.9, 0.008] })
      .add(new THREE.CylinderGeometry(0.05, 0.24, 0.2, 20, 1, true), color, { at: [0, 0, 0] })
      .add(FINE, color, { at: [0, 0.1, 0], size: [0.055, 0.02, 0.055] })
      .done(),
  );

// ----- the gun shop -----
export const helmet = (color: number) =>
  once(`helmet ${color}`, () =>
    new Assembly()
      .add(new THREE.SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), color, {
        size: [1, 0.95, 1.15],
      })
      .add(new THREE.CylinderGeometry(0.155, 0.165, 0.035, 18), color, { size: [1, 1, 1.16] })
      .box(0x1d2015, 0.05, 0.05, 0.03, 0, 0.08, 0.165)
      .done(),
  );
export const vest = (color: number) =>
  once(`vest ${color}`, () => {
    const a = new Assembly();
    a.add(ROD, 0x2a2d31, { at: [0, 0.55, 0], size: [0.03, 1.1, 0.03] }).add(FINE, 0x2a2d31, {
      at: [0, 0.02, 0],
      size: [0.24, 0.04, 0.24],
    });
    a.add(
      silhouette(
        [
          [0.1, 1.55],
          [0.22, 1.5],
          [0.25, 1.28],
          [0.23, 0.98],
        ],
        0.2,
      ),
      color,
    );
    for (let i = 0; i < 3; i++) {
      a.box(0x1d2015, 0.4, 0.02, 0.012, 0, 1.36 - i * 0.12, 0.122);
      a.box(0x3a4128, 0.11, 0.13, 0.05, -0.135 + i * 0.135, 1.08, 0.135);
      a.box(0x2a301d, 0.11, 0.04, 0.056, -0.135 + i * 0.135, 1.135, 0.138);
    }
    return a.done();
  });
export const vise = () =>
  once('vise', () =>
    new Assembly()
      .box(0x3f5f7a, 0.16, 0.1, 0.22, 0, 0.05, 0)
      .box(0x3f5f7a, 0.2, 0.09, 0.06, 0, 0.14, 0.03)
      .box(0x3f5f7a, 0.2, 0.09, 0.05, 0, 0.14, 0.14)
      .add(ROD, 0xb9c0c5, {
        at: [0, 0.08, 0.2],
        size: [0.018, 0.2, 0.018],
        turn: [Math.PI / 2, 0, 0],
      })
      .add(ROD, 0xb9c0c5, { at: [0, 0.08, 0.3], size: [0.01, 0.2, 0.01], turn: [0, 0, 1.2] })
      .done(),
  );
/** A gunsmith's tools hung on a board (facing +z). */
export const tools = () =>
  once('tools', () => {
    const a = new Assembly();
    for (let i = 0; i < 5; i++) {
      a.add(ROD, [0xc9402f, 0xe0a526, 0x2f6fae, 0x2a2d31, 0xc9402f][i]!, {
        at: [-0.4 + i * 0.1, 0.05, 0.03],
        size: [0.016, 0.1, 0.016],
      });
      a.add(ROD, 0xb9c0c5, { at: [-0.4 + i * 0.1, -0.06, 0.03], size: [0.006, 0.13, 0.006] });
    }
    a.box(0x9a7546, 0.03, 0.28, 0.03, 0.2, -0.03, 0.03).box(
      0x3b4045,
      0.13,
      0.045,
      0.045,
      0.2,
      0.12,
      0.03,
    );
    a.add(new THREE.TorusGeometry(0.035, 0.01, 5, 12), 0xb9c0c5, { at: [0.36, 0.08, 0.03] }).box(
      0xb9c0c5,
      0.02,
      0.2,
      0.01,
      0.36,
      -0.05,
      0.03,
    );
    return a.done();
  });

// ----- goods with a label -----
/** The unit label cylinder or box, its texture coordinates set to one cell of the sheet. */
function labelled(shape: THREE.BufferGeometry, row: BrandRow, column: number) {
  const part = shape.index ? shape.toNonIndexed() : shape.clone();
  const { u, v, w, h } = cellOf(row, column);
  const uv = part.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u + uv.getX(i) * w, v + uv.getY(i) * h);
  part.userData.keepUV = true;
  return part;
}
const wrap = (radius: number, height: number) =>
  new THREE.CylinderGeometry(radius, radius, height, 12, 1, true);
export type Good = 'can' | 'tin' | 'box' | 'bottle';
/** How much shelf each takes (m), and how tall it stands. */
export const GOODS: Record<Good, { width: number; height: number }> = {
  can: { width: 0.095, height: 0.16 },
  tin: { width: 0.115, height: 0.13 },
  box: { width: 0.19, height: 0.27 },
  bottle: { width: 0.115, height: 0.3 },
};
const labels = (kind: Good, brand: number) =>
  once(`label ${kind} ${brand}`, () => {
    if (kind === 'can') return labelled(wrap(0.042, 0.142).translate(0, 0.08, 0), 'can', brand);
    if (kind === 'tin') return labelled(wrap(0.053, 0.114).translate(0, 0.065, 0), 'tin', brand);
    if (kind === 'bottle')
      return labelled(wrap(0.0475, 0.1).translate(0, 0.105, 0), 'bottle', brand);
    return labelled(new THREE.BoxGeometry(0.18, 0.27, 0.07).translate(0, 0.135, 0), 'box', brand);
  });
const LIQUID = [0xb9dff2, 0xf2a43a, 0xf3f2ea, 0x3c1c0e, 0x5f9b46, 0xb52a1b, 0xe7a0b4, 0x2f56a8];
/** The unprinted rest: a can's ends, a bottle's glass and cap. */
const bodies = (kind: Good, brand: number) =>
  kind === 'box'
    ? null
    : once(kind === 'bottle' ? `body bottle ${brand}` : `body ${kind}`, () => {
        const a = new Assembly();
        if (kind === 'bottle')
          return a
            .add(new THREE.CylinderGeometry(0.046, 0.046, 0.19, 12), LIQUID[brand]!, {
              at: [0, 0.095, 0],
            })
            .add(new THREE.CylinderGeometry(0.018, 0.046, 0.065, 12), LIQUID[brand]!, {
              at: [0, 0.222, 0],
            })
            .add(ROD, [0x1f5fae, 0xd7263d, 0x3fa7d6, 0x2a2d31][brand % 4]!, {
              at: [0, 0.27, 0],
              size: [0.02, 0.032, 0.02],
            })
            .done();
        const r = kind === 'can' ? 0.042 : 0.054,
          h = kind === 'can' ? 0.16 : 0.13;
        a.add(new THREE.CylinderGeometry(r * 0.84, r, 0.011, 12), 0xc3c9cd, {
          at: [0, h - 0.004, 0],
        });
        a.add(new THREE.CylinderGeometry(r, r * 0.84, 0.01, 12), 0xc3c9cd, { at: [0, 0.005, 0] });
        return a.done();
      });
/** A flat print (poster, newspaper, box side) of width and height one, facing +z. */
export const print = (index: number) =>
  once(`print ${index}`, () => labelled(new THREE.PlaneGeometry(1, 1), 'print', index));
export const printedBox = (index: number) =>
  once(`printed box ${index}`, () => labelled(new THREE.BoxGeometry(1, 1, 1), 'print', index));

/** Puts stock in the city: everything drawn from the one batch, only near the player. */
export class Shopfitter {
  constructor(
    private readonly city: City,
    /** The floor everything stands on. */
    readonly floor: number,
    private readonly rng: () => number,
  ) {}
  /** An item of stock, standing on the floor unless `y` lifts it; it faces `angle` (0 is +z). */
  put(
    shape: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    angle = 0,
    scale = 1,
    glossy = false,
  ) {
    const m = this.city.materials;
    this.city.stock.add(
      shape,
      shape.userData.keepUV ? m.brands : glossy ? m.gloss : m.stock,
      x,
      this.floor + y,
      z,
      scale,
      scale,
      scale,
      angle,
    );
  }
  poster(index: number, x: number, y: number, z: number, w: number, h: number, angle: number) {
    const { stock, materials: m } = this.city;
    const dx = Math.sin(angle),
      dz = Math.cos(angle);
    stock.add(BOX, m.dark, x, this.floor + y, z, w + 0.08, h + 0.08, 0.03, angle);
    stock.add(print(index), m.brands, x + dx * 0.02, this.floor + y, z + dz * 0.02, w, h, 1, angle);
  }
  /** Cartons or crates with a printed side, `count` high. */
  cartons(
    index: number,
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    count = 1,
    angle = 0,
    y = 0,
  ) {
    for (let i = 0; i < count; i++)
      this.city.stock.add(
        printedBox(index),
        this.city.materials.brands,
        x + (this.rng() - 0.5) * 0.04,
        this.floor + y + h * (i + 0.5),
        z,
        w,
        h,
        d,
        angle + (this.rng() - 0.5) * 0.16,
      );
  }
  /** A colored box, for fittings. */
  slab(
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle = 0,
  ) {
    this.city.stock.add(BOX, material, x, this.floor + y, z, w, h, d, angle);
  }
  /** In the way across its own height. */
  solid(minX: number, maxX: number, minZ: number, maxZ: number, height: number) {
    const minY = this.floor,
      maxY = this.floor + height;
    this.city.colliders.push({ minX, maxX, minZ, maxZ, minY, maxY });
    this.city.solids.push({ minX, maxX, minZ, maxZ, minY, maxY });
  }
  /**
   * A run of shelf along x or z, faced up with runs of the same product two deep, its front
   * toward `angle`. `kinds` is what the shelf is for.
   */
  shelf(
    axis: 'x' | 'z',
    at: number,
    y: number,
    from: number,
    to: number,
    angle: number,
    kinds: readonly Good[],
    clear = 0.34,
  ) {
    const back = axis === 'z' ? Math.sin(angle) : Math.cos(angle);
    let along = from;
    while (along < to - 0.1) {
      const kind = kinds[Math.floor(this.rng() * kinds.length)]!;
      const { width, height } = GOODS[kind];
      const brand = Math.floor(this.rng() * 8);
      const run = kind === 'box' ? 2 + Math.floor(this.rng() * 3) : 4 + Math.floor(this.rng() * 5);
      const tiers = kind === 'tin' && clear > height * 2 + 0.03 ? 2 : 1;
      const label = labels(kind, brand),
        body = bodies(kind, brand);
      for (let i = 0; i < run && along + width <= to; i++, along += width) {
        // Somebody has taken one here and there.
        const gone = this.rng() < 0.05;
        for (let row = gone ? 1 : 0; row < 2; row++)
          for (let tier = 0; tier < tiers; tier++) {
            const off = at - back * row * (kind === 'box' ? 0.08 : width);
            const x = axis === 'z' ? off : along + width / 2,
              z = axis === 'z' ? along + width / 2 : off;
            const turn = angle + (kind === 'box' ? 0 : (this.rng() - 0.5) * 0.7);
            this.put(label, x, y + tier * height, z, turn);
            if (body) this.put(body, x, y + tier * height, z, turn, 1, true);
          }
      }
      along += 0.015;
    }
  }
}
