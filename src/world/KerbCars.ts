import * as THREE from 'three';
import { Vehicle } from '../entities/Vehicle.js';
import type { VehicleKind } from '../entities/VehicleTypes.js';
import { ROADS } from '../core/config.js';
import { angleDelta, distance2D, seededRandom } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import { ARRIVALS, KERB_CARS_FROM, SPAWN } from '../../shared/protocol.js';
import type { FarCars } from '../rendering/FarCars.js';
import type { City } from './City.js';

/** From the middle of a road to the middle of a car parked along it, inside the white line. */
const KERB = 12.35;
/** Cars this near the player are real: solid, and there to be taken. */
const REAL = 55;
/** How far off parked cars are drawn. */
const SIGHT = 260;
/** A car driven off and left goes home once the player is this far from it and its place. */
const FORGOTTEN = 220;
const KINDS: readonly VehicleKind[] = [
  'sedan',
  'compact',
  'suv',
  'coupe',
  'sedan',
  'van',
  'compact',
  'luxury',
  'suv',
  'muscle',
  'coupe',
  'taxi',
  'sedan',
  'rx7',
  'compact',
  'delorean',
];
/** Mostly what people really buy, with the odd bright one. */
const PAINTS = [
  0xf4f4f0, 0x1b1d20, 0x8b9096, 0xb9bdc1, 0xf4f4f0, 0x334049, 0x1b1d20, 0x8b9096, 0x2d4a73,
  0x6d1f24, 0xd8e0e1, 0x273c55, 0x77917e, 0x73bfc2, 0xeb7c51, 0xf1dba3,
];

/** Where crews meet for missions at the roadside, kept clear. */
const KEEP_OPEN: readonly Position2D[] = [
  { x: -210, z: -150 },
  { x: 430, z: 10 },
  { x: 300, z: 300 },
  { x: 309, z: -153 },
  { x: 321, z: -153 },
  { x: 333, z: -153 },
  { x: 0, z: 414 },
];

export interface KerbSpot {
  id: number;
  x: number;
  z: number;
  angle: number;
  kind: VehicleKind;
  color: number;
}

/**
 * Where cars are parked along downtown's streets: the same on every screen, so a car taken
 * by one player is missing for the others too. Clear of corners, arrivals and meeting points.
 */
export function kerbPlan(city: City): KerbSpot[] {
  const rng = seededRandom(4711);
  const spots: KerbSpot[] = [];
  const open = [SPAWN, ...ARRIVALS, ...KEEP_OPEN];
  const first = ROADS[0]!,
    last = ROADS[ROADS.length - 1]!;
  let slot = 0;
  for (const road of ROADS)
    for (const upright of [true, false])
      for (const side of [-1, 1])
        for (let k = 0; k + 1 < ROADS.length; k++) {
          // Some stretches are busy and some nearly empty.
          const share = 0.12 + rng() * 0.5;
          for (let along = ROADS[k]! + 27; along <= ROADS[k + 1]! - 26; along += 6.6) {
            const id = KERB_CARS_FROM + slot++;
            const taken = rng() < share,
              kind = KINDS[Math.floor(rng() * KINDS.length)]!,
              color = PAINTS[Math.floor(rng() * PAINTS.length)]!,
              nudge = (rng() - 0.5) * 0.7,
              skew = (rng() - 0.5) * 0.05;
            const beyond = road + side * 70;
            if (!taken || beyond < first || beyond > last) continue;
            const across = road + side * (KERB + (rng() - 0.5) * 0.2);
            const x = upright ? across : along + nudge,
              z = upright ? along + nudge : across;
            // Facing the way traffic on that side goes.
            const way = upright ? (side > 0 ? 0 : Math.PI) : side > 0 ? -Math.PI / 2 : Math.PI / 2;
            if (open.some((p) => distance2D(p, { x, z }) < 15)) continue;
            const angle = way + skew;
            const shape = { x, z, angle, halfWidth: 1.1, halfLength: 2.7 };
            if (city.resolveFootprint(shape)) continue;
            spots.push({ id, x, z, angle, kind, color });
          }
        }
  return spots;
}

/** What the game does with a parked car when the player comes near it. */
interface Street {
  add(car: Vehicle): void;
  remove(car: Vehicle): void;
  /** Somebody is in it, at its door, or sharing it: leave it alone. */
  busy(car: Vehicle): boolean;
}

