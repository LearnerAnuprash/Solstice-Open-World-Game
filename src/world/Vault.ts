import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { seededRandom } from '../core/math.js';

const painted = (metalness: number, roughness: number) =>
  new THREE.MeshStandardMaterial({ vertexColors: true, metalness, roughness });
const LOOKS = {
  steel: painted(0.7, 0.42),
  bright: painted(0.9, 0.24),
  dull: painted(0.05, 0.85),
  lit: new THREE.MeshStandardMaterial({
    color: 0x111111,
    emissive: 0x7dff9a,
    emissiveIntensity: 1.6,
  }),
};
type Look = keyof typeof LOOKS;
const tint = new THREE.Color(),
  spot = new THREE.Matrix4(),
  turn = new THREE.Quaternion(),
  lean = new THREE.Euler();

/** Parts of one look, merged into one mesh. */
class Parts {
  private readonly held = new Map<Look, THREE.BufferGeometry[]>();
  add(
    look: Look,
    geometry: THREE.BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    [rx, ry, rz]: readonly [number, number, number] = [0, 0, 0],
  ) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    part.applyMatrix4(
      spot.compose(
        new THREE.Vector3(x, y, z),
        turn.setFromEuler(lean.set(rx, ry, rz)),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    part.deleteAttribute('uv');
    tint.set(color);
    const count = part.attributes.position!.count,
      colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const list = this.held.get(look);
    if (list) list.push(part);
    else this.held.set(look, [part]);
  }
  into<T extends THREE.Object3D>(parent: T, shadows = true) {
    for (const [look, parts] of this.held) {
      const mesh = new THREE.Mesh(mergeGeometries(parts)!, LOOKS[look]);
      mesh.castShadow = shadows && look !== 'lit';
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    return parent;
  }
}
const block = (w: number, h: number, d: number, r = 0.01) =>
  new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const rod = (r: number, long: number, sides = 14) => new THREE.CylinderGeometry(r, r, long, sides);
const ACROSS = [0, 0, Math.PI / 2] as const,
  AWAY = [Math.PI / 2, 0, 0] as const;

/** The face of a flat box that stands out toward +z with its edges broken; no back or bottom. */
function face(w: number, h: number, deep: number, edge: number) {
  const x = w / 2,
    y = h / 2,
    a = x - edge,
    b = y - edge,
    low = deep - edge;
  const rim = [
    [-x, -y, 0],
    [x, -y, 0],
    [x, y, 0],
    [-x, y, 0],
  ].map(([p, q]) => [p!, q!, low]);
  const top = [
    [-a, -b, deep],
    [a, -b, deep],
    [a, b, deep],
    [-a, b, deep],
  ];
  const at: number[] = [];
  const quad = (p: number[], q: number[], r: number[], s: number[]) =>
    at.push(...p, ...q, ...r, ...p, ...r, ...s);
  quad(top[0]!, top[1]!, top[2]!, top[3]!);
  for (let i = 0; i < 4; i++) quad(rim[i]!, rim[(i + 1) % 4]!, top[(i + 1) % 4]!, top[i]!);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.computeVertexNormals();
  return geometry;
}
const SHADES = [0xa9b0b3, 0xa2a9ad, 0xb0b6b8, 0x9ba3a8];
/** A wall of safe-deposit boxes `wide` by `high`, standing on y = 0 and facing +z. */
function deposits(parts: Parts, wide: number, high: number, at: THREE.Matrix4, seed: number) {
  const random = seededRandom(seed);
  const here = new THREE.Vector3(),
    way = new THREE.Euler().setFromRotationMatrix(at);
  const put = (
    look: Look,
    shape: THREE.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
  ) => {
    here.set(x, y, z).applyMatrix4(at);
    parts.add(look, shape, color, here.x, here.y, here.z, [way.x, way.y, way.z]);
  };
  put('steel', new THREE.BoxGeometry(wide, high, 0.03), 0x474e53, 0, high / 2, 0);
  // Small ones at the top, the great ones by the floor.
  const rows: number[] = [];
  for (let y = 0.03; y < high - 0.14;) {
    const tall = y < high * 0.3 ? 0.3 : y < high * 0.62 ? 0.2 : 0.13;
    if (y + tall > high - 0.02) break;
    rows.push(y, tall);
    y += tall;
  }
  const lock = new THREE.CircleGeometry(0.014, 8);
  for (let r = 0; r < rows.length; r += 2) {
    const y = rows[r]!,
      tall = rows[r + 1]!,
      n = Math.round(wide / (tall > 0.25 ? 0.5 : 0.34)),
      each = wide / n;
    const front = face(each - 0.014, tall - 0.014, 0.022, 0.006),
      plate = new THREE.PlaneGeometry(0.07, 0.024);
    for (let i = 0; i < n; i++) {
      const x = -wide / 2 + (i + 0.5) * each,
        mid = y + tall / 2;
      put('steel', front, SHADES[Math.floor(random() * SHADES.length)]!, x, mid, 0.016);
      put('dull', plate, 0x1d2022, x - each * 0.24, mid, 0.0395);
      for (const k of [0.06, 0.13]) put('bright', lock, 0xc9a659, x + each * k + 0.02, mid, 0.0395);
    }
  }
}

/** The room behind the great door: deposit boxes, the benches, the sorting table, the gate. */
export function fitVault(cx: number, floor: number, cz: number) {
  const parts = new Parts();
  const at = (x: number, y: number, z: number, angle: number) =>
    new THREE.Matrix4().makeRotationY(angle).setPosition(x, y, z);
  for (const side of [-1, 1]) {
    deposits(
      parts,
      7.5,
      1.86,
      at(cx + side * 5.18, floor + 1.12, cz - 20.25, (-side * Math.PI) / 2),
      side + 3,
    );
    // The benches the money stands on: a steel top over drawers.
    parts.add(
      'bright',
      block(0.94, 0.05, 7.56),
      0xb4babd,
      cx + side * 4.76,
      floor + 1.045,
      cz - 20.25,
    );
    for (let i = 0; i < 9; i++)
      for (let k = 0; k < 3; k++) {
        const z = cz - 23.6 + i * 0.835,
          y = floor + 0.24 + k * 0.29;
        parts.add('steel', block(0.03, 0.27, 0.8), 0x69747b, cx + side * 4.335, y, z);
        parts.add('bright', rod(0.009, 0.2, 8), 0xd0d5d7, cx + side * 4.3, y + 0.05, z, AWAY);
      }
  }
  deposits(parts, 8.2, 3.5, at(cx, floor + 0.12, cz - 24.52, 0), 9);
  // Floor: dark rubber, with a steel strip round it.
  parts.add('dull', new THREE.BoxGeometry(8.7, 0.012, 9.2), 0x3b4043, cx, floor + 0.012, cz - 20);
  for (const side of [-1, 1])
    parts.add(
      'bright',
      new THREE.BoxGeometry(0.05, 0.016, 9.2),
      0xaeb4b6,
      cx + side * 4.1,
      floor + 0.014,
      cz - 20,
    );
  // Ribs across the ceiling, a cable tray and the sprinkler pipe.
  for (let z = -24; z <= -16; z += 2)
    parts.add('steel', block(11.4, 0.14, 0.16), 0x7d868b, cx, floor + 3.9, cz + z);
  parts.add('steel', rod(0.035, 9, 10), 0x9b2f26, cx + 2.4, floor + 3.78, cz - 20, AWAY);
  // The sorting table: a counting machine, trays of notes, coin bags and a ledger.
  const top = floor + 0.9,
    z0 = cz - 22.6;
  parts.add('bright', block(2.9, 0.045, 1.3), 0xb4babd, cx, top + 0.02, z0);
  const machine = cx + 0.85;
  parts.add('dull', block(0.34, 0.2, 0.3, 0.03), 0xd9dcda, machine, top + 0.14, z0);
  parts.add(
    'dull',
    block(0.3, 0.13, 0.2, 0.02),
    0x2a2e31,
    machine,
    top + 0.29,
    z0 - 0.04,
    [0.45, 0, 0],
  );
  parts.add(
    'lit',
    new THREE.BoxGeometry(0.1, 0.03, 0.004),
    0,
    machine - 0.07,
    top + 0.19,
    z0 + 0.152,
  );
  for (let i = 0; i < 3; i++) {
    const x = cx - 1.1 + i * 0.52;
    parts.add('dull', block(0.44, 0.05, 0.34, 0.01), 0x2f4a57, x, top + 0.065, z0 + 0.22);
    for (let k = 0; k < 6; k++) {
      const nx = x - 0.12 + (k % 3) * 0.12,
        nz = z0 + 0.14 + Math.floor(k / 3) * 0.17;
      parts.add('dull', block(0.09, 0.05, 0.155, 0.004), 0x87a384, nx, top + 0.11, nz);
      parts.add('dull', block(0.092, 0.052, 0.032, 0.004), 0xe8e2cc, nx, top + 0.11, nz);
    }
  }
  const bag = new THREE.SphereGeometry(0.13, 16, 12);
  const skin = bag.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < skin.count; i++) {
    const y = skin.getY(i),
      neck = THREE.MathUtils.smoothstep(y, 0.04, 0.13);
    skin.setXYZ(
      i,
      skin.getX(i) * (1 - neck * 0.55),
      Math.max(-0.1, y) + neck * 0.07,
      skin.getZ(i) * (1 - neck * 0.55),
    );
  }
  bag.computeVertexNormals();
  for (const [x, z, a] of [
    [-1.05, -0.32, 0],
    [-0.78, -0.36, 1],
    [-0.9, -0.14, 2],
    [0.2, -0.34, 0.6],
  ] as const) {
    parts.add('dull', bag, 0xb7a07a, cx + x, top + 0.14, z0 + z, [0, a, 0]);
    parts.add(
      'dull',
      new THREE.TorusGeometry(0.052, 0.009, 6, 16),
      0x7a2f28,
      cx + x,
      top + 0.24,
      z0 + z,
      AWAY,
    );
  }
  // The day gate, folded back against the wall inside.
  const gate = cz - 15.62;
  for (let i = 0; i <= 12; i++)
    parts.add('bright', rod(0.016, 2.9, 8), 0xbfc5c7, cx - 1.85 - i * 0.19, floor + 1.5, gate);
  for (const y of [0.08, 1.2, 2.94])
    parts.add('steel', block(2.4, 0.07, 0.05), 0x8b9499, cx - 2.99, floor + y, gate);
  const room = parts.into(new THREE.Group(), false);
  room.name = 'Vault room';
  return room;
}

/** How wide the opening is at the floor, each side of its middle, m. */
export const VAULT_WAY = 1;
/** A plate `wide` each side with a round way through it that is flat at the floor. */
function plate(R: number, W: number, wide: number, high: number, depth: number) {
  const Y = 1.75,
    shape = new THREE.Shape();
  const start = Math.atan2(-Math.sqrt(R * R - W * W), W);
  shape.moveTo(-wide, 0).lineTo(-W, 0);
  for (let i = 0; i <= 64; i++) {
    const a = Math.PI - start - (i / 64) * (Math.PI - 2 * start);
    shape.lineTo(Math.cos(a) * R, Y + Math.sin(a) * R);
  }
  shape.lineTo(W, 0).lineTo(wide, 0).lineTo(wide, high).lineTo(-wide, high).lineTo(-wide, 0);
  return {
    start,
    geometry: new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }),
  };
}
/** The steel round the opening, which the round door closes against; from the floor. */
export function vaultFrame() {
  const R = 1.68,
    Y = 1.75;
  const parts = new Parts();
  const { start, geometry } = plate(R, VAULT_WAY, 2.2, 3.8, 0.2);
  parts.add('steel', geometry, 0x8d969b);
  // The surround on the hall's side, which the door sits in.
  parts.add('steel', plate(1.8, VAULT_WAY + 0.1, 2.3, 3.86, 0.56).geometry, 0x7b858b, 0, 0, 0.2);
  for (const x of [-1, 1])
    for (let k = 0; k < 7; k++)
      if (x > 0 || Math.abs(k - 3) !== 1)
        parts.add('bright', rod(0.035, 0.03, 12), 0xc6cccf, x * 2.18, 0.2 + k * 0.57, 0.77, AWAY);
  // The seat the door's bolts shoot into.
  for (let i = 0; i < 20; i++) {
    const a = start + 0.12 + (i / 19) * (Math.PI - 2 * start - 0.24);
    parts.add(
      'dull',
      rod(0.05, 0.02, 12),
      0x14171a,
      Math.cos(a) * (R - 0.004),
      Y + Math.sin(a) * (R - 0.004),
      0.1,
      [0, 0, a + Math.PI / 2],
    );
  }
  const frame = parts.into(new THREE.Group());
  frame.name = 'Vault frame';
  return frame;
}

