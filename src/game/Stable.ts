import * as THREE from 'three';
import { angleDelta, clamp } from '../core/math.js';
import { dollars, titleCase } from '../core/format.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { City } from '../world/City.js';
import { HORSES, HORSE_PRICE, type HorseOwner, type HorseSpec } from '../../shared/horses.js';

/** How long a first T waits for the second that buys the horse (s). */
const CONFIRM = 5;
/** It comes on its own from this far; from further off it turns up out of the hills. */
const EARSHOT = 110,
  /** Where it turns up, and where it pulls up, from whoever whistled (m). */
  APPEARS = 46,
  ARRIVES = 3.6;

/**
 * The horses at play: who owns which, buying one with a confirming second T, and coming to
 * its owner's whistle. The server keeps the owners online; solo, the save does.
 */
export class Stable {
  private owners = new Map<string, string>();
  private pending: { horse: string; at: number } | null = null;
  /** The horse on its way to a whistle. */
  private coming: { car: Vehicle; time: number; stuck: number } | null = null;
  onBuy: ((horse: HorseSpec) => void) | null = null;
  onOwn: ((horse: HorseSpec | null, bought: boolean) => void) | null = null;
  /** Tell the others where it has got to. */
  onStep: ((car: Vehicle) => void) | null = null;
  private news = 0;
  constructor(
    private readonly city: City,
    private readonly name: () => string,
  ) {}
  get mine() {
    const me = this.name();
    return HORSES.find((horse) => this.owners.get(horse.id) === me) ?? null;
  }
  setOwners(owners: readonly HorseOwner[], fresh = false) {
    const before = this.mine;
    this.owners = new Map(owners.map((entry) => [entry.horse, entry.owner]));
    if (this.mine !== before) this.onOwn?.(this.mine, fresh);
  }
  ownerOf(car: Vehicle) {
    const spec = car.horse?.spec;
    return spec ? (this.owners.get(spec.id) ?? null) : null;
  }
  /** Whether this player may take its reins; an owned horse carries only its owner. */
  mayRide(car: Vehicle) {
    const owner = this.ownerOf(car);
    return !owner || owner === this.name();
  }
  /** What can be done with the horse the player is beside or on. */
  prompt(car: Vehicle, elapsed: number) {
    const spec = car.horse?.spec;
    if (!spec) return null;
    const owner = this.ownerOf(car);
    if (owner === this.name()) return 'yours · H whistles for it';
    if (owner) return `${titleCase(owner)}'s horse`;
    if (this.mine) return null;
    if (this.pending?.horse === spec.id && elapsed - this.pending.at < CONFIRM)
      return `T again to buy for ${dollars(HORSE_PRICE)}`;
    return `T buy · ${dollars(HORSE_PRICE)}`;
  }
  /** T by a horse: the first asks, the second buys. */
  buy(car: Vehicle, elapsed: number, cash: number, notify: (text: string) => void) {
    const spec = car.horse?.spec;
    if (!spec) return;
    const owner = this.ownerOf(car);
    if (owner === this.name()) return notify(`${spec.name} is yours already.`);
    if (owner) return notify(`${spec.name} belongs to ${titleCase(owner)}.`);
    if (this.mine) return notify(`You have ${this.mine.name}. One horse each.`);
    if (cash < HORSE_PRICE)
      return notify(`${spec.name} costs ${dollars(HORSE_PRICE)}. Come back when you have it.`);
    if (this.pending?.horse !== spec.id || elapsed - this.pending.at > CONFIRM) {
      this.pending = { horse: spec.id, at: elapsed };
      return notify(`Press T again to buy ${spec.name} for ${dollars(HORSE_PRICE)}`);
    }
    this.pending = null;
    this.onBuy?.(spec);
  }
  /** Where a whistled horse sets out from: where it is, or out of sight behind the player. */
  setsOutFrom(car: Vehicle | null, at: THREE.Vector3, view: number) {
    if (car && Math.hypot(car.position.x - at.x, car.position.z - at.z) < EARSHOT)
      return { x: car.position.x, z: car.position.z, angle: car.angle };
    const spot = { x: at.x, z: at.z };
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, Math.PI]) {
      const way = view + turn;
      spot.x = at.x + Math.sin(way) * APPEARS;
      spot.z = at.z + Math.cos(way) * APPEARS;
      const before = { ...spot };
      const y = this.city.groundAt(spot.x, spot.z, at.y);
      this.city.resolve(spot, 1.3, 0, 0, y);
      if (Math.hypot(spot.x - before.x, spot.z - before.z) < 0.1 && Math.abs(y - at.y) < 16) break;
    }
    return { ...spot, angle: Math.atan2(spot.x - at.x, spot.z - at.z) };
  }
  call(car: Vehicle) {
    this.coming = { car, time: 0, stuck: 0 };
    car.coasting = true;
    car.parked = false;
  }
  /** It is wanted for something else: somebody mounted it, or it went away. */
  release(car: Vehicle) {
    if (this.coming?.car !== car) return;
    this.coming = null;
    car.coasting = false;
  }
  /** Bring the whistled horse in: round to face the player, at a canter, and up beside them. */
  update(dt: number, at: THREE.Vector3) {
    const { coming } = this;
    if (!coming) return;
    const { car } = coming;
    coming.time += dt;
    const dx = at.x - car.position.x,
      dz = at.z - car.position.z;
    const distance = Math.hypot(dx, dz);
    let off = angleDelta(car.angle, Math.atan2(-dx, -dz));
    // Something in the way: bear off to one side for a moment.
    if (Math.abs(car.speed) < 0.8 && distance > ARRIVES + 1) coming.stuck += dt;
    else coming.stuck = Math.max(0, coming.stuck - dt * 0.5);
    if (coming.stuck > 0.7) off += 1.3;
    const there = distance < ARRIVES || coming.time > 40;
    const want = there ? 0 : clamp((distance - 2) / 14, 0.18, 1);
    const brisk = car.speed < 11.5 * want * (Math.abs(off) > 1 ? 0.25 : 1);
    car.update(
      dt,
      {
        throttle: there ? 0 : brisk ? want : 0,
        steer: clamp(off * 2.2, -1, 1),
        boost: false,
        brake: false,
        idle: false,
      },
      this.city,
    );
    if (there) car.speed *= Math.exp(-dt * 6);
    const done = there && Math.abs(car.speed) < 0.3 && !car.airborne;
    if (done) {
      car.stop();
      car.parked = true;
      this.release(car);
    }
    this.news -= dt;
    if (done || this.news <= 0) {
      this.news = 0.12;
      this.onStep?.(car);
    }
  }
}
