import * as THREE from 'three';
import type { Vehicle } from '../entities/Vehicle.js';

const CAPACITY = 60;

/** How far from the middle of a lamp's light (toward the lamp) the kerb is, and its height. */
const KERB_AT = 2,
  KERB_TOP = 0.3;
/** A square of ground 17 m across that steps up onto the pavement where the kerb is. */
function kerbedPlane() {
  const r = 8.5;
  const position: number[] = [],
    uv: number[] = [];
  for (const [from, to, y] of [
    [-r, KERB_AT, 0.05],
    [KERB_AT, r, KERB_TOP],
  ] as const) {
    const corners = [
      [from, -r],
      [from, r],
      [to, r],
      [from, -r],
      [to, r],
      [to, -r],
    ] as const;
    for (const [x, z] of corners) {
      position.push(x, y, z);
      uv.push((x / r + 1) / 2, (z / r + 1) / 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

/**
 * Light on the ground at night: ahead of the traffic's headlights and under the street
 * lamps. Two draw calls for the whole city, instead of hundreds of real lights.
 */
export class RoadGlow {
  private readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly pools: THREE.InstancedMesh;
  private readonly poolMaterial: THREE.MeshBasicMaterial;
  /** `lamps` stand at the kerb: where each one's light falls, and which way the kerb is. */
  constructor(scene: THREE.Scene, lamps: readonly { x: number; z: number; side: number }[] = []) {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        // Along: bright a little ahead of the bumper, gone by the far edge. Across: two lamps.
        const along = y / (size - 1),
          across = (x / (size - 1)) * 2 - 1;
        const spread = 0.16 + along * 0.42;
        const lamp = (at: number) => Math.exp(-(((across - at) / spread) ** 2));
        const fade = Math.min(1, along * 9) * (1 - along) ** 1.6;
        const light = Math.min(1, (lamp(-0.22) + lamp(0.22)) * 0.75) * fade;
        const edge = Math.max(0, 1 - Math.abs(across) ** 6);
        data.fill(Math.round(255 * light * edge), (y * size + x) * 4, (y * size + x) * 4 + 4);
      }
    const map = new THREE.DataTexture(data, size, size);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    this.material = new THREE.MeshBasicMaterial({
      map,
      color: 0xffe3b0,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const plane = new THREE.PlaneGeometry(6.4, 15).rotateX(-Math.PI / 2).translate(0, 0.07, -9.4);
    this.mesh = new THREE.InstancedMesh(plane, this.material, CAPACITY);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    const round = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const d = Math.hypot((x / (size - 1)) * 2 - 1, (y / (size - 1)) * 2 - 1);
        const at = (y * size + x) * 4;
        round.fill(Math.round(255 * Math.max(0, 1 - d) ** 1.7), at, at + 4);
      }
    const pool = new THREE.DataTexture(round, size, size);
    pool.magFilter = pool.minFilter = THREE.LinearFilter;
    pool.needsUpdate = true;
    this.poolMaterial = this.material.clone();
    this.poolMaterial.map = pool;
    this.poolMaterial.color.setHex(0xffc98a);
    this.pools = new THREE.InstancedMesh(kerbedPlane(), this.poolMaterial, lamps.length);
    const place = new THREE.Object3D();
    lamps.forEach((lamp, i) => {
      place.position.set(lamp.x, 0, lamp.z);
      place.rotation.y = lamp.side > 0 ? 0 : Math.PI;
      place.updateMatrix();
      this.pools.setMatrixAt(i, place.matrix);
    });
    this.pools.frustumCulled = false;
    this.pools.visible = false;
    scene.add(this.pools);
  }
  /** `cars` are being driven; `night` runs 0 to 1; `power` is what the street lamps run on. */
  update(cars: readonly Vehicle[], eye: THREE.Vector3, night: number, power = true) {
    this.pools.visible = power && night > 0.05 && this.pools.count > 0;
    this.poolMaterial.opacity = 0.62 * night;
    let count = 0;
    if (night > 0.15)
      for (const car of cars) {
        if (count >= CAPACITY) break;
        if (car.air || car.horse || car.position.distanceTo(eye) > 170) continue;
        car.mesh.updateMatrix();
        this.mesh.setMatrixAt(count++, car.mesh.matrix);
      }
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (!count) return;
    this.material.opacity = 0.55 * night;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
