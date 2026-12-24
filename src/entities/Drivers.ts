import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { crowdAppearance } from '../core/Appearance.js';
import type { Position2D } from '../core/types.js';
import { isPolice } from '../../shared/police.js';
import { UNIFORMS } from '../../shared/outfits.js';
import { Avatar } from './Avatar.js';
import type { Pedestrians } from './Pedestrians.js';
import { seatOccupant } from './Seats.js';
import type { Vehicle } from './Vehicle.js';

/** How many drivers are full, animated people at each quality; the rest are plain figures. */
export const DRIVER_LIMIT = { high: 9, medium: 7, low: 5 } as const;
/** Beyond this many meters a head and shoulders behind the glass is all there is to see. */
const DETAIL = 32,
  SIGHT = 220;

/**
 * The people at the wheel of the city's traffic. The nearest are the same people who end up
 * on the road when someone pulls them out; further off, a head and shoulders of each is
 * drawn for the whole city in two draw calls.
 */
export class RoadDrivers {
  private readonly seats: { avatar: Avatar; car: Vehicle | null }[] = [];
  private readonly shirts: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly near: { car: Vehicle; distance: number }[] = [];
  private readonly slot = new THREE.Matrix4();
  private readonly offset = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private assets: ReferenceAssets | null = null;
  limit: number = DRIVER_LIMIT.high;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly crowd: Pedestrians,
    count = 130,
  ) {
    const figure = (geometry: THREE.BufferGeometry) => {
      const mesh = new THREE.InstancedMesh(
        geometry,
        new THREE.MeshStandardMaterial({ roughness: 0.9 }),
        count,
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    };
    this.shirts = figure(new THREE.CapsuleGeometry(0.2, 0.3, 2, 7).translate(0, -0.42, 0.04));
    this.heads = figure(new THREE.SphereGeometry(0.115, 7, 6).translate(0, -0.02, 0));
  }
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  /** The traffic car's own driver: a look that goes with its number. */
  private look(car: Vehicle) {
    const driver = this.crowd.driverOf(car.id);
    return crowdAppearance(driver < 0 ? car.id : driver);
  }
  /** Where a driver's root is in the world, for lifting them out of the seat. */
  static seat(car: Vehicle, side: -1 | 1, target: THREE.Vector3) {
    car.seatEye(side < 0 ? 0 : 1, target);
    if (car.kind === 'ambulance') target.z += 1;
    // A walking body's root stands about half a meter under its hips.
    if (car.horse) car.horse.point(side < 0 ? 'SEAT_RIDER' : 'SEAT_PILLION', target).y -= 0.5;
    else if (car.bike) car.bike.point(side < 0 ? 'SEAT_RIDER' : 'SEAT_PILLION', target).y -= 0.5;
    else target.set(target.x, Math.max(-0.31, target.y - 1.3), target.z - 0.13);
    car.body.updateWorldMatrix(true, false);
    return target.applyMatrix4(car.body.matrixWorld);
  }
  /** `cars`: the traffic someone is driving. */
  update(cars: readonly Vehicle[], focus: Position2D, dt: number) {
    let count = 0;
    for (const car of cars) {
      const distance = Math.hypot(car.position.x - focus.x, car.position.z - focus.z);
      if (distance > SIGHT) continue;
      const item = (this.near[count] ??= { car, distance });
      item.car = car;
      item.distance = distance;
      count++;
    }
    this.near.length = count;
    this.near.sort((a, b) => a.distance - b.distance);
    const detailed = this.assets
      ? this.near.filter((item) => item.distance < DETAIL).slice(0, this.limit)
      : [];
    const wanted = new Set(detailed.map((item) => item.car));
    for (const seat of this.seats)
      if (seat.car && !wanted.has(seat.car)) {
        seat.car = null;
        seat.avatar.root.removeFromParent();
      }
    for (const car of wanted) {
      let seat = this.seats.find((s) => s.car === car);
      if (!seat) {
        const looks = this.look(car);
        seat =
          this.seats.find((s) => !s.car && s.avatar.appearance.body === looks.body) ??
          this.seats.find((s) => !s.car);
        if (!seat) {
          seat = { avatar: new Avatar(this.assets!, looks), car: null };
          this.seats.push(seat);
        }
        seat.car = car;
        seat.avatar.setAppearance(looks);
        seat.avatar.setOutfit(uniformIn(car.kind));
        seat.avatar.setShadows(false);
      }
      seatOccupant(seat.avatar, car, 0, dt);
    }
    let far = 0;
    for (const { car } of this.near) {
      if (wanted.has(car) || !car.mesh.visible) continue;
      car.body.updateWorldMatrix(true, false);
      car.seatEye(0, this.eye);
      if (car.kind === 'ambulance') this.eye.z += 1;
      this.slot
        .copy(car.body.matrixWorld)
        .multiply(this.offset.makeTranslation(this.eye.x, this.eye.y, this.eye.z + 0.06));
      this.shirts.setMatrixAt(far, this.slot);
      this.heads.setMatrixAt(far, this.slot);
      this.shirts.setColorAt(far, this.color.setHex(SHIRTS[car.id % SHIRTS.length]));
      this.heads.setColorAt(far, this.color.setHex(SKINS[car.id % SKINS.length]));
      far++;
    }
    for (const mesh of [this.shirts, this.heads]) {
      mesh.count = far;
      mesh.visible = far > 0;
      if (!far) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  /** Detailed drivers on show, for tests. */
  get seated() {
    return this.seats.filter((seat) => seat.car).length;
  }
  /** The scene the plain figures live in. */
  dispose() {
    for (const seat of this.seats) seat.avatar.dispose();
    this.scene.remove(this.shirts, this.heads);
  }
}
/** What whoever drives one of these wears. */
function uniformIn(kind: string) {
  if (!isPolice(kind)) return null;
  if (kind === 'policebike') return UNIFORMS.rider;
  return kind === 'swat' ? UNIFORMS.tactical : UNIFORMS.police;
}
const SHIRTS = [0x8a4a4e, 0x3c4a5c, 0x6d7f6a, 0xb7a98c, 0x4a3f55, 0x7d8ea3];
const SKINS = [0xd9af8e, 0x986849, 0xbb8568, 0xe4c0a3];
