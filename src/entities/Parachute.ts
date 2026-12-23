import * as THREE from 'three';
import { mirrored, rod } from './SportBikeShapes.js';
import type { Avatar } from './Avatar.js';
import { ModelKit } from './ModelKit.js';

/** Colors of the canopies: whose is whose, high up. */
const COLORS = [0xe4572e, 0x2e86ab, 0xf2b134, 0x6a994e, 0x9b5de5, 0xef476f, 0x118ab2, 0xf4f1de];
const CELLS = 9;
const SPAN = 7.6,
  CHORD = 2.5,
  UP = 5.9,
  ARC = 1.05;

/** A point on the canopy: `s` across from −1 to 1, `c` from leading (0) to trailing edge (1). */
function cloth(s: number, c: number, puff: number, out: THREE.Vector3) {
  const a = s * ARC;
  const r = SPAN / (2 * ARC);
  // The wing's own section, thick near the front, and each cell bulging between its ribs.
  const cell = Math.abs(Math.sin(((s + 1) / 2) * CELLS * Math.PI));
  const thick = puff * (0.3 + 0.1 * cell) * Math.sin(Math.PI * Math.min(1, 0.08 + c * 0.92) ** 0.6);
  const height = UP - r + (r + thick) * Math.cos(a);
  const sweep = 0.16 * s * s;
  return out.set(
    (r + thick) * Math.sin(a),
    height,
    -CHORD * 0.42 + c * CHORD * (1 - 0.12 * s * s) + sweep,
  );
}

function surface(top: boolean, stripes: 0 | 1) {
  const position: number[] = [],
    index: number[] = [];
  const across = CELLS * 6,
    along = 10,
    p = new THREE.Vector3();
  for (let i = 0; i <= across; i++)
    for (let j = 0; j <= along; j++) {
      cloth((i / across) * 2 - 1, j / along, top ? 1 : 0, p);
      position.push(p.x, p.y, p.z);
    }
  for (let i = 0; i < across; i++) {
    if (Math.floor(i / 6) % 2 !== stripes) continue;
    for (let j = 0; j < along; j++) {
      const a = i * (along + 1) + j,
        b = a + along + 1;
      if (top) index.push(a, a + 1, b, b, a + 1, b + 1);
      else index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

let parts: THREE.Mesh[] | null = null;
const cloths = COLORS.map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide }),
);
function build() {
  if (parts) return parts;
  const kit = new ModelKit({
    cloth: cloths[0]!,
    white: new THREE.MeshStandardMaterial({
      color: 0xf4f4f0,
      roughness: 0.75,
      side: THREE.DoubleSide,
    }),
    cord: new THREE.MeshStandardMaterial({ color: 0x24282c, roughness: 0.9 }),
  });
  for (const top of [true, false]) {
    kit.add('canopy', 'cloth', surface(top, 0));
    kit.add('canopy', 'white', surface(top, 1));
  }
  // Lines from every other rib down to the risers on the shoulders, and the slider.
  const from = new THREE.Vector3();
  for (const c of [0.08, 0.36, 0.64, 0.95])
    for (let i = 1; i <= CELLS; i += 2) {
      cloth(i / CELLS, c, 0, from);
      const riser = new THREE.Vector3(0.24, 1.75, c < 0.5 ? -0.06 : 0.1);
      const line = rod(riser, from, 0.008, 0.005, 3);
      kit.add('canopy', 'cord', line, mirrored(line));
    }
  kit.add('canopy', 'white', new THREE.BoxGeometry(0.62, 0.02, 0.42).translate(0, 2.5, 0.02));
  return (parts = kit.meshes('canopy', ['cord']));
}

/** A parachute over someone's head: stand it at their feet; `open` runs from 0 to 1. */
export class Parachute {
  readonly root = new THREE.Group();
  private open = 0;
  constructor(seed: number) {
    for (const part of build()) {
      const mesh = part.clone();
      if (part.name === 'canopy_cloth') mesh.material = cloths[Math.abs(seed) % cloths.length]!;
      this.root.add(mesh);
    }
    this.root.visible = false;
  }
  update(dt: number, open: number, time: number) {
    this.open += (open - this.open) * (1 - Math.exp(-dt * (open ? 7 : 12)));
    const o = this.open;
    this.root.visible = o > 0.03;
    if (!this.root.visible) return;
    // It streams out long and thin, then snatches open; then it breathes in the wind.
    const breathe = 1 + Math.sin(time * 2.3) * 0.012;
    this.root.scale.set(Math.max(0.05, o ** 1.8) * breathe, 0.35 + 0.65 * o, Math.max(0.12, o));
  }
  dispose() {
    this.root.removeFromParent();
  }
}

/** Lie flat on the wind in free fall, or hang upright under the canopy, swinging with it. */
export function hangBody(
  avatar: Avatar,
  chute: Parachute | null,
  pose: { open: number; pitch: number; roll: number },
  time: number,
  dt: number,
) {
  const { open, pitch, roll } = pose;
  const flat = 1 - open;
  avatar.root.rotation.set(-(1.32 + pitch) * flat - pitch * open * 0.6, 0, roll, 'YXZ');
  // About the middle of the body rather than the feet.
  avatar.root.position.set(0, 0.62 * flat - 0.28, 0.75 * flat);
  avatar.skydive(time, open, dt);
  if (!chute) return;
  chute.root.rotation.set(-pitch * 0.8, 0, roll);
  chute.root.position.y = -0.3;
  chute.update(dt, open, time);
}
