import { blank, pushCircle, reach, separation, type Footprint } from '../core/Footprint.js';
import * as THREE from 'three';
import type { Position2D } from '../core/types.js';
import { terrainHeight } from './Terrain.js';

export type PropKind = 'lamp' | 'signal' | 'bench' | 'bin' | 'bollard';
interface Prop extends Position2D {
  kind: PropKind;
  halfWidth: number;
  halfDepth: number;
  angle: number;
  fall: number;
  broken: boolean;
  direction: number;
  drift: number;
  parts: { mesh: THREE.InstancedMesh; index: number; local: THREE.Matrix4 }[];
}
/** Instanced props keep their own colliders and pivot at the base when struck. */
export class StreetProps {
  readonly objects: Prop[] = [];
  private grid = new Map<string, Prop[]>();
  private readonly root = new THREE.Object3D();
  private readonly matrix = new THREE.Matrix4();
  private readonly falling = new Set<Prop>();
  private readonly scratch = blank();
  add(kind: PropKind, x: number, z: number, angle = 0) {
    const prop: Prop = {
      kind,
      x,
      z,
      angle,
      // Half the size of each prop's base, across (x) and deep (z), as built below.
      halfWidth: kind === 'bench' ? 1.4 : kind === 'bin' ? 0.475 : kind === 'bollard' ? 0.2 : 0.12,
      halfDepth: kind === 'bench' ? 0.43 : kind === 'bin' ? 0.475 : kind === 'bollard' ? 0.2 : 0.12,
      fall: 0,
      broken: false,
      direction: 0,
      drift: 0,
      parts: [],
    };
    this.objects.push(prop);
    const key = `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
    if (!this.grid.has(key)) this.grid.set(key, []);
    this.grid.get(key)!.push(prop);
  }
  build(scene: THREE.Scene) {
    const metal = new THREE.MeshStandardMaterial({
      color: 0x3a525a,
      metalness: 0.6,
      roughness: 0.4,
    });
    const wood = new THREE.MeshStandardMaterial({ color: 0x92705a });
    const glow = new THREE.MeshStandardMaterial({
      color: 0xffe6b5,
      emissive: 0xffd098,
      emissiveIntensity: 2,
    });
    const red = new THREE.MeshStandardMaterial({
      color: 0xef676e,
      emissive: 0xff2233,
      emissiveIntensity: 1,
    });
    type Part = [number, number, number, number, number, number, THREE.Material];
    const shapes: Record<PropKind, Part[]> = {
      lamp: [
        [0.22, 8.8, 0.22, 0, 4.4, 0, metal],
        [3.3, 0.15, 0.18, -1.6, 8.7, 0, metal],
        [0.9, 0.16, 0.45, -3, 8.6, 0, glow],
      ],
      signal: [
        [0.24, 6.4, 0.24, 0, 3.2, 0, metal],
        [7, 0.18, 0.2, -3.5, 6.3, 0, metal],
        [0.65, 1.2, 0.4, -6.9, 5.9, 0, metal],
        [0.26, 0.26, 0.05, -6.9, 6.15, 0.23, red],
      ],
      bench: [
        [2.8, 0.18, 0.8, 0, 0.65, 0, wood],
        [2.8, 0.7, 0.14, 0, 1.1, 0.36, wood],
        [0.15, 0.65, 0.7, -1, 0.33, 0, metal],
        [0.15, 0.65, 0.7, 1, 0.33, 0, metal],
      ],
      bin: [
        [0.85, 1.2, 0.85, 0, 0.6, 0, metal],
        [0.95, 0.12, 0.95, 0, 1.25, 0, wood],
      ],
      bollard: [[0.4, 1.1, 0.4, 0, 0.55, 0, metal]],
    };
    for (const kind of Object.keys(shapes) as PropKind[]) {
      const props = this.objects.filter((p) => p.kind === kind);
      if (!props.length) continue;
      for (const [w, h, d, x, y, z, material] of shapes[kind]) {
        const mesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(w, h, d),
          material,
          props.length,
        );
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
        props.forEach((prop, index) =>
          prop.parts.push({ mesh, index, local: new THREE.Matrix4().makeTranslation(x, y, z) }),
        );
      }
      for (const prop of props) this.pose(prop);
    }
  }
  private pose(prop: Prop) {
    this.root.position.set(prop.x, terrainHeight(prop.x, prop.z) + 0.12, prop.z);
    this.root.rotation.set(0, prop.angle, 0);
    if (prop.broken) {
      this.root.rotation.set(
        Math.cos(prop.direction) * prop.fall,
        prop.angle,
        -Math.sin(prop.direction) * prop.fall,
      );
    }
    this.root.updateMatrix();
    for (const part of prop.parts) {
      this.matrix.multiplyMatrices(this.root.matrix, part.local);
      part.mesh.setMatrixAt(part.index, this.matrix);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  private *near(position: Position2D, radius: number) {
    for (
      let gx = Math.floor((position.x - radius - 2) / 40);
      gx <= Math.floor((position.x + radius + 2) / 40);
      gx++
    )
      for (
        let gz = Math.floor((position.z - radius - 2) / 40);
        gz <= Math.floor((position.z + radius + 2) / 40);
        gz++
      )
        for (const prop of this.grid.get(`${gx},${gz}`) ?? []) if (!prop.broken) yield prop;
  }
  private shape(prop: Prop) {
    const f = this.scratch;
    f.x = prop.x;
    f.z = prop.z;
    f.angle = prop.angle;
    f.halfWidth = prop.halfWidth;
    f.halfLength = prop.halfDepth;
    return f;
  }
  /** Fast enough, a car or a sprinting body knocks a prop over instead of stopping. */
  private knock(prop: Prop, speed: number, direction: number) {
    if (Math.abs(speed) < 5) return false;
    prop.broken = true;
    prop.direction = direction + (speed < 0 ? Math.PI : 0);
    prop.drift = Math.min(12, Math.abs(speed) * 0.3);
    this.falling.add(prop);
    return true;
  }
  /** A body (circle) against the props' exact bases. */
  resolve(position: Position2D, radius: number, speed = 0, direction = 0) {
    let blocked = false;
    for (const prop of this.near(position, radius)) {
      const shape = this.shape(prop);
      const dx = position.x - prop.x,
        dz = position.z - prop.z;
      if (Math.hypot(dx, dz) > radius + reach(shape)) continue;
      const probe = { x: position.x, z: position.z };
      if (!pushCircle(shape, probe, radius) || this.knock(prop, speed, direction)) continue;
      position.x = probe.x;
      position.z = probe.z;
      blocked = true;
    }
    return blocked;
  }
  /** A car's rectangle against the props' exact bases. */
  resolveFootprint(footprint: Footprint, speed = 0, direction = 0) {
    let blocked = false;
    const r = reach(footprint);
    for (const prop of this.near(footprint, r)) {
      // Props whose circle is clear of the footprint's cannot overlap it.
      const clear = r + Math.hypot(prop.halfWidth, prop.halfDepth);
      if (Math.abs(prop.x - footprint.x) > clear || Math.abs(prop.z - footprint.z) > clear)
        continue;
      const push = separation(footprint, this.shape(prop));
      if (!push || this.knock(prop, speed, direction)) continue;
      footprint.x += push.x;
      footprint.z += push.z;
      blocked = true;
    }
    return blocked;
  }
  update(dt: number) {
    for (const prop of this.falling) {
      prop.fall = Math.min(Math.PI / 2, prop.fall + dt * (1.5 + prop.fall * 4));
      prop.x -= Math.sin(prop.direction) * prop.drift * dt;
      prop.z -= Math.cos(prop.direction) * prop.drift * dt;
      prop.drift *= Math.exp(-4 * dt);
      this.pose(prop);
      if (prop.fall === Math.PI / 2 && prop.drift < 0.01) this.falling.delete(prop);
    }
  }
}
