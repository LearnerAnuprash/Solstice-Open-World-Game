import * as THREE from 'three';
import { RACE } from '../core/config.js';
import { distance2D } from '../core/math.js';
import type { Position2D } from '../core/types.js';
export type RaceEvent = 'checkpoint' | 'complete' | 'failed' | null;
export class Race {
  active = false;
  checkpoint = 0;
  remaining: number = RACE.duration;
  readonly marker = new THREE.Group();
  readonly ring: THREE.Mesh;
  private elapsed = 0;
  constructor(scene: THREE.Scene) {
    const neon = new THREE.MeshBasicMaterial({
      color: 0x6fffe7,
      transparent: true,
      opacity: 0.8,
      toneMapped: false,
    });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(9.4, 0.14, 6, 64), neon);
    this.ring.position.y = 7;
    this.marker.add(this.ring);
    const floor = new THREE.Mesh(
      new THREE.RingGeometry(7, 9.5, 48),
      new THREE.MeshBasicMaterial({
        color: 0x7ffff0,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.06;
    this.marker.add(floor);
    for (const x of [-10.5, 10.5]) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.2, 38, 5),
        new THREE.MeshBasicMaterial({
          color: 0x8affdf,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      pillar.position.set(x, 19, 0);
      this.marker.add(pillar);
    }
    scene.add(this.marker);
    this.marker.visible = false;
  }
  get target(): Position2D {
    return RACE.checkpoints[Math.min(this.checkpoint, RACE.checkpoints.length - 1)];
  }
  start() {
    this.active = true;
    this.checkpoint = 0;
    this.remaining = RACE.duration;
    this.placeMarker();
  }
  cancel() {
    this.active = false;
    this.marker.visible = false;
  }
  private placeMarker() {
    this.marker.visible = this.active;
    this.marker.position.set(this.target.x, 0, this.target.z);
    const previous = RACE.checkpoints[Math.max(0, this.checkpoint - 1)];
    this.marker.rotation.y =
      Math.abs(this.target.x - previous.x) > Math.abs(this.target.z - previous.z) ? Math.PI / 2 : 0;
  }
  update(dt: number, player: Position2D, inVehicle: boolean): RaceEvent {
    if (!this.active) return null;
    this.remaining = Math.max(0, this.remaining - dt);
    this.elapsed += dt;
    this.ring.scale.setScalar(1 + Math.sin(this.elapsed * 3) * 0.025);
    if (this.remaining <= 0) {
      this.cancel();
      return 'failed';
    }
    if (inVehicle && distance2D(player, this.target) < 13) {
      this.checkpoint++;
      if (this.checkpoint === RACE.checkpoints.length) {
        this.cancel();
        return 'complete';
      }
      this.placeMarker();
      return 'checkpoint';
    }
    return null;
  }
}