/**
 * Hundreds of cars parked at the kerb. Far off each is only a shape in FarCars; near the
 * player it becomes a real car that can be bumped, shot at and driven away.
 */
export class KerbCars {
  readonly spots: KerbSpot[];
  private readonly real = new Map<number, Vehicle>();
  private readonly spare = new Map<number, Vehicle>();
  private readonly spotOf = new Map<Vehicle, KerbSpot>();
  private readonly matrices: THREE.Matrix4[];
  /** Cars other players have taken: their places are empty until they are given back. */
  private readonly gone = new Set<number>();
  constructor(
    private readonly scene: THREE.Scene,
    city: City,
    private readonly street: Street,
  ) {
    this.spots = kerbPlan(city);
    const place = new THREE.Object3D();
    this.matrices = this.spots.map((spot) => {
      place.position.set(spot.x, city.bareGround(spot.x, spot.z), spot.z);
      place.rotation.y = spot.angle;
      place.updateMatrix();
      return place.matrix.clone();
    });
  }
  /** The parked car's id that every player's city shares, if it is one. */
  idOf(car: Vehicle) {
    return this.spotOf.get(car)?.id;
  }
  /** Another player took this one: it leaves its place here. */
  take(id: number) {
    this.gone.add(id);
    const car = this.real.get(id);
    if (car && !car.netId && !this.street.busy(car)) this.putAway(id, car);
  }
  /** Nobody has it any more: it is back at the kerb. */
  giveBack(id: number) {
    this.gone.delete(id);
  }
  /** A car of these that is no longer shared goes back to its place. False if it is not one. */
  restore(car: Vehicle) {
    const spot = this.spotOf.get(car);
    if (!spot) return false;
    this.putAway(spot.id, car);
    return true;
  }
  private putAway(id: number, car: Vehicle) {
    const standing = !!car.mesh.parent;
    this.street.remove(car);
    car.mesh.removeFromParent();
    this.real.delete(id);
    // One that was blown up is replaced by a new one.
    if (standing) this.spare.set(id, car);
    else this.spotOf.delete(car);
  }
  private bringOut(spot: KerbSpot) {
    let car = this.spare.get(spot.id);
    if (car) {
      this.spare.delete(spot.id);
      car.teleport(spot, spot.angle);
      this.scene.add(car.mesh);
    } else {
      car = new Vehicle(this.scene, spot.id, spot.color, spot, spot.angle, spot.kind);
      this.spotOf.set(car, spot);
    }
    car.parked = true;
    car.controlled = false;
    this.real.set(spot.id, car);
    this.street.add(car);
  }
  /** Bring out the cars near `focus` (at most `most` at a time) and put away the rest. */
  update(focus: Position2D, most = 2) {
    for (const car of [...this.real.values()]) {
      const spot = this.spotOf.get(car)!;
      const home =
        distance2D(car.position, spot) < 0.6 && Math.abs(angleDelta(car.angle, spot.angle)) < 0.2;
      if (car.netId || car.controlled || car.coasting || this.street.busy(car)) continue;
      const far = distance2D(car.position, focus);
      if (home ? far > REAL + 12 : far > FORGOTTEN && distance2D(spot, focus) > FORGOTTEN)
        this.restore(car);
    }
    // The nearest first: a fast car reaches the next ones within a second.
    for (let n = 0; n < most; n++) {
      let next: KerbSpot | null = null,
        nearest = REAL;
      for (const spot of this.spots) {
        if (Math.abs(spot.x - focus.x) > nearest || Math.abs(spot.z - focus.z) > nearest) continue;
        if (this.real.has(spot.id) || this.gone.has(spot.id)) continue;
        const distance = distance2D(spot, focus);
        if (distance >= nearest) continue;
        next = spot;
        nearest = distance;
      }
      if (!next) return;
      this.bringOut(next);
    }
  }
  /** Everything not real right now, as shapes. */
  draw(far: FarCars, eye: Position2D, reach = 1) {
    const sight = SIGHT * reach;
    this.spots.forEach((spot, i) => {
      const dx = spot.x - eye.x,
        dz = spot.z - eye.z;
      if (Math.abs(dx) > sight || Math.abs(dz) > sight) return;
      if (this.real.has(spot.id) || this.gone.has(spot.id)) return;
      const distance = Math.hypot(dx, dz);
      if (distance < sight) far.add(spot.kind, spot.color, this.matrices[i]!, distance / reach);
    });
  }
}
