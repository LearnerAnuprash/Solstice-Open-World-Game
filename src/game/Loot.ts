import * as THREE from 'three';
import type { Avatar } from '../entities/Avatar.js';
import { flaskMesh } from './Lab.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const look = (color: number, metalness: number, roughness: number) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness });
const steel = look(0x3d434a, 0.65, 0.42),
  edge = look(0x23272c, 0.6, 0.5),
  bright = look(0xb9c0c4, 0.9, 0.25),
  brass = look(0xc79a3e, 0.8, 0.3),
  hollow = look(0x15171a, 0.2, 0.9),
  canvas = look(0x34372f, 0, 0.95),
  strap = look(0x6a4a9c, 0, 0.8),
  webbing = look(0x4c4a42, 0, 0.75),
  buckle = look(0x9a9d9f, 0.8, 0.35),
  bill = look(0x86a383, 0, 0.9),
  band = look(0xe8e2cc, 0, 0.9),
  bar = look(0xe0b04a, 0.95, 0.28),
  timber = look(0x7d5d3b, 0, 0.9);

const part = (
  group: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
};
const block = (w: number, h: number, d: number, r = 0.012) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));

/** A strap-bound bundle of notes. */
function notes(group: THREE.Object3D, x: number, y: number, z: number, turn = 0) {
  const bundle = new THREE.Group();
  part(bundle, block(0.16, 0.035, 0.07, 0.004), bill, 0, 0, 0);
  part(bundle, block(0.035, 0.037, 0.072, 0.003), band, 0, 0, 0);
  bundle.position.set(x, y, z);
  bundle.rotation.y = turn;
  group.add(bundle);
}

/** The Kings' strongbox: a floor safe whose dial turns as it is cracked, and then stands open. */
export class Strongbox {
  readonly group = new THREE.Group();
  private readonly door = new THREE.Group();
  private readonly dial = new THREE.Group();
  private readonly wheel = new THREE.Group();
  private readonly cash = new THREE.Group();
  constructor() {
    const { group, door, dial, wheel, cash } = this;
    const W = 0.78,
      H = 0.9,
      D = 0.66,
      wall = 0.07;
    // An open-fronted case, so there is an inside once the door swings.
    for (const s of [-1, 1]) {
      part(group, block(wall, H, D), steel, (s * (W - wall)) / 2, H / 2 + 0.06, 0);
      part(group, block(W, wall, D), steel, 0, 0.06 + H / 2 + (s * (H - wall)) / 2, 0);
      for (const t of [-1, 1])
        part(
          group,
          new THREE.CylinderGeometry(0.045, 0.05, 0.06, 14),
          edge,
          s * (W / 2 - 0.09),
          0.03,
          t * (D / 2 - 0.09),
        );
    }
    part(group, block(W - 0.02, H - 0.02, wall), hollow, 0, H / 2 + 0.06, -(D - wall) / 2);
    part(group, block(W - wall * 2, 0.02, D - 0.12), edge, 0, 0.52, -0.02);
    // The door hangs on its left edge, with the bolts on the right.
    door.position.set(-(W - wall * 2) / 2 + 0.004, H / 2 + 0.06, D / 2 - 0.03);
    const wide = W - wall * 2 - 0.012,
      tall = H - wall * 2 - 0.012;
    part(door, block(wide, tall, 0.075), steel, wide / 2, 0, 0);
    part(door, block(wide - 0.1, tall - 0.1, 0.012, 0.005), edge, wide / 2, 0, 0.04);
    for (const y of [-0.24, 0, 0.24]) {
      part(
        door,
        new THREE.CylinderGeometry(0.02, 0.02, 0.05, 12).rotateZ(Math.PI / 2),
        bright,
        wide,
        y,
        -0.01,
      );
      part(door, new THREE.CylinderGeometry(0.02, 0.02, 0.11, 12), edge, -0.004, y, 0.03);
    }
    dial.position.set(wide / 2, 0.13, 0.05);
    part(
      dial,
      new THREE.CylinderGeometry(0.07, 0.078, 0.022, 32).rotateX(Math.PI / 2),
      bright,
      0,
      0,
      0,
    );
    part(
      dial,
      new THREE.CylinderGeometry(0.036, 0.04, 0.05, 24).rotateX(Math.PI / 2),
      edge,
      0,
      0,
      0.02,
    );
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2,
        long = i % 5 ? 0.008 : 0.016;
      const tick = part(
        dial,
        new THREE.BoxGeometry(0.0025, long, 0.002),
        edge,
        Math.sin(a) * 0.06,
        Math.cos(a) * 0.06,
        0.0115,
      );
      tick.rotation.z = -a;
      tick.castShadow = false;
    }
    wheel.position.set(wide / 2, -0.12, 0.07);
    part(wheel, new THREE.TorusGeometry(0.082, 0.01, 10, 32), brass, 0, 0, 0.02);
    part(
      wheel,
      new THREE.CylinderGeometry(0.022, 0.026, 0.06, 18).rotateX(Math.PI / 2),
      brass,
      0,
      0,
      0,
    );
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const spoke = part(
        wheel,
        new THREE.CylinderGeometry(0.007, 0.007, 0.08, 10),
        brass,
        Math.sin(a) * 0.04,
        Math.cos(a) * 0.04,
        0.02,
      );
      spoke.rotation.z = -a;
    }
    door.add(dial, wheel);
    group.add(door);
    for (const [y, rows] of [
      [0.15, 3],
      [0.55, 2],
    ] as const)
      for (let layer = 0; layer < rows; layer++)
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 4; j++)
            notes(
              cash,
              -0.19 + i * 0.19,
              y + layer * 0.037,
              -0.2 + j * 0.085,
              ((i + j) % 3) * 0.05,
            );
    group.add(cash);
    group.name = 'Strongbox';
    group.visible = false;
  }
  /** `cracked` runs 0 to 1; `open` once it is done and emptied. */
  show(cracked: number, open: boolean, dt: number) {
    this.group.visible = true;
    // Left, right and left again, as dials are worked.
    this.dial.rotation.z = Math.sin(cracked * Math.PI * 3) * 4;
    const swing = open ? -1.9 : 0;
    this.door.rotation.y += (swing - this.door.rotation.y) * Math.min(1, dt * 3);
    this.wheel.rotation.z = this.door.rotation.y * 1.6;
    this.cash.visible = !open;
  }
  hide() {
    this.group.visible = false;
    this.door.rotation.y = 0;
  }
}

