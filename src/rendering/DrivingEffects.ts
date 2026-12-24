import * as THREE from 'three';
import type { Vehicle } from '../entities/Vehicle.js';
/** A bounded ring buffer prevents long drives from accumulating geometry. */
export class DrivingEffects {
  private readonly marks: THREE.InstancedMesh;
  private readonly transform = new THREE.Object3D();
  private markIndex = 0;
  private markTimer = 0;
  private readonly exhaust: THREE.Mesh;
  readonly headlights = new THREE.Group();
  private readonly lamps: THREE.SpotLight[] = [];
  constructor(scene: THREE.Scene) {
    this.marks = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.27, 0.75).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x222b32,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      }),
      600,
    );
    const empty = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 600; i++) this.marks.setMatrixAt(i, empty);
    this.marks.frustumCulled = false;
    scene.add(this.marks);
    this.exhaust = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 1.4, 8).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x79dfff,
        transparent: true,
        opacity: 0.85,
        toneMapped: false,
      }),
    );
    scene.add(this.exhaust);
    this.exhaust.visible = false;
    for (const x of [-0.7, 0.7]) {
      const light = new THREE.SpotLight(0xffebcb, 18, 55, 0.5, 0.5, 1.4);
      light.position.set(x, 1, -2);
      light.target.position.set(x, 0.2, -24);
      this.headlights.add(light, light.target);
      this.lamps.push(light);
    }
    const underglow = new THREE.PointLight(0x78deda, 2, 5, 2);
    underglow.position.set(0, 0.4, 0);
    this.headlights.add(underglow);
    scene.add(this.headlights);
  }
  update(dt: number, vehicle: Vehicle | null, braking: boolean, night: boolean) {
    // A horse has no lamps and no exhaust.
    if (vehicle?.horse) vehicle = null;
    this.exhaust.visible = !!vehicle?.boosting;
    this.headlights.visible = !!vehicle;
    if (!vehicle) return;
    this.headlights.position.copy(vehicle.position);
    this.headlights.rotation.set(vehicle.air ? -0.35 : 0, vehicle.angle, 0, 'YXZ');
    for (const lamp of this.lamps) lamp.intensity = night ? 35 : 4;
    if (vehicle.boosting) {
      this.exhaust.position.set(
        vehicle.position.x + Math.sin(vehicle.angle) * 2.8,
        vehicle.position.y + 0.47,
        vehicle.position.z + Math.cos(vehicle.angle) * 2.8,
      );
      this.exhaust.rotation.y = vehicle.angle;
      this.exhaust.scale.z = 0.7 + Math.random() * 0.7;
    }
    this.markTimer += dt;
    if (braking && !vehicle.air && Math.abs(vehicle.speed) > 6 && this.markTimer > 0.035) {
      this.markTimer = 0;
      for (const side of [-1, 1]) {
        this.transform.position.set(
          vehicle.position.x + Math.sin(vehicle.angle) * 1.4 + Math.cos(vehicle.angle) * side,
          vehicle.position.y + 0.02,
          vehicle.position.z + Math.cos(vehicle.angle) * 1.4 - Math.sin(vehicle.angle) * side,
        );
        this.transform.rotation.set(0, vehicle.angle, 0);
        this.transform.updateMatrix();
        this.marks.setMatrixAt(this.markIndex++ % 600, this.transform.matrix);
      }
      this.marks.instanceMatrix.needsUpdate = true;
    }
  }
}