/** What the round door wears: stepped rings, bolts, its hinge and maker's plate. */
export function dressVaultDoor(door: THREE.Group, x: number) {
  const parts = new Parts();
  const ring = (r: number, thick: number, z: number, color: number) =>
    parts.add('bright', new THREE.TorusGeometry(r, thick, 10, 64), color, x, 0, z);
  ring(1.7, 0.045, 0.27, 0xc6cccf);
  ring(1.22, 0.022, 0.28, 0xc6cccf);
  ring(0.78, 0.03, 0.285, 0xc9a659);
  parts.add('steel', rod(1.2, 0.03, 64), 0x7b858b, x, 0, 0.28, AWAY);
  parts.add('bright', rod(0.16, 0.14, 28), 0xc9a659, x, 0, 0.36, AWAY);
  // The bolt work: rods from the middle out to the rim.
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    parts.add(
      'bright',
      rod(0.026, 0.42, 10),
      0xd5dadc,
      x + Math.cos(a) * 1,
      Math.sin(a) * 1,
      0.31,
      [0, 0, a + Math.PI / 2],
    );
    parts.add(
      'steel',
      block(0.13, 0.1, 0.06),
      0x4d565c,
      x + Math.cos(a) * 1.02,
      Math.sin(a) * 1.02,
      0.31,
      [0, 0, a],
    );
  }
  // Behind: the drum the bolts stand out of, and the works that drive them.
  parts.add('steel', rod(1.5, 0.12, 64), 0x8d969b, x, 0, -0.33, AWAY);
  parts.add('dull', rod(1.02, 0.02, 48), 0x23282b, x, 0, -0.4, AWAY);
  parts.add('bright', new THREE.TorusGeometry(1.04, 0.035, 10, 64), 0xc6cccf, x, 0, -0.4);
  parts.add('bright', rod(0.34, 0.05, 36), 0xc9a659, x, 0, -0.43, AWAY);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2,
      across = Math.cos(a),
      up = Math.sin(a);
    parts.add('bright', rod(0.022, 0.62, 8), 0xaeb5b8, x + across * 0.66, up * 0.66, -0.425, [
      0,
      0,
      a + Math.PI / 2,
    ]);
    parts.add('bright', block(0.1, 0.05, 0.03), 0xc9a659, x + across * 0.37, up * 0.37, -0.44, [
      0,
      0,
      a,
    ]);
    if (up > -0.78)
      parts.add('bright', rod(0.045, 0.16, 12), 0xd5dadc, x + across * 1.57, up * 1.57, -0.33, [
        0,
        0,
        a + Math.PI / 2,
      ]);
  }
  for (const [across, up] of [
    [0.62, 0.42],
    [-0.62, 0.42],
    [0, -0.7],
  ] as const) {
    parts.add('steel', block(0.36, 0.24, 0.07), 0x59636a, x + across, up, -0.45);
    parts.add('bright', rod(0.05, 0.03, 16), 0xd5dadc, x + across, up, -0.49, AWAY);
  }
  // It fills the way through at the floor, too.
  parts.add('steel', block(VAULT_WAY * 2 + 0.1, 0.46, 0.4, 0.02), 0x8d969b, x, -1.5, 0.02);
  for (const y of [-0.85, 0.85]) {
    parts.add('steel', block(0.7, 0.26, 0.16, 0.03), 0x59636a, 0.2, y, 0.3);
    parts.add('bright', rod(0.1, 0.42, 20), 0xc6cccf, -0.12, y, 0.28);
  }
  parts.into(door);
}

