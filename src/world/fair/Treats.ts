import * as THREE from 'three';
import { foodById } from '../../../shared/fair.js';
import { seededRandom } from '../../core/math.js';
import { Kit, bulbCloud, type Bulb } from './Kit.js';

/** Sweets and snacks, each at its real size, y up and standing on 0. */
export const SILVER = 0xe9edf0,
  CASHEW = 0xf2e3bd,
  PISTA = 0x9dbb6a,
  SYRUP = 0xf08a1c;

/** A square of barfi cut on the slant, with silver leaf and a sliver of pistachio. */
export function barfi(kit: Kit, x: number, y: number, z: number, ry = 0, color = CASHEW, s = 1) {
  kit.in({ x, y, z, ry, sx: s, sy: s, sz: s }, () => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.032, 0);
    shape.lineTo(0, -0.021);
    shape.lineTo(0.032, 0);
    shape.lineTo(0, 0.021);
    const slab = new THREE.ExtrudeGeometry(shape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelSize: 0.0018,
      bevelThickness: 0.0018,
      bevelSegments: 1,
    }).rotateX(-Math.PI / 2);
    kit.add(slab, color, { y: 0.002 });
    kit.box(0.03, 0.0008, 0.018, SILVER, 0.002, 0.0185, 0, { ry: 0.3 }, 'gloss');
    kit.box(0.011, 0.003, 0.004, PISTA, 0, 0.02, 0, { ry: 0.8 });
  });
}
/** A jalebi: one line of batter wound into a coil and crossed over itself, wet with syrup. */
export function jalebi(kit: Kit, x: number, y: number, z: number, ry = 0, s = 1, turns = 3.1) {
  const points: [number, number, number][] = [];
  const steps = Math.max(8, Math.round(turns * 9));
  for (let i = 0; i <= steps; i++) {
    const t = i / 9,
      a = t * Math.PI * 2;
    const r = 0.012 + 0.0115 * t + 0.002 * Math.sin(a * 2.3);
    points.push([Math.cos(a) * r, 0.006 + 0.003 * Math.sin(a * 3), Math.sin(a) * r]);
  }
  if (turns > 3) points.push([0, 0.014, 0.005], [-0.034, 0.011, -0.012]);
  kit.in({ x, y, z, ry, sx: s, sy: s, sz: s }, () =>
    kit.tube(points, 0.0056, SYRUP, 'gloss', points.length * 2, false, 5),
  );
}
/** A steamed dumpling: a round of dough pleated up to a twist. */
export function momo(kit: Kit, x: number, y: number, z: number, s = 1) {
  const profile: [number, number][] = [
    [0.001, 0],
    [0.024, 0.002],
    [0.0275, 0.011],
    [0.022, 0.022],
    [0.009, 0.029],
    [0.004, 0.0335],
    [0.0005, 0.034],
  ];
  const body = new THREE.LatheGeometry(
    profile.map(([r, h]) => new THREE.Vector2(r, h)),
    20,
  );
  const p = body.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)),
      h = p.getY(i) / 0.034;
    const pleat = 1 + 0.13 * h * Math.sin(a * 10 + h * 3);
    p.setX(i, p.getX(i) * pleat);
    p.setZ(i, p.getZ(i) * pleat);
  }
  body.computeVertexNormals();
  kit.add(body, 0xf3ead6, { x, y, z, sx: s, sy: s, sz: s }, 'gloss');
}
export function selroti(kit: Kit, x: number, y: number, z: number, place = {}, r = 0.06) {
  kit.in({ x, y, z, ...place }, () =>
    kit.add(
      new THREE.TorusGeometry(r, r * 0.2, 7, 22).rotateX(-Math.PI / 2),
      (px, _y, pz) => (Math.sin(px * 420) * Math.cos(pz * 380) > 0.2 ? 0xa8602a : 0xc67c3a),
      { y: r * 0.2 },
      'gloss',
    ),
  );
}
export function puri(kit: Kit, x: number, y: number, z: number, r = 0.021) {
  kit.bead(r, 0xd9a254, x, y, z, 'gloss', 0.86);
}
/** One piece of popped corn: three lumps. */
export function popped(kit: Kit, x: number, y: number, z: number, a: number, s = 1) {
  const r = 0.0085 * s;
  kit.bead(r, 0xfff6dc, x, y, z);
  kit.bead(r * 0.8, 0xfbe7ad, x + Math.cos(a) * r, y + r * 0.4, z + Math.sin(a) * r);
}
/** Spun sugar on a stick: lumps on a ball, `left` of it uneaten. */
export function floss(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  color = 0xff9fcb,
  left = 1,
  s = 1,
) {
  const rng = seededRandom(77);
  kit.in({ x, y, z, sx: s, sy: s, sz: s }, () => {
    kit.cyl(0.004, 0.005, 0.34, 0xf3ecd8, 0, 0.17, 0, 6);
    if (left <= 0.02) return;
    const geometry = new THREE.IcosahedronGeometry(0.115, 3);
    const p = geometry.attributes.position!;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n =
        Math.sin(v.x * 62 + 1) * Math.cos(v.y * 55) * 0.09 + Math.sin(v.z * 71 + v.y * 40) * 0.07;
      // Eaten from the top corner nearest the face.
      const bite = left < 1 && v.y * 0.5 + v.z > 0.12 * left - 0.02 ? 0.45 + 0.4 * left : 1;
      v.multiplyScalar((1 + n) * bite);
      p.setXYZ(i, v.x, v.y * 1.12, v.z);
    }
    geometry.computeVertexNormals();
    kit.add(geometry, color, { y: 0.37 });
    for (let i = 0; i < 10 * left; i++) {
      const a = rng() * 6.28,
        h = rng() * 2 - 1,
        r = Math.sqrt(1 - h * h) * 0.105;
      kit.bead(
        0.028 + rng() * 0.02,
        color,
        Math.cos(a) * r,
        0.37 + h * 0.11,
        -Math.abs(Math.sin(a)) * r,
      );
    }
  });
}
/** A cone rolled from a page of newspaper. */
function paperCone(kit: Kit, h: number, r: number) {
  kit.add(
    new THREE.CylinderGeometry(r, 0.006, h, 14, 1, true),
    (_x, y, z) => (Math.sin(y * 520) > 0.55 && Math.sin(z * 260) > -0.4 ? 0xa8a59b : 0xeae5d6),
    { y: h / 2 },
    'cloth',
  );
}
/** A bowl made of sal leaves, stitched with splinters. */
export function leafPlate(kit: Kit, r = 0.075) {
  kit.add(
    new THREE.LatheGeometry(
      [
        [0.001, 0.004],
        [r * 0.6, 0.004],
        [r, 0.024],
        [r * 1.05, 0.029],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      14,
    ),
    (x, _y, z) => (Math.abs(Math.sin(Math.atan2(z, x) * 5)) < 0.12 ? 0x4c6b2c : 0x6f8f3e),
    {},
    'cloth',
  );
}

/**
 * What someone holds and eats, as it looks with `left` (1 to 0) still uneaten. Its grip is
 * at the origin and it stands up along y; the bitten side is toward −z, the eater's mouth.
 */
function treat(kit: Kit, id: string, left: number) {
  const rng = seededRandom(9);
  switch (id) {
    case 'barfi': {
      leafPlate(kit, 0.06);
      const pieces = Math.ceil(left * 4);
      for (let i = 0; i < pieces; i++)
        barfi(
          kit,
          (i % 2 ? 0.024 : -0.024) * 0.9,
          0.006 + Math.floor(i / 4) * 0.018,
          i < 2 ? -0.018 : 0.02,
          i * 0.35,
          i === 1 ? 0xb8cf86 : i === 2 ? 0xe7b27a : CASHEW,
        );
      break;
    }
    case 'jalebi':
      leafPlate(kit, 0.066);
      for (let i = 0; i < Math.ceil(left * 3); i++)
        jalebi(kit, i === 1 ? 0.018 : -0.012, 0.008 + i * 0.012, i * 0.012 - 0.012, i * 2, 0.95);
      break;
    case 'momo': {
      leafPlate(kit, 0.085);
      for (let i = 0; i < Math.ceil(left * 6); i++) {
        const a = (i / 5) * Math.PI * 2;
        momo(kit, i < 5 ? Math.cos(a) * 0.048 : 0, 0.007, i < 5 ? Math.sin(a) * 0.048 : 0, 0.95);
      }
      kit.cyl(0.018, 0.015, 0.012, 0xd2401f, 0.07, 0.03, 0.03, 10, 'gloss');
      break;
    }
    case 'chatpate': {
      paperCone(kit, 0.16, 0.045);
      const top = 0.1 + 0.055 * left;
      for (let i = 0; i < 46; i++) {
        const a = rng() * 6.28,
          r = Math.sqrt(rng()) * (0.03 + 0.012 * left);
        const c = [0xf3dfae, 0xf3dfae, 0xf0d28d, 0xc9472d, 0x7d9b3c, 0xb7547f, 0xe8b54a][i % 7]!;
        kit.bead(0.006 + rng() * 0.004, c, Math.cos(a) * r, top + rng() * 0.014, Math.sin(a) * r);
      }
      break;
    }
    case 'panipuri':
      leafPlate(kit, 0.07);
      for (let i = 0; i < Math.ceil(left * 6); i++) {
        const a = (i / 5) * Math.PI * 2;
        const x = i < 5 ? Math.cos(a) * 0.043 : 0,
          z = i < 5 ? Math.sin(a) * 0.043 : 0;
        puri(kit, x, 0.026, z);
        kit.cyl(0.009, 0.007, 0.004, 0x5d7c2a, x, 0.044, z, 8, 'gloss');
      }
      break;
    case 'selroti':
      kit.box(0.07, 0.002, 0.07, 0xeae5d6, 0, 0.0, 0.03, { rx: 0.2 });
      if (left > 0.02)
        kit.add(
          new THREE.TorusGeometry(0.066, 0.0135, 7, 26, Math.PI * 2 * Math.max(0.16, left)).rotateZ(
            -Math.PI / 2 - Math.PI * Math.max(0.16, left),
          ),
          (x, y) => (Math.sin(x * 420) * Math.cos(y * 380) > 0.2 ? 0xa8602a : 0xc67c3a),
          { y: 0.075 },
          'gloss',
        );
      break;
    case 'candyfloss':
      floss(kit, 0, -0.06, 0, 0xff9fcb, left);
      break;
    case 'popcorn': {
      const tub = new THREE.CylinderGeometry(0.052, 0.038, 0.15, 16, 1, true);
      kit.add(
        tub,
        (x, _y, z) => (Math.floor((Math.atan2(z, x) / Math.PI) * 8 + 8) % 2 ? 0xd4252f : 0xfff7ea),
        { y: 0.075 },
        'cloth',
      );
      const top = 0.05 + 0.105 * left;
      for (let i = 0; i < 34; i++) {
        const a = i * 2.399,
          r = Math.sqrt(i / 34) * (0.036 + 0.012 * left);
        popped(kit, Math.cos(a) * r, top + (1 - i / 34) * 0.028 * left, Math.sin(a) * r, a);
      }
      break;
    }
    case 'kulfi': {
      kit.box(0.011, 0.12, 0.004, 0xd9b98a, 0, 0.0, 0);
      const h = 0.115 * left;
      if (h > 0.005)
        kit.lathe(
          [
            [0.001, 0],
            [0.024, 0.002],
            [0.02 + 0.004 * (1 - left), h * 0.7],
            [0.015 + 0.006 * (1 - left), h],
            [0.001, h + 0.003],
          ],
          (x, y, z) =>
            Math.sin(x * 700 + y * 310) * Math.cos(z * 640) > 0.72 ? 0x5f7f35 : 0xdfe3ae,
          { y: 0.045 },
          'gloss',
          14,
        );
      break;
    }
    case 'chiya': {
      const glass = new THREE.CylinderGeometry(0.031, 0.025, 0.085, 12, 1, true);
      kit.add(glass, (_x, y) => (y > 0.03 ? 0xdfe9ea : 0xb8875a), { y: 0.0425 }, 'cloth');
      kit.cyl(
        0.028,
        0.025,
        0.012 + 0.056 * left,
        0xb57842,
        0,
        0.008 + 0.028 * left,
        0,
        12,
        'gloss',
      );
      break;
    }
    case 'pinwheel':
      kit.cyl(0.005, 0.005, 0.42, 0xf3ecd8, 0, 0.13, 0, 6);
      break;
    case 'balloon':
      // The string; what floats on the end of it is a part that sways (see handheld).
      break;
    case 'flute':
      kit.cyl(0.011, 0.011, 0.44, 0xd1a45c, 0, 0, 0, 10, 'gloss', { rz: Math.PI / 2 });
      for (let i = 0; i < 6; i++) kit.bead(0.0042, 0x2c1d10, -0.02 - i * 0.026, 0.0095, 0);
      for (const x of [-0.19, 0.06, 0.2])
        kit.ring(0.0115, 0.0016, 0xb8303a, { x, rz: Math.PI / 2 });
      break;
    case 'teddy':
      plush(kit, 0.34, 0xb47a45, 0xe9cfa3, 0xb47a45);
      break;
    case 'panda':
      plush(kit, 0.62, 0xf4f1ea, 0xf4f1ea, 0x23252b);
      break;
    case 'sparkler':
      kit.cyl(0.0022, 0.0022, 0.3, 0x3d3f45, 0, 0.12, 0, 5);
      break;
  }
}
/** A soft toy `h` m tall, sitting, its back to +z. */
export function plush(kit: Kit, h: number, fur: number, belly: number, limbs: number) {
  kit.in({ sx: h, sy: h, sz: h }, () => {
    kit.ball(0.25, fur, 0, 0.27, 0, 'matt', 1.08);
    kit.ball(0.19, belly, 0, 0.27, -0.1, 'matt', 1.05);
    kit.ball(0.225, fur, 0, 0.66, -0.02, 'matt', 0.94);
    kit.ball(0.085, belly, 0, 0.61, -0.21, 'matt', 0.8);
    kit.bead(0.028, 0x1d1a1a, 0, 0.64, -0.29, 'gloss');
    for (const s of [-1, 1]) {
      kit.ball(0.085, limbs, s * 0.18, 0.84, 0.01);
      kit.ball(0.05, belly, s * 0.18, 0.84, -0.055);
      if (limbs !== fur) kit.ball(0.058, limbs, s * 0.085, 0.69, -0.185, 'matt', 1.25);
      kit.bead(0.024, 0x141212, s * 0.082, 0.7, -0.225, 'gloss');
      kit.in({ x: s * 0.24, y: 0.36, z: -0.08, rx: 0.9, rz: s * 0.55 }, () =>
        kit.ball(0.082, limbs, 0, 0, 0, 'matt', 2),
      );
      kit.in({ x: s * 0.17, y: 0.1, z: -0.22, rx: 1.45, rz: s * 0.2 }, () =>
        kit.ball(0.1, limbs, 0, 0, 0, 'matt', 1.7),
      );
      kit.ball(0.062, belly, s * 0.2, 0.11, -0.4);
    }
    kit.box(0.16, 0.05, 0.03, 0xd5303c, 0, 0.47, -0.21, { rz: 0.2 });
    kit.box(0.16, 0.05, 0.03, 0xd5303c, 0, 0.47, -0.21, { rz: -0.2 });
  });
}

/** How something is carried: gripped at the side or held up in front. */
export interface Held {
  group: THREE.Group;
  /** Turns or floats by itself. */
  update?: (time: number) => void;
}
/** Models already made: the same bite of the same thing is one set of meshes, cloned. */
const made = new Map<string, THREE.Group>();
const BALLOONS = [0xe8303a, 0x2f7fe0, 0xf5b81e, 0x35a85a, 0xd94fa5];
/** Something to hold, `eaten` bites into it. */
export function handheld(id: string, eaten = 0): Held {
  const food = foodById(id);
  const left = food ? Math.max(0, 1 - eaten / food.bites) : 1;
  const key = `${id}/${left.toFixed(2)}`;
  let model = made.get(key);
  if (!model) {
    model = new THREE.Group();
    const kit = new Kit();
    treat(kit, id, left);
    kit.build(model, { shadows: false, name: id });
    made.set(key, model);
  }
  const group = model.clone();
  if (id === 'pinwheel') {
    const wheel = new THREE.Group();
    const kit = new Kit();
    for (let i = 0; i < 6; i++)
      kit.in({ rz: (i / 6) * Math.PI * 2 }, () =>
        kit.quads(
          [
            [
              [0, 0, 0.004],
              [0.03, 0.05, 0.03],
            ],
            [
              [0, 0.125, 0.004],
              [0.062, 0.1, 0.006],
            ],
          ],
          [0xe8303a, 0xf5b81e, 0x2f7fe0][i % 3]!,
          'cloth',
        ),
      );
    kit.bead(0.012, 0xf4c64a, 0, 0, 0.014, 'gloss');
    kit.build(wheel, { shadows: false });
    wheel.position.set(0, 0.34, -0.012);
    wheel.rotation.y = Math.PI;
    group.add(wheel);
    return { group, update: (time) => (wheel.rotation.z = time * 5 + Math.sin(time * 0.7) * 3) };
  }
  if (id === 'balloon') {
    const float = new THREE.Group();
    const kit = new Kit();
    balloon(kit, 0, 1.15, 0, BALLOONS[0]!);
    kit.tube(
      [
        [0, 0, 0],
        [0.02, 0.4, 0.01],
        [-0.01, 0.8, 0],
        [0, 1.13, 0],
      ],
      0.0018,
      0xf4f1ea,
      'matt',
      12,
      false,
      3,
    );
    kit.build(float, { shadows: false });
    group.add(float);
    return {
      group,
      update: (time) =>
        float.rotation.set(Math.sin(time * 1.1) * 0.09 + 0.05, 0, Math.sin(time * 0.83) * 0.11),
    };
  }
  if (id === 'sparkler') {
    const kit = new Kit();
    kit.build(group);
    const sparks: Bulb[] = [];
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4,
        h = ((i * 7) % 13) / 6.5 - 1,
        r = 0.03 + ((i * 5) % 11) * 0.009;
      sparks.push({
        x: Math.cos(a) * r,
        y: 0.27 + h * r,
        z: Math.sin(a) * r,
        color: i % 3 ? 0xffd27a : 0xffffff,
        phase: (i * 0.37) % 1,
        size: i ? 0.03 : 0.1,
      });
    }
    const cloud = bulbCloud(sparks);
    group.add(cloud);
    return {
      group,
      update: (time) => {
        cloud.rotation.y = time * 23;
        cloud.scale.setScalar(0.75 + 0.5 * Math.abs(Math.sin(time * 31)));
        cloud.position.y = 0.27 * (1 - cloud.scale.y);
      },
    };
  }
  return { group };
}
export function balloon(kit: Kit, x: number, y: number, z: number, color: number, r = 0.15) {
  kit.lathe(
    [
      [0.004, 0],
      [0.02, 0.012],
      [r * 0.55, r * 0.5],
      [r * 0.93, r * 1.15],
      [r, r * 1.6],
      [r * 0.86, r * 2.1],
      [r * 0.5, r * 2.42],
      [0.001, r * 2.52],
    ],
    color,
    { x, y, z },
    'gloss',
    14,
  );
  kit.bead(0.014, color, x, y, z);
}
