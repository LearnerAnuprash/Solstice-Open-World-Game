import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';
import type { Avatar } from './Avatar.js';

/**
 * Where the lips of each body meet, in the pose it was modelled in: the height at the back
 * of the slit between them, and how much higher the line is for each metre further out.
 */
export const LIPS = {
  male: { y: 1.624, slope: 0, hole: 1.624 },
  female: { y: 1.5823, slope: 0.21, hole: 1.5855 },
};
type Lips = (typeof LIPS)['male'];
/** How deep the slit goes, and where the lips come together (m from the middle of the head). */
const BACK = 0.069,
  EDGE = 0.089;
/** How far the jaw drops, wide open, and how far the upper lip lifts (m). */
const DROP = 0.0135,
  LIFT = 0.0018,
  /** Lips pressed together, as a share of wide open the other way. */
  SHUT = -0.3;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const height = (line: Lips, z: number) => line.y + line.slope * (clamp(z, BACK, EDGE) - BACK);
/**
 * The triangles of a face without the strip of skin that joins the lips from one to the other,
 * which would only stretch as they part. Null where there is none (a beard).
 */
export function partLips(geometry: THREE.BufferGeometry, line: Lips, place = new THREE.Matrix4()) {
  const { index } = geometry,
    at = geometry.getAttribute('position');
  if (!index) return null;
  const p = new THREE.Vector3();
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    let above = 0,
      lips = true;
    for (let k = 0; k < 3; k++) {
      p.fromBufferAttribute(at, index.getX(i + k)).applyMatrix4(place);
      lips &&= Math.abs(p.x) < 0.021 && p.z > 0.076 && Math.abs(p.y - line.hole) < 0.012;
      if (p.y > height(line, p.z)) above++;
    }
    if (lips && above % 3) continue;
    for (let k = 0; k < 3; k++) kept.push(index.getX(i + k));
  }
  return kept.length < index.count ? new THREE.BufferAttribute(new Uint32Array(kept), 1) : null;
}
/** How far a point of the head moves up as the mouth opens wide: down below the lips, most in the middle. */
export function jawDrop(line: Lips, x: number, y: number, z: number) {
  const lips = height(line, z);
  const across = Math.exp(-((x / 0.024) ** 2)),
    front = smooth(0.015, 0.06, z);
  // The lips part cleanly in the middle; the cheeks beside them only stretch.
  const soft = 0.0004 + 0.02 * smooth(0.02, 0.034, Math.abs(x));
  const below = smooth(-soft, soft, lips - y) * (1 - smooth(0.045, 0.085, lips - y));
  const above = (1 - smooth(-soft, soft, lips - y)) * (1 - smooth(0.002, 0.014, y - lips));
  return front * across * (above * LIFT - below * DROP);
}
/** Give a mesh the open mouth as a shape to go toward. `place`: from it to the modelled body. */
function loosen(mesh: THREE.Mesh, lips: Lips, place: THREE.Matrix4) {
  const from = mesh.geometry;
  const at = from.getAttribute('position');
  const moved = new Float32Array(at.count * 3);
  const back = place.clone().invert();
  const p = new THREE.Vector3(),
    origin = new THREE.Vector3().applyMatrix4(back);
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).applyMatrix4(place);
    const up = jawDrop(lips, p.x, p.y, p.z);
    if (up)
      p.set(0, up, 0)
        .applyMatrix4(back)
        .sub(origin)
        .toArray(moved, i * 3);
  }
  // Its own list of shapes, on the same corners everyone else is drawn from.
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(from.attributes))
    geometry.setAttribute(name, attribute);
  geometry.setIndex(from.index);
  for (const { start, count, materialIndex } of from.groups)
    geometry.addGroup(start, count, materialIndex);
  geometry.boundingBox = from.boundingBox;
  geometry.boundingSphere = from.boundingSphere;
  geometry.morphAttributes.position = [new THREE.BufferAttribute(moved, 3)];
  geometry.morphTargetsRelative = true;
  mesh.geometry = geometry;
  mesh.updateMorphTargets();
}

const ROUND = new THREE.SphereGeometry(1, 18, 12);
const inside = new THREE.MeshStandardMaterial({ color: 0x2c0c0e, roughness: 0.9 });
const teeth = new THREE.MeshStandardMaterial({ color: 0xded6c8, roughness: 0.5 });

/**
 * A mouth that opens as its owner talks. The characters have no jaw bone, but their lips are
 * modelled apart: the lower one, the chin and any beard are drawn down, with a dark mouth and
 * the upper teeth behind.
 */
export class Mouth {
  private readonly behind = new THREE.Group();
  private readonly meshes: {
    mesh: THREE.Mesh;
    whole: THREE.BufferAttribute | null;
    parted: THREE.BufferAttribute | null;
  }[] = [];
  /** 0 as modelled, 1 wide open; pressed together it is `SHUT`. */
  private open = 0;
  private parted = false;
  private silent = 1;
  constructor(avatar: Avatar) {
    const lips = LIPS[avatar.body];
    for (const { mesh, place } of avatar.faceMeshes()) {
      loosen(mesh, lips, place);
      this.meshes.push({
        mesh,
        whole: mesh.geometry.index as THREE.BufferAttribute | null,
        parted: partLips(mesh.geometry, lips, place),
      });
    }
    const hole = new THREE.Mesh(ROUND, inside);
    hole.scale.set(0.021, 0.0105, 0.007);
    hole.position.y = -0.0045;
    const row = new THREE.Mesh(ROUND, teeth);
    row.scale.set(0.015, 0.0032, 0.0085);
    row.position.y = 0.0008;
    this.behind.add(hole, row);
    this.behind.position.set(0, lips.hole, 0.073);
    this.behind.visible = false;
    avatar.wearOnHead(this.behind);
  }
  /** `level` 0 shut to 1 wide open; the lips follow a little behind it. */
  update(dt: number, level: number) {
    this.silent = level > 0.04 ? 0 : this.silent + dt;
    const talking = this.silent < 0.3;
    // The strip between the lips comes and goes while they are pressed together over it.
    const to = talking === this.parted ? (talking ? SHUT + (1 - SHUT) * level : 0) : SHUT * 1.1;
    this.open = damp(this.open, to, to > this.open ? 32 : 24, dt);
    if (talking !== this.parted && this.open < SHUT * 0.95) {
      this.parted = talking;
      for (const { mesh, whole, parted } of this.meshes)
        if (parted) mesh.geometry.setIndex(talking ? parted : whole);
    }
    for (const { mesh } of this.meshes)
      if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[0] = this.open;
    this.behind.visible = this.parted;
  }
  dispose() {
    for (const { mesh } of this.meshes) mesh.geometry.dispose();
  }
}