/**
 * The crew's drill, clamped to the vault door by its magnets: it feeds into the lock as the
 * drilling goes on. Its middle is where the bit goes in, and it stands out toward +z.
 */
export class DrillRig {
  readonly group = new THREE.Group();
  /** Where whoever works it holds on. */
  readonly left = new THREE.Object3D();
  readonly right = new THREE.Object3D();
  private readonly carriage = new THREE.Group();
  private readonly bit = new THREE.Group();
  private readonly crank = new THREE.Group();
  private readonly heat = new THREE.MeshStandardMaterial({
    color: 0x161616,
    emissive: 0xff4a10,
    emissiveIntensity: 0,
    roughness: 0.7,
  });
  private warmth = 0;
  constructor(private readonly height: number) {
    const yellow = 0xe0a31c,
      black = 0x202427;
    const base = new Parts();
    for (const [x, y] of [
      [-0.15, 0.13],
      [0.15, 0.13],
      [-0.15, -0.15],
      [0.15, -0.15],
    ] as const) {
      base.add('steel', rod(0.055, 0.05, 20), 0x33393d, x, y, 0.025, AWAY);
      base.add('bright', rod(0.018, 0.03, 6), 0xc6cccf, x, y, 0.06, AWAY);
    }
    base.add('steel', block(0.42, 0.07, 0.03), 0x4b545a, 0, 0.13, 0.055);
    base.add('steel', block(0.42, 0.07, 0.03), 0x4b545a, 0, -0.15, 0.055);
    for (const x of [-0.12, 0.12]) {
      base.add('bright', rod(0.014, 0.52, 12), 0xd5dadc, x, 0.13, 0.32, AWAY);
      base.add('bright', rod(0.014, 0.52, 12), 0xd5dadc, x, -0.15, 0.32, AWAY);
    }
    for (const y of [0.13, -0.15])
      base.add('steel', block(0.32, 0.05, 0.03), 0x4b545a, 0, y, 0.585);
    // The lead runs down to a power pack on the floor.
    const floor = -this.height;
    const lead = new THREE.CatmullRomCurve3(
      [
        [0, -0.1, 0.5],
        [0.02, -0.45, 0.62],
        [-0.1, floor + 0.16, 0.5],
        [-0.32, floor + 0.03, 0.5],
        [-0.5, floor + 0.14, 0.42],
      ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    );
    base.add('dull', new THREE.TubeGeometry(lead, 40, 0.012, 8), 0x17191b);
    base.add('dull', block(0.42, 0.3, 0.26, 0.035), 0x23282b, -0.68, floor + 0.17, 0.36);
    base.add('dull', block(0.44, 0.06, 0.28, 0.02), yellow, -0.68, floor + 0.3, 0.36);
    base.add(
      'steel',
      new THREE.TorusGeometry(0.09, 0.012, 8, 20, Math.PI),
      0x8d969b,
      -0.68,
      floor + 0.33,
      0.36,
    );
    base.add('lit', new THREE.BoxGeometry(0.05, 0.018, 0.004), 0, -0.6, floor + 0.2, 0.492);
    base.into(this.group);

    const motor = new Parts();
    motor.add('dull', rod(0.085, 0.24, 28), yellow, 0, 0, 0.38, AWAY);
    motor.add('dull', rod(0.088, 0.06, 28), black, 0, 0, 0.47, AWAY);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      motor.add(
        'dull',
        block(0.012, 0.012, 0.15, 0.003),
        black,
        Math.cos(a) * 0.086,
        Math.sin(a) * 0.086,
        0.36,
      );
    }
    motor.add(
      'steel',
      new THREE.CylinderGeometry(0.05, 0.075, 0.09, 24),
      0x9aa2a6,
      0,
      0,
      0.22,
      AWAY,
    );
    motor.add('steel', block(0.3, 0.05, 0.1), 0x59636a, 0, 0.09, 0.4);
    motor.add('steel', block(0.3, 0.05, 0.1), 0x59636a, 0, -0.1, 0.4);
    // The hand grip at the back, on the left.
    motor.add('dull', rod(0.018, 0.14, 14), black, -0.17, -0.02, 0.5);
    motor.add('steel', block(0.12, 0.022, 0.022), 0x59636a, -0.12, 0.05, 0.5);
    motor.add('steel', block(0.12, 0.022, 0.022), 0x59636a, -0.12, -0.09, 0.5);
    motor.into(this.carriage);
    this.left.position.set(-0.17, -0.02, 0.52);

    const steel = new Parts();
    steel.add('bright', rod(0.034, 0.07, 6), 0x7b858b, 0, 0, 0.15, AWAY);
    steel.add('bright', rod(0.013, 0.2, 12), 0xb9c0c3, 0, 0, 0.04, AWAY);
    for (let i = 0; i < 9; i++)
      steel.add('bright', block(0.034, 0.007, 0.01, 0.002), 0xd5dadc, 0, 0, -0.04 + i * 0.018, [
        0,
        0,
        i * 0.7,
      ]);
    steel.into(this.bit);

    const arms = new Parts();
    arms.add('steel', rod(0.028, 0.06, 18), 0x59636a, 0, 0, 0, ACROSS);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      arms.add(
        'bright',
        rod(0.008, 0.15, 10),
        0xd5dadc,
        0.02,
        Math.cos(a) * 0.075,
        Math.sin(a) * 0.075,
        [a, 0, 0],
      );
      arms.add(
        'dull',
        new THREE.SphereGeometry(0.02, 14, 10),
        black,
        0.02,
        Math.cos(a) * 0.155,
        Math.sin(a) * 0.155,
      );
    }
    arms.into(this.crank);
    this.crank.position.set(0.18, 0, 0.44);
    this.right.position.set(0.05, 0.155, 0);
    this.crank.add(this.right);
    this.carriage.add(this.bit, this.crank, this.left);
    const mouth = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.045, 24), this.heat);
    mouth.position.z = 0.004;
    this.group.add(this.carriage, mouth);
    this.group.visible = false;
    this.group.name = 'Vault drill';
  }
  /** `done` runs 0 to 1. */
  update(dt: number, done: number, working: boolean) {
    this.warmth += ((working ? 1 : 0) - this.warmth) * Math.min(1, dt * (working ? 1.2 : 0.5));
    this.heat.emissiveIntensity = this.warmth * 3;
    if (working) {
      this.bit.rotation.z -= dt * 38;
      // Eased a little to and fro as it is leaned on.
      this.crank.rotation.x = Math.sin(performance.now() / 420) * 0.35 - done * 1.2;
    }
    const shake = working ? (Math.random() - 0.5) * 0.004 : 0;
    this.carriage.position.set(shake, shake, 0.1 - done * 0.12);
  }
}
