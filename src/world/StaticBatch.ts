import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
/**
 * World-space texture mapping for photographed surfaces: `u` and `v` are meters per
 * texture repeat. With `align`, each piece starts its pattern at its own corner, so a
 * facade with windows begins with a whole window bay at every building edge.
 */
export interface WorldUV {
  u: number;
  v: number;
  align?: boolean;
  /** Height where the vertical pattern starts, e.g. the first upper-floor line. */
  vOffset?: number;
}
export function worldUV(geometry: THREE.BufferGeometry, { u, v, align, vOffset = 0 }: WorldUV) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const position = geometry.attributes.position,
    normal = geometry.attributes.normal;
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) - (align ? box.min.x : 0),
      y = position.getY(i),
      z = position.getZ(i) - (align ? box.min.z : 0);
    const nx = normal.getX(i),
      ny = normal.getY(i),
      nz = normal.getZ(i);
    if (Math.abs(ny) > 0.7) {
      uvs[i * 2] = x / u;
      uvs[i * 2 + 1] = z / u;
    } else {
      // Distance along the face from the viewer's left, so walls are never mirrored and
      // slanted walls keep their proportions.
      const length = Math.hypot(nx, nz) || 1;
      uvs[i * 2] = (x * nz - z * nx) / length / u;
      uvs[i * 2 + 1] = (y - vOffset) / v;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}
/** Side of the square cells that shadow casters are merged into. */
export const SHADOW_CHUNK = 120;
const chunkOf = (x: number, z: number) =>
  `${Math.floor(x / SHADOW_CHUNK)},${Math.floor(z / SHADOW_CHUNK)}`;
const SHADOW_PROXY = new THREE.MeshBasicMaterial({ color: 0x000000 });

/** A mesh that only casts shadows, switched on near the player. */
export interface ShadowCaster {
  mesh: THREE.Mesh;
  x: number;
  z: number;
}
/** Make a mesh draw nothing for the camera but render fully into shadow maps. */
export function shadowOnly(mesh: THREE.Mesh) {
  if (mesh instanceof THREE.InstancedMesh) {
    const count = mesh.count;
    mesh.onBeforeRender = () => (mesh.count = 0);
    mesh.onBeforeShadow = () => (mesh.count = count);
  } else {
    const geometry = mesh.geometry;
    mesh.onBeforeRender = () => geometry.setDrawRange(0, 0);
    mesh.onBeforeShadow = () => geometry.setDrawRange(0, Infinity);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.visible = false;
  return mesh;
}

/**
 * Merge static scenery by material: one draw per material for the camera. Shadows are
 * cast by separate per-cell meshes that merge every opaque material together, so the
 * sun's shadow pass only draws the few cells around the player, a draw call each.
 */
export class StaticBatch {
  groups: Map<THREE.Material, THREE.BufferGeometry[]>;
  readonly shadows = new Map<string, THREE.BufferGeometry[]>();
  readonly casters: ShadowCaster[] = [];
  matrix: THREE.Matrix4;
  quaternion: THREE.Quaternion;
  constructor() {
    this.groups = new Map();
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
  }
  add(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
    rotationY = 0,
    rotationZ = 0,
  ) {
    // Three's primitives mix indexed and non-indexed geometry. Normalize before
    // batching so boxes, palm fronds, and tree crowns can share one material.
    const copy = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    this.quaternion.setFromEuler(new THREE.Euler(0, rotationY, rotationZ));
    this.matrix.compose(new THREE.Vector3(x, y, z), this.quaternion, new THREE.Vector3(sx, sy, sz));
    copy.applyMatrix4(this.matrix);
    const uv = material.userData.uv as WorldUV | undefined;
    if (uv && !geometry.userData.keepUV) worldUV(copy, uv);
    if (!this.groups.has(material)) this.groups.set(material, []);
    this.groups.get(material)!.push(copy);
    if (!material.userData.noShadow && !material.transparent) {
      const caster = new THREE.BufferGeometry();
      caster.setAttribute('position', copy.getAttribute('position'));
      const key = chunkOf(x, z);
      if (!this.shadows.has(key)) this.shadows.set(key, []);
      this.shadows.get(key)!.push(caster);
    }
  }
  build(scene: THREE.Scene) {
    for (const [material, geometries] of this.groups) {
      const merged = mergeGeometries(geometries);
      if (!merged) throw new Error(`Could not merge static geometry for material ${material.id}.`);
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      geometries.forEach((geometry) => geometry.dispose());
    }
    for (const [key, geometries] of this.shadows) {
      const merged = mergeGeometries(geometries);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const caster = shadowOnly(new THREE.Mesh(merged, SHADOW_PROXY));
      caster.name = `Shadow caster ${key}`;
      caster.matrixAutoUpdate = false;
      scene.add(caster);
      const [cx, cz] = key.split(',').map(Number);
      this.casters.push({
        mesh: caster,
        x: (cx + 0.5) * SHADOW_CHUNK,
        z: (cz + 0.5) * SHADOW_CHUNK,
      });
    }
    this.groups.clear();
    this.shadows.clear();
  }
}
