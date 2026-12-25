import * as THREE from 'three';
import {
  rideById,
  rideTime,
  type RideId,
  type RideInfo,
  type RideTime,
} from '../../../shared/fair.js';
import { FINISHES, Kit, bulbCloud, plainShadow, type Bulb } from './Kit.js';

/** Slow at both ends, 0 to 1 as `v` goes from `a` to `b`. */
export const ease = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Up, along, and down again: 1 between `rise` from the start and `fall` from the end. */
export const swell = (at: number, length: number, rise: number, fall: number) =>
  ease(0, rise, at) * (1 - ease(length - fall, length, at));
/** The distance covered by something that takes `rise` to get up to one a second, and `fall` to stop. */
export function wound(at: number, length: number, rise: number, fall: number) {
  // The integral of a smoothstep ramp up is t³ − t⁴/2 of its length.
  const ramp = (t: number) => t * t * t - (t * t * t * t) / 2;
  const a = Math.min(at, rise) / rise;
  let sum = rise * ramp(a) + Math.max(0, Math.min(at, length - fall) - rise);
  if (at > length - fall) sum += fall * (0.5 - ramp(Math.max(0, (length - at) / fall)));
  return sum;
}
/** A number between 0 and 1 that depends only on these: who sits where on which run. */
export function chance(a: number, b: number, c = 0) {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 13, 2147483629);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How a rider holds themselves. */
export type Hold = 'bar' | 'arms' | 'lap' | 'pole' | 'wheel' | 'chains';

/**
 * Something to ride. Its `pose` is worked out from the clock alone, so every player sees it
 * the same and nothing has to be sent. A seat is a frame of its own: the rider's feet at the
 * origin, a cushion 45 cm up, looking along −z.
 */
export abstract class Ride {
  readonly info: RideInfo;
  readonly group = new THREE.Group();
  readonly seats: THREE.Object3D[] = [];
  /** Seats kept for players: the crowd never takes them. */
  readonly kept = new Set<number>();
  hold: Hold = 'bar';
  /** The camera's distance from someone riding, and how far from its middle it is drawn. */
  readonly view: { back: number; up: number } = { back: 7, up: 1.6 };
  readonly sight: number = 260;
  /** How loudly people scream just now, 0 to 1. */
  thrill = 0;
  /** How hard its motor works, 0 to 1. */
  effort = 0;
  time: RideTime;
  constructor(readonly id: RideId) {
    this.info = rideById(id)!;
    this.time = rideTime(this.info, 0);
    this.group.position.set(this.info.x, 0, this.info.z);
    this.group.name = `Ride ${id}`;
  }
  /** The parts that never move are put into the ground's own kit, in the ride's frame. */
  abstract build(still: Kit, fine: Kit): void;
  abstract pose(time: RideTime, clock: number, dt: number): void;
  update(clock: number, dt: number) {
    this.time = rideTime(this.info, clock);
    this.pose(this.time, clock, dt);
  }
  /** Seats that can be got into on this run, best first. */
  boarding(_round: number): number[] {
    return [...this.kept, ...this.seats.map((_, i) => i).filter((i) => !this.kept.has(i))];
  }
  /** Whether one of the crowd sits here on this run, and a number for who. */
  passenger(seat: number, round: number): number | null {
    if (this.kept.has(seat)) return null;
    const luck = chance(round, seat, this.info.x);
    return luck < 0.68 ? Math.floor(luck * 1e6) : null;
  }
  protected seat(parent: THREE.Object3D, x: number, y: number, z: number, ry = 0) {
    const seat = new THREE.Object3D();
    seat.position.set(x, y, z);
    seat.rotation.y = ry;
    parent.add(seat);
    this.seats.push(seat);
    return seat;
  }
  /** A moving part, made of its own shapes. */
  protected part(parent: THREE.Object3D, make: (kit: Kit) => void, shadows = true) {
    const part = new THREE.Group();
    const kit = new Kit();
    make(kit);
    kit.build(part, { name: this.id, shadows });
    parent.add(part);
    return part;
  }
}

const tint = new THREE.Color();
/**
 * Many of the same thing (gondolas, chairs, cups), one draw for each finish. Give white
 * parts in the shapes and each one is tinted with its own color.
 */
export class Fleet {
  private readonly meshes: THREE.InstancedMesh[] = [];
  private lights: THREE.Points[] = [];
  constructor(parent: THREE.Object3D, colors: readonly number[], make: (kit: Kit) => void) {
    const kit = new Kit();
    make(kit);
    const bulbs: Bulb[] = kit.bulbs.splice(0);
    const holder = new THREE.Group();
    for (const mesh of kit.build(holder)) {
      const fleet = new THREE.InstancedMesh(mesh.geometry, mesh.material, colors.length);
      fleet.name = mesh.name;
      fleet.castShadow = mesh.castShadow;
      plainShadow(fleet);
      fleet.receiveShadow = true;
      fleet.frustumCulled = false;
      fleet.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      colors.forEach((color, i) => fleet.setColorAt(i, tint.setHex(color)));
      parent.add(fleet);
      this.meshes.push(fleet);
    }
    if (bulbs.length)
      this.lights = colors.map(() => {
        const cloud = bulbCloud(bulbs);
        cloud.matrixAutoUpdate = false;
        parent.add(cloud);
        return cloud;
      });
  }
  set(index: number, matrix: THREE.Matrix4) {
    for (const mesh of this.meshes) {
      mesh.setMatrixAt(index, matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.lights[index]?.matrix.copy(matrix);
    if (this.lights[index]) this.lights[index]!.matrixWorldNeedsUpdate = true;
  }
}
/** The materials fleets are drawn with, for warming up. */
export const finishes = () => Object.values(FINISHES);