/** A full holdall, unzipped over the money in it. */
export function holdall() {
  const group = new THREE.Group();
  const body = new THREE.CapsuleGeometry(0.2, 0.42, 10, 24).rotateZ(Math.PI / 2);
  const at = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i),
      y = at.getY(i),
      z = at.getZ(i);
    // It sags: flat underneath, creased along the sides.
    const crease = Math.sin(x * 34) * Math.sin(z * 21 + y * 17) * 0.008;
    at.setXYZ(i, x * 1.02, Math.max(-0.15, y) + crease, z * (1.08 - y * 0.35) + crease);
  }
  body.computeVertexNormals();
  part(group, body, canvas, 0, 0.15, 0);
  part(group, block(0.5, 0.02, 0.13, 0.009), hollow, 0, 0.343, 0);
  for (let i = 0; i < 5; i++)
    notes(group, -0.17 + i * 0.085, 0.36 + (i % 2) * 0.012, (i % 3) * 0.02 - 0.02, i * 0.8);
  for (const x of [-0.16, 0.16]) {
    const loop = part(group, new THREE.TorusGeometry(0.215, 0.013, 8, 36), strap, x, 0.15, 0);
    loop.rotation.y = Math.PI / 2;
    loop.scale.set(1.04, 0.98, 2.4);
  }
  for (const z of [-0.1, 0.1]) {
    const grip = part(
      group,
      new THREE.TorusGeometry(0.16, 0.011, 8, 28, Math.PI),
      strap,
      0,
      0.32,
      z,
    );
    grip.rotation.x = z * 7;
  }
  return group;
}

/**
 * The same bag zipped up and worn across the back, in the frame of someone 1.8 m tall who
 * faces +z: the strap runs over the right shoulder and under the left arm.
 */
export function duffel() {
  const group = new THREE.Group();
  const bag = new THREE.Group();
  const R = 0.135,
    HALF = 0.21;
  const body = new THREE.CapsuleGeometry(R, HALF * 2, 12, 36).rotateZ(Math.PI / 2);
  const at = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i),
      y = at.getY(i),
      z = at.getZ(i);
    // Square ends, flat against the back, and slack cloth between the bands.
    const end = Math.sign(x) * Math.min(Math.abs(x), HALF + 0.05);
    const slack =
      Math.sin(x * 47 + y * 9) * Math.sin(y * 31 + z * 23) * 0.006 -
      Math.max(0, 0.016 - Math.abs(Math.abs(x) - 0.12) * 0.5);
    const round = 1 + slack / R;
    at.setXYZ(i, end, y * round, Math.min(0.07, z * round));
  }
  body.computeVertexNormals();
  part(bag, body, canvas, 0, 0, 0);
  for (const x of [-0.12, 0.12]) {
    // Webbing: flat bands sunk into the cloth, with a buckle on each.
    const band = part(bag, new THREE.TorusGeometry(R - 0.006, 0.012, 6, 40), webbing, x, 0, 0);
    band.rotation.y = Math.PI / 2;
    band.scale.set(1, 1, 1.5);
    part(bag, block(0.044, 0.03, 0.012, 0.004), buckle, x, 0.045, -R + 0.008);
  }
  part(bag, block(HALF * 2 + 0.06, 0.014, 0.008, 0.003), webbing, 0, 0.0, -R + 0.002);
  part(bag, block(0.012, 0.036, 0.006, 0.002), buckle, 0.17, -0.016, -R - 0.004);
  bag.position.set(0, 1.27, -0.23);
  bag.rotation.z = 0.62;
  group.add(bag);
  const sling = new THREE.CatmullRomCurve3(
    [
      [0.2, 1.4, -0.2],
      [0.15, 1.52, -0.09],
      [0.13, 1.545, 0.0],
      [0.09, 1.46, 0.085],
      [-0.02, 1.31, 0.14],
      [-0.13, 1.18, 0.1],
      [-0.18, 1.14, -0.04],
      [-0.2, 1.14, -0.2],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  part(group, new THREE.TubeGeometry(sling, 40, 0.014, 8), webbing, 0, 0, 0);
  return group;
}
/** What a mission's prize looks like, by the mission's id: on the ground, and on whoever has it. */
export function prize(mission: string) {
  if (mission === 'volatile') {
    const flask = flaskMesh('round', 0x7dff5a);
    flask.scale.setScalar(1.7);
    return flask;
  }
  if (mission === 'pearl') return dragonPearl();
  return mission === 'armored' ? bullion() : holdall();
}
/** The pearl the fair's dragon dances for. */
export function dragonPearl() {
  return new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 28, 20),
    new THREE.MeshStandardMaterial({
      color: 0xfdf3e4,
      emissive: 0xffd9a0,
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0.1,
    }),
  );
}
/**
 * The same on whoever carries it: money and gold in a bag on their back, the flask by its
 * neck, the pearl in the palm. Returns how to take it off them again.
 */
export function carryPrize(avatar: Avatar, mission: string) {
  const held = mission === 'volatile' || mission === 'pearl';
  const object = held ? prize(mission) : duffel();
  let root: THREE.Object3D = object;
  if (held) {
    avatar.hold('l', object);
    if (mission === 'volatile') {
      // A hand's fingers point along its +y, which is down at their side.
      object.position.set(0, 0.38, -0.02);
      object.rotation.x = Math.PI;
    } else object.position.set(0, 0.12, -0.19);
  } else {
    root = avatar.strap(object);
  }
  return () => {
    root.removeFromParent();
    root.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  };
}

/** An open crate of gold bars. */
export function bullion() {
  const group = new THREE.Group();
  const W = 0.86,
    D = 0.52,
    H = 0.3;
  for (const s of [-1, 1])
    for (let k = 0; k < 2; k++) {
      part(group, block(W, 0.13, 0.025, 0.004), timber, 0, 0.09 + k * 0.145, (s * D) / 2);
      part(group, block(0.025, 0.13, D, 0.004), timber, (s * W) / 2, 0.09 + k * 0.145, 0);
    }
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      part(
        group,
        block(0.045, H + 0.02, 0.045, 0.004),
        timber,
        x * (W / 2 - 0.03),
        H / 2 + 0.02,
        z * (D / 2 - 0.03),
      );
  part(group, block(W, 0.025, D, 0.004), timber, 0, 0.02, 0);
  // Cast bars are narrower on top.
  const ingot = new THREE.BoxGeometry(0.22, 0.055, 0.085);
  const at = ingot.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++)
    if (at.getY(i) > 0) at.setXYZ(i, at.getX(i) * 0.88, at.getY(i), at.getZ(i) * 0.72);
  ingot.computeVertexNormals();
  for (let layer = 0; layer < 5; layer++)
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 4; j++)
        if (layer < 4 || (i + j) % 3)
          part(group, ingot, bar, -0.25 + i * 0.25, 0.062 + layer * 0.057, -0.16 + j * 0.107);
  return group;
}
